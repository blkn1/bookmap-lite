(function () {
  var MAX_RETRIES = 10;
  var RETRY_DELAY_MS = 3000;
  var MAX_BUFFER_SIZE = 500;

  var ws = null;
  var reconnectTimer = null;
  var reconnectScheduled = false;
  var currentSymbol = null;
  var retries = 0;
  var hasReceivedMessage = false;

  var tradeBuffer = [];

  function safeOnTradeUpdate(trade) {
    if (typeof window.onTradeUpdate !== "function") {
      return;
    }

    try {
      window.onTradeUpdate(trade, tradeBuffer);
    } catch (err) {
      console.error("[TR] onTradeUpdate callback error:", err);
    }
  }

  function safeOnError(message) {
    if (typeof window.onTradesError !== "function") {
      return;
    }

    try {
      window.onTradesError(message);
    } catch (err) {
      console.error("[TR] onTradesError callback error:", err);
    }
  }

  function clearState() {
    tradeBuffer = [];
    hasReceivedMessage = false;
  }

  function buildWsUrl(symbol) {
    return "wss://fstream.binance.com/stream?streams=" + symbol.toLowerCase() + "@aggTrade";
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
      console.log("[TR] max retry aşıldı");
      safeOnError("max retries exceeded");
      return;
    }

    console.log("[TR] bağlantı kesildi, reconnect: " + retries + "/" + MAX_RETRIES);

    reconnectTimer = setTimeout(function () {
      reconnectScheduled = false;
      connectInternal(currentSymbol);
    }, RETRY_DELAY_MS);
  }

  function connectInternal(symbol) {
    if (!symbol) {
      return;
    }

    reconnectScheduled = false;
    clearState();

    ws = new WebSocket(buildWsUrl(symbol));

    ws.onmessage = function (messageEvent) {
      var parsed;
      try {
        parsed = JSON.parse(messageEvent.data);
      } catch (_err) {
        return;
      }

      var evt = parsed && parsed.data;
      if (!evt || evt.e !== "aggTrade") {
        return;
      }

      if (!hasReceivedMessage) {
        hasReceivedMessage = true;
        retries = 0;
        console.log("[TR] bağlandı: " + symbol.toUpperCase());
      }

      var trade = {
        price: parseFloat(evt.p),
        qty: parseFloat(evt.q),
        side: evt.m === true ? "sell" : "buy",
        time: evt.T,
      };

      tradeBuffer.push(trade);
      if (tradeBuffer.length > MAX_BUFFER_SIZE) {
        tradeBuffer.shift();
      }

      safeOnTradeUpdate(trade);

      if (window.WallTracker && typeof window.WallTracker.onTrade === "function") {
        window.WallTracker.onTrade(trade.price, trade.qty, trade.side);
      }
    };

    ws.onerror = function () {
      scheduleReconnect();
    };

    ws.onclose = function () {
      scheduleReconnect();
    };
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

  function getBuffer() {
    return tradeBuffer;
  }

  window.Trades = {
    connect: connect,
    disconnect: disconnect,
    getBuffer: getBuffer,
  };
})();
