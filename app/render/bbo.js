(function () {
  var initialized = false;
  var timerId = null;
  var displayEl = null;

  function ensureDisplay() {
    var existing = document.getElementById("bbo-display");
    if (existing) {
      return existing;
    }

    var topbar = document.querySelector(".topbar");
    if (!topbar) {
      return null;
    }

    var span = document.createElement("span");
    span.id = "bbo-display";
    span.style.marginLeft = "auto";
    span.style.fontFamily = "monospace";
    span.style.fontSize = "13px";
    span.style.color = "#888";
    span.style.paddingRight = "12px";
    span.textContent = "—";

    topbar.appendChild(span);
    return span;
  }

  function toNumber(value) {
    var n = typeof value === "string" ? parseFloat(value) : value;
    return Number.isFinite(n) ? n : null;
  }

  function formatPrice(price) {
    if (price >= 1000) return Math.round(price).toString();
    if (price >= 1) return price.toFixed(2);
    if (price >= 0.1) return price.toFixed(4);
    if (price >= 0.01) return price.toFixed(5);
    if (price >= 0.001) return price.toFixed(6);
    return price.toFixed(8);
  }

  function getBidAsk() {
    var bbo = window.__bbo;
    if (!bbo) {
      return { bid: null, ask: null };
    }

    var bid = Array.isArray(bbo.bid) && bbo.bid.length ? toNumber(bbo.bid[0]) : null;
    var ask = Array.isArray(bbo.ask) && bbo.ask.length ? toNumber(bbo.ask[0]) : null;

    return { bid: bid, ask: ask };
  }

  function tick() {
    if (!displayEl) {
      return;
    }

    var ba = getBidAsk();
    if (ba.bid === null || ba.ask === null) {
      displayEl.textContent = "—";
      return;
    }

    var spread = ba.ask - ba.bid;
    displayEl.textContent =
      "Bid: " + formatPrice(ba.bid) +
      "  Ask: " + formatPrice(ba.ask) +
      "  Spread: " + formatPrice(spread);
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
    tick();
    timerId = window.setInterval(tick, 100);
  }

  window.BboDisplay = {
    init: init,
  };

  document.addEventListener("DOMContentLoaded", function () {
    window.setTimeout(function () {
      window.BboDisplay.init();
    }, 0);
  });
})();
