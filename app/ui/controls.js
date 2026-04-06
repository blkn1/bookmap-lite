(function () {
  function formatTime(ms) {
    var d = new Date(ms);
    var hh = String(d.getHours()).padStart(2, "0");
    var mm = String(d.getMinutes()).padStart(2, "0");
    var ss = String(d.getSeconds()).padStart(2, "0");
    return hh + ":" + mm + ":" + ss;
  }

  function setConnectedUI(connectBtn, symbolInput, isConnected) {
    connectBtn.textContent = isConnected ? "Disconnect" : "Connect";
    symbolInput.disabled = isConnected;
    window.__bookmapConnected = isConnected;
  }

  document.addEventListener("DOMContentLoaded", function () {
    var symbolInput = document.getElementById("symbol-input");
    var connectBtn = document.getElementById("connect-btn");
    var tape = document.getElementById("tape");

    if (!symbolInput || !connectBtn || !tape) {
      return;
    }

    if (typeof window.__bookmapConnected !== "boolean") {
      window.__bookmapConnected = false;
    }

    if (typeof window.__bbo === "undefined") {
      window.__bbo = { bid: undefined, ask: undefined };
    }

    setConnectedUI(connectBtn, symbolInput, window.__bookmapConnected);

    function handleConnectToggle() {
      if (window.__bookmapConnected) {
        if (window.OrderBook && typeof window.OrderBook.disconnect === "function") {
          window.OrderBook.disconnect();
        }
        if (window.Trades && typeof window.Trades.disconnect === "function") {
          window.Trades.disconnect();
        }
        setConnectedUI(connectBtn, symbolInput, false);
        return;
      }

      var symbol = String(symbolInput.value || "").trim().toUpperCase();
      if (!symbol) {
        return;
      }

      if (window.OrderBook && typeof window.OrderBook.connect === "function") {
        window.OrderBook.connect(symbol);
      }
      if (window.Trades && typeof window.Trades.connect === "function") {
        window.Trades.connect(symbol);
      }

      setConnectedUI(connectBtn, symbolInput, true);
    }

    connectBtn.addEventListener("click", handleConnectToggle);

    symbolInput.addEventListener("keydown", function (event) {
      if (event.key === "Enter") {
        handleConnectToggle();
      }
    });

    window.onTradeUpdate = function (trade) {
      var row = document.createElement("div");
      var side = String(trade.side || "").toLowerCase();

      row.style.display = "flex";
      row.style.gap = "10px";
      row.style.fontFamily = "monospace";
      row.style.whiteSpace = "pre";
      row.style.color = side === "buy" ? "#00c853" : "#ff1744";

      var line =
        formatTime(trade.time) +
        "  " +
        side.toUpperCase() +
        "  " +
        String(trade.price) +
        "  " +
        String(trade.qty);

      row.textContent = line;
      tape.prepend(row);

      while (tape.children.length > 100) {
        tape.removeChild(tape.lastElementChild);
      }
    };

    window.onOrderBookError = function (msg) {
      console.error("[OB]", msg);
      connectBtn.textContent = "Error - Retry?";
      window.__bookmapConnected = false;
      symbolInput.disabled = false;
    };

    window.onTradesError = function (msg) {
      console.error("[TR]", msg);
    };
  });
})();
