(function () {
  var TICK_MS = 500;

  var initialized = false;
  var timerId = null;
  var displayEl = null;

  var wallHistory = new Map();

  function formatPrice(price) {
    if (price >= 1000) return Math.round(price).toString();
    if (price >= 1) return price.toFixed(2);
    if (price >= 0.1) return price.toFixed(4);
    if (price >= 0.01) return price.toFixed(5);
    if (price >= 0.001) return price.toFixed(6);
    return price.toFixed(8);
  }

  function ensureDisplay() {
    var existing = document.getElementById("setup-display");
    if (existing) {
      return existing;
    }

    var heatmapCanvas = document.getElementById("heatmap-canvas");
    if (!heatmapCanvas) {
      return null;
    }

    var parent = heatmapCanvas.parentElement;
    if (!parent) {
      return null;
    }

    if (window.getComputedStyle(parent).position === "static") {
      parent.style.position = "relative";
    }

    var el = document.createElement("div");
    el.id = "setup-display";
    el.style.position = "absolute";
    el.style.top = "4px";
    el.style.right = "200px";
    el.style.zIndex = "10";
    el.style.fontFamily = "monospace";
    el.style.fontSize = "12px";
    el.style.pointerEvents = "none";
    el.style.background = "rgba(0,0,0,0.75)";
    el.style.padding = "6px 10px";
    el.style.borderRadius = "4px";
    el.style.borderLeft = "3px solid #888888";
    el.style.whiteSpace = "pre-line";

    parent.appendChild(el);
    return el;
  }

  function parseBboMid() {
    var bbo = window.__bbo;
    if (!bbo || !Array.isArray(bbo.bid) || !Array.isArray(bbo.ask)) {
      return null;
    }
    if (!bbo.bid.length || !bbo.ask.length) {
      return null;
    }
    var bid = parseFloat(bbo.bid[0]);
    var ask = parseFloat(bbo.ask[0]);
    if (!Number.isFinite(bid) || !Number.isFinite(ask)) {
      return null;
    }
    return (bid + ask) / 2;
  }

  function getTickSize(midPrice) {
    if (window.__heatmapParams && typeof window.__heatmapParams.tickSize === "number" && window.__heatmapParams.tickSize > 0) {
      return window.__heatmapParams.tickSize;
    }
    return midPrice * 0.0001;
  }

  function percentile(values, p) {
    if (!values.length) {
      return 0;
    }
    var sorted = values.slice().sort(function (a, b) {
      return a - b;
    });
    var idx = Math.floor(sorted.length * p);
    if (idx < 0) idx = 0;
    if (idx >= sorted.length) idx = sorted.length - 1;
    return sorted[idx];
  }

  function getStrongWalls(state, midPrice) {
    var qtyValues = [];
    state.bids.forEach(function (qty) {
      qtyValues.push(qty);
    });
    state.asks.forEach(function (qty) {
      qtyValues.push(qty);
    });

    var threshold = percentile(qtyValues, 0.8);

    var bidCandidates = [];
    state.bids.forEach(function (qty, priceStr) {
      var price = parseFloat(priceStr);
      if (!Number.isFinite(price)) return;
      if (qty <= threshold) return;
      if (price >= midPrice) return;
      bidCandidates.push({ price: price, qty: qty, priceStr: priceStr });
    });

    var askCandidates = [];
    state.asks.forEach(function (qty, priceStr) {
      var price = parseFloat(priceStr);
      if (!Number.isFinite(price)) return;
      if (qty <= threshold) return;
      if (price <= midPrice) return;
      askCandidates.push({ price: price, qty: qty, priceStr: priceStr });
    });

    bidCandidates.sort(function (a, b) {
      return Math.abs(a.price - midPrice) - Math.abs(b.price - midPrice);
    });
    askCandidates.sort(function (a, b) {
      return Math.abs(a.price - midPrice) - Math.abs(b.price - midPrice);
    });

    return {
      threshold: threshold,
      nearestBidWall: bidCandidates.length ? bidCandidates[0] : null,
      nearestAskWall: askCandidates.length ? askCandidates[0] : null,
    };
  }

  function wallStrength(wall, sideMap) {
    if (!wall || !wall.priceStr) {
      return {
        absorbed: 0,
        canceled: 0,
        score: 1,
        strength: "NEUTRAL",
      };
    }

    var now = Date.now();
    var currentQty = sideMap.get(wall.priceStr) || 0;

    var hist = wallHistory.get(wall.priceStr) || [];
    hist.push({ qty: currentQty, time: now });
    hist = hist.filter(function (e) {
      return e.time > now - 60000;
    });
    wallHistory.set(wall.priceStr, hist);

    var maxQty = 0;
    for (var i = 0; i < hist.length; i += 1) {
      if (hist[i].qty > maxQty) {
        maxQty = hist[i].qty;
      }
    }

    var qtyDrop = maxQty - currentQty;
    var dropRatio = maxQty > 0 ? qtyDrop / maxQty : 0;

    var tradeNearWall = [];
    if (window.Trades && typeof window.Trades.getBuffer === "function") {
      var buf = window.Trades.getBuffer();
      if (Array.isArray(buf) && wall.price > 0) {
        tradeNearWall = buf.filter(function (t) {
          return (
            t &&
            typeof t.time === "number" &&
            t.time > now - 5000 &&
            Number.isFinite(t.price) &&
            Math.abs(t.price - wall.price) / wall.price < 0.0005
          );
        });
      }
    }

    var absorbed = dropRatio > 0.2 && tradeNearWall.length > 0;
    var spoofed = dropRatio > 0.3 && tradeNearWall.length === 0;

    var strength = "NEUTRAL";
    if (absorbed) {
      strength = "STRONG";
    } else if (spoofed) {
      strength = "WEAK";
    }

    var absCount = absorbed ? Math.round(dropRatio * 10) : 0;
    var canCount = spoofed ? Math.round(dropRatio * 10) : 0;
    var score = (absCount + 1) / (canCount + 1);

    return {
      absorbed: absCount,
      canceled: canCount,
      score: score,
      strength: strength,
    };
  }

  function cleanupWallHistory(activePriceStrSet) {
    var now = Date.now();
    wallHistory.forEach(function (hist, key) {
      var filtered = hist.filter(function (e) {
        return e.time > now - 60000;
      });

      if (!activePriceStrSet.has(key) && filtered.length === 0) {
        wallHistory.delete(key);
        return;
      }

      if (!activePriceStrSet.has(key) && filtered.length > 0) {
        wallHistory.delete(key);
        return;
      }

      wallHistory.set(key, filtered);
    });
  }

  function getFlow() {
    var hist = window.__deltaHistory;
    var last = Array.isArray(hist) && hist.length ? hist[hist.length - 1] : null;
    var deltaPercent = last && typeof last.deltaPercent === "number" ? last.deltaPercent : 0;

    var flow = "NEUTRAL";
    if (deltaPercent > 10) {
      flow = "BUY";
    } else if (deltaPercent < -10) {
      flow = "SELL";
    }

    return {
      flow: flow,
      deltaPercent: deltaPercent,
    };
  }

  function evaluateSetup(ctx) {
    var longSetup =
      !!ctx.nearestBidWall &&
      ctx.bidDistance < 150 &&
      ctx.bidInfo.strength === "STRONG" &&
      (ctx.flowInfo.flow === "BUY" || ctx.flowInfo.deltaPercent > 5) &&
      ctx.askDistance > ctx.bidDistance;

    var shortSetup =
      !!ctx.nearestAskWall &&
      ctx.askDistance < 150 &&
      ctx.askInfo.strength === "STRONG" &&
      (ctx.flowInfo.flow === "SELL" || ctx.flowInfo.deltaPercent < -5) &&
      ctx.bidDistance > ctx.askDistance;

    var waitSetup =
      (ctx.bidInfo.strength === "WEAK" && ctx.askInfo.strength === "WEAK") ||
      ctx.flowInfo.flow === "NEUTRAL" ||
      ctx.bidDistance === ctx.askDistance;

    if (longSetup) {
      return { label: "▲ LONG SETUP", color: "#00ff88", type: "LONG" };
    }
    if (shortSetup) {
      return { label: "▼ SHORT SETUP", color: "#ff4444", type: "SHORT" };
    }
    if (waitSetup) {
      return { label: "◆ WAIT", color: "#888888", type: "WAIT" };
    }
    return { label: "◆ WAIT", color: "#888888", type: "WAIT" };
  }

  function render() {
    if (!displayEl) {
      return;
    }

    if (!window.OrderBook || typeof window.OrderBook.getState !== "function") {
      return;
    }

    var midPrice = parseBboMid();
    if (midPrice === null) {
      return;
    }

    var state = window.OrderBook.getState();
    if (!state || !(state.bids instanceof Map) || !(state.asks instanceof Map)) {
      return;
    }

    var tickSize = getTickSize(midPrice);
    var walls = getStrongWalls(state, midPrice);
    var nearestBidWall = walls.nearestBidWall;
    var nearestAskWall = walls.nearestAskWall;

    var activeSet = new Set();
    if (nearestBidWall && nearestBidWall.priceStr) activeSet.add(nearestBidWall.priceStr);
    if (nearestAskWall && nearestAskWall.priceStr) activeSet.add(nearestAskWall.priceStr);
    cleanupWallHistory(activeSet);

    var bidInfo = wallStrength(nearestBidWall, state.bids);
    var askInfo = wallStrength(nearestAskWall, state.asks);

    var bidDistance = nearestBidWall ? Math.round((midPrice - nearestBidWall.price) / tickSize) : 9999;
    var askDistance = nearestAskWall ? Math.round((nearestAskWall.price - midPrice) / tickSize) : 9999;

    var flowInfo = getFlow();

    var setup = evaluateSetup({
      nearestBidWall: nearestBidWall,
      nearestAskWall: nearestAskWall,
      bidDistance: bidDistance,
      askDistance: askDistance,
      bidInfo: bidInfo,
      askInfo: askInfo,
      flowInfo: flowInfo,
    });

    var flowColor = "#888888";
    var flowText = "FLOW: NEUTRAL";
    if (flowInfo.flow === "BUY") {
      flowColor = "#00ff88";
      flowText = "FLOW: BUY " + (flowInfo.deltaPercent >= 0 ? "+" : "") + flowInfo.deltaPercent.toFixed(1) + "%";
    } else if (flowInfo.flow === "SELL") {
      flowColor = "#ff4444";
      flowText = "FLOW: SELL " + flowInfo.deltaPercent.toFixed(1) + "%";
    }

    var bidLine = "BID: —";
    if (nearestBidWall) {
      bidLine =
        "BID: " +
        formatPrice(nearestBidWall.price) +
        " [" +
        bidDistance +
        "t] " +
        bidInfo.strength +
        " abs:" +
        bidInfo.absorbed +
        " can:" +
        bidInfo.canceled;
    }

    var askLine = "ASK: —";
    if (nearestAskWall) {
      askLine =
        "ASK: " +
        formatPrice(nearestAskWall.price) +
        " [" +
        askDistance +
        "t] " +
        askInfo.strength +
        " abs:" +
        askInfo.absorbed +
        " can:" +
        askInfo.canceled;
    }

    displayEl.style.borderLeft = "3px solid " + setup.color;
    displayEl.innerHTML =
      "<div style='color:" +
      setup.color +
      ";font-weight:bold'>" +
      setup.label +
      "</div>" +
      "<div>" +
      bidLine +
      "</div>" +
      "<div>" +
      askLine +
      "</div>" +
      "<div style='color:" +
      flowColor +
      "'>" +
      flowText +
      "</div>";
  }

  function init() {
    if (initialized) {
      return;
    }

    displayEl = ensureDisplay();
    if (!displayEl) {
      return;
    }

    initialized = true;
    render();
    timerId = window.setInterval(render, TICK_MS);
  }

  window.SetupDisplay = {
    init: init,
  };

  document.addEventListener("DOMContentLoaded", function () {
    window.setTimeout(function () {
      window.SetupDisplay.init();
    }, 0);
  });
})();
