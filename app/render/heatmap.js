(function () {
  var MAX_COLS = 500;
  var PRICE_LEVELS = 200;
  var PRICE_RANGE_PERCENT = 0.003;
  var BG_COLOR = "#0d0d0d";

  var columns = [];
  var lastBestBid = null;
  var lastBestAsk = null;

  var canvas = null;
  var ctx = null;
  var initialized = false;
  var rafId = null;
  var priceTrail = [];
  var MAX_TRAIL = 500;
  var columnTimes = [];

  function toNumber(value) {
    var n = typeof value === "string" ? parseFloat(value) : value;
    return Number.isFinite(n) ? n : null;
  }

  function getBboPrices() {
    var bbo = window.__bbo;
    var bid = null;
    var ask = null;

    if (bbo && Array.isArray(bbo.bid) && bbo.bid.length > 0) {
      bid = toNumber(bbo.bid[0]);
    }
    if (bbo && Array.isArray(bbo.ask) && bbo.ask.length > 0) {
      ask = toNumber(bbo.ask[0]);
    }

    if (bid === null && lastBestBid !== null) {
      bid = lastBestBid;
    }
    if (ask === null && lastBestAsk !== null) {
      ask = lastBestAsk;
    }

    return { bid: bid, ask: ask };
  }

  function getMidPrice() {
    var bbo = getBboPrices();
    if (bbo.bid !== null && bbo.ask !== null) {
      return (bbo.bid + bbo.ask) / 2;
    }
    if (bbo.bid !== null) {
      return bbo.bid;
    }
    if (bbo.ask !== null) {
      return bbo.ask;
    }
    if (lastBestBid !== null) {
      return lastBestBid;
    }
    if (columns.length > 0) {
      var lastCol = columns[columns.length - 1];
      if (lastCol.prices && lastCol.prices.length > 0) {
        return lastCol.prices[lastCol.prices.length - 1];
      }
    }
    return null;
  }

  function levelPriceForIndex(minPrice, tickSize, levelIdx) {
    return minPrice + levelIdx * tickSize;
  }

  function findNearestQty(col, targetPrice, tolerance) {
    var prices = col.prices;
    var qtys = col.qtys;
    var lo = 0;
    var hi = prices.length - 1;
    var mid;

    while (lo <= hi) {
      mid = (lo + hi) >> 1;
      if (prices[mid] < targetPrice) lo = mid + 1;
      else hi = mid - 1;
    }

    var best = 0;
    var bestDiff = tolerance + 1;
    for (var k = lo - 1; k <= lo + 1; k++) {
      if (k < 0 || k >= prices.length) continue;
      var diff = Math.abs(prices[k] - targetPrice);
      if (diff <= tolerance && diff < bestDiff) {
        bestDiff = diff;
        best = qtys[k];
      }
    }
    return best;
  }

  function getIntensityColor(intensity) {
    if (intensity <= 0) return null;
    if (intensity < 0.05) return null;
    if (intensity < 0.15) return "rgba(120, 60, 0, 0.6)";
    if (intensity < 0.35) return "rgba(200, 100, 0, 0.75)";
    if (intensity < 0.6) return "rgba(255, 160, 0, 0.85)";
    if (intensity < 0.85) return "rgba(255, 220, 50, 0.95)";
    return "rgba(255, 255, 220, 1)";
  }

  function drawBackground(width, height) {
    ctx.fillStyle = BG_COLOR;
    ctx.fillRect(0, 0, width, height);
  }

  function priceToY(price, minPrice, tickSize, rowHeight, height) {
    var idx = (price - minPrice) / tickSize;
    if (!Number.isFinite(idx)) {
      return null;
    }
    return height - idx * rowHeight;
  }

  function drawBboLines(minPrice, tickSize, rowHeight, width, height) {
    var bbo = getBboPrices();

    if (bbo.bid !== null) {
      var bidY = priceToY(bbo.bid, minPrice, tickSize, rowHeight, height);
      if (bidY !== null && bidY >= 0 && bidY <= height) {
        ctx.beginPath();
        ctx.strokeStyle = "rgba(0, 255, 120, 0.9)";
        ctx.lineWidth = 2;
        ctx.moveTo(0, bidY);
        ctx.lineTo(width, bidY);
        ctx.stroke();
      }
    }

    if (bbo.ask !== null) {
      var askY = priceToY(bbo.ask, minPrice, tickSize, rowHeight, height);
      if (askY !== null && askY >= 0 && askY <= height) {
        ctx.beginPath();
        ctx.strokeStyle = "rgba(255, 50, 50, 0.9)";
        ctx.lineWidth = 2;
        ctx.moveTo(0, askY);
        ctx.lineTo(width, askY);
        ctx.stroke();
      }
    }
  }

  function drawPriceTrail(minPrice, tickSize, rowHeight, width, height) {
    if (priceTrail.length < 2) return;
    var spacing = width / MAX_COLS;
    ctx.beginPath();
    ctx.strokeStyle = "rgba(0, 220, 100, 0.6)";
    ctx.lineWidth = 1.5;
    var started = false;
    for (var i = 0; i < priceTrail.length; i++) {
      var x =
        (i - (MAX_TRAIL - priceTrail.length)) * spacing +
        (MAX_COLS - MAX_TRAIL) * spacing;
      var y = priceToY(priceTrail[i], minPrice, tickSize, rowHeight, height);
      if (y === null || y < 0 || y > height) {
        started = false;
        continue;
      }
      if (!started) {
        ctx.moveTo(x, y);
        started = true;
      } else {
        ctx.lineTo(x, y);
      }
    }
    ctx.stroke();
  }

  function formatPrice(price) {
    if (price >= 1000) return Math.round(price).toString();
    if (price >= 1) return price.toFixed(2);
    if (price >= 0.1) return price.toFixed(4);
    if (price >= 0.01) return price.toFixed(5);
    if (price >= 0.001) return price.toFixed(6);
    return price.toFixed(8);
  }

  function drawPriceAxis(minPrice, tickSize, rowHeight, width, height, colWidth) {
    ctx.font = "12px monospace";
    ctx.fillStyle = "rgba(200,200,200,0.7)";
    ctx.textAlign = "right";
    ctx.textBaseline = "middle";

    for (var i = 0; i < PRICE_LEVELS; i += 20) {
      var price = levelPriceForIndex(minPrice, tickSize, i);
      var y = height - i * rowHeight;
      if (y < 0 || y > height) {
        continue;
      }
      ctx.fillText(formatPrice(price), width - 5, y);
    }

    ctx.font = "10px monospace";
    ctx.fillStyle = "rgba(150,150,150,0.5)";
    ctx.textAlign = "center";
    var timeStep = 50;
    for (var ti = 0; ti < columnTimes.length; ti += timeStep) {
      var tx = ti * colWidth;
      var td = new Date(columnTimes[ti]);
      var tLabel =
        td.getHours() +
        ":" +
        String(td.getMinutes()).padStart(2, "0") +
        ":" +
        String(td.getSeconds()).padStart(2, "0");
      ctx.fillText(tLabel, tx, height - 12);
      ctx.beginPath();
      ctx.strokeStyle = "rgba(100,100,100,0.3)";
      ctx.lineWidth = 0.5;
      ctx.moveTo(tx, 0);
      ctx.lineTo(tx, height);
      ctx.stroke();
    }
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

    drawBackground(w, h);

    if (columns.length === 0) {
      return;
    }

    var midPrice = getMidPrice();
    if (midPrice === null || !Number.isFinite(midPrice) || midPrice <= 0) {
      return;
    }

    var totalRange = midPrice * PRICE_RANGE_PERCENT * 2;
    var tickSize = totalRange / PRICE_LEVELS;
    if (!Number.isFinite(tickSize) || tickSize <= 0) {
      return;
    }

    var minPrice = midPrice - midPrice * PRICE_RANGE_PERCENT;
    var colWidth = w / MAX_COLS;
    var rowHeight = h / PRICE_LEVELS;
    var tolerance = tickSize / 2;

    window.__heatmapParams = {
      minPrice: minPrice,
      tickSize: tickSize,
      rowHeight: rowHeight,
      height: h,
    };

    var maxQty = 0;
    for (var c = 0; c < columns.length; c += 1) {
      if (columns[c].maxQty > maxQty) maxQty = columns[c].maxQty;
    }

    if (!Number.isFinite(maxQty) || maxQty <= 0) {
      drawPriceTrail(minPrice, tickSize, rowHeight, w, h);
      drawBboLines(minPrice, tickSize, rowHeight, w, h);
      drawPriceAxis(minPrice, tickSize, rowHeight, w, h, colWidth);
      return;
    }

    for (var colIdx = 0; colIdx < columns.length; colIdx += 1) {
      var col = columns[colIdx];
      var x = colIdx * colWidth;

      for (var level = 0; level < PRICE_LEVELS; level += 1) {
        var levelPrice = levelPriceForIndex(minPrice, tickSize, level);
        var qty = findNearestQty(col, levelPrice, tolerance);
        if (qty <= 0) {
          continue;
        }

        var intensity = qty / maxQty;
        if (intensity <= 0) {
          continue;
        }

        var isWall = false;
        if (intensity > 0.5) {
          var wallCount = 0;
          var checkStart = Math.max(0, colIdx - 10);
          for (var wc = checkStart; wc < colIdx; wc++) {
            var wQty = findNearestQty(columns[wc], levelPrice, tolerance);
            if (wQty / maxQty > 0.4) wallCount++;
          }
          if (wallCount >= 8) isWall = true;
        }

        var color = isWall
          ? "rgba(255, 255, 255, 0.95)"
          : getIntensityColor(intensity);
        if (!color) {
          continue;
        }

        var y = h - (level + 1) * rowHeight;
        ctx.fillStyle = color;
        ctx.fillRect(x, y, colWidth + 0.5, rowHeight + 0.5);
      }
    }

    drawPriceTrail(minPrice, tickSize, rowHeight, w, h);
    drawBboLines(minPrice, tickSize, rowHeight, w, h);
    drawPriceAxis(minPrice, tickSize, rowHeight, w, h, colWidth);
  }

  function frame() {
    render();
    rafId = window.requestAnimationFrame(frame);
  }

  function buildColumnFromBook(bids, asks) {
    var col = new Map();

    for (var i = 0; i < bids.length; i += 1) {
      var bid = bids[i];
      if (!bid || bid.length < 2) {
        continue;
      }
      var bidPriceStr = String(bid[0]);
      var bidQty = toNumber(bid[1]);
      if (bidQty !== null && bidQty > 0) {
        col.set(bidPriceStr, bidQty);
      }
    }

    for (var j = 0; j < asks.length; j += 1) {
      var ask = asks[j];
      if (!ask || ask.length < 2) {
        continue;
      }
      var askPriceStr = String(ask[0]);
      var askQty = toNumber(ask[1]);
      if (askQty !== null && askQty > 0) {
        col.set(askPriceStr, askQty);
      }
    }

    var priceArr = [];
    col.forEach(function (qty, priceStr) {
      priceArr.push([parseFloat(priceStr), qty]);
    });
    priceArr.sort(function (a, b) {
      return a[0] - b[0];
    });
    return {
      prices: new Float64Array(
        priceArr.map(function (x) {
          return x[0];
        })
      ),
      qtys: new Float64Array(
        priceArr.map(function (x) {
          return x[1];
        })
      ),
      maxQty:
        priceArr.length > 0
          ? Math.max.apply(
              null,
              priceArr.map(function (x) {
                return x[1];
              })
            )
          : 0,
    };
  }

  function init() {
    if (initialized) {
      return;
    }

    canvas = document.getElementById("heatmap-canvas");
    if (!canvas) {
      return;
    }

    ctx = canvas.getContext("2d");
    if (!ctx) {
      return;
    }

    window.onOrderBookUpdate = function (bids, asks) {
      if (!window.__bbo) {
        window.__bbo = {};
      }
      window.__bbo.bid = Array.isArray(bids) && bids.length ? bids[0] : undefined;
      window.__bbo.ask = Array.isArray(asks) && asks.length ? asks[0] : undefined;

      if (Array.isArray(bids) && bids.length > 0) {
        lastBestBid = toNumber(bids[0][0]);
      }
      if (Array.isArray(asks) && asks.length > 0) {
        lastBestAsk = toNumber(asks[0][0]);
      }

      var col = buildColumnFromBook(Array.isArray(bids) ? bids : [], Array.isArray(asks) ? asks : []);
      columns.push(col);
      if (columns.length > MAX_COLS) {
        columns.shift();
      }

      if (window.WallTracker && typeof window.WallTracker.onDepthUpdate === "function") {
        window.WallTracker.onDepthUpdate(
          Array.isArray(bids) ? bids : [],
          Array.isArray(asks) ? asks : []
        );
      }
      columnTimes.push(Date.now());
      if (columnTimes.length > MAX_COLS) columnTimes.shift();

      var bbo = getBboPrices();
      if (bbo.bid !== null) {
        priceTrail.push(bbo.bid);
        if (priceTrail.length > MAX_TRAIL) priceTrail.shift();
      }
    };

    initialized = true;
    if (rafId === null) {
      rafId = window.requestAnimationFrame(frame);
    }
  }

  window.HeatmapRenderer = {
    init: init,
  };

  document.addEventListener("DOMContentLoaded", function () {
    window.setTimeout(function () {
      window.HeatmapRenderer.init();
    }, 0);
  });
})();
