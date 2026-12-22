/* Backups e restauração — base de recargas (histórico por obra), matriz financeira
   (versões anteriores) e backup diário automático. Restaurar sempre guarda a
   versão atual antes (RPC atômica / gatilho do banco), então é reversível. */
(function () {
  "use strict";
  const { fmt, esc } = UBY;
  const ACTION = { before_upsert: "antes de uma importação", before_restore: "antes de uma restauração", before_clear: "antes de limpar a base", month_correction: "antes de corrigir mês", remove_file: "antes de remover planilha", undo_import: "antes de desfazer importação" };
  const ui = { tab: "recargas", work: "", busy: false, msg: "", err: "" };
  const cache = { history: new Map(), matrix: null, matrixErr: "", snaps: null, snapsErr: "" };
  const readBridge = () => window.UBY_SUPABASE;
  const TABS = [["recargas", "Base de recargas"], ["matriz", "Matriz financeira"], ["diario", "Backup diário"]];
  // Quem gravou, em linguagem simples (o robô de importação usa um e-mail próprio).
  const who = email => !email ? "—" : /\+robo@/i.test(email) ? "Robô de importação" : email;
  const ago = iso => {
    const min = Math.max(0, Math.round((Date.now() - new Date(iso)) / 60000));
    if (!Number.isFinite(min)) return "";
    return min < 60 ? `há ${min} min` : min < 48 * 60 ? `há ${Math.floor(min / 60)} h` : `há ${Math.floor(min / 1440)} dias`;
  };
  const size = obj => { try { const kb = JSON.stringify(obj).length / 1024; return kb >= 1024 ? `${fmt.n1(kb / 1024)} MB` : `${fmt.int(Math.max(1, kb))} KB`; } catch (_) { return "—"; } };
  // Resumo no topo da aba: quantas versões há e de quando são (a mais nova e a mais antiga).
  const summary = (rows, key = "created_at", extra = "") => rows.length ? `<div class="bk-sum">
      <div class="mini"><span class="k">Versões guardadas</span><strong>${fmt.int(rows.length)}</strong></div>
      <div class="mini"><span class="k">Mais recente</span><strong>${fmt.dt(rows[0][key])}</strong><small>${esc(ago(rows[0][key]))}</small></div>
      <div class="mini"><span class="k">Mais antiga da lista</span><strong>${fmt.dt(rows.at(-1)[key])}</strong><small>${esc(ago(rows.at(-1)[key]))}</small></div>${extra}</div>` : "";

  // Gravação sem página antiga (migração 14/11/2026): cada chamada à ponte roda dentro de
  // UBY_SUPABASE.comGravacao("backups"), que só libera as tabelas do escopo com esta tela aberta.
  const gravando = new Proxy({}, { get(_, k) {
    const v = window.UBY_SUPABASE?.[k];
    return typeof v === "function" ? (...a) => window.UBY_SUPABASE.comGravacao("backups", () => v.apply(window.UBY_SUPABASE, a)) : v;
  } });
  function writer() { return Promise.resolve(gravando); }

  const works = () => {
    const seen = new Map();
    UBY.data("financeStations").forEach(s => { if (!seen.has(s.workId)) seen.set(s.workId, s.workName); });
    return [...seen.entries()].map(([id, name]) => ({ id, name }));
  };

  async function loadHistory(target, workId) {
    try {
      const { data, error } = await readBridge().client().from("obra_recargas_historico")
        .select("id,obra_id,acao,origem,recargas_count,arquivos_count,usuario_email,base_updated_at,created_at")
        .eq("obra_id", workId).order("created_at", { ascending: false }).limit(40);
      if (error) throw error;
      cache.history.set(workId, { rows: data || [] });
    } catch (err) { cache.history.set(workId, { rows: [], error: err.message }); }
    render(target);
  }
  async function loadMatrix(target) {
    try { cache.matrix = await readBridge().listMatrixHistory("shared-costs", 60); cache.matrixErr = ""; }
    catch (err) { cache.matrix = []; cache.matrixErr = err.message; }
    render(target);
  }
  async function loadSnaps(target) {
    try { cache.snaps = await readBridge().listPlatformSnapshots(40); cache.snapsErr = ""; }
    catch (err) { cache.snaps = []; cache.snapsErr = err.message; }
    render(target);
  }
  async function act(target, label, fn) {
    if (ui.busy) return;
    ui.busy = true; ui.err = ""; ui.msg = `${label}…`; render(target);
    try { ui.msg = await fn(); }
    catch (err) { ui.err = `${label}: ${err.message}`; ui.msg = ""; }
    ui.busy = false; render(target);
  }
  const download = (name, data) => {
    const url = URL.createObjectURL(new Blob([JSON.stringify(data, null, 2)], { type: "application/json" }));
    const a = document.createElement("a"); a.href = url; a.download = name; a.click();
    setTimeout(() => URL.revokeObjectURL(url), 60000);
  };
  const matrixSummary = p => {
    const nd = p?.networkDistribution || {};
    const ledger = Object.entries(nd.paymentLedger || {}).filter(([, v]) => v?.status && v.status !== "pendente").map(([k, v]) => `${k} ${v.status}`);
    return `${(p?.matrizCosts || []).length} custo(s) · ${(nd.investors || []).length} cotista(s) · cota ${fmt.brl(nd.quotaValue || 0)}${nd.taxRatePct ? ` · imposto ${nd.taxRatePct}%` : ""}${ledger.length ? ` · ${ledger.join(", ")}` : ""}`;
  };

  function recargasTab(target) {
    const list = works();
    if (!list.some(w => w.id === ui.work)) ui.work = list[0]?.id || "";
    const h = cache.history.get(ui.work);
    if (!h && ui.work) loadHistory(target, ui.work);
    return `<section class="section"><div class="section-head"><div><p class="kicker">Base de recargas</p><h2>Versões guardadas por obra</h2>
        <p>Toda importação, correção ou remoção guarda antes a versão anterior da base. Restaurar volta a base daquela obra exatamente como estava — e a versão atual também fica guardada, então dá para desfazer.</p></div>
        <label class="bk-pick"><span>Obra</span><select class="select" id="bkWork">${list.map(w => `<option value="${esc(w.id)}" ${w.id === ui.work ? "selected" : ""}>${esc(w.name)}</option>`).join("")}</select></label></div>
      ${!list.length ? `<div class="note">Nenhuma obra com recargas carregada ainda. Espere os dados terminarem de carregar ou importe a primeira planilha em ${UBY.jump("#/importar", "Importar planilhas")}.</div>` : !h ? `<div class="loading"><div class="spinner"></div><h2>Lendo versões</h2></div>` : h.error ? `<div class="note">Não foi possível ler as versões desta obra agora (${esc(h.error)}). <button class="btn ghost" type="button" id="bkRetry">Tentar de novo</button></div>` : `
      ${summary(h.rows, "created_at", `<a class="mini bk-go" href="#/importar/${encodeURIComponent(ui.work)}"><span class="k">Planilhas desta obra</span><strong>Abrir em Importar →</strong><small>ver o que já foi importado</small></a>`)}
      <div class="table-wrap bk-table"><table><thead><tr><th>Guardada em</th><th>Motivo</th><th class="num">Recargas na versão</th><th class="num">Mudou depois</th><th class="num">Planilhas</th><th>Quem</th><th></th></tr></thead><tbody>
        ${h.rows.map((r, i) => {
          // A versão guardada é a base ANTES da gravação: a diferença para a versão seguinte (ou a anterior da lista) é o que aquela gravação mudou.
          const next = i > 0 ? h.rows[i - 1] : null, d = next ? Number(next.recargas_count || 0) - Number(r.recargas_count || 0) : null;
          return `<tr><td><strong>${fmt.dt(r.created_at)}</strong><small>${esc(ago(r.created_at))}</small></td><td>${esc(ACTION[r.acao] || r.acao || "—")}</td>
          <td class="num">${fmt.int(r.recargas_count)}</td><td class="num">${d === null ? `<small title="Compare com a base atual da obra">—</small>` : d === 0 ? `<small>igual</small>` : `<span class="badge ${d > 0 ? "ok" : "bad"}">${d > 0 ? "+" : "−"}${fmt.int(Math.abs(d))}</span>`}</td>
          <td class="num">${fmt.int(r.arquivos_count)}</td><td title="${esc(r.usuario_email || "")}">${esc(who(r.usuario_email))}</td>
          <td class="num"><button class="btn" type="button" data-restore="${esc(r.id)}" data-when="${esc(fmt.dt(r.created_at))}" data-n="${esc(fmt.int(r.recargas_count))}" ${ui.busy ? "disabled" : ""}>Restaurar</button></td></tr>`; }).join("") || `<tr><td colspan="7" class="empty">Nenhuma versão guardada para esta obra ainda. A primeira aparece na próxima importação.</td></tr>`}
      </tbody></table></div>
      ${h.rows.length >= 40 ? `<p class="bk-foot">Mostrando as 40 versões mais recentes desta obra.</p>` : ""}`}
    </section>`;
  }
  function matrixTab(target) {
    if (!cache.matrix) loadMatrix(target);
    return `<section class="section"><div class="section-head"><div><p class="kicker">Matriz financeira</p><h2>Versões anteriores de custos, cotas, impostos e fechamentos</h2>
        <p>Cada alteração guarda a versão anterior (até 400). Restaurar substitui a matriz atual pela versão escolhida; a atual vai para o histórico antes.</p></div></div>
      ${!cache.matrix ? `<div class="loading"><div class="spinner"></div><h2>Lendo versões</h2></div>` : cache.matrixErr ? `<div class="note">Não foi possível ler as versões da matriz agora (${esc(cache.matrixErr)}). <button class="btn ghost" type="button" id="bkRetry">Tentar de novo</button></div>` : `
      ${summary(cache.matrix, "created_at", `<a class="mini bk-go" href="#/parametros/matriz"><span class="k">Matriz atual</span><strong>Abrir custos centrais →</strong><small>cotas e impostos ficam em Parâmetros</small></a>`)}
      <div class="table-wrap bk-table"><table><thead><tr><th>Guardada em</th><th>Conteúdo</th><th class="num">Tamanho</th><th>Quem alterou depois</th><th></th></tr></thead><tbody>
        ${cache.matrix.map(v => `<tr><td><strong>${fmt.dt(v.created_at)}</strong><small>versão de ${fmt.dt(v.updated_at_anterior)}</small></td><td style="white-space:normal">${esc(matrixSummary(v.payload))}</td><td class="num">${size(v.payload)}</td><td title="${esc(v.usuario_email || "")}">${esc(who(v.usuario_email))}</td>
          <td style="white-space:nowrap"><button class="btn ghost" type="button" data-mdown="${esc(v.id)}">Baixar</button> <button class="btn" type="button" data-mrestore="${esc(v.id)}" data-when="${esc(fmt.dt(v.created_at))}" ${ui.busy ? "disabled" : ""}>Restaurar</button></td></tr>`).join("") || `<tr><td colspan="5" class="empty">Nenhuma versão anterior ainda. A primeira aparece quando um custo central, cota ou imposto for alterado.</td></tr>`}
      </tbody></table></div>`}
    </section>`;
  }
  function dailyTab(target) {
    if (!cache.snaps) loadSnaps(target);
    return `<section class="section"><div class="section-head"><div><p class="kicker">Backup diário automático</p><h2>Cópia completa da plataforma, todo dia às 03h30</h2>
        <p>Obras, fases, tarefas, documentos, matriz financeira, parâmetros dos carregadores e documentos financeiros. Fica guardado por 90 dias. Baixe o arquivo de vez em quando para ter uma cópia fora da plataforma.</p></div></div>
      ${!cache.snaps ? `<div class="loading"><div class="spinner"></div><h2>Lendo backups</h2></div>` : cache.snapsErr ? `<div class="note">Não foi possível ler os backups diários agora (${esc(cache.snapsErr)}). <button class="btn ghost" type="button" id="bkRetry">Tentar de novo</button></div>` : `
      ${(() => { const last = cache.snaps[0], h = last ? (Date.now() - new Date(last.created_at)) / 3600000 : 0;
        return summary(cache.snaps, "created_at", last ? `<div class="mini"><span class="k">Situação</span><strong><span class="badge ${h > 30 ? "bad" : "ok"}">${h > 30 ? "atrasado" : "em dia"}</span></strong><small>${h > 30 ? "o último backup tem mais de um dia: avise o suporte" : "o backup de hoje já foi feito"}</small></div>` : ""); })()}
      <div class="table-wrap bk-table"><table><thead><tr><th>Data</th><th>Origem</th><th class="num">Partes</th><th></th></tr></thead><tbody>
        ${cache.snaps.map(s => `<tr><td><strong>${fmt.dt(s.created_at)}</strong><small>${esc(ago(s.created_at))}</small></td><td>${esc(s.origin === "automatic_daily_database_backup" ? "Backup diário automático" : s.origin || "manual")}</td><td class="num">${fmt.int(s.keys_count)}</td>
          <td class="num"><button class="btn" type="button" data-sdown="${esc(s.id)}" ${ui.busy ? "disabled" : ""}>Baixar cópia</button></td></tr>`).join("") || `<tr><td colspan="4" class="empty">Nenhum backup diário encontrado. O backup automático ainda não está ligado no banco: peça ao suporte técnico para ativar (arquivo banco/01_protecao_27092026.sql).</td></tr>`}
      </tbody></table></div>`}
    </section>`;
  }

  // Rota: #/backups/<aba>/<obra> (ex.: #/backups/recargas/<id da obra>, #/backups/matriz, #/backups/diario).
  function render(target, params) {
    if (!location.hash.startsWith("#/backups")) return;
    if (params && TABS.some(([k]) => k === params[0])) { ui.tab = params[0]; if (ui.tab === "recargas" && params[1]) ui.work = params[1]; }
    const body = ui.tab === "matriz" ? matrixTab(target) : ui.tab === "diario" ? dailyTab(target) : recargasTab(target);
    target.innerHTML = `
      <div class="hero"><div><p class="eyebrow">Entrada de dados · segurança</p><h1>Backups e restauração</h1>
        <p class="lead">Volte a base de recargas de uma obra ou a matriz financeira para uma versão anterior, e baixe a cópia diária completa da plataforma.</p></div>
        <div class="callout"><strong>Restaurar é reversível</strong><small>A versão atual sempre é guardada antes de restaurar: se não ficar bom, dá para voltar.</small></div></div>
      ${ui.busy ? `<div class="bk-msg warn" role="status"><span class="spinner"></span>${esc(ui.msg || "Trabalhando…")}</div>` : ui.err ? `<div class="bk-msg bad" role="alert"><strong>Não deu certo.</strong> ${esc(ui.err)}</div>` : ui.msg ? `<div class="bk-msg ok" role="status"><strong>Pronto.</strong> ${esc(ui.msg)}</div>` : ""}
      <div class="toolbar"><div class="seg" id="bkTabs">${TABS.map(([k, l]) => `<button type="button" data-tab="${k}" class="${ui.tab === k ? "on" : ""}">${l}</button>`).join("")}</div></div>
      ${body}`;
    target.querySelectorAll("#bkTabs button").forEach(b => b.onclick = () => { ui.tab = b.dataset.tab; ui.msg = ""; ui.err = ""; history.replaceState(null, "", `#/backups/${ui.tab}`); render(target); });
    const sel = target.querySelector("#bkWork"); if (sel) sel.onchange = () => { ui.work = sel.value; render(target); };
    const retry = target.querySelector("#bkRetry");
    if (retry) retry.onclick = () => { if (ui.tab === "matriz") cache.matrix = null; else if (ui.tab === "diario") cache.snaps = null; else cache.history.delete(ui.work); render(target); };
    target.querySelectorAll("[data-restore]").forEach(b => b.onclick = () => {
      const obra = works().find(w => w.id === ui.work)?.name || "esta obra";
      if (!confirm(`RESTAURAR A BASE DE RECARGAS\n\nObra: ${obra}\nVoltar para a versão de: ${b.dataset.when} (${b.dataset.n} recargas)\n\nO que acontece: as recargas desta obra voltam a ser exatamente as daquela versão. O que foi importado depois dela sai da base.\n\nA versão atual é guardada antes e pode ser restaurada depois, nesta mesma lista.\n\nConfirma?`)) return;
      act(target, "Restauração da base", async () => {
        const w = await writer();
        const res = await w.restoreRechargeHistorySnapshot(ui.work, b.dataset.restore);
        cache.history.delete(ui.work);
        document.getElementById("refreshButton")?.click();
        return `Base restaurada: ${fmt.int(res.charges ?? 0)} recargas, ${fmt.int(res.files ?? 0)} planilhas. Os números estão sendo recalculados.`;
      });
    });
    target.querySelectorAll("[data-mrestore]").forEach(b => b.onclick = () => {
      if (!confirm(`RESTAURAR A MATRIZ FINANCEIRA\n\nVoltar para a versão de: ${b.dataset.when}\n\nO que acontece: custos centrais, cotas, cotistas, impostos e fechamentos voltam a ser os daquela versão. O que foi alterado depois dela se perde na matriz atual.\n\nA versão atual vai para o histórico antes e pode ser restaurada depois.\n\nConfirma?`)) return;
      act(target, "Restauração da matriz", async () => {
        const w = await writer();
        const res = await w.restoreMatrixVersion(b.dataset.mrestore);
        cache.matrix = null;
        document.getElementById("refreshButton")?.click();
        return `Matriz restaurada para ${fmt.dt(res.restoredFrom)}.`;
      });
    });
    target.querySelectorAll("[data-mdown]").forEach(b => b.onclick = () => { const v = cache.matrix.find(x => String(x.id) === b.dataset.mdown); download(`matriz-${String(v.created_at).slice(0, 16).replace(/[:T]/g, "-")}.json`, v.payload); });
    target.querySelectorAll("[data-sdown]").forEach(b => b.onclick = () => act(target, "Download do backup", async () => {
      const s = await readBridge().platformSnapshot(b.dataset.sdown);
      download(`backup-uby-${String(s.created_at).slice(0, 10)}.json`, s.payload);
      return "Arquivo baixado.";
    }));
  }

  UBY.register("backups", { render });
})();
