/* Gestão de obras — portfólio, prazos e pendências, fases, prospecção e atividade. */
(function () {
  "use strict";
  const { fmt, esc, kpi, mini } = UBY;
  const TABS = [["portfolio", "Portfólio"], ["prazos", "Prazos e pendências"], ["fases", "Avanço por fase"], ["prospeccao", "Prospecção"], ["atividade", "Mensagens e histórico"]];
  const STAGES = ["Prospecção / Estudo", "Projeto", "Aguardando cliente", "Em obra", "Concluida"];
  const ui = { search: "", stage: "all" };
  let snap = null, error = null, loading = false;

  // Nomes gravados sem acento na base: só a apresentação ganha acento (o valor gravado não muda).
  const ACENTOS = [[/Concluida/g, "Concluída"], [/Documentacao/g, "Documentação"], [/liberacoes/g, "liberações"], [/Concessionaria/g, "Concessionária"], [/Orcamentos/g, "Orçamentos"], [/contratacoes/g, "contratações"],
    [/eletrica/g, "elétrica"], [/Instalacao/g, "Instalação"], [/instalacao/g, "instalação"], [/Operacao/g, "Operação"], [/operacao/g, "operação"], [/padrao/g, "padrão"], [/Aprovacao/g, "Aprovação"], [/Ligacao/g, "Ligação"], [/energizacao/g, "energização"], [/Definicao/g, "Definição"], [/analise/g, "análise"], [/concessionaria/g, "concessionária"], [/protecoes/g, "proteções"], [/disponivel/g, "disponível"]];
  const faseNome = v => ACENTOS.reduce((t, [a, b]) => t.replace(a, b), String(v || ""));
  const etapaNome = faseNome;
  const tone = pct => pct >= 70 ? "ok" : pct >= 40 ? "warn" : "bad";
  const barColor = pct => pct >= 70 ? "var(--uby-green)" : pct >= 40 ? "var(--uby-amber)" : "var(--uby-red)";
  const dayBadge = d => d === null || d === undefined || d === 999 ? '<span class="badge neutral">sem prazo</span>'
    : d < 0 ? `<span class="badge bad">${Math.abs(d)} dia(s) atrasado</span>` : d === 0 ? '<span class="badge warn">hoje</span>'
    : d <= 7 ? `<span class="badge warn">em ${d} dia(s)</span>` : `<span class="badge neutral">em ${d} dias</span>`;

  // ---------- Ligações entre obra, carregador, tarefa e analisador (usadas também por Tarefas, Mapa, Engenharia e Analisadores) ----------
  const STOP = new Set(["posto", "uby", "recharge", "ev", "de", "do", "da", "e", "av", "obra"]);
  const normName = v => String(v || "").toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/\./g, "").replace(/[^a-z0-9]+/g, " ").trim();
  const tokens = (v, site = false) => normName(v).split(" ").filter(t => t && !STOP.has(t) && !(site && (t === "ac" || t === "dc")));
  const subset = (a, b) => a.length > 0 && a.every(t => b.includes(t));
  // Carregadores em operação (mês mais recente). Vazio enquanto o motor de recargas não carregou.
  function stationsNow() {
    try { return UBY.state.api && UBY.state.status ? UBY.data("stations", UBY.state.months.at(-1) || "") || [] : []; } catch (_) { return []; }
  }
  const stationsOf = workId => stationsNow().filter(s => String(s.workId) === String(workId));
  // Obra a partir de um nome escrito à mão (ex.: "Obra / área" de uma tarefa): nome igual, depois palavras do nome da obra, depois nome do carregador.
  function workOfName(name, works) {
    const n = normName(name); if (!n || !works) return null;
    const exact = works.find(w => normName(w.nome) === n); if (exact) return exact;
    const tk = tokens(name);
    const cands = works.map(w => ({ w, t: tokens(w.nome) })).filter(c => subset(c.t, tk)).sort((a, b) => b.t.length - a.t.length);
    if (cands.length && (cands.length === 1 || cands[0].t.length > cands[1].t.length)) return cands[0].w;
    const st = stationsNow().find(s => subset(tokens(s.station), tk));
    return (st && works.find(w => String(w.id) === String(st.workId))) || null;
  }
  // Relatório do analisador de energia do mesmo local da obra (pelo arquivo já vinculado ou pelo nome).
  function analyserOf(work, list, linkedUrl = "") {
    if (!work || !Array.isArray(list)) return null;
    const file = String(linkedUrl || "").split("/").pop();
    const t = tokens(work.nome, true);
    return (file && list.find(r => [r.arquivo, r.arquivo_eletrico, r.arquivo_carregador, r.arquivo_resumo].includes(file)))
      || list.find(r => subset(t, tokens(`${r.title} ${r.cliente}`, true))) || null;
  }
  let analysers = null, analysersLoading = null;
  function loadAnalysers() {
    if (analysers) return Promise.resolve(analysers);
    if (!analysersLoading) analysersLoading = fetch("app/data/analisadores.json?v=1", { cache: "no-cache" }).then(r => (r.ok ? r.json() : [])).catch(() => []).then(d => (analysers = Array.isArray(d) ? d : []));
    return analysersLoading;
  }
  UBY.obrasLinks = { normName, tokens, workOfName, analyserOf, stationsOf, loadAnalysers };
  let lastWorks = null, lastTasks = null;

  function ensure(target, params) {
    if (snap || loading) return;
    loading = true;
    UBY.obras().then(r => { snap = r.data; lastWorks = r.data.works; try { lastTasks = r.api.allTasks(); } catch (_) {} error = null; }).catch(err => { error = err.message; })
      .finally(() => { loading = false; if (location.hash.startsWith("#/obras") && !location.hash.startsWith("#/obras-")) render(target, params); });
  }

  // Cartão de indicador clicável (mesmas classes de UBY.kpi).
  const goKpi = (href, title, label, value, sub = "", cls = "") => `<article class="kpi ${cls}"${UBY.goAttr(href, title)}><span class="k">${esc(label)}</span><strong class="v">${value}</strong>${sub ? `<span class="s">${sub}</span>` : ""}</article>`;
  const inStage = st => snap.works.filter(w => w.stage === st).length;
  const kwDone = () => snap.works.filter(w => w.stage === "Concluida").reduce((a, w) => a + (Number(w.kw) || 0), 0);
  // As obras em prospecção nascem com o checklist inteiro pendente: separa o que é de obra já em andamento.
  const critLine = () => { const act = snap.works.filter(w => !/^Prospec/.test(w.stage) && w.stage !== "Concluida").reduce((a, w) => a + (Number(w.crit) || 0), 0); return `${fmt.int(act)} em obras já em andamento · o resto é prospecção`; };

  function head(tab) {
    const s = snap.stats;
    return `
      <div class="hero"><div><p class="eyebrow">Gestão de obras · base oficial</p><h1>Obras</h1>
        <p class="lead">Da prospecção ao comissionamento: avanço, potência, pendências críticas, prazos de entrega e tarefas da equipe. Clique em uma obra para abrir o detalhe completo.</p></div>
        <div class="callout"${UBY.goAttr("#/obras/prazos", "Abrir prazos e pendências")}><strong>${fmt.int(s.criticalAlerts)} alerta(s) de prazo exigem ação</strong><small>${fmt.int(s.lateTasks)} tarefa(s) atrasada(s) e ${fmt.int(s.lateDeliveries)} entrega(s) vencida(s). Para editar, abra a obra: tarefas, pendências e documentos gravam direto.</small></div></div>
      <section class="section"><div class="grid g5">
        ${goKpi("#/obras/portfolio", "Ver a carteira de obras", "Obras ativas", fmt.int(s.count), `${fmt.int(inStage("Em obra"))} em obra · ${fmt.int(inStage("Concluida"))} concluída(s)`, "lead")}
        ${goKpi("#/obras/fases", "Ver o avanço por fase", "Avanço médio", `${s.avgPct}%`, "tarefas concluídas ou que não se aplicam")}
        ${goKpi("#/obras/fases", "Ver onde cada obra está travada", "Pendências críticas", fmt.int(s.crit), critLine(), s.crit ? "warn" : "")}
        ${goKpi("#/obras/portfolio", "Ver a carteira de obras", "Potência da carteira", `${fmt.int(s.kw)} kW`, `${fmt.int(kwDone())} kW já em operação`)}
        ${goKpi("#/obras/prazos", "Abrir prazos e pendências", "Alertas de prazo", fmt.int(s.criticalAlerts), `${fmt.int(s.lateTasks)} tarefa(s) atrasada(s) · ${fmt.int(s.lateDeliveries)} entrega(s) vencida(s)`, s.criticalAlerts ? "bad" : "")}
      </div></section>
      ${snap.cloud && !snap.cloud.ok ? `<div class="note" style="margin-bottom:12px;border-color:var(--uby-red)"><strong>A lista de obras NÃO veio da nuvem</strong> (${esc(snap.cloud.text || "sem resposta")}). O que aparece pode estar incompleto e nada será gravado automaticamente. Saia e entre de novo na plataforma e clique em ↻ Atualizar obras.</div>` : ""}
      ${edit.busy || edit.err || edit.msg ? `<div class="note" style="margin-bottom:12px">${statusLine()}</div>` : ""}
      <div class="toolbar"><div class="seg" id="obTabs">${TABS.map(([id, l]) => `<button data-tab="${id}" class="${tab === id ? "on" : ""}">${l}</button>`).join("")}</div>
        <span class="spacer"></span>${snap.works.some(w => w.structureGap && !edit.settled.has(String(w.id))) ? `<button class="btn" id="obCompleteAll" type="button" title="Acrescenta fases, tarefas e documentos padrão que faltam; não altera o que já existe">Completar estrutura de ${snap.works.filter(w => w.structureGap && !edit.settled.has(String(w.id))).length} obra(s)</button>` : ""}<button class="btn primary" id="obNew" type="button">＋ Nova obra</button><button class="btn" id="obRefresh" title="Reler obras e tarefas no Supabase">↻ Atualizar obras</button></div>
      ${edit.newObra ? `<section class="section"><div class="section-head"><div><p class="kicker">Cadastro</p><h2>Nova obra</h2><p>Cria a obra com o checklist padrão de fases (documentação, concessionária, projeto, orçamentos, materiais, obras civil e elétrica, instalação e operação assistida). <span id="obEditStatus">${statusLine()}</span></p></div></div>
        <form id="obNewForm" class="grid g4" style="gap:10px">
          <label>Nome da obra<input class="search" name="nome" required></label>
          <label>Cliente<input class="search" name="cliente"></label>
          <label>Local (cidade - UF)<input class="search" name="local"></label>
          <label>Etapa<select class="select" name="status">${opt(STAGES.map(v => [v, etapaNome(v)]), "Prospecção / Estudo")}</select></label>
          <label>Carregadores (quantidade)<input class="search" type="number" min="1" name="qtd" value="1"></label>
          <label>Potência de cada (kW)<input class="search" type="number" min="1" name="kw" value="60"></label>
          <label>Entrega prevista<input class="search" type="date" name="entrega"></label>
          <div style="display:flex;align-items:end;gap:8px"><button class="btn primary" type="submit">Criar obra</button><button class="btn" type="button" id="obNewCancel">Cancelar</button></div>
        </form></section>` : ""}`;
  }

  function portfolio() {
    const q = ui.search.trim().toLowerCase();
    const works = snap.works.filter(o => (ui.stage === "all" || o.stage === ui.stage) && (!q || [o.nome, o.cliente, o.local, o.status, ...o.flags].join(" ").toLowerCase().includes(q)));
    const total = snap.works.length || 1;
    return `
      <div class="split" style="margin-bottom:18px">
        <section class="section"><div class="section-head"><div><p class="kicker">Funil</p><h2>Obras por etapa</h2></div></div>
          <div class="list">${snap.pipeline.map(p => `<button class="list-row ob-row" data-stage="${esc(p.stage)}" style="cursor:pointer;display:grid;grid-template-columns:170px 1fr 30px;align-items:center;gap:10px;text-align:left;${ui.stage === p.stage ? "border-color:var(--uby-green);background:var(--uby-green-soft)" : ""}">
            <strong style="color:var(--uby-ink)">${esc(etapaNome(p.stage))}</strong><div class="bar"><span style="width:${p.count / total * 100}%;background:${p.stage === "Concluida" ? "var(--uby-green)" : p.stage === "Em obra" ? "var(--uby-amber)" : "var(--uby-blue)"}"></span></div><strong>${p.count}</strong></button>`).join("")}</div>
          ${ui.stage !== "all" ? `<p class="source-line"><a href="#" id="clearStage">Mostrar todas as etapas</a></p>` : ""}
        </section>
        <section class="section"><div class="section-head"><div><p class="kicker">Leitura macro</p><h2>Onde focar</h2></div></div>
          <div class="list">${snap.macro.map(m => { const mw = snap.works.filter(w => m.text.startsWith(w.nome + " ")).sort((a, b) => b.nome.length - a.nome.length)[0]; return `<div class="list-row ob-row"${mw ? UBY.goAttr(UBY.obraHref(mw.id), "Abrir esta obra") : /Prospec/.test(m.title) ? UBY.goAttr("#/obras/prospeccao", "Abrir a prospecção") : ""}><span><strong style="color:var(--uby-ink)">${esc(m.title)}</strong><small style="display:block;white-space:normal;color:var(--uby-muted)">${esc(m.text)}</small></span><span class="badge ${m.tone}">${m.tone === "bad" ? "crítico" : m.tone === "warn" ? "atenção" : "ok"}</span></div>`; }).join("")}</div>
        </section>
      </div>
      <section class="section"><div class="section-head"><div><p class="kicker">Carteira</p><h2>${works.length} obra(s)${ui.stage !== "all" ? ` · ${esc(etapaNome(ui.stage))}` : ""}</h2><p>Menor avanço primeiro dentro de cada etapa.</p></div>
          <input class="search" id="obSearch" placeholder="Buscar obra, cliente, local ou pendência" value="${esc(ui.search)}"></div>
        <div class="table-wrap ob-portfolio"><table><thead><tr><th>Obra</th><th>Etapa</th><th>Fase atual</th><th style="min-width:150px">Avanço</th><th class="num">Potência</th><th class="num">Críticas</th><th>Entrega</th><th>Pontos de atenção</th></tr></thead>
          <tbody>${STAGES.flatMap(stage => works.filter(o => o.stage === stage).sort((a, b) => a.pct - b.pct || a.nome.localeCompare(b.nome))).map(o => `<tr class="clickable" data-obra="${esc(o.id)}" data-nome="${esc(o.nome)}">
            <td><strong>${esc(o.nome)}</strong><small>${esc(o.cliente)} · ${esc(o.local)}</small>${stationsOf(o.id).map(st => `<small>⚡ ${UBY.unitLink(o.id, st.station, `${esc(UBY.shortStation(st.station))} em operação`)}</small>`).join("")}</td>
            <td><span class="badge ${o.stage === "Concluida" ? "ok" : o.stage === "Em obra" ? "warn" : "neutral"}">${esc(etapaNome(o.status))}</span></td>
            <td>${esc(faseNome(o.currentPhase) || "—")}${o.pending ? `<small>${o.pending} pendência(s) aberta(s)</small>` : ""}</td>
            <td><div style="display:flex;align-items:center;gap:8px"><div class="bar" style="flex:1"><span style="width:${o.pct}%;background:${barColor(o.pct)}"></span></div><strong>${o.pct}%</strong></div></td>
            <td class="num">${fmt.int(o.kw)} kW<small>${esc(o.carregadores)}</small></td><td class="num">${o.crit ? `<span class="badge bad">${o.crit}</span>` : "0"}</td>
            <td>${o.entrega ? `${fmt.date(o.entrega + "T12:00:00")}<br>${o.stage !== "Concluida" ? dayBadge(o.entregaDias) : ""}` : "—"}</td>
            <td style="white-space:normal;min-width:200px">${o.flags.slice(0, 3).map(f => `<span class="badge ${/pendente|aumento|trafo|concessionaria/i.test(f) ? "bad" : /projeto|materiais|orcamento/i.test(f) ? "warn" : "ok"}" style="margin:1px">${esc(faseNome(f))}</span>`).join(" ")}</td></tr>`).join("") || `<tr><td colspan="8" class="empty">Nenhuma obra encontrada.</td></tr>`}</tbody></table></div>
      </section>`;
  }

  function prazos() {
    const d = snap.deadlines, p = snap.pending;
    const taskTable = (rows, empty) => `<div class="table-wrap" style="max-height:300px"><table><thead><tr><th>Tarefa</th><th>Projeto</th><th>Responsável</th><th>Prazo</th></tr></thead><tbody>
      ${rows.map(t => { const tw = workOfName(t.project, snap.works); return `<tr${UBY.goAttr("#/tarefas", "Abrir em Tarefas")}><td style="white-space:normal;min-width:190px"><strong>${esc(t.title)}</strong>${t.priority === "Alta" ? ' <span class="badge bad">alta</span>' : ""}</td><td>${tw ? UBY.obraLink(tw.id, esc(t.project)) : esc(t.project)}</td><td>${esc(t.owner || "sem responsável")}</td><td>${t.due ? fmt.date(t.due + "T12:00:00") : "—"} ${dayBadge(t.days)}</td></tr>`; }).join("") || `<tr><td colspan="4" class="empty">${empty}</td></tr>`}</tbody></table></div>`;
    const pendTable = (rows, empty) => `<div class="table-wrap" style="max-height:300px"><table><thead><tr><th>Pendência</th><th>Obra</th><th>Responsável</th><th>Situação</th><th>Prazo</th></tr></thead><tbody>
      ${rows.map(i => `<tr class="clickable" data-obra="${esc(i.workId)}" data-nome="${esc(i.workName)}"><td style="white-space:normal"><strong>${esc(i.title)}</strong></td><td>${esc(i.workName)}</td><td>${esc(i.owner || "sem responsável")}</td><td>${esc(i.waitingOn || i.status)}</td><td>${dayBadge(i.days)}</td></tr>`).join("") || `<tr><td colspan="5" class="empty">${empty}</td></tr>`}</tbody></table></div>`;
    return `
      <section class="section" style="border-top:3px solid ${d.critical.length ? "var(--uby-red)" : "var(--uby-green)"}"><div class="section-head"><div><p class="kicker">Central de prazos</p><h2>${d.critical.length ? `${d.critical.length} alerta(s) exigem ação imediata` : "Nenhum atraso crítico"}</h2><p>Tarefas vencidas, entregas de obra vencidas e tarefas de alta prioridade para hoje ou amanhã.</p></div></div>
        <div class="list ob-scroll">${d.critical.map(a => { const cw = d.works.find(w => a.title === `Entrega da obra: ${w.nome}`); return `<div class="list-row ob-row"${cw ? UBY.goAttr(UBY.obraHref(cw.id), "Abrir esta obra") : UBY.goAttr("#/tarefas", "Abrir em Tarefas")}><span><strong style="color:var(--uby-ink)">${esc(a.title)}</strong></span><span class="badge bad">${esc(a.meta)}</span></div>`; }).join("") || `<div class="note">Continue acompanhando os próximos prazos e complete os cadastros sem responsável ou data.</div>`}</div>
      </section>
      <div class="grid g2" style="gap:18px;margin-bottom:18px">
        <section class="section" style="margin:0"><div class="section-head"><div><p class="kicker">Tarefas</p><h2>Atrasadas (${d.late.length})</h2></div></div>${taskTable(d.late, "Nenhuma tarefa vencida.")}</section>
        <section class="section" style="margin:0"><div class="section-head"><div><p class="kicker">Tarefas</p><h2>Próximos 7 dias (${d.soon.length})</h2></div></div>${taskTable(d.soon, "Nenhum prazo nos próximos 7 dias.")}</section>
        <section class="section" style="margin:0"><div class="section-head"><div><p class="kicker">Obras</p><h2>Entregas vencidas ou nos próximos 14 dias (${d.works.length})</h2><p>${d.works.filter(w => w.days < 0).length} já vencida(s). Se a data mudou, corrija a entrega prevista dentro da obra.</p></div></div>
          <div class="list ob-scroll">${d.works.map(w => `<div class="list-row ob-row clickable" data-obra="${esc(w.id)}" data-nome="${esc(w.nome)}" style="cursor:pointer"><span><strong style="color:var(--uby-ink)">${esc(w.nome)}</strong><small style="display:block;color:var(--uby-muted)">entrega ${fmt.date(w.delivery + "T12:00:00")}</small></span>${dayBadge(w.days)}</div>`).join("") || `<div class="note">Nenhuma entrega cadastrada para os próximos 14 dias.</div>`}</div></section>
        <section class="section" style="margin:0"><div class="section-head"><div><p class="kicker">Qualidade do cadastro</p><h2>Sem prazo ou responsável (${d.hygiene.length})</h2></div></div>${taskTable(d.hygiene, "Todas as tarefas abertas têm prazo e responsável.")}</section>
      </div>
      <section class="section"><div class="section-head"><div><p class="kicker">Pendências registradas nas obras</p><h2>${p.all.length} pendência(s) aberta(s)</h2><p>Itens criados dentro de cada obra. Clique para tratar no contexto do projeto.</p></div>
          <div class="meta">${p.late.length} atrasada(s) · ${p.soon.length} em 7 dias · ${p.waiting.length} aguardando terceiros</div></div>
        ${pendTable(p.all.slice().sort((a, b) => (a.days ?? 99999) - (b.days ?? 99999)), "Nenhuma pendência aberta nas obras.")}
      </section>
      <section class="section"><div class="section-head"><div><p class="kicker">Semana</p><h2>Concluídas nos últimos 7 dias (${snap.tasks.doneWeek.length})</h2></div><div class="meta">${UBY.jump("#/tarefas", `${snap.tasks.open} tarefa(s) aberta(s) de ${snap.tasks.total} →`, "Abrir Tarefas")}</div></div>
        <div class="list">${snap.tasks.doneWeek.map(t => `<div class="list-row ob-row"${UBY.goAttr("#/tarefas", "Abrir em Tarefas")}><span><strong style="color:var(--uby-ink)">${esc(t.title)}</strong><small style="display:block;color:var(--uby-muted)">${esc(t.project)} · ${esc(t.owner || "sem responsável")}</small></span><span class="badge ok">${fmt.date(t.completedAt)}</span></div>`).join("") || `<div class="note">As conclusões desta semana aparecerão aqui.</div>`}</div>
      </section>`;
  }

  function fases() {
    const withDetail = snap.works.filter(o => o.phases.length);
    const names = [...new Set(withDetail.flatMap(o => o.phases.map(p => p.name)))];
    return `
      <section class="section"><div class="section-head"><div><p class="kicker">Carteira</p><h2>Avanço geral por fase</h2><p>Média das obras em cada fase (tarefas OK + N/A). Obra sem checklist usa o próprio avanço; concluída conta 100%.</p></div></div>
        <div class="grid g5">${snap.phases.map(p => `<div class="mini"><span class="k">${esc(faseNome(p.label))}</span><strong class="v">${p.pct}%</strong><div class="bar" style="margin-top:6px"><span style="width:${p.pct}%;background:${barColor(p.pct)}"></span></div>
          <span class="s" style="margin-top:4px">${p.pct >= 70 ? "Bem encaminhada" : p.pct >= 40 ? "Em andamento" : "Precisa atenção"}</span></div>`).join("")}</div>
      </section>
      <section class="section"><div class="section-head"><div><p class="kicker">Matriz obra × fase</p><h2>Onde cada obra está travada</h2><p>${withDetail.length} obra(s) com checklist de fases.</p></div></div>
        <div class="table-wrap" style="max-height:620px"><table><thead><tr><th>Obra</th>${names.map(n => `<th class="num" style="white-space:normal;min-width:80px">${esc(faseNome(n))}</th>`).join("")}</tr></thead>
          <tbody>${withDetail.sort((a, b) => a.pct - b.pct).map(o => `<tr class="clickable" data-obra="${esc(o.id)}" data-nome="${esc(o.nome)}"><td><strong>${esc(o.nome)}</strong><small>${o.pct}% · ${esc(etapaNome(o.status))}</small></td>
            ${names.map(n => { const ph = o.phases.find(p => p.name === n); return ph ? `<td class="num" title="${ph.done} de ${ph.total}${ph.doing ? ` · ${ph.doing} em andamento` : ""}"><span class="badge ${ph.pct === 100 ? "ok" : ph.pct >= 40 ? "warn" : ph.doing ? "warn" : "neutral"}">${ph.pct}%</span></td>` : '<td class="num">—</td>'; }).join("")}</tr>`).join("")}</tbody></table></div>
      </section>`;
  }

  function prospeccao() {
    const pr = snap.prospects;
    const kind = p => String(p.prioridade).startsWith("1.") ? "bad" : String(p.prioridade).startsWith("2.") ? "warn" : "ok";
    return `
      <section class="section"><div class="section-head"><div><p class="kicker">Base de prospecção</p><h2>${pr.length} ponto(s) em estudo</h2><p>Áreas candidatas. Prioridade 1 é o próximo corte para virar obra; as que já viraram obra abrem a obra com um clique.</p></div>
          <div class="meta">${pr.filter(p => kind(p) === "bad").length} de prioridade 1</div></div>
        <div class="table-wrap" style="max-height:640px"><table><thead><tr><th>#</th><th>Ponto</th><th>Prioridade</th><th>Status</th><th>Etapa / ação</th><th class="num">kW</th><th>Infra</th></tr></thead>
          <tbody>${pr.map(p => { const pw = snap.works.find(w => String(w.id) === `prospect-${p.id}`) || workOfName(p.ponto, snap.works); return `<tr${pw ? UBY.goAttr(UBY.obraHref(pw.id), "Abrir a obra deste ponto") : ""}><td>${esc(p.id)}</td><td><strong>${esc(p.ponto)}</strong>${pw ? ' <span class="badge ok">já é obra →</span>' : ""}<small>${esc(p.cidade)}/${esc(p.uf)} · ${esc(p.tipo)} · ${esc(p.contato || "sem contato")}</small></td>
            <td><span class="badge ${kind(p)}">${esc(String(p.prioridade).replace(/^[0-9]+\.\s*/, ""))}</span></td><td>${esc(p.status)}</td><td style="white-space:normal;min-width:220px">${esc(p.etapa || "sem etapa")}${p.acao ? ` · ${esc(p.acao)}` : ""}</td>
            <td class="num">${esc(p.kw || "—")}</td><td>${esc([p.trafo, p.disjuntor].filter(Boolean).join(" / ") || "—")}</td></tr>`; }).join("") || `<tr><td colspan="7" class="empty">Sem pontos de prospecção.</td></tr>`}</tbody></table></div>
      </section>`;
  }

  function atividade() {
    const item = a => `<div class="list-row ob-row" style="display:block"><small style="color:var(--uby-muted)">${fmt.dt(a.at)} · ${esc(a.user)}</small><strong style="display:block;color:var(--uby-ink)">${(w => w ? UBY.obraLink(w.id, esc(a.work), "historico") : esc(a.work))(snap.works.find(w => w.nome === a.work))}${a.title ? ` · ${esc(a.title)}` : ""}</strong><span style="white-space:normal">${esc(a.text || a.detail || "")}${a.after ? ` → ${esc(a.after)}` : ""}</span></div>`;
    return `
      <div class="grid g2" style="gap:18px">
        <section class="section" style="margin:0"><div class="section-head"><div><p class="kicker">Equipe</p><h2>Mensagens gerais</h2></div></div><div class="list" style="max-height:600px;overflow:auto">${snap.messages.map(item).join("") || `<div class="note">Sem mensagens ainda.</div>`}</div></section>
        <section class="section" style="margin:0"><div class="section-head"><div><p class="kicker">Auditoria</p><h2>Histórico recente</h2></div></div><div class="list" style="max-height:600px;overflow:auto">${snap.activity.map(item).join("") || `<div class="note">Nenhuma alteração registrada.</div>`}</div></section>
      </div>`;
  }

  // ---------- Detalhe de uma obra (#/obras/obra/<id>/<aba>) ----------
  const OBRA_TABS = [["geral", "Visão geral"], ["fases", "Fases e tarefas"], ["pendencias", "Pendências"], ["documentos", "Documentos"], ["prospeccao", "Prospecção e contrato"], ["historico", "Histórico e mensagens"]];
  const PUB = "https://ubyrecharge.net.br/obra-ev/";
  const statusBadge = s => ({ done: "ok", na: "neutral", doing: "warn", pending: "bad" }[s] || "neutral");
  let obraCache = new Map(), obraCloudFlag = false;

  // ---------- Edição na própria tela (grava na base real, relendo a obra antes) ----------
  const TASK_STATUS = [["pending", "Pendente"], ["doing", "Em andamento"], ["done", "Concluído"], ["na", "Não se aplica"]];
  const PEND_STATUS = ["Pendente", "Aguardando terceiro", "Em andamento", "Concluida"];
  const edit = { busy: false, msg: "", err: "", openTask: "", showForm: false, newObra: false, autoTried: new Set(), settled: new Set() };
  const gapText = m => [m.phases && `${m.phases} fase(s)`, m.tasks && `${m.tasks} tarefa(s)`, m.docs && `${m.docs} documento(s)`].filter(Boolean).join(", ");
  // Completa a estrutura padrão (só acrescenta o que falta). Só grava quando a pessoa clica no botão;
  // abrir a tela não grava nada.
  async function completeStructure(target, ids, tab, backTo) {
    if (edit.busy) return;
    edit.busy = true; edit.err = ""; edit.msg = ""; edit.step = "Abrindo o quadro de gravação (pode levar até 1 minuto)…";
    render(target, backTo);
    try {
      const api = await UBY.obrasEdit();
      edit.step = `Gravando a estrutura em ${ids.length} obra(s)…`; render(target, backTo);
      const res = await api.completeAll(ids);
      const bad = res.filter(r => r.error), done = res.filter(r => r.changed);
      res.filter(r => !r.error && !r.changed).forEach(r => edit.settled.add(String(r.id))); // já completas na nuvem (a leitura dessa obra vem de outra fonte)
      edit.msg = done.length ? `Estrutura completada em ${done.length} obra(s)` : "Estrutura já estava completa";
      if (bad.length) edit.err = bad.map(b => `${b.id}: ${b.error}`).join(" · ");
      snap = null; ids.forEach(i => obraCache.delete(i));
      await UBY.obras(true).catch(() => {});
    } catch (err) { edit.err = err.message || String(err); }
    edit.busy = false; edit.step = "";
    render(target, backTo);
  }
  const uid = p => `${p}-${Date.now()}-${Math.random().toString(16).slice(2, 8)}`;
  const opt = (list, cur) => list.map(([v, l]) => `<option value="${esc(v)}" ${String(v) === String(cur) ? "selected" : ""}>${esc(l)}</option>`).join("");
  const statusLine = () => edit.busy ? `<span class="badge warn">${esc(edit.step || "gravando…")}</span>` : edit.err ? `<span class="badge bad">${esc(edit.err)}</span>` : edit.msg ? `<span class="badge ok">${esc(edit.msg)}</span>` : "";
  async function save(target, id, tab, ops, note) {
    if (edit.busy) return;
    edit.busy = true; edit.err = ""; edit.msg = "";
    const box = target.querySelector("#obEditStatus"); if (box) box.innerHTML = statusLine();
    try {
      const api = await UBY.obrasEdit();
      await api.editObra(id, ops, note);
      edit.msg = `Salvo na base às ${new Date().toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" })}`;
      snap = null; obraCache.delete(id);
      await UBY.obras(true).catch(() => {});
    } catch (err) { edit.err = err.message || String(err); }
    edit.busy = false;
    render(target, ["obra", id, tab]);
  }
  async function uploadDoc(target, id, nome, docId, file) {
    edit.busy = true; edit.err = ""; const box = target.querySelector("#obEditStatus"); if (box) box.innerHTML = statusLine();
    try {
      await UBY.obrasEdit();
      const up = await window.UBY_SUPABASE.comGravacao("obras", () => window.UBY_SUPABASE.uploadDocumentFile(id, nome, docId, file));
      edit.busy = false;
      return save(target, id, "documentos", [{ set: ["documents", { id: docId }], value: { status: "done", link: up.link, fileName: up.fileName, storagePath: up.storagePath } }], { type: "document", title: "Documento anexado", after: up.fileName });
    } catch (err) { edit.busy = false; edit.err = err.message || String(err); render(target, ["obra", id, "documentos"]); }
  }

  // Saídas da obra para o resto da plataforma: carregador em operação, financeiro, tarefas, mapa, concessionária e analisador.
  function obraLinks(o) {
    const tile = (href, k, v, sub, cls = "", ext = false) => href
      ? `<a class="ob-link ${cls}" href="${esc(href)}"${ext ? ' target="_blank" rel="noopener"' : ""}><span class="k">${k}</span><strong>${v}</strong><small>${sub}</small><i aria-hidden="true">${ext ? "↗" : "→"}</i></a>`
      : `<div class="ob-link off"><span class="k">${k}</span><strong>${v}</strong><small>${sub}</small></div>`;
    const sts = stationsOf(o.id), monthName = UBY.state.api && UBY.state.months.at(-1) ? UBY.state.api.monthName(UBY.state.months.at(-1)) : "";
    const out = [];
    sts.forEach(st => {
      // Carregadores só com gestão ficam fora dos destaques financeiros: mostra o uso, não o faturamento.
      const own = UBY.isUbyModel(st.model);
      out.push(tile(UBY.unitHref(o.id, st.station), "Carregador em operação", esc(UBY.shortStation(st.station)), `${own ? `${fmt.brl(st.revenue)} · ` : ""}${fmt.int(st.sessions)} recarga(s) em ${esc(monthName)} · ${esc(UBY.modelLabel(st.model))}`, "ok"));
      out.push(tile(UBY.stationHref(o.id, st.station), "Financeiro do carregador", "Custos e resultado", "Centro de custos desta estação"));
    });
    if (!sts.length) out.push(tile("", "Carregador em operação", "Ainda não", o.stage === "Concluida" ? "Sem recargas importadas neste mês para esta obra" : "Aparece aqui quando a estação começar a operar"));
    const mine = (lastTasks || []).filter(t => { const w = workOfName(t.project, lastWorks); return w && String(w.id) === String(o.id); });
    const open = mine.filter(t => t.status !== "Concluida"), late = open.filter(t => t.due && t.days < 0);
    out.push(tile(`#/tarefas/obra/${encodeURIComponent(o.id)}`, "Tarefas da equipe", open.length ? `${fmt.int(open.length)} aberta(s)` : "Nenhuma aberta", late.length ? `${fmt.int(late.length)} atrasada(s)` : mine.length ? `${fmt.int(mine.length - open.length)} concluída(s)` : "Criar tarefa para esta obra", late.length ? "bad" : ""));
    const mp = o.mapLocation;
    out.push(tile(mp?.pointId ? `#/mapa/${encodeURIComponent(mp.pointId)}` : `#/mapa/obra/${encodeURIComponent(o.id)}`, "Mapa de implantação", mp?.pointId ? esc(mp.name || "Ponto vinculado") : "Sem ponto vinculado", mp?.pointId ? "Ver o ponto no mapa" : "Abrir o mapa para vincular"));
    const ut = (o.phases || []).find(ph => ph.name === "Concessionaria");
    if (ut) { const lateU = ut.tasks.filter(t => t.forecastDate && !["done", "na"].includes(t.status) && new Date(t.forecastDate + "T23:59:59") < new Date()).length;
      out.push(tile(o.stage === "Concluida" ? UBY.obraHref(o.id, "fases") : `#/engenharia/${encodeURIComponent(o.id)}`, "Concessionária", `${ut.stats.done + ut.stats.na} de ${ut.stats.total} etapas`, lateU ? `${lateU} com previsão vencida` : ut.stats.doing ? `${ut.stats.doing} em andamento` : `${ut.tasks.filter(t => t.protocol).length} protocolo(s) registrado(s)`, lateU ? "bad" : "")); }
    const an = analyserOf(o, analysers, o.analysis?.url);
    if (an) out.push(tile(`#/analisadores/${encodeURIComponent(an.id)}`, "Analisador de energia", `Pico ${fmt.n1(an.pico_kw)} kW`, `Fator de potência ${fmt.n1(an.fp * 100)}% · medição de ${esc(an.data)}`, an.fp < 0.92 ? "warn" : ""));
    else out.push(tile("#/analisadores", "Analisador de energia", "Sem medição", "Nenhum relatório de carga ligado a este local"));
    return `<nav class="ob-links" aria-label="Esta obra em outras telas">${out.join("")}</nav>`;
  }

  function obraView(target, id, tab) {
    if (!obraCache.has(id)) {
      obraCache.set(id, null);
      UBY.obras().then(r => { obraCloudFlag = !!r.data.cloud?.ok; lastWorks = r.data.works; try { lastTasks = r.api.allTasks(); } catch (_) {} obraCache.set(id, r.api.obraDetail(id) || { missing: true }); }).catch(err => obraCache.set(id, { error: err.message }))
        .finally(() => { if (decodeURIComponent(location.hash).startsWith(`#/obras/obra/${id}`)) render(target, ["obra", id, tab]); });
    }
    const o = obraCache.get(id);
    if (!o) { target.innerHTML = `<div class="loading"><div class="spinner"></div><h2>Abrindo a obra</h2></div>`; return; }
    if (o.error || o.missing) { target.innerHTML = `<p><a href="#/obras">← Obras</a></p><div class="note">${o.error ? esc(o.error) : "Obra não encontrada entre as ativas."}</div>`; return; }
    document.getElementById("crumbTitle").textContent = o.nome;
    const obraCloudOk = !!(snap?.cloud?.ok || obraCloudFlag);
    const gap = o.structureMissing || { phases: 0, tasks: 0, docs: 0 };
    const hasGap = gap.phases + gap.tasks + gap.docs > 0 && !edit.settled.has(String(id));
    const s = o.stats;
    const dd = o.entregaDias;
    let body = "";
    if (tab === "geral") {
      body = `
        <section class="section"><div class="section-head"><div><p class="kicker">Cadastro</p><h2>Dados da obra</h2><p>Nome, cliente, local, etapa, carregadores e entrega. A etapa e a potência atualizam o portfólio.</p></div>
          <button class="btn" id="obToggleForm" type="button">${edit.showForm ? "Fechar" : "✎ Editar dados"}</button></div>
          ${edit.showForm ? `<form id="obForm" class="grid g4" style="gap:10px">
            <label>Nome da obra<input class="search" name="obraNome" value="${esc(o.nome)}" required></label>
            <label>Cliente<input class="search" name="cliente" value="${esc(o.cliente)}"></label>
            <label>Local<input class="search" name="local" value="${esc(o.local)}"></label>
            <label>Etapa<select class="select" name="statusExec">${opt(STAGES.map(v => [v, etapaNome(v)]), o.status)}</select></label>
            <label>Carregadores (quantidade)<input class="search" type="number" min="1" name="qtdCarregadores" value="${o.qtd || 1}"></label>
            <label>Potência de cada (kW)<input class="search" type="number" min="1" name="potenciaCarregador" value="${o.kw || 60}"></label>
            <label>Entrega prevista<input class="search" type="date" name="entrega" value="${esc(o.entrega || "")}"></label>
            <label>Planilha da obra (link)<input class="search" name="obraSheetUrl" value="${esc(o.sheetUrl || "")}"></label>
            <div style="grid-column:1/-1;display:flex;gap:8px;flex-wrap:wrap"><button class="btn primary" type="submit">Salvar dados</button>
              <span class="spacer"></span><button class="btn" type="button" id="obArchive" style="color:var(--uby-red)">Arquivar obra</button></div>
          </form>` : `<div class="grid g4">${mini("Cliente", esc(o.cliente || "—"))}${mini("Local", esc(o.local || "—"))}${mini("Etapa", esc(etapaNome(o.status || "—")))}${mini("Fase que mais segura", o.worstPhase && s.pct < 100 ? esc(faseNome(o.worstPhase.name)) : "—", o.worstPhase && s.pct < 100 ? `${o.worstPhase.pct}% feita` : "obra completa")}</div>`}
        </section>
        <div class="grid g6" style="margin-bottom:18px">
          ${kpi("Avanço", `${s.pct}%`, `${s.done} OK · ${s.na} N/A de ${s.total} tarefas`, "", "lead big")}
          ${kpi("Em andamento", fmt.int(s.doing), `${fmt.int(s.pending)} pendente(s)`, "", s.doing ? "warn" : "")}
          ${kpi("Pendências críticas", fmt.int(o.critical.length), "concessionária, compras, materiais, obra elétrica", "", o.critical.length ? "bad" : "")}
          ${kpi("Potência", `${fmt.int(o.totalKw)} kW`, `${o.qtd} × ${o.kw} kW`)}
          ${kpi("Entrega", o.entrega ? fmt.date(o.entrega + "T12:00:00") : "—", o.entrega && o.stage !== "Concluida" ? (dd < 0 ? `${Math.abs(dd)} dia(s) em atraso` : dd === 0 ? "hoje" : `em ${dd} dia(s)`) : "", "", o.entrega && o.stage !== "Concluida" && dd < 0 ? "bad" : "")}
          ${kpi("Documentos", `${o.docsOk} / ${o.documents.length}`, "recebidos ou N/A")}
        </div>
        <div class="split" style="margin-bottom:18px">
          <section class="section"><div class="section-head"><div><p class="kicker">Checklist</p><h2>Resumo de fases</h2><p>${o.worstPhase && s.pct < 100 ? `Gargalo atual: ${esc(faseNome(o.worstPhase.name))} (${o.worstPhase.pct}%).` : "Obra operacionalmente completa."}</p></div></div>
            <div class="list">${o.phases.map(ph => `<div class="list-row ob-row"${UBY.goAttr(UBY.obraHref(o.id, "fases"), "Abrir fases e tarefas")} style="display:grid;grid-template-columns:1fr auto;gap:4px"><span><strong style="color:var(--uby-ink)">${esc(faseNome(ph.name))}</strong>${ph.critical ? ' <span class="badge warn">crítica</span>' : ""}<small style="display:block;color:var(--uby-muted)">${esc(ph.owner)} · ${ph.stats.done + ph.stats.na}/${ph.stats.total}${ph.stats.doing ? ` · ${ph.stats.doing} em andamento` : ""}</small></span><strong>${ph.stats.pct}%</strong>
              <div class="bar" style="grid-column:1/-1"><span style="width:${ph.stats.pct}%;background:${barColor(ph.stats.pct)}"></span></div></div>`).join("") || `<div class="note">Esta obra ainda não tem checklist de fases.</div>`}</div>
          </section>
          <section class="section"><div class="section-head"><div><p class="kicker">Atenção</p><h2>Pendências críticas (${o.critical.length})</h2></div></div>
            <div class="table-wrap" style="max-height:420px"><table><thead><tr><th>Fase</th><th>Item</th><th>Situação</th><th>Protocolo / previsão</th></tr></thead>
              <tbody>${o.critical.map(c => `<tr${UBY.goAttr(UBY.obraHref(o.id, "fases"), "Abrir fases e tarefas")}><td>${esc(faseNome(c.phase))}</td><td style="white-space:normal"><strong>${esc(faseNome(c.title))}</strong></td><td><span class="badge ${c.status === "Em andamento" ? "warn" : "bad"}">${esc(c.status)}</span></td><td>${esc(c.protocol || "—")}${c.forecastDate ? `<small>prev. ${fmt.date(c.forecastDate + "T12:00:00")}</small>` : ""}</td></tr>`).join("") || `<tr><td colspan="4" class="empty">Nenhuma pendência crítica.</td></tr>`}</tbody></table></div>
            ${o.analysis ? `<h3 style="margin:14px 0 8px">Análise de carga vinculada</h3><div class="list">
              <div class="list-row ob-row"><span>${esc(o.analysis.title)}</span>${o.analysis.url && o.analysis.url !== "#" && !/^(file|blob):/.test(o.analysis.url) ? `<a class="btn link-btn" href="documentos/${esc(o.analysis.url)}" target="_blank" rel="noopener">Abrir ↗</a>` : ""}</div>
              <div class="list-row ob-row"><span>Pico ${esc(o.analysis.peak)} · consumo ${esc(o.analysis.consumption)} · EV ${esc(o.analysis.ev)}</span><small>${esc(o.analysis.status)}</small></div>
              <div class="list-row ob-row" style="display:block;white-space:normal"><small style="color:var(--uby-muted)">Concessionária: ${esc(o.analysis.utility)}<br>Ação: ${esc(o.analysis.action)}</small></div></div>` : ""}
          </section>
        </div>`;
    } else if (tab === "fases") {
      body = o.phases.map(ph => `
        <section class="section"><div class="section-head"><div><p class="kicker">${esc(ph.owner)}</p><h2>${esc(faseNome(ph.name))}${ph.critical ? ' <span class="badge warn">fase crítica</span>' : ""}</h2></div><div class="meta"><strong>${ph.stats.pct}%</strong> · ${ph.stats.done} OK · ${ph.stats.na} N/A · ${ph.stats.doing} em andamento · ${ph.stats.pending} pendente(s)</div></div>
          <div class="table-wrap"><table><thead><tr><th>Tarefa</th><th>Situação</th><th>Protocolo</th><th>Pedido</th><th>Previsão</th><th>Observação</th><th></th></tr></thead>
            <tbody>${ph.tasks.map(t => `<tr class="${t.status === "done" || t.status === "na" ? "muted" : ""}"><td style="white-space:normal"><strong>${esc(faseNome(t.title))}</strong></td>
              <td><select class="select" data-status-task="${esc(t.id)}" data-phase="${esc(ph.name)}" data-before="${esc(t.statusLabel)}" data-title="${esc(t.title)}" aria-label="Situação de ${esc(t.title)}">${opt(TASK_STATUS, t.status)}</select></td>
              <td>${esc(t.protocol || "—")}</td><td>${t.requestDate ? fmt.date(t.requestDate + "T12:00:00") : "—"}</td><td>${t.forecastDate ? fmt.date(t.forecastDate + "T12:00:00") : "—"}</td><td style="white-space:normal;min-width:180px"><small style="color:var(--uby-muted)">${esc(t.note)}</small></td>
              <td><button class="btn" type="button" data-open-task="${esc(t.id)}" title="Protocolo, datas e observação">✎</button></td></tr>
              ${edit.openTask === t.id ? `<tr><td colspan="7"><form class="grid g4" data-task-form="${esc(t.id)}" data-phase="${esc(ph.name)}" style="gap:8px">
                <label>Protocolo<input class="search" name="protocol" value="${esc(t.protocol)}"></label>
                <label>Data do pedido<input class="search" type="date" name="requestDate" value="${esc(t.requestDate)}"></label>
                <label>Previsão<input class="search" type="date" name="forecastDate" value="${esc(t.forecastDate)}"></label>
                <label>Observação<input class="search" name="note" value="${esc(t.note)}"></label>
                <div style="grid-column:1/-1;display:flex;gap:8px"><button class="btn primary" type="submit">Salvar tarefa</button><button class="btn" type="button" data-close-task>Cancelar</button></div></form></td></tr>` : ""}`).join("")}</tbody></table></div>
          <form class="toolbar" data-add-task="${esc(ph.name)}" style="margin-top:8px"><input class="search" name="title" placeholder="Nova tarefa em ${esc(faseNome(ph.name))}" style="flex:1"><button class="btn" type="submit">＋ Adicionar tarefa</button></form>
        </section>`).join("") || `<section class="section"><div class="note">Esta obra ainda não tem checklist de fases.</div></section>`;
    } else if (tab === "pendencias") {
      const open = o.pending.filter(i => i.status !== "Concluida"), done = o.pending.filter(i => i.status === "Concluida");
      const table = rows => `<div class="table-wrap"><table><thead><tr><th>Pendência</th><th>Responsável</th><th>Situação</th><th>Aguardando</th><th>Prazo</th></tr></thead><tbody>
        ${rows.map(i => `<tr><td style="white-space:normal"><strong>${esc(i.title)}</strong>${i.priority ? ` <span class="badge ${i.priority === "Alta" ? "bad" : "neutral"}">${esc(i.priority)}</span>` : ""}${i.note ? `<small>${esc(i.note)}</small>` : ""}</td><td>${esc(i.owner || "sem responsável")}</td>
          <td>${i.status === "Concluida" ? `${esc(i.status)}${i.completedAt ? `<small>${fmt.date(i.completedAt)}</small>` : ""}` : `<select class="select" data-pend="${esc(i.id)}" data-title="${esc(i.title)}">${opt(PEND_STATUS.map(v => [v, v === "Concluida" ? "Concluída ✓" : v]), i.status)}</select>`}</td><td>${esc(i.waitingOn || "—")}</td><td>${i.status === "Concluida" ? "—" : dayBadge(i.days)}</td></tr>`).join("") || `<tr><td colspan="5" class="empty">Nada aqui.</td></tr>`}</tbody></table></div>`;
      body = `<section class="section"><div class="section-head"><div><p class="kicker">Nova pendência</p><h2>Registrar pendência</h2></div></div>
          <form id="obPendForm" class="grid g4" style="gap:8px">
            <label style="grid-column:span 2">Pendência<input class="search" name="title" required></label>
            <label>Responsável<input class="search" name="owner"></label>
            <label>Prazo<input class="search" type="date" name="due"></label>
            <label>Prioridade<select class="select" name="priority">${opt([["Alta", "Alta"], ["Media", "Média"], ["Baixa", "Baixa"]], "Media")}</select></label>
            <label>Situação<select class="select" name="status">${opt(PEND_STATUS.slice(0, 3).map(v => [v, v]), "Pendente")}</select></label>
            <label>Aguardando<input class="search" name="waitingOn" placeholder="ex.: Copel, cliente"></label>
            <label>Observação<input class="search" name="note"></label>
            <div style="grid-column:1/-1"><button class="btn primary" type="submit">＋ Registrar pendência</button></div></form></section>
        <section class="section"><div class="section-head"><div><p class="kicker">Operação da obra</p><h2>Pendências abertas (${open.length})</h2></div></div>${table(open.sort((a, b) => (a.days ?? 99999) - (b.days ?? 99999)))}</section>
        <details class="section"><summary style="cursor:pointer;font-weight:850;color:var(--uby-forest)">Concluídas (${done.length})</summary><div style="margin-top:10px">${table(done)}</div></details>`;
    } else if (tab === "documentos") {
      body = `<section class="section"><div class="section-head"><div><p class="kicker">Arquivos da obra</p><h2>Documentos (${o.docsOk} de ${o.documents.length} recebidos)</h2></div></div>
        <div class="table-wrap"><table><thead><tr><th>Documento</th><th>Fase</th><th>Situação</th><th>Responsável</th><th>Validade / prazo</th><th>Link</th></tr></thead>
          <tbody>${o.documents.map(d => `<tr><td><strong>${esc(d.name)}</strong>${d.fileName ? `<small>${esc(d.fileName)}</small>` : ""}<label class="btn" style="margin-top:6px;display:inline-flex;cursor:pointer">📎 Anexar<input type="file" data-doc-file="${esc(d.id)}" hidden></label></td><td>${esc(faseNome(d.phase))}</td>
            <td><select class="select" data-doc-status="${esc(d.id)}" data-title="${esc(d.name)}">${opt(TASK_STATUS.map(([v, l]) => [v, v === "done" ? "Recebido" : l]), d.status)}</select></td><td>${esc(d.owner || "—")}</td>
            <td>${d.due ? fmt.date(d.due + "T12:00:00") : "—"}</td><td>${/^https?:\/\//.test(d.link) ? `<a href="${esc(d.link)}" target="_blank" rel="noopener">abrir ↗</a>` : esc(d.link || "—")}</td></tr>`).join("") || `<tr><td colspan="6" class="empty">Nenhum documento cadastrado.</td></tr>`}</tbody></table></div></section>`;
    } else if (tab === "prospeccao") {
      const pr = o.prospecting;
      body = `<div class="split"><section class="section"><div class="section-head"><div><p class="kicker">Comercial</p><h2>Prospecção e contrato</h2></div><div class="meta">${pr.contractClosed ? `<span class="badge ok">contrato fechado</span>${pr.contractClosedAt ? `<br>${fmt.date(pr.contractClosedAt)}` : ""}` : '<span class="badge neutral">contrato em aberto</span>'}</div></div>
          <form id="obProspForm" class="grid g2" style="gap:8px">
            <label>Etapa<input class="search" name="stage" value="${esc(pr.stage)}"></label>
            <label>Responsável<input class="search" name="responsible" value="${esc(pr.responsible)}"></label>
            <label>Contato<input class="search" name="contactName" value="${esc(pr.contactName)}"></label>
            <label>Cargo do contato<input class="search" name="contactRole" value="${esc(pr.contactRole)}"></label>
            <label>Telefone<input class="search" name="phone" value="${esc(pr.phone)}"></label>
            <label>E-mail<input class="search" name="email" value="${esc(pr.email)}"></label>
            <label>Próxima ação<input class="search" name="nextAction" value="${esc(pr.nextAction)}"></label>
            <label>Data da próxima ação<input class="search" type="date" name="nextActionDate" value="${esc(pr.nextActionDate)}"></label>
            <label style="grid-column:1/-1">Observações<textarea class="search" name="notes" rows="4">${esc(pr.notes)}</textarea></label>
            <label style="display:flex;gap:8px;align-items:center"><input type="checkbox" name="contractClosed" ${pr.contractClosed ? "checked" : ""}> Contrato fechado</label>
            <div><button class="btn primary" type="submit">Salvar prospecção</button></div>
          </form></section>
        <section class="section"><div class="section-head"><div><p class="kicker">Protocolos</p><h2>Protocolos e prazos (${pr.protocols.length})</h2></div><div class="meta">${pr.documents} documento(s) comerciais</div></div>
          <div class="table-wrap"><table><thead><tr><th>Protocolo</th><th>Número</th><th>Situação</th><th>Prazo</th></tr></thead><tbody>${pr.protocols.map(p => `<tr><td>${esc(p.name || "—")}<small>${esc(p.reference)}</small></td><td>${esc(p.number || "—")}</td><td>${esc(p.status || "—")}</td><td>${p.deadline ? fmt.date(p.deadline + "T12:00:00") : "—"}</td></tr>`).join("") || `<tr><td colspan="4" class="empty">Nenhum protocolo.</td></tr>`}</tbody></table></div>
          <form id="obProtoForm" class="grid g2" style="gap:8px;margin-top:10px">
            <label>Protocolo<input class="search" name="name" placeholder="ex.: Aumento de carga Copel" required></label>
            <label>Número<input class="search" name="number"></label>
            <label>Situação<input class="search" name="status" value="Aberto"></label>
            <label>Prazo<input class="search" type="date" name="deadline"></label>
            <div style="grid-column:1/-1"><button class="btn" type="submit">＋ Adicionar protocolo</button></div></form></section></div>`;
    } else {
      const item = a => `<div class="list-row ob-row" style="display:block"><small style="color:var(--uby-muted)">${fmt.dt(a.at)} · ${esc(a.user)}</small><strong style="display:block;color:var(--uby-ink)">${esc(a.title || "")}</strong><span style="white-space:normal">${esc(a.text || a.detail || "")}${a.after ? ` → ${esc(a.after)}` : ""}</span></div>`;
      body = `<div class="grid g2" style="gap:18px"><section class="section" style="margin:0"><div class="section-head"><div><p class="kicker">Equipe</p><h2>Mensagens da obra</h2></div></div><div class="list" style="max-height:600px;overflow:auto">${o.messages.map(item).join("") || `<div class="note">Nenhuma mensagem nesta obra.</div>`}</div></section>
        <section class="section" style="margin:0"><div class="section-head"><div><p class="kicker">Auditoria</p><h2>Quem alterou o quê</h2></div></div><div class="list" style="max-height:600px;overflow:auto">${o.activity.map(item).join("") || `<div class="note">Sem alterações registradas.</div>`}</div></section></div>`;
    }
    if (!analysers) loadAnalysers().then(() => { if (decodeURIComponent(location.hash).startsWith(`#/obras/obra/${id}`) && !edit.busy && !target.querySelector("form:focus-within")) render(target, ["obra", id, tab]); });
    target.innerHTML = `
      <p style="margin:0 0 12px"><a href="#/obras" style="font-weight:800;font-size:12px">← Obras</a></p>
      <div class="hero"><div><p class="eyebrow">Obra · ${esc(etapaNome(o.stage))}</p><h1>${esc(o.nome)}</h1><p class="lead">${esc(o.cliente)} · ${esc(o.local)}</p></div>
        <div class="callout"><strong>${esc(etapaNome(o.status))} · ${s.pct}% concluída</strong><small>Edite aqui mesmo: dados, tarefas, pendências e documentos gravam direto na base. <span id="obEditStatus">${statusLine()}</span>${o.sheetUrl ? `<br><a href="${esc(o.sheetUrl)}" target="_blank" rel="noopener">planilha da obra ↗</a>` : ""}</small></div></div>
      ${hasGap ? `<div class="note" style="margin-bottom:12px"><strong>Estrutura padrão incompleta:</strong> faltam ${esc(gapText(gap))}. ${edit.err ? `<span class="badge bad">${esc(edit.err)}</span> ` : ""}${edit.busy ? statusLine() : `<button class="btn primary" id="obComplete" type="button">Completar estrutura agora</button>`}</div>` : ""}
      ${obraLinks(o)}
      <div class="toolbar"><div class="seg" id="obraTabs">${OBRA_TABS.map(([k, l]) => `<button data-tab="${k}" class="${tab === k ? "on" : ""}">${l}</button>`).join("")}</div></div>
      ${body}`;
    target.querySelectorAll("#obraTabs button").forEach(b => b.onclick = () => UBY.go(`#/obras/obra/${encodeURIComponent(id)}/${b.dataset.tab}`));
    const cbtn = target.querySelector("#obComplete"); if (cbtn) cbtn.onclick = () => completeStructure(target, [id], tab, ["obra", id, tab]);
    bindEdit(target, id, tab, o);
  }

  function bindEdit(target, id, tab, o) {
    const q = sel => target.querySelector(sel);
    const qa = sel => [...target.querySelectorAll(sel)];
    const tog = q("#obToggleForm"); if (tog) tog.onclick = () => { edit.showForm = !edit.showForm; render(target, ["obra", id, tab]); };
    const form = q("#obForm");
    if (form) form.onsubmit = e => {
      e.preventDefault();
      const f = Object.fromEntries(new FormData(form).entries());
      const ops = ["obraNome", "cliente", "local", "statusExec", "entrega", "obraSheetUrl"].map(k => ({ set: ["project", k], value: String(f[k] || "").trim() }))
        .concat([{ set: ["project", "qtdCarregadores"], value: parseInt(f.qtdCarregadores, 10) || 1 }, { set: ["project", "potenciaCarregador"], value: parseInt(f.potenciaCarregador, 10) || 60 }]);
      edit.showForm = false;
      save(target, id, tab, ops, { type: "project", title: "Dados da obra atualizados", after: `${f.statusExec} · ${f.qtdCarregadores} x ${f.potenciaCarregador} kW` });
    };
    const arch = q("#obArchive");
    if (arch) arch.onclick = async () => {
      if (!await UBY.confirm({ title: `Arquivar a obra "${o.nome}"?`, text: "Ela sai do painel. Nada é apagado: recargas e histórico ficam preservados.", ok: "Arquivar" })) return;
      edit.showForm = false;
      save(target, id, tab, [{ set: ["archived"], value: true }, { set: ["project", "statusExec"], value: "Arquivada" }], { type: "status", title: "Obra arquivada", after: "Arquivada" });
    };
    qa("[data-status-task]").forEach(sel => sel.onchange = () => save(target, id, tab,
      [{ set: ["phases", { name: sel.dataset.phase }, "tasks", { id: sel.dataset.statusTask }, "status"], value: sel.value }],
      { type: "status", title: sel.dataset.title, field: "status", before: sel.dataset.before, after: sel.selectedOptions[0].textContent }));
    qa("[data-open-task]").forEach(b => b.onclick = () => { edit.openTask = edit.openTask === b.dataset.openTask ? "" : b.dataset.openTask; render(target, ["obra", id, tab]); });
    qa("[data-close-task]").forEach(b => b.onclick = () => { edit.openTask = ""; render(target, ["obra", id, tab]); });
    qa("[data-task-form]").forEach(fm => fm.onsubmit = e => {
      e.preventDefault();
      const f = Object.fromEntries(new FormData(fm).entries());
      edit.openTask = "";
      save(target, id, tab, [{ set: ["phases", { name: fm.dataset.phase }, "tasks", { id: fm.dataset.taskForm }], value: { protocol: f.protocol.trim(), requestDate: f.requestDate, forecastDate: f.forecastDate, note: f.note.trim() } }],
        { type: f.protocol ? "protocol" : "update", title: "Tarefa atualizada", after: [f.protocol, f.note].filter(Boolean).join(" · ") });
    });
    qa("[data-add-task]").forEach(fm => fm.onsubmit = e => {
      e.preventDefault();
      const title = String(new FormData(fm).get("title") || "").trim();
      if (!title) return;
      save(target, id, tab, [{ push: ["phases", { name: fm.dataset.addTask }, "tasks"], value: { id: uid(fm.dataset.addTask), title, status: "pending", note: "", protocol: "", requestDate: "", forecastDate: "" } }],
        { type: "update", title: `Tarefa criada em ${fm.dataset.addTask}`, after: title });
    });
    const prf = q("#obProspForm");
    if (prf) prf.onsubmit = e => {
      e.preventDefault();
      const f = Object.fromEntries(new FormData(prf).entries());
      const closed = prf.querySelector("[name=contractClosed]").checked;
      const value = { stage: f.stage.trim(), responsible: f.responsible.trim(), contactName: f.contactName.trim(), contactRole: f.contactRole.trim(), phone: f.phone.trim(), email: f.email.trim(), nextAction: f.nextAction.trim(), nextActionDate: f.nextActionDate, notes: f.notes.trim() };
      const ops = Object.entries(value).map(([k, v]) => ({ set: ["prospecting", k], value: v }))
        .concat([{ set: ["prospecting", "contract", "closed"], value: closed }, { set: ["prospecting", "contract", "closedAt"], value: closed ? (o.prospecting.contractClosedAt || new Date().toISOString()) : "" }]);
      save(target, id, tab, ops, { type: "update", title: "Prospecção atualizada", after: `${value.stage}${closed ? " · contrato fechado" : ""}` });
    };
    const ptf = q("#obProtoForm");
    if (ptf) ptf.onsubmit = e => {
      e.preventDefault();
      const f = Object.fromEntries(new FormData(ptf).entries());
      save(target, id, tab, [{ push: ["prospecting", "protocols"], value: { reference: uid("prot"), name: f.name.trim(), number: f.number.trim(), status: f.status.trim(), deadline: f.deadline } }],
        { type: "protocol", title: "Protocolo criado", after: f.name.trim() });
    };
    const pf = q("#obPendForm");
    if (pf) pf.onsubmit = e => {
      e.preventDefault();
      const f = Object.fromEntries(new FormData(pf).entries());
      if (!String(f.title || "").trim()) return;
      save(target, id, tab, [{ push: ["operation", "pendingItems"], value: { id: uid("pend"), title: f.title.trim(), owner: f.owner.trim(), due: f.due, priority: f.priority, status: f.status, waitingOn: f.waitingOn.trim(), note: f.note.trim(), category: "Pendência operacional", createdAt: new Date().toISOString() } }],
        { type: "update", title: "Pendência criada", after: f.title.trim() });
    };
    qa("[data-pend]").forEach(sel => sel.onchange = () => save(target, id, tab,
      [{ set: ["operation", "pendingItems", { id: sel.dataset.pend }], value: sel.value === "Concluida" ? { status: "Concluida", completedAt: new Date().toISOString() } : { status: sel.value } }],
      { type: "status", title: sel.dataset.title, after: sel.value }));
    qa("[data-doc-status]").forEach(sel => sel.onchange = () => save(target, id, tab,
      [{ set: ["documents", { id: sel.dataset.docStatus }], value: { status: sel.value } }], { type: "document", title: sel.dataset.title, after: sel.selectedOptions[0].textContent }));
    qa("[data-doc-file]").forEach(inp => inp.onchange = () => { const file = inp.files[0]; if (file) uploadDoc(target, id, o.nome, inp.dataset.docFile, file); });
  }

  function render(target, params = []) {
    if (params[0] === "obra" && params[1]) return obraView(target, params[1], OBRA_TABS.some(([k]) => k === params[2]) ? params[2] : "geral");
    const tab = TABS.some(([id]) => id === params[0]) ? params[0] : "portfolio";
    if (!snap) {
      ensure(target, params);
      target.innerHTML = error
        ? `<div class="loading"><h2>Não foi possível ler as obras</h2><p>${esc(error)}</p><button class="btn" onclick="location.reload()">Tentar de novo</button></div>`
        : `<div class="loading"><div class="spinner"></div><h2>Lendo obras, tarefas e prospecção</h2><p>Buscando a base oficial de obras. Leva alguns segundos na primeira vez.</p></div>`;
      return;
    }
    const body = { portfolio, prazos, fases, prospeccao, atividade }[tab]();
    target.innerHTML = head(tab) + body;
    target.querySelectorAll("#obTabs button").forEach(b => b.onclick = () => UBY.go(`#/obras/${b.dataset.tab}`));
    target.querySelector("#obRefresh").onclick = () => { snap = null; obraCache = new Map(); UBY.obras(true); render(target, params); };
    const cAll = target.querySelector("#obCompleteAll"); if (cAll) cAll.onclick = () => completeStructure(target, snap.works.filter(w => w.structureGap && !edit.settled.has(String(w.id))).map(w => w.id), tab, params);
    target.querySelector("#obNew").onclick = () => { edit.newObra = !edit.newObra; edit.err = ""; render(target, params); };
    const cancelNew = target.querySelector("#obNewCancel"); if (cancelNew) cancelNew.onclick = () => { edit.newObra = false; render(target, params); };
    const newForm = target.querySelector("#obNewForm");
    if (newForm) newForm.onsubmit = async e => {
      e.preventDefault();
      if (edit.busy) return;
      const f = Object.fromEntries(new FormData(newForm).entries());
      edit.busy = true; edit.err = ""; target.querySelector("#obEditStatus").innerHTML = statusLine();
      try {
        const api = await UBY.obrasEdit();
        const res = await api.createObra(f);
        edit.busy = false; edit.newObra = false; edit.msg = "Obra criada ✓";
        snap = null; obraCache = new Map();
        await UBY.obras(true).catch(() => {});
        UBY.go(`#/obras/obra/${encodeURIComponent(res.id)}`);
      } catch (err) { edit.busy = false; edit.err = err.message || String(err); render(target, params); }
    };
    target.querySelectorAll("[data-obra]").forEach(el => el.onclick = ev => ev.target.closest("a,button") ? null : UBY.go(`#/obras/obra/${encodeURIComponent(el.dataset.obra)}`));
    target.querySelectorAll("[data-stage]").forEach(el => el.onclick = () => { ui.stage = ui.stage === el.dataset.stage ? "all" : el.dataset.stage; render(target, params); });
    const clear = target.querySelector("#clearStage"); if (clear) clear.onclick = e => { e.preventDefault(); ui.stage = "all"; render(target, params); };
    const search = target.querySelector("#obSearch");
    if (search) search.oninput = () => { ui.search = search.value; clearTimeout(search._t); search._t = setTimeout(() => { render(target, params); const el = target.querySelector("#obSearch"); el.focus(); el.setSelectionRange(el.value.length, el.value.length); }, 250); };
  }

  UBY.register("obras", { render });
})();
