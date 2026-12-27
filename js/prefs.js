/* Hail Games — preferências locais (lidas em <head>, antes do body pintar).
   Chaves em localStorage (nada sai deste navegador):
   - hail-textsize: "normal" (padrão) | "grande"  → html[data-textsize="grande"] (raiz 112.5%)
   - hail-reduce-motion: "1" → html[data-reduce-motion="1"] (desliga transições/animações e o canvas)
   - hail-nye-enabled: "0" desliga o efeito de ano novo (padrão: ligado no período)
   - hail-theme: "claro" (padrão) | "escuro" → html[data-theme="escuro"] (modo noturno)
   Expõe window.HailPrefs para a tela de configurações. */
(function () {
  "use strict";
  var KEYS = ["hail-textsize", "hail-reduce-motion", "hail-nye-enabled", "hail-nye-paused", "hail-theme"];

  function get(key, fallback) {
    try {
      var v = window.localStorage.getItem(key);
      return v === null ? fallback : v;
    } catch (e) {
      return fallback;
    }
  }

  function set(key, value) {
    try {
      if (value === null) window.localStorage.removeItem(key);
      else window.localStorage.setItem(key, String(value));
    } catch (e) { /* storage indisponível: vale só para a sessão */ }
    apply();
    window.dispatchEvent(new CustomEvent("hail-prefs-change", { detail: { key: key, value: value } }));
  }

  function clearAll() {
    try {
      KEYS.forEach(function (k) { window.localStorage.removeItem(k); });
      window.sessionStorage.removeItem("hail-nye-paused");
    } catch (e) { /* ignora */ }
    apply();
    window.dispatchEvent(new CustomEvent("hail-prefs-change", { detail: { key: "all", value: null } }));
  }

  function apply() {
    var root = document.documentElement;
    if (get("hail-textsize", "normal") === "grande") root.setAttribute("data-textsize", "grande");
    else root.removeAttribute("data-textsize");
    if (get("hail-reduce-motion", "0") === "1") root.setAttribute("data-reduce-motion", "1");
    else root.removeAttribute("data-reduce-motion");
    var dark = get("hail-theme", "claro") === "escuro";
    if (dark) root.setAttribute("data-theme", "escuro");
    else root.removeAttribute("data-theme");
    var meta = document.querySelector('meta[name="theme-color"]');
    if (meta) meta.setAttribute("content", dark ? "#171310" : "#F7F7F5");
  }

  apply();
  window.HailPrefs = { KEYS: KEYS, get: get, set: set, clearAll: clearAll, apply: apply };
})();
