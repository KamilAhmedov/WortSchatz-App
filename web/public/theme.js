/* Paints the right background before anything loads (no white flash).
   A separate file, not an inline script: the app's security policy allows no inline code. */
try {
  var th = String(localStorage.getItem("ws-theme") || "").replace(/"/g, "");
  document.documentElement.dataset.theme = th === "light" ? "light" : "dark";
} catch (e) {
  document.documentElement.dataset.theme = "dark";
}
