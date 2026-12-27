/* Hail Games — páginas estáticas de artigo (posts/*.html):
   menu mobile, ano no rodapé, compartilhar (URL real da página). */
(function () {
  "use strict";
  var H = window.HailHelpers;
  if (!H) return;
  H.initMenu();
  H.initFooterYear();

  var pageUrl = window.location.href.split("#")[0];
  var title = document.title.replace(/\s— Hail Games$/, "");

  document.querySelectorAll("[data-share]").forEach(function (a) {
    var kind = a.getAttribute("data-share");
    if (kind === "whatsapp") {
      a.href = "https://wa.me/?text=" + encodeURIComponent(title + " " + pageUrl);
    } else if (kind === "telegram") {
      a.href = "https://t.me/share/url?url=" + encodeURIComponent(pageUrl) + "&text=" + encodeURIComponent(title);
    }
    if (a.getAttribute("href") && a.getAttribute("href") !== "#") {
      a.target = "_blank";
      a.rel = "noopener";
    }
  });

  var copyBtn = document.querySelector("[data-copy]");
  var feedback = document.querySelector("[data-share-feedback]");
  if (copyBtn) {
    copyBtn.addEventListener("click", function () {
      function fail() {
        if (feedback) {
          feedback.textContent = "Não foi possível copiar automaticamente. Copie manualmente: " + pageUrl;
        }
      }
      if (navigator.clipboard && navigator.clipboard.writeText) {
        navigator.clipboard.writeText(pageUrl).then(function () {
          if (feedback) feedback.textContent = "Link copiado.";
        }, fail);
      } else {
        fail();
      }
    });
  }
})();
