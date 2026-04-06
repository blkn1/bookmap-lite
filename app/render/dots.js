(function () {
  var MAX_DOTS = 200;

  var canvas = null;
  var ctx = null;
  var initialized = false;
  var rafId = null;

  function ensureOverlayCanvas() {
    var existing = document.getElementById("dots-canvas");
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

    var overlay = document.createElement("canvas");
    overlay.id = "dots-canvas";
    overlay.style.position = "absolute";
    overlay.style.top = "0";
    overlay.style.left = "0";
    overlay.style.width = "100%";
    overlay.style.height = "100%";
    overlay.style.pointerEvents = "none";

    parent.appendChild(overlay);
    return overlay;
  }

  function priceToY(price, params) {
    var idx = (price - params.minPrice) / params.tickSize;
    if (!Number.isFinite(idx)) {
      return null;
    }
    return params.height - idx * params.rowHeight;
  }

  function render() {
    if (!canvas || !ctx) {
      return;
    }

    var w = canvas.offsetWidth;
    var h = canvas.offsetHeight;
    if (w <= 0 || h <= 0) {
      return;
    }

    if (canvas.width !== w) {
      canvas.width = w;
    }
    if (canvas.height !== h) {
      canvas.height = h;
    }

    ctx.clearRect(0, 0, w, h);

    var params = window.__heatmapParams;
    if (!params || typeof params.minPrice !== "number" || typeof params.tickSize !== "number" || typeof params.rowHeight !== "number" || typeof params.height !== "number") {
      return;
    }

    if (!window.Trades || typeof window.Trades.getBuffer !== "function") {
      return;
    }

    var buffer = window.Trades.getBuffer();
    if (!Array.isArray(buffer) || buffer.length === 0) {
      return;
    }

    var trades = buffer.slice(-MAX_DOTS);
    var spacing = w / MAX_DOTS;
    var qtySorted = trades
      .map(function (t) {
        return t.qty;
      })
      .sort(function (a, b) {
        return a - b;
      });
    var p50 = qtySorted[Math.floor(qtySorted.length * 0.5)] || 0.01;
    var p85 = qtySorted[Math.floor(qtySorted.length * 0.85)] || 0.1;
    var p97 = qtySorted[Math.floor(qtySorted.length * 0.97)] || 1;

    ctx.globalAlpha = 0.85;

    for (var i = trades.length - 1; i >= 0; i -= 1) {
      var trade = trades[i];
      var price = typeof trade.price === "number" ? trade.price : parseFloat(trade.price);
      var qty = typeof trade.qty === "number" ? trade.qty : parseFloat(trade.qty);
      if (!Number.isFinite(price) || !Number.isFinite(qty)) {
        continue;
      }

      var newestOffset = trades.length - 1 - i;
      var x = w - newestOffset * spacing;
      var y = priceToY(price, params);
      if (y === null || y < 0 || y > h) {
        continue;
      }

      ctx.beginPath();
      ctx.fillStyle = trade.side === "buy" ? "#00c853" : "#ff1744";
      var radius;
      if (qty >= p97) radius = 10;
      else if (qty >= p85) radius = 6;
      else if (qty >= p50) radius = 3.5;
      else radius = 2;
      ctx.arc(x, y, radius, 0, Math.PI * 2);
      ctx.fill();
    }

    ctx.globalAlpha = 1;
  }

  function frame() {
    render();
    rafId = window.requestAnimationFrame(frame);
  }

  function init() {
    if (initialized) {
      return;
    }

    canvas = ensureOverlayCanvas();
    if (!canvas) {
      return;
    }

    ctx = canvas.getContext("2d");
    if (!ctx) {
      return;
    }

    initialized = true;
    if (rafId === null) {
      rafId = window.requestAnimationFrame(frame);
    }
  }

  window.DotsRenderer = {
    init: init,
  };

  document.addEventListener("DOMContentLoaded", function () {
    window.setTimeout(function () {
      window.DotsRenderer.init();
    }, 0);
  });
})();
