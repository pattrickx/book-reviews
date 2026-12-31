(function () {
  "use strict";

  let toastTimer;
  const MENSAGEM_ERRO = "Não foi possível concluir a solicitação. Tente novamente.";

  function toast(texto, botao, acao, falhou) {
    let caixa = document.getElementById("toast");
    if (!caixa) {
      caixa = document.createElement("div");
      caixa.id = "toast";
      caixa.className = "toast";
      caixa.setAttribute("role", "status");
      caixa.setAttribute("aria-live", "polite");
      caixa.hidden = true;
      document.body.append(caixa);
    }
    clearTimeout(toastTimer);
    caixa.replaceChildren();
    const textoEl = document.createElement("span");
    textoEl.textContent = String(texto ?? "");
    caixa.append(textoEl);
    caixa.classList.toggle("falhou", !!falhou);
    if (botao) {
      const button = document.createElement("button");
      button.type = "button";
      button.textContent = String(botao);
      button.addEventListener("click", function () {
        caixa.hidden = true;
        if (typeof acao === "function") acao();
      });
      caixa.append(button);
    }
    caixa.hidden = false;
    if (!falhou) toastTimer = setTimeout(function () { caixa.hidden = true; }, 8000);
  }

  function urlLogin(destino) {
    return "/login.html?next=" + encodeURIComponent(destino);
  }

  async function temSessao() {
    try {
      const resposta = await fetch("/api/auth/session", {
        method: "GET", credentials: "include", cache: "no-store"
      });
      if (resposta.status === 200) return "logado";
      if (resposta.status === 401) return "visitante";
      return "erro";
    } catch (_) {
      return "erro";
    }
  }

  function mensagemDetail(detail, status) {
    if (typeof detail === "string" && detail.trim()) return detail;
    if (Array.isArray(detail)) {
      return detail.map(function (item) {
        if (!item || typeof item !== "object") return String(item ?? "");
        const loc = Array.isArray(item.loc) ? item.loc.filter((part) => typeof part === "string" || typeof part === "number") : [];
        const msg = typeof item.msg === "string" ? item.msg : "Campo inválido";
        return loc.length ? loc.join(".") + ": " + msg : msg;
      }).filter(Boolean).join("; ") || fallback(status);
    }
    if (detail && typeof detail === "object") {
      if (Array.isArray(detail.reasons)) return typeof detail.detail === "string" ? detail.detail : fallback(status);
      if (typeof detail.detail === "string" && detail.detail.trim()) return detail.detail;
    }
    return fallback(status);
  }

  function fallback(status) {
    if (status === 401) return "Sua sessão terminou. Entre novamente.";
    if (status === 404) return "O conteúdo solicitado não foi encontrado.";
    if (status === 409) return "Não foi possível salvar por causa de um conflito.";
    if (status === 422) return "Confira os campos informados.";
    if (status === 503) return "Serviço temporariamente indisponível. Tente novamente.";
    return MENSAGEM_ERRO;
  }

  async function api(metodo, caminho, corpo) {
    const opcoes = {
      method: metodo,
      credentials: "include",
      cache: "no-store",
      headers: { Accept: "application/json" }
    };
    if (corpo !== undefined) {
      opcoes.headers["Content-Type"] = "application/json";
      opcoes.body = JSON.stringify(corpo);
    }
    let resposta;
    try {
      resposta = await fetch(caminho, opcoes);
    } catch (_) {
      throw { status: 0, detail: "Não foi possível conectar. Verifique sua conexão e tente novamente.", reasons: [] };
    }

    const texto = await resposta.text().catch(() => "");
    let dados = null;
    if (texto.trim()) {
      try { dados = JSON.parse(texto); } catch (_) { dados = null; }
    }
    if (!resposta.ok) {
      const raw = dados && typeof dados === "object" ? dados.detail : null;
      const reasons = raw && typeof raw === "object" && Array.isArray(raw.reasons) ? raw.reasons : [];
      const detail = resposta.status === 422 && Array.isArray(raw)
        ? raw.filter((item) => item && typeof item === "object").map((item) => ({
          loc: Array.isArray(item.loc) ? item.loc.slice() : [],
          msg: typeof item.msg === "string" ? item.msg : "Campo inválido",
          type: typeof item.type === "string" ? item.type : ""
        }))
        : mensagemDetail(raw, resposta.status);
      throw { status: resposta.status, detail, reasons };
    }
    return dados;
  }

  async function sair() {
    try {
      const resultado = await api("POST", "/api/auth/logout");
      if (!resultado || resultado.ok !== true) throw new Error("logout sem confirmação");
      location.assign("/reviews");
    } catch (_) {
      toast("Não foi possível sair. Tente novamente.", null, null, true);
    }
  }

  window.LivrinhoComum = { temSessao, urlLogin, sair, toast, api };
})();
