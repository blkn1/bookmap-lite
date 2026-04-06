(function () {
  var MAX_RETRIES = 10;
  var RETRY_DELAY_MS = 3000;

  var ws = null;
  var reconnectTimer = null;
  var reconnectScheduled = false;
  var currentSymbol = null;
  var retries = 0;

  var bids = new Map();
  var asks = new Map();

  var eventBuffer = [];
  var snapshotReady = false;
  var syncStarted = false;
  var lastUpdateId = null;
  var lastEventU = null;

  function log(msg) {
    console.log(msg);
  }

  function clearState() {
    bids.clear();
    asks.clear();
    eventBuffer = [];
    snapshotReady = false;
    syncStarted = false;
    lastUpdateId = null;
    lastEventU = null;
  }

  function safeOnUpdate() {
    if (typeof window.onOrderBookUpdate !== "function") {
      return;
    }

    var bidLevels = Array.from(bids.entries())
      .map(function (entry) {
        return [entry[0], entry[1]];
      })
      .sort(function (a, b) {
        return parseFloat(b[0]) - parseFloat(a[0]);
      })
      .slice(0, 200);

    var askLevels = Array.from(asks.entries())
      .map(function (entry) {
        return [entry[0], entry[1]];
      })
      .sort(function (a, b) {
        return parseFloat(a[0]) - parseFloat(b[0]);
      })
      .slice(0, 200);

    try {
      window.onOrderBookUpdate(bidLevels, askLevels);
    } catch (err) {
      console.error("[OB] onOrderBookUpdate callback error:", err);
    }
  }

  function safeOnError(message) {
    if (typeof window.onOrderBookError !== "function") {
      return;
    }
    try {
      window.onOrderBookError(message);
    } catch (err) {
      console.error("[OB] onOrderBookError callback error:", err);
    }
  }

  function applyLevels(targetMap, levels) {
    for (var i = 0; i < levels.length; i += 1) {
      var level = levels[i];
      var price = level[0];
      var qtyStr = level[1];
      var qty = parseFloat(qtyStr);

      if (qtyStr === "0" || qty === 0) {
        targetMap.delete(price);
      } else {
        targetMap.set(price, qty);
      }
    }
  }

  function applyEvent(evt) {
    applyLevels(bids, evt.b || []);
    applyLevels(asks, evt.a || []);

    lastUpdateId = evt.u;
    lastEventU = evt.u;

    safeOnUpdate();
  }

  function resetAndReconnect(reason) {
    if (reason === "pu mismatch") {
      log("[OB] pu mismatch, reset");
    }
    scheduleReconnect();
  }

  function processBufferedEvents() {
    if (!snapshotReady) {
      return;
    }

    var i;
    var evt;

    if (!syncStarted) {
      for (i = 0; i < eventBuffer.length; i += 1) {
        evt = eventBuffer[i];

        if (evt.u <= lastUpdateId) {
          log("[OB] event atlandı (eski): u=" + evt.u);
          continue;
        }

        if (evt.U <= lastUpdateId + 1 && lastUpdateId + 1 <= evt.u) {
          syncStarted = true;
          applyEvent(evt);
          break;
        }

        if (evt.U > lastUpdateId + 1) {
          snapshotReady = false;
          eventBuffer = [];
          fetchSnapshot(currentSymbol)
            .then(function (snapshot) {
              if (!currentSymbol) {
                return;
              }
              bids.clear();
              asks.clear();
              applyLevels(bids, snapshot.bids || []);
              applyLevels(asks, snapshot.asks || []);
              lastUpdateId = snapshot.lastUpdateId;
              retries = 0;
              snapshotReady = true;
              log("[OB] snapshot yenilendi, lastUpdateId: " + lastUpdateId);
              processBufferedEvents();
            })
            .catch(function (err) {
              console.error("[OB] snapshot refresh error:", err);
              scheduleReconnect();
            });
          return;
        }
      }

      eventBuffer = syncStarted ? eventBuffer.slice(i + 1) : [];

      if (syncStarted) {
        log("[OB] sync başladı");
      }
    }

    if (!syncStarted) {
      return;
    }

    for (i = 0; i < eventBuffer.length; i += 1) {
      evt = eventBuffer[i];

      if (evt.u <= lastEventU) {
        log("[OB] event atlandı (eski): u=" + evt.u);
        continue;
      }

      if (evt.pu !== lastEventU) {
        resetAndReconnect("pu mismatch");
        return;
      }

      applyEvent(evt);
    }

    eventBuffer = [];
  }

  function buildDepthWsUrl(symbol) {
    return "wss://fstream.binance.com/stream?streams=" + symbol.toLowerCase() + "@depth@100ms";
  }

  function fetchSnapshot(symbol) {
    var url =
      "https://fapi.binance.com/fapi/v1/depth?symbol=" +
      encodeURIComponent(symbol.toUpperCase()) +
      "&limit=1000";

    return fetch(url).then(function (res) {
      if (!res.ok) {
        throw new Error("HTTP " + res.status);
      }
      return res.json();
    });
  }

  function scheduleReconnect() {
    if (!currentSymbol) {
      return;
    }
    if (reconnectScheduled) {
      return;
    }
    reconnectScheduled = true;

    if (reconnectTimer) {
      clearTimeout(reconnectTimer);
      reconnectTimer = null;
    }

    if (ws) {
      ws.onopen = null;
      ws.onmessage = null;
      ws.onerror = null;
      ws.onclose = null;
      try {
        ws.close();
      } catch (_e) {}
      ws = null;
    }

    clearState();

    retries += 1;
    if (retries > MAX_RETRIES) {
      safeOnError("max retries exceeded");
      return;
    }

    log("[OB] bağlantı kesildi, reconnect: " + retries + "/" + MAX_RETRIES);

    reconnectTimer = setTimeout(function () {
      reconnectScheduled = false;
      connectInternal(currentSymbol);
    }, RETRY_DELAY_MS);
  }

  function openWs(symbol) {
    ws = new WebSocket(buildDepthWsUrl(symbol));

    ws.onmessage = function (messageEvent) {
      var parsed;
      try {
        parsed = JSON.parse(messageEvent.data);
      } catch (err) {
        return;
      }

      var evt = parsed && parsed.data;
      if (!evt || typeof evt.u !== "number" || typeof evt.U !== "number") {
        return;
      }

      eventBuffer.push(evt);
      processBufferedEvents();
    };

    ws.onerror = function () {
      scheduleReconnect();
    };

    ws.onclose = function () {
      scheduleReconnect();
    };
  }

  function connectInternal(symbol) {
    if (!symbol) {
      return;
    }
    reconnectScheduled = false;

    clearState();

    openWs(symbol);

    fetchSnapshot(symbol)
      .then(function (snapshot) {
        if (!currentSymbol || currentSymbol !== symbol) {
          return;
        }

        bids.clear();
        asks.clear();

        applyLevels(bids, snapshot.bids || []);
        applyLevels(asks, snapshot.asks || []);

        lastUpdateId = snapshot.lastUpdateId;
        retries = 0;
        snapshotReady = true;

        log("[OB] snapshot alındı, lastUpdateId: " + lastUpdateId);

        processBufferedEvents();
      })
      .catch(function (err) {
        console.error("[OB] snapshot fetch error:", err);
        scheduleReconnect();
      });
  }

  function disconnect() {
    currentSymbol = null;
    retries = 0;
    reconnectScheduled = false;

    if (reconnectTimer) {
      clearTimeout(reconnectTimer);
      reconnectTimer = null;
    }

    if (ws) {
      ws.onopen = null;
      ws.onmessage = null;
      ws.onerror = null;
      ws.onclose = null;
      try {
        ws.close();
      } catch (_e) {}
      ws = null;
    }

    clearState();
  }

  function connect(symbol) {
    disconnect();

    currentSymbol = String(symbol || "").toUpperCase();
    if (!currentSymbol) {
      return;
    }

    retries = 0;
    connectInternal(currentSymbol);
  }

  function getState() {
    return {
      bids: bids,
      asks: asks,
      lastUpdateId: lastUpdateId,
    };
  }

  window.OrderBook = {
    connect: connect,
    disconnect: disconnect,
    getState: getState,
  };
})();
