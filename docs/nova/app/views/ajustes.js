/* Ajustes — preferências deste aparelho: aparência, notificações, sessão e a cópia local dos dados.
   Não mexe em cálculo nenhum e não grava nada no banco (só a inscrição de notificações, em app/push.js). */
(function () {
  "use strict";
  const { fmt, esc } = UBY;
  const ROLE = { admin: "Administrador", engineering: "Engenharia", engenharia: "Engenharia", cotista: "Cotista", area: "Área parceira" };
  // Só o cache de recargas deste aparelho (refeito a partir da nuvem): a mesma limpeza do aviso "armazenamento cheio" da casca.
  const LOCAL_CACHE = ["uby-recargas-db-v1"];

  const session = () => { try { return JSON.parse(localStorage.getItem("uby-auth-session-v1") || "null"); } catch (_) { return null; } };
  const isNight = () => document.documentElement.dataset.theme === "night";
  const kb = n => n >= 1024 * 1024 ? `${fmt.n1(n / 1048576)} MB` : `${fmt.int(Math.max(n ? 1 : 0, n / 1024))} KB`;
  // Espaço usado pela plataforma no armazenamento do navegador (aproximado: 2 bytes por caractere).
  function storageUse() {
    let total = 0, cache = 0;
    try {
      for (let i = 0; i < localStorage.length; i++) {
        const k = localStorage.key(i), n = ((localStorage.getItem(k) || "").length + k.length) * 2;
        total += n;
        if (LOCAL_CACHE.includes(k)) cache += n;
      }
    } catch (_) { return null; }
    return { total, cache };
  }
  const installed = () => { try { return matchMedia("(display-mode: standalone)").matches || navigator.standalone === true; } catch (_) { return false; } };
  const row = (k, v, sub = "") => `<div class="aj-row"><span>${k}</span><strong>${v}</strong>${sub ? `<small>${sub}</small>` : ""}</div>`;

  function render(target) {
    if (!location.hash.startsWith("#/ajustes")) return;
    const s = session(), st = UBY.state.status || {}, use = storageUse(), night = isNight();
    const months = UBY.state.months || [];
    const mName = mk => UBY.state.api?.monthName?.(mk) || mk;
    const expira = s?.expiresAt ? new Date(s.expiresAt) : s?.loginAt ? new Date(new Date(s.loginAt).getTime() + 12 * 3600000) : null;
    const FX = window.UBY_FX || {}, fx = FX.choice || "", calm = matchMedia("(prefers-reduced-motion: reduce)").matches;
    const fxHint = calm ? "O sistema deste aparelho pede menos movimento, e isso vale mais que a escolha daqui. Para ver as animações, desligue essa opção no sistema."
      : fx === "lite" ? "Sem animações neste aparelho." : fx === "full" ? (FX.softwareRender ? "Animações ligadas. Este navegador está sem aceleração de vídeo, então só o fundo animado e os desfoques ficam desligados, para não travar. Se pesar, escolha Leves." : "Todas as animações ligadas.")
      : FX.softwareRender ? "No automático, as animações estão reduzidas: este navegador está sem aceleração de vídeo. Escolha Ligadas para ver mesmo assim." : "A plataforma escolhe conforme o aparelho.";
    target.innerHTML = `
      <div class="hero"><div><p class="eyebrow">Ajustes</p><h1>Ajustes deste aparelho</h1>
        <p class="lead">Preferências que valem só para o celular ou computador que você está usando agora. Nada aqui muda os números nem os lançamentos da plataforma.</p></div></div>

      <div class="aj-grid">
        <section class="section"><div class="section-head"><div><p class="kicker">Aparência</p><h2>Tema da plataforma</h2><p>Escolha como a plataforma aparece neste aparelho. Dá para trocar também pelo botão ${night ? "☀" : "☾"} no topo da tela.</p></div></div>
          <div class="aj-themes" role="radiogroup" aria-label="Tema">
            <button type="button" class="aj-theme light ${night ? "" : "on"}" data-theme-pick="light" role="radio" aria-checked="${!night}"><i aria-hidden="true"><b></b><b></b><b></b></i><strong>Claro</strong><small>Fundo claro, verde UBY</small></button>
            <button type="button" class="aj-theme night ${night ? "on" : ""}" data-theme-pick="night" role="radio" aria-checked="${night}"><i aria-hidden="true"><b></b><b></b><b></b></i><strong>Night</strong><small>Azul escuro, bom à noite</small></button>
          </div>
          <h3 class="aj-sub">Animações</h3>
          <div class="seg aj-fx" role="radiogroup" aria-label="Animações">${[["", "Automático"], ["full", "Ligadas"], ["lite", "Leves"]].map(([v, l]) => `<button type="button" data-fx-pick="${v}" role="radio" aria-checked="${fx === v}" class="${fx === v ? "on" : ""}">${l}</button>`).join("")}</div>
          <p class="aj-hint">${fxHint}</p>
        </section>

        <section class="section"><div class="section-head"><div><p class="kicker">Sua sessão</p><h2>${esc(s?.label || s?.email || "Sessão")}</h2><p>Quem está usando a plataforma neste aparelho.</p></div></div>
          <div class="aj-rows">
            ${row("E-mail", esc(s?.email || "—"))}
            ${row("Perfil", esc(ROLE[s?.role] || s?.role || "—"))}
            ${row("Entrou em", s?.loginAt ? fmt.dt(s.loginAt) : "—", expira && expira > Date.now() ? `a sessão vale até ${fmt.dt(expira)}` : "")}
            ${row("App instalado", installed() ? "Sim, aberto como aplicativo" : "Não, aberto no navegador", installed() ? "" : "no celular: menu do navegador → “Adicionar à tela inicial”")}
          </div>
          <div class="aj-actions"><button type="button" class="btn" id="ajLogout">Sair deste aparelho</button></div>
        </section>
      </div>

      <div id="ajPush"></div>

      <section class="section"><div class="section-head"><div><p class="kicker">Dados neste aparelho</p><h2>Cópia local e atualização</h2>
          <p>Para abrir rápido, a plataforma guarda neste aparelho uma cópia das recargas. A fonte oficial é sempre a base da UBY na nuvem.</p></div></div>
        <div class="aj-rows cols">
          ${row("Recargas carregadas", st.charges != null ? `${fmt.int(st.charges)} sessões` : "carregando…", UBY.state.full ? "histórico completo" : "só o mês atual por enquanto")}
          ${row("Período disponível", months.length ? `${esc(mName(months[0]))} a ${esc(mName(months.at(-1)))}` : "—", months.length ? `${months.length} ${months.length === 1 ? "mês" : "meses"}` : "")}
          ${row("Origem do que está na tela", st.fromCache ? "Cópia deste aparelho, conferida com a nuvem" : "Lido direto da nuvem", UBY.state.full ? "" : "o histórico completo ainda está chegando")}
          ${row("Espaço usado no navegador", use ? kb(use.total) : "—", use ? `${kb(use.cache)} são a cópia das recargas` : "")}
        </div>
        <div class="aj-actions">
          <button type="button" class="btn primary" id="ajRefresh">Atualizar os dados agora</button>
          <button type="button" class="btn" id="ajClear">Limpar a cópia local e recarregar</button>
          ${UBY.jump("#/backups", "Backups e restauração →", "Versões guardadas na nuvem")}
        </div>
        <p class="aj-hint">“Limpar a cópia local” apaga só a cópia das recargas deste aparelho; ela é baixada de novo da nuvem em seguida. Não apaga lançamentos, rascunhos nem o que está no banco. Use se a tela mostrar números antigos ou se o navegador avisar que está sem espaço.</p>
      </section>`;

    if (UBY.push) UBY.push.mount(target.querySelector("#ajPush"));
    target.querySelectorAll("[data-theme-pick]").forEach(b => b.onclick = () => {
      // Usa o mesmo botão do topo (a casca aplica o tema, guarda a escolha e redesenha a tela).
      if ((b.dataset.themePick === "night") !== isNight()) document.getElementById("themeButton")?.click();
    });
    target.querySelectorAll("[data-fx-pick]").forEach(b => b.onclick = () => {
      if (b.dataset.fxPick === fx) return;
      try { if (b.dataset.fxPick) localStorage.setItem("uby-fx-v1", b.dataset.fxPick); else localStorage.removeItem("uby-fx-v1"); } catch (_) { UBY.toast?.("Não consegui guardar a escolha neste navegador."); return; }
      location.reload(); // os efeitos são decididos ao abrir a página
    });
    target.querySelector("#ajLogout").onclick = async () => { if (await UBY.confirm({ title: "Sair da plataforma?", text: "Só neste aparelho.", ok: "Sair" })) document.getElementById("logoutButton")?.click(); };
    target.querySelector("#ajRefresh").onclick = () => { document.getElementById("refreshButton")?.click(); UBY.toast?.("Buscando os dados mais recentes na nuvem…"); };
    target.querySelector("#ajClear").onclick = async () => {
      if (!await UBY.confirm({ title: "Limpar a cópia deste aparelho?", text: "Nada é apagado do banco: as recargas são baixadas de novo e a página recarrega.\nSe houver algo sendo digitado em outra tela, salve antes.", ok: "Limpar" })) return;
      LOCAL_CACHE.forEach(k => { try { localStorage.removeItem(k); } catch (_) {} });
      location.reload();
    };
  }

  UBY.register("ajustes", { render });
})();
