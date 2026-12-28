/* Hail Games — painel PHP: só realce progressivo (contagem de palavras).
   O painel funciona inteiro sem JavaScript. */
(function () {
  "use strict";
  var area = document.querySelector("[data-wordcount]");
  var out = document.querySelector("[data-wordcount-out]");
  if (!area || !out) return;
  function update() {
    var words = area.value.trim() ? area.value.trim().split(/\s+/).length : 0;
    out.textContent = "Texto atual: " + words.toLocaleString("pt-BR") +
      " palavras (publicar exige 300; artigos de lançamento, 800).";
  }
  area.addEventListener("input", update);
  update();
})();
