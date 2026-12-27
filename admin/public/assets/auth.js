/* Hail Games — login e primeiro acesso do painel.
   Envia JSON para /api/login ou /api/setup; em sucesso o servidor define o
   cookie de sessão (HttpOnly, SameSite=Strict) e devolve o token CSRF. */
(function () {
  "use strict";
  var form = document.getElementById("auth-form");
  if (!form) return;
  var page = document.body.getAttribute("data-page") === "setup" ? "setup" : "login";
  var endpoint = page === "setup" ? "/api/setup" : "/api/login";
  var submit = form.querySelector('button[type="submit"]');
  var errorBox = document.getElementById("auth-error");
  var pw = document.getElementById("password");
  var pw2 = document.getElementById("password2");
  var busy = false;

  function showError(msg) {
    if (!errorBox) return;
    errorBox.textContent = msg;
    errorBox.hidden = false;
  }
  function clearError() {
    if (errorBox) { errorBox.hidden = true; errorBox.textContent = ""; }
  }
  function setBusy(on) {
    busy = on;
    if (submit) {
      submit.disabled = on;
      submit.textContent = on ? (page === "setup" ? "Criando administrador…" : "Entrando…") : (page === "setup" ? "Criar administrador e entrar" : "Entrar no painel");
    }
  }

  form.addEventListener("submit", function (e) {
    e.preventDefault();
    if (busy) return;
    clearError();
    var password = pw ? pw.value : "";
    if (page === "setup") {
      if (password.length < 10) { showError("A senha precisa ter pelo menos 10 caracteres."); if (pw) pw.focus(); return; }
      if (pw2 && pw2.value !== password) { showError("As duas senhas não são iguais. Digite a mesma senha nos dois campos."); if (pw2) pw2.focus(); return; }
    } else if (!password) {
      showError("Digite a senha do administrador.");
      if (pw) pw.focus();
      return;
    }
    setBusy(true);
    fetch(endpoint, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      credentials: "same-origin",
      body: JSON.stringify({ password: password })
    }).then(function (res) {
      return res.text().then(function (text) {
        var data = null;
        try { data = text ? JSON.parse(text) : null; } catch (err) { data = null; }
        if (res.ok) {
          window.location.replace("/admin");
          return;
        }
        var msg = (data && data.error) || "Não foi possível concluir. Tente novamente.";
        if (res.status === 429) {
          var ra = Number(res.headers.get("Retry-After") || 0);
          msg = "Muitas tentativas de login. " + (ra > 0 ? "Aguarde " + Math.ceil(ra / 60) + " minuto(s) e tente de novo." : "Tente novamente mais tarde.");
        } else if (res.status === 409 && page === "setup") {
          msg = "O administrador já foi configurado. Vá para a tela de login.";
          var link = document.createElement("a");
          link.href = "/admin/login";
          link.textContent = " Ir para o login";
          if (errorBox) { errorBox.textContent = msg; errorBox.hidden = false; errorBox.appendChild(link); }
          setBusy(false);
          return;
        }
        showError(msg);
        setBusy(false);
        if (pw) { pw.value = ""; pw.focus(); }
        if (pw2) pw2.value = "";
      });
    }).catch(function () {
      showError("Falha de conexão com o servidor. Verifique se o painel está no ar e tente novamente.");
      setBusy(false);
    });
  });
})();
