(function () {
  var PRICE_LEVELS = 200;

  var canvas = null;
  var ctx = null;
  var initialized = false;
  var rafId = null;

  function ensureOverlayCanvas() {
    var existing = document.getElementById("cob-canvas");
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
    overlay.id = "cob-canvas";
    overlay.style.position = "absolute";
    overlay.style.top = "0";
    overlay.style.right = "0";
    overlay.style.width = "12%";
    overlay.style.height = "100%";
    overlay.style.pointerEvents = "none";

    parent.appendChild(overlay);
    return overlay;
  }

  function toPriceKey(price) {
    return String(price);
  }

  function getBboBidPrice() {
    var bbo = window.__bbo;
    if (!bbo || !Array.isArray(bbo.bid) || !bbo.bid.length) {
      return null;
    }
    var price = parseFloat(bbo.bid[0]);
    return Number.isFinite(price) ? price : null;
  }

  function priceToY(price, minPrice, tickSize, rowHeight, height) {
    var idx = (price - minPrice) / tickSize;
    if (!Number.isFinite(idx)) {
      return null;
    }
    return height - (idx + 1) * rowHeight;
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
    if (
      !params ||
      typeof params.minPrice !== "number" ||
      typeof params.tickSize !== "number" ||
      typeof params.rowHeight !== "number" ||
      typeof params.height !== "number"
    ) {
      return;
    }

    if (!window.OrderBook || typeof window.OrderBook.getState !== "function") {
      return;
    }

    var state = window.OrderBook.getState();
    if (!state || !(state.bids instanceof Map) || !(state.asks instanceof Map)) {
      return;
    }

    var minPrice = params.minPrice;
    var tickSize = params.tickSize;
    var rowHeight = params.rowHeight;
    var drawHeight = Math.min(h, params.height);

    var maxQty = 0;
    var bidEntries = [];
    var askEntries = [];

    state.bids.forEach(function (qty, priceStr) {
      var price = parseFloat(priceStr);
      if (!Number.isFinite(price)) return;
      if (price < minPrice || price > minPrice + PRICE_LEVELS * tickSize) return;
      if (qty > maxQty) maxQty = qty;
      bidEntries.push({ price: price, qty: qty });
    });

    state.asks.forEach(function (qty, priceStr) {
      var price = parseFloat(priceStr);
      if (!Number.isFinite(price)) return;
      if (price < minPrice || price > minPrice + PRICE_LEVELS * tickSize) return;
      if (qty > maxQty) maxQty = qty;
      askEntries.push({ price: price, qty: qty });
    });

    if (maxQty <= 0) {
      ctx.beginPath();
      ctx.strokeStyle = "rgba(255,255,255,0.3)";
      ctx.lineWidth = 0.5;
      ctx.moveTo(w / 2, 0);
      ctx.lineTo(w / 2, drawHeight);
      ctx.stroke();
      return;
    }

    var halfW = w / 2;

    for (var bi = 0; bi < bidEntries.length; bi += 1) {
      var be = bidEntries[bi];
      var y = priceToY(be.price, minPrice, tickSize, rowHeight, drawHeight);
      if (y === null || y + rowHeight < 0 || y > drawHeight) {
        continue;
      }

      var bidNorm = be.qty > 0 ? be.qty / maxQty : 0;
      var bidW = bidNorm * halfW;
      var bidIsWall = bidNorm > 0.6;

      if (bidW > 0) {
        ctx.fillStyle = bidIsWall ? "rgba(0, 255, 120, 0.9)" : "rgba(0, 200, 100, 0.6)";
        ctx.fillRect(halfW - bidW, y, bidW, rowHeight);
      }

      if (bidIsWall) {
        ctx.beginPath();
        ctx.strokeStyle = "rgba(0, 255, 120, 0.4)";
        ctx.lineWidth = 0.5;
        ctx.moveTo(0, y + rowHeight / 2);
        ctx.lineTo(w, y + rowHeight / 2);
        ctx.stroke();
      }
    }

    for (var ai = 0; ai < askEntries.length; ai += 1) {
      var ae = askEntries[ai];
      var ay = priceToY(ae.price, minPrice, tickSize, rowHeight, drawHeight);
      if (ay === null || ay + rowHeight < 0 || ay > drawHeight) {
        continue;
      }

      var askNorm = ae.qty > 0 ? ae.qty / maxQty : 0;
      var askW = askNorm * halfW;
      var askIsWall = askNorm > 0.6;

      if (askW > 0) {
        ctx.fillStyle = askIsWall ? "rgba(255, 80, 80, 0.9)" : "rgba(255, 60, 60, 0.6)";
        ctx.fillRect(halfW, ay, askW, rowHeight);
      }

      if (askIsWall) {
        ctx.beginPath();
        ctx.strokeStyle = "rgba(255, 80, 80, 0.4)";
        ctx.lineWidth = 0.5;
        ctx.moveTo(0, ay + rowHeight / 2);
        ctx.lineTo(w, ay + rowHeight / 2);
        ctx.stroke();
      }
    }

    ctx.beginPath();
    ctx.strokeStyle = "rgba(255,255,255,0.3)";
    ctx.lineWidth = 0.5;
    ctx.moveTo(halfW, 0);
    ctx.lineTo(halfW, drawHeight);
    ctx.stroke();

    var bidPrice = getBboBidPrice();
    if (bidPrice !== null) {
      var bidY = priceToY(bidPrice, minPrice, tickSize, rowHeight, drawHeight);
      if (bidY !== null && bidY >= 0 && bidY <= drawHeight) {
        ctx.beginPath();
        ctx.strokeStyle = "rgba(255, 200, 0, 0.8)";
        ctx.lineWidth = 1;
        ctx.moveTo(0, bidY + rowHeight / 2);
        ctx.lineTo(w, bidY + rowHeight / 2);
        ctx.stroke();
      }
    }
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

  window.CobRenderer = {
    init: init,
  };

  document.addEventListener("DOMContentLoaded", function () {
    window.setTimeout(function () {
      window.CobRenderer.init();
    }, 0);
  });
})();
