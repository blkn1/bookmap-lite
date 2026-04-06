(function () {
  var pendingTrades = [];
  var PENDING_WINDOW_MS = 1000;

  var prevBids = new Map();
  var prevAsks = new Map();

  var wallEvents = [];
  var MAX_EVENTS = 100;
  var WALL_QTY_THRESHOLD = 0;

  function getTickSize() {
    if (window.__heatmapParams && typeof window.__heatmapParams.tickSize === "number") {
      return window.__heatmapParams.tickSize;
    }
    return 0;
  }

  function getTolerance(price, tickSize) {
    if (tickSize > 0) {
      return tickSize * 2;
    }
    return Math.abs(price) * 0.001;
  }

  function cleanupPendingTrades(now) {
    var cutoff = now - PENDING_WINDOW_MS;
    pendingTrades = pendingTrades.filter(function (t) {
      return t.time >= cutoff;
    });
  }

  function findMatchingPendingTrade(price, requiredQty, tickSize) {
    var tolerance = getTolerance(price, tickSize);

    for (var i = 0; i < pendingTrades.length; i += 1) {
      var tr = pendingTrades[i];
      if (tr.consumed) {
        continue;
      }
      if (Math.abs(tr.price - price) <= tolerance && tr.qty >= requiredQty) {
        return tr;
      }
    }

    return null;
  }

  function classifyDelta(prevQty, newQty, price, tickSize, threshold) {
    var delta = newQty - prevQty;
    if (delta === 0) {
      return null;
    }

    if (delta < 0) {
      var absDelta = Math.abs(delta);
      var match = findMatchingPendingTrade(price, absDelta * 0.3, tickSize);
      if (match) {
        match.consumed = true;
        return "absorbed";
      }
      return "canceled";
    }

    if (prevQty === 0) {
      return newQty > threshold ? "new_wall" : null;
    }

    return "refill";
  }

  function pushEvent(evt) {
    wallEvents.push(evt);
    if (wallEvents.length > MAX_EVENTS) {
      wallEvents.shift();
    }

    if (evt.status === "absorbed" || evt.status === "canceled" || evt.status === "new_wall") {
      console.log(
        "[WT] " +
          evt.side +
          " " +
          evt.price +
          " " +
          evt.status +
          " delta:" +
          evt.deltaQty.toFixed(4) +
          " prev:" +
          evt.prevQty.toFixed(4)
      );
    }
  }

  function processSide(sideName, prevMap, nextMap, tickSize, now, threshold) {
    var keys = new Set();

    prevMap.forEach(function (_qty, priceStr) {
      keys.add(priceStr);
    });
    nextMap.forEach(function (_qty, priceStr) {
      keys.add(priceStr);
    });

    keys.forEach(function (priceStr) {
      var price = parseFloat(priceStr);
      if (!Number.isFinite(price)) {
        return;
      }

      var prevQty = prevMap.get(priceStr) || 0;
      var newQty = nextMap.get(priceStr) || 0;
      var delta = newQty - prevQty;

      if (delta === 0) {
        return;
      }

      var levelQtyRef = Math.max(prevQty, newQty);
      if (levelQtyRef <= threshold) {
        return;
      }

      var status = classifyDelta(prevQty, newQty, price, tickSize, threshold);
      if (!status) {
        return;
      }

      pushEvent({
        time: now,
        side: sideName,
        price: price,
        status: status,
        deltaQty: delta,
        prevQty: prevQty,
        newQty: newQty,
      });
    });
  }

  function toMap(levels) {
    var m = new Map();
    for (var i = 0; i < levels.length; i += 1) {
      var level = levels[i];
      if (!level || level.length < 2) {
        continue;
      }
      var priceStr = String(level[0]);
      var qty = typeof level[1] === "number" ? level[1] : parseFloat(level[1]);
      if (!Number.isFinite(qty) || qty <= 0) {
        continue;
      }
      m.set(priceStr, qty);
    }
    return m;
  }

  function computeThreshold(bidsMap, asksMap) {
    var maxQty = 0;
    bidsMap.forEach(function (qty) {
      if (qty > maxQty) {
        maxQty = qty;
      }
    });
    asksMap.forEach(function (qty) {
      if (qty > maxQty) {
        maxQty = qty;
      }
    });
    return maxQty * 0.2;
  }

  function onDepthUpdate(bids, asks) {
    var now = Date.now();
    cleanupPendingTrades(now);

    var nextBids = toMap(Array.isArray(bids) ? bids : []);
    var nextAsks = toMap(Array.isArray(asks) ? asks : []);

    WALL_QTY_THRESHOLD = computeThreshold(nextBids, nextAsks);

    var tickSize = getTickSize();

    processSide("bid", prevBids, nextBids, tickSize, now, WALL_QTY_THRESHOLD);
    processSide("ask", prevAsks, nextAsks, tickSize, now, WALL_QTY_THRESHOLD);

    prevBids = nextBids;
    prevAsks = nextAsks;
  }

  function onTrade(price, qty, side) {
    var p = parseFloat(price);
    var q = parseFloat(qty);
    if (!Number.isFinite(p) || !Number.isFinite(q) || q <= 0) {
      return;
    }

    pendingTrades.push({
      price: p,
      qty: q,
      side: side,
      time: Date.now(),
      consumed: false,
    });

    cleanupPendingTrades(Date.now());
  }

  function getEvents() {
    return wallEvents.slice();
  }

  function getLastEvent() {
    return wallEvents.length ? wallEvents[wallEvents.length - 1] : null;
  }

  function clear() {
    pendingTrades = [];
    prevBids = new Map();
    prevAsks = new Map();
    wallEvents = [];
    WALL_QTY_THRESHOLD = 0;
  }

  window.WallTracker = {
    onDepthUpdate: onDepthUpdate,
    onTrade: onTrade,
    getEvents: getEvents,
    getLastEvent: getLastEvent,
    clear: clear,
  };
})();
