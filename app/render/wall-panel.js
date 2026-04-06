(function () {
  var initialized = false;
  var timerId = null;
  var panelEl = null;

  function formatPrice(price) {
    if (price >= 1000) return Math.round(price).toString();
    if (price >= 1) return price.toFixed(2);
    if (price >= 0.1) return price.toFixed(4);
    if (price >= 0.01) return price.toFixed(5);
    if (price >= 0.001) return price.toFixed(6);
    return price.toFixed(8);
  }

  function statusClass(status) {
    if (status === "new_wall") return "new-wall";
    return status;
  }

  function statusText(status) {
    if (status === "new_wall") return "NEW WALL";
    if (status === "partially_absorbed") return "PARTIAL";
    return String(status || "").toUpperCase();
  }

  function sideColor(side) {
    return side === "bid" ? "#00ff88" : "#ff4d4d";
  }

  function render() {
    if (!panelEl) {
      return;
    }
    if (!window.WallTracker || typeof window.WallTracker.getEvents !== "function") {
      panelEl.textContent = "";
      return;
    }

    var events = window.WallTracker.getEvents();
    var slice = events.slice(-12);

    panelEl.textContent = "";

    for (var i = 0; i < slice.length; i += 1) {
      var evt = slice[i];
      var card = document.createElement("div");
      var cls = statusClass(evt.status);
      card.className = "wp-event " + cls;

      var top = document.createElement("div");
      top.className = "wp-label";
      top.textContent = evt.side === "bid" ? "BID" : "ASK";
      top.style.color = sideColor(evt.side);

      var middle = document.createElement("div");
      middle.className = "wp-status " + cls;
      middle.textContent = statusText(evt.status);

      var price = document.createElement("div");
      price.className = "wp-price";
      price.textContent = formatPrice(evt.price);

      var delta = document.createElement("div");
      delta.className = "wp-delta";
      delta.textContent = "|" + formatPrice(Math.abs(evt.deltaQty || 0));

      card.appendChild(top);
      card.appendChild(middle);
      card.appendChild(price);
      card.appendChild(delta);
      panelEl.appendChild(card);
    }
  }

  function init() {
    if (initialized) {
      return;
    }

    panelEl = document.getElementById("wall-panel");
    if (!panelEl) {
      return;
    }

    initialized = true;
    render();
    timerId = window.setInterval(render, 200);
  }

  window.WallPanel = {
    init: init,
  };

  document.addEventListener("DOMContentLoaded", function () {
    window.setTimeout(function () {
      window.WallPanel.init();
    }, 0);
  });
})();
