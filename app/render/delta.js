(function () {
  var DELTA_WINDOW_MS = 30000;
  var TICK_MS = 200;
  var MAX_HISTORY = 300;

  var initialized = false;
  var timerId = null;
  var displayEl = null;
  var deltaHistory = [];

  function ensureDisplay() {
    var existing = document.getElementById("delta-display");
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
    el.id = "delta-display";
    el.style.position = "absolute";
    el.style.top = "60px";
    el.style.left = "8px";
    el.style.zIndex = "10";
    el.style.fontFamily = "monospace";
    el.style.fontSize = "13px";
    el.style.pointerEvents = "none";
    el.style.background = "rgba(0,0,0,0.6)";
    el.style.padding = "4px 8px";
    el.style.borderRadius = "4px";
    el.style.color = "#888888";
    el.textContent = "Δ 30s: +0 (+0.0%)";

    parent.appendChild(el);
    return el;
  }

  function formatSigned(value, decimals) {
    var abs = Math.abs(value);
    var fixed = abs.toLocaleString(undefined, {
      minimumFractionDigits: decimals,
      maximumFractionDigits: decimals,
    });
    return (value >= 0 ? "+" : "-") + fixed;
  }

  function computeDelta() {
    if (!window.Trades || typeof window.Trades.getBuffer !== "function") {
      return { buyVol: 0, sellVol: 0, delta: 0, deltaPercent: 0 };
    }

    var now = Date.now();
    var cutoff = now - DELTA_WINDOW_MS;
    var buffer = window.Trades.getBuffer();

    if (!Array.isArray(buffer) || buffer.length === 0) {
      return { buyVol: 0, sellVol: 0, delta: 0, deltaPercent: 0 };
    }

    var buyVol = 0;
    var sellVol = 0;

    for (var i = buffer.length - 1; i >= 0; i -= 1) {
      var t = buffer[i];
      if (!t || typeof t.time !== "number") {
        continue;
      }
      if (t.time < cutoff) {
        break;
      }

      var qty = typeof t.qty === "number" ? t.qty : parseFloat(t.qty);
      if (!Number.isFinite(qty) || qty <= 0) {
        continue;
      }

      if (t.side === "buy") {
        buyVol += qty;
      } else if (t.side === "sell") {
        sellVol += qty;
      }
    }

    var total = buyVol + sellVol;
    var delta = buyVol - sellVol;
    var deltaPercent = total > 0 ? (delta / total) * 100 : 0;

    return {
      buyVol: buyVol,
      sellVol: sellVol,
      delta: delta,
      deltaPercent: deltaPercent,
    };
  }

  function pickColor(deltaPercent) {
    if (deltaPercent > 5) {
      return "#00ff88";
    }
    if (deltaPercent < -5) {
      return "#ff4444";
    }
    return "#888888";
  }

  function tick() {
    if (!displayEl) {
      return;
    }

    var out = computeDelta();

    deltaHistory.push({
      time: Date.now(),
      delta: out.delta,
      deltaPercent: out.deltaPercent,
      buyVol: out.buyVol,
      sellVol: out.sellVol,
    });
    if (deltaHistory.length > MAX_HISTORY) {
      deltaHistory.shift();
    }
    window.__deltaHistory = deltaHistory;

    var events = window.WallTracker ? window.WallTracker.getEvents() : [];
    var now = Date.now();
    var cutoff = now - 30000;
    var recent = events.filter(function (e) {
      return e.time >= cutoff;
    });
    var bidAbs = recent.filter(function (e) {
      return e.status === "absorbed" && e.side === "bid";
    }).length;
    var askAbs = recent.filter(function (e) {
      return e.status === "absorbed" && e.side === "ask";
    }).length;
    var canceled = recent.filter(function (e) {
      return e.status === "canceled";
    }).length;

    var totalAbs = bidAbs + askAbs;
    var canColor = canceled > totalAbs * 2 ? "#ff6644" : "#666666";
    displayEl.innerHTML =
      "<span style='color:" +
      pickColor(out.deltaPercent) +
      "'>" +
      "Δ 30s: " +
      formatSigned(out.delta, 0) +
      " (" +
      formatSigned(out.deltaPercent, 1) +
      "%)" +
      "</span>" +
      "  <span style='color:#ff6644'>bABS:" +
      bidAbs +
      "</span>" +
      " <span style='color:#00ff88'>aABS:" +
      askAbs +
      "</span>" +
      "   <span style='color:" +
      canColor +
      "'>CAN:" +
      canceled +
      "</span>";
  }

  function init() {
    if (initialized) {
      return;
    }

    displayEl = ensureDisplay();
    if (!displayEl) {
      return;
    }

    window.__deltaHistory = deltaHistory;
    initialized = true;
    tick();
    timerId = window.setInterval(tick, TICK_MS);
  }

  window.DeltaDisplay = {
    init: init,
  };

  document.addEventListener("DOMContentLoaded", function () {
    window.setTimeout(function () {
      window.DeltaDisplay.init();
    }, 0);
  });
})();
