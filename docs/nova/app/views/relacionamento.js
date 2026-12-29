/*
  Relacionamento (#/relacionamento) — relatório de risco/perdido para o dono aprovar em lote e
  interruptor das mensagens automáticas (boas-vindas e esfriando). Tudo passa pela função wa-painel
  (ações relac_*, só administrador); a tela não lê nem grava tabelas direto.
*/
(function () {
  "use strict";
  const { esc, fmt } = UBY;
  const ETAPAS = [["risco", "Risco"], ["perdido", "Perdido"]];
  const ROTULO_ETAPA = { boas_vindas: "Boas-vindas", esfriando: "Esfriando", risco: "Risco", perdido: "Perdido" };
  const rotuloEtapa = e => ROTULO_ETAPA[e] || String(e);

  const ui = { estado: null, sel: new Set(), busy: false, msg: null };
  let target = null;

  const isAdmin = () => window.UBY?.state?.status?.user?.role === "admin";
  const naTela = () => /^#\/relacionamento(\/|$|\?)/.test(location.hash);

  // Separa o relatório por etapa e monta o rótulo de cada cliente.
  function agrupar(aguardando) {
    const out = { risco: [], perdido: [] };
    for (const it of aguardando || []) {
      if (!out[it.etapa]) continue;
      const rotulo = it.intervalo > 0 ? `${it.diasSem} dias sem recarga (costumava ${Math.max(1, Math.round(it.intervalo))})` : `${it.diasSem} dias sem recarga`;
      out[it.etapa].push({ ...it, rotulo });
    }
    return out;
  }
  window.UBY_RELAC = { agrupar, rotuloEtapa };

  async function client() {
    for (let i = 0; i < 100; i++) {
      try {
        const sb = window.UBY_SUPABASE?.client?.();
        if (sb) return sb;
      } catch (_) {}
      await new Promise(r => setTimeout(r, 300));
    }
    throw new Error("A conexão com o banco não abriu. Recarregue a página.");
  }
  async function api(acao, body = {}) {
    const sb = await client();
    const { data, error } = await sb.functions.invoke("wa-painel", { body: { acao, ...body } });
    if (error) {
      let m = error.message || String(error);
      try { const j = await error.context.json(); m = j.mensagem || j.message || j.msg || m; } catch (_) {}
      if (/401|jwt|unauthor/i.test(m)) m = "Sua sessão expirou. Entre de novo na plataforma.";
      throw new Error(m);
    }
    if (!data?.ok) throw new Error(data?.mensagem || "Não deu certo. Tente de novo.");
    return data;
  }

  const dt = v => v ? new Date(v).toLocaleString("pt-BR", { timeZone: "America/Sao_Paulo", day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" }) : "";
  const pct = (a, b) => b ? `${Math.round(a / b * 100)}%` : "—";

  async function load() {
    ui.estado = await api("relac_estado");
    // Marca todos, menos quem recebeu mensagem há pouco.
    ui.sel = new Set((ui.estado.aguardando || []).filter(i => !i.contatoRecente).map(i => i.id));
  }
  async function act(fn) {
    if (ui.busy) return;
    ui.busy = true; ui.msg = null; paint();
    try { ui.msg = { ok: true, text: await fn() }; }
    catch (err) { ui.msg = { ok: false, text: err.message || String(err) }; }
    finally { ui.busy = false; }
    paint();
  }

  function secao(titulo, itens) {
    const rows = itens.map(i => `<tr>
      <td><input type="checkbox" data-id="${i.id}" ${ui.sel.has(i.id) ? "checked" : ""} aria-label="Selecionar ${esc(i.nome || "cliente")}"></td>
      <td><strong>${esc(i.nome || "(sem nome)")}</strong>${i.contatoRecente ? ` <span class="badge warn">recebeu mensagem há pouco</span>` : ""}</td>
      <td>${esc(i.telefoneFmt || "")}</td><td>${esc(i.rotulo)}</td><td>${esc(i.local || "")}</td></tr>`).join("");
    return `<section class="section"><div class="section-head"><div><h2>${titulo} <small>(${fmt.int(itens.length)})</small></h2></div></div>
      ${itens.length ? `<div class="table-wrap" style="max-height:420px"><table><thead><tr><th></th><th>Cliente</th><th>Celular</th><th>Situação</th><th>Local</th></tr></thead><tbody>${rows}</tbody></table></div>`
        : `<p>Ninguém aguardando nesta etapa.</p>`}</section>`;
  }

  function resultado(r) {
    const linhas = Object.entries(r?.porEtapa || {});
    if (!linhas.some(([, v]) => v.enviados > 0)) return `<p>Ainda sem mensagens automáticas nos últimos 30 dias.</p>`;
    return `<div class="table-wrap"><table><thead><tr><th>Etapa</th><th class="num">Enviados</th><th class="num">Lidos</th><th class="num">Clicaram</th><th class="num">Voltaram</th></tr></thead><tbody>
      ${linhas.map(([e, v]) => `<tr><td>${esc(rotuloEtapa(e))}</td><td class="num">${fmt.int(v.enviados || 0)}</td>
        <td class="num">${fmt.int(v.lidos || 0)} <small>${pct(v.lidos, v.enviados)}</small></td><td class="num">${fmt.int(v.clicaram || 0)} <small>${pct(v.clicaram, v.enviados)}</small></td>
        <td class="num">${fmt.int(v.voltaram || 0)} <small>${pct(v.voltaram, v.enviados)}</small></td></tr>`).join("")}</tbody></table></div>`;
  }

  function paint() {
    if (!target || !naTela()) return;
    const e = ui.estado;
    const g = agrupar(e.aguardando);
    const rod = e.ultimaRodada, res = rod?.resumo || {};
    const nSel = [...ui.sel].filter(id => (e.aguardando || []).some(i => i.id === id)).length;
    const dis = ui.busy ? "disabled" : "";
    target.innerHTML = `
      <section class="section"><div class="section-head"><div><p class="kicker">Clientes e Clube</p><h2>Relacionamento</h2>
        <p>As boas-vindas ficam sempre ativas. O botão ao lado liga e desliga as outras mensagens automáticas; clientes em risco ou perdidos só saem depois da sua aprovação.</p></div>
        <div style="display:flex;gap:8px;flex-wrap:wrap;align-items:center">
          <label style="display:flex;gap:6px;align-items:center;font-weight:700"><input type="checkbox" id="rlAuto" ${e.auto.ativo ? "checked" : ""} ${dis}> Outras mensagens automáticas: ${e.auto.ativo ? "ligado" : "desligado"}</label>
          <button class="btn" id="rlAtualizar" type="button" ${dis}>Atualizar</button></div></div>
        ${ui.msg ? `<div class="note" style="margin-bottom:12px;border-color:${ui.msg.ok ? "var(--uby-green, #1f9d55)" : "var(--uby-red)"}">${esc(ui.msg.text)}</div>` : ""}
        ${res.dados_atrasados ? `<p><span class="badge warn">Recargas atrasadas: a rotina não enviou nada hoje</span></p>` : ""}
        ${res.linha_base ? `<div class="note" style="margin-bottom:12px">Primeira rodada: só registrou a situação atual dos clientes, sem enviar nada.</div>` : ""}
        <div class="kpis">
          ${UBY.kpi("Na fila", fmt.int(e.auto.naFila || 0), "aguardando envio")}
          ${UBY.kpi("Enviados hoje", fmt.int(e.auto.hoje || 0), `limite de ${fmt.int(e.auto.limite || 0)} por dia`)}
          ${UBY.kpi("Última rodada", rod ? dt(rod.em) : "—", res.dados_atrasados ? "dados atrasados" : "")}
        </div></section>
      ${ETAPAS.map(([id, t]) => secao(t, g[id])).join("")}
      <section class="section"><div style="display:flex;gap:8px;flex-wrap:wrap">
        <button class="btn primary" id="rlAprovar" type="button" ${dis || !nSel ? "disabled" : ""}>Aprovar e enviar (${fmt.int(nSel)})</button>
        <button class="btn" id="rlDescartar" type="button" ${dis || !nSel ? "disabled" : ""}>Descartar selecionados</button></div></section>
      <section class="section"><div class="section-head"><div><h2>Resultado de 30 dias</h2></div></div>${resultado(e.resultado30d)}</section>`;
    bind();
  }

  function selecionados() {
    const visiveis = new Set((ui.estado.aguardando || []).map(i => i.id));
    return [...ui.sel].filter(id => visiveis.has(id));
  }
  function atualizaBotoes() {
    const n = selecionados().length;
    const ap = target.querySelector("#rlAprovar"), de = target.querySelector("#rlDescartar");
    ap.textContent = `Aprovar e enviar (${fmt.int(n)})`;
    ap.disabled = ui.busy || !n; de.disabled = ui.busy || !n;
  }
  function bind() {
    const $ = s => target.querySelector(s);
    target.querySelectorAll("input[data-id]").forEach(c => c.onchange = () => {
      const id = Number(c.dataset.id);
      if (c.checked) ui.sel.add(id); else ui.sel.delete(id);
      atualizaBotoes();
    });
    $("#rlAtualizar").onclick = () => act(async () => { await load(); return "Atualizado."; });
    $("#rlAuto").onchange = async ev => {
      const ativo = ev.target.checked;
      if (ativo && !await UBY.confirm({ title: "Ligar as mensagens automáticas?", text: "A partir de agora boas-vindas e lembretes saem sozinhos.", ok: "Ligar" })) { ev.target.checked = false; return; }
      act(async () => { await api("relac_auto", { ativo }); ui.estado.auto.ativo = ativo; await load(); return ativo ? "Outras mensagens automáticas ligadas." : "Outras mensagens automáticas desligadas. As boas-vindas continuam."; });
    };
    $("#rlAprovar").onclick = () => act(async () => {
      const r = await api("relac_aprovar", { ids: selecionados() });
      await load();
      return `${fmt.int(r.enviados || 0)} enviados para a fila, ${fmt.int(r.pulados || 0)} pulados`;
    });
    $("#rlDescartar").onclick = () => act(async () => {
      const r = await api("relac_descartar", { ids: selecionados() });
      await load();
      return `${fmt.int(r.descartados || 0)} descartados`;
    });
  }

  async function render(el) {
    target = el;
    if (!isAdmin()) { el.innerHTML = `<p class="source-line">Só administradores</p>`; return; }
    el.innerHTML = `<div class="loading"><div class="spinner"></div><h2>Abrindo o relacionamento</h2><p>Lendo a fila e os resultados.</p></div>`;
    try { await load(); }
    catch (err) { if (naTela()) el.innerHTML = `<div class="loading"><h2>Não foi possível abrir o relacionamento</h2><p>${esc(err.message || err)}</p></div>`; return; }
    paint();
  }

  UBY.register("relacionamento", { render });
})();
