/* Hail Games — tema do painel: reaproveita a preferência "hail-theme" do site
   (claro/escuro) para manter a mesma aparência. Roda antes do body pintar. */
(function () {
  "use strict";
  try {
    if (window.localStorage.getItem("hail-theme") === "escuro") {
      document.documentElement.setAttribute("data-theme", "escuro");
    }
  } catch (e) { /* storage indisponível: tema claro */ }
})();
