/*
  Parâmetros e custos — tela nova de edição financeira.
  Migração (13/11/2026): sem a plataforma original escondida. As contas vêm do núcleo
  (window.UBY_NUCLEO) e as gravações do editor sem tela (app/core/edicao.js, window.UBY_EDICAO),
  com as mesmas regras e o mesmo formato no banco. Gravação liberada só nesta tela, só para:
  parâmetros por carregador (obra_recargas_base, update), matriz/pagamentos/cotas
  (uby_financial_matrix), documentos financeiros e log de auditoria.
  Segurança: antes de gravar matriz/pagamentos/cotas, relê o bloco da nuvem —
  se a leitura falhar, nada é gravado (evita sobrescrever custos cadastrados).
*/
(function () {
  "use strict";
  const { fmt, esc, kpi } = UBY;
  const ui = { tab: "carregador", charger: "", month: "", edits: {}, rules: null, matrixMonth: "", editingCost: "", costForm: null, payMonth: new Date().toISOString().slice(0, 7), payForm: null, policyEdits: null, log: [] };
  let frame = null, readyPromise = null, busy = false, leftAt = 0;
  const STALE_MS = 20 * 60000;

  // ---------- motor (núcleo) e editor ----------
  // "w" continua sendo o motor para esta tela, mas agora é uma fachada sobre o núcleo da
  // janela principal: as regras são as mesmas; as gravações passam pelo editor sem tela,
  // que só grava com a tela Parâmetros aberta (UBY_SUPABASE.comGravacao("parametros")).
  const E = () => window.UBY_EDICAO;
  let lastWrite = Promise.resolve("");
  const track = p => { lastWrite = p; return p; };
  const SB_WRITES = new Set(["saveRechargeMetadata", "saveFinancialMatrix", "createFinanceDocument", "deleteFinanceDocument", "saveBankData", "publishDocument", "revokeDocument", "saveClubData"]);
  const sbFacade = new Proxy({}, { get(_, k) {
    const v = window.UBY_SUPABASE?.[k];
    if (typeof v !== "function") return v;
    return SB_WRITES.has(k) ? (...a) => E().gravar(() => v.apply(window.UBY_SUPABASE, a)) : v.bind(window.UBY_SUPABASE);
  } });
  const OVERRIDES = {
    UBY_SUPABASE: () => sbFacade,
    UBY_WRITE_SCOPE: () => (/^#\/parametros(\/|$)/.test(location.hash) ? "parametros" : ""),
    XLSX: () => window.XLSX, Uint8Array: () => window.Uint8Array, confirm: () => window.confirm.bind(window),
    getUbyChargerRows: () => (...a) => window.UBY_NUCLEO.state.getUbyChargerRows(...a),
    saveMatrizCosts: () => (list, opts) => (opts && opts.remote === false ? window.UBY_NUCLEO.saveMatrizCosts(list, opts) : track(E().salvarMatriz(list))),
    saveNetworkDistribution: () => (dist, opts) => (opts && opts.remote === false ? window.UBY_NUCLEO.saveNetworkDistribution(dist, opts) : track(E().salvarPolitica(dist))),
    removeMatrizCost: () => id => track(E().desativarCusto(id)),
    deleteMatrizCost: () => id => track(E().excluirCusto(id)),
    setScheduledPaymentStatus: () => (id, mk, status) => track(E().situacaoPagamento(id, mk, status)),
    toggleUbyOperation: () => (workId, key, on) => E().operacaoUby(workId, key, on)
  };
  const W = new Proxy({}, { get(_, k) {
    if (Object.prototype.hasOwnProperty.call(OVERRIDES, k)) return OVERRIDES[k]();
    const N = window.UBY_NUCLEO;
    if (N && k in N) return N[k];
    if (N && N.state && k in N.state) return N.state[k];
    return undefined;
  } });
  function engine() {
    if (readyPromise) return readyPromise;
    readyPromise = (async () => {
      for (let i = 0; i < 240 && !(window.UBY_NUCLEO && window.UBY_EDICAO && UBY.state.api); i++) await new Promise(r => setTimeout(r, 500));
      if (!window.UBY_EDICAO) throw new Error("O editor financeiro não carregou.");
      await UBY.state.api.waitForReady();
      try { await window.UBY_NUCLEO.ensureMatrizCostsLoaded(); } catch (_) {}
      frame = true;
      return W;
    })();
    readyPromise.catch(() => { readyPromise = null; });
    return readyPromise;
  }
  window.addEventListener("hashchange", () => {
    if (!location.hash.startsWith("#/parametros")) { linkOpened = ""; if (!leftAt) leftAt = Date.now(); }
  });
  // Sem moldura não há o que pré-carregar: o motor já é o da janela principal.
  (function preloadEngine() {
    return;
    const small = () => { try { return matchMedia("(max-width: 900px)").matches || !!navigator.connection?.saveData; } catch (_) { return true; } };
    let tries = 0;
    const wait = setInterval(() => {
      const done = performance.getEntriesByName("uby:tela2").length > 0;
      if (!done && ++tries < 180) return;
      clearInterval(wait);
      if (small()) return;
      setTimeout(() => (window.requestIdleCallback || (f => setTimeout(f, 0)))(() => { if (!frame && !document.hidden) { leftAt = Date.now(); engine().catch(() => {}); } }, { timeout: 8000 }), 3000);
    }, 1000);
  })();
  // Endereço cujo link já foi aplicado: salvar aciona o Atualizar do painel, que não pode refazer o salto.
  let linkOpened = "";
  const canWrite = w => w && w.UBY_WRITE_SCOPE === "parametros";
  const txt = el => (el?.textContent || "").replace(/\s+/g, " ").trim();
  const log = (msg, cls = "ok") => { ui.log.unshift({ at: new Date().toISOString(), msg, cls }); ui.log = ui.log.slice(0, 30); };
  const refreshPanels = () => document.getElementById("refreshButton")?.click();

  // Relê matriz + política de cotas da nuvem antes de qualquer gravação desse bloco.
  async function resyncMatrix(w) {
    const remote = await w.UBY_SUPABASE.loadFinancialMatrix();
    if (!remote || !Array.isArray(remote.matrizCosts)) throw new Error("Não consegui ler a matriz de custos na nuvem. Nada foi gravado, para não sobrescrever o que já existe.");
    w.saveMatrizCosts(remote.matrizCosts, { remote: false });
    if (remote.networkDistribution && Object.keys(remote.networkDistribution).length) w.saveNetworkDistribution(remote.networkDistribution, { remote: false });
    return remote;
  }
  async function awaitMatrixSave(w) {
    const r = await lastWrite;
    lastWrite = Promise.resolve("");
    return typeof r === "string" && r ? r : await E().esperarMatriz();
  }
  // Remove um pagamento programado do mês mk em diante: encerra no mês anterior (o histórico e o que foi
  // pago ficam); se nunca valeu antes de mk, apaga.
  async function endSchedPayment(w, id, mk) {
    await resyncMatrix(w);
    const list = w.loadMatrizCosts();
    const cur = list.find(c => c.id === id && c.scheduledPayment);
    if (!cur) throw new Error("Este pagamento não existe mais na nuvem. Nada foi gravado.");
    const [y, m] = mk.split("-").map(Number);
    const prev = `${m === 1 ? y - 1 : y}-${String(m === 1 ? 12 : m - 1).padStart(2, "0")}`;
    const keep = !cur.startMonth || cur.startMonth < mk;
    w.saveMatrizCosts(keep ? list.map(c => c.id === id ? { ...c, endMonth: c.endMonth && c.endMonth < prev ? c.endMonth : prev, updatedAt: new Date().toISOString() } : c) : list.filter(c => c.id !== id));
    const fb = await awaitMatrixSave(w);
    if (ui.payEditing === id) { ui.payEditing = ""; ui.payForm = null; }
    return keep ? `encerrado em ${UBY.state.api?.monthName?.(prev) || prev}` : (fb || "removido");
  }
  // Mescla um pagamento programado duplicado em outra conta (ex.: a fatura da Copel em Energia): o boleto
  // anexado, o agendamento no banco e os vínculos com o extrato passam para a conta que fica, e o
  // programado é removido daquele mês em diante.
  async function mergeSchedInto(w, from, toKey) {
    await w.UBY_SUPABASE.saveBankData(p => {
      const merged = { ...(p.merged || {}) }, scheduled = { ...(p.scheduled || {}) }, links = { ...(p.links || {}) };
      Object.keys(merged).forEach(k => { if (merged[k] === from.key) merged[k] = toKey; });
      merged[from.key] = toKey;
      if (scheduled[from.key]) { if (!scheduled[toKey]) scheduled[toKey] = scheduled[from.key]; delete scheduled[from.key]; }
      Object.keys(links).forEach(t => { if (links[t]?.bill === from.key) links[t] = { ...links[t], bill: toKey }; });
      return { statements: [], transactions: [], ...p, merged, scheduled, links };
    }, { acao: "bill_merged", conta: from.key, para: toKey });
    ui.cfSel?.delete(from.key);
    return endSchedPayment(w, from.billId, from.monthKey);
  }
  // Conta de energia (Copel, arrendamento, usina) pelo texto do boleto ou da conta.
  const ENERGY_RE = /copel|energia|arrend|usina|kwh|distribuidora/i;
  // Impostos sobre o recebido: relê extrato e matriz na nuvem, recalcula as linhas automáticas (PIS/COFINS
  // mensal, IRPJ/CSLL trimestral) e só grava se algo mudou. force = linhas que voltam à projeção.
  async function syncTaxLines(w, force = []) {
    const B = window.UBY_BANK;
    if (!B?.taxPlan) throw new Error("Cálculo de impostos indisponível.");
    const bank = (await w.UBY_SUPABASE.loadBankData()).payload || {};
    const plan = B.taxPlan(bank.transactions || [], bank.links || {});
    await resyncMatrix(w);
    const res = B.applyTaxPlan(w.loadMatrizCosts(), plan.lines, w.matrizNormalizeCost, new Date().toISOString(), force);
    if (!res.changed) return "impostos já estavam em dia";
    w.saveMatrizCosts(res.costs);
    await awaitMatrixSave(w);
    const r = res.report;
    return `impostos atualizados (${r.added.length} nova(s), ${r.updated.length} ajustada(s), ${r.removed.length} removida(s))`;
  }

  // ---------- leitura dos dados do motor ----------
  // Lista de carregadores e destinos das contas vêm da plataforma original e custam ~1,7 s e ~1,4 s cada.
  // Ficam guardados até uma gravação (run limpa) ou 5 min; antes eram refeitos a cada redesenho.
  let memo = { w: null, at: 0, chargers: null, targets: null };
  const memoFor = w => { if (memo.w !== w || Date.now() - memo.at > 5 * 60000) memo = { w, at: Date.now(), chargers: null, targets: null }; return memo; };
  const forgetMemo = () => { memo = { w: null, at: 0, chargers: null, targets: null }; };
  function schedTargets(w) {
    const m = memoFor(w);
    if (m.targets) return m.targets;
    m.targets = E().alvosPagamento().map(o => ({ ...o, dataset: { station: o.station, workName: o.workName } }));
    return m.targets;
  }
  function chargers(w) {
    const m = memoFor(w);
    if (m.chargers) return m.chargers.map(c => ({ ...c }));
    m.chargers = chargersNow(w);
    return m.chargers.map(c => ({ ...c }));
  }
  function chargersNow(w) {
    const rows = w.getUbyChargerRows(w.getGeneralUnitData());
    const latest = (w.getMonths?.() || []).at(-1) || "";
    return rows.map(r => {
      let model = "";
      try { model = r.included ? w.normalizeOperationModel(w.financeSettingsForUbyRow(r, latest).operationModel) : ""; } catch (_) {}
      return { key: `${r.workId}|${r.station}`, workId: String(r.workId), workName: r.workName, station: r.station, kind: r.kind, included: r.included, model };
    });
  }

  function resolveKey(list, key) {
    if (!key || list.some(c => c.key === key)) return key;
    const [wid, st] = String(key).split("|");
    const norm = s => String(s || "").toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/^uby recharge\s*-\s*/, "").replace(/[^a-z0-9]+/g, " ").trim();
    const same = list.filter(c => c.workId === String(wid));
    const hit = same.find(c => norm(c.station) === norm(st)) || (same.length === 1 ? same[0] : null)
      || same.find(c => norm(c.station).includes(norm(st)) || norm(st).includes(norm(c.station)));
    return hit ? hit.key : key;
  }

  // Carregador aberto no editor (sem tela) e a competência escolhida.
  let openedKey = "", curMk = "";
  async function openCharger(w, key, month) {
    const [workId, station] = key.split("|");
    if (openedKey !== key || !E().atual()) { await E().abrir(workId, station); openedKey = key; }
    const months = E().meses();
    const mk = months.includes(month) ? month : (months.at(-1) || "");
    curMk = mk;
    return { months, mk };
  }
  const forgetOpened = () => { openedKey = ""; };

  function readForm(w) {
    const f = E().formulario(curMk, ui.edits, ui.rules);
    return { rows: f.rows, cost: f.cost, revenue: f.revenue, summary: f.summary, energySummary: f.energySummary, versionSource: f.versionSource, versionHelp: f.versionHelp };
  }

  // As edições da tela entram direto no cálculo do editor (formulario/salvarCompetencia): nada a aplicar.
  function applyToEngine(w) {}

  // ---------- telas ----------
  function modelVisible(row, model, transfer) {
    if (row.models !== null && !row.models.split(/\s+/).includes(model)) return false;
    if (row.id === "ownerRevenueShareRow" && transfer === "net") return false;
    if (row.id === "ownerNetProfitShareRow" && transfer !== "net") return false;
    return true;
  }
  const field = (label, inner) => `<label class="imp-field" style="min-width:0"><span style="font-size:10.5px;color:var(--uby-muted);font-weight:760">${esc(label)}</span>${inner}</label>`;
  function control(c, row) {
    const v = ui.edits[c.id] ?? c.value;
    const input = c.tag === "SELECT"
      ? `<select class="select" data-ctl="${esc(c.id)}">${c.options.map(o => `<option value="${esc(o.value)}" ${String(o.value) === String(v) ? "selected" : ""}>${esc(o.text)}</option>`).join("")}</select>`
      : `<input class="select" data-ctl="${esc(c.id)}" type="${esc(c.type || "number")}" value="${esc(v)}" ${c.min !== "" ? `min="${esc(c.min)}"` : ""} ${c.max !== "" ? `max="${esc(c.max)}"` : ""} ${c.step ? `step="${esc(c.step)}"` : ""} placeholder="${esc(c.placeholder)}" style="width:100%">`;
    return field(c.label || row.name, input);
  }

  // Retenção e % de cotas não são mais por carregador: o fundo de reserva (SCP, sem reserva legal) e a
  // parte dos cotistas valem sobre o resultado consolidado (Cotas, impostos e rodadas).
  const CENTRAL_KEYS = ["saRetentionPct", "investorQuotaPct"];
  function chargerTab(w, data) {
    const list = data.chargers;
    const groups = [["Operação UBY", c => c.included && ["uby", "hybrid"].includes(c.model)], ["Parceiros · royalty UBY", c => c.included && c.model === "third_party_management"],
      ["Só gestão P3", c => c.included && ["management_only", "p3_society"].includes(c.model)], ["Fora da operação UBY", c => !c.included]];
    const f = data.form;
    const ctl = id => f.rows.flatMap(r => r.controls).find(c => c.id === id)?.value;
    const model = ui.edits.financeOperationModel ?? ctl("financeOperationModel") ?? "uby";
    const transfer = ui.edits.ownerTransferMode ?? ctl("ownerTransferMode") ?? "gross";
    const energyMode = ui.edits.financeEnergyMode ?? ctl("financeEnergyMode") ?? "copel";
    const rules = ui.rules || { cost: f.cost, revenue: f.revenue };
    const dirty = Object.keys(ui.edits).length > 0 || !!ui.rules;
    // Números oficiais (motor v2: relatórios, financeiro e fechamentos) e faturas de energia.
    const [wid, st] = String(ui.charger || "|").split("|");
    const api = UBY.state.api;
    let off = null, inv = null;
    try { const s = api?.stationFinance?.(wid, st, ui.month); if (s && s.finance) off = { ...s, operating: s.monthKey === ui.month }; } catch (_) {}
    try { inv = api?.energyInvoices?.(wid, st) || null; } catch (_) {}
    const hasInv = !!(inv && (inv.stored || []).length);
    const invMonth = hasInv ? inv.months?.[ui.month] : null;
    const firstOp = off?.monthly?.[0]?.key || "";
    const mName = m => api?.monthName?.(m) || m;
    const officialCards = off && off.operating
      ? [kpi("Receita", fmt.brl(off.finance.totalRevenue || off.finance.revenue), "oficial desta competência"), kpi("Custos totais", fmt.brl(off.finance.totalOperatingCost), hasInv ? "energia pelas faturas por leitura" : ""),
         kpi("Resultado", fmt.brl(off.finance.operationNet), "o mesmo dos relatórios e fechamentos", "", "lead"), (() => { const op = f.summary.find(m => /opera/i.test(m.label)); return kpi("Operação", esc(op?.value || "—"), `${fmt.kwh(off.finance.energy)} entregues`); })()].join("")
      : [kpi("Receita", fmt.brl(0), "sem operação nesta competência"), kpi("Custos totais", fmt.brl(0), "não entram no resultado oficial"), kpi("Resultado", "fora do resultado", firstOp ? `operação começou em ${mName(firstOp)}` : "sem operação", "", "lead"), kpi("Operação", "0 recargas", "")].join("");
    const ruleRows = (kind, arr, keep = () => true) => arr.map((r, i) => !keep(r) ? "" : `<tr data-focus="rule:${esc(r.id || r.label)}" data-focus-alt="rule:${esc(r.label)}">
        <td><input type="checkbox" data-rule="${kind}|${i}|enabled" ${r.enabled ? "checked" : ""}></td>
        <td><input class="select" data-rule="${kind}|${i}|label" value="${esc(r.label)}" style="width:100%"></td>
        <td><select class="select" data-rule="${kind}|${i}|basis">${[["fixed", "Fixo mensal"], ["per_kwh", "Por kWh"], ["revenue_pct", "% do faturamento"], ["per_charge", "Por recarga"], ["one_off", "Avulso no mês"]].map(([v, l]) => `<option value="${v}" ${r.basis === v ? "selected" : ""}>${l}</option>`).join("")}</select></td>
        <td><input class="select" type="number" step="0.01" min="0" data-rule="${kind}|${i}|value" value="${esc(r.value)}" style="width:110px"></td>
        ${kind === "revenue" ? `<td><select class="select" data-rule="${kind}|${i}|scope"><option value="operational" ${r.scope !== "non_operational" ? "selected" : ""}>Operacional</option><option value="non_operational" ${r.scope === "non_operational" ? "selected" : ""}>Não operacional (marketing)</option></select></td>` : ""}
        <td><small>${esc(r.previous || "—")}</small></td>
        <td>${r.custom ? `<button class="btn ghost" data-rule-del="${kind}|${i}" type="button">✕</button>` : ""}</td></tr>`).join("");
    const visible = f.rows.filter(r => modelVisible(r, model, transfer) && r.controls.length && !CENTRAL_KEYS.includes(r.key));
    const rowHtml = r => `
        <section class="section" style="margin:0" data-focus="${esc(r.key)}"><div class="section-head" style="margin-bottom:8px"><div><p class="kicker">${esc(r.group)}</p><h2 style="font-size:14px">${esc(r.name)}</h2><p>${esc(r.rule)}</p></div>
          <div class="meta">anterior<br><strong>${esc(r.previous || "—")}</strong></div></div>
          <div class="grid ${r.controls.length > 2 ? "g3" : "g2"}" style="gap:8px">${r.controls.filter(c => !c.leaseOnly || energyMode === "copel_lease").map(c => control(c, r)).join("")}</div>
          ${r.key === "energyCostPerKWh" ? `<p class="source-line">${esc(f.energySummary)}</p>` : ""}</section>`;
    const toolbar = `
      <div class="toolbar cc-bar">
        <span class="pm-pick"><button class="btn ghost pm-nav" type="button" data-charger-step="-1" title="Carregador anterior" aria-label="Carregador anterior" ${list.length > 1 ? "" : "disabled"}>‹</button>
        <select class="select" id="pmCharger" aria-label="Carregador">${groups.map(([label, test]) => { const g = list.filter(test); return g.length ? `<optgroup label="${esc(label)}">${g.map(c => `<option value="${esc(c.key)}" ${c.key === ui.charger ? "selected" : ""}>${esc(c.station)} · ${esc(c.workName)}</option>`).join("")}</optgroup>` : ""; }).join("")}</select>
        <button class="btn ghost pm-nav" type="button" data-charger-step="1" title="Próximo carregador" aria-label="Próximo carregador" ${list.length > 1 ? "" : "disabled"}>›</button></span>
        <select class="select" id="pmMonth" aria-label="Competência">${data.months.slice().reverse().map(m => `<option value="${m}" ${m === ui.month ? "selected" : ""}>Competência ${esc(UBY.state.api?.monthName?.(m) || m)}</option>`).join("")}</select>
        <span class="spacer"></span>
        ${dirty ? `<span class="badge warn">contrato ou custos não salvos</span>` : ""}
        <button class="btn" id="pmSimulate" type="button" ${dirty ? "" : "disabled"}>Simular</button>
        <button class="btn" id="pmDiscard" type="button" ${dirty ? "" : "disabled"}>Descartar</button>
        <button class="btn primary" id="pmSave" type="button" ${dirty && canWrite(w) && !busy ? "" : "disabled"}>Salvar competência</button>
      </div>`;
    const cards = dirty
      ? `<div class="grid g5" style="margin-bottom:10px">${f.summary.map((m, i) => kpi(m.label, esc(m.value), esc(m.sub || ""), "", i === 2 ? "lead" : "")).join("")}${kpi("Base desta competência", esc(f.versionSource || "—"), esc(f.versionHelp || ""))}</div>
         <div class="note" style="margin-bottom:12px">Simulação das alterações ainda não salvas (conta da tela original${hasInv ? ", sem as faturas de energia por leitura" : ""}). Depois de salvar, os cartões voltam a mostrar o resultado oficial.</div>`
      : `<div class="grid g5" style="margin-bottom:10px">${officialCards}${kpi("Base desta competência", esc(f.versionSource || "—"), esc(f.versionHelp || ""))}</div>
         ${off && !off.operating ? `<div class="note" style="margin-bottom:12px">Este carregador ainda não operava em ${esc(mName(ui.month))}${firstOp ? ` (primeira competência com recarga: ${esc(mName(firstOp))})` : ""}. Os parâmetros abaixo ficam guardados, mas esta competência não entra no resultado oficial, nos relatórios nem na distribuição.</div>` : ""}`;
    return {
      toolbar, cards, rules, ruleRows, hasInv, model,
      contract: `<div class="grid g2" style="gap:14px">${visible.filter(r => r.key !== "energyCostPerKWh").map(rowHtml).join("")}</div>
        ${["uby", "hybrid"].includes(model) ? `<div class="note" style="margin-top:12px">Fundo de reserva e cotistas não são configurados por carregador: valem uma vez só sobre o resultado consolidado da rede, em <a href="#/parametros/cotas">Cotas, impostos e rodadas</a>.</div>` : ""}`,
      energyRow: hasInv ? "" : visible.filter(r => r.key === "energyCostPerKWh").map(rowHtml).join("")
    };
  }

  // ---------- centro de custos do carregador (uma página só) ----------
  // Usuário (14/10/2026): "unifique principalmente a aba de lançamento de custos por carregador".
  // Tudo do carregador numa tela: resultado, contrato e splits, energia, repasse à área, custos e
  // contas, operação e documentos. Cada bloco grava com as mesmas funções de antes.
  const normSt = v => String(v || "").toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/^uby recharge\s*-\s*/, "").replace(/[^a-z0-9]+/g, " ").trim();
  const CC_SECTIONS = [["resultado", "Resultado"], ["contrato", "Contrato e splits"], ["energia", "Energia"], ["area", "Repasse à área"], ["custos", "Custos e contas"], ["operacao", "Operação"], ["docs", "Documentos"]];
  const NC_CATS = ["Internet / dados", "Locação / aluguel", "Seguro", "Manutenção", "Licença / plataforma", "Energia", "Impostos", "Outros custos"];
  // A categoria já gravada aparece sempre, mesmo fora da lista: sem isso o seletor mostrava a primeira opção.
  const catOptions = cur => (cur && !NC_CATS.includes(cur) ? [cur, ...NC_CATS] : NC_CATS).map(c => `<option ${cur === c ? "selected" : ""}>${esc(c)}</option>`).join("");
  // Conta da rede toda (imposto, contador…): sem carregador de destino.
  const CENTRAL = "__central", CENTRAL_LABEL = "Rede UBY · central (toda a operação)";
  const targetOptions = (targets, cur) => `<option value="">Selecione</option><option value="${CENTRAL}" ${cur === CENTRAL ? "selected" : ""}>${CENTRAL_LABEL}</option>${targets.map(t => `<option value="${esc(t.value)}" ${cur === t.value ? "selected" : ""}>${esc(t.text)}</option>`).join("")}`;
  // Dia que vale no formulário: conta de um mês só mostra o vencimento lido do documento, se houver.
  const oneMonth = c => !!c.startMonth && c.startMonth === c.endMonth;
  const formDueDay = c => { const d = oneMonth(c) ? c.paymentLedger?.[c.startMonth]?.dueDate : ""; return d && d.slice(0, 7) === c.startMonth ? Number(d.slice(8, 10)) : c.dueDay; };
  // Tipo do custo pelo nome/categoria: liga a linha do resultado à conta mensal do mesmo item mesmo com valor diferente.
  const COST_KINDS = [/internet|dados|chip|camera|câmera/i, /alug|loca|vaga/i, /segur/i, /manut/i, /limpez|conserva/i, /monitor|telemetr/i, /licen|software/i];
  const costKindOf = txt => COST_KINDS.findIndex(re => re.test(String(txt || "")));
  const BASES = [["fixed", "Fixo mensal"], ["per_kwh", "Por kWh"], ["revenue_pct", "% do faturamento"], ["per_charge", "Por recarga"], ["one_off", "Avulso no mês"]];
  function selectCharger(key) {
    if (key === ui.charger) return;
    ui.charger = key; ui.edits = {}; ui.rules = null;
    ui.enDraft = null; ui.enForm = null; ui.enRead = null; ui.enPendingFile = null; ui.enFiles = {};
    ui.arForm = null; ui.arPay = ""; ui.arAdjust = ""; ui.opForm = null; ui.piRead = null; ui.piFile = null;
    ui.payEditing = ""; ui.payForm = null; ui.nc = null; ui.docForm = null; ui.docCopel = null; ui.docFile = null;
  }
  // O carregador num alvo de custo da matriz / conta mensal (scope "obra::estação").
  function targetHits(w, c, list) {
    const sameWork = list.filter(x => x.workId === c.workId).length;
    let mine = "";
    try { mine = w.normalizeStationForCompare(w.canonicalStationNameForWork(c.workId, c.station, c.workName)); } catch (_) {}
    return t => {
      const [tw, ts] = String(t.scope || "").split("::");
      if (String(t.workId || tw || "") !== c.workId) return false;
      if (sameWork <= 1) return true;
      return !ts || ts === mine || normSt(t.station) === normSt(c.station);
    };
  }
  function payTargetFor(w, c) {
    const opts = schedTargets(w);
    const same = opts.filter(o => o.value.split("::")[0] === c.workId);
    const hit = same.find(o => normSt(o.station) === normSt(c.station)) || (same.length === 1 ? same[0] : null);
    return { value: hit?.value || "", options: opts.map(o => ({ value: o.value, text: o.text })) };
  }
  function matrixScopeFor(w, c, mk) {
    const rows = w.matrizEligibleRows(w.getGeneralUnitData(), mk).filter(r => String(r.workId) === c.workId);
    const r = rows.find(x => normSt(x.station || x.workName) === normSt(c.station)) || (rows.length === 1 ? rows[0] : null);
    return r ? w.matrizScopeKey(r) : "";
  }
  // Custos do carregador numa lista: regra do resultado + conta mensal do mesmo item ficam na mesma linha.
  function chargerCostItems(w, data, c, p) {
    const mk = ui.month;
    const hit = targetHits(w, c, data.chargers);
    const all = w.loadMatrizCosts();
    const sched = all.filter(i => i.scheduledPayment && i.enabled !== false && (i.targets || []).some(hit) && (w.scheduledPaymentApplies(i, mk) || (i.startMonth && i.startMonth > mk)));
    const matrix = all.filter(i => !i.scheduledPayment && i.enabled && (i.targets || []).some(hit) && w.matrizApplies(i, mk));
    const used = new Set();
    // Primeiro as contas que valem no mês; as que começam depois só se nada do mês servir.
    const cands = [...sched].sort((a, b) => Number(w.scheduledPaymentApplies(b, mk)) - Number(w.scheduledPaymentApplies(a, mk)));
    const free = i => !used.has(i.id);
    const rules = p.rules.cost.map((r, idx) => ({ r, idx, pair: null }));
    const live = rules.filter(x => x.r.basis === "fixed" && Number(x.r.value) > 0 && x.r.enabled !== false);
    const tries = [
      (x, i) => Math.abs(Number(i.amount) - Number(x.r.value)) < 0.01,
      (x, i) => normSt(i.name) && normSt(i.name) === normSt(x.r.label),
      (x, i) => { const k = costKindOf(`${x.r.id} ${x.r.label}`); return k >= 0 && k === costKindOf(`${i.name} ${i.category}`); }
    ];
    tries.forEach(t => live.forEach(x => { if (x.pair) return; const hit = cands.find(i => free(i) && t(x, i)); if (hit) { x.pair = hit; used.add(hit.id); } }));
    return { mk, rules, cashOnly: sched.filter(i => !used.has(i.id)), matrix, sched };
  }
  function payStatus(w, i, mk) {
    try { if (!w.scheduledPaymentApplies(i, mk)) return `<span class="badge neutral">começa em ${esc(UBY.state.api?.monthName?.(i.startMonth) || i.startMonth)}</span>`; const st = w.scheduledPaymentStatus(i, mk); return `<span class="badge ${st.key === "paid" ? "ok" : st.key === "overdue" ? "bad" : st.key === "pending" ? "neutral" : "warn"}">${esc(st.label)}</span>`; } catch (_) { return ""; }
  }
  function costsSection(w, data, c, p) {
    const it = chargerCostItems(w, data, c, p);
    const can = canWrite(w) && !busy ? "" : "disabled";
    const mName = m => UBY.state.api?.monthName?.(m) || m;
    const payCell = i => `<a class="edit-link" href="#/parametros/contas" title="Ver em Contas a pagar">conta mensal · dia ${esc(i.dueDay)}</a> ${payStatus(w, i, it.mk)} <button class="btn ghost" data-pay-edit="${esc(i.id)}" type="button">Editar conta</button>`;
    const ruleTr = ({ r, idx, pair }) => `<tr data-focus="rule:${esc(r.id || r.label)}" data-focus-alt="rule:${esc(r.label)}">
        <td><input type="checkbox" data-rule="cost|${idx}|enabled" ${r.enabled ? "checked" : ""} title="Usar no resultado"></td>
        <td><input class="select" data-rule="cost|${idx}|label" value="${esc(r.label)}" style="width:100%"><small>${esc(r.previous ? `anterior: ${r.previous}` : "")}</small></td>
        <td><select class="select" data-rule="cost|${idx}|basis">${BASES.map(([v, l]) => `<option value="${v}" ${r.basis === v ? "selected" : ""}>${l}</option>`).join("")}</select></td>
        <td class="num"><input class="select" type="number" step="0.01" min="0" data-rule="cost|${idx}|value" value="${esc(r.value)}" style="width:110px"></td>
        <td><span class="badge ok">no resultado</span></td>
        <td style="white-space:normal">${pair ? payCell(pair) + (it.mk >= "2026-10" ? `<br><small>no resultado entra o valor pago na baixa (com desconto, se houver); até pagar, o previsto da conta</small>` : Math.abs(Number(pair.amount) - Number(r.value)) >= 0.01 ? `<br><small style="color:var(--uby-amber)">conta ${fmt.brl(pair.amount)} × resultado ${fmt.brl(r.value)}</small> <button class="btn ghost" data-cc-sync="${idx}|${esc(pair.amount)}" type="button" ${can}>Usar ${fmt.brl(pair.amount)} no resultado</button>` : "") : r.basis === "fixed" && Number(r.value) > 0 ? `<small style="color:var(--uby-amber)">sem conta a pagar</small> <button class="btn ghost" data-cc-mkpay="${idx}" type="button" ${can}>Criar conta mensal</button>` : `<small>não gera conta (custo calculado)</small>`}</td>
        <td>${r.custom ? `<button class="btn ghost" data-rule-del="cost|${idx}" type="button" title="Tirar do resultado">✕</button>` : ""}</td></tr>`;
    const cashTr = i => `<tr data-focus-alt="pay:${esc(i.id)}">
        <td></td><td><strong>${esc(i.name)}</strong><small>${esc([i.supplier, i.category].filter(Boolean).join(" · "))}</small></td>
        <td>Conta mensal</td><td class="num">${fmt.brl(i.amount)}</td>
        <td><span class="badge warn">fora do resultado</span> <button class="btn ghost" data-cc-toresult="${esc(i.id)}" type="button" ${can}>Incluir no resultado</button></td>
        <td style="white-space:normal">${payCell(i)}</td><td></td></tr>`;
    const matTr = i => { const n = (i.targets || []).length; const excl = n === 1; return `<tr>
        <td></td><td><strong>${esc(i.name)}</strong><small>${esc([i.supplier, i.category].filter(Boolean).join(" · "))}</small></td>
        <td>${excl ? "Exclusivo deste carregador" : `Rateado entre ${n || "todos os"} carregadores`}<small>${esc(w.matrizKindLabel(i.costKind))}${i.costKind === "installment" ? ` · ${i.installments} parcela(s) em ${w.matrizCoverageMonths(i)} mês(es)` : ""}</small></td>
        <td class="num">${fmt.brl(w.matrizCompetencyAmount(i))}${excl ? "" : "<small>total; a parte deste carregador sai no rateio</small>"}</td>
        <td><span class="badge ok">no resultado</span></td>
        <td style="white-space:normal"><small>contas geradas pelo custo · dia ${esc(i.dueDay)}</small> <a class="btn ghost link-btn" href="#/parametros/matriz/-/${encodeURIComponent(`cost:${i.id}`)}/${esc(it.mk)}">Editar</a></td><td></td></tr>`; };
    // Conta mensal em edição (aberta pela lista ou por um link de Contas a pagar).
    const editing = ui.payEditing ? it.sched.find(i => i.id === ui.payEditing) || w.loadMatrizCosts().find(i => i.id === ui.payEditing && i.scheduledPayment) : null;
    let editBox = "";
    if (editing) {
      const tgt = payTargetFor(w, c);
      if (!ui.payForm) {
        const t0 = (editing.targets || [])[0] || {};
        const scope = tgt.options.some(t => t.value === t0.scope) ? t0.scope : (tgt.options.find(t => t.value.split("::")[0] === String(t0.workId || "")) || {}).value || tgt.value;
        ui.payForm = { target: scope, name: editing.name, supplier: editing.supplier || "", category: editing.category || "Outros custos", amount: editing.amount, dueDay: formDueDay(editing), startMonth: editing.startMonth || "", endMonth: editing.endMonth || "" };
      }
      const pf = ui.payForm;
      const pinp = (k, label, type = "text", extra = "") => field(label, `<input class="select" data-pf="${k}" type="${type}" value="${esc(pf[k] ?? "")}" ${extra} style="width:100%">`);
      const paired = it.rules.find(x => x.pair && x.pair.id === editing.id);
      editBox = `<div class="note" data-focus="pay:${esc(editing.id)}" style="margin-top:12px;border-color:var(--uby-forest)"><strong>Editando a conta mensal: ${esc(editing.name)}</strong>
        <div class="grid g4" style="gap:8px;margin-top:8px">${pinp("name", "Conta")}${pinp("supplier", "Fornecedor")}
          ${field("Categoria", `<select class="select" data-pf="category">${catOptions(pf.category)}</select>`)}
          ${pinp("amount", "Valor mensal (R$)", "number", 'min="0" step="0.01"')}${pinp("dueDay", "Dia do vencimento", "number", 'min="1" max="31"')}${pinp("startMonth", "Inicia em", "month")}${pinp("endMonth", "Termina em (opcional)", "month")}</div>
        <small>Vale para todos os meses desta conta.${paired ? ` Se mudar o valor, a linha "${esc(paired.r.label)}" do resultado é atualizada junto (a partir de ${esc(mName(it.mk))}).` : ""}</small>
        <div style="display:flex;gap:8px;margin-top:10px;flex-wrap:wrap"><button class="btn primary" id="pmPayEditSave" type="button" ${can}>Salvar conta</button><button class="btn" id="pmPayEditCancel" type="button">Cancelar</button>
          <button class="btn ghost" data-pay-end="${esc(editing.id)}" data-month="${esc(it.mk)}" type="button" style="color:var(--uby-red)" ${can}>Encerrar a partir de ${esc(mName(it.mk))}</button></div></div>`;
    }
    // ＋ Novo custo: um formulário só; a plataforma escolhe onde gravar.
    const nc = ui.nc || (ui.nc = { kind: "monthly", name: "", supplier: "", category: "Internet / dados", amount: "", dueDay: 11, startMonth: it.mk, endMonth: "", basis: "fixed", costKind: "recurring", installments: 1, coverage: 12, payOnly: false });
    const ninp = (k, label, type = "text", extra = "") => field(label, `<input class="select" data-nc="${k}" type="${type}" value="${esc(nc[k] ?? "")}" ${extra} style="width:100%">`);
    const isUby = c.included && ["uby", "hybrid"].includes(c.model);
    const KINDS = [["monthly", "Conta mensal — entra no resultado e vira conta a pagar (internet, aluguel do ponto…)"], ["result", "Só no resultado — por kWh, % do faturamento, por recarga ou avulso no mês"], ...(isUby ? [["matrix", "Boleto próprio ou parcelado — seguro, equipamento, manutenção grande"]] : [])];
    const kindHelp = { monthly: "Cria a linha do resultado e a conta mensal com vencimento (Contas a pagar e conciliação), já ligadas.", result: "Entra só no resultado do carregador, sem gerar conta a pagar.", matrix: "Entra no resultado pelo período que cobre e gera cada parcela em Contas a pagar. Fica só neste carregador (não é rateado)." };
    const form = nc.kind === "monthly" ? `${ninp("name", "Nome (ex.: Internet do ponto)")}${ninp("supplier", "Fornecedor")}
        ${field("Categoria", `<select class="select" data-nc="category">${NC_CATS.map(x => `<option ${nc.category === x ? "selected" : ""}>${x}</option>`).join("")}</select>`)}
        ${ninp("amount", "Valor mensal (R$)", "number", 'min="0" step="0.01"')}${ninp("dueDay", "Dia do vencimento", "number", 'min="1" max="31"')}${ninp("startMonth", "Começa em", "month")}${ninp("endMonth", "Termina em (opcional)", "month")}`
      : nc.kind === "result" ? `${ninp("name", "Nome do custo")}
        ${field("Como calcula", `<select class="select" data-nc="basis">${BASES.map(([v, l]) => `<option value="${v}" ${nc.basis === v ? "selected" : ""}>${l}</option>`).join("")}</select>`)}
        ${ninp("amount", nc.basis === "revenue_pct" ? "Percentual (%)" : nc.basis === "per_kwh" ? "R$ por kWh" : nc.basis === "per_charge" ? "R$ por recarga" : "Valor (R$)", "number", 'min="0" step="0.0001"')}`
      : `${ninp("name", "Nome do custo")}${ninp("supplier", "Fornecedor")}
        ${field("Categoria", `<select class="select" data-nc="category">${["Seguro", "Manutencao preventiva", "Manutencao corretiva", "Locacao / aluguel", "Licenca / plataforma", "Outros custos"].map(x => `<option ${nc.category === x ? "selected" : ""}>${x}</option>`).join("")}</select>`)}
        ${field("Tipo", `<select class="select" data-nc="costKind">${[["recurring", "Recorrente mensal"], ["installment", "Parcelado"], ["one_off", "Pontual"]].map(([v, l]) => `<option value="${v}" ${nc.costKind === v ? "selected" : ""}>${l}</option>`).join("")}</select>`)}
        ${ninp("amount", nc.costKind === "installment" ? "Valor da parcela (R$)" : "Valor (R$)", "number", 'min="0" step="0.01"')}
        ${nc.costKind === "installment" ? ninp("installments", "Parcelas (boletos)", "number", 'min="1" step="1"') + ninp("coverage", "Meses que o custo cobre", "number", 'min="1" step="1"') : ""}
        ${ninp("startMonth", "Primeira competência", "month")}${ninp("endMonth", "Fim (opcional)", "month")}${ninp("dueDay", "Dia do vencimento", "number", 'min="1" max="31"')}
        ${nc.costKind === "installment" ? `<div class="note" id="ccNcCalc" style="margin:0;grid-column:1/-1">${installmentCalc({ amount: nc.amount, installments: nc.installments, coverage: nc.coverage, startMonth: nc.startMonth })}</div>` : ""}`;
    const hasVal = r => Number(r.value) > 0 || r.custom;
    const shownRules = it.rules.filter(x => hasVal(x.r) || ui.ccShowZero);
    const zeroCost = it.rules.length - it.rules.filter(x => hasVal(x.r)).length;
    const zeroRev = p.rules.revenue.filter(r => !hasVal(r)).length;
    const nTotal = shownRules.length + it.cashOnly.length + it.matrix.length;
    const zeroBtn = n => n ? `<button class="btn ghost" data-cc-zero type="button">${ui.ccShowZero ? "Esconder" : "Mostrar"} ${n} ite${n > 1 ? "ns" : "m"} padrão sem valor</button>` : "";
    return `
      <div class="table-wrap"><table><thead><tr><th title="Usar no resultado">Usar</th><th>Custo</th><th>Como entra</th><th class="num">Valor</th><th>Resultado</th><th>Conta a pagar</th><th></th></tr></thead>
        <tbody>${shownRules.map(ruleTr).join("")}${it.cashOnly.map(cashTr).join("")}${it.matrix.map(matTr).join("")}
          ${nTotal ? "" : `<tr><td colspan="7" class="empty">Nenhum custo lançado neste carregador.</td></tr>`}</tbody></table></div>
      ${zeroBtn(zeroCost)}
      <p class="source-line">Energia e repasse à área têm blocos próprios acima. Custos divididos entre todos (aluguel da sede, contador…) ficam em <a href="#/parametros/matriz">Custos centrais</a>. Mudanças nas linhas do resultado valem a partir de ${esc(mName(it.mk))} e gravam em "Salvar competência".</p>
      ${editBox}
      <details class="section" style="margin-top:12px" id="ccNewBox" data-focus="nc" ${ui.ncOpen ? "open" : ""}><summary style="cursor:pointer;font-weight:850;color:var(--uby-forest)">＋ Novo custo deste carregador</summary>
        ${field("Que tipo de custo é?", `<select class="select" data-nc="kind">${KINDS.map(([v, l]) => `<option value="${v}" ${nc.kind === v ? "selected" : ""}>${esc(l)}</option>`).join("")}</select>`)}
        <p class="source-line" style="margin:6px 0 8px">${nc.payOnly ? "A linha do resultado já existe: aqui só cria a conta mensal ligada a ela." : esc(kindHelp[nc.kind] || "")}</p>
        <div class="grid g4" style="gap:8px">${form}</div>
        <div style="display:flex;gap:8px;margin-top:12px"><button class="btn primary" id="ccNewSave" type="button" ${can}>${nc.kind === "monthly" ? (nc.payOnly ? "Criar conta mensal" : "Lançar conta mensal") : "Lançar custo"}</button>${nc.payOnly ? `<button class="btn" id="ccNewReset" type="button">Cancelar</button>` : ""}</div>
      </details>
      <section class="section" style="margin-top:12px"><div class="section-head"><div><p class="kicker">Receitas extras</p><h2>Receitas além das recargas</h2><p>Ex.: marketing, mídia no ponto. Valem nesta competência.</p></div><button class="btn" data-rule-add="revenue" type="button">＋ Receita</button></div>
        <div class="table-wrap"><table><thead><tr><th>Usar</th><th>Item</th><th>Base</th><th>Valor</th><th>Classificação</th><th>Anterior</th><th></th></tr></thead><tbody>${p.ruleRows("revenue", p.rules.revenue, r => hasVal(r) || ui.ccShowZero) || `<tr><td colspan="7" class="empty">Nenhuma receita extra lançada.</td></tr>`}</tbody></table></div>
        ${zeroBtn(zeroRev)}
      </section>`;
  }
  // Custo que só existe no mês em que a ocupação passa do limite (ex.: Aurora DC, acima de 10% paga R$ 2.500 no mês seguinte).
  function occupancyFeeBox(c, can) {
    let r = null;
    try { r = c.included ? UBY.state.api.occupancyFee(c.workId, c.station) : null; } catch (_) {}
    const f = r?.config || { enabled: true, label: "Adicional por ocupação", payee: "", amount: "", threshold: 10, from: ui.month || "", dueDay: 10 };
    const inp = (k, label, type, extra = "") => field(label, `<input class="select" data-of-fee="${k}" type="${type}" value="${esc(f[k] ?? "")}" ${extra} style="width:100%">`);
    const status = m => m.paidAt ? `<span class="badge ok">pago</span>` : !m.started ? `<span class="badge neutral">antes do início</span>` : m.due ? `<span class="badge warn">${m.provisional ? "passou, provisório" : "paga no mês seguinte"}</span>` : `<span class="badge ok">${m.provisional ? "abaixo até agora" : "não paga"}</span>`;
    return `<details class="section" id="cc-ocupacao" data-focus="sec:ocupacao" style="margin-top:12px" ${r ? "open" : ""}><summary style="cursor:pointer;font-weight:850;color:var(--uby-forest)">Custo por ocupação${r ? ` · acima de ${esc(String(f.threshold).replace(".", ","))}%: ${fmt.brl(f.amount)}${f.enabled === false ? " · desligado" : ""}` : ""}</summary>
      <p class="source-line" style="margin:8px 0">Se a ocupação do mês passar do limite, o valor entra no resultado daquele mês e vira conta a pagar no mês seguinte. No limite ou abaixo, não paga. Ocupação: energia vendida ÷ máximo possível no horário aberto.</p>
      ${r ? `<div class="table-wrap"><table><thead><tr><th>Mês</th><th class="num">Ocupação</th><th>Situação</th><th class="num">Custo</th></tr></thead><tbody>${r.months.slice(-6).reverse().map(m => `<tr><td>${esc(m.label)}</td><td class="num">${fmt.pct1(m.pct)}</td><td>${status(m)}</td><td class="num">${fmt.brl(m.due ? m.amount : 0)}</td></tr>`).join("")}</tbody></table></div>` : ""}
      <div class="grid g4" style="gap:8px;margin-top:8px">${inp("label", "Nome do custo", "text")}${inp("payee", "Quem recebe (opcional)", "text")}${inp("threshold", "Paga acima de (%)", "number", 'min="0" max="100" step="0.1"')}${inp("amount", "Valor (R$)", "number", 'min="0" step="0.01"')}${inp("from", "Vale a partir de", "month")}${inp("dueDay", "Dia do vencimento (mês seguinte)", "number", 'min="1" max="31"')}</div>
      <label style="display:block;margin-top:8px"><input type="checkbox" data-of-fee="enabled" ${f.enabled !== false ? "checked" : ""}> Regra ligada</label>
      <button class="btn primary" id="ofFeeSave" type="button" style="margin-top:10px" ${c.included ? can : "disabled"}>Salvar regra</button></details>`;
  }
  function chargerPage(w, data) {
    const c = data.chargers.find(x => x.key === ui.charger);
    if (!c || !data.form) return `<div class="note">Nenhum carregador encontrado.</div>`;
    const p = chargerTab(w, data);
    const api = UBY.state.api;
    const head = (id, kicker, title, sub, extra = "") => `<div class="cc-head" id="cc-${id}" data-focus="sec:${id}"><div><p class="kicker">${kicker}</p><h2>${title}</h2>${sub ? `<p>${sub}</p>` : ""}</div>${extra}</div>`;
    let area = null;
    try { area = c.included ? api.areaAccount(c.workId, c.station) : null; } catch (_) {}
    const reimburse = !!area?.config?.reimburseEnergy;
    const can = canWrite(w) && !busy ? "" : "disabled";
    const energy = (p.energyRow ? `<div class="grid g2" style="gap:14px;margin-bottom:14px">${p.energyRow}</div>` : "")
      + (reimburse ? `<div class="note" style="margin-bottom:12px">Este ponto usa a energia do local: o custo é o <strong>reembolso ao dono</strong> (kWh vendidos × tarifa do mês), pago junto do repasse à área. Quando tiver padrão próprio, desmarque o reembolso em Repasse à área e lance as faturas da Copel aqui.</div>${postoInvoiceBox(area, c.workId, c.station, can)}
        <details class="section" style="margin-top:12px" ${(() => { try { return (api.energyInvoices(c.workId, c.station)?.stored || []).length || ui.enForm?.shared || ui.enDraft ? "open" : ""; } catch (_) { return ""; } })()}><summary style="cursor:pointer;font-weight:850">Usina: conta da UC dividida com o local (rateio pelo consumo)</summary>
          <p class="source-line" style="margin:8px 0">Com créditos de usina na conta do posto: lance a fatura da Copel da UC (inteira), os kWh compensados com a tarifa do contrato da usina e a Copel da UC da usina. O reembolso ao local passa a ser a parte do carregador, pelo consumo dele, a partir do mês da primeira fatura rateada; os meses anteriores não mudam.</p>
          ${energyTab(w, data, true, { shared: true })}</details>`
        : energyTab(w, data, true));
    // Fora da operação UBY o modelo vem vazio e viraria "UBY": usa o modelo P3 da obra ou "fora_da_operacao" (sem seguro da rede inteira).
    const seloModel = c.included ? c.model : (m => ["management_only", "p3_society"].includes(m) ? m : "fora_da_operacao")(((st, n) => (st.find(x => String(x.workId) === String(c.workId) && n && window.UBY_SEGUROS_REGRAS.normEstacao(x.station) === n) || st.find(x => String(x.workId) === String(c.workId)) || {}).model)(UBY.data("financeStations") || [], window.UBY_SEGUROS_REGRAS ? UBY_SEGUROS_REGRAS.normEstacao(c.station) : ""));
    return `${window.UBY_SEGUROS ? UBY_SEGUROS.carimboHtml({ workId: c.workId, station: c.station, model: seloModel }) : ""}${p.toolbar}
      <nav class="cc-jump" aria-label="Ir para">${CC_SECTIONS.map(([id, l]) => `<button type="button" data-jump="cc-${id}">${l}</button>`).join("")}</nav>
      ${head("resultado", "Resultado", `${esc(c.station)} · ${esc(UBY.state.api?.monthName?.(ui.month) || ui.month)}`, "", `<div class="pm-head-actions"><a class="btn ghost link-btn" href="${UBY.unitHref(c.workId, c.station)}" title="Ocupação, sessões e conectores deste carregador">Operação do carregador →</a><a class="btn ghost link-btn" href="#/financeiro/estacao/${encodeURIComponent(c.workId)}">DRE completo do carregador →</a></div>`)}
      ${p.cards}
      ${head("contrato", "Contrato", "Modelo, splits e investimento", "Gestão, plataforma, área, royalty e investimento desta competência. Grava em \"Salvar competência\".")}
      ${p.contract}
      ${head("energia", "Energia", reimburse ? "Reembolso de energia ao local" : "Faturas de energia", reimburse ? "" : "Copel + arrendamento, lidos do PDF da Copel ou lançados à mão.")}
      ${energy}
      ${reimbBox(c, can)}
      ${head("area", "Área", "Repasse à área", "% do faturamento ao dono do local (e reembolso de energia, quando houver), com vencimento e baixa.")}
      ${c.included ? areaTab(w, data, true) : `<div class="note">Carregador fora da operação UBY: sem repasse à área por aqui.</div>`}
      ${head("custos", "Custos e contas", "Tudo que pesa neste carregador", "Uma linha por custo: se entra no resultado e se gera conta a pagar.", `<button class="btn primary" id="ccNewOpen" type="button">＋ Novo custo</button>`)}
      ${costsSection(w, data, c, p)}
      ${occupancyFeeBox(c, can)}
      ${head("operacao", "Operação", "Horários, potência e cortesias", "Base da ocupação e do rateio por potência.")}
      ${operationTab(w, true)}
      ${head("docs", "Documentos", "NF, boletos, faturas e contratos", "Arquivos privados, só para quem está logado.")}
      ${docsTab(w, data, c)}`;
  }

  // Grava as regras de custo/receita do carregador numa competência (mesma gravação do "Salvar competência").
  async function saveChargerRules(w, c, month, mutate) {
    await resyncMatrix(w);
    const { months } = await openCharger(w, c.key, month);
    const form = readForm(w);
    const rules = { cost: form.cost.map(r => ({ ...r })), revenue: form.revenue.map(r => ({ ...r })) };
    mutate(rules);
    ui.edits = {}; ui.rules = rules;
    await E().salvarCompetencia(curMk, ui.edits, ui.rules);
    ui.edits = {}; ui.rules = null;
    checkPending(w);
    return months.includes(month) ? month : "";
  }
  const newRule = (label, basis, value) => ({ id: `custom-cost-${Date.now()}`, label, enabled: true, basis, value: Number(value), scope: "operational", custom: true });
  async function addScheduled(w, p, fallbackMonth) {
    await resyncMatrix(w);
    return await E().salvarPagamento(p, fallbackMonth);
  }
  async function saveMatrixCost(w, f, mk, editingId) {
    await resyncMatrix(w);
    return await E().salvarCustoMatriz(f, mk, editingId);
  }

  // ---------- checklist do fechamento ----------
  // Uma tela só com o que falta no mês; cada item leva direto para onde se resolve.
  function checklistTab(extra = [], embedded = false) {
    const api = UBY.state.api;
    const months = (UBY.state.months || []).slice();
    const mk = months.includes(ui.ckMonth) ? ui.ckMonth : months.at(-1) || "";
    ui.ckMonth = mk;
    if (!mk || !api) return `<div class="note">Sem competências carregadas ainda. Abra esta aba de novo em alguns segundos.</div>`;
    const mName = m => api.monthName?.(m) || m;
    const enc = encodeURIComponent;
    const [yy, mm] = mk.split("-").map(Number);
    const nextMk = `${mm === 12 ? yy + 1 : yy}-${String(mm === 12 ? 1 : mm + 1).padStart(2, "0")}`;
    const items = [];
    const add = (cat, status, title, detail, href, action) => items.push({ cat, status, title, detail, href, action });
    const safe = fn => { try { fn(); } catch (err) { add("Erro", "bad", "Não consegui conferir uma parte", err.message, "", ""); } };

    // 1. Recargas importadas até o fim do mês
    safe(() => {
      const endDay = new Date(yy, mm, 0);
      UBY.data("networkConfig").filter(r => UBY.isUbyModel(r.model) && r.included).forEach(r => {
        const last = r.lastDate ? new Date(r.lastDate) : null;
        if (last && last >= endDay) return;
        add("Recargas", "warn", `${r.station}: recargas importadas só até ${last ? fmt.date(last) : "—"}`, `Para fechar ${mName(mk)}, a planilha precisa ir até ${fmt.date(endDay)} (se o ponto não teve recarga nos últimos dias, pode ignorar).`,
          `#/importar/${enc(r.workId)}/${mk}`, "Importar planilha");
      });
    });
    // 2. Energia e custos por carregador
    safe(() => {
      UBY.data("financeStations").filter(s => UBY.isUbyModel(s.model) && s.model !== "third_party_management").forEach(s => {
        const sf = UBY.data("stationFinance", s.workId, s.station, mk);
        if (!sf || sf.monthKey !== mk || !sf.finance || !(sf.finance.energy > 0)) return;
        const f = sf.finance, ec = sf.energyComposition || {}, key = enc(`${s.workId}|${s.station}`);
        if (ec.estimatedCost > 0) add("Energia", "warn", `${s.station}: energia com estimativa de ${fmt.brl(ec.estimatedCost)}`, `Consumo de ${fmtDay(ec.estimatedFrom)} a ${fmtDay(ec.estimatedTo)} ainda sem fatura lançada. Acerta quando a fatura entrar.`,
          `#/parametros/energia/${key}/${enc("inv:new")}`, "Lançar fatura");
        else if (!(f.energyCost > 0) && !UBY.data("areaAccount", s.workId, s.station)?.config?.energyByHost) add("Energia", "bad", `${s.station}: energia sem custo`, `${fmt.kwh(f.energy)} vendidos e custo de energia R$ 0,00 — a margem fica inflada.`,
          `#/parametros/carregador/${key}/energyCostPerKWh/${mk}`, "Cadastrar energia");
        const am = (UBY.data("areaAccount", s.workId, s.station)?.months || []).find(x => x.key === mk);
        if (am && Math.abs(am.paidGap || 0) > 0.05) add("Repasse à área", "warn", `${s.station}: repasse pago ${fmt.brl(am.paidAmount)}, calculado hoje ${fmt.brl(am.dueAmount)}`,
          `Diferença de ${fmt.brl(Math.abs(am.paidGap))} ${am.paidGap > 0 ? "a menos" : "a mais"}: a energia ou o faturamento do mês mudou depois do pagamento. Confira a tarifa do mês; se o valor pago estava certo, corrija a tarifa, senão desfaça o pagamento e lance a diferença.`,
          `#/parametros/area/${key}`, "Conferir repasse");
        if (!(f.platform > 0)) add("Custos do carregador", "warn", `${s.station}: App / plataforma zerado`, "Nenhum percentual de plataforma nesta competência. Se o ponto paga app, cadastre.",
          `#/parametros/carregador/${key}/platformPct/${mk}`, "Conferir");
        if (!(f.management > 0)) add("Custos do carregador", "warn", `${s.station}: gestão P3 zerada`, "Nenhum percentual de gestão nesta competência.",
          `#/parametros/carregador/${key}/managementPct/${mk}`, "Conferir");
      });
    });
    // 3. Impostos
    safe(() => {
      const d = UBY.data("finance", mk).dre;
      if (!(d.taxesTotal > 0)) add("Impostos", "bad", "Impostos do mês não lançados", `Faturamento de ${fmt.brl(d.networkRevenue)} e imposto R$ 0,00: o pool dos cotistas sai maior do que deveria.`, "#/parametros/cotas", "Lançar impostos");
    });
    // 4. Custos da matriz sem destino
    safe(() => {
      const s = UBY.data("matrix", mk).summary;
      if (s.pending > 0.009) add("Custos centrais", "warn", `${fmt.brl(s.pending)} de custos centrais sem destino`, "Esse valor não está rateado para nenhum carregador.", `#/parametros/matriz/-//${mk}`, "Ajustar rateio");
    });
    // 5. Pagamentos: vencidos sem baixa e possíveis duplicidades (mês do fechamento e o seguinte)
    safe(() => {
      const bills = api.allBills();
      const overdue = bills.filter(b => !b.paid && b.status === "overdue").sort((a, b) => String(a.due).localeCompare(String(b.due)));
      if (overdue.length) add("Pagamentos", "bad", `${overdue.length} conta(s) vencida(s) sem baixa`, overdue.slice(0, 4).map(b => `${fmtDay(b.due)} · ${b.name} · ${fmt.brl(b.amount)}`).join(" · ") + (overdue.length > 4 ? " …" : ""),
        `#/parametros/pagamentos/-//${overdue[0].monthKey}`, "Dar baixa");
      const norm = v => String(v || "").toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/^uby recharge\s*-\s*/, "").replace(/[^a-z0-9]+/g, " ").trim();
      [mk, nextMk].forEach(m => {
        const rows = bills.filter(b => b.monthKey === m);
        const pairs = rows.filter((b, i) => rows.some((o, j) => j > i && Math.abs(o.amount - b.amount) < 0.01 && norm(o.station) === norm(b.station)));
        if (pairs.length) add("Pagamentos", "warn", `${pairs.length} possível(is) conta(s) em duplicidade em ${mName(m)}`, pairs.map(b => `${b.name} · ${fmt.brl(b.amount)}`).join(" · "), `#/parametros/pagamentos/-//${m}`, "Revisar");
      });
    });
    // 6. Fechamento dos cotistas
    safe(() => {
      const m = (UBY.data("investorDistribution").months || []).find(x => x.key === mk);
      if (m && !/aprovado|pago|paid/i.test(m.status || "")) add("Fechamento", "warn", `Fechamento de ${mName(mk)} ainda não aprovado`, `Pool dos cotistas ${fmt.brl(m.investorPool)} (${fmt.brl(m.perQuota)} por cota, ${m.eligibleQuotas} cotas). Aprove depois de resolver o resto da lista.`, embedded ? "#fc-aprovar" : "#/parametros/fechamentos", "Aprovar");
    });

    extra.forEach(i => add(i.cat, i.status, i.title, i.detail, i.href, i.action));
    const cats = ["Recargas", "Energia", "Custos do carregador", "Impostos", "Custos centrais", "Pagamentos", "Recebidos", "Fechamento"];
    cats.filter(c => !items.some(i => i.cat === c)).forEach(c => add(c, "ok", `${c}: tudo certo`, "", "", ""));
    const order = { bad: 0, warn: 1, ok: 2 };
    items.sort((a, b) => order[a.status] - order[b.status] || cats.indexOf(a.cat) - cats.indexOf(b.cat));
    const open = items.filter(i => i.status !== "ok");
    const badge = { bad: ["bad", "resolver"], warn: ["warn", "conferir"], ok: ["ok", "ok"] };
    if (embedded) return { open: open.length, bad: items.filter(i => i.status === "bad").length, html: `
        <div class="table-wrap"><table><thead><tr><th>Situação</th><th>Item</th><th></th></tr></thead><tbody>
          ${items.map(i => `<tr><td><span class="badge ${badge[i.status][0]}">${badge[i.status][1]}</span><small>${esc(i.cat)}</small></td>
            <td style="white-space:normal"><strong>${esc(i.title)}</strong>${i.detail ? `<small>${esc(i.detail)}</small>` : ""}</td>
            <td style="white-space:nowrap">${!i.href ? "" : i.href.startsWith("#fc-") ? `<button class="btn" type="button" data-jump="${esc(i.href.slice(1))}">${esc(i.action)} ↓</button>` : `<a class="btn ${i.status === "bad" ? "primary" : ""} link-btn" href="${i.href}">${esc(i.action)} →</a>`}</td></tr>`).join("")}
        </tbody></table></div>` };
    return `
      <div class="toolbar"><label>Competência <select class="select" id="pmCkMonth">${months.slice().reverse().map(m => `<option value="${m}" ${m === mk ? "selected" : ""}>${esc(mName(m))}</option>`).join("")}</select></label>
        <span class="spacer"></span><small>Recarregue a lista depois de resolver cada item</small></div>
      <div class="grid g3" style="margin-bottom:14px">${kpi("Pendências", fmt.int(open.length), open.length ? "clique em cada uma para resolver" : "pronto para aprovar", "", open.length ? "lead" : "lead")}${kpi("Para resolver", fmt.int(items.filter(i => i.status === "bad").length), "afetam o resultado ou o caixa", "", items.some(i => i.status === "bad") ? "bad" : "")}${kpi("Para conferir", fmt.int(items.filter(i => i.status === "warn").length), "podem estar certos, mas vale olhar")}</div>
      <section class="section"><div class="section-head"><div><p class="kicker">Fechamento de ${esc(mName(mk))}</p><h2>O que falta no mês</h2><p>Recargas, energia, custos, impostos, pagamentos e aprovação, numa lista só.</p></div></div>
        <div class="table-wrap"><table><thead><tr><th>Situação</th><th>Item</th><th></th></tr></thead><tbody>
          ${items.map(i => `<tr><td><span class="badge ${badge[i.status][0]}">${badge[i.status][1]}</span><small>${esc(i.cat)}</small></td>
            <td style="white-space:normal"><strong>${esc(i.title)}</strong>${i.detail ? `<small>${esc(i.detail)}</small>` : ""}</td>
            <td style="white-space:nowrap">${i.href ? `<a class="btn ${i.status === "bad" ? "primary" : ""} link-btn" href="${i.href}">${esc(i.action)} →</a>` : ""}</td></tr>`).join("")}
        </tbody></table></div>
      </section>`;
  }

  // Parcelado: o caixa paga as parcelas; o resultado reparte o total pelos meses que o custo cobre.
  function installmentCalc(f) {
    const amount = Number(f.amount) || 0, n = Math.max(1, Math.round(Number(f.installments) || 1)), cov = Math.max(1, Math.round(Number(f.coverage) || n));
    const total = amount * n;
    const addM = (m, k) => { if (!/^\d{4}-\d{2}$/.test(m || "")) return ""; const [y, mo] = m.split("-").map(Number); const d = new Date(y, mo - 1 + k, 1); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`; };
    const name = m => UBY.state.api?.monthName?.(m) || m;
    const s = f.startMonth;
    return `<strong>Total ${fmt.brl(total)}</strong> (${n} × ${fmt.brl(amount)})<br>
      Caixa: ${n} boleto(s) de ${fmt.brl(amount)}${s ? `, de ${esc(name(s))} a ${esc(name(addM(s, n - 1)))}` : ""}<br>
      Resultado: <strong>${fmt.brl(total / cov)} por mês</strong> durante ${cov} mês(es)${s ? `, de ${esc(name(s))} a ${esc(name(addM(s, cov - 1)))}` : ""}, rateado entre os destinos`;
  }

  function matrixTab(w, data) {
    const mk = ui.matrixMonth || data.months.at(-1) || "";
    const costs = w.loadMatrizCosts().filter(i => !i.scheduledPayment);
    const eligibleRows = w.matrizEligibleRows(w.getGeneralUnitData(), mk);
    const eligible = eligibleRows.map(r => ({ scope: w.matrizScopeKey(r), row: r, label: `${r.station || r.workName} · ${r.workName}` }));
    const editing = costs.find(c => c.id === ui.editingCost) || null;
    if (!ui.costForm) {
      ui.costForm = editing ? {
        name: editing.name, amount: editing.amount, category: editing.category, supplier: editing.supplier, kind: editing.costKind, installments: editing.installments,
        coverage: w.matrizCoverageMonths(editing), startMonth: editing.startMonth, endMonth: editing.endMonth, dueDay: editing.dueDay, method: editing.allocation, shares: (editing.targets || []).map(t => t.share || 0).join(", "),
        documentRef: editing.documentRef, notes: editing.notes,
        targets: eligible.filter(e => (editing.targets || []).some(t => { try { return w.matrizRowsMatch(w.matrizResolveTargetRow(t, eligibleRows), e.row); } catch (_) { return false; } })).map(e => e.scope)
      } : { name: "", amount: "", category: "Outros custos", supplier: "", kind: "recurring", installments: 1, coverage: 12, startMonth: new Date().toISOString().slice(0, 7), endMonth: "", dueDay: 1, method: "equal", shares: "", documentRef: "", notes: "", targets: [] };
    }
    const form = ui.costForm;
    const cats = ["Seguro", "Locacao / aluguel", "Internet / dados", "Manutencao preventiva", "Manutencao corretiva", "Licenca / plataforma", "Tributos corporativos / centralizados", "Marketing", "Administrativo", "Outros custos"];
    const inp = (k, label, type = "text", extra = "") => field(label, `<input class="select" data-cf="${k}" type="${type}" value="${esc(form[k] ?? "")}" ${extra} style="width:100%">`);
    const sel = (k, label, opts) => field(label, `<select class="select" data-cf="${k}">${opts.map(([v, l]) => `<option value="${esc(v)}" ${String(form[k]) === String(v) ? "selected" : ""}>${esc(l)}</option>`).join("")}</select>`);
    return `
      <div class="toolbar"><label>Competência <select class="select" id="pmMatrixMonth">${data.months.slice().reverse().map(m => `<option value="${m}" ${m === mk ? "selected" : ""}>${esc(UBY.state.api?.monthName?.(m) || m)}</option>`).join("")}</select></label>
        <span class="spacer"></span><small>${costs.length} custo(s) cadastrados · rateio só entre ativos UBY</small></div>
      <div class="split pm-stack" style="margin-bottom:14px">
        <section class="section" style="margin:0"><div class="section-head"><div><p class="kicker">Matriz UBY</p><h2>Custos cadastrados</h2>${(() => { try { const sm = UBY.data("matrix", mk).summary; return `<p>Em ${esc(UBY.state.api?.monthName?.(mk) || mk)}: ${fmt.int(sm.active)} custo(s) valendo · ${fmt.brl(sm.planned)} previstos · ${fmt.brl(sm.allocated)} rateados entre os carregadores${sm.pending > 0.009 ? ` · <strong style="color:var(--uby-red)">${fmt.brl(sm.pending)} sem destino</strong>` : ""}. ${UBY.jump("#/financeiro/matriz", "Ver o rateio no financeiro →")}</p>`; } catch (_) { return ""; } })()}</div></div>
          <div class="table-wrap" style="max-height:520px"><table><thead><tr><th>Custo</th><th>Tipo</th><th class="num">Valor</th><th class="num">Nesta competência</th><th>Rateio</th><th></th></tr></thead>
            <tbody>${costs.map(c => { const on = w.matrizApplies(c, mk); return `<tr class="${c.enabled ? "" : "muted"}"><td><strong>${esc(c.name)}</strong><small>${esc(c.category)}${c.supplier ? ` · ${esc(c.supplier)}` : ""}${c.enabled ? "" : " · desativado"}</small></td>
              <td>${esc(w.matrizKindLabel(c.costKind))}${c.costKind === "installment" ? `<small>${c.installments} parcela(s) · resultado em ${w.matrizCoverageMonths(c)} mês(es)</small>` : ""}<small>${esc(c.startMonth || "")}${c.endMonth ? ` até ${esc(c.endMonth)}` : ""} · dia ${c.dueDay}</small></td>
              <td class="num">${fmt.brl(c.amount)}</td><td class="num">${on ? fmt.brl(w.matrizCompetencyAmount(c)) : "—"}</td><td>${esc(w.matrizMethodLabel(c.allocation))}<small>${(c.targets || []).length} destino(s)</small></td>
              <td class="pm-actions"><button class="btn ghost" data-cost-edit="${esc(c.id)}" type="button">Editar</button>${c.enabled ? `<button class="btn ghost" data-cost-off="${esc(c.id)}" type="button" ${canWrite(w) && !busy ? "" : "disabled"}>Desativar</button>` : ""}<button class="btn ghost" data-cost-del="${esc(c.id)}" type="button" style="color:var(--uby-red)" ${canWrite(w) && !busy ? "" : "disabled"}>Excluir</button></td></tr>`; }).join("") || `<tr><td colspan="6" class="empty">Nenhum custo cadastrado.</td></tr>`}</tbody></table></div>
        </section>
        <section class="section" style="margin:0"><div class="section-head"><div><p class="kicker">${editing ? "Editando" : "Novo custo"}</p><h2>${editing ? esc(editing.name) : "Adicionar custo central"}</h2><p>${editing ? "Destinos novos passam a valer da competência escolhida em diante." : "O rateio fica gravado por competência e destino."}</p></div></div>
          <div class="grid g2" style="gap:8px">
            ${inp("name", "Nome do custo")}${inp("amount", "Valor por parcela ou competência (R$)", "number", 'step="0.01" min="0"')}
            ${sel("category", "Categoria", cats.map(c => [c, c]))}${inp("supplier", "Fornecedor")}
            ${sel("kind", "Tipo", [["recurring", "Recorrente mensal"], ["installment", "Parcelado"], ["one_off", "Pontual"]])}${form.kind === "installment" ? inp("installments", "Parcelas (boletos)", "number", 'min="1" step="1"') : "<span></span>"}
            ${form.kind === "installment" ? `${inp("coverage", "Meses que o custo cobre (resultado)", "number", 'min="1" step="1"')}<div class="note" id="pmCostCalc" style="margin:0">${installmentCalc(form)}</div>` : ""}
            ${inp("startMonth", "Início (primeira competência)", "month")}${inp("endMonth", "Fim (opcional)", "month")}
            ${form.startMonth && form.startMonth < new Date().toISOString().slice(0, 7) ? `<div class="note" style="grid-column:1/-1;border-color:var(--uby-amber)">Início em ${esc(UBY.state.api?.monthName?.(form.startMonth) || form.startMonth)}: este custo também entra nas competências passadas a partir desse mês e muda o resultado já apurado. Se ele só começou agora, use o mês atual.</div>` : ""}
            ${inp("dueDay", "Dia do vencimento", "number", 'min="1" max="31"')}${sel("method", "Rateio", [["equal", "Rateio igual"], ["power", "Por potência instalada"], ["energy", "Por kWh vendido"], ["revenue", "Por faturamento"], ["custom", "Participação definida"]])}
            ${form.method === "custom" ? inp("shares", "Participações (na ordem dos destinos, ex.: 60, 40)") : ""}${inp("documentRef", "Documento / NF")}
          </div>
          ${inp("notes", "Observações")}
          <p style="margin:10px 0 4px;font-size:11px;font-weight:800">Destinos (vazio = todos os ativos UBY)</p>
          <div class="list" style="max-height:180px;overflow:auto">${eligible.map(e => `<label class="list-row" style="justify-content:flex-start;gap:8px"><input type="checkbox" data-cf-target="${esc(e.scope)}" ${form.targets.includes(e.scope) ? "checked" : ""}>${esc(e.label)}</label>`).join("") || `<div class="note">Nenhum ativo UBY elegível nesta competência.</div>`}</div>
          <div style="display:flex;gap:8px;margin-top:12px"><button class="btn primary" id="pmCostSave" type="button" ${canWrite(w) && !busy ? "" : "disabled"}>${editing ? "Salvar alteração" : "Adicionar custo"}</button>${editing ? `<button class="btn" id="pmCostCancel" type="button">Cancelar edição</button>` : ""}</div>
        </section>
      </div>`;
  }

  function paymentsTab(w) {
    const mk = ui.payMonth;
    const items = w.loadMatrizCosts().filter(i => w.scheduledPaymentApplies(i, mk)).sort((a, b) => w.scheduledPaymentDueDate(a, mk) - w.scheduledPaymentDueDate(b, mk));
    const rows = items.map(i => {
      const st = w.scheduledPaymentStatus(i, mk), tg = w.scheduledPaymentTarget(i);
      const amount = i.scheduledPayment ? Number(i.amount || 0) : w.matrizCashAmount(i, mk);
      return { id: i.id, sched: !!i.scheduledPayment, name: i.name, category: i.category, supplier: i.supplier, source: i.scheduledPayment ? "" : "Custo da matriz", target: tg, due: w.scheduledPaymentDueDate(i, mk), dueDay: i.dueDay, amount, st };
    });
    const tot = rows.reduce((a, r) => { a.total += r.amount; if (r.st.key === "paid") a.paid += r.amount; else a.open += r.amount; if (r.st.key === "overdue") a.late += r.amount; return a; }, { total: 0, paid: 0, open: 0, late: 0 });
    const targets = schedTargets(w);
    const editing = ui.payEditing ? w.loadMatrizCosts().find(c => c.id === ui.payEditing && c.scheduledPayment) || null : null;
    if (ui.payEditing && !editing) ui.payEditing = "";
    if (editing && !ui.payForm) {
      const t0 = (editing.targets || [])[0] || {};
      const scope = !(editing.targets || []).length ? CENTRAL : targets.some(t => t.value === t0.scope) ? t0.scope : (targets.find(t => t.value.split("::")[0] === String(t0.workId || "")) || {}).value || "";
      ui.payForm = { target: scope, name: editing.name, supplier: editing.supplier || "", category: editing.category || "Outros custos", amount: editing.amount, dueDay: formDueDay(editing), startMonth: editing.startMonth || "", endMonth: editing.endMonth || "" };
    }
    const pf = ui.payForm || (ui.payForm = { target: "", name: "", supplier: "", category: "Internet / dados", amount: "", dueDay: 11, startMonth: mk, endMonth: "" });
    const inp = (k, label, type = "text", extra = "") => field(label, `<input class="select" data-pf="${k}" type="${type}" value="${esc(pf[k] ?? "")}" ${extra} style="width:100%">`);
    const can = canWrite(w) && !busy ? "" : "disabled";
    return `
      <div class="toolbar"><label>Competência <input class="select" id="pmPayMonth" type="month" value="${esc(mk)}"></label></div>
      <div class="grid g4" style="margin-bottom:14px">${kpi("Programado no mês", fmt.brl(tot.total), `${rows.length} compromisso(s)`, "", "lead")}${kpi("Em aberto", fmt.brl(tot.open), "aguardando pagamento")}${kpi("Vencido", fmt.brl(tot.late), "exige tratamento", "", tot.late ? "bad" : "")}${kpi("Pago", fmt.brl(tot.paid), "nesta competência")}</div>
      <section class="section"><div class="section-head"><div><p class="kicker">Calendário de caixa</p><h2>Pagamentos da competência</h2></div></div>
        <div class="table-wrap"><table><thead><tr><th>Pagamento</th><th>Carregador / obra</th><th>Vencimento</th><th class="num">Valor</th><th>Situação</th><th></th></tr></thead>
          <tbody>${rows.map(r => `<tr><td><strong>${esc(r.name)}</strong><small>${r.source ? `${esc(r.source)} · ` : ""}${esc(r.category)}${r.supplier ? ` · ${esc(r.supplier)}` : ""}</small></td>
            <td>${r.target.workId && r.target.targetCount <= 1 ? UBY.stationLink(r.target.workId, r.target.station || r.target.workName || "Carregador") : esc(r.target.targetCount === 1 ? r.target.station || "Carregador não identificado" : "Rede UBY · central")}<small>${esc(r.target.targetCount > 1 ? `rateado para ${r.target.targetCount} carregadores` : r.target.workName || "")}</small></td>
            <td>${r.due.toLocaleDateString("pt-BR")}<small>todo dia ${r.dueDay}</small></td><td class="num">${fmt.brl(r.amount)}</td>
            <td><span class="badge ${r.st.key === "paid" ? "ok" : r.st.key === "overdue" ? "bad" : r.st.key === "pending" ? "neutral" : "warn"}">${esc(r.st.label)}</span></td>
            <td style="white-space:nowrap">${r.st.key === "paid" ? `<button class="btn ghost" data-pay="${esc(r.id)}|pending" type="button" ${can}>Reabrir</button>` : `<button class="btn" data-pay="${esc(r.id)}|paid" type="button" ${can}>Marcar pago</button>`}
              ${r.sched ? `<button class="btn ghost" data-pay-edit="${esc(r.id)}" type="button">Editar</button>` : `<a class="btn ghost link-btn" href="#/parametros/matriz/-/${encodeURIComponent(`cost:${r.id}`)}/${esc(mk)}">Editar</a>`}</td></tr>`).join("") || `<tr><td colspan="6" class="empty">Nenhum pagamento programado nesta competência.</td></tr>`}</tbody></table></div>
      </section>
      <section class="section" data-focus="${editing ? `pay:${esc(editing.id)}` : "pay:new"}"><div class="section-head"><div><p class="kicker">${editing ? "Editando" : "Novo compromisso"}</p><h2>${editing ? esc(editing.name) : "Adicionar pagamento recorrente"}</h2><p>${editing ? "A alteração vale para todos os meses deste pagamento, inclusive os já lançados. Para parar de cobrar, use \"Remover daqui em diante\": os meses anteriores e o que já foi pago continuam no histórico." : "Entra no calendário de caixa; não altera o DRE sem lançamento financeiro."}</p></div></div>
        <div class="grid g4" style="gap:8px">
          ${field("De quem é a conta", `<select class="select" data-pf="target">${targetOptions(targets, pf.target)}</select>`)}
          ${inp("name", "Pagamento")}${inp("supplier", "Fornecedor")}
          ${field("Categoria", `<select class="select" data-pf="category">${catOptions(pf.category)}</select>`)}
          ${inp("amount", "Valor mensal (R$)", "number", 'min="0" step="0.01"')}${inp("dueDay", "Dia do vencimento", "number", 'min="1" max="31"')}${inp("startMonth", "Inicia em", "month")}${inp("endMonth", "Termina em (opcional)", "month")}
        </div>
        ${editing ? `<div style="display:flex;gap:8px;margin-top:12px;flex-wrap:wrap"><button class="btn primary" id="pmPayEditSave" type="button" ${can}>Salvar alteração</button><button class="btn" id="pmPayEditCancel" type="button">Cancelar</button><button class="btn ghost" data-pay-end="${esc(editing.id)}" type="button" style="color:var(--uby-red)" ${can}>Remover daqui em diante (a partir de ${esc(UBY.state.api?.monthName?.(mk) || mk)})</button></div>`
          : `<button class="btn primary" id="pmPayAdd" type="button" style="margin-top:12px" ${can}>Adicionar pagamento programado</button>`}
      </section>`;
  }

  // ---------- pagamentos (central) + extrato bancário ----------
  // Tudo que vence no mês numa lista só (matriz, programados, energia, repasses), com baixa na
  // própria linha, e a conferência com o extrato do banco (app/bank.js; dados em "bank-uby").
  const REC = {
    "conferido": ["ok", "Conferido no extrato"], "pago-nao-marcado": ["warn", "No banco, não marcado"], "diferenca": ["bad", "Valor diferente no extrato"],
    "sem-extrato": ["bad", "Pago, não achado no extrato"], "aberto": ["neutral", "Não achado no extrato"]
  };
  function bankState(data) {
    const B = window.UBY_BANK;
    const p = data.bank || { transactions: [], statements: [], links: {} };
    const tx = p.transactions || [];
    const from = (p.statements || []).map(s => s.from).filter(Boolean).sort()[0] || "";
    const to = (p.statements || []).map(s => s.to).filter(Boolean).sort().at(-1) || "";
    const bills = data.bills || [];
    const rec = B && tx.length ? B.reconcile(tx, bills, p.links || {}, p.rules || {}) : { bills: [], outflows: [], unmatched: [] };
    const byKey = new Map(rec.bills.map(b => [b.key, b]));
    // Só vale "não achado" para contas cujo vencimento/pagamento cai dentro do período dos extratos.
    const covered = b => from && to && (b.paidAt || b.due) >= from && (b.paidAt || b.due) <= to;
    return { p, tx, from, to, rec, byKey, covered, bills };
  }
  const billKindLabel = b => b.kind === "energia" ? "Energia" : b.kind === "area" ? "Repasse à área" : b.source || "Custo";
  const billSched = b => b.kind === "matriz" && b.source === "Pagamento programado";
  // Cada conta leva para onde ela é editada.
  const billEditHref = b => {
    const key = encodeURIComponent(`${b.workId || ""}|${b.station || ""}`);
    if (b.kind === "energia") return `#/parametros/energia/${key}/${encodeURIComponent(`inv:${b.invoiceId}`)}`;
    if (b.kind === "area") return `#/parametros/area/${key}`;
    if (b.kind === "ocupacao") return `#/parametros/carregador/${key}/${encodeURIComponent("sec:ocupacao")}`;
    if (billSched(b)) return `#/parametros/programados/-/${encodeURIComponent(`pay:${b.billId}`)}/${b.monthKey}`;
    return `#/parametros/matriz/-/${encodeURIComponent(`cost:${b.billId}`)}/${b.monthKey}`;
  };
  // Conta ↔ extrato: a conta na conciliação (mês dela) e a conta na lista de Contas a pagar.
  const billBankHref = b => `#/parametros/pagamentos/-/${encodeURIComponent(`bill:${b.key}`)}/${b.monthKey}`;
  const billListHref = b => `#/parametros/contas/-/${encodeURIComponent(`bill:${b.key}`)}`;
  // Categoria (plano de contas simplificado) e centro de custo de cada conta.
  const billCategory = b => b.kind === "energia" ? "Energia" : b.kind === "area" ? "Repasse à área" : /impost|tribut|pis\/cofins|irpj|csll/i.test(`${b.category} ${b.name}`) ? "Impostos" : (b.category || "Outros custos");
  const billCenter = b => b.station ? String(b.station).replace(/^UBY RECHARGE\s*-\s*/i, "") : "Rede UBY · central";

  // ---------- contas a pagar (estilo ERP) ----------
  // Todas as contas de todas as origens (programadas, matriz, energia, repasses, impostos) numa lista só,
  // com visões rápidas (vencidas, hoje, 7 dias, em aberto, do mês, pagas), filtros por categoria, centro
  // de custo e fornecedor, conferência com o extrato e baixa individual (com valor pago) ou em lote.
  function contasTab(w, data) {
    const can = canWrite(w) && !busy ? "" : "disabled";
    const now0 = new Date();
    const today = `${now0.getFullYear()}-${String(now0.getMonth() + 1).padStart(2, "0")}-${String(now0.getDate()).padStart(2, "0")}`;
    const plus = n => { const d = new Date(`${today}T12:00:00`); d.setDate(d.getDate() + n); return d.toISOString().slice(0, 10); };
    const in7 = plus(7);
    const bs = bankState(data);
    const f = ui.cf || (ui.cf = { view: "abertas", month: today.slice(0, 7), cat: "", cc: "", sup: "", q: "" });
    const dueOf = b => String(b.due || "").slice(0, 10);
    const paidOf = b => String(b.paidAt || "").slice(0, 10);
    // Link de outra tela: abre a visão pedida ou a visão em que a conta aparece (sem filtros que a escondam).
    if (ui.cfWant) {
      const want = ui.cfWant; ui.cfWant = null;
      if (want.view && ["vencidas", "hoje", "7dias", "abertas", "mes", "pagas"].includes(want.view)) { f.view = want.view; f.day = ""; if (want.month) f.month = want.month; }
      const wb = want.bill ? bs.bills.find(b => b.key === want.bill) : null;
      if (wb) { Object.assign(f, { view: wb.paid ? "pagas" : "abertas", month: (wb.paid ? paidOf(wb) : dueOf(wb)).slice(0, 7) || f.month, cat: "", cc: "", sup: "", q: "", day: "" }); }
    }
    // Agendada no banco: não conta como vencida; passada a data, pede a confirmação pelo extrato (ou a baixa).
    const schedOf = b => (bs.p.scheduled || {})[b.key] || null;
    const sit = b => b.paid ? "paga" : schedOf(b) ? (schedOf(b).date <= today ? "debitar" : "agendada") : dueOf(b) < today ? "vencida" : dueOf(b) === today ? "hoje" : dueOf(b) <= in7 ? "7dias" : "aberta";
    const SIT = { paga: ["ok", "Paga"], vencida: ["bad", "Vencida"], hoje: ["warn", "Vence hoje"], "7dias": ["warn", "Próximos 7 dias"], aberta: ["neutral", "Em aberto"], agendada: ["dc", "Agendada no banco"], debitar: ["warn", "Agendada · confirme no extrato"] };
    // Documentos (boleto, NF) ligados à conta: pela marca "conta:<chave>" ou pelo custo da matriz + competência.
    // Contas mescladas (duplicidade resolvida): os documentos da conta removida passam a aparecer na que ficou.
    const merged = bs.p.merged || {};
    const docKeys = b => [b.key, ...Object.keys(merged).filter(k => merged[k] === b.key)];
    const docsOf = b => (data.billDocs || []).filter(d => docKeys(b).some(k => { const [id, mk] = k.split("|");
      return String(d.notes || "").includes(`conta:${k}`) || ((b.kind === "matriz" || k !== b.key) && d.matrix_cost_id === id && d.competence_key === mk); }));
    const all = bs.bills.filter(b => b.amount > 0);
    // Possível duplicidade: mesmo carregador, mesmo valor e vencimento com até 10 dias de diferença
    // (ex.: pagamento programado "Copel" e a fatura da Copel lançada em Energia).
    const normSt = v => String(v || "").toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/^uby recharge\s*-\s*/, "").replace(/[^a-z0-9]+/g, " ").trim();
    const dDays = (a, b) => Math.abs((new Date(`${dueOf(a)}T12:00:00`) - new Date(`${dueOf(b)}T12:00:00`)) / 86400000);
    const dupsOf = b => all.filter(o => o.key !== b.key && Math.abs(o.amount - b.amount) < 0.01 && normSt(o.station) === normSt(b.station) && dDays(o, b) <= 10);
    const dupBox = b => {
      const d = dupsOf(b); if (!d.length) return "";
      const names = d.map(o => `"${esc(o.name)}"`).join(", ");
      const mine = billSched(b) && !b.paid;
      const acts = mine ? `<div style="display:flex;gap:6px;flex-wrap:wrap;margin-top:4px">
          ${d.filter(o => !billSched(o)).map(o => `<button class="btn" data-c-merge="${esc(b.key)}|${esc(o.key)}" type="button" style="height:26px;padding:0 9px;font-size:12px" title="Mantém &quot;${esc(o.name)}&quot;, leva para ela o boleto e o agendamento deste e remove este pagamento programado" ${can}>⇄ Mesclar com "${esc(o.name)}"</button>`).join("")}
          <button class="btn ghost" data-pay-end="${esc(b.billId)}" data-month="${esc(b.monthKey)}" type="button" style="height:26px;padding:0 9px;font-size:12px;color:var(--uby-red)" ${can}>🗑 Excluir este</button></div>`
        : d.some(o => billSched(o) && !o.paid) ? `<small>use Mesclar ou Excluir na linha do pagamento programado</small>`
        : `<small>abra a conta (✎) para corrigir ou excluir</small>`;
      return `<div style="margin-top:4px"><span class="badge warn">possível duplicidade</span><small>mesmo carregador e valor que ${names}</small>${acts}</div>`;
    };
    const VIEWS = [...(f.day ? [["dia", `Dia ${fmtDay(f.day)}`, b => !b.paid && dueOf(b) === f.day]] : []), ["vencidas", "Vencidas", b => sit(b) === "vencida" || sit(b) === "debitar"], ["hoje", "Vencem hoje", b => sit(b) === "hoje"], ["7dias", "Próximos 7 dias", b => !b.paid && dueOf(b) >= today && dueOf(b) <= in7],
      ["abertas", "Todas em aberto", b => !b.paid], ["mes", "Vencem no mês", b => dueOf(b).slice(0, 7) === f.month], ["pagas", "Pagas no mês", b => b.paid && paidOf(b).slice(0, 7) === f.month]];
    const view = VIEWS.find(v => v[0] === f.view) || VIEWS[3];
    const q = String(f.q || "").toLowerCase();
    const rows = all.filter(view[2]).filter(b => (!f.cat || billCategory(b) === f.cat) && (!f.cc || billCenter(b) === f.cc) && (!f.sup || (b.supplier || "—") === f.sup)
      && (!q || `${b.name} ${b.supplier} ${b.station} ${b.category}`.toLowerCase().includes(q)))
      .sort((a, b) => f.view === "pagas" ? paidOf(b).localeCompare(paidOf(a)) : dueOf(a).localeCompare(dueOf(b)));
    const sum = list => list.reduce((s, b) => s + b.amount, 0);
    const k = { late: all.filter(b => sit(b) === "vencida"), today: all.filter(b => sit(b) === "hoje"), week: all.filter(b => !b.paid && dueOf(b) > today && dueOf(b) <= in7),
      open: all.filter(b => !b.paid), paid: all.filter(b => b.paid && paidOf(b).slice(0, 7) === f.month) };
    const opts = (list, cur) => list.map(v => `<option value="${esc(v)}" ${v === cur ? "selected" : ""}>${esc(v)}</option>`).join("");
    const uniq = fn => [...new Set(all.map(fn))].sort((a, b) => a.localeCompare(b, "pt-BR"));
    const recOf = b => { const r = bs.byKey.get(b.key); if (!r || r.status === "aberto" || r.status === "sem-extrato") return bs.covered(b) && r ? r : null; return r; };
    const recTxt = b => { const r = recOf(b); if (!bs.tx.length || !r) return ""; const [cls, label] = REC[r.status]; return `<a class="pm-badge-link" href="${billBankHref(b, r)}" title="Abrir esta conta na conciliação com o extrato"><span class="badge ${cls}" style="font-size:10px">${label}</span></a>`; };
    const sel = ui.cfSel || (ui.cfSel = new Set());
    [...sel].forEach(key => { if (!rows.some(b => b.key === key && !b.paid)) sel.delete(key); });
    const panel = b => {
      const r = recOf(b);
      const isArea = b.kind === "area", isMatrix = b.kind === "matriz";
      const due = Number(b.dueAmount ?? b.amount);
      return `<tr><td colspan="9"><div style="display:flex;gap:8px;align-items:flex-end;flex-wrap:wrap">
        ${field("Pago em", `<input class="select" type="date" data-c-date value="${esc(r?.bankDate || today)}" style="width:150px">`)}
        ${isArea || isMatrix ? field(`Valor pago (${isArea ? "devido" : "previsto"} ${fmt.brl(due)})`, `<input class="select" type="number" step="0.01" min="0" data-c-amount data-due="${esc(due.toFixed(2))}" value="${esc((r && !r.sharedWith.length && r.tx.length ? r.paidTotal : due).toFixed(2))}" style="width:150px">`) : `<small style="padding-bottom:8px">Valor: <strong>${fmt.brl(b.amount)}</strong> · para mudar, edite a fatura em Energia</small>`}
        ${isArea ? field("Se o valor pago for diferente", `<select class="select" data-c-diff style="width:240px"><option value="next">Levar a diferença para o mês seguinte</option><option value="drop">Zerar a diferença</option></select>`) : ""}
        <button class="btn primary" data-c-confirm="${esc(b.key)}" type="button" ${can}>Confirmar pagamento</button>
        <button class="btn ghost" data-c-cancel type="button">Cancelar</button></div></td></tr>`;
    };
    const selTotal = sum(rows.filter(b => sel.has(b.key)));
    // Contas a receber: repasse da Spott à UBY de cada competência, no dia 10 do mês seguinte (mesma conta e
    // mesma conferência com o extrato da aba Fechamento). O mês corrente aparece com o valor até hoje e a projeção.
    const curMk = today.slice(0, 7);
    const rcv = (() => {
      let rows = [];
      try { rows = receivedRows(data.bank); } catch (_) { return []; }
      return rows.filter(r => r.mk >= RCV_FROM).map(r => {
        const due = `${r.nx}-10`, current = r.mk === curMk;
        const [yy, mm] = r.mk.split("-").map(Number), days = new Date(yy, mm, 0).getDate(), elapsed = Math.max(1, Number(today.slice(8, 10)) - (current ? 1 : 0) || 1);
        const projected = current ? Math.round(r.uby / elapsed * days * 100) / 100 : r.uby;
        const st = current ? ["neutral", "Em andamento"] : r.ubyGot != null ? (Math.abs(r.ubyDiff) <= TOL ? ["ok", "Recebido"] : ["bad", `Recebido com diferença de ${fmt.brl(r.ubyDiff)}`])
          : today > due ? (r.covered ? ["bad", "Não caiu no extrato"] : ["warn", "Venceu · anexe o extrato"]) : ["neutral", "A receber"];
        return { ...r, due, current, projected, elapsed, st, open: r.ubyGot == null };
      });
    })();
    // Agenda dos próximos 30 dias: calendário, o que falta agendar no banco, saídas por semana e por categoria.
    // Clicar num dia ou categoria filtra a lista abaixo.
    // Reembolso de energia de quem usa o medidor do carregador (ex.: Lava Car no Central JK), lançado em
    // Parâmetros → carregador → Energia. Em aberto até marcar recebido; vencido fica em vermelho, como conta a pagar.
    const rbList = (() => { try { return UBY.state.api?.energyReceivables?.(new Date(`${today}T12:00:00`)) || []; } catch (_) { return []; } })();
    const receivePanel = () => {
      if (!rcv.length && !rbList.length) return "";
      const mName = m => UBY.state.api?.monthName?.(m) || m;
      const open = rcv.filter(r => r.open && !r.current), cur = rcv.find(r => r.current);
      const next = [...open].sort((a, b) => a.due.localeCompare(b.due))[0] || cur;
      const late = open.filter(r => today > r.due);
      const inMonth = rcv.filter(r => r.nx === curMk && r.ubyGot != null);
      const diffs = rcv.filter(r => r.ubyGot != null && Math.abs(r.ubyDiff) > TOL);
      const rows = rcv.slice().reverse().slice(0, 6);
      const rbLate = rbList.filter(r => r.overdue), nLate = late.length + diffs.length + rbLate.length;
      const rate = v => `R$ ${Number(v).toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 6 })}/kWh`;
      return `<section class="section" id="cfReceber"><div class="section-head"><div><p class="kicker">Financeiro</p><h2>Contas a receber</h2>
          <p>Repasse da Spott à UBY: o fechamento de cada mês cai no dia 10 do mês seguinte. Previsto = faturamento − Spott − P3 − área paga na origem + royalties (a mesma conta do Fechamento), conferido com a entrada da Spott no extrato. E o reembolso de energia de quem usa o medidor do carregador (ex.: lava car).</p></div>
          <div class="pm-head-actions"><a class="btn" href="#/parametros/fechamento/-/sec:recebidos">Conferir no fechamento →</a><a class="btn" href="#/parametros/pagamentos/-/sec:extrato">🏦 Extrato</a></div></div>
        <div class="grid g4" style="margin-bottom:12px">
          ${kpi("A receber", fmt.brl(open.reduce((s, r) => s + r.uby, 0) + rbList.reduce((s, r) => s + r.amount, 0)), [open.length || !rbList.length ? `${fmt.int(open.length)} competência(s) fechada(s)` : "", rbList.length ? `${fmt.int(rbList.length)} reembolso(s) de energia` : ""].filter(Boolean).join(" + "), "", "lead")}
          ${kpi("Próximo recebimento", next ? fmt.brl(next.current ? next.projected : next.uby) : "—", next ? `${esc(fmtDay(next.due))} · ${esc(mName(next.mk))}${next.current ? " (projeção)" : ""}` : "")}
          ${kpi(`Recebido em ${esc(mName(curMk))}`, fmt.brl(inMonth.reduce((s, r) => s + r.ubyGot, 0)), inMonth.length ? "conferido no extrato" : "ainda nada no extrato")}
          ${kpi("Atrasado ou com diferença", fmt.int(nLate), nLate ? "veja na tabela" : "tudo em dia", "", nLate ? "bad" : "")}
        </div>
        ${rbList.length ? `<h3 style="margin:4px 0 8px;font-size:13px">Reembolso de energia ${rbLate.length ? `<span class="badge bad">${fmt.int(rbLate.length)} vencido(s) · ${fmt.brl(rbLate.reduce((s, r) => s + r.amount, 0))}</span>` : ""}</h3>
        <div class="table-wrap" style="margin-bottom:14px"><table><thead><tr><th>Vencimento</th><th>Conta</th><th>Centro de custo</th><th class="num">Valor</th><th>Situação</th><th></th></tr></thead><tbody>
          ${rbList.map(r => `<tr${r.overdue ? ' style="background:rgba(183,84,80,.06)"' : ""}>
            <td><strong>${r.dueDate ? fmtDay(r.dueDate) : "—"}</strong>${r.overdue ? `<small style="color:var(--uby-red)">há ${fmt.int(-r.days)} dia(s)</small>` : ""}</td>
            <td style="white-space:normal"><a class="edit-link" href="#/parametros/carregador/${encodeURIComponent(`${r.workId}|${r.station}`)}/sec:energia/${esc(r.competence)}" title="Abrir onde o reembolso é lançado"><strong>Reembolso de energia de ${esc(mName(r.competence))}</strong><span aria-hidden="true"> ✎</span></a>
              <small>${esc(r.payer)} · ${fmt.kwh(r.kwh)}${r.rate ? ` × ${esc(rate(r.rate))}` : " · aguarda a fatura da Copel do mês"}${r.note ? ` · ${esc(r.note)}` : ""}</small></td>
            <td>${UBY.stationLink ? UBY.stationLink(r.workId, r.station) : esc(r.station)}</td>
            <td class="num"><strong>${r.amount ? fmt.brl(r.amount) : "—"}</strong></td>
            <td><span class="badge ${r.overdue ? "bad" : r.days === 0 ? "warn" : "neutral"}">${r.overdue ? "Vencida" : r.days === 0 ? "Vence hoje" : "A receber"}</span></td>
            <td><button class="btn primary" type="button" data-rb-recv="${esc(r.id)}" ${can}>Marcar recebido</button></td></tr>`).join("")}
        </tbody></table></div>` : ""}
        ${rows.length ? `${rbList.length ? `<h3 style="margin:4px 0 8px;font-size:13px">Repasse da Spott</h3>` : ""}<div class="table-wrap"><table><thead><tr><th>Competência</th><th>Vencimento</th><th class="num">Previsto</th><th class="num">Recebido</th><th>Situação</th></tr></thead><tbody>
          ${rows.map(r => `<tr${r.st[0] === "bad" ? ' class="row-late"' : ""}><td><a class="edit-link" href="#/parametros/fechamento/-/sec:recebidos/${esc(r.mk)}" title="Abrir a conferência deste mês no fechamento"><strong>${esc(mName(r.mk))}</strong><span aria-hidden="true"> ↗</span></a><small>Spott · repasse UBY</small></td><td>${esc(fmtDay(r.due))}</td>
            <td class="num"><strong>${fmt.brl(r.current ? r.projected : r.uby)}</strong>${r.current ? `<small>${fmt.brl(r.uby)} em ${fmt.int(r.elapsed)} dia(s) · projeção pelo ritmo</small>` : ""}</td>
            <td class="num">${r.ubyGot == null ? "—" : `${fmt.brl(r.ubyGot)}<small>${r.ubyManual ? "informado" : `extrato · ${esc(mName(r.nx))}`}</small>`}</td>
            <td><span class="badge ${r.st[0]}">${esc(r.st[1])}</span></td></tr>`).join("")}
        </tbody></table></div>` : ""}
        <p class="source-line">A projeção do mês em andamento segue o ritmo até hoje e muda a cada importação de recargas. Diferença de até ${fmt.brl(TOL)} é arredondamento. Se a Spott pagar a menos, confira em Fechamento › Recebidos.</p>
      </section>`;
    };
    const agendaPanel = () => {
      const end = plus(30), iso = d => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
      const open30 = all.filter(b => !b.paid && dueOf(b) >= today && dueOf(b) <= end);
      if (!open30.length && !k.late.length) return "";
      const short = v => v >= 1000 ? `${(v / 1000).toLocaleString("pt-BR", { maximumFractionDigits: 1 })} mil` : String(Math.round(v));
      const scheduled = open30.filter(b => schedOf(b)), toSchedule = open30.filter(b => !schedOf(b));
      const pctSched = sum(open30) > 0 ? sum(scheduled) / sum(open30) * 100 : 0;
      const byDay = new Map();
      open30.forEach(b => { const d = byDay.get(dueOf(b)) || { total: 0, n: 0, open: 0 }; d.total += b.amount; d.n++; if (!schedOf(b)) d.open++; byDay.set(dueOf(b), d); });
      const maxDay = Math.max(1, ...[...byDay.values()].map(d => d.total));
      const inByDay = new Map(rcv.filter(r => r.open && r.due >= today && r.due <= end).map(r => [r.due, r.current ? r.projected : r.uby]));
      // Grade de segunda a domingo, da semana de hoje até a semana do último dia.
      const start = new Date(`${today}T12:00:00`); start.setDate(start.getDate() - (start.getDay() + 6) % 7);
      const cells = [];
      for (const d = new Date(start); iso(d) <= end || (cells.length % 7); d.setDate(d.getDate() + 1)) {
        const day = iso(d), info = byDay.get(day), out = day < today || day > end, mark = day === today ? " today" : "", on = f.view === "dia" && f.day === day ? " on" : "";
        const heat = info ? (.12 + .6 * info.total / maxDay).toFixed(2) : 0;
        const inc = inByDay.get(day), incTag = inc ? `<i class="ag-in" title="Repasse previsto da Spott">+${esc(short(inc))}</i>` : "";
        cells.push(out || !info ? `<div class="ag-day${out ? " out" : ""}${mark}"><span>${d.getDate()}</span>${incTag}</div>`
          : `<button type="button" class="ag-day has${mark}${on}" data-cp-day="${day}" style="background:rgba(var(--uby-heat),${heat})" title="${esc(fmtDay(day))}: ${fmt.int(info.n)} conta(s), ${esc(fmt.brl(info.total))}${info.open ? "" : " · tudo agendado"}"><span>${d.getDate()}${info.open ? "" : " ✓"}</span>${incTag}<b>${esc(short(info.total))}</b></button>`);
      }
      // Saídas por blocos de 7 dias a partir de hoje, em curva.
      const weeks = [0, 1, 2, 3].map(i => { const a = plus(i * 7), z = plus(i * 7 + 6); return { a, total: sum(open30.filter(b => dueOf(b) >= a && dueOf(b) <= z)) }; });
      const W = 520, H = 170, L = 16, Rr = 16, T = 28, B = 26, top = Math.max(1, ...weeks.map(x => x.total));
      const pts = weeks.map((x, i) => [L + i * (W - L - Rr) / (weeks.length - 1), T + (H - T - B) * (1 - x.total / top)]);
      const base = H - B, cl = v => Math.min(Math.max(v, T), base);
      let path = `M${pts[0][0].toFixed(1)},${pts[0][1].toFixed(1)}`;
      pts.slice(0, -1).forEach((p1, i) => { const p0 = pts[i - 1] || p1, p2 = pts[i + 1], p3 = pts[i + 2] || p2;
        path += ` C${(p1[0] + (p2[0] - p0[0]) / 6).toFixed(1)},${cl(p1[1] + (p2[1] - p0[1]) / 6).toFixed(1)} ${(p2[0] - (p3[0] - p1[0]) / 6).toFixed(1)},${cl(p2[1] - (p3[1] - p1[1]) / 6).toFixed(1)} ${p2[0].toFixed(1)},${p2[1].toFixed(1)}`; });
      const biggest = weeks.reduce((m, x) => x.total > m.total ? x : m, weeks[0]);
      const anchor = i => i === 0 ? "start" : i === weeks.length - 1 ? "end" : "middle";
      const curve = `<svg viewBox="0 0 ${W} ${H}" role="img" aria-label="Saídas por semana" style="width:100%;height:auto;display:block"><defs><linearGradient id="agGrad" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="var(--uby-green)" stop-opacity=".3"/><stop offset="1" stop-color="var(--uby-green)" stop-opacity="0"/></linearGradient></defs>
        <line x1="${L}" x2="${W - Rr}" y1="${base}" y2="${base}" stroke="var(--uby-line)"/><path d="${path} L${pts[pts.length - 1][0]},${base} L${pts[0][0]},${base} Z" fill="url(#agGrad)"/><path d="${path}" fill="none" stroke="var(--uby-green)" stroke-width="2.4" stroke-linecap="round"/>
        ${weeks.map((x, i) => `<circle cx="${pts[i][0]}" cy="${pts[i][1]}" r="3.5" fill="${x === biggest && x.total ? "var(--uby-amber)" : "var(--uby-green)"}"/><text x="${pts[i][0]}" y="${pts[i][1] - 9}" text-anchor="${anchor(i)}" font-size="11.5" font-weight="700" fill="var(--uby-ink)">${esc(fmt.brl(x.total))}</text><text x="${pts[i][0]}" y="${H - 8}" text-anchor="${anchor(i)}" font-size="10.5" fill="var(--uby-muted)">a partir de ${esc(fmtDay(x.a).slice(0, 5))}</text>`).join("")}</svg>`;
      // Categorias: maiores primeiro.
      const cats = [...open30.reduce((m, b) => m.set(billCategory(b), (m.get(billCategory(b)) || 0) + b.amount), new Map())].sort((a, b) => b[1] - a[1]);
      const catMax = Math.max(1, ...cats.map(c => c[1]));
      // O que pede ação: vencidas, agendadas a confirmar e o que vence em 7 dias sem estar agendado.
      const action = all.filter(b => !b.paid && (sit(b) === "vencida" || sit(b) === "debitar" || (!schedOf(b) && dueOf(b) >= today && dueOf(b) <= in7))).sort((a, b) => dueOf(a).localeCompare(dueOf(b)));
      const why = b => sit(b) === "vencida" ? ["bad", "Vencida"] : sit(b) === "debitar" ? ["warn", "Confirmar no extrato"] : docsOf(b).length ? ["warn", "Agendar no banco"] : ["neutral", "Sem boleto · agendar"];
      return `<section class="section" id="cfAgenda"><div class="section-head"><div><p class="kicker">Próximos 30 dias</p><h2>Agenda de pagamentos</h2><p>Tudo que vence até ${esc(fmtDay(end))}. Clique num dia ou numa categoria para ver as contas na lista abaixo.</p></div></div>
        <div class="grid g4" style="margin-bottom:12px">
          ${kpi("A pagar em 30 dias", fmt.brl(sum(open30)), `${fmt.int(open30.length)} conta(s)`, "", "lead")}
          ${kpi("Já agendado no banco", fmt.brl(sum(scheduled)), `${fmt.pct1(pctSched)} do total · ${fmt.int(scheduled.length)} conta(s)`)}
          ${kpi("Falta agendar", fmt.brl(sum(toSchedule)), `${fmt.int(toSchedule.length)} conta(s)`)}
          ${kpi("Semana mais pesada", fmt.brl(biggest.total), `a partir de ${esc(fmtDay(biggest.a))}`)}
        </div>
        <div class="ag-grid">
          <div class="ag-box"><div class="ag-title"><strong>Calendário de vencimentos</strong><small>quanto mais escuro, mais sai · ✓ tudo agendado · <span style="color:var(--uby-green)">+ entrada prevista</span></small></div>
            <div class="ag-cal">${["Seg", "Ter", "Qua", "Qui", "Sex", "Sáb", "Dom"].map(d => `<em>${d}</em>`).join("")}${cells.join("")}</div></div>
          <div class="ag-box"><div class="ag-title"><strong>Precisa da sua ação</strong><small>${fmt.int(action.length)} conta(s) · ${esc(fmt.brl(sum(action)))}</small></div>
            ${action.length ? `<div class="ag-list">${action.slice(0, 7).map(b => { const [cls, label] = why(b); return `<button type="button" class="ag-item" data-cp-day="${esc(dueOf(b))}"><span class="ag-name">${esc(b.name)}<small>${esc(fmtDay(dueOf(b)))} · ${esc(billCenter(b))}</small></span><span class="ag-val"><strong>${esc(fmt.brl(b.amount))}</strong><span class="badge ${cls}" style="font-size:10px">${esc(label)}</span></span></button>`; }).join("")}</div>${action.length > 7 ? `<small>e mais ${fmt.int(action.length - 7)} na lista abaixo</small>` : ""}` : `<p class="source-line">Nada pendente: vencidas em dia e os próximos 7 dias agendados.</p>`}</div>
          <div class="ag-box"><div class="ag-title"><strong>Saídas por semana</strong><small>blocos de 7 dias a partir de hoje</small></div>${curve}</div>
          <div class="ag-box"><div class="ag-title"><strong>Por categoria</strong><small>próximos 30 dias</small></div>
            ${cats.map(([c, v]) => `<button type="button" class="ag-cat${f.cat === c ? " on" : ""}" data-cp-cat="${esc(c)}"><span><span>${esc(c)}</span><strong>${esc(fmt.brl(v))}</strong></span><i><u style="width:${(v / catMax * 100).toFixed(1)}%"></u></i></button>`).join("")}</div>
        </div></section>`;
    };
    // Impostos projetados sobre o recebido no extrato: uma linha por guia (PIS/COFINS no mês, IRPJ/CSLL no trimestre).
    const taxPanel = (() => {
      const B = window.UBY_BANK;
      if (!B?.taxPlan || !bs.tx.length) return "";
      let plan, res;
      try { plan = B.taxPlan(bs.tx, bs.p.links || {}); res = B.applyTaxPlan(w.loadMatrizCosts(), plan.lines, w.matrizNormalizeCost); } catch (_) { return ""; }
      if (!plan.lines.length && !res.report.removed.length) return "";
      const rp = res.report, pending = rp.added.length + rp.updated.length + rp.removed.length;
      const st = id => rp.added.includes(id) ? ["warn", "ainda não lançada"] : rp.updated.includes(id) ? ["warn", "desatualizada"] : rp.locked.includes(id) ? ["neutral", "guia real (valor travado)"] : rp.paid.includes(id) ? ["ok", "paga"] : ["ok", "em dia"];
      return `<section class="section" id="cfImpostos"><div class="section-head"><div><p class="kicker">Impostos</p><h2>Guias projetadas sobre o recebido</h2>
          <p>Uma linha por guia, calculada sobre o que entrou na conta (Spott, Raio, Move e cartão): PIS/COFINS no mês (3,65%) e IRPJ/CSLL no trimestre (7,68%). Atualiza sozinha quando você anexa o extrato ou corrige a origem de uma entrada. Quando a guia real sair, edite o valor da linha: ele fica travado.</p></div>
          <div style="flex:none"><button class="btn primary" id="pmTaxSync" type="button" style="white-space:nowrap" ${can} ${pending ? "" : "disabled"}>Atualizar linhas de imposto${pending ? ` (${pending})` : ""}</button></div></div>
        <div class="table-wrap"><table><thead><tr><th>Guia</th><th class="num">Recebido (base)</th><th class="num">Valor projetado</th><th>Vencimento</th><th>Situação</th></tr></thead><tbody>
          ${plan.lines.map(L => { const [cls, label] = st(L.id); return `<tr><td style="white-space:normal"><strong>${esc(L.name)}</strong></td><td class="num">${fmt.brl(L.base)}</td><td class="num"><strong>${fmt.brl(L.amount)}</strong></td><td>${fmtDay(L.dueDate)}</td>
            <td><span class="badge ${cls}">${esc(label)}</span>${rp.locked.includes(L.id) ? ` <button class="btn ghost" data-tax-force="${esc(L.id)}" type="button" ${can}>Voltar à projeção</button>` : ""}</td></tr>`; }).join("")}
          ${rp.removed.map(id => `<tr><td colspan="4"><small>${esc(id)}: sem recebido na base</small></td><td><span class="badge warn">será removida</span></td></tr>`).join("")}
        </tbody></table></div>
        ${plan.warnings.map(m => `<div class="note" style="border-color:var(--uby-amber,#c9962b);margin-top:8px">${esc(m)}</div>`).join("")}
        <p class="source-line">Base: entradas de Spott, Move, Raio (Pix e Stripe) e cartão, no mês do recebimento. "Rendimentos", "Outras entradas" e "Não é da UBY" ficam de fora. Antes de out/2026 valem as guias reais já emitidas. Vencimento que cai em fim de semana ou feriado nacional vai para o dia útil anterior. A data lida na guia anexada tem prioridade.</p>
      </section>`;
    })();
    const docPanel = b => {
      const sc = schedOf(b);
      return `<tr><td colspan="9"><div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(280px,1fr));gap:12px">
        ${b.paid ? "" : `<div class="note" style="margin:0"><strong>🏦 Pagamento agendado no banco</strong><br><small>Marque quando já deixou o pagamento autorizado para a data. A conta sai de "vencida"; quando o débito aparecer no extrato, confirme na conciliação.</small>
          <div style="display:flex;gap:8px;align-items:flex-end;flex-wrap:wrap;margin-top:8px">${field("Débito agendado para", `<input class="select" type="date" data-c-sched-date value="${esc(sc?.date || dueOf(b) || today)}" style="width:160px">`)}
            <button class="btn primary" data-c-sched="${esc(b.key)}" type="button" ${can}>${sc ? "Atualizar agendamento" : "Marcar como agendado"}</button>
            ${sc ? `<button class="btn ghost" data-c-unsched="${esc(b.key)}" type="button" ${can}>Tirar agendamento</button>` : ""}</div>
          ${sc ? `<small>agendado em ${fmtDay(sc.at)}${sc.by ? ` por ${esc(sc.by)}` : ""}</small>` : ""}</div>`}
        <div class="note" style="margin:0"><strong>📎 Anexar boleto, NF ou comprovante</strong><br><small>Fica privado, ligado a esta conta (${esc(b.name)} · ${fmtDay(dueOf(b))}). PDF ou imagem até 15 MB.</small>
          <div style="display:flex;gap:8px;align-items:flex-end;flex-wrap:wrap;margin-top:8px">
            ${field("Tipo", `<select class="select" data-c-doc-type style="width:140px">${[["boleto", "Boleto"], ["nota_fiscal", "Nota fiscal"], ["fatura", "Fatura"], ["recibo", "Comprovante"], ["contrato", "Contrato"], ["outro", "Outro"]].map(([v, l]) => `<option value="${v}">${l}</option>`).join("")}</select>`)}
            ${field("Número (opcional)", `<input class="select" data-c-doc-num style="width:150px">`)}
            ${field("Arquivo", `<input class="select" type="file" data-c-doc-file accept="application/pdf,image/jpeg,image/png,image/webp" style="width:230px;padding-top:6px">`)}
            ${b.kind === "matriz" && !b.paid ? field("Vencimento", `<input class="select" type="date" data-c-doc-due value="${esc(dueOf(b))}" style="width:150px">`) : ""}
            <button class="btn primary" data-c-doc-save="${esc(b.key)}" type="button" ${can}>Anexar</button></div><small data-c-doc-read></small>
          ${docsOf(b).length ? `<small>Já anexado: ${docsOf(b).map(d => esc(d.file_name || d.document_type)).join(", ")}</small>` : ""}</div>
        </div><div style="margin-top:8px"><button class="btn ghost" data-c-doc-close type="button">Fechar</button></div></td></tr>`;
    };
    // Cartões do topo: um clique abre a lista já na visão do cartão.
    const kpiGo = (v, label, value, sub, cls = "") => `<article class="kpi kpi-go ${cls}${f.view === v ? " on" : ""}" data-cf-view="${v}" tabindex="0" role="button" title="Ver estas contas na lista"><span class="k">${esc(label)}</span><strong class="v">${value}</strong><span class="s">${sub}</span></article>`;
    const agenda = agendaPanel(), receber = receivePanel();
    return `
      <div class="grid g5" style="margin-bottom:14px">
        ${kpiGo("vencidas", "Vencido", fmt.brl(sum(k.late)), `${fmt.int(k.late.length)} conta(s)`, k.late.length ? "bad" : "")}
        ${kpiGo("hoje", "Vence hoje", fmt.brl(sum(k.today)), `${fmt.int(k.today.length)} conta(s)`, k.today.length ? "warn" : "")}
        ${kpiGo("7dias", "Próximos 7 dias", fmt.brl(sum(k.week)), `${fmt.int(k.week.length)} conta(s)`)}
        ${kpiGo("abertas", "Total em aberto", fmt.brl(sum(k.open)), `${fmt.int(k.open.length)} conta(s)`, "lead")}
        ${kpiGo("pagas", `Pago em ${UBY.state.api?.monthName?.(f.month) || f.month}`, fmt.brl(sum(k.paid)), `${fmt.int(k.paid.length)} conta(s)`)}
      </div>
      <nav class="cc-jump" aria-label="Ir para">${[agenda ? ["cfAgenda", "Agenda de 30 dias"] : null, receber ? ["cfReceber", "Contas a receber"] : null, taxPanel ? ["cfImpostos", "Impostos"] : null, ["cfList", `Lista de contas (${fmt.int(k.open.length)} em aberto)`]].filter(Boolean).map(([id, l]) => `<button type="button" data-jump="${id}">${esc(l)}</button>`).join("")}</nav>
      ${agenda}
      ${receber}
      ${taxPanel}
      <section class="section" id="cfList" data-focus="sec:lista"><div class="section-head"><div><p class="kicker">Financeiro</p><h2>Contas a pagar</h2><p>Todas as contas numa lista só: internet, aluguel, seguro, energia (Copel e arrendamento), repasses às áreas e impostos. Pague aqui (com o valor real, se teve desconto ou juros), em lote, ou concilie com o extrato.</p></div>
          <div class="pm-head-actions"><a class="btn primary" href="#/parametros/pagamentos/-/sec:nova" title="Conta recorrente de um carregador">＋ Nova conta</a><a class="btn" href="#/parametros/boleto" title="Ler um boleto, fatura ou nota e lançar">📄 Lançar boleto</a><a class="btn" href="#/parametros/pagamentos/-/sec:extrato">🏦 Conciliar extrato</a></div></div>
        <div class="seg" id="cfView" style="margin-bottom:10px">${VIEWS.map(([v, l, fn]) => `<button type="button" data-v="${v}" class="${f.view === v ? "on" : ""}">${esc(l)}${["vencidas", "hoje", "7dias"].includes(v) ? ` <b>${all.filter(fn).length}</b>` : ""}</button>`).join("")}</div>
        <div class="toolbar" style="box-shadow:none;margin-bottom:10px">
          ${["mes", "pagas"].includes(f.view) ? `<input class="select" type="month" data-cff="month" value="${esc(f.month)}">` : ""}
          <select class="select" data-cff="cat"><option value="">Todas as categorias</option>${opts(uniq(billCategory), f.cat)}</select>
          <select class="select" data-cff="cc"><option value="">Todos os centros de custo</option>${opts(uniq(billCenter), f.cc)}</select>
          <select class="select" data-cff="sup"><option value="">Todos os fornecedores</option>${opts(uniq(b => b.supplier || "—"), f.sup)}</select>
          <input class="search" data-cff="q" placeholder="Buscar conta, fornecedor…" value="${esc(f.q)}">
          <span class="spacer"></span>${f.cat || f.cc || f.sup || f.q ? `<button class="btn ghost" data-cf-clear type="button">Limpar filtros</button>` : ""}<small>${fmt.int(rows.length)} conta(s) · ${fmt.brl(sum(rows))}</small></div>
        ${sel.size ? `<div class="note" style="display:flex;gap:8px;align-items:center;flex-wrap:wrap;margin-bottom:10px"><strong>${fmt.int(sel.size)} selecionada(s) · ${fmt.brl(selTotal)}</strong>
          pagas em <input class="select" type="date" id="cfBulkDate" value="${esc(today)}" style="width:150px">
          <button class="btn primary" id="cfBulkPay" type="button" ${can}>Marcar como pagas (valor previsto)</button><button class="btn ghost" id="cfBulkClear" type="button">Limpar seleção</button></div>` : ""}
        <div class="table-wrap"><table><thead><tr><th style="width:28px"><input type="checkbox" id="cfAll" ${rows.some(b => !b.paid) && rows.filter(b => !b.paid).every(b => sel.has(b.key)) ? "checked" : ""}></th><th>Vencimento</th><th>Conta</th><th>Centro de custo</th><th>Categoria</th><th class="num">Valor</th><th>Situação</th><th>Extrato</th><th></th></tr></thead>
          <tbody>${rows.map(b => `<tr data-focus="bill:${esc(b.key)}"${sit(b) === "vencida" ? ' class="row-late"' : ""}>
            <td>${b.paid ? "" : `<input type="checkbox" data-cf-sel="${esc(b.key)}" ${sel.has(b.key) ? "checked" : ""}>`}</td>
            <td><strong>${fmtDay(dueOf(b))}</strong>${sit(b) === "vencida" ? `<small style="color:var(--uby-red)">há ${Math.round((new Date(`${today}T12:00:00`) - new Date(`${dueOf(b)}T12:00:00`)) / 86400000)} dia(s)</small>` : ""}</td>
            <td style="white-space:normal"><a class="edit-link" href="${billEditHref(b)}" title="Abrir onde esta conta é editada"><strong>${esc(b.name)}</strong><span aria-hidden="true"> ✎</span></a><small>${esc(billKindLabel(b))}${b.supplier ? ` · ${esc(b.supplier)}` : ""}</small>${docsOf(b).map(d => `<button class="btn ghost" data-doc-open="${esc(d.id)}" type="button" title="${esc(d.file_name || "documento")}" style="height:22px;padding:0 7px;font-size:11px;margin-top:3px">📄 ${esc({ boleto: "Boleto", nota_fiscal: "NF", fatura: "Fatura", recibo: "Comprovante", contrato: "Contrato" }[d.document_type] || "Documento")}</button>`).join(" ")}${dupBox(b)}</td>
            <td>${b.workId ? UBY.stationLink(b.workId, billCenter(b)) : esc(billCenter(b))}</td>
            <td><small>${esc(billCategory(b))}</small></td>
            <td class="num"><strong>${fmt.brl(b.amount)}</strong>${b.paidAmount !== null && b.paidAmount !== undefined && Math.abs(b.paidAmount - b.dueAmount) > 0.009 ? `<small>${b.kind === "area" ? "devido" : "previsto"} ${fmt.brl(b.dueAmount)}</small>` : ""}</td>
            <td><span class="badge ${SIT[sit(b)][0]}">${SIT[sit(b)][1]}</span>${b.paid && paidOf(b) ? `<small>em ${fmtDay(paidOf(b))}</small>` : !b.paid && schedOf(b) ? `<small>débito em ${fmtDay(schedOf(b).date)}</small>` : ""}</td>
            <td>${recTxt(b)}</td>
            <td style="white-space:nowrap"><button class="btn ghost" data-c-doc="${esc(b.key)}" type="button" title="Anexar boleto/NF${b.paid ? "" : " e agendar no banco"}">📎${b.paid ? "" : " Agendar"}</button> ${b.paid ? `<button class="btn ghost" data-c-unpay="${esc(b.key)}" type="button" ${can}>Desfazer</button>` : `<button class="btn primary" data-c-pay="${esc(b.key)}" type="button" ${can}>Pagar</button>`}</td></tr>
            ${ui.cPay === b.key && !b.paid ? panel(b) : ""}${ui.cDoc === b.key ? docPanel(b) : ""}`).join("") || `<tr><td colspan="9" class="empty">${f.cat || f.cc || f.sup || f.q ? `Nenhuma conta com estes filtros em "${esc(view[1])}". <button class="btn ghost" data-cf-clear type="button">Limpar filtros</button>` : f.view === "vencidas" ? "Nenhuma conta vencida. Tudo em dia." : f.view === "hoje" ? "Nada vence hoje." : `Nenhuma conta em "${esc(view[1])}".`}</td></tr>`}</tbody>
          <tfoot><tr><td colspan="5">Total da visão</td><td class="num">${fmt.brl(sum(rows))}</td><td colspan="3"></td></tr></tfoot></table></div>
      </section>`;
  }

  function centralTab(w, data) {
    const mk = ui.payMonth;
    const can = canWrite(w) && !busy ? "" : "disabled";
    const today = new Date().toISOString().slice(0, 10);
    const bs = bankState(data);
    const rows = bs.bills.filter(b => b.monthKey === mk).sort((a, b) => String(a.due).localeCompare(String(b.due)));
    const tot = rows.reduce((a, r) => { a.total += r.amount; if (r.paid) a.paid += r.amount; else a.open += r.amount; if (r.status === "overdue") a.late += r.amount; return a; }, { total: 0, paid: 0, open: 0, late: 0 });
    const recOf = b => { const r = bs.byKey.get(b.key); if (!r) return null; if (r.status === "aberto" || r.status === "sem-extrato") return bs.covered(b) ? r : null; return r; };
    const nRec = rows.map(recOf).filter(Boolean);
    const conf = nRec.filter(r => r.status === "conferido").length;
    const kindLabel = billKindLabel, sched = billSched, billHref = billEditHref;
    // Possível duplicidade: mesmo carregador e mesmo valor no mês (ex.: pagamento programado da Copel
    // e a fatura da Copel lançada em Energia). Só o programado pode ser removido daqui.
    const normSt = s => String(s || "").toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/^uby recharge\s*-\s*/, "").replace(/[^a-z0-9]+/g, " ").trim();
    const dupsOf = b => rows.filter(o => o.key !== b.key && Math.abs(o.amount - b.amount) < 0.01 && normSt(o.station) === normSt(b.station));
    const recCell = b => {
      const r = recOf(b);
      if (!bs.tx.length) return `<small style="color:var(--uby-muted)">sem extrato</small>`;
      if (!r) return `<small style="color:var(--uby-muted)">fora do período do extrato</small>`;
      const [cls, label] = REC[r.status];
      const txt = r.tx.length ? `${r.tx.map(t => `${fmtDay(t.date)} · ${fmt.brl(t.value)}`).join(" + ")}${r.sharedWith.length ? ` (junto com ${r.sharedWith.length} outra(s) conta(s))` : ""}${r.diff ? ` · diferença ${fmt.brl(r.diff)}` : ""}` : "";
      return `<span class="badge ${cls}">${label}</span>${txt ? `<small>${esc(txt)}</small>` : ""}${!b.paid && (r.status === "pago-nao-marcado" || r.status === "diferenca") ? `<button class="btn" data-c-paybank="${esc(b.key)}|${esc(r.bankDate)}|${r.sharedWith.length ? "" : r.paidTotal}" type="button" style="margin-top:4px" ${can}>Marcar pago em ${fmtDay(r.bankDate)}${b.kind === "area" && r.diff && !r.sharedWith.length ? ` com ${fmt.brl(r.paidTotal)} (diferença vai ao mês seguinte)` : b.kind === "matriz" && r.diff && !r.sharedWith.length ? ` com ${fmt.brl(r.paidTotal)}` : ""}</button>` : ""}`;
    };
    const payPanel = b => {
      const r = recOf(b);
      const date = r?.bankDate || today;
      const isArea = b.kind === "area", isMatrix = b.kind === "matriz";
      const due = isArea || isMatrix ? Number(b.dueAmount ?? b.amount) : b.amount;
      return `<tr><td colspan="7"><div style="display:flex;gap:8px;align-items:flex-end;flex-wrap:wrap">
        ${field("Pago em", `<input class="select" type="date" data-c-date value="${esc(date)}" style="width:150px">`)}
        ${isArea ? `${field(`Valor pago (devido ${fmt.brl(due)})`, `<input class="select" type="number" step="0.01" data-c-amount data-due="${esc(due.toFixed(2))}" value="${esc((r && !r.sharedWith.length && r.tx.length ? r.paidTotal : due).toFixed(2))}" style="width:150px">`)}
          ${field("Se o valor pago for diferente do devido", `<select class="select" data-c-diff style="width:260px"><option value="next">Levar a diferença para o mês seguinte</option><option value="drop">Zerar a diferença</option></select>`)}`
        : isMatrix ? `${field(`Valor pago (previsto ${fmt.brl(due)})`, `<input class="select" type="number" step="0.01" min="0" data-c-amount data-due="${esc(due.toFixed(2))}" value="${esc((r && !r.sharedWith.length && r.tx.length ? r.paidTotal : due).toFixed(2))}" style="width:150px">`)}
          <small style="padding-bottom:8px">Desconto, juros ou mês proporcional: informe o valor do boleto pago. O previsto não muda para os próximos meses.</small>` : `<small style="padding-bottom:8px">Valor: <strong>${fmt.brl(b.amount)}</strong>${b.kind === "energia" ? " · para mudar o valor, edite a fatura em Energia" : " · para mudar o valor, edite o custo em Outros custos"}</small>`}
        <button class="btn primary" data-c-confirm="${esc(b.key)}" type="button" ${can}>Confirmar pagamento</button>
        <button class="btn ghost" data-c-cancel type="button">Cancelar</button></div></td></tr>`;
    };
    // Saídas do extrato no mês (para conferir e vincular à mão o que não casou sozinho).
    const outs = bs.rec.outflows.filter(t => t.date.slice(0, 7) === mk);
    const billName = k => { const b = bs.bills.find(x => x.key === k); return b ? `${b.name}${b.station ? ` · ${b.station}` : ""}` : k; };
    // Opções de vínculo com critério (como num conciliador): só contas em aberto e ainda sem lançamento
    // do banco, com valor parecido (até 30% ou R$ 10) e vencimento perto da data do pagamento; as mais
    // prováveis primeiro (valor, nome do fornecedor, data). "Ver todas" abre as demais contas em aberto.
    const linkedKeys = new Set(bs.rec.bills.filter(b => b.tx.length).map(b => b.key));
    const linkOptions = t => {
      const Bk = window.UBY_BANK;
      const who = Bk ? Bk.norm(t.description) : "";
      const ddays = b => Math.round((new Date(`${b.due}T12:00:00`) - new Date(`${t.date}T12:00:00`)) / 86400000);
      const like = b => !!who && Bk.norm(`${b.supplier} ${b.name}`).split(" ").some(x => x.length >= 4 && who.includes(x));
      const open = bs.bills.filter(b => !b.paid && !linkedKeys.has(b.key) && b.amount > 0 && !t.bills.includes(b.key));
      const tol = Math.max(t.value * 0.3, 10);
      const fit = open.filter(b => Math.abs(b.amount - t.value) <= tol && ddays(b) >= -45 && ddays(b) <= 60)
        .sort((a, b) => (Math.abs(a.amount - t.value) / t.value + Math.abs(ddays(a)) / 60 - (like(a) ? 0.5 : 0)) - (Math.abs(b.amount - t.value) / t.value + Math.abs(ddays(b)) / 60 - (like(b) ? 0.5 : 0)));
      const all = ui.bankAll === t.id;
      const rest = all ? open.filter(b => !fit.includes(b)).sort((a, b) => String(a.due).localeCompare(String(b.due))) : [];
      const where = b => String(b.station || b.workName || "").replace(/^UBY RECHARGE\s*-\s*/i, "");
      const opt = b => `<option value="${esc(b.key)}">${esc(fmtDay(b.due))} · ${esc(fmt.brl(b.amount))} · ${esc(b.name)}${where(b) ? ` · ${esc(where(b))}` : ""}${Math.abs(b.amount - t.value) > 0.009 ? ` (dif. ${esc(fmt.brl(t.value - b.amount))})` : ""}</option>`;
      // Conta já paga em parte (ex.: repasse da área num Pix e reembolso de energia em outro): o que falta.
      const missing = b => Math.round((Number(b.dueAmount) - Number(b.amount)) * 100) / 100;
      const parts = bs.bills.filter(b => b.paid && (b.kind === "area" || b.kind === "matriz") && b.dueAmount !== undefined && b.dueAmount !== null && missing(b) > 0.009
        && !t.bills.includes(b.key) && Math.abs(missing(b) - t.value) <= Math.max(missing(b) * 0.3, 10) && ddays(b) >= -45 && ddays(b) <= 60)
        .sort((a, b) => Math.abs(missing(a) - t.value) - Math.abs(missing(b) - t.value));
      const partOpt = b => `<option value="${esc(b.key)}">${esc(b.name)}${where(b) ? ` · ${esc(where(b))}` : ""} · pago ${esc(fmt.brl(b.amount))} de ${esc(fmt.brl(b.dueAmount))} · falta ${esc(fmt.brl(missing(b)))}${Math.abs(missing(b) - t.value) > 0.009 ? ` (dif. ${esc(fmt.brl(t.value - missing(b)))})` : ""}</option>`;
      return `<option value="">Vincular a uma conta…</option>
        ${parts.length ? `<optgroup label="Completar conta paga em partes">${parts.slice(0, 6).map(partOpt).join("")}</optgroup>` : ""}
        ${fit.length ? `<optgroup label="Mais prováveis (valor e data parecidos)">${fit.slice(0, 12).map(opt).join("")}</optgroup>` : `<option value="" disabled>Nenhuma conta em aberto com valor parecido</option>`}
        ${rest.length ? `<optgroup label="Outras contas em aberto">${rest.map(opt).join("")}</optgroup>` : ""}
        ${all ? "" : `<option value="__all">Ver todas as contas em aberto…</option>`}
        <option value="__new">＋ Lançar como conta nova (já paga)</option><option value="__ignore">Não é conta (transferência, retirada…)</option>`;
    };
    // Painel "lançar como conta nova": pagamento avulso do mês, já pago na data do banco.
    const targets = (() => { try { return schedTargets(w); } catch (_) { return []; } })();
    const newPanel = t => {
      const f = ui.bankNewForm || {};
      return `<tr><td colspan="5"><div style="display:flex;gap:8px;align-items:flex-end;flex-wrap:wrap">
        ${field("De quem é a conta", `<select class="select" data-bn="target" style="width:260px">${targetOptions(targets, f.target)}</select>`)}
        ${field("Conta", `<input class="select" data-bn="name" value="${esc(f.name ?? t.description)}" style="width:200px">`)}
        ${field("Fornecedor", `<input class="select" data-bn="supplier" value="${esc(f.supplier ?? t.description)}" style="width:170px">`)}
        ${field("Categoria", `<select class="select" data-bn="category">${catOptions(f.category || "Internet / dados")}</select>`)}
        <small style="padding-bottom:8px">${fmt.brl(t.value)} · pago em ${fmtDay(t.date)}</small>
        <button class="btn primary" data-bank-new-save="${esc(t.id)}" type="button" ${can}>Lançar e vincular</button>
        <button class="btn ghost" data-bank-new-cancel type="button">Cancelar</button></div>
        <small class="source-line">Entra como pagamento avulso de ${esc(UBY.state.api?.monthName?.(t.date.slice(0, 7)) || t.date.slice(0, 7))} (calendário de caixa, já pago). Não muda o resultado: o custo do mês continua vindo das regras em Carregadores.</small></td></tr>`;
    };
    const kGo = (label, value, sub, cls, href, title) => `<article class="kpi kpi-go ${cls}"${UBY.goAttr(href, title)}><span class="k">${esc(label)}</span><strong class="v">${value}</strong>${sub ? `<span class="s">${esc(sub)}</span>` : ""}</article>`;
    const pendOut = outs.filter(t => t.state === "confirmar" || t.state === "sem-conta").length;
    // Nome da conta conciliada: leva para ela na lista de Contas a pagar.
    const billLink = k => { const b = bs.bills.find(x => x.key === k); return b ? `<a class="edit-link" href="${billListHref(b)}" title="Ver esta conta em Contas a pagar">${esc(billName(k))}<span aria-hidden="true"> ↗</span></a>` : esc(billName(k)); };
    const stList = (bs.p.statements || []).slice().reverse();
    const infl = window.UBY_BANK ? window.UBY_BANK.inflows(bs.tx, bs.p.links || {}) : {};
    // Entradas do mês, com a origem corrigível à mão (fica guardada no extrato).
    const SRCS = window.UBY_BANK?.INFLOW_SOURCES || ["Spott", "Move", "Raio", "Cartão (vendas)", "Rendimentos", "Outras entradas", "Não é da UBY (devolver)"];
    const REV = window.UBY_BANK?.REVENUE_SOURCES || ["Spott", "Move", "Raio", "Cartão (vendas)"];
    const retIn = window.UBY_BANK ? window.UBY_BANK.returnedPairs(bs.tx, bs.p.links || {}).inn : new Set();
    const inMonth = bs.tx.filter(t => t.amount > 0 && !retIn.has(t.id) && t.date.slice(0, 7) === mk).sort((a, b) => a.date.localeCompare(b.date));
    const srcOf = t => (bs.p.links || {})[t.id]?.source || window.UBY_BANK.inflowSource(t);
    const inflMonths = Object.keys(infl).sort().reverse();
    // Colunas: só as origens com valor; origem nova (fornecedor ainda fora da lista) aparece no fim.
    const extraSrc = [...new Set(inflMonths.flatMap(m => Object.keys(infl[m])))].filter(s => !SRCS.includes(s));
    const inflSrc = SRCS.concat(extraSrc).filter(s => inflMonths.some(m => infl[m][s]));
    const revOf = m => Object.entries(infl[m]).filter(([k]) => REV.includes(k)).reduce((a, [, v]) => a + v, 0);
    // NFs a emitir: mês escolhido (padrão: o mais recente com faturamento).
    const nfMonths = inflMonths.filter(m => revOf(m) > 0);
    const nfMk = nfMonths.includes(ui.nfMonth) ? ui.nfMonth : (nfMonths[0] || mk);
    const nfMonth = window.UBY_BANK?.inflowsByProvider ? window.UBY_BANK.inflowsByProvider(bs.tx, bs.p.links || {}, nfMk) : [];
    // Conferência com a plataforma (motor financeiro): a Spott paga a competência anterior (por volta do dia 10);
    // a Raio paga por operação: o que entrou no mês × as recargas previstas para cair nele (ver receivedRows).
    const nfPrev = (() => { const [y, m] = nfMk.split("-").map(Number); return m === 1 ? `${y - 1}-12` : `${y}-${String(m - 1).padStart(2, "0")}`; })();
    let rcvRows = []; try { rcvRows = receivedRows(data.bank); } catch (_) {}
    const rSp = rcvRows.find(r => r.mk === nfPrev), rRa = rcvRows.find(r => r.mk === nfMk);
    const chk = [
      rSp ? { src: "Spott", comp: nfPrev, exp: rSp.uby, got: rSp.ubyGot, diff: rSp.ubyDiff, done: rSp.covered, when: `entrada da Spott em ${UBY.state.api?.monthName?.(nfMk) || nfMk}` } : null,
      rRa && (rRa.raio > 0.05 || rRa.raioGot != null || rRa.raioPending > 0.05) ? { src: "Raio", comp: nfMk, exp: rRa.raio, got: rRa.raioGot, diff: rRa.raioDiff, done: rRa.raioCovered, pending: rRa.raioPending,
        when: rRa.raioByPayDay
          ? `entradas de ${fmtDay(rRa.raioFrom)} a ${fmtDay(rRa.raioUpTo)}${rRa.raioSalesFrom ? ` · recargas de ${fmtDay(rRa.raioSalesFrom)} a ${fmtDay(rRa.raioSalesTo)}` : ""}`
          : `entradas de ${fmtDay(rRa.raioFrom)} a ${fmtDay(rRa.raioTo)}` } : null
    ].filter(Boolean);
    const pendTxt = c => c.pending > 0.05 ? ` · a cair ${fmt.brl(c.pending)}` : "";
    const chkBadge = c => c.got == null ? `<span class="badge ${c.done ? "bad" : "warn"}">${c.done ? "não achado no extrato" : "extrato pendente"}</span>${pendTxt(c)}`
      : Math.abs(c.diff) <= 0.05 ? `<span class="badge ok">bate</span>${pendTxt(c)}` : `<span class="badge ${c.done ? "bad" : "warn"}">diferença ${fmt.brl(c.diff)}${c.done ? "" : " (período ainda aberto)"}</span>${pendTxt(c)}`;
    const payerOf = src => (window.UBY_BANK?.PROVIDERS || []).find(p => p.name === src)?.payer || (src === "Cartão (vendas)" ? "Consumidor final (cartão)" : src);
    return `
      <div class="toolbar"><label>Vencimentos de <input class="select" id="pmCentralMonth" type="month" value="${esc(mk)}"></label>
        <span class="spacer"></span><small>Energia, repasses às áreas, custos da matriz e pagamentos programados · para cotistas, veja Cotas e fechamentos</small></div>
      <div class="grid g5" style="margin-bottom:14px">${kpi("A pagar no mês", fmt.brl(tot.total), `${rows.length} conta(s)`, "", "lead")}${kGo("Em aberto", fmt.brl(tot.open), `${fmt.int(rows.filter(r => !r.paid).length)} conta(s)`, "", "#/parametros/contas/-/view:abertas", "Ver todas as contas em aberto")}${kGo("Vencido", fmt.brl(tot.late), tot.late ? "dar baixa ou agendar" : "nada vencido", tot.late ? "bad" : "", "#/parametros/contas/-/view:vencidas", "Ver as contas vencidas")}${kGo("Pago", fmt.brl(tot.paid), `${fmt.int(rows.filter(r => r.paid).length)} conta(s)`, "", `#/parametros/contas/-/view:pagas:${mk}`, "Ver as contas pagas no mês")}${kpi("Conferido no extrato", bs.tx.length ? `${conf} de ${nRec.length}` : "—", bs.tx.length ? `extratos de ${fmtDay(bs.from)} a ${fmtDay(bs.to)}` : "anexe o extrato abaixo")}</div>
      <nav class="cc-jump" aria-label="Ir para">${[["pgContas", `Contas do mês (${fmt.int(rows.length)})`], ["pmPayAddBox", "＋ Lançar conta"], ["pgExtrato", "Extratos anexados"], bs.tx.length ? ["pgConc", `Conciliar saídas${pendOut ? ` (${fmt.int(pendOut)} pendente${pendOut > 1 ? "s" : ""})` : ""}`] : null, bs.tx.length ? ["pgEntradas", "Entradas por origem"] : null].filter(Boolean).map(([id, l]) => `<button type="button" data-jump="${id}">${esc(l)}</button>`).join("")}</nav>
      <section class="section" id="pgContas"><div class="section-head"><div><p class="kicker">Contas do mês</p><h2>Pagamentos</h2><p>Marque como pago aqui mesmo. Quando houver extrato, a coluna Extrato mostra se o pagamento apareceu no banco, com a data e o valor.</p></div></div>
        <div class="table-wrap"><table><thead><tr><th>Vencimento</th><th>Conta</th><th>De onde</th><th class="num">Valor</th><th>Situação</th><th>Extrato</th><th></th></tr></thead>
          <tbody>${rows.map(b => `<tr data-focus="bill:${esc(b.key)}"${!b.paid && b.status === "overdue" ? ' class="row-late"' : ""}><td><strong>${fmtDay(b.due)}</strong></td>
            <td style="white-space:normal"><strong><a class="edit-link" href="${billHref(b)}" title="Abrir onde esta conta é editada">${esc(b.name)}<span aria-hidden="true"> ✎</span></a></strong><small>${esc(kindLabel(b))}${b.supplier ? ` · ${esc(b.supplier)}` : ""}</small>
              ${(() => { const d = dupsOf(b); if (!d.length) return ""; return `<div style="margin-top:4px"><span class="badge warn">possível duplicidade</span><small>mesmo carregador e mesmo valor que: ${d.map(o => `"${esc(o.name)}"`).join(", ")}${!sched(b) && d.some(sched) ? " · remova o pagamento programado e mantenha este" : ""}</small>
                ${sched(b) ? `<button class="btn ghost" data-pay-end="${esc(b.billId)}" data-month="${esc(mk)}" type="button" style="color:var(--uby-red);margin-top:4px" ${can}>Remover este (daqui em diante)</button>` : ""}</div>`; })()}</td>
            <td>${b.workId ? UBY.stationLink(b.workId, b.station || b.workName) : esc(b.station || "—")}${b.workName ? `<small>${esc(b.workName)}</small>` : ""}</td>
            <td class="num"><strong>${fmt.brl(b.amount)}</strong>${(b.kind === "area" || b.kind === "matriz") && b.paidAmount !== null && b.paidAmount !== undefined && Math.abs(b.paidAmount - b.dueAmount) > 0.009 ? `<small>${b.kind === "area" ? "devido" : "previsto"} ${fmt.brl(b.dueAmount)}</small>` : ""}</td>
            <td><span class="badge ${b.paid ? "ok" : b.status === "overdue" ? "bad" : "warn"}">${esc(b.statusLabel || (b.paid ? "Pago" : "A pagar"))}</span>${b.paidAt ? `<small>em ${fmtDay(b.paidAt)}</small>` : ""}</td>
            <td style="white-space:normal;min-width:200px">${recCell(b)}</td>
            <td style="white-space:nowrap">${b.paid ? `<button class="btn ghost" data-c-unpay="${esc(b.key)}" type="button" ${can}>Desfazer</button>` : `<button class="btn primary" data-c-pay="${esc(b.key)}" type="button" ${can}>Marcar pago</button>`}</td></tr>
            ${ui.cPay === b.key && !b.paid ? payPanel(b) : ""}`).join("") || `<tr><td colspan="7" class="empty">Nenhuma conta vence neste mês.</td></tr>`}</tbody></table></div>
      </section>
      ${(() => {
        // Lançar conta aqui mesmo (pagamento recorrente de um carregador), sem trocar de aba.
        if (ui.payEditing) { ui.payEditing = ""; ui.payForm = null; }
        const pf = ui.payForm || (ui.payForm = { target: "", name: "", supplier: "", category: "Internet / dados", amount: "", dueDay: 11, startMonth: mk, endMonth: "" });
        const pinp = (k, label, type = "text", extra = "") => field(label, `<input class="select" data-pf="${k}" type="${type}" value="${esc(pf[k] ?? "")}" ${extra} style="width:100%">`);
        return `<details class="section" ${ui.payAddOpen ? "open" : ""} id="pmPayAddBox" data-focus="sec:nova"><summary style="cursor:pointer;font-weight:850;color:var(--uby-forest)">＋ Lançar conta nova (internet, aluguel, manutenção, imposto…)</summary>
          <p style="margin:10px 0">Pagamento recorrente: entra aqui em Pagamentos todo mês, no dia do vencimento. Para custo dividido entre carregadores, parcelado ou seguro, use <a href="#/parametros/matriz">Custos centrais</a>; para energia, <a href="#/parametros/energia">Faturas de energia</a> (na página do carregador); para boleto ou nota em PDF, <a href="#/parametros/boleto">Lançar boleto</a>.</p>
          <div class="grid g4" style="gap:8px">
            ${field("De quem é a conta", `<select class="select" data-pf="target">${targetOptions(targets, pf.target)}</select>`)}
            ${pinp("name", "Conta")}${pinp("supplier", "Fornecedor")}
            ${field("Categoria", `<select class="select" data-pf="category">${catOptions(pf.category)}</select>`)}
            ${pinp("amount", "Valor mensal (R$)", "number", 'min="0" step="0.01"')}${pinp("dueDay", "Dia do vencimento", "number", 'min="1" max="31"')}${pinp("startMonth", "Inicia em", "month")}${pinp("endMonth", "Termina em (opcional)", "month")}
          </div>
          <button class="btn primary" id="pmPayAdd" type="button" style="margin-top:12px" ${can}>Lançar conta</button></details>`;
      })()}
      <section class="section" id="pgExtrato" data-focus="sec:extrato"><div class="section-head"><div><p class="kicker">Conferência</p><h2>Extrato do banco</h2>
          <p>Anexe o extrato (Excel, CSV ou OFX; o do PagSeguro em Excel funciona direto; da Stripe, o CSV de Saldo → Exportar). Os saques da Stripe para o banco não contam de novo como recebimento. Pode anexar períodos que se sobrepõem: lançamentos repetidos não duplicam. As saídas são casadas com as contas pelo valor e pela data; o que não casar sozinho você vincula abaixo.</p></div></div>
        <label class="imp-field" style="display:block;border:1.5px dashed var(--uby-line, #c9d6cf);border-radius:10px;padding:10px 12px;margin-bottom:10px;cursor:pointer">
          <span style="font-size:12px;font-weight:800">🏦 Anexar extrato</span><small style="display:block;color:var(--uby-muted)">.xlsx, .xls, .csv ou .ofx</small>
          <input id="pmBankFile" type="file" accept=".xlsx,.xls,.csv,.ofx,.txt" style="margin-top:6px;width:100%" ${can}></label>
        ${data.bankError ? `<div class="note" style="border-color:var(--uby-red)">Não consegui ler os extratos guardados: ${esc(data.bankError)}</div>` : ""}
        ${stList.length ? `<details class="pm-fold" id="pgStBox" ${ui.bankStOpen ? "open" : ""}><summary><strong>${fmt.int(stList.length)} extrato(s) anexado(s)</strong><small>cobrem de ${fmtDay(bs.from)} a ${fmtDay(bs.to)} · ${fmt.int(bs.tx.length)} lançamento(s) · último anexado ${esc(fmt.dt(stList[0].importedAt))}</small></summary><div class="list pm-scroll" style="margin:8px 0 0">${stList.map(s => `<div class="list-row"><span><strong>${esc(s.fileName || "extrato")}</strong> · ${esc(s.bank || "")}${s.account ? ` · conta ${esc(s.account)}` : ""}<br><small>${fmtDay(s.from)} a ${fmtDay(s.to)} · ${fmt.int(s.count)} lançamento(s), ${fmt.int(s.added)} novo(s) · anexado ${esc(fmt.dt(s.importedAt))}</small></span><button class="btn ghost" data-bank-del-st="${esc(s.id)}" type="button" style="color:var(--uby-red)" ${can}>Remover</button></div>`).join("")}</div></details>` : `<div class="note" style="margin-bottom:12px">Nenhum extrato anexado ainda. Com o extrato, a coluna "Extrato" das contas mostra o que já saiu do banco e a conferência dos recebidos da Spott fica automática.</div>`}
        ${bs.tx.length ? `
          ${(() => {
            // Conciliação: cada saída do banco é conciliada (conta paga), sugestão a confirmar, sem conta ou "não é conta".
            const n = st => outs.filter(t => t.state === st).length;
            const exact = outs.filter(t => t.state === "confirmar" && Math.abs(t.diff) <= 0.009);
            const sugg = t => {
              const names = t.bills.map(k => `<strong>${esc(billName(k))}</strong>`).join("<br>");
              const why = t.how === "grupo" ? "soma de pagamentos" : Math.abs(t.diff) <= 0.009 ? "valor exato" : `previsto ${fmt.brl(t.expected)} · pago ${fmt.brl(t.value)} (${t.diff < 0 ? "desconto" : "acréscimo"} ${fmt.brl(Math.abs(t.diff))})`;
              return `${names}<small><span class="badge warn">é esta?</span> ${esc(why)}</small>`;
            };
            const hint = t => t.hint ? `<small style="display:block;margin-bottom:4px">Parece: <strong>${esc(t.hint.name)}</strong>${t.hint.supplier ? ` · ${esc(t.hint.supplier)}` : ""} (${esc(t.hint.station || "—")}, ${fmt.brl(t.hint.amount)}) — valor não bate. Se for de outro carregador, lance como conta nova.</small>` : "";
            const cell = t => t.state === "conciliado" ? `${t.bills.map(k => `<small>${billLink(k)}</small>`).join("")}<span class="badge ok">conciliado</span>${t.parts > 1 ? `<small>paga em ${t.parts} pagamentos · total ${fmt.brl(t.groupTotal)}${Math.abs(t.diff) > 0.009 ? ` · previsto ${fmt.brl(t.expected)}` : ""}</small>` : Math.abs(t.diff) > 0.009 ? `<small>pago ${fmt.brl(t.value)} · previsto ${fmt.brl(t.expected)}</small>` : ""}`
              : t.state === "confirmar" ? sugg(t)
              : t.state === "ignorado" ? `<span class="badge neutral">não é conta</span>${t.note ? `<small>${esc(t.note)}</small>` : ""}`
              : `${hint(t)}<select class="select" data-bank-link="${esc(t.id)}" style="max-width:360px" ${can}>${linkOptions(t)}</select>`;
            const act = t => t.state === "confirmar" ? `<button class="btn primary" data-bank-confirm="${esc(t.id)}" type="button" ${can}>Confirmar</button>
                <select class="select" data-bank-link="${esc(t.id)}" style="max-width:180px;margin-top:4px" ${can}>${linkOptions(t).replace("Vincular a uma conta…", "Não, é outra…")}</select>`
              : (bs.p.links || {})[t.id] ? `<button class="btn ghost" data-bank-unlink="${esc(t.id)}" type="button" ${can}>Desfazer</button>` : "";
            return `
          <h3 id="pgConc" class="pm-anchor" style="margin:14px 0 8px;font-size:13px">Conciliação · saídas do banco em ${esc(UBY.state.api?.monthName?.(mk) || mk)}</h3>
          <div class="toolbar" style="box-shadow:none;margin-bottom:8px">
            <span class="badge ok">${fmt.int(n("conciliado"))} conciliada(s)</span><span class="badge warn">${fmt.int(n("confirmar"))} a confirmar</span><span class="badge bad">${fmt.int(n("sem-conta"))} sem conta</span>${n("ignorado") ? `<span class="badge neutral">${fmt.int(n("ignorado"))} não é conta</span>` : ""}
            <span class="spacer"></span>
            ${exact.length ? `<button class="btn primary" id="pmBankConfirmExact" type="button" ${can}>Confirmar as ${exact.length} de valor exato</button>` : ""}</div>
          <div class="table-wrap"><table><thead><tr><th>Data</th><th>Descrição no extrato</th><th class="num">Valor</th><th>Conta</th><th></th></tr></thead><tbody>
            ${outs.map(t => `<tr${t.state === "confirmar" ? ' style="background:var(--uby-amber-soft)"' : ""}><td>${fmtDay(t.date)}</td><td>${esc(t.description)}<small>${esc(t.type || "")}</small></td><td class="num"><strong>${fmt.brl(t.value)}</strong></td>
              <td style="white-space:normal">${cell(t)}</td>
              <td style="white-space:nowrap">${act(t)}</td></tr>
              ${ui.bankNew === t.id && !t.bills.length ? newPanel(t) : ""}`).join("") || `<tr><td colspan="5" class="empty">Nenhuma saída no extrato neste mês.</td></tr>`}
          </tbody></table></div>
          <p class="source-line">Confirmar marca a conta como paga na data e no valor do banco (desconto ou juros ficam registrados) e ensina a plataforma: na próxima vez, o mesmo lançamento já vem sugerido para essa conta.</p>`;
          })()}
          <h3 id="pgEntradas" class="pm-anchor" style="margin:18px 0 8px;font-size:13px">Entradas por mês e origem</h3>
          <div class="table-wrap"><table><thead><tr><th>Mês</th>${inflSrc.map(s => `<th class="num">${esc(s)}</th>`).join("")}<th class="num" title="Fornecedores de recebimento + cartão: a base das NFs e dos impostos">Faturamento (NFs)</th><th class="num">Total da UBY</th></tr></thead><tbody>
            ${inflMonths.map(m => `<tr><td><strong>${esc(UBY.state.api?.monthName?.(m) || m)}</strong></td>${inflSrc.map(s => `<td class="num">${infl[m][s] ? fmt.brl(infl[m][s]) : "—"}</td>`).join("")}<td class="num"><strong>${fmt.brl(revOf(m))}</strong></td><td class="num"><strong>${fmt.brl(Object.entries(infl[m]).filter(([k]) => k !== "Não é da UBY (devolver)").reduce((a, [, v]) => a + v, 0))}</strong></td></tr>`).join("")}
          </tbody></table></div>
          <h3 style="margin:18px 0 8px;font-size:13px">NFs a emitir (para o contador)</h3>
          <div class="toolbar" style="margin-bottom:8px"><label>Mês <select class="select" data-nf-month>${(nfMonths.length ? nfMonths : [nfMk]).map(m => `<option value="${esc(m)}" ${m === nfMk ? "selected" : ""}>${esc(UBY.state.api?.monthName?.(m) || m)}</option>`).join("")}</select></label>
            <span class="spacer"></span>
            <button class="btn primary" data-nf-copy="${esc(nfMk)}" type="button" ${nfMonth.length ? "" : "disabled"}>Copiar texto para o contador</button>
            <button class="btn ghost" data-bank-nf-csv type="button" ${inflMonths.length ? "" : "disabled"}>Baixar recebimentos por fornecedor (CSV)</button></div>
          <div class="table-wrap"><table><thead><tr><th>Emitir NF para</th><th>Origem</th><th class="num">Recebimentos</th><th class="num">Valor da NF</th></tr></thead><tbody>
            ${nfMonth.map(g => `<tr><td><strong>${esc(payerOf(g.source))}</strong></td><td>${esc(g.source)}</td><td class="num">${g.count}</td><td class="num"><strong>${fmt.brl(g.total)}</strong></td></tr>`).join("")
              || `<tr><td colspan="4" class="empty">Nenhum recebimento de fornecedor no extrato de ${esc(UBY.state.api?.monthName?.(nfMk) || nfMk)}.</td></tr>`}
            ${nfMonth.length ? `<tr><td colspan="3"><strong>Total de ${esc(UBY.state.api?.monthName?.(nfMk) || nfMk)}</strong></td><td class="num"><strong>${fmt.brl(nfMonth.reduce((a, g) => a + g.total, 0))}</strong></td></tr>` : ""}
          </tbody></table></div>
          ${chk.length ? `<h3 style="margin:14px 0 8px;font-size:12px">Conferência com a plataforma (recargas × splits cadastrados)</h3>
          <div class="table-wrap"><table><thead><tr><th>Fornecedor</th><th>Competência das recargas</th><th class="num">Plataforma (parte da UBY)</th><th class="num">Extrato</th><th>Situação</th></tr></thead><tbody>
            ${chk.map(c => `<tr><td><strong>${esc(c.src)}</strong></td><td>${esc(UBY.state.api?.monthName?.(c.comp) || c.comp)}<small>${esc(c.when)}</small></td><td class="num">${fmt.brl(c.exp)}</td><td class="num">${c.got == null ? "—" : fmt.brl(c.got)}</td><td>${chkBadge(c)}</td></tr>`).join("")}
          </tbody></table></div>
          <p class="source-line">Plataforma = recargas importadas de cada carregador − taxa da plataforma (Spott/Raio) − gestão da P3 − parte do local paga na origem (Aurora, Posto Central), pelos percentuais cadastrados em Carregadores; nos carregadores de terceiros entra o royalty da UBY. A NF sai pelo que entrou no extrato; a diferença mostra quando um split ou repasse não veio como cadastrado. Raio: taxa de 3% + R$ 0,49 (mínimo R$ 1,49) e 5% da P3 retidos por recarga; a conferência é pela data de entrada — Pix da Raio no dia seguinte, Stripe 2 dias úteis depois —, então a recarga do fim do mês conta no mês em que caiu e o que ainda não caiu aparece como "a cair".</p>` : ""}
          ${inMonth.length ? `<details style="margin-top:10px" ${inMonth.some(t => srcOf(t) === "Outras entradas") ? "open" : ""}><summary style="cursor:pointer;font-weight:800;font-size:12px">Entradas de ${esc(UBY.state.api?.monthName?.(mk) || mk)} (${inMonth.length}) · corrigir a origem</summary>
            <div class="table-wrap pm-scroll" style="margin-top:8px"><table><thead><tr><th>Data</th><th>Descrição no extrato</th><th class="num">Valor</th><th>Origem</th></tr></thead><tbody>
              ${inMonth.map(t => `<tr><td>${fmtDay(t.date)}</td><td>${esc(t.description)}<small>${esc(t.type || "")}</small></td><td class="num"><strong>${fmt.brl(t.amount)}</strong></td>
                <td><select class="select" data-bank-src="${esc(t.id)}" ${can}>${SRCS.map(x => `<option ${srcOf(t) === x ? "selected" : ""}>${esc(x)}</option>`).join("")}</select>${(bs.p.links || {})[t.id]?.source ? ' <small class="badge neutral">corrigida à mão</small>' : ""}</td></tr>`).join("")}
            </tbody></table></div></details>` : ""}
          <p class="source-line">Spott, Move e Raio repassam o faturamento das recargas (na Raio entram o Pix da Raio Charge e o cartão, que chega pela Stripe); "Cartão (vendas)" são vendas no crédito que caem na conta. "Faturamento (NFs)" soma só esses (sem rendimentos, outras entradas e o que não é da UBY). O CSV traz cada lançamento com mês, fornecedor, data e descrição do extrato. Os repasses chegam depois do mês das recargas, então comparar com o faturamento pede o mês seguinte.</p>` : ""}
      </section>`;
  }
  // Baixa (ou reabertura) de uma conta, pelo tipo: custo da matriz, fatura de energia ou repasse à área.
  // Valor e vencimento do boleto deste mês numa conta (o cadastro e os outros meses não mudam).
  async function setBillFromDoc(w, b, { value, due }) {
    if (b.kind !== "matriz") return "";
    await resyncMatrix(w);
    const list = w.loadMatrizCosts();
    const item = list.find(i => i.id === b.costId);
    if (!item) throw new Error("Conta não encontrada na nuvem. Nada foi gravado.");
    const now = new Date().toISOString(), cur = item.paymentLedger?.[b.monthKey] || { status: "pending", paidAt: "" };
    item.paymentLedger = { ...(item.paymentLedger || {}), [b.monthKey]: { ...cur, ...(value > 0 ? { billAmount: Math.round(Number(value) * 100) / 100 } : {}), ...(due ? { dueDate: due } : {}), updatedAt: now } };
    item.updatedAt = now;
    w.saveMatrizCosts(list);
    return await awaitMatrixSave(w);
  }
  // Vencimento lido no documento que muda o da conta em aberto (até 45 dias: além disso é leitura errada ou outra conta).
  const docDueFor = (b, due) => b.kind === "matriz" && !b.paid && /^\d{4}-\d{2}-\d{2}$/.test(due || "") && due !== String(b.due || "").slice(0, 10)
    && Math.abs(new Date(`${due}T12:00:00`) - new Date(`${String(b.due).slice(0, 10)}T12:00:00`)) / 86400000 <= 45 ? due : "";
  async function setBillPaid(w, b, date, opts = {}) {
    if (b.kind === "matriz") {
      await resyncMatrix(w);
      const list = w.loadMatrizCosts();
      const item = list.find(i => i.id === b.costId);
      if (!item) throw new Error("Custo não encontrado na matriz. Nada foi gravado.");
      const now = new Date().toISOString();
      const paidAmount = opts.amount !== undefined && Math.abs(Number(opts.amount) - Number(opts.due ?? b.dueAmount ?? b.amount)) > 0.009 ? Math.round(Number(opts.amount) * 100) / 100 : undefined;
      const was = item.paymentLedger?.[b.monthKey] || {}, keep = { ...(was.billAmount != null ? { billAmount: was.billAmount } : {}), ...(was.dueDate ? { dueDate: was.dueDate } : {}) };
      item.paymentLedger = { ...(item.paymentLedger || {}), [b.monthKey]: date ? { status: "paid", paidAt: `${date}T12:00:00`, updatedAt: now, ...keep, ...(paidAmount !== undefined ? { amount: paidAmount } : {}) } : { status: "pending", paidAt: "", updatedAt: now, ...keep } };
      item.updatedAt = now;
      w.saveMatrizCosts(list);
      return await awaitMatrixSave(w);
    }
    if (b.kind === "energia") {
      const f = b.part === "copel" ? "paidAt" : "leasePaidAt";
      let found = false;
      await saveChargerField(w, b.workId, b.station, b.workName, "energyInvoices", cur => (cur || []).map(i => { if (i.id !== b.invoiceId) return i; found = true; return { ...i, [f]: date || "" }; }));
      if (!found) throw new Error("Fatura não encontrada na nuvem.");
      return "salvo";
    }
    if (b.kind === "area") {
      const mk = b.competence;
      await saveChargerField(w, b.workId, b.station, b.workName, "areaAccount", cur => {
        const c = { ...(cur || {}) }, paid = { ...(c.paid || {}) }, paidInfo = { ...(c.paidInfo || {}) };
        if (date) {
          paid[mk] = date;
          if (opts.amount !== undefined) { const due = Number(opts.due); const diff = Math.round((due - opts.amount) * 100) / 100; paidInfo[mk] = { amount: opts.amount, due, diff, diffMode: opts.diffMode === "drop" ? "drop" : "next" }; }
        } else { delete paid[mk]; delete paidInfo[mk]; }
        return { ...c, paid, paidInfo };
      });
      return "salvo";
    }
    if (b.kind === "ocupacao") {
      await saveChargerField(w, b.workId, b.station, b.workName, "occupancyFee", cur => {
        if (!cur) throw new Error("Regra de ocupação não encontrada na nuvem. Nada foi gravado.");
        const paid = { ...(cur.paid || {}) }, paidAmounts = { ...(cur.paidAmounts || {}) };
        if (date) { paid[b.competence] = date; paidAmounts[b.competence] = Number(b.amount); } else { delete paid[b.competence]; delete paidAmounts[b.competence]; }
        return { ...cur, paid, paidAmounts };
      });
      return "salvo";
    }
    throw new Error("Tipo de conta desconhecido.");
  }

  // ---------- operação: quem entra na UBY, potência, horários e cortesia ----------
  const DAYS = [["1", "Seg"], ["2", "Ter"], ["3", "Qua"], ["4", "Qui"], ["5", "Sex"], ["6", "Sáb"], ["0", "Dom"]];
  function checkPending(w) {
    const st = txt({ textContent: window.UBY_NUCLEO.status().message });
    if (/pendente/i.test(st)) throw new Error(`Não gravou na nuvem: ${st}`);
    return st;
  }
  function operationTab(w, embedded = false) {
    const rows = w.getUbyChargerRows(w.getGeneralUnitData());
    const key = r => `${r.workId}|${r.station}`;
    const sel = rows.find(r => key(r) === ui.opCharger) || null;
    if (sel && !ui.opForm) {
      const c = w.stationAvailabilityFor(sel.workId, sel.station, sel.workName);
      ui.opForm = { ...c, courtesyUsersText: (c.courtesyUsers || []).join("\n"), openDays: (c.openDays || [0, 1, 2, 3, 4, 5, 6]).map(String),
        dayHours: Object.fromEntries(Object.entries(c.dayHours || {}).map(([d, r]) => [String(d), { ...r }])) };
    }
    const f = ui.opForm || {};
    const can = canWrite(w) && !busy ? "" : "disabled";
    const inp = (k, label, type = "text", extra = "") => field(label, `<input class="select" data-of="${k}" type="${type}" value="${esc(f[k] ?? "")}" ${extra} style="width:100%">`);
    const works = [...new Set(rows.map(r => String(r.workId)))];
    if (embedded && !sel) return `<div class="note">Carregador não encontrado na lista de operação.</div>`;
    const head = embedded ? `<div class="toolbar">
        <label><input type="checkbox" data-op-toggle="${esc(`${sel.workId}|${sel.key}|${sel.station}`)}" ${sel.included ? "checked" : ""} ${can}> Na operação UBY (resultado, rateio da matriz e cotistas)</label>
        <label>Potência do local <input class="select" type="number" min="1" max="360" step="0.1" data-op-power="${esc(`${sel.workId}|${sel.station}`)}" value="${esc(w.workPowerById(sel.workId))}" style="width:90px" ${can}> kW</label>
        <label>a partir de <input class="select" type="date" data-op-power-from="${esc(`${sel.workId}|${sel.station}`)}" value="${esc(powerFromDefault())}" ${can}></label>${powerHistoryNote(sel.workId)}
        <span class="spacer"></span><small>${esc(sel.ruleSource || "")} · a potência vale para o local inteiro</small></div>` : "";
    if (embedded) return head + cfgBlock();
    return `
      <section class="section"><div class="section-head"><div><p class="kicker">Operação UBY</p><h2>Carregadores, inclusão e potência do local</h2>
          <p>Marque quem entra na operação UBY (resultado, rateio da matriz e cotistas). A potência é do local inteiro (ex.: 2 × 7 kW = 14 kW) e vale para ocupação e rateio por potência. Ao trocar, informe a data: os dias antes dela continuam com a potência anterior (limpe a data para trocar o histórico todo).</p></div></div>
        <div class="table-wrap"><table><thead><tr><th>Carregador</th><th>Tipo</th><th>Regra atual</th><th>Na operação UBY</th><th class="num">Potência do local</th><th></th></tr></thead>
          <tbody>${rows.map(r => `<tr class="${r.included ? "" : "muted"}"><td><strong>${esc(r.station)}</strong><small>${esc(r.workName)}</small></td>
            <td><span class="badge ${r.kind === "ac" ? "ac" : "dc"}">${esc(String(r.kind || "").toUpperCase() || "—")}</span></td><td><small>${esc(r.ruleSource || "")}</small></td>
            <td><input type="checkbox" data-op-toggle="${esc(`${r.workId}|${r.key}|${r.station}`)}" ${r.included ? "checked" : ""} ${can}></td>
            <td class="num"><input class="select" type="number" min="1" max="360" step="0.1" data-op-power="${esc(`${r.workId}|${r.station}`)}" value="${esc(w.workPowerById(r.workId))}" style="width:90px" ${can}> kW
              <br><small>a partir de</small> <input class="select" type="date" data-op-power-from="${esc(`${r.workId}|${r.station}`)}" value="${esc(powerFromDefault())}" ${can}>${powerHistoryNote(r.workId)}</td>
            <td><button class="btn ghost" data-op-cfg="${esc(key(r))}" type="button">${ui.opCharger === key(r) ? "Editando ▾" : "Horários e cortesia"}</button></td></tr>`).join("")}</tbody></table></div>
        <p class="source-line">${works.length} local(is). A potência é salva por local: alterar num carregador altera todos do mesmo local.</p>
      </section>
      ${sel ? cfgBlock() : ""}`;
    function powerFromDefault() { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`; }
    function powerHistoryNote(workId) {
      const h = typeof w.workPowerHistory === "function" ? w.workPowerHistory(String(workId)) : [];
      if (!h.length) return "";
      const br = iso => iso.split("-").reverse().join("/");
      const parts = h.map((e, i) => `${e.kw} kW desde ${br(e.from)}`);
      if (h[0].beforeKw) parts.unshift(`${h[0].beforeKw} kW até a véspera de ${br(h[0].from)}`);
      return `<br><small>${esc(parts.join(" · "))}</small>`;
    }
    function cfgBlock() {
      return `<section class="section"><div class="section-head"><div><p class="kicker">Configuração do carregador</p><h2>${esc(sel.station)}</h2><p>${esc(sel.workName)} · horários de funcionamento (base da ocupação), início da operação, conectores e cortesias.</p></div></div>
        <div class="grid g4" style="gap:8px">
          ${inp("plantName", "Nome de exibição")}${inp("operationStart", "Início da operação", "date")}
          ${inp("acChargers", "Carregadores AC", "number", 'min="0"')}${inp("acPlugs", "Conectores AC", "number", 'min="0"')}
          ${inp("dcChargers", "Carregadores DC", "number", 'min="0"')}${inp("dcPlugs", "Conectores DC", "number", 'min="0"')}
          ${field("Funcionamento", `<select class="select" data-of="open24h"><option value="1" ${f.open24h !== false ? "selected" : ""}>24 horas</option><option value="0" ${f.open24h === false ? "selected" : ""}>Horário definido</option></select>`)}
          ${f.open24h === false ? inp("openTime", "Abre às", "time") + inp("closeTime", "Fecha às", "time") : ""}
          ${inp("referenceTariffPerKwh", "Tarifa de referência (R$/kWh)", "number", 'min="0" step="0.01"')}
          ${field("Cortesias", `<select class="select" data-of="courtesyTreatment">${[["operational", "Operacional (custo da operação)"], ["partner_absorbed", "Absorvida pelo parceiro"], ["uby_absorbed", "Absorvida pela UBY"]].map(([v, l]) => `<option value="${v}" ${f.courtesyTreatment === v ? "selected" : ""}>${l}</option>`).join("")}</select>`)}
          ${inp("courtesyResponsible", "Responsável pelas cortesias")}
        </div>
        <p style="margin:10px 0 4px;font-size:11px;font-weight:800">Dias de funcionamento</p>
        <div style="display:flex;gap:10px;flex-wrap:wrap">${DAYS.map(([v, l]) => `<label style="display:flex;gap:4px;align-items:center;font-size:12px"><input type="checkbox" data-of-day="${v}" ${(f.openDays || []).includes(v) ? "checked" : ""}>${l}</label>`).join("")}</div>
        ${(() => { const closed = DAYS.filter(([v]) => !(f.openDays || []).includes(v)).map(([, l]) => l); return closed.length ? `<div class="note" id="pmOpClosedDays" style="margin-top:8px;border-color:var(--uby-red)"><strong>Fechado em: ${esc(closed.join(", "))}.</strong> Nesses dias o carregador conta como fechado: 0 hora disponível e ocupação zerada, mesmo que tenha recarga. Para um dia com horário diferente (ex.: domingo), deixe o dia marcado e use "Horário próprio" abaixo.</div>` : ""; })()}
        <p style="margin:12px 0 4px;font-size:11px;font-weight:800">Horário por dia da semana</p>
        <p class="source-line" style="margin:0 0 6px">Marque "Horário próprio" no dia que funciona diferente do horário geral (ex.: domingo das 10:00 às 18:00). Os demais dias seguem o horário geral acima.</p>
        <div class="table-wrap"><table><thead><tr><th>Dia</th><th>Horário próprio</th><th>Funcionamento</th><th>Abre</th><th>Fecha</th></tr></thead><tbody>
          ${DAYS.filter(([v]) => (f.openDays || []).includes(v)).map(([v, l]) => { const r = (f.dayHours || {})[v]; return `<tr>
            <td><strong>${l}</strong></td>
            <td><input type="checkbox" data-dh-on="${v}" ${r ? "checked" : ""}></td>
            <td>${r ? `<select class="select" data-dh="${v}|open24h"><option value="0" ${r.open24h === true ? "" : "selected"}>Horário definido</option><option value="1" ${r.open24h === true ? "selected" : ""}>24 horas</option></select>` : `<small>${f.open24h === false ? `${esc(f.openTime || "08:00")} às ${esc(f.closeTime || "22:00")}` : "24 horas"} (geral)</small>`}</td>
            <td>${r && r.open24h !== true ? `<input class="select" type="time" data-dh="${v}|openTime" value="${esc(r.openTime || "08:00")}">` : ""}</td>
            <td>${r && r.open24h !== true ? `<input class="select" type="time" data-dh="${v}|closeTime" value="${esc(r.closeTime || "22:00")}">` : ""}</td></tr>`; }).join("")}
        </tbody></table></div>
        ${field("Usuários de cortesia (um por linha: e-mail, nome ou telefone)", `<textarea class="select" data-of="courtesyUsersText" rows="4" style="width:100%;height:auto;padding:8px">${esc(f.courtesyUsersText || "")}</textarea>`)}
        <div style="display:flex;gap:8px;margin-top:12px"><button class="btn primary" id="pmOpSave" type="button" ${can}>Salvar horários e cortesia</button>${embedded ? "" : `<button class="btn" id="pmOpCancel" type="button">Fechar</button>`}</div>
      </section>`;
    }
  }

  // ---------- documentos financeiros (NF, boletos, faturas) ----------
  function docsTab(w, data, embedded = null) {
    const mk = ui.docMonth;
    const costs = w.loadMatrizCosts().filter(c => c.enabled !== false);
    const rows = w.getUbyChargerRows(w.getGeneralUnitData()).filter(r => r.included);
    const df = ui.docForm || (ui.docForm = { link: "", documentType: "boleto", supplier: "", category: "Outros custos", documentNumber: "", amount: "", dueDate: "", status: "pending", installmentNumber: "", installmentTotal: "", notes: "" });
    const can = canWrite(w) && !busy ? "" : "disabled";
    const inp = (k, label, type = "text", extra = "") => field(label, `<input class="select" data-df="${k}" type="${type}" value="${esc(df[k] ?? "")}" ${extra} style="width:100%">`);
    if (embedded) { ui.docMonth = ui.month; if (ui.docForm.link !== `work|${embedded.workId}`) ui.docForm = { ...df, link: `work|${embedded.workId}` }; }
    const docs = (embedded ? data.cdocs : data.docs) || [];
    const total = docs.reduce((s, d) => s + Number(d.amount || 0), 0);
    const paid = docs.filter(d => d.status === "paid").reduce((s, d) => s + Number(d.amount || 0), 0);
    if (embedded) {
      const d0 = ui.docForm;
      const einp = (k, label, type = "text", extra = "") => field(label, `<input class="select" data-df="${k}" type="${type}" value="${esc(d0[k] ?? "")}" ${extra} style="width:100%">`);
      return `${data.docsError ? `<div class="note">Não consegui ler os documentos: ${esc(data.docsError)}</div>` : ""}
        <div class="table-wrap" style="max-height:360px"><table><thead><tr><th>Competência</th><th>Fornecedor</th><th>Vencimento</th><th class="num">Valor</th><th>Situação</th><th></th></tr></thead>
          <tbody>${docs.map(d => `<tr><td>${esc(UBY.state.api?.monthName?.(d.competence_key) || d.competence_key || "—")}</td>
            <td><strong>${esc(d.supplier || "Documento")}</strong><small>${esc([d.document_type, d.category, d.document_number, d.installment_number ? `parcela ${d.installment_number}${d.installment_total ? "/" + d.installment_total : ""}` : ""].filter(Boolean).join(" · "))}</small></td>
            <td>${d.due_date ? fmt.date(d.due_date + "T12:00:00") : "—"}</td><td class="num">${fmt.brl(d.amount)}</td>
            <td><span class="badge ${d.status === "paid" ? "ok" : d.status === "cancelled" ? "neutral" : "warn"}">${d.status === "paid" ? "Pago" : d.status === "cancelled" ? "Cancelado" : "Pendente"}</span></td>
            <td style="white-space:nowrap">${d.storage_path ? `<button class="btn ghost" data-doc-open="${esc(d.id)}" type="button">Abrir</button>` : "<small>sem arquivo</small>"}<button class="btn ghost" data-doc-del="${esc(d.id)}" type="button" style="color:var(--uby-red)" ${can}>Excluir</button></td></tr>`).join("") || `<tr><td colspan="6" class="empty">Nenhum documento deste carregador.</td></tr>`}</tbody></table></div>
        <details class="section" style="margin-top:12px" ${ui.docOpen || ui.docCopel ? "open" : ""} id="ccDocBox"><summary style="cursor:pointer;font-weight:850;color:var(--uby-forest)">＋ Anexar NF, boleto, fatura ou contrato deste carregador (competência ${esc(UBY.state.api?.monthName?.(ui.month) || ui.month)})</summary>
          <div class="grid g4" style="gap:8px;margin-top:10px">
            ${field("Tipo", `<select class="select" data-df="documentType">${[["boleto", "Boleto"], ["nota_fiscal", "Nota fiscal"], ["fatura", "Fatura"], ["recibo", "Recibo"], ["contrato", "Contrato"], ["outro", "Outro"]].map(([v, l]) => `<option value="${v}" ${d0.documentType === v ? "selected" : ""}>${l}</option>`).join("")}</select>`)}
            ${einp("supplier", "Fornecedor")}${einp("category", "Categoria")}${einp("documentNumber", "Número do documento")}
            ${einp("amount", "Valor (R$)", "number", 'min="0" step="0.01"')}${einp("dueDate", "Vencimento", "date")}
            ${field("Situação", `<select class="select" data-df="status"><option value="pending" ${d0.status === "pending" ? "selected" : ""}>Pendente</option><option value="paid" ${d0.status === "paid" ? "selected" : ""}>Pago</option><option value="cancelled" ${d0.status === "cancelled" ? "selected" : ""}>Cancelado</option></select>`)}
            ${einp("notes", "Observações")}
          </div>
          ${field("Arquivo (PDF, JPG, PNG ou WEBP até 15 MB · fica privado)", `<input class="select" id="pmDocFile" type="file" accept="application/pdf,image/jpeg,image/png,image/webp" style="width:100%;padding-top:6px">`)}
          ${ui.docCopel ? `<div class="note" style="margin-top:8px;border-color:var(--uby-green, #1f9d55)"><strong>É uma fatura da Copel</strong><br>${esc(ui.docCopel.summary)}<br><button class="btn primary" id="pmDocToEnergy" type="button" style="margin-top:8px">Lançar nas faturas de energia ↑</button> <small>ou salve aqui só como documento.</small></div>` : ""}
          <button class="btn primary" id="pmDocSave" type="button" style="margin-top:12px" ${can}>Salvar documento</button>
        </details>`;
    }
    return `
      <div class="toolbar"><label>Competência <select class="select" id="pmDocMonth">${data.months.slice().reverse().map(m => `<option value="${m}" ${m === mk ? "selected" : ""}>${esc(UBY.state.api?.monthName?.(m) || m)}</option>`).join("")}</select></label>
        <span class="spacer"></span><small>${docs.length} documento(s) · ${fmt.brl(total)} · pagos ${fmt.brl(paid)}</small></div>
      ${data.docsError ? `<div class="note">Não consegui ler os documentos: ${esc(data.docsError)}</div>` : ""}
      <div class="split pm-stack" style="margin-bottom:14px">
        <section class="section" style="margin:0"><div class="section-head"><div><p class="kicker">Caixa</p><h2>Documentos da competência</h2></div></div>
          <div class="table-wrap" style="max-height:520px"><table><thead><tr><th>Fornecedor</th><th>Vínculo</th><th>Vencimento</th><th class="num">Valor</th><th>Situação</th><th></th></tr></thead>
            <tbody>${docs.map(d => { const cost = costs.find(c => c.id === d.matrix_cost_id); const row = rows.find(r => String(r.workId) === String(d.work_id)); return `<tr>
              <td><strong>${esc(d.supplier || "Documento")}</strong><small>${esc([d.document_type, d.category, d.document_number, d.installment_number ? `parcela ${d.installment_number}${d.installment_total ? "/" + d.installment_total : ""}` : ""].filter(Boolean).join(" · "))}</small></td>
              <td style="white-space:normal"><small>${cost ? `<a class="edit-link" href="#/parametros/matriz/-/${encodeURIComponent(`cost:${cost.id}`)}/${esc(mk)}" title="Abrir este custo central">Custo central · ${esc(cost.name)}</a>` : row ? `<a class="edit-link" href="#/parametros/carregador/${encodeURIComponent(`${row.workId}|${row.station}`)}/sec:docs/${esc(mk)}" title="Abrir os documentos deste carregador">Carregador · ${esc(row.station)}</a>` : d.scope === "matrix" ? "Matriz UBY" : "—"}</small></td>
              <td>${d.due_date ? fmt.date(d.due_date + "T12:00:00") : "—"}</td><td class="num">${fmt.brl(d.amount)}</td>
              <td><span class="badge ${d.status === "paid" ? "ok" : d.status === "cancelled" ? "neutral" : "warn"}">${d.status === "paid" ? "Pago" : d.status === "cancelled" ? "Cancelado" : "Pendente"}</span></td>
              <td style="white-space:nowrap">${d.storage_path ? `<button class="btn ghost" data-doc-open="${esc(d.id)}" type="button">Abrir</button>` : "<small>sem arquivo</small>"}<button class="btn ghost" data-doc-del="${esc(d.id)}" type="button" style="color:var(--uby-red)" ${can}>Excluir</button></td></tr>`; }).join("") || `<tr><td colspan="6" class="empty">Nenhum documento nesta competência.</td></tr>`}</tbody></table></div>
        </section>
        <section class="section" style="margin:0"><div class="section-head"><div><p class="kicker">Novo documento</p><h2>Anexar NF, boleto ou fatura</h2><p>PDF, JPG, PNG ou WEBP de até 15 MB. O arquivo fica privado e só abre para quem está logado.</p></div></div>
          <div class="grid g2" style="gap:8px">
            ${field("Vínculo", `<select class="select" data-df="link"><option value="">Matriz UBY (geral)</option><optgroup label="Custos centrais">${costs.map(c => `<option value="cost|${esc(c.id)}" ${df.link === `cost|${c.id}` ? "selected" : ""}>${esc(c.name)}</option>`).join("")}</optgroup><optgroup label="Carregadores">${rows.map(r => `<option value="work|${esc(r.workId)}" ${df.link === `work|${r.workId}` ? "selected" : ""}>${esc(r.station)}</option>`).join("")}</optgroup></select>`)}
            ${field("Tipo", `<select class="select" data-df="documentType">${[["boleto", "Boleto"], ["nota_fiscal", "Nota fiscal"], ["fatura", "Fatura"], ["recibo", "Recibo"], ["contrato", "Contrato"], ["outro", "Outro"]].map(([v, l]) => `<option value="${v}" ${df.documentType === v ? "selected" : ""}>${l}</option>`).join("")}</select>`)}
            ${inp("supplier", "Fornecedor")}${inp("category", "Categoria")}
            ${inp("documentNumber", "Número do documento")}${inp("amount", "Valor (R$)", "number", 'min="0" step="0.01"')}
            ${inp("dueDate", "Vencimento", "date")}
            ${field("Situação", `<select class="select" data-df="status"><option value="pending" ${df.status === "pending" ? "selected" : ""}>Pendente</option><option value="paid" ${df.status === "paid" ? "selected" : ""}>Pago</option><option value="cancelled" ${df.status === "cancelled" ? "selected" : ""}>Cancelado</option></select>`)}
            ${inp("installmentNumber", "Parcela nº (opcional)", "number", 'min="1"')}${inp("installmentTotal", "de (total de parcelas)", "number", 'min="1"')}
          </div>
          ${inp("notes", "Observações")}
          ${field("Arquivo", `<input class="select" id="pmDocFile" type="file" accept="application/pdf,image/jpeg,image/png,image/webp" style="width:100%;padding-top:6px">`)}
          ${ui.docCopel ? `<div class="note" style="margin-top:8px;border-color:var(--uby-green, #1f9d55)"><strong>É uma fatura da Copel</strong><br>${esc(ui.docCopel.summary)}<br><button class="btn primary" id="pmDocToEnergy" type="button" style="margin-top:8px">Lançar em Faturas de energia →</button> <small>ou salve aqui só como documento.</small></div>` : ""}
          <button class="btn primary" id="pmDocSave" type="button" style="margin-top:12px" ${can}>Salvar documento</button>
        </section>
      </div>`;
  }

  // ---------- faturas de energia por período de leitura ----------
  // Cada fatura (Copel + arrendamento) é lançada com as datas de leitura. O motor
  // divide kWh e valor pelos meses de consumo, na proporção da energia entregue
  // pelo carregador em cada dia; dias sem fatura entram como estimativa marcada.
  const fmtDay = d => d ? fmt.date(`${d}T12:00:00`) : "—";
  const addDay = (iso, n) => { const d = new Date(`${iso}T12:00:00Z`); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
  function blankInvoice(prev) {
    const start = prev?.end || "";
    return { id: "", ref: "", start, end: "", readingStart: prev?.readingEnd ?? "", readingEnd: "", multiplier: prev?.multiplier || 40, kwh: "", copelAmount: "", leaseAmount: "", leaseKWh: "", leaseRate: prev?.shared ? prev.leaseRate : "", shared: !!prev?.shared, ucGenAmount: "", dueDate: "", leaseDueDate: "", paidAt: "", leasePaidAt: "", notes: "" };
  }
  const leaseOf = i => (Number(i.leaseAmount) > 0 ? Math.round(Number(i.leaseAmount) * 100) / 100 : Math.round((Number(i.leaseKWh) || 0) * (Number(i.leaseRate) || 0) * 100) / 100) + (i.shared ? Number(i.ucGenAmount) || 0 : 0);
  function cleanInvoice(f) {
    const n = v => (v === "" || v === null || v === undefined ? "" : Number(v));
    const kwh = n(f.kwh) !== "" ? Number(f.kwh) : (n(f.readingEnd) !== "" && n(f.readingStart) !== "" ? (Number(f.readingEnd) - Number(f.readingStart)) * (Number(f.multiplier) || 1) : 0);
    return { id: f.id || `energia-${f.ref || f.start}-${Date.now().toString(36)}`, ref: f.ref || "", start: f.start, end: f.end,
      readingStart: n(f.readingStart), readingEnd: n(f.readingEnd), multiplier: Number(f.multiplier) || 1, kwh: Math.max(0, kwh),
      copelAmount: Math.round((Number(f.copelAmount) || 0) * 100) / 100, leaseAmount: Math.round((Number(f.leaseAmount) || 0) * 100) / 100, leaseKWh: Number(f.leaseKWh) || 0, leaseRate: Number(f.leaseRate) || 0,
      dueDate: f.dueDate || "", leaseDueDate: f.leaseDueDate || "", paidAt: f.paidAt || "", leasePaidAt: f.leasePaidAt || "", notes: f.notes || "",
      chargerMeterKWh: Number(f.chargerMeterKWh) || 0, shared: !!f.shared,
      gd1KWh: Number(f.gd1KWh) || 0, gd2KWh: Number(f.gd2KWh) || 0, gd2CreditValue: Number(f.gd2CreditValue) || 0, fullRate: Number(f.fullRate) || 0, ucFixedAmount: Number(f.ucFixedAmount) || 0, ecrInFatura: !!f.ecrInFatura, leaseDocumentId: f.leaseDocumentId || "", ucGenAmount: Math.round((Number(f.ucGenAmount) || 0) * 100) / 100,
      uc: f.uc || "", meter: f.meter || "", nfNumber: f.nfNumber || "", documentId: f.documentId || "" };
  }
  // Medidor da Copel × kWh vendido no período de leitura de cada fatura. O medidor mede a entrada e a venda é o
  // que chegou no carro: parte da diferença é perda do próprio carregador. Com o medidor do carregador lançado,
  // separa o que é consumo do local (cobrável) da perda do carregador.
  function meterDiffSection(rows, api) {
    const list = rows.filter(i => i.deliveredKWh > 0 && i.kwh > 0).sort((a, b) => String(b.start).localeCompare(String(a.start)));
    if (!list.length) return "";
    const sum = k => list.reduce((s, i) => s + (Number(i[k]) || 0), 0);
    const totK = sum("kwh"), totDiff = sum("diffKWh");
    return `<section class="section"><div class="section-head"><div><p class="kicker">Conferência</p><h2>Medidor × kWh vendido</h2>
        <p>Quanto a Copel mediu a mais do que o carregador vendeu no mesmo período, e quanto isso custou pelo custo médio do kWh medido. Lance o medidor do carregador na fatura para separar o consumo do local (cobrável) da perda do carregador.</p></div></div>
      <div class="table-wrap"><table><thead><tr><th>Fatura</th><th class="num">Medidor Copel</th><th class="num">Vendido</th><th class="num">Diferença</th><th class="num">%</th><th class="num">Custo da diferença</th><th class="num">Medidor do carregador</th><th class="num">Consumo do local</th><th class="num">Perda do carregador</th></tr></thead>
        <tbody>${list.map(i => `<tr><td><strong>${esc(i.ref ? (api.monthName?.(i.ref) || i.ref) : "—")}</strong><small>${fmtDay(i.start)} a ${fmtDay(addDay(i.end, -1))}</small></td>
          <td class="num">${fmt.int(i.kwh)}</td><td class="num">${fmt.int(i.deliveredKWh)}</td><td class="num"><strong>${fmt.int(i.diffKWh)}</strong></td><td class="num">${fmt.pct1(i.diffPct)}</td><td class="num">${fmt.brl(i.diffCost)}</td>
          ${i.chargerMeterKWh > 0 ? `<td class="num">${fmt.int(i.chargerMeterKWh)}</td><td class="num"><strong>${fmt.int(i.outsideKWh)}</strong><small>${fmt.brl(i.outsideCost)}</small></td><td class="num">${fmt.int(i.chargerLossKWh)}<small>${fmt.pct1(i.chargerLossPct)}</small></td>` : `<td class="num" colspan="3" style="color:var(--uby-muted)">sem medidor do carregador</td>`}</tr>`).join("")}</tbody>
        <tfoot><tr><td>Total</td><td class="num">${fmt.int(totK)}</td><td class="num">${fmt.int(sum("deliveredKWh"))}</td><td class="num">${fmt.int(totDiff)}</td><td class="num">${fmt.pct1(totK > 0 ? totDiff / totK * 100 : 0)}</td><td class="num">${fmt.brl(sum("diffCost"))}</td><td colspan="3"></td></tr></tfoot></table></div>
    </section>`;
  }
  // Fatura lida do PDF da Copel → formulário. Acha o carregador pela unidade
  // consumidora (UC) de faturas já lançadas; se a referência já existe, edita ela.
  function applyCopelRead(res, file, chargers) {
    const f = res.fields;
    const api = UBY.state.api;
    const all = chargers.map(c => ({ c, list: (() => { try { return api.energyInvoices(c.workId, c.station)?.stored || []; } catch (_) { return []; } })() }));
    const byUc = f.uc ? all.find(x => x.list.some(i => String(i.uc || "") === f.uc)) : null;
    if (byUc && byUc.c.key !== ui.enCharger && !ui.enDraft) { ui.enCharger = byUc.c.key; }
    const [wid, st] = (ui.enCharger || "|").split("|");
    const cur = ui.enDraft || (api.energyInvoices(wid, st)?.stored || []);
    const same = cur.find(i => i.ref === f.ref && (!i.uc || !f.uc || String(i.uc) === f.uc));
    const leased = cur.filter(i => Number(i.leaseAmount) > 0 && Number(i.leaseKWh) > 0).sort((a, b) => String(a.end).localeCompare(String(b.end)));
    const prevLease = leased.filter(i => i !== same).pop() || leased.pop();
    const rate = prevLease ? Number(prevLease.leaseAmount) / Number(prevLease.leaseKWh) : 0;
    const suggestedLease = f.compensatedKWh > 0 && rate > 0 ? Math.round(f.compensatedKWh * rate * 100) / 100 : "";
    // Reler a fatura mantém o arrendamento já lançado, salvo se ele foi calculado sobre outros kWh compensados.
    const keepLease = same && Number(same.leaseAmount) > 0 && !(f.compensatedKWh > 0 && suggestedLease !== "" && Number(same.leaseKWh) > 0 && Number(same.leaseKWh) !== f.compensatedKWh);
    const kwhTxt = v => Number(v).toLocaleString("pt-BR");
    const moneyTxt = v => Number(v).toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
    const lines = f.compensatedLines || [];
    // Fatura nova num ponto com conta dividida: mantém a marcação e a tarifa da usina que já estavam no formulário.
    const keepShared = !same && ui.enForm?.shared ? { shared: true, leaseRate: ui.enForm.leaseRate, ucGenAmount: ui.enForm.ucGenAmount || "" } : {};
    ui.enForm = {
      ...(same || blankInvoice()), ...keepShared, id: same?.id || "",
      ref: f.ref, kwh: f.kwh, copelAmount: f.copelAmount, start: f.start, end: f.end, dueDate: f.dueDate,
      readingStart: f.readingStart ?? "", readingEnd: f.readingEnd ?? "", multiplier: f.multiplier || 40, leaseKWh: f.compensatedKWh || 0,
      leaseAmount: (same || prevLease)?.shared ? (same?.leaseAmount || "") : keepLease ? same.leaseAmount : suggestedLease,
      uc: f.uc || "", meter: f.meter || "", nfNumber: f.nfNumber || "", documentId: same?.documentId || "",
      gd1KWh: f.gd1KWh || 0, gd2KWh: f.gd2KWh || 0, gd2CreditValue: f.gd2CreditValue || 0, fullRate: f.fullRate || 0, ucFixedAmount: f.ucFixedAmount || 0, ecrInFatura: !!f.ecrInFatura
    };
    // Conta dividida: a usina é sobre os créditos GD II (os GD I são do local).
    if (ui.enForm.shared && f.gd2KWh > 0) ui.enForm.leaseKWh = f.gd2KWh;
    ui.enPendingFile = file || null;
    ui.enRead = {
      ok: true, file: file?.name || "",
      msg: `Fatura ${f.ref.slice(5)}/${f.ref.slice(0, 4)} · UC ${f.uc} · leitura ${f.start.split("-").reverse().join("/")} a ${f.end.split("-").reverse().join("/")} (${f.days} dias) · ${f.kwh} kWh · Copel R$ ${f.copelAmount.toFixed(2).replace(".", ",")} · vence ${f.dueDate.split("-").reverse().join("/")}${f.compensatedKWh ? ` · ${kwhTxt(f.compensatedKWh)} kWh compensados${lines.length > 1 ? ` (${lines.map(l => `${kwhTxt(l.kwh)} de ${l.period}`).join(" + ")})` : ""}${f.uncompensatedKWh ? ` · ${kwhTxt(f.uncompensatedKWh)} kWh sem compensar` : ""}` : " · sem compensação"}${f.creditBalance ? ` · saldo de créditos ${kwhTxt(f.creditBalance)} kWh` : ""}`,
      notes: [same ? "Esta referência já estava lançada: os campos foram atualizados com o PDF (confira e clique em Atualizar na lista)." : "",
        byUc && byUc.c.key === ui.enCharger ? `Carregador identificado pela UC: ${byUc.c.station}.` : f.uc ? "UC ainda não vinculada: confira se o carregador selecionado é o certo." : "",
        f.compensatedKWh ? (keepLease ? `Arrendamento mantido como estava: R$ ${moneyTxt(same.leaseAmount)}.` : suggestedLease !== "" ? `Arrendamento sugerido: ${kwhTxt(f.compensatedKWh)} kWh × R$ ${rate.toFixed(4).replace(".", ",")} (tarifa da última fatura) = R$ ${moneyTxt(suggestedLease)}${same && Number(same.leaseAmount) > 0 ? ` (estava R$ ${moneyTxt(same.leaseAmount)}, sobre ${kwhTxt(same.leaseKWh)} kWh)` : ""} — confira com o boleto do arrendamento.` : "Informe o valor do arrendamento (não vem na fatura da Copel).") : "",
        ...(res.warnings || [])].filter(Boolean)
    };
  }
  function invoiceProblems(inv, list) {
    const out = [];
    if (!/^\d{4}-\d{2}-\d{2}$/.test(inv.start) || !/^\d{4}-\d{2}-\d{2}$/.test(inv.end)) out.push("informe a leitura anterior e a leitura atual (datas)");
    else if (inv.end <= inv.start) out.push("a data da leitura atual precisa ser depois da anterior");
    if (!(inv.kwh > 0)) out.push("kWh consumido da fatura");
    if (!(inv.copelAmount > 0) && !(leaseOf(inv) > 0)) out.push("valor da Copel ou do arrendamento");
    const clash = list.find(o => o.id !== inv.id && o.start < inv.end && inv.start < o.end);
    if (clash) out.push(`período sobreposto à fatura ${clash.ref || clash.start}`);
    return out;
  }
  function energyTab(w, data, embedded = false, opts = {}) {
    const api = UBY.state.api;
    if (!api || typeof api.energyInvoices !== "function") return `<div class="note">O motor está recarregando. Abra esta aba de novo em alguns segundos.</div>`;
    const list = data.chargers.filter(c => c.included || c.model);
    if (!ui.enCharger) {
      const withInv = list.find(c => { try { return (api.energyInvoices(c.workId, c.station)?.stored || []).length; } catch (_) { return false; } });
      ui.enCharger = (withInv || list.find(c => c.included && ["uby", "hybrid"].includes(c.model)) || list[0] || {}).key || "";
    }
    const [workId, station] = (ui.enCharger || "|").split("|");
    let info = null;
    try { info = api.energyInvoices(workId, station, ui.enDraft || undefined); } catch (err) { return `<div class="note">Não consegui calcular: ${esc(err.message)}</div>`; }
    if (!info) return `<div class="note">Carregador não encontrado no motor.</div>`;
    const draft = ui.enDraft || info.stored;
    const dirty = !!ui.enDraft;
    // Link de Pagamentos (#/parametros/energia/<carregador>/inv:<id>): abre a fatura já em edição.
    if (ui.enEditId) { const it = draft.find(i => i.id === ui.enEditId); if (it) ui.enForm = { ...it }; else if (ui.enEditId === "new") ui.enForm = null; ui.enEditId = ""; }
    const lastInv = draft.slice().sort((a, b) => String(a.end).localeCompare(String(b.end))).pop();
    // Ponto com reembolso ao local e usina: a 1ª fatura já vem como conta dividida, com a tarifa do contrato (R$ 0,45/kWh, 09/11/2026).
    const f = ui.enForm || (ui.enForm = { ...blankInvoice(lastInv), ...(opts.shared && !lastInv ? { shared: true, leaseRate: 0.45 } : {}) });
    const preview = cleanInvoice(f);
    const can = canWrite(w) && !busy ? "" : "disabled";
    const inp = (k, label, type = "text", extra = "") => field(label, `<input class="select" data-ef="${k}" type="${type}" value="${esc(f[k] ?? "")}" ${extra} style="width:100%">`);
    const byId = new Map(info.invoices.map(i => [i.id, i]));
    // Conta rateada começou depois da operação: meses antes da 1ª fatura rateada não usam estas faturas.
    const months = Object.keys(info.months).filter(mk => !info.keepBefore || mk >= info.keepBefore).sort().reverse();
    const groups = [["Operação UBY", c => c.included && ["uby", "hybrid"].includes(c.model)], ["Parceiros", c => c.included && c.model === "third_party_management"], ["Só gestão P3", c => c.included && ["management_only", "p3_society"].includes(c.model)], ["Fora da operação UBY", c => !c.included]];
    return `
      <div class="toolbar">
        ${embedded ? `<strong style="font-size:12.5px">Faturas de energia deste carregador</strong>` : `<select class="select" id="pmEnCharger" style="min-width:280px">${groups.map(([label, test]) => { const g = list.filter(test); return g.length ? `<optgroup label="${esc(label)}">${g.map(c => `<option value="${esc(c.key)}" ${c.key === ui.enCharger ? "selected" : ""}>${esc(c.station)} · ${esc(c.workName)}</option>`).join("")}</optgroup>` : ""; }).join("")}</select>`}
        <span class="spacer"></span>
        ${dirty ? `<button class="btn" id="pmEnDiscard" type="button">Descartar</button>` : ""}
        <button class="btn primary" id="pmEnSave" type="button" ${dirty ? can : "disabled"}>Salvar faturas</button>
      </div>
      ${info.fullHistory ? "" : `<div class="note" style="margin-bottom:12px">O histórico completo ainda está carregando: a divisão abaixo pode mudar. Aguarde alguns segundos e troque de aba.</div>`}
      ${dirty ? `<div class="note" style="margin-bottom:12px;border-color:var(--uby-amber)">Alterações ainda não salvas. A divisão por mês abaixo já mostra como vai ficar.</div>` : ""}
      ${embedded ? `<details class="note" style="margin-bottom:12px"><summary style="cursor:pointer;font-weight:760">Como a energia entra no resultado</summary><p style="margin:8px 0 0">Lance cada fatura com o mês dela e as datas das leituras. O custo — Copel + arrendamento — entra <strong>inteiro no mês da fatura</strong> e o pagamento aparece em Contas a pagar no mês do vencimento. Mês com recargas e sem fatura entra como <strong>estimativa</strong> (kWh entregues × custo médio por kWh da fatura anterior, separado em Copel e arrendamento) até a fatura ser lançada.</p></details>` : ""}
      <section class="section"><div class="section-head"><div><p class="kicker">${embedded ? "Faturas lançadas" : "Como funciona"}</p><h2>${embedded ? "Copel e arrendamento" : "Cada fatura no mês dela"}</h2>
          ${embedded ? "" : `<p>Lance cada fatura com o mês dela e as datas da leitura anterior e da atual (o dia da leitura atual já pertence à próxima fatura). O custo — Copel + arrendamento — entra <strong>inteiro no mês da fatura</strong> (ex.: fatura Ago/2026 = custo de agosto) e o pagamento aparece no mês do vencimento (normalmente o seguinte). Mês com recargas e sem fatura lançada entra como <strong>estimativa</strong>: kWh entregues no mês × custo médio por kWh da fatura do mês anterior, separado em Copel e arrendamento, até a fatura do mês ser lançada. O vencimento aparece em Pagamentos no mês em que vence. Com faturas lançadas, os campos de energia por competência deste carregador deixam de ser usados pelo motor.</p>`}</div></div>
        <div class="table-wrap"><table><thead><tr><th>Fatura</th><th>Período de leitura</th><th class="num">kWh medidor</th><th class="num">kWh entregue</th><th class="num">Copel</th><th class="num">Arrendamento</th><th class="num">Total</th><th class="num">R$/kWh entregue</th><th>Vencimento</th><th></th></tr></thead>
          <tbody>${draft.slice().sort((a, b) => String(b.start).localeCompare(String(a.start))).map(i => { const c = byId.get(i.id) || {}; const lease = leaseOf(i); return `<tr>
            <td><strong>${esc(i.ref ? (api.monthName?.(i.ref) || i.ref) : "—")}</strong>${i.notes ? `<small>${esc(i.notes)}</small>` : ""}</td>
            <td>${fmtDay(i.start)} → ${fmtDay(i.end)}<small>${c.days || "—"} dia(s)${i.readingStart !== "" && i.readingEnd !== "" ? ` · leitura ${esc(i.readingStart)} → ${esc(i.readingEnd)} × ${esc(i.multiplier)}` : ""}</small></td>
            <td class="num">${fmt.int(i.kwh)}</td><td class="num">${c.deliveredKWh !== undefined ? fmt.int(c.deliveredKWh) : "—"}<small>${c.deliveredKWh > 0 ? `dif. ${fmt.pct1(c.diffPct)} do medidor` : ""}</small></td>
            ${i.shared ? `<td class="num">${fmt.brl(c.copel ?? 0)}<small>${c.gd2Rate ? `${fmt.int(c.gd2Covered || 0)} kWh × ${fmt.brl(c.residualRate)} envio/tributos${c.extraKWh ? ` + ${fmt.int(c.extraKWh)} kWh cheio` : ""} + UC` : `de ${fmt.brl(i.copelAmount)} · ${fmt.pct1((c.shareRatio || 0) * 100)} da UC`}</small></td><td class="num">${fmt.brl(c.lease ?? 0)}<small>usina ${fmt.brl(lease)}${i.leaseDocumentId ? ` · <button class="btn ghost" data-doc-open="${esc(i.leaseDocumentId)}" type="button" style="padding:0 6px">PDF</button>` : ""}</small></td>` : `<td class="num">${fmt.brl(i.copelAmount)}</td><td class="num">${lease ? `${fmt.brl(lease)}${i.kwh > 0 ? `<small>${fmt.brl(lease / i.kwh)}/kWh medido</small>` : ""}` : "—"}</td>`}
            <td class="num"><strong>${fmt.brl(i.shared ? (c.total ?? 0) : (Number(i.copelAmount) || 0) + lease)}</strong>${i.shared ? `<small>parte do carregador · ${fmt.int(c.ownKWh || 0)} de ${fmt.int(i.kwh)} kWh</small>` : i.kwh > 0 ? `<small>${fmt.brl(((Number(i.copelAmount) || 0) + lease) / i.kwh)}/kWh medido</small>` : ""}</td><td class="num">${c.ratePerDelivered ? fmt.brl(c.ratePerDelivered) : "—"}</td>
            <td>${fmtDay(i.dueDate)}<small>${i.paidAt ? `Copel paga ${fmtDay(i.paidAt)}` : "Copel a pagar"}${lease ? ` · arrend. ${i.leasePaidAt ? `pago ${fmtDay(i.leasePaidAt)}` : `a pagar${i.leaseDueDate ? ` ${fmtDay(i.leaseDueDate)}` : ""}`}` : ""}</small></td>
            <td style="white-space:nowrap">${i.documentId ? `<button class="btn ghost" data-doc-open="${esc(i.documentId)}" type="button">PDF</button>` : ui.enFiles?.[i.id] ? `<small class="badge warn">PDF a enviar</small>` : ""}<button class="btn ghost" data-en-edit="${esc(i.id)}" type="button">Editar</button><button class="btn ghost" data-en-del="${esc(i.id)}" type="button" style="color:var(--uby-red)">Excluir</button></td></tr>`; }).join("") || `<tr><td colspan="10" class="empty">Nenhuma fatura lançada para este carregador. Enquanto isso, vale o custo por kWh da competência.</td></tr>`}</tbody></table></div>
      </section>
      ${meterDiffSection(info.invoices, api)}
      <div class="split" style="margin-bottom:14px">
        <section class="section" style="margin:0"><div class="section-head"><div><p class="kicker">Resultado</p><h2>Energia por competência de consumo</h2><p>O que entra no relatório de cada mês.</p></div></div>
          <div class="table-wrap"><table><thead><tr><th>Competência</th><th>Origem</th><th class="num">kWh medidor</th><th class="num">Copel</th><th class="num">Arrendamento</th><th class="num">Estimativa</th><th class="num">Energia do mês</th></tr></thead>
            <tbody>${months.map(mk => { const m = info.months[mk]; return `<tr>
              <td><strong>${esc(api.monthName?.(mk) || mk)}</strong><small>${fmt.int(info.deliveredByMonth[mk] || 0)} kWh entregues</small></td>
              <td style="white-space:normal">${m.parts.map(p => `<small>fatura ${esc(p.ref ? (api.monthName?.(p.ref) || p.ref) : p.start)}: ${fmtDay(p.from)} a ${fmtDay(p.to)} · ${fmt.pct1(p.share * 100)} · ${fmt.brl(p.total)}</small>`).join("")}${m.estimatedCost ? `<small><span class="badge warn">estimativa</span> ${fmt.int(m.estimatedDeliveredKWh)} kWh entregues × custo médio da fatura ${esc(api.monthName?.(m.estimatedRef) || m.estimatedRef)} (Copel ${fmt.brl(m.estimatedCopelRate || 0)}/kWh${m.estimatedLeaseRate ? ` + arrendamento ${fmt.brl(m.estimatedLeaseRate)}/kWh` : ""}) · ${fmtDay(m.estimatedFrom)} a ${fmtDay(m.estimatedTo)} · até a fatura deste mês ser lançada</small>` : ""}</td>
              <td class="num">${fmt.int(m.kwh + m.estimatedKWh)}</td>
              <td class="num">${fmt.brl(m.copel + (m.estimatedCopel || 0))}${m.estimatedCopel ? "<small>estimado</small>" : ""}</td>
              <td class="num">${fmt.brl(m.lease + (m.estimatedLease || 0))}${m.estimatedLease ? "<small>estimado</small>" : ""}</td>
              <td class="num">${m.estimatedCost ? fmt.brl(m.estimatedCost) : "—"}</td>
              <td class="num"><strong>${fmt.brl(m.cost)}</strong></td></tr>`; }).join("") || `<tr><td colspan="7" class="empty">Sem faturas lançadas.</td></tr>`}</tbody></table></div>
        </section>
        <section class="section" style="margin:0" data-focus="${f.id ? `inv:${esc(f.id)}` : "inv:new"}"><div class="section-head"><div><p class="kicker">${f.id ? "Editando" : "Nova fatura"}</p><h2>${f.id ? `Fatura ${esc(f.ref || f.start)}` : "Lançar fatura de energia"}</h2><p>Lance o que veio na fatura: kWh consumido, valor da Copel, valor do arrendamento e as datas das leituras (a anterior já vem da última fatura). Médias por kWh e a divisão entre os meses são calculadas pela plataforma.</p></div></div>
          <label class="imp-field" style="display:block;border:1.5px dashed var(--uby-line, #c9d6cf);border-radius:10px;padding:10px 12px;margin-bottom:10px;cursor:pointer">
            <span style="font-size:12px;font-weight:800">📄 Ler fatura da Copel (PDF)</span>
            <small style="display:block;color:var(--uby-muted)">Escolha o PDF baixado do site/app da Copel: datas das leituras, kWh, valor, vencimento e leituras do medidor são preenchidos sozinhos. O PDF fica guardado junto da fatura ao salvar.</small>
            <input id="pmEnPdf" type="file" accept="application/pdf" style="margin-top:6px;width:100%">
          </label>
          ${ui.enRead ? `<div class="note" style="margin-bottom:10px;border-color:${ui.enRead.ok ? "var(--uby-green, #1f9d55)" : "var(--uby-red)"}"><strong>${ui.enRead.ok ? "Lido do PDF" : "Não consegui ler"}${ui.enRead.file ? ` · ${esc(ui.enRead.file)}` : ""}</strong><br>${esc(ui.enRead.msg || ui.enRead.error || "")}${(ui.enRead.notes || []).map(n => `<br>• ${esc(n)}`).join("")}</div>` : ""}
          <label style="display:flex;gap:8px;align-items:center;font-size:12.5px;margin-bottom:8px"><input type="checkbox" data-ef="shared" ${f.shared ? "checked" : ""}> <span><strong>Conta da UC dividida com o local</strong> (rateio pelo consumo): a fatura da Copel e a da usina são do posto inteiro; o carregador paga a parte do consumo dele</span></label>
          ${f.shared ? `<label class="imp-field" style="display:block;border:1.5px dashed var(--uby-line, #c9d6cf);border-radius:10px;padding:10px 12px;margin-bottom:10px;cursor:pointer"><span style="font-size:12px;font-weight:800">📄 Fatura da Copel da UC da usina (PDF)</span><small style="display:block;color:var(--uby-muted)">${ui.enPendingUsina ? `Escolhida: ${esc(ui.enPendingUsina.name)} (guardada ao salvar)` : f.leaseDocumentId ? "Já guardada. Escolha outra para substituir." : "Fica guardada junto desta fatura."}</small><input id="pmEnUsinaPdf" type="file" accept="application/pdf,image/*" style="margin-top:6px;width:100%"></label>` : ""}
          <div class="grid g2" style="gap:8px">
            ${inp("ref", "Referência da fatura (mês)", "month")}${inp("kwh", `kWh consumido ${f.shared ? "total da UC" : "(da fatura)"}${f.readingStart !== "" && f.readingEnd !== "" && f.kwh === "" ? ` · pelas leituras: ${fmt.int(preview.kwh)}` : ""}`, "number", 'min="0" step="any"')}
            ${inp("copelAmount", f.shared ? "Valor total da Copel da UC (R$, com iluminação e custos da UC)" : "Valor da Copel (R$)", "number", 'min="0" step="0.01"')}${f.shared ? `${inp("leaseKWh", "kWh compensados (créditos da usina usados)", "number", 'min="0" step="any"')}${inp("leaseRate", "Tarifa da usina (R$/kWh, contrato)", "number", 'min="0" step="0.0001"')}${inp("leaseAmount", `Valor da usina (R$)${Number(f.leaseAmount) > 0 ? "" : ` · pela tarifa: ${fmt.brl((Number(f.leaseKWh) || 0) * (Number(f.leaseRate) || 0))}`}`, "number", 'min="0" step="0.01" placeholder="vazio = kWh × tarifa"')}${inp("ucGenAmount", "Custo da UC da usina (Copel da geradora, R$)", "number", 'min="0" step="0.01"')}` : inp("leaseAmount", "Valor do arrendamento (R$)", "number", 'min="0" step="0.01"')}
            ${inp("start", "Leitura anterior em (data)", "date")}${inp("end", "Leitura atual em (data)", "date")}
            ${inp("dueDate", "Vencimento da Copel", "date")}${inp("leaseDueDate", f.shared ? "Vencimento da usina" : "Vencimento do arrendamento", "date")}
          </div>
          <details style="margin-top:8px"><summary style="cursor:pointer;font-size:12px;font-weight:760">Opcional: leituras do medidor, pagamento e observações</summary>
            <div class="grid g2" style="gap:8px;margin-top:8px">
              ${inp("readingStart", "Leitura anterior (medidor)", "number", 'step="any"')}${inp("readingEnd", "Leitura atual (medidor)", "number", 'step="any"')}
              ${inp("multiplier", "Constante do medidor", "number", 'min="1" step="any"')}${f.shared ? "" : inp("leaseKWh", "kWh compensados (só informativo)", "number", 'min="0" step="any"')}
              ${inp("chargerMeterKWh", "kWh do medidor do carregador no período (quando instalado)", "number", 'min="0" step="any"')}
              ${inp("paidAt", "Copel paga em", "date")}${inp("leasePaidAt", "Arrendamento pago em", "date")}
            </div>
            ${inp("notes", "Observações")}
          </details>
          ${f.shared && Number(f.gd2KWh) > 0 && Number(f.fullRate) > 0 ? `<div class="note" style="margin:8px 0"><strong>Créditos na fatura:</strong> GD II (usina) ${fmt.int(f.gd2KWh)} kWh a ${fmt.brl(Number(f.gd2CreditValue) / Number(f.gd2KWh))}/kWh${Number(f.gd1KWh) > 0 ? ` · GD I (do local, fora da conta do carregador) ${fmt.int(f.gd1KWh)} kWh` : ""} · kWh cheio ${fmt.brl(f.fullRate)} · custos fixos da UC ${fmt.brl(f.ucFixedAmount)}.<br>Cada kWh do carregador coberto pelo GD II: usina ${fmt.brl(Number(f.leaseRate) || 0)} + envio e tributos ${fmt.brl(Number(f.fullRate) - Number(f.gd2CreditValue) / Number(f.gd2KWh))} = <strong>${fmt.brl((Number(f.leaseRate) || 0) + Number(f.fullRate) - Number(f.gd2CreditValue) / Number(f.gd2KWh))}/kWh</strong>; acima dos créditos GD II, kWh cheio. Custos fixos da UC e Copel da UC da usina não entram: o carregador paga só por kWh.${(() => { const C = window.UBY_FINANCE_CORE; if (!C?.ECR) return ""; const r = C.ecrRate(C.ECR.startRef); return `<br>ECR (REN ANEEL 1.176/2026, GD II) a partir de ${C.ECR.startRef.split("-").reverse().join("/")}: +${fmt.brl(r)} por kWh GD II (fator ${String(Math.round(C.ECR.factor * 1000) / 10).replace(".", ",")}%) · <strong>${C.ECR.enabled ? "ativo na estimativa" : "preparado, desligado"}</strong>.`; })()}</div>` : ""}
          ${f.shared ? `<p class="source-line">Parte do carregador = (Copel da UC + usina + custo da UC da usina) × consumo do carregador ÷ ${fmt.int(preview.kwh)} kWh da UC. O consumo do carregador é o medidor dele (em "Opcional") ou, sem medidor, os kWh vendidos no período da leitura. Com o reembolso de energia ligado no repasse à área, essa parte é paga ao local no repasse.</p>` : ""}
          ${(() => { const tot = preview.copelAmount + leaseOf(preview); return `<p class="source-line">Total desta fatura: <strong>${fmt.brl(tot)}</strong> · ${fmt.int(preview.kwh)} kWh${preview.kwh > 0 && tot > 0 ? ` · média <strong>${fmt.brl(tot / preview.kwh)}/kWh</strong> (Copel ${fmt.brl(preview.copelAmount / preview.kwh)} + arrendamento ${fmt.brl(leaseOf(preview) / preview.kwh)})` : ""}${preview.start && preview.end > preview.start ? ` · consumo de ${fmtDay(preview.start)} a ${fmtDay(addDay(preview.end, -1))}` : ""}</p>`; })()}
          <div style="display:flex;gap:8px;margin-top:10px"><button class="btn primary" id="pmEnApply" type="button">${f.id ? "Atualizar na lista" : "Adicionar à lista"}</button>${f.id ? `<button class="btn" id="pmEnNew" type="button">Nova fatura</button>` : ""}</div>
        </section>
      </div>`;
  }
  // Grava só a lista de faturas do carregador: relê o registro na nuvem, troca
  // energyInvoices daquela estação e mantém todo o resto como está na nuvem.
  async function saveInvoices(w, workId, station, workName, list) {
    await saveChargerField(w, workId, station, workName, "energyInvoices", list);
    return `${list.length} fatura(s) de energia salvas para ${station}`;
  }
  // Grava um campo do carregador (faturas, repasse à área…) relendo a nuvem antes.
  async function saveChargerField(w, workId, station, workName, field, value) {
    const sb = w.UBY_SUPABASE.client();
    const { data: row, error } = await sb.from("obra_recargas_base").select("resumo").eq("obra_id", workId).maybeSingle();
    if (error || !row) throw new Error("Não consegui ler a configuração na nuvem. Nada foi gravado.");
    const fs = JSON.parse(JSON.stringify(row.resumo?.financialSettings || {}));
    const key = w.normalizeStationForCompare(w.canonicalStationNameForWork(workId, station, workName));
    if (!key) throw new Error("Carregador sem identificação. Nada foi gravado.");
    fs.chargers = fs.chargers || {};
    // value pode ser uma função (valor atual na nuvem → novo valor), para alterar só um item.
    fs.chargers[key] = { ...(fs.chargers[key] || {}), [field]: typeof value === "function" ? value(JSON.parse(JSON.stringify(fs.chargers[key]?.[field] ?? null))) : value };
    await w.UBY_SUPABASE.saveRechargeMetadata(workId, { workId, workName, financialSettings: fs });
    // Mantém a cópia em memória da plataforma oculta igual à nuvem, para que um
    // "Salvar competência" depois não grave uma versão sem as faturas.
    { const S = window.UBY_NUCLEO.state, r = S.allRechargeRecords[String(workId)];
      if (r) { r.financialSettings = fs; r.summary = { ...(r.summary || {}), financialSettings: fs }; }
      if (String(S.currentWorkId) === String(workId)) S.financialSettings = fs;
      forgetOpened(); }
    return true;
  }

  // ---------- reembolso de energia recebido (lava car etc.) ----------
  // Quem usa o medidor do carregador reembolsa kWh × tarifa da Copel do mês. Abate o custo de energia e não é
  // receita (sem gestão da P3, sem repasse à área, sem imposto). Gravado em chargers[estação].energyReimb.
  function reimbBox(c, can) {
    let r = null;
    try { r = c.included ? UBY.state.api.energyReimbursement(c.workId, c.station) : null; } catch (_) {}
    if (!r) return "";
    const brl6 = v => `R$ ${Number(v || 0).toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 6 })}`;
    const mk = ui.month || "";
    const cur = r.months.find(x => x.key === mk) || { kwh: "", rate: "", note: "", dueDate: "" };
    return `<section class="section" style="margin-top:14px"><div class="section-head"><div><p class="kicker">Reembolso de energia recebido</p><h2>${esc(r.payer)} no medidor deste carregador</h2>
        <p>kWh reembolsados × tarifa da Copel do mês. Abate o custo de energia e <strong>não</strong> entra no faturamento: não gera gestão da P3 nem repasse à área. Sem tarifa informada, vale o kWh Copel da fatura do mês.</p></div></div>
      <div class="grid g2" style="gap:10px">
        <label class="imp-field"><span class="fl">Quem reembolsa</span><input class="select" id="pmRbPayer" value="${esc(r.payer)}" ${can}></label>
        <label class="imp-field"><span class="fl">Competência</span><input class="select" id="pmRbMonth" type="month" value="${esc(mk)}" ${can}></label>
        <label class="imp-field"><span class="fl">kWh do mês</span><input class="select" id="pmRbKwh" type="number" min="0" step="any" value="${esc(String(cur.kwh || ""))}" placeholder="240" ${can}></label>
        <label class="imp-field"><span class="fl">Tarifa Copel (R$/kWh)</span><input class="select" id="pmRbRate" type="number" min="0" step="0.000001" value="${cur.rate && cur.rateSource === "informada" ? esc(String(cur.rate)) : ""}" placeholder="${cur.rate ? esc(String(cur.rate)) : "vazio = da fatura do mês"}" title="Vazio: usa o kWh Copel da fatura do mês" ${can}></label>
        <label class="imp-field"><span class="fl">Vencimento da cobrança</span><input class="select" id="pmRbDue" type="date" value="${esc(cur.dueDate || "")}" ${can}></label>
        <label class="imp-field"><span class="fl">Observação</span><input class="select" id="pmRbNote" value="${esc(cur.note || "")}" ${can}></label>
      </div>
      <button class="btn primary" id="pmRbSave" type="button" style="margin-top:10px" ${can}>Gravar reembolso do mês</button>
      ${r.months.length ? `<div class="table-wrap" style="margin-top:12px"><table><thead><tr><th>Competência</th><th class="num">kWh</th><th class="num">Tarifa</th><th class="num">Reembolso</th><th>Situação</th><th></th></tr></thead><tbody>
        ${r.months.slice().reverse().map(m => `<tr><td>${esc(m.label)}</td><td class="num">${fmt.kwh(m.kwh)}</td><td class="num">${m.rate ? brl6(m.rate) : "—"}</td><td class="num">${m.amount ? `<strong>${fmt.brl(m.amount)}</strong>` : `<small title="Sem tarifa informada e sem fatura Copel do mês lançada">aguarda tarifa</small>`}</td>
          <td>${m.paidAt ? `<span class="badge ok">pago em ${fmt.date(m.paidAt + "T12:00:00")}</span>` : m.dueDate ? `a receber · vence ${fmt.date(m.dueDate + "T12:00:00")}` : "a receber"}</td>
          <td style="white-space:nowrap"><button class="btn ghost" type="button" data-rb-pdf="${esc(m.key)}">PDF de cobrança</button> <button class="btn ghost" type="button" data-rb-paid="${esc(m.key)}" data-rb-on="${m.paidAt ? "" : "1"}" ${can}>${m.paidAt ? "Reabrir" : "Marcar recebido"}</button></td></tr>`).join("")}
        </tbody><tfoot><tr><td>Total</td><td class="num">${fmt.kwh(r.totals.kwh)}</td><td></td><td class="num">${fmt.brl(r.totals.amount)}</td><td colspan="2">recebido ${fmt.brl(r.totals.paid)}</td></tr></tfoot></table></div>` : ""}</section>`;
  }

  // ---------- repasse à área (dono do local) ----------
  // Itens de uso que cada ponto escolhe mostrar na prestação de contas da área.
  const AR_SHOW = [["showSessions", "Número de recargas"], ["showAvgTime", "Tempo médio das recargas"], ["showClients", "Clientes"], ["showOccTime", "Ocupação por tempo"], ["showOccupancy", "Ocupação real (energia)"],
    ["showPeak", "Horários de pico e dias da semana (gráficos)"], ["showNewClients", "Novos clientes × recorrentes (gráfico)"], ["showDaily", "Recargas e energia dia a dia (gráfico)"]];
  // Participação da área sobre o faturamento e, quando o ponto ainda usa a energia
  // do local, o reembolso dos kWh vendidos × tarifa do mês (Por carregador · energia).
  // Ponto sem padrão próprio (reembolso ao dono do local): a fatura é a do posto inteiro. Dela sai só a
  // tarifa — preço unitário com tributos das linhas de energia consumida — e essa tarifa vale para o mês
  // fechado escolhido: reembolso = kWh que o carregador vendeu no mês × tarifa. As datas de leitura da
  // Copel não importam aqui (diferente de Faturas de energia, que é para ponto com padrão próprio).
  function postoInvoiceBox(a, workId, station, can) {
    const today = new Date();
    const closed = `${today.getMonth() === 0 ? today.getFullYear() - 1 : today.getFullYear()}-${String(today.getMonth() === 0 ? 12 : today.getMonth()).padStart(2, "0")}`;
    const keys = a.months.map(m => m.key);
    if (!keys.includes(ui.piMonth)) ui.piMonth = keys.includes(closed) ? closed : keys.at(-1) || "";
    const m = a.months.find(x => x.key === ui.piMonth);
    const r = ui.piRead, f = r?.ok ? r.fields : null;
    const rate = f?.energyRate || 0;
    const newReimb = m ? Math.round(m.energy * rate * 100) / 100 : 0;
    return `<section class="section"><div class="section-head"><div><p class="kicker">Reembolso de energia</p><h2>Tarifa pela fatura do posto</h2>
        <p>Anexe a fatura da Copel do posto. A plataforma soma o preço do kWh com tributos só das linhas de energia consumida (consumo, uso do sistema e bandeira) — sem energia injetada e sem iluminação pública — e aplica ao kWh que o carregador vendeu no mês fechado que você escolher.</p></div></div>
      <div class="grid g2" style="gap:10px;align-items:end">
        <label class="imp-field" style="display:block;border:1.5px dashed var(--uby-line, #c9d6cf);border-radius:10px;padding:10px 12px;cursor:pointer">
          <span style="font-size:12px;font-weight:800">📄 Fatura da Copel do posto (PDF)</span><small style="display:block;color:var(--uby-muted)">${r?.file ? esc(r.file) : "baixe a 2ª via no site/app da Copel"}</small>
          <input id="pmPiPdf" type="file" accept="application/pdf" style="margin-top:6px;width:100%"></label>
        ${field("Aplicar no mês fechado", `<select class="select" id="pmPiMonth">${a.months.slice().reverse().map(x => `<option value="${esc(x.key)}" ${x.key === ui.piMonth ? "selected" : ""}>${esc(x.label)} · ${fmt.kwh(x.energy)} vendidos · tarifa atual R$ ${Number(x.rate || 0).toLocaleString("pt-BR", { minimumFractionDigits: 4, maximumFractionDigits: 6 })}/kWh</option>`).join("")}</select>`)}
      </div>
      ${r && !r.ok ? `<div class="note" style="margin-top:10px;border-color:var(--uby-red)">Não consegui ler: ${esc(r.error || "")}</div>` : ""}
      ${f ? `<div class="table-wrap" style="margin-top:10px"><table><thead><tr><th>Item da fatura ${esc(f.ref ? (UBY.state.api?.monthName?.(f.ref) || f.ref) : "")}</th><th class="num">kWh</th><th class="num">Preço com tributos</th><th>Entra na tarifa</th></tr></thead><tbody>
          ${(f.items || []).map(i => { const on = (f.energyRateItems || []).some(e => e.desc === i.desc); return `<tr${on ? "" : ' style="color:var(--uby-muted)"'}><td>${esc(i.desc)}</td><td class="num">${i.unit === "UN" ? "—" : fmt.int(i.qty)}</td><td class="num">${i.unit === "UN" ? fmt.brl(i.price) : `R$ ${i.price.toLocaleString("pt-BR", { minimumFractionDigits: 6, maximumFractionDigits: 6 })}`}</td><td>${on ? '<span class="badge ok">sim</span>' : "não"}</td></tr>`; }).join("")}
          </tbody><tfoot><tr><td colspan="2">Tarifa de energia com tributos</td><td class="num">R$ ${rate.toLocaleString("pt-BR", { minimumFractionDigits: 6, maximumFractionDigits: 6 })}/kWh</td><td></td></tr></tfoot></table></div>
        ${m && rate > 0 ? `<div class="note" style="margin-top:10px"><strong>${esc(m.label)}: ${fmt.kwh(m.energy)} vendidos × R$ ${rate.toLocaleString("pt-BR", { minimumFractionDigits: 6, maximumFractionDigits: 6 })} = ${fmt.brl(newReimb)} de reembolso de energia</strong><br>
          Hoje está ${fmt.brl(m.reimbursement)} (tarifa ${fmt.brl(m.rate)}/kWh) · diferença ${fmt.brl(newReimb - m.reimbursement)}. A tarifa também passa a valer nos meses seguintes até a próxima fatura.${m.paidAt ? `<br><span class="badge warn">atenção</span> o repasse de ${esc(m.label)} já foi marcado como pago em ${fmt.date(m.paidAt + "T12:00:00")}.` : ""}</div>
          <button class="btn primary" id="pmPiSave" type="button" style="margin-top:10px" ${can}>Gravar tarifa em ${esc(m.label)} e guardar a fatura</button>` : rate > 0 ? "" : `<div class="note" style="margin-top:10px">Não achei as linhas de energia nesta fatura. Lance a tarifa à mão em Por carregador.</div>`}` : ""}
    </section>`;
  }

  function areaTab(w, data, embedded = false) {
    const api = UBY.state.api;
    if (!api || typeof api.areaAccount !== "function") return `<div class="note">O motor está recarregando. Abra esta aba de novo em alguns segundos.</div>`;
    const list = data.chargers.filter(c => c.included);
    if (!ui.arCharger) ui.arCharger = (list.find(c => /malassise/.test(c.workId)) || list[0] || {}).key || "";
    const [workId, station] = (ui.arCharger || "|").split("|");
    const a = api.areaAccount(workId, station);
    if (!a) return `<div class="note">Carregador não encontrado no motor.</div>`;
    const f = ui.arForm || (ui.arForm = { reimburseEnergy: a.config.reimburseEnergy, payee: a.config.payee, payeeEmail: a.config.payeeEmail || "", dueDay: a.config.dueDay, splitAtSourceFrom: a.config.splitAtSourceFrom || "", showSessions: !!a.config.showSessions, showAvgTime: !!a.config.showAvgTime, showClients: !!a.config.showClients, showOccTime: !!a.config.showOccTime, showOccupancy: !!a.config.showOccupancy, showPeak: !!a.config.showPeak, showNewClients: !!a.config.showNewClients, showDaily: !!a.config.showDaily, energyByHost: !!a.config.energyByHost });
    const can = canWrite(w) && !busy ? "" : "disabled";
    const today = new Date().toISOString().slice(0, 10);
    const dirty = f.reimburseEnergy !== a.config.reimburseEnergy || f.payee !== a.config.payee || (f.payeeEmail || "") !== (a.config.payeeEmail || "") || Number(f.dueDay) !== Number(a.config.dueDay) || (f.splitAtSourceFrom || "") !== (a.config.splitAtSourceFrom || "") || AR_SHOW.some(([k]) => !!f[k] !== !!a.config[k]) || !!f.energyByHost !== !!a.config.energyByHost || !a.config.configured;
    const st = s => `<span class="badge ${s === "pago" || s === "na origem (Spott)" ? "ok" : s === "vencido" ? "bad" : s === "sem repasse" ? "neutral" : "warn"}">${esc(s)}</span>`;
    return `
      <div class="toolbar">${embedded ? `<strong style="font-size:12.5px">Repasse ao dono do local</strong>` : `<select class="select" id="pmArCharger" style="min-width:280px">${list.map(c => `<option value="${esc(c.key)}" ${c.key === ui.arCharger ? "selected" : ""}>${esc(c.station)} · ${esc(c.workName)}</option>`).join("")}</select>`}
        <span class="spacer"></span><button class="btn" id="pmArReport" type="button">Prestação de contas (relatório)</button></div>
      <div class="split" style="margin-bottom:14px">
        <section class="section" style="margin:0"><div class="section-head"><div><p class="kicker">Regra do repasse</p><h2>${esc(a.station)}</h2>
            <p>Todo mês o dono do local recebe a participação da área sobre o faturamento bruto${f.reimburseEnergy ? " e o reembolso da energia: kWh vendidos × tarifa do mês" : ""}. O percentual de cada competência fica em ${embedded ? "Contrato e splits" : "\"Por carregador\""} e a tarifa em Energia.</p></div></div>
          <div class="grid g2" style="gap:8px">
            ${field("Quem recebe", `<input class="select" data-ar="payee" value="${esc(f.payee || "")}" style="width:100%">`)}
            ${field("Dia do vencimento (mês seguinte)", `<input class="select" type="number" min="1" max="28" data-ar="dueDay" value="${esc(f.dueDay)}" style="width:100%">`)}
            ${field("E-mail de quem recebe (acesso à prestação de contas)", `<input class="select" type="email" data-ar="payeeEmail" value="${esc(f.payeeEmail || "")}" placeholder="opcional" style="width:100%">`)}
          </div>
          <label style="display:flex;gap:8px;align-items:center;margin-top:10px;font-size:12.5px"><input type="checkbox" data-ar="reimburseEnergy" ${f.reimburseEnergy ? "checked" : ""}> Reembolsar a energia ao dono do local (o ponto ainda usa o padrão/energia do local)</label>
          <p class="source-line">Quando o ponto tiver padrão próprio, desmarque: a energia passa a vir das Faturas de energia e o repasse fica só com a participação.</p>
          <div style="display:flex;gap:8px;align-items:flex-end;flex-wrap:wrap;margin-top:8px">${field("Split na origem a partir de (a Spott paga a área direto ao local)", `<input class="select" type="month" data-ar="splitAtSourceFrom" value="${esc(f.splitAtSourceFrom || "")}" style="width:190px">`)}
            ${f.splitAtSourceFrom ? `<button class="btn ghost" type="button" data-ar-split-clear>Tirar</button>` : ""}</div>
          <div style="margin-top:10px;font-size:12.5px"><strong>Mostrar na prestação de contas (relatório da área):</strong>
            <div style="display:flex;gap:6px 16px;flex-wrap:wrap;margin-top:6px">${AR_SHOW.map(([k, label]) => `<label style="display:flex;gap:6px;align-items:center"><input type="checkbox" data-ar="${k}" ${f[k] ? "checked" : ""}> ${label}</label>`).join("")}</div></div>
          <label style="display:flex;gap:8px;align-items:center;margin-top:6px;font-size:12.5px"><input type="checkbox" data-ar="energyByHost" ${f.energyByHost ? "checked" : ""}> Energia 100% paga pelo local (sem custo de energia para a UBY; o fechamento não cobra fatura)</label>
          <p class="source-line">Split na origem: a Spott deposita a parte do local direto na conta dele. A área continua no resultado do carregador, mas não vira conta a pagar da UBY e não entra na base do imposto (a UBY só recolhe sobre o que de fato recebe). Antes do split, a área entra na conta da UBY, paga imposto junto e é repassada no dia escolhido do mês seguinte.</p>
          <button class="btn primary" id="pmArSave" type="button" style="margin-top:8px" ${dirty ? can : "disabled"}>${a.config.configured ? "Salvar regra" : "Ativar repasse deste carregador"}</button>
        </section>
        <section class="section" style="margin:0"><div class="section-head"><div><p class="kicker">Acumulado</p><h2>Do início da operação até hoje</h2></div></div>
          <div class="grid g2">${kpi("Faturamento", fmt.brl(a.totals.revenue), `${fmt.kwh(a.totals.energy)} vendidos`)}${kpi("Total para a área", fmt.brl(a.totals.total), `pago ${fmt.brl(a.totals.paid)}`, "", "lead")}
            ${kpi("Energia reembolsada", fmt.brl(a.totals.reimbursement), a.config.reimburseEnergy ? "kWh vendidos × tarifa" : "não reembolsa")}${kpi("Participação da área", fmt.brl(a.totals.area), "sobre o faturamento bruto")}</div>
        </section>
      </div>
      ${a.config.reimburseEnergy && !embedded ? postoInvoiceBox(a, workId, station, can) : ""}
      <section class="section"><div class="section-head"><div><p class="kicker">Por competência</p><h2>Repasses ao local</h2><p>${a.config.configured ? `Vence no dia ${a.config.dueDay} do mês seguinte e aparece em Contas a pagar.` : "Ative o repasse acima para ele aparecer em Contas a pagar."}</p></div></div>
        <div class="table-wrap"><table><thead><tr><th>Competência</th><th class="num">Faturamento</th><th class="num">kWh vendidos</th><th class="num">Tarifa</th><th class="num">Reembolso energia</th><th class="num">% área</th><th class="num">Participação</th><th class="num">Total ao local</th><th>Vencimento</th><th>Situação</th><th></th></tr></thead>
          <tbody>${a.months.slice().reverse().map(m => `<tr><td><strong>${esc(m.label)}</strong><small>${fmt.date(m.periodStart)} a ${fmt.date(m.periodEnd)}</small></td>
            <td class="num">${fmt.brl(m.revenue)}</td><td class="num">${fmt.kwh(m.energy)}</td><td class="num">${m.reimbursement ? `${fmt.brl(m.rate)}/kWh` : "—"}</td><td class="num">${m.reimbursement ? fmt.brl(m.reimbursement) : "—"}</td>
            <td class="num">${fmt.pct1(m.areaPct)}</td><td class="num">${fmt.brl(m.area)}</td><td class="num"><strong>${fmt.brl(m.total)}</strong>${m.receivedByUby ? `<small>recebido inteiro pela UBY · parte do local ${fmt.brl(m.computedTotal)} − imposto ${String(m.withheldTaxPct).replace(".", ",")}% ${fmt.brl(m.withheldTax)}</small>` : m.adjusted ? `<small>ajustado · calculado ${fmt.brl(m.computedTotal)}${m.adjustNote ? ` · ${esc(m.adjustNote)}` : ""}</small>` : ""}${m.carryIn ? `<small>inclui diferença de ${esc(m.carryFromLabel)}: ${fmt.brl(m.carryIn)}</small>` : ""}${m.paidAmount !== null && m.paidDiff ? `<small>devido ${fmt.brl(m.dueAmount)} · diferença ${fmt.brl(m.paidDiff)} ${m.paidDiffMode === "next" ? "levada ao mês seguinte" : "zerada"}</small>` : ""}</td><td>${fmt.date(m.due + "T12:00:00")}</td>
            <td>${st(m.status)}${m.paidAt ? `<small>em ${fmt.date(m.paidAt + "T12:00:00")}</small>` : ""}</td>
            <td style="white-space:nowrap">${m.atSource ? `<small>paga pela Spott na origem</small> ` : a.config.configured ? (m.paidAt ? `<button class="btn ghost" data-ar-unpay="${esc(m.key)}" type="button" ${can}>Desfazer</button>` : `${m.total > 0 ? `<button class="btn primary" data-ar-pay-open="${esc(m.key)}" type="button" ${can}>Marcar pago</button> ` : ""}<button class="btn ghost" data-ar-adj="${esc(m.key)}" type="button" ${can}>Ajustar valor</button>`) : ""}
              <button class="btn ghost" data-ar-rep="${esc(m.key)}" type="button">Relatório</button></td></tr>
            ${ui.arPay === m.key && !m.paidAt ? `<tr><td colspan="11"><div style="display:flex;gap:8px;align-items:flex-end;flex-wrap:wrap">
              ${field("Pago em", `<input class="select" type="date" data-ar-date="${esc(m.key)}" value="${today}" style="width:150px">`)}
              ${field(`Valor pago (devido ${fmt.brl(m.dueAmount)})`, `<input class="select" type="number" step="0.01" data-ar-pay-amount data-due="${esc(m.dueAmount.toFixed(2))}" value="${esc(m.dueAmount.toFixed(2))}" style="width:160px">`)}
              ${field("Se o valor pago for diferente do devido", `<select class="select" data-ar-pay-diff style="width:260px"><option value="next">Levar a diferença para o mês seguinte</option><option value="drop">Zerar a diferença</option></select>`)}
              <button class="btn primary" data-ar-pay="${esc(m.key)}" type="button" ${can}>Confirmar pagamento</button>
              <button class="btn ghost" data-ar-pay-cancel type="button">Cancelar</button></div></td></tr>` : ""}
            ${ui.arAdjust === m.key ? `<tr><td colspan="11"><div style="display:flex;gap:8px;align-items:flex-end;flex-wrap:wrap">
              ${field(`Valor final a repassar em ${m.label} (R$)`, `<input class="select" type="number" step="0.01" data-ar-adj-total value="${esc(m.own.toFixed(2))}" style="width:160px">`)}
              ${field("Motivo do ajuste", `<input class="select" data-ar-adj-note value="${esc(m.adjustNote)}" placeholder="ex.: desconto combinado, arredondamento" style="width:300px">`)}
              <button class="btn primary" data-ar-adj-save="${esc(m.key)}" type="button" ${can}>Salvar ajuste</button>
              ${m.adjusted ? `<button class="btn ghost" data-ar-adj-clear="${esc(m.key)}" type="button" ${can}>Voltar ao calculado (${fmt.brl(m.computedTotal)})</button>` : ""}
              <button class="btn ghost" data-ar-adj-cancel type="button">Cancelar</button></div></td></tr>` : ""}`).join("") || `<tr><td colspan="11" class="empty">Sem competências com operação.</td></tr>`}</tbody></table></div>
        ${a.config.configured ? "" : `<div class="note" style="margin-top:10px">Para marcar pago ou ajustar o valor, clique primeiro em <strong>Ativar repasse deste carregador</strong> na regra acima.</div>`}
      </section>`;
  }

  // ---------- fechamentos: aprovar (congela os números), pagar, reabrir ----------
  const nz = v => Number(v || 0);
  function closingSnapshot(inv, idx) {
    const m = inv.months[idx];
    return {
      engine: "v2", savedAt: new Date().toISOString(),
      taxBase: nz(m.taxBase), taxes: nz(m.taxes), preTax: nz(m.preTax), result: nz(m.result), carryIn: nz(m.carryIn),
      distributable: nz(m.distributable), legalReserve: nz(m.legalReserve), expansionReserve: nz(m.expansionReserve),
      investorPool: nz(m.investorPool), eligibleQuotas: nz(m.eligibleQuotas), perQuota: nz(m.perQuota), founderPct: nz(m.founderPct), founderPool: nz(m.founderPool), developerFee: nz(m.developerFee),
      investors: inv.investors.filter(i => i.eligibleFrom <= m.key || Number(i.allocations[idx]) > 0).map(i => ({ name: i.name, quotas: nz(i.quotas), founder: !!i.founder, newQuota: !!i.newQuota, value: Math.round(nz(i.allocations[idx]) * 100) / 100 }))
    };
  }
  function closingDiff(inv, idx) {
    const m = inv.months[idx], snap = m.snapshot;
    if (!snap) return [];
    const out = [];
    [["result", "resultado"], ["taxes", "impostos"], ["investorPool", "pool dos cotistas"], ["perQuota", "valor por cota"]].forEach(([k, l]) => {
      if (Math.abs(nz(snap[k]) - nz(m[k])) > 0.009) out.push(`${l}: aprovado ${fmt.brl(snap[k])} · agora ${fmt.brl(m[k])}`);
    });
    const live = new Map(inv.investors.map(i => [i.name, nz(i.allocations[idx])]));
    (snap.investors || []).forEach(i => { if (Math.abs(nz(i.value) - nz(live.get(i.name))) > 0.009) out.push(`${i.name}: aprovado ${fmt.brl(i.value)} · agora ${fmt.brl(live.get(i.name))}`); });
    return out;
  }
  function closingsTab(w, embedded = false) {
    let inv;
    try { inv = UBY.data("investorDistribution"); } catch (_) { return `<div class="note">Atualizando os números… abra a aba de novo em alguns segundos.</div>`; }
    const can = canWrite(w) && !busy ? "" : "disabled";
    const today = new Date().toISOString().slice(0, 10);
    const badge = s => `<span class="badge ${s === "pago" ? "ok" : s === "aprovado" ? "dc" : "neutral"}">${esc(s)}</span>`;
    return `
      ${embedded ? '<div style="margin-bottom:18px">' : `<section class="section"><div class="section-head"><div><p class="kicker">Governança</p><h2>Fechamentos da distribuição</h2>
          <p>Aprovar uma competência congela os números daquele mês (resultado, impostos, reservas, pool e o repasse de cada cotista). Se a base mudar depois — planilha nova, parâmetro, custo —, a tela mostra a diferença entre o aprovado e o atual. Depois do pagamento, marque como pago com a data.</p></div></div>`}
        <div class="table-wrap"><table><thead><tr><th>Competência</th><th class="num">Resultado</th><th class="num">Impostos</th><th class="num">Pool cotistas</th><th class="num">Por cota</th><th>Situação</th><th>Aprovação</th><th>Documentos publicados</th><th></th></tr></thead>
          <tbody>${inv.months.map((m, idx) => { const diff = closingDiff(inv, idx); return `<tr${embedded && m.key === ui.ckMonth ? ' class="pm-cur"' : ""}>
            <td>${embedded && m.key !== ui.ckMonth ? `<a class="edit-link" href="#/parametros/fechamento/-/sec:falta/${esc(m.key)}" title="Ver o que falta para fechar este mês"><strong>${esc(m.label)}</strong></a>` : `<strong>${esc(m.label)}</strong>`}</td><td class="num">${fmt.brl(m.result)}</td><td class="num">${m.taxes ? fmt.brl(m.taxes) : `<span class="badge warn">sem imposto</span>`}</td>
            <td class="num">${fmt.brl(m.investorPool)}</td><td class="num">${fmt.brl(m.perQuota)}</td><td>${badge(m.status)}</td>
            <td style="white-space:normal;min-width:220px">${m.approvedAt ? `<small>aprovado ${fmt.dt(m.approvedAt)}${m.approvedBy ? ` por ${esc(m.approvedBy)}` : ""}${m.paidAt ? ` · pago em ${fmt.date(m.paidAt + "T12:00:00")}` : ""}</small>` : "<small>—</small>"}
              ${diff.length ? `<div class="note" style="margin-top:6px;border-color:var(--uby-red)"><strong>Mudou depois da aprovação</strong><br>${diff.map(esc).join("<br>")}</div>` : ""}</td>
            <td style="white-space:normal;min-width:170px">${docsCell(m.key)}</td>
            <td class="pm-actions">
              <button class="btn ghost" data-close-report="${esc(m.key)}" type="button">Relatório</button>
              ${m.status !== "pendente" ? `<button class="btn" data-publish="${esc(m.key)}" type="button" ${can}>${(ui.docs || []).some(d => d.competencia === m.key && d.tipo === "fechamento" && !d.revogado_em) ? "Publicar nova versão" : "Publicar documentos"}</button>` : ""}
              ${m.status === "pendente" ? `<button class="btn primary" data-close="${esc(m.key)}|approve" type="button" ${can}>Aprovar</button>` : ""}
              ${m.status === "aprovado" ? `<input class="select" type="date" data-paid-date="${esc(m.key)}" value="${today}" style="width:140px"> <button class="btn primary" data-close="${esc(m.key)}|pay" type="button" ${can}>Marcar pago</button>` : ""}
              ${m.status === "aprovado" && diff.length ? `<button class="btn" data-close="${esc(m.key)}|approve" type="button" ${can}>Aprovar números atuais</button>` : ""}
              ${m.status !== "pendente" ? `<button class="btn ghost" data-close="${esc(m.key)}|reopen" type="button" ${can}>Reabrir</button>` : ""}
            </td></tr>`; }).join("") || `<tr><td colspan="9" class="empty">Nenhuma competência de distribuição.</td></tr>`}</tbody></table></div>
        <p class="source-line">Cada competência é dividida só entre as cotas habilitadas no primeiro dia do mês. Aprove em ordem: o prejuízo de um mês é compensado nos seguintes.</p>
        <p class="source-line">Publicar documentos guarda de forma definitiva o relatório do fechamento, o extrato de cada cotista com e-mail cadastrado e a prestação de contas de cada área com e-mail. Cotistas e áreas com acesso veem só os próprios documentos. Um documento publicado não muda: se o mês for reaprovado, publique uma nova versão. ${ui.docsError ? `<strong>${esc(ui.docsError)}</strong>` : ""}</p>
      ${embedded ? "</div>" : "</section>"}`;
  }
  // Documentos já publicados por competência (lidos da tabela uby_documentos).
  function docsCell(mk) {
    if (ui.docsError) return "<small>—</small>";
    if (!ui.docs) return "<small>lendo…</small>";
    const list = ui.docs.filter(d => d.competencia === mk && !d.revogado_em);
    if (!list.length) return "<small>nenhum</small>";
    const lastV = Math.max(...list.filter(d => d.tipo === "fechamento").map(d => d.versao), 0);
    const who = list.filter(d => d.tipo !== "fechamento").map(d => d.destinatario_nome || d.destinatario_email);
    return `<span class="badge ok">fechamento${lastV ? ` v${lastV}` : ""}</span>${who.length ? `<small>${esc([...new Set(who)].join(", "))}</small>` : ""}`;
  }
  async function loadDocs(w) {
    try { ui.docs = await w.UBY_SUPABASE.listDocuments({ limit: 300 }); ui.docsError = ""; }
    catch (err) { ui.docs = []; ui.docsError = err.code === "UBY_NO_DOCS_TABLE" ? err.message : `Não consegui ler os documentos publicados (${err.message}).`; }
  }
  async function publishClosing(w, mk) {
    const inv = UBY.data("investorDistribution");
    const m = inv.months.find(x => x.key === mk);
    if (!m || m.status === "pendente") throw new Error("Aprove a competência antes de publicar.");
    // O documento publicado é definitivo: só sai se os números de agora forem os aprovados.
    const diff = closingDiff(inv, inv.months.indexOf(m));
    if (!m.snapshot || diff.length) throw new Error(`Os números de ${m.label} mudaram depois da aprovação (${diff.join("; ") || "aprovação sem números guardados"}). Reaprove a competência e publique de novo, para o documento sair igual ao aprovado.`);
    const label = m.label;
    const snap = m.snapshot || null;
    const published = [];
    await w.UBY_SUPABASE.publishDocument({ tipo: "fechamento", competencia: mk, titulo: `Fechamento ${label}`, html: UBY.reports.build("unificado", { month: mk }),
      dados: { status: m.status, approvedAt: m.approvedAt, approvedBy: m.approvedBy, paidAt: m.paidAt, snapshot: snap } });
    published.push("fechamento");
    const policy = w.loadNetworkDistribution();
    // Cota vinculada a carregador ainda sem operação não recebe, então também não tem extrato do mês.
    for (const i of w.applyInvestorOperationStart(policy.investors || []).filter(x => x.email && x.eligibleFrom <= mk)) {
      await w.UBY_SUPABASE.publishDocument({ tipo: "cotista", competencia: mk, titulo: `Extrato ${i.name} · ${label}`, destinatarioEmail: i.email, destinatarioNome: i.name,
        html: UBY.reports.build("cotista", { name: i.name }), dados: { quotas: i.quotas, value: (snap?.investors || []).find(x => x.name === i.name)?.value ?? null } });
      published.push(i.name);
    }
    for (const st of UBY.data("financeStations")) {
      const a = UBY.state.api.areaAccount(st.workId, st.station);
      if (!a?.config?.configured || !a.config.payeeEmail) continue;
      await w.UBY_SUPABASE.publishDocument({ tipo: "area", competencia: mk, titulo: `Prestação de contas ${a.station} · ${label}`, destinatarioEmail: a.config.payeeEmail, destinatarioNome: a.config.payee,
        html: UBY.reports.build("area", { workId: st.workId, station: st.station, month: mk }), dados: { station: a.station, workId: st.workId } });
      published.push(a.config.payee);
    }
    await loadDocs(w);
    return `${published.length} documento(s) publicado(s): ${published.join(", ")}`;
  }

  // Cotista: a partir da data do aporte e do valor investido, calcula cotas e o mês de entrada.
  const nextMonthKey = mk => { const [y, m] = mk.split("-").map(Number); const d = new Date(y, m, 1); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`; };
  function deriveInvestor(i, defaultQuota) {
    const quotaValue = Number(i.quotaValue) || Number(defaultQuota) || window.UBY_CONFIG.quotaValueDefault;
    const investedAt = /^\d{4}-\d{2}-\d{2}$/.test(String(i.investedAt || "")) ? i.investedAt : "";
    const eligibleFrom = investedAt ? (investedAt.slice(8) === "01" ? investedAt.slice(0, 7) : nextMonthKey(investedAt.slice(0, 7))) : (i.eligibleFrom || "");
    const investment = Number(i.investment) > 0 ? Math.round(Number(i.investment) * 100) / 100 : Math.round(Number(i.quotas || 0) * quotaValue * 100) / 100;
    const quotas = Math.round(investment / quotaValue * 10000) / 10000;
    return { ...i, quotaValue, investedAt, investment, quotas, eligibleFrom };
  }

  // Lista de cotistas por modo de recebimento: rodada 1 (investidores), rodada 1 (REBP) e cotas 11+, separados por tracejado.
  function quotaGroups(order, investors, feePct) {
    if (!investors.some(i => i.founder || i.newQuota)) return [{ keys: order }];
    const round1 = order.filter(k => !investors[k].founder && !investors[k].newQuota), founders = order.filter(k => investors[k].founder);
    const later = order.filter(k => investors[k].newQuota && !investors[k].founder);
    return [
      { head: true, title: "Rodada 1 · investidores", note: "valor cheio por cota" }, { keys: round1 },
      ...(founders.length ? [{ head: true, sep: true, title: "Rodada 1 · REBP", note: "cotas da REBP na rodada 1, valor cheio por cota" }, { keys: founders }] : []),
      ...(later.length ? [{ head: true, sep: true, title: "Cotas 11 em diante", note: `cada cota recebe ${fmt.pct1(100 - feePct)} do valor por cota; ${fmt.pct1(feePct)} vão para a taxa da desenvolvedora (REBP), mostrada à parte em Financeiro → Investidores` }, { keys: later }] : [])
    ];
  }

  function quotasTab(w) {
    const p = w.loadNetworkDistribution();
    const e = ui.policyEdits || (ui.policyEdits = JSON.parse(JSON.stringify({
      quotaValue: p.quotaValue || window.UBY_CONFIG.quotaValueDefault, distributionStartMonth: p.distributionStartMonth || window.UBY_CONFIG.distributionStartDefault, legalReservePct: p.legalReservePct, expansionReservePct: p.expansionReservePct,
      investorPct: p.investorPct, founderPct: p.founderPct ?? 20, totalQuotas: p.totalQuotas, soldQuotas: p.soldQuotas, roundLabel: p.roundLabel, taxRatePct: p.taxRatePct || 0, taxRateFrom: { ...(p.taxRateFrom || {}) }, taxByMonth: { ...(p.taxByMonth || {}) },
      investors: (p.investors || []).map(i => {
        const qv = Number(i.quotaValue) || Number(p.quotaValue) || window.UBY_CONFIG.quotaValueDefault;
        return { ...i, quotaValue: qv, investedAt: i.investedAt || (i.eligibleFrom ? `${i.eligibleFrom}-01` : ""), investment: Number(i.investment) || Math.round(Number(i.quotas || 0) * qv * 100) / 100 };
      })
    })));
    // Foto do que está gravado: qualquer diferença na tela é alteração ainda não salva (a data de um cotista
    // mudava só aqui, o relatório seguia com a data gravada e parecia que a mudança não tinha efeito).
    if (!ui.policyBase || ui.policyBase.ref !== e) ui.policyBase = { ref: e, json: JSON.stringify(e) };
    const unsaved = JSON.stringify(e) !== ui.policyBase.json;
    const unsavedNote = unsaved ? `<div class="note" style="margin:10px 0;border-color:var(--uby-red);background:var(--uby-red-soft);color:var(--uby-ink)"><strong>Alterações não salvas.</strong> Datas, valores e tipos alterados aqui só valem para relatórios, Financeiro e repasses depois de clicar em <strong>Salvar política e cotistas</strong>.</div>` : "";
    const inp = (k, label, type = "number", extra = "") => field(label, `<input class="select" data-pol="${k}" type="${type}" value="${esc(e[k] ?? "")}" ${extra} style="width:100%">`);
    const derived = w.applyInvestorOperationStart(e.investors.map(i => deriveInvestor(i, e.quotaValue)));
    // A ordem só é recalculada ao abrir/salvar: reordenar a cada edição fazia a linha "fugir" e o vínculo caía no cotista errado.
    if (!ui.rowOrder || ui.rowOrder.length !== e.investors.length) {
      ui.rowOrder = ui.rowOrder && e.investors.length === ui.rowOrder.length + 1
        ? [...ui.rowOrder, e.investors.length - 1]
        : e.investors.map((i, k) => k).sort((a, b) => w.compareInvestorsByStart(derived[a], derived[b]));
    }
    const firstEligible = derived.map(d => d.eligibleFrom).filter(m => m && m < "2099").sort()[0] || "";
    const startWarn = firstEligible && e.distributionStartMonth && e.distributionStartMonth > firstEligible
      ? `<div class="note" style="margin:10px 0;border-color:var(--uby-red)"><strong>Atenção:</strong> "Distribuição a partir de" está em ${esc(UBY.state.api?.monthName?.(e.distributionStartMonth) || e.distributionStartMonth)}, mas há cotas habilitadas desde ${esc(UBY.state.api?.monthName?.(firstEligible) || firstEligible)}. Os meses anteriores ao início da distribuição não aparecem no histórico nem na rentabilidade dos cotistas.</div>` : "";
    const stationNames = (w.getUbyChargerRows(w.getGeneralUnitData()) || []).filter(r => r.included).map(r => r.station || r.stationName || r.workName).filter(Boolean);
    const quotasSum = derived.reduce((s, i) => s + Number(i.quotas || 0), 0);
    const investedSum = derived.reduce((s, i) => s + Number(i.investment || 0), 0);
    const feePct = Number(e.founderPct ?? 20);
    const kindOf = i => i.founder ? "founder" : i.newQuota ? "new" : "round1";
    return `${unsavedNote}
      <section class="section"><div class="section-head"><div><p class="kicker">Política de distribuição</p><h2>Rodadas, valor da cota e fundo de reserva</h2><p>O valor padrão da cota vale para cotistas sem valor próprio. Cada cotista pode ter o valor da sua rodada (ex.: rodada 1 a R$ 80 mil, novas a R$ 100 mil). A distribuição por cota é igual para todas; o valor pago muda o investido, o retorno e o payback.</p></div></div>
        <div class="grid g4" style="gap:8px">
          ${inp("quotaValue", "Valor padrão da cota (R$)", "number", 'min="0" step="1000"')}${inp("distributionStartMonth", "Distribuição a partir de", "month")}
          ${inp("expansionReservePct", "Fundo de reserva (% do lucro líquido)", "number", 'min="0" max="100" step="0.1"')}
          ${inp("investorPct", "Parte dos cotistas após o fundo de reserva (%)", "number", 'min="0" max="100" step="0.1"')}${inp("totalQuotas", "Cotas da rodada atual", "number", 'min="1" step="1"')}
          ${inp("soldQuotas", "Cotas vendidas", "number", 'min="0" step="1"')}${inp("roundLabel", "Nome da rodada atual", "text")}
          ${inp("founderPct", "Taxa da desenvolvedora nas cotas 11+ (%)", "number", 'min="0" max="100" step="0.1"')}
        </div>
        <p class="meta" style="margin:10px 0 0">Rodada 1: 10 cotas (8 de investidores + 2 da REBP), todas recebendo o mesmo valor por cota. Da cota 11 em diante, cada cota fica com ${esc(fmt.pct1(100 - feePct))} do que recebe e ${esc(fmt.pct1(feePct))} vão para a REBP como taxa da desenvolvedora, mostrada à parte. Indique o tipo de cada cotista na coluna "Tipo da cota".</p>
      </section>
      ${startWarn}
      <section class="section"><div class="section-head"><div><p class="kicker">Impostos da UBY</p><h2>Impostos sobre o recebido</h2><p>Incidem sobre o que a UBY recebe no mês (faturamento dos ativos próprios menos a taxa das plataformas, P3 e a parte da área, mais royalties), não sobre o faturamento bruto, e saem do resultado antes do fundo de reserva e dos cotistas. Use o percentual e, quando a guia sair, lance o valor exato do mês — ele substitui o percentual naquela competência.</p></div></div>
        <div class="grid g4" style="gap:8px">${inp("taxRatePct", "Alíquota sobre o recebido pela UBY (%)", "number", 'min="0" max="100" step="0.01"')}</div>
        <p class="meta" style="margin:10px 0 6px">A alíquota sai do resultado de cada carregador próprio da UBY (e dos relatórios). Quando ela mudar, cadastre a nova "a partir de" um mês: os meses anteriores continuam com a antiga.</p>
        <div class="table-wrap"><table><thead><tr><th>A partir de</th><th class="num">Nova alíquota (%)</th><th></th></tr></thead><tbody>
          ${Object.keys(e.taxRateFrom || {}).sort().map(k => `<tr><td>${esc(UBY.state.api?.monthName?.(k) || k)}</td><td class="num"><input class="select" type="number" min="0" max="100" step="0.01" data-tax-from="${esc(k)}" value="${esc(e.taxRateFrom[k])}" style="width:120px"></td><td><button class="btn" type="button" data-tax-from-del="${esc(k)}">Remover</button></td></tr>`).join("")}
          <tr><td><input class="select" type="month" id="pmTaxFromMonth"></td><td class="num"><input class="select" type="number" min="0" max="100" step="0.01" id="pmTaxFromPct" placeholder="%" style="width:120px"></td><td><button class="btn" type="button" id="pmTaxFromAdd">＋ Adicionar mudança</button></td></tr>
        </tbody></table></div>
        <div class="table-wrap" style="margin-top:10px"><table><thead><tr><th>Competência</th><th class="num">Valor exato do imposto (R$)</th><th>Uso</th></tr></thead>
          <tbody>${(UBY.state.months || []).slice().reverse().map(mk => { const v = e.taxByMonth[mk]; return `<tr><td>${esc(UBY.state.api?.monthName?.(mk) || mk)}</td><td class="num"><input class="select" type="number" min="0" step="0.01" data-tax-month="${esc(mk)}" value="${v === undefined ? "" : esc(v)}" placeholder="usar ${esc(e.taxRatePct || 0)}%" style="width:150px"></td><td><small>${v === undefined ? `alíquota de ${esc(e.taxRatePct || 0)}%` : "valor lançado"}</small></td></tr>`; }).join("")}</tbody></table></div>
      </section>
      <section class="section"><div class="section-head"><div><p class="kicker">Cotistas</p><h2>Cotistas: data do aporte e valor investido</h2><p>Informe só a data do aporte e o valor investido. A plataforma calcula as cotas (valor ÷ valor da cota da rodada, fixado na entrada do cotista) e o mês em que ele passa a participar: aporte no dia 1º entra no próprio mês; em qualquer outro dia, entra no mês seguinte. Se a cota for vinculada a um carregador, o dividendo só começa depois do início da operação dele (vale o mês mais tardio entre o aporte e o mês em que o carregador entrou em operação); o vínculo não rateia faturamento, só define a data. ${fmt.n1(quotasSum)} cota(s) · ${fmt.brl(investedSum)} investidos${derived.some(i => i.founder) ? ` · ${fmt.n1(derived.filter(i => i.newQuota && !i.founder).reduce((s, i) => s + Number(i.quotas || 0), 0))} cota(s) 11+ com taxa de ${esc(fmt.pct1(feePct))}` : ""}.</p></div>
          <button class="btn" id="pmInvAdd" type="button" style="white-space:nowrap;flex:none">＋ Cotista</button></div>
        ${e.investors.some(i => i.newQuota) && !e.investors.some(i => i.founder) ? `<div class="note" style="margin:0 0 10px">Para mostrar as 2 cotas da REBP na rodada 1 em bloco separado, escolha "Rodada 1 · REBP (fundadora)" na linha delas. A taxa da desenvolvedora não depende dessa marcação.</div>` : ""}
        <datalist id="pmStationList">${stationNames.map(n => `<option value="${esc(n)}"></option>`).join("")}</datalist>
        <div class="table-wrap"><table><thead><tr><th>Cotista</th><th>E-mail (acesso aos extratos)</th><th>Data do aporte</th><th class="num">Valor investido (R$)</th><th class="num">Valor da cota</th><th class="num">Cotas</th><th>Tipo da cota</th><th>Carregador vinculado</th><th>Participa a partir de</th><th>Situação</th><th></th></tr></thead>
          <tbody>${quotaGroups(ui.rowOrder, e.investors, feePct).map(g => g.head ? `<tr><td colspan="11" style="${g.sep ? "border-top:2px dashed var(--uby-muted);" : ""}padding-top:${g.sep ? 14 : 6}px"><strong style="font-size:12px;letter-spacing:.04em;text-transform:uppercase">${esc(g.title)}</strong> <small style="display:inline;margin-left:6px">${esc(g.note)}</small></td></tr>` : g.keys.map(k => { const i = e.investors[k], d = derived[k]; return `<tr>
            <td><input class="select" data-inv="${k}|name" value="${esc(i.name)}" title="${esc(i.name)}" style="width:100%;min-width:170px"></td>
            <td><input class="select" type="email" data-inv="${k}|email" value="${esc(i.email || "")}" placeholder="opcional" style="width:100%;min-width:170px"></td>
            <td><input class="select" type="date" data-inv="${k}|investedAt" value="${esc(i.investedAt || "")}"></td>
            <td class="num"><input class="select" type="number" min="0" step="0.01" data-inv="${k}|investment" value="${esc(i.investment || "")}" style="width:140px"></td>
            <td class="num"><input class="select" type="number" min="0" step="1000" data-inv="${k}|quotaValue" value="${esc(d.quotaValue)}" style="width:120px"><small>${Number(i.quotaValue) > 0 ? "desta cota" : "padrão da rodada"}</small></td>
            <td class="num"><strong>${fmt.n1(d.quotas)}</strong></td>
            <td><select class="select" data-inv="${k}|kind">${[["round1", "Rodada 1 · investidor"], ["founder", "Rodada 1 · REBP (fundadora)"], ["new", `Cota 11+ (${fmt.pct1(feePct)} p/ desenvolvedora)`]].map(([v, l]) => `<option value="${v}" ${kindOf(i) === v ? "selected" : ""}>${esc(l)}</option>`).join("")}</select></td>
            <td><input class="select" list="pmStationList" data-inv="${k}|linkedStation" value="${esc(i.linkedStation || "")}" placeholder="sem vínculo" style="width:190px"></td>
            <td>${d.waitingOperation ? `<strong>aguardando operação</strong><small>${esc(d.linkedStation)} ainda não iniciou</small>` : `<strong>${esc(d.eligibleFrom ? (UBY.state.api?.monthName?.(d.eligibleFrom) || d.eligibleFrom) : "—")}</strong>${d.operationFrom && d.operationFrom > d.baseEligibleFrom ? `<small>aguarda o início da operação (aporte: ${esc(UBY.state.api?.monthName?.(d.baseEligibleFrom) || d.baseEligibleFrom)})</small>` : (d.investedAt && d.investedAt.slice(8) !== "01" ? "<small>aporte após o dia 1º</small>" : "")}`}</td>
            <td><select class="select" data-inv="${k}|status">${["pendente", "aprovado", "pago"].map(s => `<option ${i.status === s ? "selected" : ""}>${s}</option>`).join("")}</select></td>
            <td><button class="btn ghost" data-inv-del="${k}" type="button">✕</button></td></tr>`; }).join("")).join("") || `<tr><td colspan="11" class="empty">Nenhum cotista.</td></tr>`}</tbody></table></div>
        ${unsavedNote}
        <div style="display:flex;gap:8px;margin-top:12px"><button class="btn primary" id="pmPolSave" type="button" ${canWrite(w) && !busy ? "" : "disabled"}>Salvar política e cotistas${unsaved ? " ●" : ""}</button><button class="btn" id="pmPolReset" type="button">Descartar</button></div>
      </section>`;
  }

  // ---------- fechamento do mês (uma página só) ----------
  // Usuário (14/10/2026): fechamento aparecia em três lugares. Aqui, em ordem: o que falta → conferência
  // dos recebidos (UBY e P3 × o que caiu de fato) → aprovar e publicar → documentos publicados.
  // A Spott paga a competência M por volta do dia 10 de M+1, já sem os 8% e sem o split da P3: o
  // "recebido pela UBY" de M é conferido com as entradas da Spott no extrato de M+1. O split da P3 não
  // passa pela conta da UBY: o valor que a P3 recebeu é informado aqui (fica no extrato, em "received").
  function receivedRows(bank) {
    const api = UBY.state.api;
    const B = window.UBY_BANK;
    const tx = bank?.transactions || [];
    const infl = B && tx.length ? B.inflows(tx, bank.links || {}) : {};
    const lastTx = tx.map(t => t.date).sort().at(-1) || "";
    const rec = bank?.received || {};
    const dres = (UBY.state.months || []).map(mk => { let d = null; try { d = UBY.data("finance", mk).dre; } catch (_) {} return [mk, d]; });
    // Entradas previstas da Raio de todas as competências, recarga a recarga: a do fim do mês cai no mês seguinte.
    const payouts = dres.flatMap(([, d]) => (d && d.raioPayouts) || []);
    const byPayDay = dres.some(([, d]) => Array.isArray(d?.raioPayouts));
    const r2 = v => Math.round(v * 100) / 100;
    return dres.map(([mk, d]) => {
      if (!d) return null;
      const nx = nextMonthKey(mk);
      // Repasse da Spott previsto pelo motor (recargas da Spott − plataforma − gestão P3 − área paga na origem
      // + royalty dos carregadores de terceiros). Sem as recargas da Raio nem outras receitas, que não vêm da Spott.
      const uby = Math.round((d.toUby ? d.toUby.spott : d.networkRevenue - d.platform - d.management - (d.areaAtSource || 0) + d.royalties) * 100) / 100;
      // Raio: paga por operação (Pix no dia seguinte; Stripe 2 dias úteis depois). O extrato é por data de entrada,
      // então o mês M compara o que entrou de 01/M a 31/M com as recargas (de qualquer competência) previstas para
      // cair nesses dias, só até o último dia com extrato; o que ainda vai cair aparece à parte ("a cair").
      // Usuário (10/12/2026): a venda de 28–30/11 que entrou em 02/12 acusava diferença em dez.
      const monthEnd = new Date(Date.parse(`${nx}-01T12:00:00Z`) - 864e5).toISOString().slice(0, 10);
      const rFrom = byPayDay ? `${mk}-01` : `${mk}-02`, rTo = byPayDay ? monthEnd : `${nx}-01`;
      const upTo = lastTx && lastTx < rTo ? lastTx : rTo;
      const due = payouts.filter(p => p.pay >= rFrom && p.pay <= rTo);
      const dueNow = due.filter(p => p.pay <= upTo);
      const raio = byPayDay ? r2(dueNow.reduce((a, p) => a + p.amount, 0)) : r2(d.toUby?.raio || 0);
      const raioPending = byPayDay ? r2(due.filter(p => p.pay > upTo).reduce((a, p) => a + p.amount, 0)) : 0;
      const saleDays = dueNow.map(p => p.day).sort();
      const raioList = B && tx.length ? B.inflowList(tx, bank.links || {}).filter(t => t.source === "Raio" && t.date >= rFrom && t.date <= rTo) : [];
      const raioGot = raioList.length ? Math.round(raioList.reduce((a, t) => a + t.amount, 0) * 100) / 100 : null;
      const raioCovered = lastTx >= rTo;
      const p3 = Math.round((d.management + (d.partnerManagement || 0)) * 100) / 100;
      const got = infl[nx]?.Spott;
      const covered = lastTx >= `${nx}-15`;
      const ubyGot = rec[mk]?.uby != null ? Number(rec[mk].uby) : got != null ? got : null;
      const p3Got = rec[mk]?.p3 != null ? Number(rec[mk].p3) : null;
      return { mk, nx, raio, raioGot, raioCount: raioList.length, raioFrom: rFrom, raioTo: rTo, raioCovered, raioByPayDay: byPayDay, raioUpTo: upTo,
        raioPending, raioSalesFrom: saleDays[0] || "", raioSalesTo: saleDays.at(-1) || "", raioDiff: raioGot == null ? null : Math.round((raioGot - raio) * 100) / 100,
        uby, p3, ubyGot, ubyManual: rec[mk]?.uby != null, covered, p3Got, p3At: rec[mk]?.p3At || "", note: rec[mk]?.note || "",
        ubyDiff: ubyGot == null ? null : Math.round((ubyGot - uby) * 100) / 100, p3Diff: p3Got == null ? null : Math.round((p3Got - p3) * 100) / 100 };
    }).filter(Boolean);
  }
  const TOL = 0.05;
  // Conferência vale de set/2026 em diante (usuário: "o que ficou para trás pode deixar"; jun–ago era Move/transição).
  const RCV_FROM = "2026-09";
  function receivedItems(rows, mk) {
    const r = rows.find(x => x.mk === mk);
    if (!r || mk < RCV_FROM) return [];
    const mName = m => UBY.state.api?.monthName?.(m) || m;
    const out = [];
    if (r.ubyGot == null) out.push({ cat: "Recebidos", status: r.covered ? "bad" : "warn", title: r.covered ? `Repasse da Spott de ${mName(mk)} não achado no extrato` : `Repasse da Spott de ${mName(mk)} ainda não conferido`, detail: r.covered ? `Previsto ${fmt.brl(r.uby)} em ${mName(r.nx)}; nenhuma entrada da Spott nesse mês.` : `Previsto ${fmt.brl(r.uby)} por volta de 10/${r.nx.slice(5)}. Anexe o extrato de ${mName(r.nx)}.`, href: "#/parametros/pagamentos", action: r.covered ? "Ver extrato" : "Anexar extrato" });
    else if (Math.abs(r.ubyDiff) > TOL) out.push({ cat: "Recebidos", status: "bad", title: `Recebido pela UBY não bate: diferença de ${fmt.brl(r.ubyDiff)}`, detail: `Plataforma ${fmt.brl(r.uby)} × ${r.ubyManual ? "informado" : "extrato"} ${fmt.brl(r.ubyGot)}. Confira recargas, ajustes de fechamento da Spott e o split.`, href: "#fc-recebidos", action: "Conferir" });
    if (r.raio > TOL || r.raioGot != null) {
      if (r.raioGot == null) out.push({ cat: "Recebidos", status: r.raioCovered ? "bad" : "warn", title: r.raioCovered ? `Raio de ${mName(mk)} não achada no extrato` : `Raio de ${mName(mk)} ainda não conferida`, detail: `Previsto pela plataforma ${fmt.brl(r.raio)} entre ${fmtDay(r.raioFrom)} e ${fmtDay(r.raioTo)}.${r.raioCovered ? "" : " Anexe os extratos do Inter e do Mercado Pago do período."}`, href: "#/parametros/pagamentos", action: "Ver extrato" });
      else if (Math.abs(r.raioDiff) > TOL) out.push({ cat: "Recebidos", status: r.raioCovered ? "bad" : "warn", title: `Recebido da Raio não bate: diferença de ${fmt.brl(r.raioDiff)}`, detail: `Plataforma ${fmt.brl(r.raio)} × extrato ${fmt.brl(r.raioGot)} (${r.raioCount} entrada(s) de ${fmtDay(r.raioFrom)} a ${fmtDay(r.raioTo)}). Confira as recargas da Raio importadas, a taxa e o split.`, href: "#/parametros/pagamentos", action: "Conferir" });
    }
    if (r.p3Got == null) out.push({ cat: "Recebidos", status: "warn", title: `Quanto a P3 recebeu em ${mName(mk)} não foi informado`, detail: `Previsto pela plataforma: ${fmt.brl(r.p3)}.`, href: "#fc-recebidos", action: "Informar" });
    else if (Math.abs(r.p3Diff) > TOL) out.push({ cat: "Recebidos", status: "bad", title: `Recebido pela P3 não bate: diferença de ${fmt.brl(r.p3Diff)}`, detail: `Plataforma ${fmt.brl(r.p3)} × informado ${fmt.brl(r.p3Got)}.`, href: "#fc-recebidos", action: "Conferir" });
    return out;
  }
  function closingPage(w, data) {
    const api = UBY.state.api;
    const months = (UBY.state.months || []).slice();
    if (!months.length || !api) return `<div class="note">Sem competências carregadas ainda. Abra esta aba de novo em alguns segundos.</div>`;
    if (!months.includes(ui.ckMonth)) ui.ckMonth = months.at(-1);
    const mk = ui.ckMonth;
    const mName = m => api.monthName?.(m) || m;
    const can = canWrite(w) && !busy ? "" : "disabled";
    const rows = receivedRows(data.bank);
    const cur = rows.find(r => r.mk === mk);
    const ck = checklistTab(receivedItems(rows, mk), true);
    let inv = null;
    try { inv = UBY.data("investorDistribution").months.find(x => x.key === mk) || null; } catch (_) {}
    // Passo a passo: o estado de cada etapa do mês escolhido, do que falta até a aprovação.
    const nextOf = m => { const [y, mo] = m.split("-").map(Number); return `${mo === 12 ? y + 1 : y}-${String(mo === 12 ? 1 : mo + 1).padStart(2, "0")}`; };
    const rcvOk = cur && cur.ubyGot != null && Math.abs(cur.ubyDiff) <= TOL, rcvBad = cur && cur.ubyGot != null && Math.abs(cur.ubyDiff) > TOL;
    const st3 = String(inv?.status || "");
    const steps = [
      ["falta", 1, "Conferir o que falta", ck.open ? (ck.bad ? "bad" : "warn") : "ok", ck.open ? `${fmt.int(ck.open)} pendência(s)${ck.bad ? ` · ${fmt.int(ck.bad)} para resolver` : " para conferir"}` : "tudo certo"],
      ["recebidos", 2, "Conferir os recebidos", mk < RCV_FROM ? "ok" : rcvOk ? (cur.p3Got == null ? "warn" : "ok") : rcvBad ? "bad" : "warn", mk < RCV_FROM ? "histórico, sem conferência" : !cur ? "sem dados do mês" : rcvBad ? `UBY com diferença de ${fmt.brl(cur.ubyDiff)}` : rcvOk ? (cur.p3Got == null ? "UBY bate · falta informar a P3" : "UBY e P3 conferidos") : "aguardando o extrato do mês seguinte"],
      ["aprovar", 3, "Aprovar e publicar", /pago/i.test(st3) ? "ok" : /aprovado/i.test(st3) ? "warn" : "todo", !inv ? "sem distribuição neste mês" : /pago/i.test(st3) ? "aprovado e pago" : /aprovado/i.test(st3) ? "aprovado · falta marcar como pago" : ck.open ? "depois de resolver a lista" : "pronto para aprovar"]
    ];
    const head = (id, kicker, title, sub, extra = "") => `<div class="cc-head" id="fc-${id}" data-focus="sec:${id}"><div><p class="kicker">${kicker}</p><h2>${title}</h2>${sub ? `<p>${sub}</p>` : ""}</div>${extra}</div>`;
    const okBadge = (diff, got, m) => m < RCV_FROM ? `<span class="badge neutral">histórico</span>` : got == null ? `<span class="badge neutral">a conferir</span>` : Math.abs(diff) <= TOL ? `<span class="badge ok">bate</span>${diff ? `<small>${fmt.brl(diff)} (arredondamento)</small>` : ""}` : `<span class="badge bad">${fmt.brl(diff)}</span>`;
    const recTable = rows.slice().reverse().map(r => `<tr class="${r.mk === mk ? "on" : ""}" ${r.mk === mk ? 'style="background:var(--uby-green-soft)"' : ""}>
        <td>${r.mk === mk || !months.includes(r.mk) ? `<strong>${esc(mName(r.mk))}</strong>` : `<a class="edit-link" href="#/parametros/fechamento/-/sec:recebidos/${esc(r.mk)}" title="Abrir o fechamento deste mês"><strong>${esc(mName(r.mk))}</strong></a>`}</td>
        <td class="num">${fmt.brl(r.uby)}</td>
        <td class="num">${r.ubyGot == null ? `<small>${r.covered ? "sem entrada da Spott" : `extrato de ${esc(mName(r.nx))} pendente`}</small>` : `${fmt.brl(r.ubyGot)}<small>${r.ubyManual ? "informado" : `extrato · ${esc(mName(r.nx))}`}</small>`}</td>
        <td>${okBadge(r.ubyDiff, r.ubyGot, r.mk)}</td>
        <td class="num">${fmt.brl(r.p3)}</td>
        <td class="num"><input class="select" type="number" step="0.01" min="0" data-rcv-p3="${esc(r.mk)}" value="${r.p3Got == null ? "" : esc(r.p3Got.toFixed(2))}" placeholder="informar" style="width:110px" ${can}>${r.p3At ? `<small>em ${fmt.date(r.p3At + "T12:00:00")}</small>` : ""}</td>
        <td>${okBadge(r.p3Diff, r.p3Got, r.mk)}</td></tr>`).join("");
    return `
      <div class="toolbar cc-bar"><label>Competência <select class="select" id="pmCkMonth">${months.slice().reverse().map(m => `<option value="${m}" ${m === mk ? "selected" : ""}>${esc(mName(m))}</option>`).join("")}</select></label>
        <span class="spacer"></span><small>Resolva de cima para baixo; a lista se atualiza depois de cada gravação</small></div>
      <div class="grid g4" style="margin-bottom:6px">
        ${kpi("Pendências", fmt.int(ck.open), ck.open ? `${fmt.int(ck.bad)} para resolver` : "pronto para aprovar", "", "lead")}
        ${kpi("Recebido pela UBY", cur ? fmt.brl(cur.uby) : "—", cur ? (cur.ubyGot == null ? "extrato a conferir" : Math.abs(cur.ubyDiff) <= TOL ? `bate com ${cur.ubyManual ? "o informado" : "o extrato"}` : `extrato ${fmt.brl(cur.ubyGot)} · diferença ${fmt.brl(cur.ubyDiff)}`) : "")}
        ${kpi("Recebido pela P3", cur ? fmt.brl(cur.p3) : "—", cur ? (cur.p3Got == null ? "informe quanto caiu" : Math.abs(cur.p3Diff) <= TOL ? "bate com o informado" : `informado ${fmt.brl(cur.p3Got)} · diferença ${fmt.brl(cur.p3Diff)}`) : "")}
        ${kpi("Fechamento", inv ? esc(inv.status) : "—", inv ? `pool ${fmt.brl(inv.investorPool)} · ${fmt.brl(inv.perQuota)} por cota` : "")}
      </div>
      <nav class="pm-steps" aria-label="Passo a passo do fechamento">${steps.map(([id, n, title, cls, txt]) => `<button type="button" class="pm-step ${cls}" data-jump="fc-${id}"><i>${cls === "ok" ? "✓" : n}</i><span><strong>${title}</strong><small>${esc(txt)}</small></span></button>`).join("")}</nav>
      <div class="pm-steps-links">${UBY.jump("#/arquivo", "Documentos publicados →")}${UBY.jump("#/financeiro", "Resultado do mês →")}${UBY.jump("#/parametros/pagamentos/-/sec:extrato/" + nextOf(mk), "Extrato de " + esc(mName(nextOf(mk))) + " →", "Onde a entrada da Spott deste mês aparece")}</div>
      ${head("falta", "1 · Conferir", `O que falta em ${esc(mName(mk))}`, "Recargas, energia, custos, impostos, pagamentos e recebidos. Cada item leva para onde se resolve.")}
      ${ck.html}
      ${head("recebidos", "2 · Recebidos", "O que a plataforma calcula × o que caiu", "UBY: faturamento − Spott − P3 + royalties, conferido com a entrada da Spott no extrato do mês seguinte. P3: gestão dos ativos UBY + gestão de parceiros, conferida com o valor que você informa.")}
      ${data.bankError ? `<div class="note">Não consegui ler o extrato: ${esc(data.bankError)}</div>` : ""}
      <div class="table-wrap"><table><thead><tr><th>Competência</th><th class="num">UBY · plataforma</th><th class="num">UBY · caiu</th><th>UBY</th><th class="num">P3 · plataforma</th><th class="num">P3 · recebeu</th><th>P3</th></tr></thead><tbody>${recTable}</tbody></table></div>
      <p class="source-line">A conferência vale de ${esc(mName(RCV_FROM))} em diante; os meses anteriores (Move e transição para a Spott) ficam como histórico, sem correção. Diferença de até ${fmt.brl(TOL)} é arredondamento. Valor da P3 é gravado ao sair do campo. Diferença no recebido da UBY? Se faltou algo nas planilhas da Spott, lance uma receita extra "Ajuste de fechamento Spott" (avulso) no carregador, em Por carregador › Receitas extras: ela entra como recarga, com a taxa da Spott e o split.</p>
      ${head("aprovar", "3 · Aprovar e publicar", "Fechamentos da distribuição", "Aprovar uma competência congela os números daquele mês (resultado, impostos, reservas, pool e o repasse de cada cotista). Se a base mudar depois — planilha nova, parâmetro, custo —, a tela mostra a diferença entre o aprovado e o atual. Depois do pagamento, marque como pago com a data.")}
      ${closingsTab(w, true)}`;
  }

  // ---------- lançar boleto (PDF/foto pelo "Compartilhar" do celular ou escolhido à mão) ----------
  // Cada arquivo é lido no aparelho (app/boleto-reader.js), a conta mais provável é sugerida (mesmo valor,
  // fornecedor ou vencimento) e você confere: anexa à conta que já existe ou cria uma conta avulsa no
  // carregador, com o arquivo guardado junto. Comprovante de pagamento já dá a baixa.
  const BQ_CACHE = "uby-nova-compartilhado";
  const BQ_TYPES = [["boleto", "Boleto"], ["fatura", "Fatura"], ["nota_fiscal", "Nota fiscal"], ["recibo", "Comprovante de pagamento"], ["contrato", "Contrato"], ["outro", "Outro"]];
  // Fornecedor do boleto → conta em que você anexou (ex.: "HUGO FERNANDO… TELECOM" é a internet VOXX).
  const bqAlias = { all: () => { try { return JSON.parse(localStorage.getItem("uby-boleto-fornecedor") || "{}"); } catch (_) { return {}; } },
    set: (sup, billId) => { if (!sup || !billId) return; try { const a = bqAlias.all(); a[normSt(sup)] = billId; localStorage.setItem("uby-boleto-fornecedor", JSON.stringify(a)); } catch (_) {} } };
  const bqLast = { get: () => { try { return localStorage.getItem("uby-boleto-destino") || ""; } catch (_) { return ""; } }, set: v => { try { localStorage.setItem("uby-boleto-destino", v); } catch (_) {} } };
  const bqNum = v => { let s = String(v ?? "").replace(/[R$\s]/g, ""); if (/,/.test(s)) s = s.replace(/\./g, "").replace(",", "."); const x = Number(s); return Number.isFinite(x) ? Math.round(x * 100) / 100 : 0; };
  const bqCat = t => { if (/receita federal|receitas federais/i.test(t)) return "Impostos"; const k = costKindOf(t); return ["Internet / dados", "Locação / aluguel", "Seguro", "Manutenção", "Outros custos", "Outros custos", "Licença / plataforma"][k] || "Outros custos"; };
  function bqTargets(w) {
    try { return schedTargets(w); } catch (_) { return []; }
  }
  // Contas candidatas: em aberto (ou pagas há pouco, para comprovante), pontuadas por valor, fornecedor e vencimento.
  function bqCandidates(x, bills) {
    const f = x.f, words = normSt(`${f.supplier} ${f.description}`).split(" ").filter(t => t.length >= 4), alias = bqAlias.all();
    const days = (a, b) => a && b ? Math.abs(new Date(`${String(a).slice(0, 10)}T12:00:00`) - new Date(`${String(b).slice(0, 10)}T12:00:00`)) / 86400000 : null;
    return bills.filter(b => b.amount > 0 && (!b.paid || f.paid)).map(b => {
      let s = 0, ties = 0;
      const val = Number(b.dueAmount ?? b.amount);
      if (f.value > 0 && (Math.abs(val - f.value) < 0.05 || Math.abs(b.amount - f.value) < 0.05)) { s += 4; ties++; }
      else if (f.value > 0 && Math.abs(val - f.value) / Math.max(val, 1) < 0.15) { s += 1; ties++; }
      const hay = normSt(`${b.name} ${b.supplier} ${b.category}`);
      if (words.some(t => hay.includes(t))) { s += 2; ties++; }
      const kb = costKindOf(`${b.name} ${b.category}`);
      if (kb >= 0 && kb === costKindOf(`${f.supplier} ${f.description} ${x.text || ""}`)) { s += 2; ties++; }
      if (alias[normSt(f.supplier)] && alias[normSt(f.supplier)] === (b.billId || b.costId)) { s += 4; ties++; }
      const dd = days(b.due, f.due || f.paidAt);
      if (dd !== null) s += dd <= 1 ? 3 : dd <= 10 ? 1 : dd > 45 ? -3 : 0;
      if (b.paid && !f.paid) s -= 5;
      // Boleto de energia: a fatura lançada em Energia é o lugar certo (não um pagamento programado igual).
      if (energyDoc(x) && b.kind === "energia") { s += 3; ties++; }
      return { b, s, ties };
    }).filter(c => c.ties && c.s >= 2).sort((a, b) => b.s - a.s).slice(0, 6);
  }
  const energyDoc = x => ENERGY_RE.test(`${x.f.supplier} ${x.f.description} ${x.shared || ""} ${String(x.text || "").slice(0, 3000)}`);
  // Fatura de energia já lançada com o mesmo valor (e vencimento próximo) do boleto: ela é a conta do boleto.
  const energyTwin = (x, bills) => {
    const f = x.f, ref = f.due || f.paidAt;
    if (!(f.value > 0) || !energyDoc(x)) return null;
    const near = b => !ref || !b.due || Math.abs(new Date(`${String(b.due).slice(0, 10)}T12:00:00`) - new Date(`${String(ref).slice(0, 10)}T12:00:00`)) / 86400000 <= 15;
    const hits = bills.filter(b => b.kind === "energia" && (!b.paid || f.paid) && near(b) && (Math.abs(Number(b.amount) - f.value) < 0.05 || Math.abs(Number(b.dueAmount ?? b.amount) - f.value) < 0.05));
    const wid = String(x.dest || "").startsWith("new:") ? x.dest.slice(4).split("::")[0] : "";
    return (wid && hits.find(b => String(b.workId) === wid)) || (hits.length === 1 ? hits[0] : null);
  };
  function bqGuessTarget(x, targets) {
    if (/receita federal/i.test(x.f.supplier)) return CENTRAL;
    const t = normSt(`${x.shared || ""} ${x.text || ""}`);
    const hit = targets.find(o => normSt(o.text).split(" ").filter(p => p.length >= 4 && !/recharge|shopping|posto|central/.test(p)).some(p => t.includes(p)));
    return hit?.value || (targets.some(o => o.value === bqLast.get()) ? bqLast.get() : "");
  }
  function boletoTab(w, data) {
    return `<section class="section"><div class="section-head"><div><p class="kicker">Contas a pagar</p><h2>Lançar boleto ou comprovante</h2>
        <p>No celular: no WhatsApp ou no e-mail, segure o arquivo → <strong>Compartilhar</strong> → <strong>UBY</strong> (com a plataforma instalada como app). Ou escolha os arquivos aqui. Nada é lançado sem você conferir.</p></div>
        <div style="flex:none"><label class="btn primary" for="bqFiles" style="white-space:nowrap">＋ Escolher arquivos</label><input id="bqFiles" type="file" accept="application/pdf,image/*" multiple hidden></div></div>
      <div id="bqList"><div class="note">Carregando…</div></div></section>`;
  }
  async function bqShared() {
    if (!("caches" in window)) return [];
    try {
      const c = await caches.open(BQ_CACHE), out = [];
      ui.bqTexts = [];
      for (const req of await c.keys()) {
        const r = await c.match(req); if (!r) continue;
        if (req.url.endsWith("/compartilhado/ultimo")) { try { ui.bqLastShare = await r.json(); } catch (_) {} continue; }
        if (r.headers.get("X-Somente-Texto")) { ui.bqTexts.push({ key: req.url, text: await r.text() }); continue; }
        const blob = await r.blob(), name = decodeURIComponent(r.headers.get("X-Nome") || "documento");
        out.push({ key: req.url, file: new File([blob], name, { type: blob.type || r.headers.get("Content-Type") || "" }), shared: decodeURIComponent(r.headers.get("X-Texto") || "") });
      }
      return out;
    } catch (_) { return []; }
  }
  const bqForget = async key => { if (key && "caches" in window) try { await (await caches.open(BQ_CACHE)).delete(key); } catch (_) {} };
  let bqSeq = 0;
  async function bqStart(target, w, data) {
    ui.bq = ui.bq || [];
    const add = items => items.forEach(it => {
      const x = { id: ++bqSeq, key: it.key || "", file: it.file, url: URL.createObjectURL(it.file), shared: it.shared || "", state: "lendo", note: "Lendo…", text: "",
        f: { kind: "boleto", value: 0, due: "", paid: false, paidAt: "", supplier: "", description: String(it.file.name || "Documento").replace(/\.[a-z0-9]+$/i, ""), line: "" }, dest: "" };
      ui.bq.push(x);
      window.UBY_BOLETO.read(it.file, msg => { x.note = msg; const el = target.querySelector(`[data-bq="${x.id}"] .bq-note`); if (el) el.textContent = msg; })
        .then(text => { x.text = text; x.f = window.UBY_BOLETO.interpret(`${it.shared || ""}\n${text}`, it.file.name); x.note = ""; })
        .catch(e => { x.note = `Não consegui ler (${e.message}). Preencha à mão.`; })
        .finally(() => { x.state = "pronto"; bqPaint(target, w, data); });
    });
    const fileInput = target.querySelector("#bqFiles");
    if (fileInput) fileInput.onchange = e => { add([...e.target.files].map(file => ({ file }))); e.target.value = ""; bqPaint(target, w, data); };
    const known = new Set(ui.bq.map(x => x.key).filter(Boolean));
    const arrived = (await bqShared()).filter(x => !known.has(x.key));
    if (arrived.length) add(arrived);
    bqPaint(target, w, data);
  }
  function bqPaint(target, w, data) {
    const box = target.querySelector("#bqList"); if (!box) return;
    const list = ui.bq || [];
    const ls = ui.bqLastShare, lastInfo = ls ? `<small style="display:block;margin-top:6px;color:var(--uby-muted)">Último compartilhamento recebido: ${esc(new Date(ls.at).toLocaleString("pt-BR"))} · ${ls.files?.length ? ls.files.map(f => `${esc(f.name || "sem nome")} (${esc(f.type || "tipo não informado")}, ${Math.round((f.size || 0) / 1024)} KB)`).join(", ") : "nenhum arquivo"}</small>` : "";
    const texts = (ui.bqTexts || []).map(t => `<div class="note" style="margin-bottom:8px"><strong>Chegou só texto, sem arquivo.</strong> Provavelmente foi compartilhado o e-mail ou um link, não o anexo. Abra o anexo (o PDF ou a foto) e compartilhe ele.<br><small>${esc(t.text.slice(0, 160))}</small> <button class="btn ghost" type="button" data-bq-text-drop="${esc(t.key)}">Ok</button></div>`).join("");
    const bindTexts = () => box.querySelectorAll("[data-bq-text-drop]").forEach(b => b.onclick = async () => { await bqForget(b.dataset.bqTextDrop); ui.bqTexts = (ui.bqTexts || []).filter(t => t.key !== b.dataset.bqTextDrop); bqPaint(target, w, data); });
    if (!list.length) { box.innerHTML = `${texts}<div class="note">Nenhum documento na fila. Compartilhe um boleto pelo celular ou use <strong>＋ Escolher arquivos</strong>.${lastInfo}</div>`; bindTexts(); return; }
    const can = canWrite(w) && !busy ? "" : "disabled";
    const targets = bqTargets(w), bills = data.bills || [];
    box.innerHTML = list.map(x => {
      const f = x.f;
      const prev = window.UBY_BOLETO.isPdf(x.file) ? `<div class="bq-pdf">PDF</div>` : `<img src="${x.url}" alt="">`;
      if (x.state === "feito") return `<div class="bq-card done"><div class="bq-prev">${prev}</div><div class="bq-body"><p><strong>${esc(x.file.name || "documento")}</strong> <span class="badge ok">Lançado</span></p><small>${esc(x.done || "")}</small></div></div>`;
      const cands = x.state === "pronto" ? bqCandidates(x, bills) : [];
      if (!x.dest && x.state === "pronto") { const g = bqGuessTarget(x, targets), tw = energyTwin(x, bills); x.dest = tw ? `bill:${tw.key}` : cands.length && cands[0].s >= 6 ? `bill:${cands[0].b.key}` : g ? `new:${g}` : ""; }
      const opt = (v, l) => `<option value="${esc(v)}" ${x.dest === v ? "selected" : ""}>${esc(l)}</option>`;
      const destSel = `<select class="select" data-bqf="dest" style="width:100%"><option value="">Escolha onde lançar…</option>
        ${cands.length ? `<optgroup label="Anexar a uma conta que já existe">${cands.map(c => opt(`bill:${c.b.key}`, `${c.b.name} · ${billCenter(c.b)} · vence ${fmtDay(String(c.b.due || "").slice(0, 10))} · ${fmt.brl(c.b.amount)}${c.b.paid ? " · paga" : ""}`)).join("")}</optgroup>` : ""}
        <optgroup label="Criar conta nova">${opt(`new:${CENTRAL}`, CENTRAL_LABEL)}${targets.map(t => opt(`new:${t.value}`, t.text)).join("")}</optgroup></select>`;
      const isNew = x.dest.startsWith("new:");
      return `<div class="bq-card" data-bq="${x.id}">
        <div class="bq-prev">${prev}<a href="${x.url}" target="_blank" rel="noopener"><small>abrir</small></a></div>
        <div class="bq-body">
          <p><strong>${esc(x.file.name || "documento")}</strong> <small class="bq-note">${esc(x.note)}</small></p>
          <div class="bq-grid">
            ${field("Tipo", `<select class="select" data-bqf="kind">${BQ_TYPES.map(([v, l]) => `<option value="${v}" ${f.kind === v ? "selected" : ""}>${l}</option>`).join("")}</select>`)}
            ${field("Valor (R$)", `<input class="select" data-bqf="value" inputmode="decimal" value="${f.value ? esc(f.value.toFixed(2).replace(".", ",")) : ""}">`)}
            ${field("Vencimento", `<input class="select" type="date" data-bqf="due" value="${esc(f.due)}">`)}
            ${field("Fornecedor", `<input class="select" data-bqf="supplier" value="${esc(f.supplier)}">`)}
            <div class="bq-wide">${field("Onde lançar", destSel)}</div>
            ${isNew ? `<div class="bq-wide">${field("Nome da conta", `<input class="select" data-bqf="description" value="${esc(f.description)}">`)}</div>` : ""}
            <label class="bq-paid"><input type="checkbox" data-bqf="paid" ${f.paid ? "checked" : ""}> Já foi pago${f.paid ? ` em <input class="select" type="date" data-bqf="paidAt" value="${esc(f.paidAt || "")}" style="width:150px">` : ""}</label>
          </div>
          ${(() => { const tw = energyTwin(x, bills); return tw && x.dest === `bill:${tw.key}` ? `<div class="note" style="margin:8px 0">⚡ Reconhecido como a fatura de energia <strong>${esc(tw.name)}</strong> (${esc(billCenter(tw))}, ${fmt.brl(tw.amount)}): o boleto é anexado a ela, sem criar conta nova.</div>` : ""; })()}
          ${f.supplier === "Copel" && !energyTwin(x, bills) ? `<div class="note" style="margin:8px 0">Fatura da Copel: o lugar certo é <a href="#/parametros/energia">Energia do carregador</a>, que lê kWh, arrendamento e tarifa e já cria a conta a pagar. Use esta tela só para anexar o arquivo a uma fatura já lançada.</div>` : ""}
          ${f.line ? `<small>Linha digitável lida: ${esc(f.line)}</small>` : ""}
          ${x.text ? `<details><summary><small>Ver o texto lido</small></summary><pre class="bq-text">${esc(x.text.trim().slice(0, 2500))}</pre></details>` : ""}
          <div style="display:flex;gap:8px;margin-top:8px;flex-wrap:wrap"><button class="btn primary" type="button" data-bq-go="${x.id}" ${x.state !== "pronto" ? "disabled" : can}>${x.state === "lendo" ? "Lendo…" : x.state === "enviando" ? "Lançando…" : "Lançar"}</button>
            <button class="btn ghost" type="button" data-bq-drop="${x.id}">Descartar</button></div>
        </div></div>`;
    }).join("") + (list.some(x => x.state === "feito") ? `<button class="btn ghost" type="button" id="bqClear">Tirar os lançados da lista</button>` : "");
    if (texts) box.insertAdjacentHTML("afterbegin", texts);
    bindTexts();
    box.querySelectorAll("[data-bq]").forEach(card => {
      const x = list.find(i => i.id === Number(card.dataset.bq)); if (!x) return;
      card.querySelectorAll("[data-bqf]").forEach(el => el.onchange = () => {
        const k = el.dataset.bqf;
        if (k === "dest") x.dest = el.value;
        else if (k === "paid") { x.f.paid = el.checked; if (el.checked && !x.f.paidAt) x.f.paidAt = new Date().toISOString().slice(0, 10); }
        else x.f[k] = k === "value" ? bqNum(el.value) : el.value;
        if (["dest", "paid", "value", "due", "supplier"].includes(k)) bqPaint(target, w, data);
      });
    });
    box.querySelectorAll("[data-bq-drop]").forEach(b => b.onclick = async () => { const x = list.find(i => i.id === Number(b.dataset.bqDrop)); if (!x) return; await bqForget(x.key); URL.revokeObjectURL(x.url); ui.bq = list.filter(i => i !== x); bqPaint(target, w, data); });
    const clr = box.querySelector("#bqClear"); if (clr) clr.onclick = () => { list.filter(x => x.state === "feito").forEach(x => URL.revokeObjectURL(x.url)); ui.bq = list.filter(x => x.state !== "feito"); bqPaint(target, w, data); };
    box.querySelectorAll("[data-bq-go]").forEach(b => b.onclick = () => bqLaunch(target, w, data, list.find(i => i.id === Number(b.dataset.bqGo))));
  }
  async function bqLaunch(target, w, data, x) {
    if (!x) return;
    const f = x.f;
    if (!(f.value > 0)) { UBY.toast("Informe o valor.", "warn"); return; }
    if (!x.dest) { UBY.toast("Escolha onde lançar: uma conta que já existe ou o carregador.", "warn"); return; }
    if (x.dest.startsWith("new:") && !/^\d{4}-\d{2}-\d{2}$/.test(f.due || f.paidAt || "")) { UBY.toast("Informe o vencimento (ou a data do pagamento).", "warn"); return; }
    const etw = x.dest.startsWith("new:") ? energyTwin(x, data.bills || []) : null;
    if (etw) x.dest = `bill:${etw.key}`;
    if (x.dest.startsWith("new:")) {
      const tgt = x.dest.slice(4), wid = tgt.split("::")[0], mk = (f.due || f.paidAt).slice(0, 7), kind = costKindOf(`${f.supplier} ${f.description} ${x.text || ""}`);
      const twin = kind >= 0 ? (data.bills || []).find(b => b.kind === "matriz" && String(b.workId) === wid && b.monthKey === mk && costKindOf(`${b.name} ${b.category}`) === kind) : null;
      if (twin) {
        const attach = await UBY.confirm({ title: "Esta conta já existe", text: `${billCenter(twin)} já tem "${twin.name}" (${fmt.brl(twin.amount)}) em ${mk.slice(5)}/${mk.slice(0, 4)}.\nAnexar: o boleto entra nela e o valor deste mês passa a ${fmt.brl(f.value)}.`, ok: "Anexar a ela", cancel: "Criar conta nova", dismiss: null });
        if (attach === null) return; // fechou sem escolher: não lança nada
        if (attach) x.dest = `bill:${twin.key}`;
      }
    }
    const docType = f.kind || "boleto";
    x.state = "enviando";
    run(target, w, `Documento ${x.file.name || ""}`, async () => {
      try {
        if (x.dest.startsWith("bill:")) {
          const b = (data.bills || []).find(i => i.key === x.dest.slice(5));
          if (!b) throw new Error("Conta não encontrada. Atualize a tela e tente de novo.");
          await w.UBY_SUPABASE.createFinanceDocument({ scope: b.workId ? "charger" : "matrix", workId: b.workId || null, matrixCostId: b.kind === "matriz" ? b.billId : null, competenceKey: b.monthKey,
            supplier: f.supplier || b.supplier || b.name, category: billCategory(b), documentNumber: f.line || "", documentType: docType, amount: f.value, dueDate: f.due || b.due || null,
            status: f.paid || b.paid ? "paid" : "pending", notes: `${b.name} · conta:${b.key}` }, x.file);
          let paid = "", changed = "";
          const planned = Number(b.dueAmount ?? b.amount);
          const newVal = b.kind === "matriz" && !b.paid && Math.abs(planned - f.value) > 0.009 ? f.value : 0, newDue = docDueFor(b, f.due);
          if (newVal || newDue) await setBillFromDoc(w, b, { value: newVal, due: newDue });
          if (newVal) changed += ` · valor deste mês ${fmt.brl(planned)} → ${fmt.brl(f.value)}`;
          if (newDue) changed += ` · vencimento ${fmtDay(b.due)} → ${fmtDay(newDue)}`;
          bqAlias.set(f.supplier, b.billId || b.costId);
          if (f.paid && !b.paid) { await setBillPaid(w, b, f.paidAt || new Date().toISOString().slice(0, 10), { amount: f.value, due: Number(b.dueAmount ?? b.amount) }); paid = ` · paga em ${fmtDay(f.paidAt)}`; }
          x.done = `Anexado a ${b.name} (${billCenter(b)}) · ${fmt.brl(f.value)}${changed}${paid}`;
        } else {
          const tgt = x.dest.slice(4), when = f.due || f.paidAt, mk = when.slice(0, 7), name = String(f.description || f.supplier || "Conta avulsa").trim().slice(0, 80);
          await addScheduled(w, { target: tgt, name, supplier: f.supplier || "", category: bqCat(`${name} ${f.supplier} ${x.text || ""}`), amount: f.value, dueDay: Number(when.slice(8, 10)) || 10, startMonth: mk, endMonth: mk }, mk);
          const item = w.loadMatrizCosts().filter(i => i.scheduledPayment && i.name === name && Math.abs(Number(i.amount) - f.value) < 0.005 && i.startMonth === mk).pop();
          if (!item) throw new Error("A conta foi criada, mas não a encontrei para anexar o arquivo. Anexe em Contas a pagar.");
          const key = `${item.id}|${mk}`;
          await w.UBY_SUPABASE.createFinanceDocument({ scope: tgt === CENTRAL ? "matrix" : "charger", workId: tgt === CENTRAL ? null : tgt.split("::")[0] || null, matrixCostId: item.id, competenceKey: mk, supplier: f.supplier || name,
            category: item.category || "Outros custos", documentNumber: f.line || "", documentType: docType, amount: f.value, dueDate: f.due || null, status: f.paid ? "paid" : "pending", notes: `${name} · conta:${key}` }, x.file);
          if (f.paid) await setBillPaid(w, { kind: "matriz", costId: item.id, monthKey: mk, amount: f.value, dueAmount: f.value }, f.paidAt || when);
          if (tgt !== CENTRAL) bqLast.set(tgt);
          x.done = `Conta nova "${name}" de ${fmt.brl(f.value)} · vence ${fmtDay(f.due || when)}${f.paid ? ` · paga em ${fmtDay(f.paidAt || when)}` : ""}`;
        }
        await bqForget(x.key);
        x.state = "feito";
        return x.done;
      } catch (e) { x.state = "pronto"; throw e; }
    });
  }

  // ---------- render ----------
  // As abas ficam no topo do painel (shell.js · NAV); aqui só os ids. Energia, repasse à área,
  // operação e contas mensais viraram blocos da página do carregador: os links antigos
  // (#/parametros/energia/<carregador>/inv:<id>…) abrem o bloco certo dela.
  const GROUPS = [
    ["Contas a pagar e receber", [["contas", "Contas a pagar"], ["boleto", "Lançar boleto"], ["pagamentos", "Conciliação e extrato"]]],
    ["Parâmetros e custos", [["carregador", "Por carregador"], ["matriz", "Custos centrais"], ["documentos", "Documentos"], ["cotas", "Cotas, impostos e rodadas"]]],
    ["Resultado e fechamento", [["fechamento", "Fechamento do mês"]]]
  ];
  const LEGACY = { energia: "energia", area: "area", operacao: "operacao", programados: "custos" };
  const TAB_IDS = [...GROUPS.flatMap(g => g[1].map(t => t[0])), "programados"];
  // "O que falta no mês" e "Fechamentos" viraram blocos do Fechamento do mês.
  const CLOSING_ALIAS = { checklist: "falta", fechamentos: "aprovar" };
  async function render(target, params = []) {
    if (!params[0]) { location.replace(`#/parametros/${TAB_IDS.includes(ui.tab) && ui.tab !== "programados" ? ui.tab : "carregador"}`); return; }
    if (LEGACY[params[0]]) {
      const ref = params[1] && params[1] !== "-" ? decodeURIComponent(params[1]) : "-";
      const month = /^\d{4}-\d{2}$/.test(params[3] || "") ? `/${params[3]}` : "";
      location.replace(`#/parametros/carregador/${encodeURIComponent(ref)}/${encodeURIComponent(params[2] || `sec:${LEGACY[params[0]]}`)}${month}`);
      return;
    }
    if (CLOSING_ALIAS[params[0]]) {
      const month = /^\d{4}-\d{2}$/.test(params[3] || "") ? `/${params[3]}` : "";
      location.replace(`#/parametros/fechamento/-/${encodeURIComponent(`sec:${CLOSING_ALIAS[params[0]]}`)}${month}`);
      return;
    }
    if (TAB_IDS.includes(params[0]) && linkOpened !== location.hash) {
      linkOpened = location.hash;
      ui.tab = params[0];
      const ref = params[1] && params[1] !== "-" ? decodeURIComponent(params[1]) : "";
      if (ref && ui.tab === "carregador") selectCharger(ref);
      // Links dos custos (#/parametros/<aba>/<carregador>/<campo>/<competência>): abre no mês e destaca o campo.
      const month = /^\d{4}-\d{2}$/.test(params[3] || "") ? params[3] : "";
      if (month && ui.tab === "carregador" && month !== ui.month) { ui.month = month; ui.edits = {}; ui.rules = null; }
      if (month && ui.tab === "matriz") ui.matrixMonth = month;
      ui.focus = params[2] || "";
      const costId = ui.tab === "matriz" && ui.focus.startsWith("cost:") ? ui.focus.slice(5) : "";
      if (costId) { ui.editingCost = costId; ui.costForm = null; }
      if (ui.tab === "carregador" && ui.focus.startsWith("inv:")) { ui.enEditId = ui.focus.slice(4); ui.enDraft = null; }
      // Conta mensal: o carregador sai do próprio pagamento (achado quando o motor abrir).
      if (ui.tab === "carregador" && ui.focus.startsWith("pay:")) { ui.payEditing = ui.focus.slice(4); ui.payForm = null; ui.payLookup = ref ? "" : ui.payEditing; }
      // Contas a pagar: #/parametros/contas/-/view:<visão> abre a lista já filtrada; bill:<chave> acha a conta.
      if (ui.tab === "contas" && ui.focus.startsWith("view:")) { const [wv, wm] = ui.focus.slice(5).split(":"); ui.cfWant = { view: wv, month: /^\d{4}-\d{2}$/.test(wm || "") ? wm : "" }; ui.focus = "sec:lista"; }
      if (ui.tab === "contas" && ui.focus.startsWith("bill:")) ui.cfWant = { bill: ui.focus.slice(5) };
      if (ui.tab === "pagamentos" && ui.focus === "sec:nova") ui.payAddOpen = true;
      if (month && (ui.tab === "pagamentos" || ui.tab === "fechamento")) { if (ui.tab === "pagamentos") ui.payMonth = month; else ui.ckMonth = month; }
    }
    target.innerHTML = `<div class="loading"><div class="spinner"></div><h2>Abrindo parâmetros e custos</h2><p>Carregando a plataforma original com a base completa. Na primeira vez leva alguns segundos.</p></div>`;
    let w;
    try { w = await engine(); } catch (err) { target.innerHTML = `<div class="loading"><h2>Não foi possível abrir</h2><p>${esc(err.message)}</p></div>`; return; }
    if (!location.hash.startsWith("#/parametros")) return;
    await draw(target, w);
  }

  let drawSeq = 0;
  async function draw(target, w) {
    // Enquanto o motor recarrega, a tela antiga não pode ficar à mostra com outro carregador já
    // escolhido no seletor (parecia que o Robert Koch mostrava a regra do Central JK). Se demorar,
    // mostra "carregando"; e um desenho atrasado nunca cobre o mais novo.
    const seq = ++drawSeq;
    const slow = setTimeout(() => { if (seq === drawSeq) target.innerHTML = `<div class="loading"><div class="spinner"></div><h2>Atualizando</h2><p>Esperando o motor terminar de recalcular…</p></div>`; }, 400);
    try { await drawNow(target, w, seq); } finally { clearTimeout(slow); }
  }

  async function drawNow(target, w, seq) {
    const data = { chargers: chargers(w), months: [], form: null };
    // Links de outras telas usam o nome da estação das recargas (ex.: "UBY RECHARGE - CENTRAL JK");
    // aqui o carregador tem o nome da obra ("POSTO CENTRAL JK"). Acha o mesmo carregador pela obra.
    ["charger", "enCharger", "arCharger", "opCharger"].forEach(k => { ui[k] = resolveKey(data.chargers, ui[k]); });
    const writable = canWrite(w);
    // Link de uma conta mensal sem carregador no endereço: abre no carregador dela; conta central (sem carregador) abre na lista antiga.
    if (ui.payLookup) {
      const it = w.loadMatrizCosts().find(i => i.id === ui.payLookup);
      ui.payLookup = "";
      const t0 = (it?.targets || [])[0];
      const wid = String(t0?.workId || String(t0?.scope || "").split("::")[0] || "");
      const cand = data.chargers.filter(x => x.workId === wid);
      const hit = cand.find(x => normSt(x.station) === normSt(t0?.station)) || cand[0];
      if (hit) { const pe = ui.payEditing; selectCharger(hit.key); ui.payEditing = pe; ui.payForm = null; }
      else if (it) { ui.tab = "programados"; ui.payMonth = ui.month || ui.payMonth; }
    }
    if (ui.tab === "carregador") {
      // Resultado oficial por competência precisa do histórico completo no motor principal.
      for (let i = 0; i < 120 && !(UBY.state.api && UBY.state.status); i++) await new Promise(r => setTimeout(r, 500));
      try { await Promise.race([UBY.state.api.loadFull(), new Promise(r => setTimeout(r, 15000))]); } catch (_) {}
      if (!ui.charger) ui.charger = (data.chargers.find(c => c.included && ["uby", "hybrid"].includes(c.model)) || data.chargers[0] || {}).key || "";
      if (ui.charger) {
        const opened = await openCharger(w, ui.charger, ui.month);
        data.months = opened.months; ui.month = opened.mk;
        if (Object.keys(ui.edits).length || ui.rules) applyToEngine(w);
        data.form = readForm(w);
        ui.enCharger = ui.arCharger = ui.opCharger = ui.charger;
        ui.payMonth = ui.month;
        try { data.cdocs = await w.UBY_SUPABASE.loadFinanceDocuments({ scope: "charger", workId: ui.charger.split("|")[0], limit: 100 }); data.docsError = ""; }
        catch (err) { data.cdocs = []; data.docsError = err.message; }
      }
    } else {
      data.months = (UBY.state.months && UBY.state.months.length ? UBY.state.months : (w.getMonths?.() || [])).slice();
      if (ui.tab === "energia" || ui.tab === "area" || ui.tab === "pagamentos" || ui.tab === "contas" || ui.tab === "boleto" || ui.tab === "fechamento") {
        // Depois de gravar, o motor principal recarrega: espera ele voltar com o histórico completo.
        for (let i = 0; i < 120 && !(UBY.state.api && UBY.state.status); i++) await new Promise(r => setTimeout(r, 500));
        try { await Promise.race([UBY.state.api.loadFull(), new Promise(r => setTimeout(r, 15000))]); } catch (_) {}
      }
      // Extrato e documentos ao mesmo tempo (antes, um depois do outro).
      const needBank = ["fechamento", "pagamentos", "contas", "boleto"].includes(ui.tab), needDocs = ui.tab === "contas" || ui.tab === "boleto";
      await Promise.all([
        needBank ? w.UBY_SUPABASE.loadBankData().then(r => { data.bank = r.payload || null; data.bankError = ""; }, err => { data.bank = null; data.bankError = err.message; }) : null,
        needDocs ? Promise.all([w.UBY_SUPABASE.loadFinanceDocuments({ limit: 200 }), w.UBY_SUPABASE.loadFinanceDocuments({ scope: "charger", limit: 200 })]).then(([m, c]) => { data.billDocs = [...(m || []), ...(c || [])]; }, () => { data.billDocs = []; }) : null
      ]);
      if (ui.tab === "pagamentos" || ui.tab === "contas" || ui.tab === "boleto") {
        try { data.bills = UBY.state.api.allBills(); } catch (err) { data.bills = []; }
      }
      if (ui.tab === "documentos") {
        const mk = ui.docMonth || data.months.at(-1) || "";
        ui.docMonth = mk;
        try {
          const [matrixDocs, chargerDocs] = await Promise.all([w.UBY_SUPABASE.loadFinanceDocuments({ competenceKey: mk, limit: 200 }), w.UBY_SUPABASE.loadFinanceDocuments({ scope: "charger", competenceKey: mk, limit: 200 })]);
          data.docs = [...(matrixDocs || []), ...(chargerDocs || [])].sort((a, b) => String(a.due_date || "9999").localeCompare(String(b.due_date || "9999")));
          data.docsError = "";
        }
        catch (err) { data.docs = []; data.docsError = err.message; }
      }
    }
    if (seq !== drawSeq) return;
    const c = data.chargers.find(x => x.key === ui.charger);
    const hero = {
      boleto: ["Financeiro", "Lançar boleto", "Boletos, faturas, notas e comprovantes em PDF ou foto. A plataforma lê valor, vencimento e fornecedor, sugere a conta ou o carregador, e você confere e lança: o arquivo fica guardado junto da conta."],
      contas: ["Financeiro", "Contas a pagar", "Tudo o que a UBY tem a pagar, de todas as origens, numa lista só: vencidas, a vencer, pagas, por categoria, centro de custo e fornecedor."],
      pagamentos: ["Financeiro", "Conciliação bancária", "Anexe o extrato do banco: a plataforma sugere a conta de cada saída, você confirma, e a conta fica paga na data e no valor do banco."],
      carregador: ["Parâmetros e custos", "Centro de custos do carregador", "Tudo de um carregador numa página: resultado, contrato e splits, energia, repasse à área, custos e contas, operação e documentos."],
      matriz: ["Parâmetros e custos", "Custos centrais", "Custos divididos entre os carregadores UBY (aluguel da sede, contador, seguros gerais…), com o rateio gravado por competência."],
      programados: ["Parâmetros e custos", "Contas mensais", "Contas mensais da rede, por competência."],
      documentos: ["Parâmetros e custos", "Documentos", "Notas, boletos, faturas e contratos guardados por competência, ligados ao custo ou ao carregador de cada um."],
      cotas: ["Parâmetros e custos", "Cotas, impostos e rodadas", "Regras da distribuição: valor da cota, fundo de reserva, alíquota de imposto por competência e a lista de cotistas."],
      fechamento: ["Resultado e fechamento", "Fechamento do mês", "Tudo do fechamento numa página: o que falta, conferência dos recebidos da UBY e da P3, aprovação e documentos publicados."]
    }[ui.tab] || ["Parâmetros e custos", "Parâmetros e custos", "Documentos, fechamento do mês, cotas, impostos e rodadas. As contas e a gravação são as mesmas da plataforma original."];
    target.innerHTML = `
      <div class="hero"><div><p class="eyebrow">${esc(hero[0])}</p><h1>${esc(hero[1])}</h1><p class="lead">${esc(hero[2])}</p></div>
        <div class="callout" style="${writable ? "border-left-color:var(--uby-red)" : ""}"><strong>${writable ? "Grava na base real" : "Somente leitura"}</strong><small>${writable ? "A mesma base da plataforma atual. Cada alteração fica no histórico por competência e no log de auditoria." : "A liberação de gravação desta tela não está ativa. Recarregue a página."}</small></div></div>
      ${ui.tab === "carregador" ? chargerPage(w, data) : ui.tab === "matriz" ? matrixTab(w, data) : ui.tab === "pagamentos" ? centralTab(w, data) : ui.tab === "contas" ? contasTab(w, data) : ui.tab === "boleto" ? boletoTab(w, data) : ui.tab === "programados" ? paymentsTab(w) : ui.tab === "documentos" ? docsTab(w, data) : ui.tab === "fechamento" ? closingPage(w, data) : quotasTab(w)}
      <section class="section"><div class="section-head"><div><p class="kicker">Registro</p><h2>O que foi feito nesta sessão</h2></div></div>
        <div class="list">${ui.log.map(l => `<div class="list-row" style="display:block;white-space:normal"><span class="badge ${l.cls}">${l.cls === "ok" ? "ok" : "atenção"}</span> <small>${new Date(l.at).toLocaleTimeString("pt-BR")}</small> ${esc(l.msg)}</div>`).join("") || `<div class="note">Nenhuma alteração ainda.${c ? ` Editando ${esc(c.station)}.` : ""}</div>`}</div></section>`;
    bind(target, w, data);
    if (ui.tab === "boleto") bqStart(target, w, data);
    applyFocus(target);
  }

  // Leva até o campo pedido pelo link do custo (uma vez só) e destaca por alguns segundos.
  function applyFocus(target) {
    const want = String(ui.focus || "").split(",").filter(Boolean);
    ui.focus = "";
    if (!want.length) return;
    const all = [...target.querySelectorAll("[data-focus]")];
    const el = want.map(k => all.find(x => x.dataset.focus === k) || all.find(x => x.dataset.focusAlt === k)).find(Boolean)
      || (want[0].startsWith("cost:") ? target.querySelector("#pmCostSave")?.closest("section") : null);
    if (!el) return;
    window.UBY_SCROLL_KEEP?.reset();
    // Bloco mais alto que a tela: mostra o começo dele (no centro, o título ficava fora da vista).
    el.scrollIntoView({ block: el.offsetHeight > window.innerHeight * 0.7 ? "start" : "center" });
    el.classList.add("focus-flash");
    const input = el.querySelector("input:not([type=checkbox]), select");
    if (input) input.focus({ preventScroll: true });
    setTimeout(() => el.classList.add("fade"), 2500);
    setTimeout(() => el.classList.remove("focus-flash", "fade"), 4000);
  }

  // O resultado de cada gravação também aparece num aviso na tela (o registro fica no fim da página,
  // longe de onde se clicou). onFail: devolve à tela o que estava digitado quando a gravação falha.
  async function run(target, w, label, fn, onFail) {
    if (busy) return;
    busy = true;
    target.style.opacity = ".6";
    try { const msg = await fn(); forgetMemo(); log(`${label}: ${msg || "salvo"}`, "ok"); refreshPanels(); try { UBY.toast?.(`${label}: ${msg || "salvo"}`, "ok"); } catch (_) {} }
    catch (err) {
      log(`${label}: ${err.message}`, "bad"); try { onFail?.(); } catch (_) {}
      // A matriz é alterada na memória antes de ir para a nuvem: se a gravação falhou, relê a nuvem para a
      // tela não mostrar como paga/alterada uma conta que não foi gravada (só leitura; se não der, segue).
      try { await resyncMatrix(w); forgetMemo(); } catch (_) {} try { UBY.toast?.(`Não gravou — ${label}: ${err.message}`, "err", 9000); } catch (_) {}
    }
    finally { busy = false; target.style.opacity = ""; }
    await draw(target, w);
  }

  function bind(target, w, data) {
    const $ = s => target.querySelector(s);
    const dirty = () => Object.keys(ui.edits).length || ui.rules;
    // --- pagamentos (central) + extrato ---
    const cBill = key => (data.bills || []).find(b => b.key === key);
    // Contas a pagar: visão rápida, filtros, seleção e baixa em lote.
    target.querySelectorAll("#cfView button").forEach(b => b.onclick = () => { ui.cf.view = b.dataset.v; ui.cPay = ""; draw(target, w); });
    const toList = () => draw(target, w).then(() => target.querySelector("#cfList")?.scrollIntoView({ behavior: "smooth", block: "start" }));
    target.querySelectorAll("[data-cf-view]").forEach(b => { const go = () => { ui.cf.view = b.dataset.cfView; ui.cf.day = ""; ui.cPay = ""; toList(); }; b.onclick = go; b.onkeydown = e => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); go(); } }; });
    target.querySelectorAll("[data-cf-clear]").forEach(b => b.onclick = () => { Object.assign(ui.cf, { cat: "", cc: "", sup: "", q: "", day: "", view: ui.cf.view === "dia" ? "abertas" : ui.cf.view }); draw(target, w); });
    target.querySelectorAll("[data-cp-day]").forEach(b => b.onclick = () => { ui.cf.day = b.dataset.cpDay; ui.cf.view = "dia"; ui.cf.cat = ""; ui.cPay = ""; toList(); });
    target.querySelectorAll("[data-cp-cat]").forEach(b => b.onclick = () => { ui.cf.cat = ui.cf.cat === b.dataset.cpCat ? "" : b.dataset.cpCat; ui.cf.view = "abertas"; ui.cPay = ""; toList(); });
    target.querySelectorAll("select[data-cff], input[type=month][data-cff]").forEach(el => el.onchange = () => { ui.cf[el.dataset.cff] = el.value; draw(target, w); });
    target.querySelectorAll("input.search[data-cff]").forEach(el => el.oninput = () => { clearTimeout(el._t); el._t = setTimeout(() => { ui.cf.q = el.value; draw(target, w).then(() => { const n = target.querySelector("input.search[data-cff]"); if (n) { n.focus(); n.setSelectionRange(n.value.length, n.value.length); } }); }, 300); });
    target.querySelectorAll("[data-cf-sel]").forEach(cb => cb.onchange = () => { if (cb.checked) ui.cfSel.add(cb.dataset.cfSel); else ui.cfSel.delete(cb.dataset.cfSel); draw(target, w); });
    if ($("#cfAll")) $("#cfAll").onchange = e => { target.querySelectorAll("[data-cf-sel]").forEach(cb => { if (e.target.checked) ui.cfSel.add(cb.dataset.cfSel); else ui.cfSel.delete(cb.dataset.cfSel); }); draw(target, w); };
    if ($("#cfBulkClear")) $("#cfBulkClear").onclick = () => { ui.cfSel.clear(); draw(target, w); };
    if ($("#cfBulkPay")) $("#cfBulkPay").onclick = async () => {
      const date = $("#cfBulkDate")?.value || new Date().toISOString().slice(0, 10);
      const list = [...ui.cfSel].map(cBill).filter(b => b && !b.paid);
      if (!list.length || !await UBY.confirm({ title: `Marcar ${list.length} ${list.length === 1 ? "conta como paga" : "contas como pagas"}?`, text: `Em ${fmtDay(date)}, com o valor previsto de cada uma: ${fmt.brl(list.reduce((s, b) => s + b.amount, 0))} no total.`, ok: "Marcar pagas" })) return;
      run(target, w, `${list.length} conta(s) pagas em ${fmtDay(date)}`, async () => { for (const b of list) await setBillPaid(w, b, date); ui.cfSel.clear(); return "salvo"; });
    };
    if ($("#pmCentralMonth")) $("#pmCentralMonth").onchange = e => { if (/^\d{4}-\d{2}$/.test(e.target.value)) { ui.payMonth = e.target.value; ui.cPay = ""; draw(target, w); } };
    target.querySelectorAll("[data-c-pay]").forEach(b => b.onclick = () => { ui.cPay = ui.cPay === b.dataset.cPay ? "" : b.dataset.cPay; ui.cPayDraft = null; draw(target, w); });
    target.querySelectorAll("[data-c-cancel]").forEach(b => b.onclick = () => { ui.cPay = ""; ui.cPayDraft = null; draw(target, w); });
    // Painel reaberto depois de uma gravação que falhou: repõe o que estava digitado.
    if (ui.cPayDraft && ui.cPayDraft.key === ui.cPay) {
      const d = ui.cPayDraft, set = (sel, v) => { const el = target.querySelector(sel); if (el && v !== "" && v != null) el.value = v; };
      set("[data-c-date]", d.date); set("[data-c-amount]", d.amount); set("[data-c-diff]", d.diff);
    }
    target.querySelectorAll("[data-c-doc]").forEach(b => b.onclick = () => { ui.cDoc = ui.cDoc === b.dataset.cDoc ? "" : b.dataset.cDoc; ui.cPay = ""; draw(target, w); });
    target.querySelectorAll("[data-c-doc-close]").forEach(b => b.onclick = () => { ui.cDoc = ""; draw(target, w); });
    const saveSched = (bill, value) => run(target, w, `${value ? "Agendada no banco" : "Agendamento retirado"} · ${bill.name}`, async () => {
      await w.UBY_SUPABASE.saveBankData(p => { const scheduled = { ...(p.scheduled || {}) }; if (value) scheduled[bill.key] = value; else delete scheduled[bill.key]; return { statements: [], transactions: [], ...p, scheduled }; },
        { acao: value ? "bill_scheduled" : "bill_unscheduled", conta: bill.key, data: value?.date || "" });
      ui.cDoc = "";
      return value ? `débito em ${fmtDay(value.date)}` : "retirado";
    });
    target.querySelectorAll("[data-c-sched]").forEach(btn => btn.onclick = () => {
      const bill = cBill(btn.dataset.cSched); const date = target.querySelector("[data-c-sched-date]")?.value;
      if (!bill || !/^\d{4}-\d{2}-\d{2}$/.test(date || "")) { UBY.toast("Informe a data do débito.", "warn"); return; }
      saveSched(bill, { date, at: new Date().toISOString().slice(0, 10), by: UBY.state.status?.user?.email || "" });
    });
    target.querySelectorAll("[data-c-unsched]").forEach(btn => btn.onclick = () => { const bill = cBill(btn.dataset.cUnsched); if (bill) saveSched(bill, null); });
    // Ao escolher o arquivo, lê o vencimento dele e já preenche o campo (dá para corrigir antes de anexar).
    let docRead = Promise.resolve();
    if ($("[data-c-doc-file]")) $("[data-c-doc-file]").onchange = e => {
      const file = e.target.files?.[0], dueEl = $("[data-c-doc-due]"), note = $("[data-c-doc-read]"), bill = cBill($("[data-c-doc-save]")?.dataset.cDocSave);
      if (!file || !dueEl || !bill || !window.UBY_BOLETO) return;
      dueEl.onchange = () => { dueEl.dataset.manual = "1"; };
      note.textContent = "Lendo o vencimento no arquivo…";
      docRead = window.UBY_BOLETO.read(file, msg => { note.textContent = msg; }).then(text => {
        if ($("[data-c-doc-file]")?.files?.[0] !== file) return;
        const due = window.UBY_BOLETO.interpret(text, file.name).due;
        if (docDueFor(bill, due) && !dueEl.dataset.manual) dueEl.value = due;
        note.textContent = due ? `Vencimento lido no arquivo: ${fmtDay(due)}.` : "Não achei o vencimento no arquivo. Confira a data acima.";
      }).catch(() => { note.textContent = "Não consegui ler o arquivo. Confira a data acima."; });
    };
    target.querySelectorAll("[data-c-doc-save]").forEach(btn => btn.onclick = () => {
      const bill = cBill(btn.dataset.cDocSave); const file = target.querySelector("[data-c-doc-file]")?.files?.[0];
      if (!bill) return;
      if (!file) { UBY.toast("Escolha o arquivo (PDF ou imagem).", "warn"); return; }
      const type = target.querySelector("[data-c-doc-type]")?.value || "boleto", num = target.querySelector("[data-c-doc-num]")?.value || "";
      const dueEl = target.querySelector("[data-c-doc-due]");
      run(target, w, `Documento · ${bill.name}`, async () => {
        await docRead;
        const newDue = docDueFor(bill, dueEl?.value);
        await w.UBY_SUPABASE.createFinanceDocument({
          scope: bill.workId ? "charger" : "matrix", workId: bill.workId || null, matrixCostId: bill.kind === "matriz" ? bill.billId : null, competenceKey: bill.monthKey,
          supplier: bill.supplier || bill.name, category: billCategory(bill), documentNumber: num, documentType: type, amount: Number(bill.amount) || 0, dueDate: newDue || bill.due || null,
          status: bill.paid ? "paid" : "pending", notes: `${bill.name} · conta:${bill.key}`
        }, file);
        if (newDue) await setBillFromDoc(w, bill, { due: newDue });
        return `${file.name} anexado${newDue ? ` · vencimento ${fmtDay(bill.due)} → ${fmtDay(newDue)}` : ""}`;
      });
    });
    target.querySelectorAll("[data-c-confirm]").forEach(btn => btn.onclick = () => {
      const bill = cBill(btn.dataset.cConfirm); if (!bill) return;
      const date = target.querySelector("[data-c-date]")?.value || new Date().toISOString().slice(0, 10);
      const opts = {};
      const amt = target.querySelector("[data-c-amount]");
      if (amt) {
        const v = Math.round(Number(String(amt.value).replace(",", ".")) * 100) / 100;
        if (!Number.isFinite(v) || v < 0) { UBY.toast("Informe o valor pago.", "warn"); return; }
        opts.amount = v; opts.due = Number(amt.dataset.due); opts.diffMode = target.querySelector("[data-c-diff]")?.value;
      }
      ui.cPay = ""; ui.cPayDraft = null;
      // Se a gravação falhar, o painel reabre com a data e o valor que estavam digitados.
      run(target, w, `${bill.name} pago em ${fmtDay(date)}`, () => setBillPaid(w, bill, date, opts), () => { ui.cPay = bill.key; ui.cPayDraft = { key: bill.key, date, amount: amt ? amt.value : "", diff: opts.diffMode || "" }; });
    });
    target.querySelectorAll("[data-c-paybank]").forEach(btn => btn.onclick = () => {
      const [key, date, amount] = btn.dataset.cPaybank.split("|");
      const bill = cBill(key); if (!bill) return;
      const opts = (bill.kind === "area" || bill.kind === "matriz") && amount !== "" ? { amount: Number(amount), due: Number(bill.dueAmount ?? bill.amount), diffMode: "next" } : {};
      run(target, w, `${bill.name} pago em ${fmtDay(date)} (extrato)`, () => setBillPaid(w, bill, date, opts));
    });
    target.querySelectorAll("[data-c-unpay]").forEach(btn => btn.onclick = async () => {
      const bill = cBill(btn.dataset.cUnpay); if (!bill) return;
      if (!await UBY.confirm({ title: "Desfazer o pagamento?", text: `"${bill.name}" volta para em aberto.`, ok: "Desfazer", danger: true })) return;
      run(target, w, `${bill.name} reaberto`, () => setBillPaid(w, bill, ""));
    });
    // Contas a receber · reembolso de energia (lava car etc.): baixa com a data do recebimento.
    target.querySelectorAll("[data-rb-recv]").forEach(btn => btn.onclick = async () => {
      let r = null;
      try { r = (UBY.state.api.energyReceivables(new Date()) || []).find(x => x.id === btn.dataset.rbRecv); } catch (_) {}
      if (!r) return;
      const d = await UBY.prompt({ title: "Reembolso recebido", text: `Data em que ${r.payer} pagou o reembolso de ${r.competence}.`, type: "date", value: new Date().toISOString().slice(0, 10) }) || "";
      if (!/^\d{4}-\d{2}-\d{2}$/.test(d)) return;
      run(target, w, `Reembolso de energia ${r.competence} recebido · ${r.payer}`, async () => {
        await saveChargerField(w, r.workId, r.station, r.workName, "energyReimb", cur => {
          const months = { ...(cur?.months || {}) };
          if (months[r.competence]) months[r.competence] = { ...months[r.competence], paidAt: d };
          return { ...(cur || {}), months };
        });
        return `recebido em ${fmtDay(d)}`;
      });
    });
    if ($("#pmBankFile")) $("#pmBankFile").onchange = async e => {
      const file = e.target.files?.[0]; if (!file) return;
      const B = window.UBY_BANK;
      let parsed;
      try {
        if (/\.(ofx|txt)$/i.test(file.name)) parsed = B.parseOFX(await file.text());
        else if (/\.csv$/i.test(file.name)) {
          // CSV lido aqui (vírgula decimal e dia/mês certos); acentos em UTF-8 ou Windows-1252.
          const buf = await file.arrayBuffer();
          let text = new TextDecoder("utf-8").decode(buf);
          if (text.includes("�")) text = new TextDecoder("windows-1252").decode(buf);
          parsed = B.parseCSV(text);
        } else {
          // A biblioteca de planilhas é carregada sob demanda pela plataforma original.
          let X = w.XLSX;
          if (!X && typeof w.ensureSpreadsheetLibrary === "function") { try { X = await w.ensureSpreadsheetLibrary(); } catch (_) {} X = X || w.XLSX; }
          if (!X) throw new Error("Não consegui carregar o leitor de planilhas (verifique a internet e tente de novo).");
          // Os bytes precisam ser do mesmo "window" da biblioteca (senão ela lê o arquivo como texto).
          const buf = await file.arrayBuffer();
          const bytes = new w.Uint8Array(buf.byteLength);
          bytes.set(new Uint8Array(buf));
          const wb = X.read(bytes, { type: "array" });
          const rows = X.utils.sheet_to_json(wb.Sheets[wb.SheetNames[0]], { header: 1, raw: true, defval: null });
          parsed = B.parseRows(rows);
        }
      } catch (err) { log(`Extrato ${file.name}: ${err.message}`, "bad"); draw(target, w); return; }
      let res = null;
      run(target, w, `Extrato ${file.name}`, async () => {
        await w.UBY_SUPABASE.saveBankData(p => { res = B.merge(p, parsed, file.name); return res.payload; }, { acao: "import_statement", arquivo: file.name, de: parsed.meta.from, ate: parsed.meta.to });
        let tax = ""; try { tax = ` · ${await syncTaxLines(w)}`; } catch (err) { tax = ` · impostos não atualizados: ${err.message}`; }
        return `${res.total} lançamento(s) de ${fmtDay(parsed.meta.from)} a ${fmtDay(parsed.meta.to)}, ${res.added} novo(s)${tax}`;
      });
    };
    target.querySelectorAll("[data-nf-month]").forEach(sel => sel.onchange = () => { ui.nfMonth = sel.value; draw(target, w); });
    target.querySelectorAll("[data-nf-copy]").forEach(btn => btn.onclick = async () => {
      const B = window.UBY_BANK, bank = data.bank || {}, m = btn.dataset.nfCopy;
      const text = B.nfText(B.inflowsByProvider(bank.transactions || [], bank.links || {}, m), UBY.state.api?.monthName?.(m) || m);
      try { await navigator.clipboard.writeText(text); UBY.alert({ title: "Texto copiado", text, ok: "Fechar" }); } catch (_) { UBY.alert({ title: "Copie o texto", copy: text, ok: "Fechar" }); }
    });
    target.querySelectorAll("[data-bank-nf-csv]").forEach(btn => btn.onclick = () => {
      const B = window.UBY_BANK, bank = data.bank || {};
      const list = B.inflowList(bank.transactions || [], bank.links || {}).filter(t => B.REVENUE_SOURCES.includes(t.source));
      const q = v => `"${String(v ?? "").replace(/"/g, '""')}"`, money = v => Number(v).toFixed(2).replace(".", ",");
      const head = ["Mês", "Fornecedor", "Data", "Descrição no extrato", "Valor"];
      const rows = list.map(t => [t.date.slice(0, 7), t.source, t.date.split("-").reverse().join("/"), t.description, money(t.amount)]);
      // Resumo mês × fornecedor no fim (o que vai em cada NF).
      const sum = {};
      list.forEach(t => { const k = `${t.date.slice(0, 7)}|${t.source}`; sum[k] = (sum[k] || 0) + t.amount; });
      const resumo = Object.keys(sum).sort().reverse().map(k => { const [m, f] = k.split("|"); return [m, f, "", "TOTAL DO MÊS", money(sum[k])]; });
      const csv = "\ufeff" + [head, ...rows.reverse(), [], ["Resumo"], head, ...resumo].map(r => r.map(q).join(";")).join("\r\n");
      const a = document.createElement("a");
      a.href = URL.createObjectURL(new Blob([csv], { type: "text/csv;charset=utf-8" }));
      a.download = "recebimentos-por-fornecedor.csv"; a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 1000);
    });
    target.querySelectorAll("[data-bank-src]").forEach(sel => sel.onchange = () => {
      const id = sel.dataset.bankSrc, v = sel.value;
      saveLinks(`Entrada classificada como ${v}`, l => { l[id] = { ...(l[id] || {}), source: v }; }, () => syncTaxLines(w));
    });
    target.querySelectorAll("[data-bank-del-st]").forEach(btn => btn.onclick = async () => {
      const st = (data.bank?.statements || []).find(s => s.id === btn.dataset.bankDelSt); if (!st) return;
      const n = (data.bank?.transactions || []).filter(t => t.statementId === st.id).length;
      if (!await UBY.confirm({ title: "Remover o extrato?", text: `"${st.fileName || "extrato"}" (${fmtDay(st.from)} a ${fmtDay(st.to)}) e os ${n} lançamento(s) que ele trouxe.\nContas já marcadas como pagas continuam pagas.`, ok: "Remover", danger: true })) return;
      let removed = 0;
      run(target, w, `Extrato ${st.fileName || ""} removido`, async () => {
        await w.UBY_SUPABASE.saveBankData(p => { const r = window.UBY_BANK.removeStatement(p, st.id); removed = r.removed; return r.payload; }, { acao: "remove_statement", arquivo: st.fileName, de: st.from, ate: st.to });
        return `${removed} lançamento(s) removido(s)`;
      });
    });
    // after (opcional): roda depois de gravar o vínculo, ex. recalcular os impostos quando a origem de uma entrada muda.
    const saveLinks = (label, mutate, after) => run(target, w, label, async () => {
      await w.UBY_SUPABASE.saveBankData(p => { const links = { ...(p.links || {}) }; mutate(links); return { statements: [], transactions: [], ...p, links }; }, { acao: "bank_link" });
      if (!after) return "salvo";
      try { return `salvo · ${await after()}`; } catch (err) { return `salvo · impostos não atualizados: ${err.message}`; }
    });
    if ($("#pmTaxSync")) $("#pmTaxSync").onclick = () => run(target, w, "Impostos sobre o recebido", () => syncTaxLines(w));
    target.querySelectorAll("[data-tax-force]").forEach(b => b.onclick = () => run(target, w, "Imposto de volta à projeção", () => syncTaxLines(w, [b.dataset.taxForce])));
    // Conciliar: marca a(s) conta(s) como paga(s) na data e no valor do banco, guarda o vínculo e
    // aprende a regra (esta descrição do banco paga esta conta) para sugerir sozinho na próxima vez.
    const outRow = id => bankState(data).rec.outflows.find(t => t.id === id);
    const confirmTx = async (t, keys) => {
      const Bk = window.UBY_BANK;
      const list = keys.map(k => cBill(k)).filter(Boolean);
      if (!list.length) throw new Error("Conta não encontrada. Nada foi gravado.");
      for (const bill of list) {
        const partial = (bill.kind === "area" || bill.kind === "matriz") && list.length === 1;
        if (bill.paid) {
          // Complemento de conta paga em partes: o pago passa a ser a soma dos pagamentos.
          if (partial && bill.dueAmount !== undefined && Number(bill.dueAmount) - Number(bill.amount) > 0.009)
            await setBillPaid(w, bill, t.date > String(bill.paidAt || "").slice(0, 10) ? t.date : String(bill.paidAt).slice(0, 10), { amount: Math.round((Number(bill.amount) + t.value) * 100) / 100, due: Number(bill.dueAmount), diffMode: "next" });
          continue;
        }
        const opts = partial ? { amount: t.value, due: Number(bill.dueAmount ?? bill.amount), diffMode: "next" } : {};
        await setBillPaid(w, bill, t.date, opts);
      }
      await w.UBY_SUPABASE.saveBankData(p => {
        const links = { ...(p.links || {}) }, rules = { ...(p.rules || {}) };
        if (list.length === 1) links[t.id] = { bill: list[0].key };
        const k = Bk.norm(t.description);
        rules[k] = [...new Set([...(rules[k] || []), ...list.map(Bk.billBase)])].slice(-20);
        return { statements: [], transactions: [], ...p, links, rules };
      }, { acao: "bank_confirm", conta: list.map(b => b.name).join(" + "), valor: t.value, data: t.date });
      return `${list.map(b => b.name).join(" + ")} paga em ${fmtDay(t.date)} (${fmt.brl(t.value)})`;
    };
    target.querySelectorAll("[data-bank-confirm]").forEach(btn => btn.onclick = () => {
      const t = outRow(btn.dataset.bankConfirm); if (!t || !t.bills.length) return;
      run(target, w, "Conciliação", () => confirmTx(t, t.bills));
    });
    if ($("#pmBankConfirmExact")) $("#pmBankConfirmExact").onclick = async () => {
      const list = bankState(data).rec.outflows.filter(t => t.date.slice(0, 7) === ui.payMonth && t.state === "confirmar" && Math.abs(t.diff) <= 0.009);
      if (!list.length || !await UBY.confirm({ title: `Confirmar ${list.length} ${list.length === 1 ? "pagamento" : "pagamentos"} de valor exato?`, text: "Cada conta fica paga na data do banco.", ok: "Confirmar" })) return;
      run(target, w, "Conciliação (valor exato)", async () => { const done = []; for (const t of list) done.push(await confirmTx(t, t.bills)); return `${done.length} conciliado(s)`; });
    };
    target.querySelectorAll("[data-bank-link]").forEach(sel => sel.onchange = async () => {
      const id = sel.dataset.bankLink, v = sel.value;
      if (!v) return;
      if (v === "__all") { ui.bankAll = id; draw(target, w); return; }
      if (v === "__new") {
        // Conta nova já preenchida com a conta parecida (ex.: internet de outro carregador).
        const h = outRow(id)?.hint;
        ui.bankNew = id; ui.bankNewForm = h ? { name: h.name, supplier: h.supplier, category: h.category || "Outros custos" } : {};
        draw(target, w); return;
      }
      if (v === "__ignore") { const note = await UBY.prompt({ title: "Não é uma conta", text: "Motivo (opcional)", placeholder: "Ex.: transferência entre contas, retirada de sócio" }) ; if (note === null) { sel.value = ""; return; } saveLinks("Saída marcada como não sendo conta", l => { l[id] = { ignore: true, note: note.trim() }; }); }
      else { const t = outRow(id); if (!t) return; run(target, w, "Conciliação", () => confirmTx(t, [v])); }
    });
    target.querySelectorAll("[data-bn]").forEach(el => el.onchange = () => { ui.bankNewForm = { ...(ui.bankNewForm || {}), [el.dataset.bn]: el.value }; });
    target.querySelectorAll("[data-bank-new-cancel]").forEach(b => b.onclick = () => { ui.bankNew = ""; ui.bankNewForm = null; draw(target, w); });
    target.querySelectorAll("[data-bank-new-save]").forEach(btn => btn.onclick = () => {
      const tx = (data.bank?.transactions || []).find(t => t.id === btn.dataset.bankNewSave); if (!tx) return;
      const f = { category: "Internet / dados", name: tx.description, supplier: tx.description, ...(ui.bankNewForm || {}) };
      target.querySelectorAll("[data-bn]").forEach(el => { f[el.dataset.bn] = el.value; });
      const central = f.target === CENTRAL, opt = central ? { value: "", dataset: {} } : schedTargets(w).find(o => o.value === f.target);
      if (!opt || !String(f.name || "").trim()) { UBY.toast("Escolha de quem é a conta e dê um nome a ela.", "warn"); return; }
      const mk = tx.date.slice(0, 7), value = Math.round(-tx.amount * 100) / 100;
      ui.bankNew = ""; ui.bankNewForm = null;
      run(target, w, `Conta "${f.name}" lançada e vinculada (${fmt.brl(value)})`, async () => {
        await resyncMatrix(w);
        const [workId] = String(opt.value).split("::");
        const id = `p${Date.now().toString(36)}`;
        const item = w.matrizNormalizeCost({ id, name: String(f.name).trim(), amount: value, scheduledPayment: true, costKind: "recurring", installments: 1, coverageMonths: 1,
          category: f.category, supplier: String(f.supplier || "").trim(), startMonth: mk, endMonth: mk, dueDay: Number(tx.date.slice(8, 10)), allocation: "equal", enabled: true,
          paymentLedger: { [mk]: { status: "paid", paidAt: `${tx.date}T12:00:00`, updatedAt: new Date().toISOString() } },
          targets: central ? [] : [{ scope: opt.value, workId, station: opt.dataset.station || "", workName: opt.dataset.workName || "", startMonth: mk, share: 100 }] });
        w.saveMatrizCosts([...w.loadMatrizCosts(), item]);
        await awaitMatrixSave(w);
        // Vincula e aprende: a mesma descrição do banco vai sugerir esta conta nos próximos meses.
        const nk = window.UBY_BANK.norm(tx.description);
        await w.UBY_SUPABASE.saveBankData(p => ({ statements: [], transactions: [], ...p, links: { ...(p.links || {}), [tx.id]: { bill: `${id}|${mk}` } },
          rules: { ...(p.rules || {}), [nk]: [...new Set([...((p.rules || {})[nk] || []), id])].slice(-20) } }), { acao: "bank_new_bill" });
        return "salvo";
      });
    });
    target.querySelectorAll("[data-bank-unlink]").forEach(b => b.onclick = () => saveLinks("Vínculo desfeito", l => { delete l[b.dataset.bankUnlink]; }));
    // --- repasse à área ---
    if ($("#pmArCharger")) $("#pmArCharger").onchange = e => { ui.arCharger = e.target.value; ui.arForm = null; draw(target, w); };
    target.querySelectorAll("[data-ar]").forEach(el => el.onchange = () => { ui.arForm[el.dataset.ar] = el.type === "checkbox" ? el.checked : el.dataset.ar === "dueDay" ? Number(el.value || 10) : el.value; draw(target, w); });
    target.querySelectorAll("[data-ar-split-clear]").forEach(b => b.onclick = () => { ui.arForm.splitAtSourceFrom = ""; draw(target, w); });
    const arCtx = () => { const c = data.chargers.find(x => x.key === ui.arCharger); const a = UBY.state.api.areaAccount(c.workId, c.station); return { c, a }; };
    const arSave = (label, mutate) => { const { c, a } = arCtx(); const next = mutate({ reimburseEnergy: a.config.reimburseEnergy, payee: a.config.payee, payeeEmail: a.config.payeeEmail || "", dueDay: a.config.dueDay, splitAtSourceFrom: a.config.splitAtSourceFrom || "", showSessions: !!a.config.showSessions, showAvgTime: !!a.config.showAvgTime, showClients: !!a.config.showClients, showOccTime: !!a.config.showOccTime, showOccupancy: !!a.config.showOccupancy, showPeak: !!a.config.showPeak, showNewClients: !!a.config.showNewClients, showDaily: !!a.config.showDaily, energyByHost: !!a.config.energyByHost, paid: { ...(a.config.paid || {}) }, paidInfo: { ...(a.config.paidInfo || {}) }, adjust: { ...(a.config.adjust || {}) } });
      run(target, w, `${label} · ${c.station}`, async () => { await saveChargerField(w, c.workId, c.station, c.workName, "areaAccount", next); ui.arForm = null; return "salvo"; }); };
    // --- tarifa pela fatura do posto (reembolso) ---
    if ($("#pmPiPdf")) $("#pmPiPdf").onchange = async e => {
      const file = e.target.files?.[0]; if (!file) return;
      ui.piRead = { ok: false, error: "lendo…", file: file.name }; draw(target, w);
      const res = await window.UBY_COPEL.read(file);
      ui.piRead = { ...res, file: file.name }; ui.piFile = res.ok ? file : null;
      draw(target, w);
    };
    if ($("#pmPiMonth")) $("#pmPiMonth").onchange = e => { ui.piMonth = e.target.value; draw(target, w); };
    if ($("#pmPiSave")) $("#pmPiSave").onclick = async () => {
      const { c } = arCtx();
      const f = ui.piRead?.fields, rate = Number(f?.energyRate) || 0, mk = ui.piMonth;
      if (!(rate > 0) || !/^\d{4}-\d{2}$/.test(mk || "")) return;
      if ((Object.keys(ui.edits).length || ui.rules) && !await UBY.confirm({ title: "Descartar as alterações?", text: "Há alterações não salvas em Por carregador. Elas se perdem e a tarifa da fatura é gravada.", ok: "Descartar e gravar", danger: true })) return;
      run(target, w, `Tarifa da fatura do posto · ${c.station} · ${mk}`, async () => {
        await resyncMatrix(w);
        await openCharger(w, c.key, mk);
        ui.edits = { financeEnergyCost: String(rate) }; ui.rules = null;
        await E().salvarCompetencia(curMk, ui.edits, ui.rules);
        ui.edits = {}; ui.charger = c.key; ui.month = mk;
        let saved = "";
        if (ui.piFile) {
          const doc = await w.UBY_SUPABASE.createFinanceDocument({ scope: "charger", workId: c.workId, competenceKey: mk, supplier: "Copel", category: "Energia",
            documentNumber: f.nfNumber || "", documentType: "fatura", amount: Number(f.copelAmount) || 0, dueDate: f.dueDate || null, status: "pending",
            notes: `Fatura do posto ${f.ref || ""}${f.uc ? ` · UC ${f.uc}` : ""} · tarifa de energia com tributos R$ ${rate}/kWh aplicada em ${mk} (reembolso ao local)` }, ui.piFile);
          if (doc?.id) saved = " · fatura guardada em Documentos";
        }
        ui.piRead = null; ui.piFile = null;
        return `tarifa R$ ${rate.toLocaleString("pt-BR", { maximumFractionDigits: 6 })}/kWh gravada em ${mk}${saved}`;
      });
    };
    // --- reembolso de energia recebido (lava car) ---
    const rbCtx = () => data.chargers.find(x => x.key === ui.charger);
    if ($("#pmRbSave")) $("#pmRbSave").onclick = () => {
      const c = rbCtx(), val = id => String($(id)?.value || "").trim();
      const mk = val("#pmRbMonth"), kwh = Number(val("#pmRbKwh").replace(",", ".")), rate = Number(val("#pmRbRate").replace(",", ".")) || 0;
      if (!/^\d{4}-\d{2}$/.test(mk) || !(kwh > 0)) { UBY.toast("Informe a competência e os kWh reembolsados.", "warn"); return; }
      const payer = val("#pmRbPayer") || "Lava Car", due = val("#pmRbDue"), note = val("#pmRbNote");
      run(target, w, `Reembolso de energia · ${c.station} · ${mk}`, async () => {
        await saveChargerField(w, c.workId, c.station, c.workName, "energyReimb", cur => {
          const months = { ...(cur?.months || {}) }, prev = months[mk] || {};
          months[mk] = { ...prev, kwh, rate: rate > 0 ? rate : 0, dueDate: due, note };
          return { ...(cur || {}), payer, months };
        });
        return `${kwh} kWh em ${mk} (${payer})`;
      });
    };
    target.querySelectorAll("[data-rb-pdf]").forEach(b => b.onclick = () => { const c = rbCtx(); UBY.reports.reembolso(c.workId, c.station, b.dataset.rbPdf); });
    target.querySelectorAll("[data-rb-paid]").forEach(b => b.onclick = async () => {
      const c = rbCtx(), mk = b.dataset.rbPaid, on = b.dataset.rbOn === "1";
      const d = on ? (await UBY.prompt({ title: "Reembolso recebido", text: "Data do recebimento.", type: "date", value: new Date().toISOString().slice(0, 10) }) || "") : "";
      if (on && !/^\d{4}-\d{2}-\d{2}$/.test(d)) return;
      run(target, w, `Reembolso ${mk} ${on ? "recebido" : "reaberto"} · ${c.station}`, async () => {
        await saveChargerField(w, c.workId, c.station, c.workName, "energyReimb", cur => {
          const months = { ...(cur?.months || {}) };
          if (months[mk]) months[mk] = { ...months[mk], paidAt: d };
          return { ...(cur || {}), months };
        });
        return "salvo";
      });
    });
    if ($("#pmArSave")) $("#pmArSave").onclick = () => arSave("Regra do repasse à área", cfg => ({ ...cfg, reimburseEnergy: !!ui.arForm.reimburseEnergy, payee: String(ui.arForm.payee || "").trim() || cfg.payee, payeeEmail: String(ui.arForm.payeeEmail || "").trim().toLowerCase(), dueDay: Math.min(Math.max(Number(ui.arForm.dueDay) || 10, 1), 28), splitAtSourceFrom: /^\d{4}-\d{2}$/.test(ui.arForm.splitAtSourceFrom || "") ? ui.arForm.splitAtSourceFrom : "", showSessions: !!ui.arForm.showSessions, showAvgTime: !!ui.arForm.showAvgTime, showClients: !!ui.arForm.showClients, showOccTime: !!ui.arForm.showOccTime, showOccupancy: !!ui.arForm.showOccupancy, showPeak: !!ui.arForm.showPeak, showNewClients: !!ui.arForm.showNewClients, showDaily: !!ui.arForm.showDaily, energyByHost: !!ui.arForm.energyByHost }));
    target.querySelectorAll("[data-ar-pay-open]").forEach(b => b.onclick = () => { ui.arPay = ui.arPay === b.dataset.arPayOpen ? "" : b.dataset.arPayOpen; ui.arAdjust = ""; draw(target, w); });
    target.querySelectorAll("[data-ar-pay-cancel]").forEach(b => b.onclick = () => { ui.arPay = ""; draw(target, w); });
    target.querySelectorAll("[data-ar-pay]").forEach(b => b.onclick = () => {
      const mk = b.dataset.arPay;
      const d = target.querySelector(`[data-ar-date="${mk}"]`)?.value || new Date().toISOString().slice(0, 10);
      const input = target.querySelector("[data-ar-pay-amount]");
      const due = Number(input?.dataset.due || 0);
      const amount = Math.round(Number(String(input?.value || "").replace(",", ".")) * 100) / 100;
      if (!Number.isFinite(amount) || amount < 0) { UBY.toast("Informe o valor pago.", "warn"); return; }
      const diff = Math.round((due - amount) * 100) / 100;
      const diffMode = target.querySelector("[data-ar-pay-diff]")?.value === "drop" ? "drop" : "next";
      ui.arPay = "";
      const label = diff ? `Repasse ${mk} pago ${fmt.brl(amount)} em ${d} · diferença ${fmt.brl(diff)} ${diffMode === "next" ? "para o mês seguinte" : "zerada"}` : `Repasse ${mk} pago em ${d}`;
      arSave(label, cfg => ({ ...cfg, paid: { ...cfg.paid, [mk]: d }, paidInfo: { ...cfg.paidInfo, [mk]: { amount, due, diff, diffMode } } }));
    });
    target.querySelectorAll("[data-ar-unpay]").forEach(b => b.onclick = async () => { const mk = b.dataset.arUnpay; if (!await UBY.confirm({ title: "Desfazer o pagamento deste repasse?", text: "A diferença levada ao mês seguinte também sai.", ok: "Desfazer", danger: true })) return; arSave(`Repasse ${mk} reaberto`, cfg => { const paid = { ...cfg.paid }, paidInfo = { ...cfg.paidInfo }; delete paid[mk]; delete paidInfo[mk]; return { ...cfg, paid, paidInfo }; }); });
    target.querySelectorAll("[data-ar-adj]").forEach(b => b.onclick = () => { ui.arAdjust = ui.arAdjust === b.dataset.arAdj ? "" : b.dataset.arAdj; ui.arPay = ""; draw(target, w); });
    target.querySelectorAll("[data-ar-adj-cancel]").forEach(b => b.onclick = () => { ui.arAdjust = ""; draw(target, w); });
    target.querySelectorAll("[data-ar-adj-save]").forEach(b => b.onclick = () => {
      const mk = b.dataset.arAdjSave;
      const total = Number(String(target.querySelector("[data-ar-adj-total]")?.value || "").replace(",", "."));
      if (!Number.isFinite(total)) { UBY.toast("Informe um valor válido.", "warn"); return; }
      const note = String(target.querySelector("[data-ar-adj-note]")?.value || "").trim();
      ui.arAdjust = "";
      arSave(`Repasse ${mk} ajustado para ${fmt.brl(total)}`, cfg => ({ ...cfg, adjust: { ...cfg.adjust, [mk]: { ...cfg.adjust[mk], total: Math.round(total * 100) / 100, note } } }));
    });
    target.querySelectorAll("[data-ar-adj-clear]").forEach(b => b.onclick = () => { const mk = b.dataset.arAdjClear; ui.arAdjust = ""; arSave(`Repasse ${mk} voltou ao calculado`, cfg => { const adjust = { ...cfg.adjust }; delete adjust[mk]; return { ...cfg, adjust }; }); });
    const arReport = mk => { const { c } = arCtx(); UBY.reports.area(c.workId, c.station, mk); };
    if ($("#pmArReport")) $("#pmArReport").onclick = () => arReport("");
    target.querySelectorAll("[data-ar-rep]").forEach(b => b.onclick = () => arReport(b.dataset.arRep));
    // --- faturas de energia ---
    if ($("#pmEnCharger")) $("#pmEnCharger").onchange = async e => { if (ui.enDraft && !await UBY.confirm({ title: "Descartar as faturas?", text: "As que ainda não foram salvas se perdem.", ok: "Descartar", danger: true })) { e.target.value = ui.enCharger; return; } ui.enCharger = e.target.value; ui.enDraft = null; ui.enForm = null; ui.enRead = null; ui.enPendingFile = null; ui.enFiles = {}; draw(target, w); };
    const followEnCharger = () => {
      if (ui.tab !== "carregador" || !ui.enCharger || ui.enCharger === ui.charger) return;
      const keep = { enForm: ui.enForm, enRead: ui.enRead, enPendingFile: ui.enPendingFile }, k = ui.enCharger;
      selectCharger(k); Object.assign(ui, keep); ui.enCharger = k;
    };
    const enStored = () => { const [wid, st] = ui.enCharger.split("|"); return UBY.state.api.energyInvoices(wid, st)?.stored || []; };
    target.querySelectorAll("[data-ef]").forEach(el => el.onchange = () => { ui.enForm[el.dataset.ef] = el.type === "checkbox" ? el.checked : el.value; draw(target, w); });
    // PDF da Copel da UC da usina (geradora): o valor dela vira o "custo da UC da usina" da fatura.
    if ($("#pmEnUsinaPdf")) $("#pmEnUsinaPdf").onchange = async e => {
      const file = e.target.files?.[0] || null; ui.enPendingUsina = file;
      if (file && window.UBY_COPEL) { try { const r = await window.UBY_COPEL.read(file); if (r.ok && r.fields?.copelAmount > 0) { ui.enForm.ucGenAmount = r.fields.copelAmount; ui.enRead = { ok: true, file: file.name, msg: `Copel da UC da usina ${r.fields.uc || ""} · ${r.fields.ref || ""} · R$ ${r.fields.copelAmount.toFixed(2).replace(".", ",")}${r.fields.creditBalance ? ` · saldo de créditos ${r.fields.creditBalance.toLocaleString("pt-BR")} kWh` : ""}`, notes: [] }; } } catch (_) {} }
      draw(target, w);
    };
    target.querySelectorAll("[data-en-edit]").forEach(b => b.onclick = () => { const it = (ui.enDraft || enStored()).find(i => i.id === b.dataset.enEdit); if (it) { ui.enForm = { ...it }; draw(target, w); } });
    target.querySelectorAll("[data-en-del]").forEach(b => b.onclick = async () => {
      const cur = ui.enDraft || enStored(); const it = cur.find(i => i.id === b.dataset.enDel);
      if (!it || !await UBY.confirm({ title: `Tirar a fatura ${it.ref || it.start} da lista?`, text: "Só grava ao clicar em Salvar faturas.", ok: "Tirar", danger: true })) return;
      ui.enDraft = cur.filter(i => i.id !== it.id); if (ui.enForm?.id === it.id) ui.enForm = null; draw(target, w);
    });
    if ($("#pmEnPdf")) $("#pmEnPdf").onchange = async e => {
      const file = e.target.files?.[0];
      if (!file) return;
      ui.enRead = { ok: true, file: file.name, msg: "Lendo o PDF…" }; draw(target, w);
      const res = await window.UBY_COPEL.read(file);
      if (!res.ok) { ui.enRead = { ok: false, file: file.name, error: res.error }; draw(target, w); return; }
      applyCopelRead(res, file, data.chargers);
      followEnCharger();
      draw(target, w);
    };
    if ($("#pmEnNew")) $("#pmEnNew").onclick = () => { ui.enForm = null; ui.enRead = null; ui.enPendingFile = null; draw(target, w); };
    if ($("#pmEnDiscard")) $("#pmEnDiscard").onclick = () => { ui.enDraft = null; ui.enForm = null; ui.enRead = null; ui.enPendingFile = null; ui.enFiles = {}; draw(target, w); };
    if ($("#pmEnApply")) $("#pmEnApply").onclick = () => {
      const cur = (ui.enDraft || enStored()).slice();
      const inv = cleanInvoice(ui.enForm);
      const problems = invoiceProblems(inv, cur);
      if (problems.length) { UBY.alert({ title: "Falta corrigir", text: problems.map(p => `• ${p}`).join("\n") }); return; }
      const idx = cur.findIndex(i => i.id === inv.id);
      if (idx >= 0) cur[idx] = inv; else cur.push(inv);
      if (ui.enPendingFile) { ui.enFiles = { ...(ui.enFiles || {}), [inv.id]: ui.enPendingFile }; ui.enPendingFile = null; }
      if (ui.enPendingUsina) { ui.enFilesUsina = { ...(ui.enFilesUsina || {}), [inv.id]: ui.enPendingUsina }; ui.enPendingUsina = null; }
      ui.enDraft = cur.sort((a, b) => a.start.localeCompare(b.start)); ui.enForm = null; ui.enRead = null; draw(target, w);
    };
    if ($("#pmEnSave")) $("#pmEnSave").onclick = () => {
      const c = data.chargers.find(x => x.key === ui.enCharger); if (!c || !ui.enDraft) return;
      const list = ui.enDraft.map(i => ({ ...i }));
      const files = ui.enFiles || {}, usinaFiles = ui.enFilesUsina || {};
      run(target, w, `Faturas de energia · ${c.station}`, async () => {
        // Primeiro guarda os PDFs (privados, em Documentos do carregador); depois a lista com o vínculo.
        let sent = 0;
        for (const inv of list) {
          const file = files[inv.id];
          if (!file) continue;
          const doc = await w.UBY_SUPABASE.createFinanceDocument({
            scope: "charger", workId: c.workId, competenceKey: inv.ref || String(inv.end).slice(0, 7), supplier: "Copel", category: "Energia",
            documentNumber: inv.nfNumber || "", documentType: "fatura", amount: Number(inv.copelAmount) || 0, dueDate: inv.dueDate || null,
            status: inv.paidAt ? "paid" : "pending", notes: `Fatura de energia ${inv.ref || ""} · ${c.station}${inv.uc ? ` · UC ${inv.uc}` : ""} · leitura ${inv.start} a ${inv.end}`
          }, file);
          inv.documentId = doc?.id || inv.documentId || "";
          sent++;
        }
        // Fatura da usina (conta dividida com o local): guardada junto da fatura de energia.
        for (const inv of list) {
          const file = usinaFiles[inv.id];
          if (!file) continue;
          const doc = await w.UBY_SUPABASE.createFinanceDocument({
            scope: "charger", workId: c.workId, competenceKey: inv.ref || String(inv.end).slice(0, 7), supplier: "Copel (UC da usina)", category: "Energia",
            documentNumber: "", documentType: "fatura", amount: Number(inv.ucGenAmount) || 0, dueDate: inv.leaseDueDate || inv.dueDate || null,
            status: inv.leasePaidAt ? "paid" : "pending", notes: `Fatura da usina ${inv.ref || ""} · ${c.station} · rateio pelo consumo`
          }, file);
          inv.leaseDocumentId = doc?.id || inv.leaseDocumentId || "";
          sent++;
        }
        const msg = await saveInvoices(w, c.workId, c.station, c.workName, list);
        ui.enDraft = null; ui.enForm = null; ui.enFiles = {}; ui.enFilesUsina = {}; ui.enRead = null;
        // Boleto de energia lançado antes da fatura (virou pagamento programado): a fatura absorve ele.
        const absorbed = [];
        const parts = list.filter(i => !i.shared).flatMap(inv => {
          const lease = Number(inv.leaseAmount) > 0 ? Math.round(Number(inv.leaseAmount) * 100) / 100 : Math.round((Number(inv.leaseKWh) || 0) * (Number(inv.leaseRate) || 0) * 100) / 100;
          return [["Copel", Number(inv.copelAmount) || 0, inv.dueDate], ["Arrendamento de energia", lease, inv.leaseDueDate || inv.dueDate]]
            .filter(([, amount, due]) => amount > 0 && due).map(([name, amount, due]) => ({ key: `energia-${inv.id}-${name}|${String(due).slice(0, 7)}`, amount, due, label: `${name} · fatura ${inv.ref || inv.start}` }));
        });
        const sameSt = b => (String(b.workId) === String(c.workId) || !b.workId) && normSt(b.station) === normSt(c.station);
        for (const part of parts) {
          const dup = (data.bills || []).find(b => billSched(b) && !b.paid && sameSt(b) && Math.abs(Number(b.amount) - part.amount) < 0.05
            && Math.abs(new Date(`${b.due}T12:00:00`) - new Date(`${part.due}T12:00:00`)) / 86400000 <= 15 && !absorbed.some(a => a.key === b.key));
          if (!dup) continue;
          await mergeSchedInto(w, dup, part.key);
          absorbed.push({ key: dup.key, txt: `"${dup.name}" → ${part.label}` });
        }
        const abs = absorbed.length ? ` · pagamento programado igual mesclado na fatura: ${absorbed.map(a => a.txt).join(", ")}` : "";
        return `${sent ? `${msg} · ${sent} PDF(s) guardado(s)` : msg}${abs}`;
      });
    };
    // --- por carregador ---
    // Anterior / próximo carregador, na ordem do seletor (mesma confirmação de alterações não salvas).
    target.querySelectorAll("[data-charger-step]").forEach(b => b.onclick = async () => {
      const keys = [...(($("#pmCharger") || {}).options || [])].map(o => o.value);
      if (keys.length < 2) return;
      if ((dirty() || ui.enDraft) && !await UBY.confirm({ title: "Descartar as alterações?", text: "O que você mudou e ainda não salvou se perde.", ok: "Descartar", danger: true })) return;
      const i = keys.indexOf(ui.charger);
      selectCharger(keys[(i + Number(b.dataset.chargerStep) + keys.length) % keys.length]); draw(target, w);
    });
    if ($("#pmCharger")) $("#pmCharger").onchange = async e => { if ((dirty() || ui.enDraft) && !await UBY.confirm({ title: "Descartar as alterações?", text: "O que você mudou e ainda não salvou se perde.", ok: "Descartar", danger: true })) { e.target.value = ui.charger; return; } selectCharger(e.target.value); draw(target, w); };
    target.querySelectorAll("[data-jump]").forEach(b => b.onclick = () => { const el = target.querySelector(`#${b.dataset.jump}`); if (!el) return; if (el.tagName === "DETAILS") el.open = true; el.scrollIntoView({ behavior: "smooth", block: "start" }); });
    const ccCharger = () => data.chargers.find(x => x.key === ui.charger);
    if ($("#ccNewOpen")) $("#ccNewOpen").onclick = () => { ui.ncOpen = true; ui.focus = "nc"; draw(target, w); };
    if ($("#ccNewBox")) $("#ccNewBox").addEventListener("toggle", e => { ui.ncOpen = e.target.open; });
    if ($("#ccDocBox")) $("#ccDocBox").addEventListener("toggle", e => { ui.docOpen = e.target.open; });
    target.querySelectorAll("[data-nc]").forEach(el => {
      el.onchange = () => { ui.nc[el.dataset.nc] = el.value; if (["kind", "costKind", "basis"].includes(el.dataset.nc)) { if (el.dataset.nc === "kind") ui.nc.payOnly = false; draw(target, w); } };
      el.oninput = () => { ui.nc[el.dataset.nc] = el.value; const calc = $("#ccNcCalc"); if (calc) calc.innerHTML = installmentCalc({ amount: ui.nc.amount, installments: ui.nc.installments, coverage: ui.nc.coverage, startMonth: ui.nc.startMonth }); };
    });
    target.querySelectorAll("[data-cc-sync]").forEach(b => b.onclick = async () => {
      const c = ccCharger(); const [idx, amount] = b.dataset.ccSync.split("|"); const r = data.form.cost[Number(idx)]; if (!c || !r) return;
      if (dirty()) { UBY.toast("Salve ou descarte antes as alterações do contrato e dos custos.", "warn"); return; }
      if (!await UBY.confirm({ title: `Usar ${fmt.brl(Number(amount))} no resultado?`, text: `"${r.label}" de ${c.station}, a partir de ${UBY.state.api?.monthName?.(ui.month) || ui.month}.`, ok: "Usar" })) return;
      run(target, w, `${r.label} · ${c.station}`, async () => { await saveChargerRules(w, c, ui.month, x => { x.cost[Number(idx)].value = Number(amount); }); return `${fmt.brl(Number(amount))}/mês a partir de ${ui.month}`; });
    });
    if ($("#ofFeeSave")) $("#ofFeeSave").onclick = () => {
      const c = ccCharger(), v = k => target.querySelector(`[data-of-fee="${k}"]`);
      const fee = { enabled: v("enabled").checked, label: v("label").value.trim() || "Adicional por ocupação", payee: v("payee").value.trim(), amount: Number(v("amount").value), threshold: Number(v("threshold").value), from: v("from").value, dueDay: Number(v("dueDay").value) || 10 };
      if (!c || !(fee.amount > 0) || v("threshold").value === "" || !(fee.threshold >= 0) || !/^\d{4}-\d{2}$/.test(fee.from)) { UBY.toast("Informe o limite, o valor e o mês de início.", "err"); return; }
      run(target, w, `Custo por ocupação · ${c.station}`, async () => { await saveChargerField(w, c.workId, c.station, c.workName, "occupancyFee", cur => ({ ...(cur || {}), ...fee })); return `acima de ${fee.threshold}%: ${fmt.brl(fee.amount)}`; });
    };
    target.querySelectorAll("[data-cc-zero]").forEach(b => b.onclick = () => { ui.ccShowZero = !ui.ccShowZero; draw(target, w); });
    if ($("#ccNewReset")) $("#ccNewReset").onclick = () => { ui.nc = null; ui.ncOpen = false; draw(target, w); };
    target.querySelectorAll("[data-cc-mkpay]").forEach(b => b.onclick = () => {
      const r = (ui.rules || data.form).cost[Number(b.dataset.ccMkpay)]; if (!r) return;
      ui.nc = { kind: "monthly", payOnly: true, name: r.label, supplier: "", category: /internet|dados|chip/i.test(r.label) ? "Internet / dados" : /alug|loca/i.test(r.label) ? "Locação / aluguel" : /segur/i.test(r.label) ? "Seguro" : /manut/i.test(r.label) ? "Manutenção" : "Outros custos", amount: r.value, dueDay: 11, startMonth: ui.month, endMonth: "", basis: "fixed", costKind: "recurring", installments: 1, coverage: 12 };
      ui.ncOpen = true; ui.focus = "nc"; draw(target, w);
    });
    target.querySelectorAll("[data-cc-toresult]").forEach(b => b.onclick = async () => {
      const c = ccCharger(); const i = w.loadMatrizCosts().find(x => x.id === b.dataset.ccToresult); if (!c || !i) return;
      if (dirty()) { UBY.toast("Salve ou descarte antes as alterações do contrato e dos custos.", "warn"); return; }
      if (!await UBY.confirm({ title: `Incluir "${i.name}" no resultado?`, text: `${fmt.brl(i.amount)} por mês em ${c.station}, a partir de ${UBY.state.api?.monthName?.(ui.month) || ui.month}.`, ok: "Incluir" })) return;
      const k = costKindOf(`${i.name} ${i.category}`);
      run(target, w, `${i.name} no resultado · ${c.station}`, async () => {
        await saveChargerRules(w, c, ui.month, r => {
          const slot = k >= 0 ? r.cost.find(x => !(Number(x.value) > 0) && !x.custom && costKindOf(`${x.id} ${x.label}`) === k) : null;
          if (slot) Object.assign(slot, { enabled: true, basis: "fixed", value: Number(i.amount) }); else r.cost.push(newRule(i.name, "fixed", i.amount));
        });
        return `${fmt.brl(i.amount)}/mês a partir de ${ui.month}`;
      });
    });
    if ($("#ccNewSave")) $("#ccNewSave").onclick = () => {
      const c = ccCharger(), n = ui.nc; if (!c || !n) return;
      const name = String(n.name || "").trim(), amount = Number(String(n.amount).replace(",", "."));
      if (!name || !(amount > 0)) { UBY.toast("Informe o nome e o valor.", "warn"); return; }
      if (dirty()) { UBY.toast("Salve ou descarte antes as alterações do contrato e dos custos (botões no topo).", "warn"); return; }
      const start = /^\d{4}-\d{2}$/.test(n.startMonth || "") ? n.startMonth : ui.month;
      if (n.kind === "monthly") {
        const payTarget = payTargetFor(w, c).value;
        if (!payTarget) { UBY.toast("Não achei este carregador na lista de contas mensais.", "err"); return; }
        run(target, w, `Conta mensal ${name} · ${c.station}`, async () => {
          const fb = await addScheduled(w, { target: payTarget, name, supplier: n.supplier, category: n.category, amount, dueDay: Number(n.dueDay) || 11, startMonth: start, endMonth: n.endMonth || "" }, ui.month);
          let res = "";
          if (!n.payOnly) { const m = data.months.includes(start) ? start : ui.month; await saveChargerRules(w, c, m, r => r.cost.push(newRule(name, "fixed", amount))); res = ` · no resultado a partir de ${m}`; }
          ui.nc = null; ui.ncOpen = false;
          return `${fb || "conta criada"}${res}`;
        });
      } else if (n.kind === "result") {
        run(target, w, `Custo ${name} · ${c.station}`, async () => { await saveChargerRules(w, c, ui.month, r => r.cost.push(newRule(name, n.basis || "fixed", amount))); ui.nc = null; ui.ncOpen = false; return `no resultado a partir de ${ui.month}`; });
      } else {
        const scope = matrixScopeFor(w, c, start);
        if (!scope) { UBY.toast("Este carregador não está entre os ativos UBY dessa competência: não dá para lançar boleto próprio nele.", "err"); return; }
        run(target, w, `Custo ${name} · ${c.station}`, async () => {
          const fb = await saveMatrixCost(w, { name, amount, category: n.category, supplier: n.supplier, kind: n.costKind, installments: n.installments, coverage: n.coverage, startMonth: start, endMonth: n.endMonth || "", dueDay: Number(n.dueDay) || 1, method: "equal", shares: "", documentRef: "", notes: `Exclusivo de ${c.station}`, targets: [scope] }, start, "");
          ui.nc = null; ui.ncOpen = false;
          return fb || "salvo";
        });
      }
    };
    if ($("#pmMonth")) $("#pmMonth").onchange = async e => { if (dirty() && !await UBY.confirm({ title: "Descartar as alterações?", text: "O que você mudou e ainda não salvou se perde.", ok: "Descartar", danger: true })) { e.target.value = ui.month; return; } ui.month = e.target.value; ui.edits = {}; ui.rules = null; draw(target, w); };
    target.querySelectorAll("[data-ctl]").forEach(el => el.onchange = () => { ui.edits[el.dataset.ctl] = el.value; draw(target, w); });
    const ensureRules = () => { if (!ui.rules) ui.rules = { cost: data.form.cost.map(r => ({ ...r })), revenue: data.form.revenue.map(r => ({ ...r })) }; };
    target.querySelectorAll("[data-rule]").forEach(el => el.onchange = () => { ensureRules(); const [kind, i, fieldName] = el.dataset.rule.split("|"); const r = ui.rules[kind][Number(i)]; r[fieldName] = fieldName === "enabled" ? el.checked : fieldName === "value" ? Number(el.value || 0) : el.value; draw(target, w); });
    target.querySelectorAll("[data-rule-add]").forEach(b => b.onclick = () => { ensureRules(); const kind = b.dataset.ruleAdd; ui.rules[kind].push({ id: `custom-${kind}-${Date.now()}`, label: kind === "revenue" ? "Nova receita" : "Novo custo", enabled: true, basis: "fixed", value: 0, scope: "operational", custom: true }); draw(target, w); });
    target.querySelectorAll("[data-rule-del]").forEach(b => b.onclick = () => { ensureRules(); const [kind, i] = b.dataset.ruleDel.split("|"); ui.rules[kind].splice(Number(i), 1); draw(target, w); });
    if ($("#pmSimulate")) $("#pmSimulate").onclick = () => draw(target, w);
    if ($("#pmDiscard")) $("#pmDiscard").onclick = () => { ui.edits = {}; ui.rules = null; draw(target, w); };
    if ($("#pmSave")) $("#pmSave").onclick = () => run(target, w, `Parâmetros ${data.chargers.find(x => x.key === ui.charger)?.station || ""} · ${ui.month}`, async () => {
      await resyncMatrix(w); // a gravação também atualiza os pagamentos de energia da matriz
      const msg = await E().salvarCompetencia(curMk, ui.edits, ui.rules);
      ui.edits = {}; ui.rules = null;
      return msg || "competência salva";
    });
    // --- matriz ---
    if ($("#pmMatrixMonth")) $("#pmMatrixMonth").onchange = e => { ui.matrixMonth = e.target.value; ui.costForm = null; draw(target, w); };
    target.querySelectorAll("[data-cf]").forEach(el => {
      el.onchange = () => { ui.costForm[el.dataset.cf] = el.value; if (["method", "startMonth", "kind"].includes(el.dataset.cf)) draw(target, w); };
      // Conta do parcelado atualiza enquanto digita, sem redesenhar a tela.
      el.oninput = () => { ui.costForm[el.dataset.cf] = el.value; const calc = $("#pmCostCalc"); if (calc) calc.innerHTML = installmentCalc(ui.costForm); };
    });
    target.querySelectorAll("[data-cf-target]").forEach(el => el.onchange = () => { const s = el.dataset.cfTarget; ui.costForm.targets = el.checked ? [...new Set([...ui.costForm.targets, s])] : ui.costForm.targets.filter(x => x !== s); });
    target.querySelectorAll("[data-cost-edit]").forEach(b => b.onclick = () => { ui.editingCost = b.dataset.costEdit; ui.costForm = null; draw(target, w); });
    if ($("#pmCostCancel")) $("#pmCostCancel").onclick = () => { ui.editingCost = ""; ui.costForm = null; draw(target, w); };
    if ($("#pmCostSave")) $("#pmCostSave").onclick = () => {
      const f = ui.costForm;
      if (!String(f.name || "").trim() || !(Number(f.amount) > 0)) { log("Custo da matriz: informe nome e valor.", "bad"); draw(target, w); return; }
      run(target, w, `Custo da matriz ${f.name}`, async () => {
        const fb = await saveMatrixCost(w, f, ui.matrixMonth || data.months.at(-1) || "", ui.editingCost);
        ui.editingCost = ""; ui.costForm = null;
        return fb || "salvo na nuvem";
      });
    };
    target.querySelectorAll("[data-cost-off]").forEach(b => b.onclick = () => run(target, w, "Desativar custo", async () => { await resyncMatrix(w); w.removeMatrizCost(b.dataset.costOff); return await awaitMatrixSave(w); }));
    target.querySelectorAll("[data-cost-del]").forEach(b => b.onclick = async () => {
      const item = w.loadMatrizCosts().find(c => c.id === b.dataset.costDel);
      if (!item || !await UBY.confirm({ title: `Excluir "${item.name}" de vez?`, text: `O custo sai do rateio de todas as competências.\nPara manter o histórico, use "Desativar".`, ok: "Excluir", danger: true })) return;
      run(target, w, `Excluir custo ${item.name}`, async () => { await resyncMatrix(w); w.deleteMatrizCost(item.id); return await awaitMatrixSave(w); });
    });
    // --- pagamentos ---
    if ($("#pmPayMonth")) $("#pmPayMonth").onchange = e => { if (/^\d{4}-\d{2}$/.test(e.target.value)) { ui.payMonth = e.target.value; draw(target, w); } };
    target.querySelectorAll("[data-pay]").forEach(b => b.onclick = () => { const [id, status] = b.dataset.pay.split("|"); run(target, w, status === "paid" ? "Marcar pago" : "Reabrir pagamento", async () => { await resyncMatrix(w); w.setScheduledPaymentStatus(id, ui.payMonth, status); return await awaitMatrixSave(w); }); });
    target.querySelectorAll("[data-pf]").forEach(el => el.onchange = () => { ui.payForm[el.dataset.pf] = el.value; });
    if ($("#pmPayAdd")) $("#pmPayAdd").onclick = () => {
      const p = ui.payForm;
      if (!p.target || !String(p.name || "").trim() || !(Number(p.amount) > 0)) { log("Pagamento: informe de quem é a conta, nome e valor.", "bad"); draw(target, w); return; }
      run(target, w, `Pagamento ${p.name}`, async () => {
        const fb = await addScheduled(w, p, ui.payMonth);
        ui.payForm = null;
        return fb || "pagamento programado salvo";
      });
    };
    if ($("#pmCkMonth")) $("#pmCkMonth").onchange = e => { ui.ckMonth = e.target.value; draw(target, w); };
    target.querySelectorAll("[data-rcv-p3]").forEach(el => el.onchange = () => {
      const mk = el.dataset.rcvP3, raw = String(el.value || "").replace(",", ".").trim();
      const v = raw === "" ? null : Math.round(Number(raw) * 100) / 100;
      if (v !== null && !(v >= 0)) { UBY.toast("Informe um valor válido.", "warn"); return; }
      run(target, w, `Recebido pela P3 · ${UBY.state.api?.monthName?.(mk) || mk}`, async () => {
        await w.UBY_SUPABASE.saveBankData(p => {
          const received = { ...(p.received || {}) };
          const cur = { ...(received[mk] || {}) };
          if (v === null) { delete cur.p3; delete cur.p3At; } else { cur.p3 = v; cur.p3At = new Date().toISOString().slice(0, 10); }
          if (Object.keys(cur).length) received[mk] = cur; else delete received[mk];
          return { statements: [], transactions: [], ...p, received };
        }, { acao: "received_p3", competencia: mk, valor: v });
        return v === null ? "apagado" : fmt.brl(v);
      });
    });
    if ($("#pmPayAddBox")) $("#pmPayAddBox").addEventListener("toggle", e => { ui.payAddOpen = e.target.open; });
    if ($("#pgStBox")) $("#pgStBox").addEventListener("toggle", e => { ui.bankStOpen = e.target.open; });
    target.querySelectorAll("[data-pay-edit]").forEach(b => b.onclick = () => { ui.payEditing = b.dataset.payEdit; ui.payForm = null; ui.focus = `pay:${b.dataset.payEdit}`; draw(target, w); });
    if ($("#pmPayEditCancel")) $("#pmPayEditCancel").onclick = () => { ui.payEditing = ""; ui.payForm = null; draw(target, w); };
    if ($("#pmPayEditSave")) $("#pmPayEditSave").onclick = () => {
      const p = ui.payForm, id = ui.payEditing;
      const cc = ui.tab === "carregador" ? data.chargers.find(x => x.key === ui.charger) : null;
      const before = w.loadMatrizCosts().find(c => c.id === id);
      const pairIdx = cc && before && data.form ? (() => { const live = r => r.basis === "fixed" && Number(r.value) > 0 && r.enabled !== false; const k = costKindOf(`${before.name} ${before.category}`);
        const byVal = data.form.cost.findIndex(r => live(r) && Math.abs(Number(r.value) - Number(before.amount)) < 0.01);
        return byVal >= 0 ? byVal : k >= 0 ? data.form.cost.findIndex(r => live(r) && costKindOf(`${r.id} ${r.label}`) === k) : -1; })() : -1;
      if (!p.target || !String(p.name || "").trim() || !(Number(p.amount) > 0) || !/^\d{4}-\d{2}$/.test(p.startMonth || "") || (p.endMonth && !/^\d{4}-\d{2}$/.test(p.endMonth))) { log("Pagamento: informe de quem é a conta, nome, valor e mês de início.", "bad"); draw(target, w); return; }
      run(target, w, `Pagamento ${p.name}`, async () => {
        await resyncMatrix(w);
        const opt = schedTargets(w).find(o => o.value === p.target);
        const list = w.loadMatrizCosts();
        const idx = list.findIndex(c => c.id === id && c.scheduledPayment);
        if (idx < 0) throw new Error("Este pagamento não existe mais na nuvem (pode ter sido removido em outra aba). Nada foi gravado.");
        const it = list[idx], t0 = (it.targets || [])[0] || {}, day = Math.min(31, Math.max(1, Number(p.dueDay) || 1));
        // Conta de um mês só (guia de imposto, avulsa): o dia escolhido fica no mês, e recalcular os impostos não o desfaz.
        const ledger = { ...(it.paymentLedger || {}) };
        if (oneMonth(p) && day !== Number(formDueDay(it))) {
          const [y, m] = p.startMonth.split("-").map(Number), last = new Date(y, m, 0).getDate();
          ledger[p.startMonth] = { status: "pending", paidAt: "", ...(ledger[p.startMonth] || {}), dueDate: `${p.startMonth}-${String(Math.min(day, last)).padStart(2, "0")}`, updatedAt: new Date().toISOString() };
        }
        list[idx] = w.matrizNormalizeCost({ ...it, name: String(p.name).trim(), supplier: p.supplier || "", category: p.category || "Outros custos", amount: Number(p.amount), dueDay: day, paymentLedger: ledger,
          startMonth: p.startMonth, endMonth: p.endMonth || "", updatedAt: new Date().toISOString(),
          targets: p.target === CENTRAL ? [] : [{ ...t0, scope: p.target, workId: String(p.target).split("::")[0], station: opt?.dataset.station || t0.station || "", workName: opt?.dataset.workName || t0.workName || "", startMonth: t0.startMonth || p.startMonth, share: 100 }] });
        w.saveMatrizCosts(list);
        const fb = await awaitMatrixSave(w);
        ui.payEditing = ""; ui.payForm = null;
        if (pairIdx >= 0 && Math.abs(Number(p.amount) - Number(before.amount)) >= 0.01) {
          await saveChargerRules(w, cc, ui.month, r => { if (r.cost[pairIdx]) r.cost[pairIdx].value = Number(p.amount); });
          return `${fb || "pagamento atualizado"} · resultado atualizado para ${fmt.brl(Number(p.amount))} a partir de ${ui.month}`;
        }
        return fb || "pagamento atualizado";
      });
    };
    // "Remover daqui em diante": encerra no mês anterior (o histórico e o que foi pago ficam); se nunca valeu antes, apaga.
    target.querySelectorAll("[data-pay-end]").forEach(b => b.onclick = async () => {
      const id = b.dataset.payEnd, mk = b.dataset.month || ui.payMonth;
      const it = w.loadMatrizCosts().find(c => c.id === id);
      if (!it || !await UBY.confirm({ title: `Remover "${it.name}"?`, text: `De ${UBY.state.api?.monthName?.(mk) || mk} em diante. Os meses anteriores e os pagamentos já marcados continuam no histórico.`, ok: "Remover", danger: true })) return;
      run(target, w, `Remover ${it.name}`, () => endSchedPayment(w, id, mk));
    });
    // Mesclar duplicidade: fica a outra conta (ex.: fatura da Copel em Energia); o boleto anexado, o agendamento
    // no banco e os vínculos com o extrato do pagamento programado passam para ela, e o programado é removido.
    target.querySelectorAll("[data-c-merge]").forEach(b => b.onclick = async () => {
      const [fromKey, toKey] = b.dataset.cMerge.split("|");
      const from = cBill(fromKey), to = cBill(toKey);
      if (!from || !to) return;
      if (!await UBY.confirm({ title: "Mesclar as duas contas?", text: `Fica "${to.name}" (${fmt.brl(to.amount)}, vence ${fmtDay(to.due)}).\nO boleto, o agendamento no banco e os vínculos com o extrato de "${from.name}" passam para ela.\nO pagamento programado "${from.name}" é removido de ${UBY.state.api?.monthName?.(from.monthKey) || from.monthKey} em diante.`, ok: "Mesclar", danger: true })) return;
      run(target, w, `Mesclar ${from.name} → ${to.name}`, async () => `mesclado · ${await mergeSchedInto(w, from, to.key)}`);
    });
    // --- operação ---
    target.querySelectorAll("[data-op-cfg]").forEach(b => b.onclick = () => { ui.opCharger = ui.opCharger === b.dataset.opCfg ? "" : b.dataset.opCfg; ui.opForm = null; draw(target, w); });
    if ($("#pmOpCancel")) $("#pmOpCancel").onclick = () => { ui.opCharger = ""; ui.opForm = null; draw(target, w); };
    target.querySelectorAll("[data-of]").forEach(el => el.onchange = () => { const k = el.dataset.of; ui.opForm[k] = k === "open24h" ? el.value === "1" : el.value; if (k === "open24h") draw(target, w); });
    target.querySelectorAll("[data-of-day]").forEach(el => el.onchange = () => { const d = el.dataset.ofDay; ui.opForm.openDays = el.checked ? [...new Set([...(ui.opForm.openDays || []), d])] : (ui.opForm.openDays || []).filter(x => x !== d); draw(target, w); });
    target.querySelectorAll("[data-dh-on]").forEach(el => el.onchange = () => {
      const d = el.dataset.dhOn; ui.opForm.dayHours = ui.opForm.dayHours || {};
      if (el.checked) ui.opForm.dayHours[d] = { open24h: false, openTime: ui.opForm.openTime || "08:00", closeTime: ui.opForm.closeTime || "22:00" };
      else delete ui.opForm.dayHours[d];
      draw(target, w);
    });
    target.querySelectorAll("[data-dh]").forEach(el => el.onchange = () => {
      const [d, k] = el.dataset.dh.split("|"); const r = ui.opForm.dayHours[d];
      r[k] = k === "open24h" ? el.value === "1" : el.value;
      if (k === "open24h") draw(target, w);
    });
    target.querySelectorAll("[data-op-toggle]").forEach(el => el.onchange = async () => {
      const [workId, key, station] = el.dataset.opToggle.split("|");
      const on = el.checked;
      if (!await UBY.confirm({ title: `${on ? "Incluir" : "Retirar"} ${station} ${on ? "na" : "da"} operação UBY?`, text: "Isso muda resultado, rateio da matriz e cotistas.", ok: on ? "Incluir" : "Retirar", danger: !on })) { el.checked = !on; return; }
      run(target, w, `Operação UBY · ${station}`, async () => { await w.toggleUbyOperation(workId, key, on); checkPending(w); return on ? "incluído na operação UBY" : "retirado da operação UBY"; });
    });
    target.querySelectorAll("[data-op-power]").forEach(el => el.onchange = async () => {
      const [workId, station] = el.dataset.opPower.split("|");
      const kw = Number(el.value);
      if (!(kw >= 1 && kw <= 360)) { log("Potência: informe entre 1 e 360 kW.", "bad"); draw(target, w); return; }
      const fromEl = [...target.querySelectorAll("[data-op-power-from]")].find(x => x.dataset.opPowerFrom === el.dataset.opPower);
      const desde = fromEl ? String(fromEl.value || "") : "";
      if (!desde && !await UBY.confirm({ title: "Mudar a potência sem data?", text: `${kw} kW passa a valer para TODO o histórico de ${station}: a ocupação dos meses anteriores muda.`, ok: "Mudar tudo", danger: true })) { draw(target, w); return; }
      run(target, w, `Potência do local · ${station}`, async () => { const r = await E().salvarPotencia(workId, kw, desde); forgetOpened(); return r; });
    });
    if ($("#pmOpSave")) $("#pmOpSave").onclick = async () => {
      const [workId, station] = ui.opCharger.split("|");
      const f = ui.opForm;
      if (!(f.openDays || []).length) { log("Horários: selecione ao menos um dia de funcionamento.", "bad"); draw(target, w); return; }
      const closedDays = DAYS.filter(([v]) => !(f.openDays || []).includes(v)).map(([, l]) => l);
      if (closedDays.length && !await UBY.confirm({ title: `${station} fecha em ${closedDays.join(", ")}?`, text: "Nesses dias a ocupação fica zerada, mesmo com recarga.", ok: "Confirmar" })) return;
      run(target, w, `Horários e cortesia · ${station}`, async () => {
        const openSet = new Set((f.openDays || []).map(String));
        const dayHours = Object.fromEntries(Object.entries(f.dayHours || {}).filter(([d]) => openSet.has(String(d)))
          .map(([d, r]) => [d, r.open24h === true ? { open24h: true } : { open24h: false, openTime: r.openTime || "08:00", closeTime: r.closeTime || "22:00" }]));
        await E().salvarHorario(workId, station, f, dayHours);
        forgetOpened();
        ui.opForm = null;
        return "configuração salva";
      });
    };
    // --- documentos ---
    if ($("#pmDocMonth")) $("#pmDocMonth").onchange = e => { ui.docMonth = e.target.value; draw(target, w); };
    target.querySelectorAll("[data-df]").forEach(el => el.onchange = () => { ui.docForm[el.dataset.df] = el.value; });
    target.querySelectorAll("[data-doc-open]").forEach(b => b.onclick = async () => {
      const win = window.open("", "_blank");
      try { const r = await w.UBY_SUPABASE.openFinanceDocument(b.dataset.docOpen); if (win) win.location.href = r.url; else window.location.assign(r.url); }
      catch (err) { if (win) win.close(); log(`Abrir documento: ${err.message}`, "bad"); draw(target, w); }
    });
    target.querySelectorAll("[data-doc-del]").forEach(b => b.onclick = async () => {
      if (!await UBY.confirm({ title: "Excluir este documento?", text: "O arquivo anexado também sai. Não dá para desfazer.", ok: "Excluir", danger: true })) return;
      run(target, w, "Excluir documento", async () => { const r = await w.UBY_SUPABASE.deleteFinanceDocument(b.dataset.docDel); if (!r?.deleted) throw new Error("documento não encontrado"); return "documento excluído"; });
    });
    // Caixa de entrada: PDF da Copel é reconhecido e pode ir direto para Faturas de energia.
    if ($("#pmDocFile")) $("#pmDocFile").onchange = async e => {
      const file = e.target.files?.[0];
      ui.docFile = file || null; ui.docCopel = null;
      if (!file || !/pdf/i.test(file.type || file.name)) return;
      const res = await window.UBY_COPEL.read(file);
      if (!res.ok) return;
      const f = res.fields;
      const api = UBY.state.api;
      const match = data.chargers.find(c => { try { return (api.energyInvoices(c.workId, c.station)?.stored || []).some(i => String(i.uc || "") === f.uc); } catch (_) { return false; } });
      ui.docCopel = { res, file, summary: `Ref. ${f.ref.slice(5)}/${f.ref.slice(0, 4)} · UC ${f.uc}${match ? ` (${match.station})` : ""} · ${f.kwh} kWh · R$ ${f.copelAmount.toFixed(2).replace(".", ",")} · vence ${f.dueDate.split("-").reverse().join("/")}` };
      ui.docForm = { ...ui.docForm, supplier: "Copel", category: "Energia", documentType: "fatura", documentNumber: f.nfNumber || "", amount: f.copelAmount, dueDate: f.dueDate, link: match ? `work|${match.workId}` : ui.docForm.link };
      draw(target, w).then(() => { const inp = target.querySelector("#pmDocFile"); if (inp && ui.docFile) { try { const dt = new DataTransfer(); dt.items.add(ui.docFile); inp.files = dt.files; } catch (_) {} } });
    };
    if ($("#pmDocToEnergy")) $("#pmDocToEnergy").onclick = () => {
      const { res, file } = ui.docCopel;
      ui.docCopel = null; ui.docFile = null; ui.docForm = null;
      ui.tab = "carregador";
      applyCopelRead(res, file, data.chargers);
      followEnCharger();
      ui.focus = "sec:energia";
      draw(target, w);
    };
    if ($("#pmDocSave")) $("#pmDocSave").onclick = () => {
      const df = ui.docForm;
      const file = $("#pmDocFile")?.files?.[0] || ui.docFile || null;
      if (!String(df.supplier || "").trim() || !(Number(df.amount) > 0)) { log("Documento: informe fornecedor e valor.", "bad"); draw(target, w); return; }
      const [kind, ref] = String(df.link || "").split("|");
      run(target, w, `Documento ${df.supplier}`, async () => {
        await w.UBY_SUPABASE.createFinanceDocument({
          scope: kind === "work" ? "charger" : "matrix", workId: kind === "work" ? ref : null, matrixCostId: kind === "cost" ? ref : null,
          competenceKey: ui.docMonth, supplier: df.supplier, category: df.category, documentNumber: df.documentNumber, documentType: df.documentType,
          amount: Number(df.amount), dueDate: df.dueDate || null, status: df.status, installmentNumber: df.installmentNumber || null, installmentTotal: df.installmentTotal || null, notes: df.notes
        }, file);
        ui.docForm = null; ui.docFile = null; ui.docCopel = null;
        return file ? `salvo com o arquivo ${file.name}` : "salvo sem arquivo";
      });
    };
    // --- fechamentos ---
    target.querySelectorAll("[data-close-report]").forEach(b => b.onclick = () => UBY.reports.competencia(b.dataset.closeReport));
    if (ui.tab === "fechamento" && !ui.docs && !ui.docsLoading) { ui.docsLoading = true; const f0 = ui.focus; loadDocs(w).finally(() => { ui.docsLoading = false; if (f0 && !ui.focus && ui.tab === "fechamento") ui.focus = f0; draw(target, w); }); } // f0: o redesenho não perde o destaque do link
    target.querySelectorAll("[data-publish]").forEach(b => b.onclick = async () => {
      const mk = b.dataset.publish;
      if (!await UBY.confirm({ title: `Publicar os documentos de ${UBY.state.api.monthName(mk)}?`, text: "Eles ficam guardados de forma definitiva: não podem ser alterados, só substituídos por uma nova versão.", ok: "Publicar" })) return;
      run(target, w, `Documentos ${UBY.state.api.monthName(mk)}`, () => publishClosing(w, mk));
    });
    target.querySelectorAll("[data-close]").forEach(b => b.onclick = async () => {
      const [mk, action] = b.dataset.close.split("|");
      let inv;
      try { inv = UBY.data("investorDistribution"); } catch (_) { log("Fechamento: aguarde os números atualizarem.", "bad"); return; }
      const idx = inv.months.findIndex(m => m.key === mk);
      const m = inv.months[idx];
      if (!m) return;
      if (action === "approve") {
        const earlier = inv.months.slice(0, idx).filter(x => x.status === "pendente").map(x => x.label);
        const msg = `Pool dos cotistas ${fmt.brl(m.investorPool)} (${fmt.brl(m.perQuota)} por cota).${m.taxes ? "" : "\n\nAtenção: não há imposto lançado para este mês."}${earlier.length ? `\n\nAinda pendentes antes deste: ${earlier.join(", ")}.` : ""}`;
        if (!await UBY.confirm({ title: `Aprovar ${m.label}?`, text: msg, ok: "Aprovar" })) return;
      }
      if (action === "reopen" && !await UBY.confirm({ title: `Reabrir ${m.label}?`, text: "A aprovação e a data de pagamento são apagadas.", ok: "Reabrir", danger: true })) return;
      const paidAt = action === "pay" ? (target.querySelector(`[data-paid-date="${mk}"]`)?.value || new Date().toISOString().slice(0, 10)) : "";
      const email = UBY.state.status?.user?.email || "";
      run(target, w, `Fechamento ${m.label}`, async () => {
        await resyncMatrix(w);
        const cur = w.loadNetworkDistribution();
        const ledger = { ...(cur.paymentLedger || {}) };
        const prev = ledger[mk] || {};
        const now = new Date().toISOString();
        if (action === "approve") ledger[mk] = { ...prev, status: "aprovado", approvedAt: now, approvedBy: email, paidAt: "", snapshot: closingSnapshot(inv, idx), updatedAt: now };
        else if (action === "pay") ledger[mk] = { ...prev, status: "pago", paidAt, updatedAt: now };
        else ledger[mk] = { ...prev, status: "pendente", approvedAt: "", approvedBy: "", paidAt: "", snapshot: null, updatedAt: now };
        // A gravação é assíncrona (devolve promessa): a conferência lê o núcleo depois que ela termina.
        w.saveNetworkDistribution({ ...cur, paymentLedger: ledger });
        await awaitMatrixSave(w);
        const saved = w.loadNetworkDistribution();
        if (saved.paymentLedger?.[mk]?.status !== ledger[mk].status) throw new Error("a situação não foi aceita pela plataforma");
        if (action === "approve" && !saved.paymentLedger?.[mk]?.snapshot) throw new Error("os números aprovados não foram guardados");
        return action === "approve" ? `aprovado · pool ${fmt.brl(m.investorPool)}` : action === "pay" ? `pago em ${fmt.date(paidAt + "T12:00:00")}` : "reaberto";
      });
    });
    // --- cotas ---
    target.querySelectorAll("[data-pol]").forEach(el => el.onchange = () => { const k = el.dataset.pol; ui.policyEdits[k] = ["roundLabel", "distributionStartMonth"].includes(k) ? el.value : Number(el.value || 0); draw(target, w); });
    target.querySelectorAll("[data-tax-from]").forEach(el => el.onchange = () => { ui.policyEdits.taxRateFrom[el.dataset.taxFrom] = Math.max(0, Number(el.value || 0)); draw(target, w); });
    target.querySelectorAll("[data-tax-from-del]").forEach(b => b.onclick = () => { delete ui.policyEdits.taxRateFrom[b.dataset.taxFromDel]; draw(target, w); });
    if ($("#pmTaxFromAdd")) $("#pmTaxFromAdd").onclick = () => { const m = $("#pmTaxFromMonth").value, v = $("#pmTaxFromPct").value; if (!/^\d{4}-\d{2}$/.test(m) || v === "") return UBY.toast("Informe o mês e a nova alíquota.", "warn"); ui.policyEdits.taxRateFrom[m] = Math.max(0, Number(v)); draw(target, w); };
    target.querySelectorAll("[data-tax-month]").forEach(el => el.onchange = () => { const k = el.dataset.taxMonth; if (el.value === "") delete ui.policyEdits.taxByMonth[k]; else ui.policyEdits.taxByMonth[k] = Math.max(0, Number(el.value)); draw(target, w); });
    target.querySelectorAll("[data-inv]").forEach(el => el.onchange = () => { const [i, k] = el.dataset.inv.split("|"); const inv = ui.policyEdits.investors[Number(i)]; if (k === "kind") { inv.founder = el.value === "founder"; inv.newQuota = el.value === "new"; } else inv[k] = ["investment", "quotaValue"].includes(k) ? Number(el.value || 0) : el.value; draw(target, w); });
    if ($("#pmInvAdd")) $("#pmInvAdd").onclick = () => { const qv = Number(ui.policyEdits.quotaValue) || window.UBY_CONFIG.quotaValueDefault; ui.policyEdits.investors.push({ name: "Novo cotista", investedAt: new Date().toISOString().slice(0, 10), investment: qv, quotaValue: qv, status: "pendente", newQuota: true }); draw(target, w); };
    target.querySelectorAll("[data-inv-del]").forEach(b => b.onclick = async () => { const i = Number(b.dataset.invDel); if (await UBY.confirm({ title: `Remover ${ui.policyEdits.investors[i].name}?`, text: "Sai da lista de cotistas.", ok: "Remover", danger: true })) { ui.policyEdits.investors.splice(i, 1); draw(target, w); } });
    if ($("#pmPolReset")) $("#pmPolReset").onclick = () => { ui.policyEdits = null; ui.rowOrder = null; draw(target, w); };
    if ($("#pmPolSave")) $("#pmPolSave").onclick = () => run(target, w, "Política de cotas", async () => {
      await resyncMatrix(w);
      const current = w.loadNetworkDistribution();
      const investors = ui.policyEdits.investors.map(i => deriveInvestor(i, ui.policyEdits.quotaValue)).filter(i => String(i.name || "").trim() && Number(i.quotas) > 0 && i.eligibleFrom);
      const next = { ...current, ...ui.policyEdits, investors };
      w.saveNetworkDistribution(next);
      const fb = await awaitMatrixSave(w);
      const saved = w.loadNetworkDistribution();
      if (Number(saved.founderPct) !== Number(next.founderPct) || saved.investors.filter(i => i.founder).length !== investors.filter(i => i.founder).length || saved.investors.filter(i => i.newQuota).length !== investors.filter(i => i.newQuota).length) throw new Error("A política não foi aceita pela plataforma original (bloco fundador).");
      if (Number(saved.quotaValue) !== Number(next.quotaValue) || Number(saved.taxRatePct || 0) !== Number(next.taxRatePct || 0) || JSON.stringify(saved.taxRateFrom || {}) !== JSON.stringify(next.taxRateFrom || {})) throw new Error("A política não foi aceita pela plataforma original (valor da cota ou impostos).");
      ui.policyEdits = null; ui.rowOrder = null;
      return fb || "política salva na nuvem";
    });
  }

  UBY.register("parametros", { render, _test: { centralTab, bankState } });
})();
