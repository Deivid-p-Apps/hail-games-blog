/* Hail Games — compatibilidade post.html?slug=<slug>.
   Slug válido → redireciona para posts/<slug>.html (página estática).
   Slug inválido/ausente → aviso amigável com <meta robots noindex> dinâmico. */
(function () {
  "use strict";
  var H = window.HailHelpers;
  if (H) {
    H.initMenu();
    H.initFooterYear();
  }

  var heading = document.getElementById("post-heading");
  var message = document.getElementById("post-message");
  var params = new URLSearchParams(window.location.search);
  var slug = params.get("slug") || "";
  var known = (window.HAIL_POSTS || []).some(function (p) { return p.slug === slug; });

  if (slug && known) {
    if (heading) heading.textContent = "Redirecionando para o artigo…";
    window.location.replace("posts/" + encodeURIComponent(slug) + ".html");
    return;
  }

  var meta = document.createElement("meta");
  meta.name = "robots";
  meta.content = "noindex";
  document.head.appendChild(meta);
  document.title = "Artigo não encontrado — Hail Games";
  if (heading) heading.textContent = "Artigo não encontrado";
  if (message) {
    message.textContent = slug
      ? "Não existe um artigo publicado com o endereço informado. Volte para a home e escolha um dos artigos em destaque ou no catálogo."
      : "Nenhum artigo foi especificado. As páginas de artigo agora vivem em posts/<slug>.html — volte para a home e escolha um título.";
  }
})();
