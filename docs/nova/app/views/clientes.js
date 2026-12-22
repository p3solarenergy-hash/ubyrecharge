/* Clientes — inteligência, ranking, recuperação, coortes, cadastro oficial e Clube UBY. */
(function () {
  "use strict";
  const { fmt, esc, kpi } = UBY;
  const TABS = [["visao", "Inteligência"], ["todos", "Todos os clientes"], ["novos", "Clientes novos"], ["alertas", "Alertas e risco"], ["ranking", "Ranking do período"], ["ausentes", "Recuperação"], ["coortes", "Coortes"], ["cadastro", "Cadastro oficial"]];
  const ui = { search: "", sort: "spent", mask: readMask(), rk: { station: "", from: "", to: "" }, al: { level: "", type: "", site: "", q: "" }, dir: { q: "", sort: "revenue", filter: "", site: "" },
    tr: { site: "", preset: "all", from: "", to: "", status: "", q: "", sort: "revP", only: false, limit: 150 },
    nv: { site: "", preset: "30", from: "", to: "", stage: "", q: "", sort: "attention" } };
  let registry = null, registryKey = "";

  function readMask() { try { return localStorage.getItem("uby-nova-mask") === "1"; } catch (_) { return false; } }
  function writeMask(v) { try { localStorage.setItem("uby-nova-mask", v ? "1" : "0"); } catch (_) {} }
  // Modo apresentação: esconde nome, e-mail e telefone sem mudar os números.
  const who = name => ui.mask ? String(name || "").split(/\s+/).map(p => p ? esc(p[0]) + "•••" : "").join(" ") : esc(name);
  const contact = v => !v ? "—" : ui.mask ? "•••" : esc(v);

  // ---------- ligações: cliente → ficha, carregador → tela do carregador ----------
  // As recargas trazem o nome curto do carregador ("CENTRAL JK"); a lista de carregadores diz de qual obra ele é.
  let siteMap = null, siteMapKey = "";
  function siteLink(label) {
    const k = String(UBY.state.status?.loadedAt || "");
    if (!siteMap || siteMapKey !== k) {
      siteMap = new Map(); siteMapKey = k;
      try { UBY.data("compareOptions").stations.forEach(s => { if (!siteMap.has(s.label)) siteMap.set(s.label, s); }); } catch (_) {}
    }
    const s = siteMap.get(String(label || "").replace(/ \(parceiro\)$/, ""));
    return s ? UBY.unitLink(s.workId, s.station, esc(label)) : esc(label);
  }
  const sitesLinks = list => (list || []).filter(Boolean).map(siteLink).join(" · ");
  // Nome do cliente que abre a ficha. No modo apresentação não vira link comum: o endereço da ficha
  // traz o identificador do cliente e apareceria no rodapé do navegador ao passar o mouse.
  function cli(key, name) {
    const label = `<strong>${who(name)}</strong>`;
    if (!key) return label;
    return ui.mask ? `<strong class="cli-go"${UBY.goAttr(UBY.clientHref(key))}>${who(name)}</strong>` : UBY.clientLink(key, label);
  }
  const cliBy = c => cli(window.UBY_CONTATO?.fichaKey(c) || "", c.name);
  // Cartão de indicador que leva para a tela dona do número.
  const kgo = (html, href, title) => html.replace('<article class="kpi', `<article${UBY.goAttr(href, title)} class="kpi`);

  function monthArg() { const p = UBY.periodArg(); return p === undefined ? UBY.state.months.at(-1) || "" : p; }

  function head(label, tab, route = "clientes") {
    return `
      <div class="hero"><div><p class="eyebrow">Rede de recargas · ${esc(label)}</p><h1>Clientes</h1>
        <p class="lead">Quem carrega, quem voltou, quem sumiu e quanto vale cada grupo. Só operação UBY; falhas e sessões próximas de zero não contam como cliente atendido.</p></div>
        <div class="callout"><strong>Dados pessoais</strong><small>Visíveis porque você entrou como ${esc(UBY.state.status.user?.role === "admin" ? "administrador" : "usuário autorizado")}. Use o modo apresentação para mostrar a tela sem identificar ninguém.</small></div></div>
      <div class="toolbar"><div class="seg" id="cliTabs">${TABS.map(([id, l]) => `<button data-tab="${id}" class="${tab === id ? "on" : ""}">${l}</button>`).join("")}<a class="btn" href="#/relacionamento" style="height:28px;padding:0 10px;font-size:11px;font-weight:780;display:inline-flex;align-items:center">Relacionamento</a></div>
        <span class="spacer"></span><label><input type="checkbox" id="maskToggle" ${ui.mask ? "checked" : ""}> Modo apresentação</label></div>`;
  }

  // ---------------------------------------------------------------------
  // Inteligência: evolução e gestão da base. Gráficos usam TODO o histórico da
  // operação UBY (motor: clientTrends); os cartões do topo seguem o mês do seletor.
  // ---------------------------------------------------------------------
  const MES = ["jan", "fev", "mar", "abr", "mai", "jun", "jul", "ago", "set", "out", "nov", "dez"];
  const mLabel = k => `${MES[Number(k.slice(5, 7)) - 1]}/${k.slice(2, 4)}`;
  const dLabel = t => { const d = new Date(t); return `${String(d.getDate()).padStart(2, "0")}/${String(d.getMonth() + 1).padStart(2, "0")}`; };
  const COL = { green: "#187457", blue: "#3d6f8e", gold: "#b98527", red: "#b75450", purple: "#77637d", teal: "#2e8c8c", gray: "#8a95a5" };
  const STATUS_COL = { ativo: COL.green, esfriando: COL.gold, risco: COL.red, perdido: COL.gray };
  // Prazos: quem tem ritmo (3+ dias com recarga) é medido pelo intervalo típico dele; os demais
  // pelos dias corridos. Ver statusFor em analytics-core.js.
  const STATUS_TIP = { ativo: "até 2× o intervalo dele (mín. 7 dias; máx. 30)", esfriando: "até 3× o intervalo (mín. 10; máx. 60)", risco: "até 8× o intervalo (mín. 30; máx. 90)", perdido: "passou do prazo de risco (máx. 90 dias)" };

  // Mês "AAAA-MM" → { from, to }; vazio (Acumulado) → todo o histórico.
  function monthRange(mk) {
    if (!mk) return {};
    const [y, m] = mk.split("-").map(Number);
    return { from: `${mk}-01`, to: `${mk}-${String(new Date(y, m, 0).getDate()).padStart(2, "0")}` };
  }
  const PRESETS = [["all", "Todo o histórico"], ["30", "Últimos 30 dias"], ["90", "Últimos 90 dias"], ["180", "Últimos 6 meses"], ["365", "Últimos 12 meses"], ["month", "Mês do seletor no topo"], ["custom", "Datas (de/até)"]];
  function trendOpts() {
    const f = ui.tr, o = { site: f.site };
    if (/^\d+$/.test(f.preset)) o.lastDays = Number(f.preset);
    else if (f.preset === "month") Object.assign(o, monthRange(monthArg()));
    else if (f.preset === "custom") { o.from = f.from; o.to = f.to; }
    return o;
  }
  function trendsData() { try { return UBY.data("clientTrends", trendOpts()); } catch (err) { return { error: err.message }; } }
  // Sem filtro: últimos 12 meses; com período: até 24. O mês incompleto entra marcado (*).
  const lastMonths = t => t.months.slice(t.range.filtered ? -24 : -12);
  const fullMonths = t => t.months.filter(m => !m.partial);

  function visao(r, t, nc) {
    const s = r.summary, g = r.signals, ok = nc && !nc.error;
    const signals = [];
    if (g.latest) signals.push({ go: "#/comando", cls: g.latest.growthPct >= 0 ? "ok" : "warn", t: "Ritmo mais recente", d: `${fmt.brl(g.latest.revenue)} em ${g.latest.label}; ${g.latest.growthPct >= 0 ? "+" : ""}${fmt.pct1(g.latest.growthPct)} frente ao dia anterior.` });
    signals.push(g.hasPrevWeek ? { go: "#/comparar", cls: g.growth >= 0 ? "ok" : "warn", t: "Tendência de 7 dias", d: `${g.growth >= 0 ? "+" : ""}${fmt.pct1(g.growth)}: ${fmt.brl(g.seven)} nos últimos 7 dias contra ${fmt.brl(g.previous)} no período anterior.` }
      : { cls: "neutral", t: "Tendência de 7 dias", d: `${fmt.brl(g.seven)} nos últimos 7 dias. Sem histórico anterior confirmado para comparar.` });
    signals.push({ go: "#/clientes/coortes", cls: s.recurrence.pct >= 30 ? "ok" : "neutral", t: "Recorrência", d: `${s.recurrence.recurring} de ${s.recurrence.total} clientes históricos voltaram (${fmt.pct1(s.recurrence.pct)}).` });
    if (g.spottAbsent) signals.push({ go: "#/clientes/ausentes", cls: "warn", t: "Recuperação de receita", d: `${g.spottAbsent} recorrente(s) Spott ausentes há 7+ dias.` });
    try {
      const w = UBY.data("customerWatch");
      if (w.counts.critico) signals.push({ go: "#/clientes/alertas/critico", cls: "warn", t: "Clientes importantes em risco", d: `${w.counts.critico} cliente(s) pesados reduziram ou pararam de carregar.` });
    } catch (_) {}
    if (g.failures7) signals.push({ go: "#/unidades", cls: "warn", t: "Operação", d: `${g.failures7} falha(s) nos últimos 7 dias. Confira antes de fazer campanhas.` });

    return `
      <section class="section"><div class="section-head"><div><p class="kicker">Aquisição e retenção</p><h2>Clientes no período</h2></div><div class="meta">Chave do cliente: e-mail, telefone ou nome</div></div>
        <div class="grid g6">
          ${kgo(kpi("Clientes atendidos", fmt.int(s.clients), `${fmt.int(s.sessions)} recargas válidas`, "", "lead big"), "#/clientes/ranking", "Ver o ranking do período")}
          ${ok ? kpi("Novos na rede UBY", fmt.int(nc.totals.network), `1ª recarga na rede · ${fmt.int(nc.totals.returned)} já voltaram · <a href="#/clientes/novos">ver nomes</a>`)
            : kpi("Novos na rede UBY", fmt.int(s.newNetwork), s.clients ? `${fmt.pct1(s.newNetwork / s.clients * 100)} dos atendidos · primeiro uso na rede` : "primeiro uso em toda a rede")}
          ${ok ? kpi("Chegaram de outro carregador", fmt.int(nc.totals.arrivalClients), `${arrivalSites(nc) || "já eram clientes da rede"} · <a href="#/clientes/novos">ver nomes</a>`)
            : kpi("Chegaram de outro carregador", "—", "já eram clientes da rede")}
          ${kgo(kpi("Usam mais de uma estação", fmt.int(s.multiStation), s.clients ? `${fmt.pct1(s.multiStation / s.clients * 100)} dos ativos do período` : "ativos do período"), "#/clientes/todos", "Abrir a lista de clientes")}
          ${kgo(kpi("Recorrência histórica", fmt.pct1(s.recurrence.pct), `${s.recurrence.recurring} de ${s.recurrence.total} voltaram`), "#/clientes/coortes", "Ver o retorno por mês de entrada")}
          ${kgo(kpi("Recorrentes ausentes", fmt.int(s.absentOfficial), `regra Spott · +${s.absent - s.absentOfficial} só na Move para conferir`, "", s.absentOfficial ? "warn" : ""), "#/clientes/ausentes", "Abrir a lista de recuperação")}
        </div>
      </section>
      ${trendsHtml(t)}
      <div class="split" style="margin-bottom:18px">
        <section class="section"><div class="section-head"><div><p class="kicker">Leitura automática</p><h2>Sinais da base</h2><p>Só dados registrados; não inventa previsão nem altera o financeiro. Clique para abrir o detalhe.</p></div></div>
          <div class="list">${signals.map(x => `<div class="list-row"${UBY.goAttr(x.go, "Abrir o detalhe")}><span><strong style="color:var(--uby-ink)">${esc(x.t)}</strong><small style="display:block;color:var(--uby-muted);white-space:normal">${esc(x.d)}${x.go ? " <b>Abrir →</b>" : ""}</small></span><span class="badge ${x.cls}">${x.cls === "warn" ? "ação" : "leitura"}</span></div>`).join("")}</div>
        </section>
        ${entradasHtml(nc)}
      </div>`;
  }

  const br = d => d ? d.split("-").reverse().join("/") : "";

  // ---------------------------------------------------------------------
  // Clientes novos: quem entrou na rede (com nome, onde começou e se voltou para a
  // 2ª recarga) e quem já era cliente e estreou outro carregador. Cada carregador conta
  // à parte (motor: newClients). Antes, com 2 carregadores, "novos nesta estação" bastava.
  // ---------------------------------------------------------------------
  const NV_PRESETS = [["7", "Últimos 7 dias"], ["30", "Últimos 30 dias"], ["90", "Últimos 90 dias"], ["month", "Mês do seletor no topo"], ["all", "Todo o histórico"], ["custom", "Datas (de/até)"]];
  const STAGE = { chamar: ["warn", "Chamar"], aguardando: ["neutral", "Aguardando 2ª"], voltou: ["ok", "Voltou"], esfriou: ["bad", "Esfriou"] };
  const STAGE_ORDER = { chamar: 0, aguardando: 1, esfriou: 2, voltou: 3 };
  const NV_SORT = [["attention", "Quem chamar primeiro"], ["recent", "Mais recentes"], ["value", "Maior gasto"]];
  function nvData(o) { try { return UBY.data("newClients", o); } catch (err) { return { error: err.message }; } }
  function nvOpts() {
    const f = ui.nv, o = { site: f.site };
    if (/^\d+$/.test(f.preset)) o.lastDays = Number(f.preset);
    else if (f.preset === "month") Object.assign(o, monthRange(monthArg()));
    else if (f.preset === "custom") { o.from = f.from; o.to = f.to; }
    return o;
  }
  const arrivalSites = nc => nc.bySite.filter(x => x.arrivals).sort((a, b) => b.arrivals - a.arrivals)
    .map((x, i, l) => i < 3 ? `${esc(x.site)} ${x.arrivals}` : i === 3 ? `+${l.length - 3}` : "").filter(Boolean).join(" · ");
  const stageBadge = n => `<span class="badge ${STAGE[n.stage][0]}">${STAGE[n.stage][1]}</span>`;
  const daysTxt = d => d === 0 ? "hoje" : d === 1 ? "há 1 dia" : `há ${fmt.int(d)} dias`;
  const fichaLink = (key, name) => cli(key, name || "Cliente sem nome");

  // Bloco da Inteligência (mês do seletor): novos na rede + chegadas, com carregador.
  function entradasHtml(nc) {
    const shell = (n, inner) => `<section class="section"><div class="section-head"><div><p class="kicker">Entradas</p><h2>Novos clientes (${n})</h2><p>Onde cada um começou e de onde veio quem já era cliente. <a href="#/clientes/novos">Lista completa e contato →</a></p></div></div>${inner}</section>`;
    if (!nc || nc.error) return shell(0, `<div class="note">Não foi possível montar a lista de novos${nc?.error ? `: ${esc(nc.error)}` : ""}.</div>`);
    const rows = [...nc.network.map(n => ({ ...n, kind: "network" })), ...nc.arrivals.map(a => ({ ...a, kind: "arrival" }))].sort((a, b) => b.first - a.first);
    return shell(rows.length, `<div class="table-wrap" style="max-height:340px"><table><thead><tr><th>Cliente</th><th>Carregador</th><th>Tipo</th><th>1ª recarga</th></tr></thead>
      <tbody>${rows.slice(0, 60).map(n => `<tr><td>${fichaLink(n.key, n.name)}<small>${contact(n.phone || n.email)}</small></td><td><strong>${siteLink(n.site)}</strong>${n.kind === "arrival" ? `<small>veio de ${sitesLinks(n.from) || "outro carregador"}</small>` : ""}</td>
        <td>${n.kind === "network" ? `<span class="badge ok">novo na rede</span> ${stageBadge(n)}` : `<span class="badge neutral">chegou de outro</span>`}</td><td>${fmt.date(n.first)}</td></tr>`).join("") || `<tr><td colspan="4" class="empty">Nenhuma entrada no período.</td></tr>`}</tbody></table></div>
      ${rows.length > 60 ? `<small>Mostrando 60 de ${rows.length}. <a href="#/clientes/novos">Ver todos →</a></small>` : ""}`);
  }

  function nvFilters(d) {
    const f = ui.nv, sites = d && !d.error ? d.sitesAll : [];
    return `<div class="toolbar" style="box-shadow:none;margin-bottom:12px;flex-wrap:wrap">
        <select class="select" id="nvSite"><option value="">Todos os carregadores UBY</option>${sites.map(x => `<option value="${esc(x)}" ${x === f.site ? "selected" : ""}>${esc(x)}</option>`).join("")}</select>
        <select class="select" id="nvPreset">${NV_PRESETS.map(([v, l]) => `<option value="${v}" ${f.preset === v ? "selected" : ""}>${l}</option>`).join("")}</select>
        ${f.preset === "custom" ? `<label>De <input class="select" type="date" id="nvFrom" value="${esc(f.from)}"></label><label>Até <input class="select" type="date" id="nvTo" value="${esc(f.to)}"></label>` : ""}
        ${f.site || f.preset !== "30" ? `<button class="btn" type="button" id="nvClear">Limpar filtros</button>` : ""}
        <span class="spacer"></span>${d && !d.error && d.range.to ? `<small>${esc(f.site || "Rede UBY")} · ${esc(br(d.range.from))} a ${esc(br(d.range.to))} (${fmt.int(d.range.days)} dias) · situação até ${fmt.date(d.asOf)}</small>` : ""}</div>`;
  }

  function nvList(d) {
    const f = ui.nv, q = f.q.trim().toLowerCase();
    const match = n => !q || [n.name, n.email, n.phone, n.site].some(v => String(v || "").toLowerCase().includes(q));
    const list = d.network.filter(n => (!f.stage || n.stage === f.stage) && match(n));
    const by = { attention: (a, b) => STAGE_ORDER[a.stage] - STAGE_ORDER[b.stage] || (a.stage === "chamar" ? b.ageDays - a.ageDays : b.first - a.first),
      recent: (a, b) => b.first - a.first, value: (a, b) => b.revenue - a.revenue };
    return list.sort(by[f.sort] || by.attention);
  }

  function novos(d) {
    const head = `<div class="section-head"><div><p class="kicker">Entradas por carregador</p><h2>Clientes novos</h2><p>Quem fez a 1ª recarga na rede UBY no período, com nome, onde começou e se voltou para a 2ª. E quem já era cliente e estreou outro carregador. Cada carregador conta à parte. Só recargas válidas e pagas.</p></div></div>`;
    if (!d || d.error) return `<section class="section">${head}${nvFilters(d)}<div class="note">Não foi possível montar a lista de novos${d?.error ? `: ${esc(d.error)}` : ""}.</div></section>`;
    const T = d.totals, W = d.settings, f = ui.nv, wa = window.UBY_CONTATO?.isAdmin();
    const list = nvList(d);
    const q = f.q.trim().toLowerCase();
    const arr = d.arrivals.filter(a => !q || [a.name, a.email, a.phone, a.site].some(v => String(v || "").toLowerCase().includes(q)));
    const contato = key => wa ? `<td style="min-width:170px;white-space:normal"><div data-ck="${esc(key)}">${window.UBY_CONTATO.celula(undefined)}</div><button class="btn" type="button" data-wa="${esc(key)}" style="margin-top:4px;padding:3px 9px;font-size:11px">Conversar</button></td>` : "";
    const stageCount = id => id ? d.network.filter(n => n.stage === id).length : d.network.length;
    const slowTxt = (W.slowSites || []).map(x => `só ${esc(x.label)}: ${x.waitDays + 1} a ${x.coolDays}`).join(" · ");
    return `
      <section class="section">${head}${nvFilters(d)}
        <div class="grid g6">
          ${kpi("Novos na rede", fmt.int(T.network), `1ª recarga na UBY · ${fmt.brl(T.revenue)} gastos até agora`, "", "lead")}
          ${kpi("Já voltaram", fmt.int(T.returned), T.mature ? `${fmt.pct1(T.returnPct)} dos que passaram do prazo de espera${T.medianReturn == null ? "" : ` · mediana ${fmt.int(T.medianReturn)} dias`}` : `ninguém com ${W.waitDays}+ dias ainda`)}
          ${kpi("Chamar agora", fmt.int(T.chamar), `${W.waitDays + 1} a ${W.coolDays} dias sem a 2ª recarga${slowTxt ? ` · ${slowTxt}` : ""}`, "", T.chamar ? "warn" : "")}
          ${kpi("Aguardando a 2ª", fmt.int(T.aguardando), `1ª recarga há até ${W.waitDays} dias${(W.slowSites || []).map(x => ` · só ${esc(x.label)}: ${x.waitDays}`).join("")}`)}
          ${kpi("Esfriaram", fmt.int(T.esfriou), `mais de ${W.coolDays} dias sem voltar${(W.slowSites || []).map(x => ` · só ${esc(x.label)}: ${x.coolDays}`).join("")}`)}
          ${kpi("Chegaram de outro carregador", fmt.int(T.arrivalClients), `já usavam a rede · ${f.site ? (d.bySite.find(x => x.site === f.site)?.origins.map(o => `de ${esc(o.site)} ${o.n}`).join(" · ") || "nenhum no período") : arrivalSites(d) || "nenhum no período"}`)}
        </div>
      </section>
      <section class="section"><div class="section-head"><div><p class="kicker">Por carregador</p><h2>Onde os novos entraram</h2><p>"Estrearam na rede aqui": 1ª recarga UBY foi neste carregador. "Chegaram de outro": já eram clientes e passaram a usar este. Clique na linha para filtrar.</p></div></div>
        <div class="table-wrap"><table><thead><tr><th>Carregador</th><th class="num">Estrearam na rede aqui</th><th class="num">Chegaram de outro</th><th class="num">Total de novos</th><th>Vieram de</th><th class="num">Voltaram</th><th class="num">Chamar</th></tr></thead>
          <tbody>${d.bySite.map(x => `<tr data-nvsite="${esc(x.site)}" style="cursor:pointer${f.site === x.site ? ";background:var(--uby-surface-soft)" : ""}"><td><strong>${esc(x.site)}</strong></td><td class="num">${fmt.int(x.network)}</td><td class="num">${fmt.int(x.arrivals)}</td><td class="num"><strong>${fmt.int(x.total)}</strong></td>
            <td style="white-space:normal">${x.origins.map(o => `${esc(o.site)} ${o.n}`).join(" · ") || "—"}</td><td class="num">${x.network ? `${fmt.int(x.returned)} de ${fmt.int(x.network)}` : "—"}</td><td class="num">${x.chamar ? `<span class="badge warn">${fmt.int(x.chamar)}</span>` : "—"}</td></tr>`).join("") || `<tr><td colspan="7" class="empty">Nenhum cliente novo no período.</td></tr>`}</tbody></table></div>
      </section>
      <section class="section"><div class="section-head"><div><p class="kicker">Dar atenção</p><h2>Novos na rede (${fmt.int(list.length)})</h2><p>"Chamar": fez a 1ª recarga há ${W.waitDays + 1} a ${W.coolDays} dias e não voltou. É a melhor hora para perguntar se deu tudo certo.${(W.slowSites || []).map(x => ` Quem só usa o ${esc(x.label)} tem prazo maior (${x.waitDays + 1} a ${x.coolDays} dias; esfria depois de ${x.coolDays}): lá o público é variado, não é só motorista de aplicativo.`).join("")} Dias contados até a última recarga importada (${fmt.date(d.asOf)}).</p></div></div>
        <div class="toolbar" style="box-shadow:none;flex-wrap:wrap"><div class="seg" id="nvStage">${[["", "Todos"], ...d.stages].map(([id, l]) => `<button data-stage="${id}" class="${f.stage === id ? "on" : ""}">${l} (${stageCount(id)})</button>`).join("")}</div>
          <input class="search" id="nvSearch" placeholder="Buscar nome, telefone ou carregador" value="${esc(f.q)}">
          <select class="select" id="nvSort">${NV_SORT.map(([v, l]) => `<option value="${v}" ${f.sort === v ? "selected" : ""}>${l}</option>`).join("")}</select>
          <span class="spacer"></span><button class="btn" type="button" id="nvCsv" ${list.length || arr.length ? "" : "disabled"}>Baixar lista (CSV)</button></div>
        <div class="table-wrap" style="max-height:620px"><table><thead><tr><th>Cliente</th><th>Começou em</th><th>1ª recarga</th><th>Depois disso</th><th>Situação</th>${wa ? "<th>Contato</th>" : ""}</tr></thead>
          <tbody>${list.slice(0, 200).map(n => `<tr><td>${fichaLink(n.key, n.name)}<small>${contact(n.phone || n.email)}</small></td>
            <td><strong>${esc(n.site)}</strong><small>${fmt.date(n.first)} · ${daysTxt(n.ageDays)}</small></td>
            <td>${fmt.kwh(n.firstKwh)}<small>${fmt.brl(n.firstRevenue)}</small></td>
            <td style="white-space:normal">${n.returned ? `voltou em ${fmt.int(n.daysToReturn)} dia(s) · ${fmt.int(n.visits)} dias com recarga` : "ainda não voltou"}<small>${fmt.int(n.n)} recarga(s) · ${fmt.brl(n.revenue)}${n.sites.length > 1 ? ` · usa ${esc(n.sites.join(" · "))}` : ""}</small></td>
            <td>${stageBadge(n)}<small>última ${daysTxt(n.daysSince)}${n.pace ? ` · prazo ${esc(n.pace)} (${n.coolDays} dias)` : ""}</small></td>${contato(n.key)}</tr>`).join("") || `<tr><td colspan="${wa ? 6 : 5}" class="empty">Nenhum cliente novo com esse filtro.</td></tr>`}</tbody></table></div>
        ${list.length > 200 ? `<small>Mostrando 200 de ${list.length}; o CSV leva a lista inteira.</small>` : ""}
      </section>
      <section class="section"><div class="section-head"><div><p class="kicker">Já eram clientes</p><h2>Chegaram de outro carregador (${fmt.int(arr.length)})</h2><p>Primeira recarga neste carregador num dia em que o cliente já usava a rede. Mostra de onde veio.</p></div></div>
        <div class="table-wrap" style="max-height:520px"><table><thead><tr><th>Cliente</th><th>Estreou em</th><th>Veio de</th><th>Neste carregador</th><th>Última recarga</th>${wa ? "<th>Contato</th>" : ""}</tr></thead>
          <tbody>${arr.slice(0, 200).map(a => `<tr><td>${fichaLink(a.key, a.name)}<small>${contact(a.phone || a.email)}</small></td>
            <td><strong>${esc(a.site)}</strong><small>${fmt.date(a.first)}</small></td>
            <td style="white-space:normal">${esc(a.from.join(" · ") || "—")}<small>cliente desde ${esc(br(a.clientSince))}${a.newNetworkToo ? " (novo no período)" : ""}</small></td>
            <td>${fmt.int(a.n)} recarga(s)<small>${fmt.brl(a.revenue)} · ${fmt.kwh(a.kwh)}</small></td>
            <td>${daysTxt(a.daysSince)}</td>${contato(a.key)}</tr>`).join("") || `<tr><td colspan="${wa ? 6 : 5}" class="empty">Ninguém estreou outro carregador no período.</td></tr>`}</tbody></table></div>
      </section>`;
  }

  function novosCsv(d) {
    const q = v => `"${String(v ?? "").replace(/"/g, '""')}"`;
    const dt = t => new Date(t).toLocaleDateString("pt-BR");
    const money = v => Number(v || 0).toFixed(2).replace(".", ",");
    const head = ["Tipo", "Cliente", "Telefone", "E-mail", "Carregador", "Veio de", "1ª recarga", "Situação", "Voltou em (dias)", "Recargas", "Gasto (R$)", "Dias sem recarga"];
    const rows = [...nvList(d).map(n => ["novo na rede", n.name, n.phone, n.email, n.site, "", dt(n.first), STAGE[n.stage][1], n.daysToReturn ?? "", n.n, money(n.revenue), n.daysSince]),
      ...d.arrivals.map(a => ["chegou de outro carregador", a.name, a.phone, a.email, a.site, a.from.join(" + "), dt(a.first), "", "", a.n, money(a.revenue), a.daysSince])];
    const blob = new Blob(["\ufeff" + [head, ...rows].map(r => r.map(q).join(";")).join("\r\n")], { type: "text/csv;charset=utf-8" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob); a.download = `clientes-novos-${new Date().toISOString().slice(0, 10)}.csv`;
    document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 2000);
  }
  function trendsFilters(t) {
    const f = ui.tr, sites = t && !t.error ? t.sitesAll : [];
    return `<div class="toolbar" style="box-shadow:none;margin-bottom:12px;flex-wrap:wrap">
        <select class="select" id="trSite"><option value="">Todos os carregadores UBY</option>${sites.map(x => `<option value="${esc(x)}" ${x === f.site ? "selected" : ""}>${esc(x)}</option>`).join("")}</select>
        <select class="select" id="trPreset">${PRESETS.map(([v, l]) => `<option value="${v}" ${f.preset === v ? "selected" : ""}>${l}</option>`).join("")}</select>
        ${f.preset === "custom" ? `<label>De <input class="select" type="date" id="trFrom" value="${esc(f.from)}"></label><label>Até <input class="select" type="date" id="trTo" value="${esc(f.to)}"></label>` : ""}
        ${f.site || f.preset !== "all" ? `<button class="btn" type="button" id="trClear">Limpar filtros</button>` : ""}
        <span class="spacer"></span>${t && !t.error && t.range.to ? `<small>${esc(f.site || "Rede UBY")} · ${esc(br(t.range.from))} a ${esc(br(t.range.to))} (${fmt.int(t.range.days)} dias)</small>` : ""}</div>`;
  }

  function trendsHtml(t) {
    const shell = inner => `<section class="section"><div class="section-head"><div><p class="kicker">Gestão da base</p><h2>Como a base está andando</h2></div></div>${trendsFilters(t)}${inner}</section>`;
    if (!t || t.error) return shell(`<div class="note">Não foi possível montar os gráficos da base${t?.error ? `: ${esc(t.error)}` : ""}.</div>`);
    if (!t.months.length) return shell(`<div class="empty">Sem recargas válidas com esses filtros.</div>`);
    const full = fullMonths(t), lm = full.at(-1), pm = full.at(-2);
    const cur = t.months.at(-1), pt = t.periodTotals, filt = t.range.filtered;
    const delta = (a, b) => b ? (a / b - 1) * 100 : null;
    const dTxt = (v, suf = "vs mês anterior") => v === null ? "sem mês anterior" : `${v >= 0 ? "+" : ""}${fmt.pct1(v)} ${suf}`;
    const st = Object.fromEntries(t.status.map(x => [x.id, x]));
    const base = t.status.reduce((a, x) => a + x.clients, 0);
    const wk = t.weeks.at(-1), wkPrev = t.weeks.at(-2);
    const fr = t.firstReturn, top = t.frequency.find(f => f.id === "10+"), one = t.frequency.find(f => f.id === "1");
    const asOf = t.asOf ? fmt.dt(new Date(t.asOf).toISOString()) : "—";
    const winTxt = t.sitesWindow === "period" ? "no período" : "nos últimos 30 dias";
    const concTxt = ui.tr.preset === "all" ? "dos últimos 90 dias" : "do período";
    return `
      <section class="section"><div class="section-head"><div><p class="kicker">Gestão da base</p><h2>Como a base está andando</h2><p>Escolha o carregador e o período. O histórico anterior ao período continua valendo para saber quem é novo e quem voltou. Situação dos clientes contada até ${esc(asOf)}.</p></div>
          <div class="meta">${fmt.int(base)} clientes conhecidos${ui.tr.site ? ` em ${esc(ui.tr.site)}` : ""}</div></div>
        ${trendsFilters(t)}
        <div class="grid g6">
          ${kpi(filt ? "Clientes no período" : "Clientes atendidos", fmt.int(pt.clients), `${fmt.int(pt.fresh)} novos · ${fmt.int(pt.sessions)} recargas`, "", "lead")}
          ${kpi(filt ? "Receita no período" : "Receita total", fmt.brl(pt.revenue), `${fmt.brl(pt.clients ? pt.revenue / pt.clients : 0)} por cliente · ${fmt.kwh0(pt.kwh)}`)}
          ${kpi("Base ativa", fmt.int(st.ativo?.clients || 0), `${fmt.pct1(base ? (st.ativo?.clients || 0) / base * 100 : 0)} da base · ${fmt.int(st.ativo?.recurring || 0)} recorrentes`)}
          ${kpi(`Retenção ${lm ? mLabel(lm.key) : ""}`, lm?.retentionPct == null ? "—" : fmt.pct1(lm.retentionPct), lm ? `ficaram ${fmt.int(lm.retained)} de ${fmt.int(lm.retained + lm.lost)} do mês anterior` : "último mês fechado", "", lm && lm.retentionPct !== null && lm.retentionPct < 40 ? "warn" : "")}
          ${kpi("Voltam para a 2ª recarga", fmt.pct1(fr.returnPct), `${fmt.int(fr.returned)} de ${fmt.int(fr.mature)} · mediana ${fr.medianDays == null ? "—" : fmt.int(fr.medianDays) + " dias"}`, "", fr.mature && fr.returnPct < 40 ? "warn" : "")}
          ${kpi("Em risco ou esfriando", fmt.int((st.esfriando?.clients || 0) + (st.risco?.clients || 0)), `${fmt.int((st.esfriando?.recurring || 0) + (st.risco?.recurring || 0))} recorrentes para reativar`, "", "warn")}
        </div>
        <div class="list" style="margin-top:10px"><div class="list-row"><span>Clientes na última semana: <strong>${fmt.int(wk?.active || 0)}</strong>${wkPrev ? ` (${dTxt(delta(wk.active, wkPrev.active), "vs semana anterior")})` : ""} · R$ por cliente em ${lm ? mLabel(lm.key) : "—"}: <strong>${lm ? fmt.brl(lm.perClient) : "—"}</strong>${lm && pm ? ` (${dTxt(delta(lm.perClient, pm.perClient))})` : ""}</span></div></div>
      </section>
      <div class="split" style="margin-bottom:18px">
        <section class="section"><div class="section-head"><div><p class="kicker">Mês a mês</p><h2>Entradas, permanência e saídas</h2><p>Cada barra é o mês: quem ficou do mês anterior, quem voltou depois de sumir, quem chegou e (para baixo) quem estava no mês anterior e não voltou.${cur?.partial ? " Meses com * estão incompletos." : ""}</p></div></div>
          <div class="chart-box" style="height:300px"><canvas id="chBaseFlow"></canvas></div></section>
        <section class="section"><div class="section-head"><div><p class="kicker">Valor do cliente</p><h2>Receita e uso por cliente ativo</h2><p>Quanto cada cliente ativo deixou no mês e quantas vezes carregou.</p></div></div>
          <div class="chart-box" style="height:300px"><canvas id="chBaseValue"></canvas></div></section>
      </div>
      <section class="section"><div class="section-head"><div><p class="kicker">Acompanhamento semanal</p><h2>Clientes por semana (últimas ${t.weeks.length})</h2><p>Janelas de 7 dias terminando na última recarga do período: clientes atendidos (novos + que já eram da casa) e faturamento.</p></div>
          <div class="meta">${wk ? `${fmt.int(wk.active)} clientes · ${fmt.brl(wk.revenue)} na última semana` : ""}</div></div>
        <div class="chart-box" style="height:260px"><canvas id="chBaseWeeks"></canvas></div></section>
      <div class="grid g3" style="margin-bottom:18px">
        <section class="section" style="margin:0"><div class="section-head"><div><p class="kicker">Situação</p><h2>Saúde da base</h2><p>Pelo tempo sem recarga comparado ao ritmo de cada cliente: quem voltava a cada 2 dias e sumiu há 13 já está em risco. Quem tem 1 ou 2 recargas segue 30/60/90 dias. Clique para ver a lista.</p></div></div>
          <div class="chart-box sm"><canvas id="chBaseStatus"></canvas></div>
          <div class="list" style="margin-top:10px">${t.status.map(x => `<div class="list-row" data-status="${x.id}" style="cursor:pointer"><span><strong style="color:${STATUS_COL[x.id]}">●</strong> ${esc(x.label)}<small style="display:block;color:var(--uby-muted)">${esc(STATUS_TIP[x.id])} · ${fmt.int(x.recurring)} recorrentes</small></span><span><strong>${fmt.int(x.clients)}</strong></span></div>`).join("")}</div></section>
        <section class="section" style="margin:0"><div class="section-head"><div><p class="kicker">Onde está o dinheiro</p><h2>Frequência × receita</h2><p>Recargas de cada cliente ${filt ? "no período" : "no histórico"}. ${top && top.clients ? `${fmt.pct1(top.clientsPct)} dos clientes (10+ recargas) geram ${fmt.pct1(top.revenuePct)} da receita.` : ""}</p></div></div>
          <div class="chart-box"><canvas id="chBaseFreq"></canvas></div>
          <small>${one ? `${fmt.int(one.clients)} clientes (${fmt.pct1(one.clientsPct)}) fizeram só uma recarga: é o público de conversão.` : ""}</small></section>
        <section class="section" style="margin:0"><div class="section-head"><div><p class="kicker">Conversão</p><h2>Tempo até a 2ª recarga</h2><p>Clientes que entraram ${filt ? "no período" : ""} e têm 30+ dias desde a primeira recarga. ${fmt.int(fr.never)} ainda não voltaram.</p></div></div>
          <div class="chart-box"><canvas id="chBaseReturn"></canvas></div>
          <small>${fr.medianDays == null ? "" : `Metade dos que voltam faz isso em até ${fmt.int(fr.medianDays)} dia(s): é a janela ideal para o lembrete.`}</small></section>
      </div>
      <div class="grid g2" style="margin-bottom:18px">
        <section class="section" style="margin:0"><div class="section-head"><div><p class="kicker">Concentração</p><h2>Dependência dos maiores clientes</h2><p>Receita ${concTxt} acumulada do maior para o menor cliente. Quanto mais a curva sobe cedo, mais a receita depende de poucos.</p></div>
            <div class="meta">${t.pareto.clients ? `20% dos clientes = ${fmt.pct1(t.pareto.top20)} da receita` : ""}</div></div>
          <div class="chart-box"><canvas id="chBasePareto"></canvas></div></section>
        <section class="section" style="margin:0"><div class="section-head"><div><p class="kicker">Por carregador</p><h2>Clientes ${winTxt}</h2><p>Novos no carregador (primeira vez ali) e recorrentes. Compara todos os carregadores${ui.tr.site ? "; o escolhido fica destacado" : ""}. Clique numa barra para filtrar.</p></div></div>
          <div class="chart-box" style="height:${Math.max(220, t.sites.length * 34 + 60)}px"><canvas id="chBaseSites"></canvas></div></section>
      </div>
      ${controleHtml(t)}`;
  }

  // Controle de clientes: todos os clientes do filtro com situação, uso no período e histórico.
  const STATUS_BADGE = { ativo: "ok", esfriando: "warn", risco: "bad", perdido: "neutral" };
  const STATUS_NAME = { ativo: "Ativo", esfriando: "Esfriando", risco: "Em risco", perdido: "Perdido" };
  function controleRows(t) {
    const f = ui.tr, q = f.q.trim().toLowerCase();
    const list = t.clients.filter(c => (!f.status || (f.status === "novo" ? c.isNew || (!t.range.filtered && c.n === 1) : f.status === "unico" ? c.n === 1 : c.status === f.status))
      && (!f.only || c.nP > 0) && (!q || `${c.name} ${c.email} ${c.phone}`.toLowerCase().includes(q)));
    const by = { revP: (a, b) => b.revP - a.revP || b.revenue - a.revenue, revenue: (a, b) => b.revenue - a.revenue, nP: (a, b) => b.nP - a.nP || b.revP - a.revP,
      recent: (a, b) => b.last - a.last, absent: (a, b) => b.daysSince - a.daysSince, name: (a, b) => a.name.localeCompare(b.name, "pt-BR") };
    return list.sort(by[f.sort] || by.revP);
  }
  function controleHtml(t) {
    const f = ui.tr, rows = controleRows(t), filt = t.range.filtered;
    const cnt = id => t.clients.filter(c => c.status === id).length;
    const chips = [["", `Todos (${fmt.int(t.clients.length)})`], ...t.status.map(x => [x.id, `${x.label} (${fmt.int(cnt(x.id))})`]),
      ["unico", `Só 1 recarga (${fmt.int(t.clients.filter(c => c.n === 1).length)})`]];
    if (filt) chips.push(["novo", `Novos no período (${fmt.int(t.clients.filter(c => c.isNew).length)})`]);
    const shown = rows.slice(0, f.limit);
    return `
      <section class="section" id="trControle"><div class="section-head"><div><p class="kicker">Controle</p><h2>Clientes ${esc(f.site || "da rede UBY")} (${fmt.int(rows.length)})</h2><p>Situação pela última recarga até ${esc(br(t.range.to))}. ${filt ? "Colunas \"período\" contam só o intervalo escolhido." : ""} Clique no cliente para abrir a ficha.</p></div>
          <div class="meta">${fmt.brl(rows.reduce((s, c) => s + c.revP, 0))} ${filt ? "no período" : "no histórico"}</div></div>
        <div class="toolbar" style="box-shadow:none;flex-wrap:wrap"><div class="seg" id="trStatus">${chips.map(([id, l]) => `<button data-st="${id}" class="${f.status === id ? "on" : ""}">${esc(l)}</button>`).join("")}</div></div>
        <div class="toolbar" style="box-shadow:none;flex-wrap:wrap"><input class="search" id="trSearch" placeholder="Buscar nome, e-mail ou telefone" value="${esc(f.q)}">
          <select class="select" id="trSort">${[["revP", filt ? "Maior receita no período" : "Maior receita"], ["nP", "Mais recargas"], ["recent", "Recarga mais recente"], ["absent", "Mais tempo sem recarga"], ["revenue", "Maior receita histórica"], ["name", "Nome"]].map(([v, l]) => `<option value="${v}" ${f.sort === v ? "selected" : ""}>${l}</option>`).join("")}</select>
          ${filt ? `<label><input type="checkbox" id="trOnly" ${f.only ? "checked" : ""}> Só quem carregou no período</label>` : ""}
          <span class="spacer"></span><button class="btn" type="button" id="trCsv">Baixar CSV</button></div>
        <div class="table-wrap" style="max-height:640px"><table><thead><tr><th>Cliente</th><th>Situação</th><th>Carregador principal</th><th class="num">Recargas${filt ? " período" : ""}</th><th class="num">Receita${filt ? " período" : ""}</th>${filt ? `<th class="num">Recargas total</th><th class="num">Receita total</th>` : ""}<th class="num">Ticket médio</th><th class="num">Volta a cada</th><th>Última recarga</th></tr></thead>
          <tbody>${shown.map(c => `<tr data-key="${esc(c.key)}" style="cursor:pointer"><td><strong>${who(c.name || "Cliente sem nome")}</strong>${c.isNew ? ' <span class="badge ok">novo</span>' : ""}<small>${contact(c.phone || c.email)}</small></td>
            <td><span class="badge ${STATUS_BADGE[c.status]}">${STATUS_NAME[c.status]}</span></td><td>${esc(c.mainSite)}${c.sites > 1 ? `<small>+${c.sites - 1} carregador(es)</small>` : ""}</td>
            <td class="num">${fmt.int(filt ? c.nP : c.n)}</td><td class="num"><strong>${fmt.brl(filt ? c.revP : c.revenue)}</strong></td>${filt ? `<td class="num">${fmt.int(c.n)}</td><td class="num">${fmt.brl(c.revenue)}</td>` : ""}
            <td class="num">${fmt.brl(c.ticket)}</td><td class="num">${c.medianGap == null ? "—" : `${fmt.int(Math.max(1, Math.round(c.medianGap)))} dias`}</td>
            <td>${fmt.dt(new Date(c.last).toISOString())}<small>${c.daysSince === 0 ? "hoje" : `há ${fmt.int(c.daysSince)} dia(s)`}</small></td></tr>`).join("") || `<tr><td colspan="${filt ? 10 : 8}" class="empty">Nenhum cliente com esses filtros.</td></tr>`}</tbody></table></div>
        ${rows.length > shown.length ? `<div style="margin-top:10px;text-align:center"><button class="btn" type="button" id="trMore">Mostrar mais (${fmt.int(rows.length - shown.length)} restantes)</button></div>` : ""}
      </section>`;
  }
  function controleCsv(t) {
    const q = v => `"${String(v ?? "").replace(/"/g, '""')}"`, n2 = v => Number(v || 0).toFixed(2).replace(".", ",");
    const head = ["Cliente", "Telefone", "E-mail", "Situação", "Novo no período", "Carregador principal", "Recargas no período", "Receita no período", "kWh no período", "Recargas total", "Receita total", "Ticket médio", "Intervalo típico (dias)", "Última recarga", "Dias sem recarga"];
    const rows = controleRows(t).map(c => [c.name, c.phone, c.email, STATUS_NAME[c.status], c.isNew ? "sim" : "", c.mainSite, c.nP, n2(c.revP), n2(c.kwhP), c.n, n2(c.revenue), n2(c.ticket),
      c.medianGap == null ? "" : Math.round(c.medianGap), new Date(c.last).toLocaleDateString("pt-BR"), c.daysSince]);
    const blob = new Blob(["\ufeff" + [head, ...rows].map(r => r.map(q).join(";")).join("\r\n")], { type: "text/csv;charset=utf-8" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob); a.download = `clientes-${(ui.tr.site || "rede").replace(/\W+/g, "-").toLowerCase()}-${t.range.from}-a-${t.range.to}.csv`;
    document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 2000);
  }

  function bindTrends(target, t) {
    const re = (keepFocus) => {
      const y = window.scrollY; render(target, ["visao"]); window.scrollTo(0, y);
      if (keepFocus) { const el = target.querySelector(keepFocus); if (el) { el.focus(); el.setSelectionRange?.(el.value.length, el.value.length); } }
    };
    const set = (k, v) => { ui.tr[k] = v; ui.tr.limit = 150; re(); };
    target.querySelector("#trSite")?.addEventListener("change", e => set("site", e.target.value));
    target.querySelector("#trPreset")?.addEventListener("change", e => set("preset", e.target.value));
    target.querySelector("#trFrom")?.addEventListener("change", e => set("from", e.target.value));
    target.querySelector("#trTo")?.addEventListener("change", e => set("to", e.target.value));
    target.querySelector("#trClear")?.addEventListener("click", () => { Object.assign(ui.tr, { site: "", preset: "all", from: "", to: "", status: "", limit: 150 }); re(); });
    if (!t || t.error || !t.months.length) return;
    target.querySelectorAll("#trStatus button").forEach(b => b.onclick = () => set("status", b.dataset.st));
    target.querySelectorAll("[data-status]").forEach(el => el.onclick = () => { ui.tr.status = el.dataset.status; ui.tr.limit = 150; re(); target.querySelector("#trControle")?.scrollIntoView({ behavior: "smooth" }); });
    target.querySelector("#trSort").onchange = e => set("sort", e.target.value);
    target.querySelector("#trOnly")?.addEventListener("change", e => set("only", e.target.checked));
    target.querySelector("#trCsv").onclick = () => controleCsv(t);
    target.querySelector("#trMore")?.addEventListener("click", () => { ui.tr.limit += 300; re(); });
    target.querySelectorAll("#trControle tr[data-key]").forEach(tr => tr.onclick = () => UBY.go(`#/clientes/todos/${encodeURIComponent(tr.dataset.key)}`));
    const s = target.querySelector("#trSearch");
    s.oninput = () => { ui.tr.q = s.value; clearTimeout(s._t); s._t = setTimeout(() => re("#trSearch"), 250); };
    const ch = Chart.getChart?.("chBaseSites");
    if (ch) ch.options.onClick = (_, els) => { if (els.length) set("site", t.sites[els[0].index].site === ui.tr.site ? "" : t.sites[els[0].index].site); };
  }

  function trendsCharts(t) {
    if (!t || t.error || !t.months.length) return;
    const ms = lastMonths(t), labels = ms.map(m => mLabel(m.key) + (m.partial ? "*" : ""));
    const money = v => fmt.brl(v);
    UBY.chart("chBaseFlow", { type: "bar", data: { labels, datasets: [
      { label: "Ficaram", data: ms.map(m => m.retained), backgroundColor: COL.green, stack: "s", borderRadius: 3 },
      { label: "Voltaram", data: ms.map(m => m.reactivated), backgroundColor: COL.blue, stack: "s", borderRadius: 3 },
      { label: "Novos", data: ms.map(m => m.fresh), backgroundColor: COL.gold, stack: "s", borderRadius: 3 },
      { label: "Não voltaram", data: ms.map(m => -m.lost), backgroundColor: COL.red + "b3", stack: "s", borderRadius: 3 }
    ] }, options: UBY.baseChartOptions({ scales: { x: { stacked: true, grid: { display: false } }, y: { stacked: true, ticks: { precision: 0, callback: v => Math.abs(v) } } },
      plugins: { legend: { labels: { boxWidth: 10, font: { size: 11 } } }, tooltip: { callbacks: { label: c => `${c.dataset.label}: ${Math.abs(c.raw)}`,
        footer: items => { const m = ms[items[0].dataIndex]; return `Ativos: ${m.active}${m.retentionPct == null ? "" : ` · retenção ${fmt.pct1(m.retentionPct)}`}`; } } } } }) });
    UBY.chart("chBaseValue", { type: "line", data: { labels, datasets: [
      { label: "R$ por cliente", data: ms.map(m => m.perClient), borderColor: COL.green, backgroundColor: COL.green + "26", fill: true, tension: 0.4, pointRadius: 3, borderWidth: 2, yAxisID: "y" },
      { label: "Recargas por cliente", data: ms.map(m => m.sessionsPerClient), borderColor: COL.blue, backgroundColor: "transparent", tension: 0.4, pointRadius: 3, borderWidth: 2, yAxisID: "y1" }
    ] }, options: UBY.baseChartOptions({ scales: { x: { grid: { display: false } }, y: { beginAtZero: true, ticks: { callback: v => `R$ ${v}` } },
      y1: { beginAtZero: true, position: "right", grid: { display: false } } },
      plugins: { legend: { labels: { boxWidth: 10, font: { size: 11 } } }, tooltip: { callbacks: { label: c => c.datasetIndex === 0 ? `R$ por cliente: ${money(c.raw)}` : `Recargas por cliente: ${fmt.n1(c.raw)}` } } } }) });
    const w = t.weeks, wl = w.map(x => dLabel(x.end));
    UBY.chart("chBaseWeeks", { type: "bar", data: { labels: wl, datasets: [
      { type: "bar", label: "Já eram clientes", data: w.map(x => x.returning), backgroundColor: COL.green, stack: "c", borderRadius: 3, yAxisID: "y", order: 2 },
      { type: "bar", label: "Novos", data: w.map(x => x.fresh), backgroundColor: COL.gold, stack: "c", borderRadius: 3, yAxisID: "y", order: 2 },
      { type: "line", label: "Faturamento", data: w.map(x => x.revenue), borderColor: COL.blue, backgroundColor: "transparent", tension: 0.4, pointRadius: 2, borderWidth: 2, yAxisID: "y1", order: 1 }
    ] }, options: UBY.baseChartOptions({ scales: { x: { stacked: true, grid: { display: false } }, y: { stacked: true, beginAtZero: true, ticks: { precision: 0 }, title: { display: true, text: "clientes" } },
      y1: { beginAtZero: true, position: "right", grid: { display: false }, ticks: { callback: v => `R$ ${Math.round(v / 100) / 10}k` } } },
      plugins: { legend: { labels: { boxWidth: 10, font: { size: 11 } } }, tooltip: { callbacks: { title: items => `Semana até ${items[0].label}`, label: c => c.dataset.yAxisID === "y1" ? `Faturamento: ${money(c.raw)}` : `${c.dataset.label}: ${c.raw}` } } } }) });
    UBY.chart("chBaseStatus", { type: "doughnut", data: { labels: t.status.map(x => x.label), datasets: [{ data: t.status.map(x => x.clients), backgroundColor: t.status.map(x => STATUS_COL[x.id]), borderWidth: 0 }] },
      options: { responsive: true, maintainAspectRatio: false, cutout: "62%", plugins: { legend: { display: false },
        tooltip: { callbacks: { label: c => { const x = t.status[c.dataIndex]; return `${x.label}: ${x.clients} (${x.recurring} recorrentes)`; } } } } } });
    UBY.chart("chBaseFreq", { type: "bar", data: { labels: t.frequency.map(f => f.label), datasets: [
      { label: "% dos clientes", data: t.frequency.map(f => +f.clientsPct.toFixed(1)), backgroundColor: COL.gray, borderRadius: 3 },
      { label: "% da receita", data: t.frequency.map(f => +f.revenuePct.toFixed(1)), backgroundColor: COL.green, borderRadius: 3 }
    ] }, options: UBY.baseChartOptions({ scales: { x: { grid: { display: false } }, y: { beginAtZero: true, ticks: { callback: v => `${v}%` } } },
      plugins: { legend: { labels: { boxWidth: 10, font: { size: 11 } } }, tooltip: { callbacks: { label: c => { const f = t.frequency[c.dataIndex]; return c.datasetIndex === 0 ? `${f.clients} clientes (${fmt.pct1(f.clientsPct)})` : `${money(f.revenue)} (${fmt.pct1(f.revenuePct)})`; } } } } }) });
    const fr = t.firstReturn;
    UBY.chart("chBaseReturn", { type: "bar", data: { labels: [...fr.buckets.map(b => b.label), "não voltou"], datasets: [
      { label: "Clientes", data: [...fr.buckets.map(b => b.clients), fr.never], backgroundColor: [...fr.buckets.map(() => COL.blue), COL.gray], borderRadius: 3 }
    ] }, options: UBY.baseChartOptions({ plugins: { legend: { display: false }, tooltip: { callbacks: { label: c => `${c.raw} clientes (${fmt.pct1(fr.mature ? c.raw / fr.mature * 100 : 0)})` } } },
      scales: { x: { grid: { display: false } }, y: { beginAtZero: true, ticks: { precision: 0 } } } }) });
    const pp = t.pareto.points;
    UBY.chart("chBasePareto", { type: "line", data: { labels: pp.map(p => `${p.x}%`), datasets: [
      { label: ui.tr.preset === "all" ? "% da receita (90 dias)" : "% da receita do período", data: pp.map(p => +p.y.toFixed(1)), borderColor: COL.green, backgroundColor: COL.green + "26", fill: true, tension: 0.3, pointRadius: 3, borderWidth: 2 },
      { label: "Receita igual entre todos", data: pp.map(p => p.x), borderColor: COL.gray, borderDash: [5, 4], backgroundColor: "transparent", pointRadius: 0, borderWidth: 1.5 }
    ] }, options: UBY.baseChartOptions({ scales: { x: { grid: { display: false }, title: { display: true, text: "% dos clientes (do maior para o menor)" } }, y: { beginAtZero: true, max: 100, ticks: { callback: v => `${v}%` } } },
      plugins: { legend: { labels: { boxWidth: 10, font: { size: 11 } } }, tooltip: { callbacks: { title: items => `${items[0].label} dos clientes`, label: c => `${c.dataset.label}: ${c.raw}%` } } } }) });
    UBY.chart("chBaseSites", { type: "bar", data: { labels: t.sites.map(x => x.site), datasets: [
      { label: "Recorrentes no carregador", data: t.sites.map(x => x.recurring), backgroundColor: t.sites.map(x => !ui.tr.site || x.site === ui.tr.site ? COL.green : COL.green + "55"), stack: "s", borderRadius: 3 },
      { label: "Novos no carregador", data: t.sites.map(x => x.fresh), backgroundColor: t.sites.map(x => !ui.tr.site || x.site === ui.tr.site ? COL.gold : COL.gold + "55"), stack: "s", borderRadius: 3 }
    ] }, options: UBY.baseChartOptions({ indexAxis: "y", interaction: { mode: "index", intersect: false, axis: "y" },
      scales: { x: { stacked: true, beginAtZero: true, ticks: { precision: 0 } }, y: { stacked: true, grid: { display: false } } },
      plugins: { legend: { labels: { boxWidth: 10, font: { size: 11 } } }, tooltip: { callbacks: { footer: items => { const x = t.sites[items[0].dataIndex]; return `${x.clients} clientes · ${money(x.revenue)} · ${money(x.perClient)} por cliente`; } } } } }) });
  }

  // Ranking por período (mês do seletor ou datas de/até) e por estação.
  function ranking(r) {
    const max = r.ranking[0]?.revenue || 1, sm = r.summary;
    return `
      <section class="section"><div class="section-head"><div><p class="kicker">${esc(r.label)} · ${esc(r.stationLabel)}</p><h2>Ranking de clientes (${r.ranking.length})</h2><p>Ordenado pelo faturamento. Recargas válidas; falhas ficam de fora.${r.byDates ? "" : " Sem datas, vale o mês do seletor no topo."}</p></div></div>
        <div class="toolbar" style="box-shadow:none">
          <select class="select" id="rkStation"><option value="">Rede UBY (sem parceiros)</option>${r.stations.map(x => `<option value="${esc(x.ref)}" ${x.ref === r.station ? "selected" : ""}>${esc(x.label)}</option>`).join("")}</select>
          <label>De <input class="select" type="date" id="rkFrom" value="${esc(ui.rk.from)}"></label>
          <label>Até <input class="select" type="date" id="rkTo" value="${esc(ui.rk.to)}"></label>
          ${ui.rk.from || ui.rk.to ? `<button class="btn" type="button" id="rkClear">Limpar datas</button>` : ""}
          <span class="spacer"></span><small>${fmt.int(sm.clients)} cliente(s) · ${fmt.int(sm.valid)} recargas · ${fmt.brl(sm.revenue)}</small></div>
        <div class="table-wrap" style="max-height:640px"><table><thead><tr><th>#</th><th>Cliente</th><th>Estações</th><th class="num">Recargas</th><th class="num">Histórico</th><th class="num">Energia</th><th>Faturamento</th><th class="num">Ticket</th><th class="num">R$/kWh</th><th>Última</th></tr></thead>
          <tbody>${r.ranking.map((c, i) => `<tr><td>${i + 1}</td><td>${cliBy(c)}<small>${contact(c.email || c.phone)}</small></td><td>${sitesLinks(c.stations)}</td>
            <td class="num">${c.valid}</td><td class="num">${c.historySessions}${c.historySessions > 1 ? ' <span class="badge ok">recorrente</span>' : ""}</td><td class="num">${fmt.kwh(c.energy)}</td>
            <td style="min-width:170px"><div style="display:flex;justify-content:space-between;gap:8px"><strong>${fmt.brl(c.revenue)}</strong><small>${fmt.pct1(c.share)}</small></div><div class="bar"><span style="width:${c.revenue / max * 100}%"></span></div></td>
            <td class="num">${fmt.brl(c.ticket)}</td><td class="num">${fmt.brl(c.perKwh)}</td><td>${fmt.dt(c.last)}</td></tr>`).join("") || `<tr><td colspan="10" class="empty">Sem clientes no período.</td></tr>`}</tbody></table></div>
      </section>`;
  }

  function ausentes(r) {
    return `
      <section class="section"><div class="section-head"><div><p class="kicker">Recuperação de receita</p><h2>Recorrentes ausentes há 7+ dias</h2><p>Clientes com 2 ou mais recargas válidas que não voltam há pelo menos 7 dias, contados da última recarga da rede. Ordenados pelo faturamento histórico: é o valor em risco.</p></div>
          <div class="meta">${fmt.brl(r.summary.absentRevenue)} de histórico</div></div>
        <div class="grid g2" style="margin-bottom:12px">
          ${kpi("Regra oficial (somente Spott)", fmt.int(r.summary.absentOfficial), `${fmt.int(r.summary.spottSessions)} de ${fmt.int(r.summary.historySessions)} sessões reconhecidas como Spott`, "", "lead")}
          ${kpi("Só pela Move / outras plataformas", fmt.int(r.absent.length - r.summary.absentOfficial), "podem ser falso ausente: mesmo cliente com outro cadastro", "", "warn")}
        </div>
        ${r.summary.spottSessions === 0 && r.summary.historySessions ? `<div class="note" style="margin-bottom:12px"><strong>Atenção:</strong> a origem "Spott" só é reconhecida nas planilhas importadas neste navegador. Nos dados lidos da nuvem essa marca não vem, então a regra oficial mostra 0. A lista abaixo é a ampliada (todas as plataformas); confira duplicidades antes de acionar.</div>` : ""}
        <div class="table-wrap" style="max-height:640px"><table><thead><tr><th>Cliente</th><th>Estação</th><th class="num">Dias ausente</th><th class="num">Recargas</th><th class="num">Faturamento histórico</th><th class="num">Ticket médio</th><th class="num">kWh médio</th><th>Última recarga</th></tr></thead>
          <tbody>${r.absent.slice().sort((a, b) => (b.official - a.official)).map(a => `<tr class="${a.official ? "" : "muted"}"><td>${cliBy(a)}${a.official ? "" : ' <span class="badge warn">conferir</span>'}<small>${contact(a.email)}</small></td><td>${siteLink(a.station)}</td><td class="num"><span class="badge ${a.daysAbsent > 21 ? "bad" : "warn"}">${a.daysAbsent} dias</span></td>
            <td class="num">${a.sessions}</td><td class="num"><strong>${fmt.brl(a.revenue)}</strong></td><td class="num">${fmt.brl(a.avgTicket)}</td><td class="num">${fmt.n1(a.avgKwh)} kWh</td><td>${fmt.dt(a.lastDate)}</td></tr>`).join("") || `<tr><td colspan="8" class="empty">Nenhum recorrente ausente.</td></tr>`}</tbody></table></div>
      </section>`;
  }

  function coortes(r) {
    return `
      <section class="section"><div class="section-head"><div><p class="kicker">Coortes mensais</p><h2>Novos clientes e retorno por mês de entrada</h2><p>O cliente entra no mês da primeira recarga válida e vira recorrente quando faz outra recarga depois. Usa todo o histórico salvo, não só o filtro.</p></div></div>
        <div class="grid g2" style="gap:18px">
          <div class="table-wrap"><table><thead><tr><th>Mês de entrada</th><th class="num">Novos</th><th class="num">Voltaram</th><th>Taxa de retorno</th><th class="num">Sem retorno</th><th class="num">1ª recarga (R$)</th></tr></thead>
            <tbody>${r.cohorts.map(c => `<tr><td><strong>${esc(c.label)}</strong></td><td class="num">${c.newClients}</td><td class="num">${c.recurring}</td>
              <td style="min-width:150px"><div style="display:flex;align-items:center;gap:8px"><div class="bar" style="flex:1"><span style="width:${c.rate}%"></span></div><strong>${fmt.pct1(c.rate)}</strong></div></td>
              <td class="num">${c.newClients - c.recurring}</td><td class="num">${fmt.brl(c.firstRevenue)}</td></tr>`).join("") || `<tr><td colspan="6" class="empty">Sem histórico suficiente.</td></tr>`}</tbody></table></div>
          <div class="chart-box"><canvas id="chCohorts"></canvas></div>
        </div>
      </section>`;
  }

  // ---------------------------------------------------------------------
  // Alertas e risco: quem reduziu ou parou de carregar, tendência por carregador,
  // segmentos e clientes-chave. Contas em app/analytics-core.js (motor: customerWatch).
  // O valor em risco é mostrado em receita E em margem: a margem por kWh muda muito de
  // um carregador para outro (energia, área, impostos), então o mesmo cliente vale
  // coisas bem diferentes dependendo de onde carrega.
  // ---------------------------------------------------------------------
  const SEG = { frequente: ["ok", "Frequente"], regular: ["neutral", "Regular"], ocasional: ["neutral", "Ocasional"], unico: ["neutral", "Único"] };
  const LV = { critico: ["bad", "Urgente"], atencao: ["warn", "Atenção"], info: ["neutral", "Informativo"] };
  const TYPE = { queda: "Consumo caiu", sumiu: "Sumiu", perdido: "Parado" };

  function watchData() {
    let w;
    try { w = UBY.data("customerWatch"); } catch (err) { return { error: err.message }; }
    let pb = null;
    try { pb = UBY.data("pricingBase"); } catch (_) {}
    const core = window.UBY_ANALYTICS_CORE, margin = {};
    (pb?.sites || []).forEach(s => { margin[s.site] = core.margin(s.params, s.params.price); });
    return { w, pb, margin };
  }
  const marginAtRisk = (a, margin) => margin[a.site] === undefined ? null : a.kwhAtRisk * margin[a.site];
  const filteredAlerts = (w) => w.alerts.filter(a => (!ui.al.level || a.level === ui.al.level) && (!ui.al.type || a.type === ui.al.type) && (!ui.al.site || a.site === ui.al.site)
    && (!ui.al.q || `${a.name} ${a.email} ${a.phone}`.toLowerCase().includes(ui.al.q.trim().toLowerCase())));

  function alertas(wd) {
    if (wd.error) return `<section class="section"><div class="note">Não foi possível calcular os alertas: ${esc(wd.error)}</div></section>`;
    const { w, margin } = wd;
    const list = filteredAlerts(w), act = w.alerts.filter(a => a.level !== "info" && a.type !== "perdido");
    const revRisk = act.reduce((s, a) => s + a.monthlyValue, 0);
    const marRisk = act.reduce((s, a) => { const m = marginAtRisk(a, margin); return s + (m === null ? 0 : m); }, 0);
    const sites = [...new Set(w.alerts.map(a => a.site))].sort();
    const c = w.settings;
    const wa = !!window.UBY_CONTATO?.isAdmin();
    const sel = (id, label, opts, cur) => `<select class="select" id="${id}"><option value="">${label}</option>${opts.map(([v, l]) => `<option value="${esc(v)}" ${cur === v ? "selected" : ""}>${esc(l)}</option>`).join("")}</select>`;
    const trend = p => p === null || p === undefined ? "—" : `<span class="badge ${p <= -25 ? "bad" : p <= -10 ? "warn" : p >= 10 ? "ok" : "neutral"}">${p >= 0 ? "+" : ""}${fmt.pct1(p)}</span>`;
    return `
      <section class="section"><div class="section-head"><div><p class="kicker">Clientes e carregadores</p><h2>O que pede ação agora</h2>
          <p>Calculado sobre a última recarga importada (${esc(fmt.dt(w.asOf))}), não sobre o relógio: se a planilha atrasar, ninguém aparece como sumido por isso. Só operação UBY, sem parceiros.</p></div>
          <div class="meta">${fmt.int(w.totals.clients)} clientes · ${fmt.int(w.totals.active30)} ativos em 30 dias</div></div>
        <div class="grid g6">
          ${kgo(kpi("Urgentes", fmt.int(w.counts.critico), "clientes importantes que caíram ou sumiram", "", w.counts.critico ? "warn" : "lead"), "#/clientes/alertas/critico", "Filtrar a lista pelos urgentes")}
          ${kgo(kpi("Atenção", fmt.int(w.counts.atencao), "queda menor ou ausência moderada"), "#/clientes/alertas/atencao", "Filtrar a lista pelos de atenção")}
          ${kpi("Receita mensal em risco", fmt.brl0(revRisk), "urgentes + atenção")}
          ${kgo(kpi("Margem mensal em risco", marRisk ? fmt.brl0(marRisk) : "—", "kWh em risco × margem do carregador", "", ""), "#/precos", "Abrir os estudos de preço e margem")}
          ${kpi(`Top ${w.concentration.top} clientes`, fmt.pct1(w.concentration.pct), `da receita dos últimos 30 dias`, "", w.concentration.warn ? "warn" : "")}
          ${kpi("Novos sem 2ª recarga", fmt.int(w.totals.newNoReturn), "1ª recarga há 14 a 45 dias")}
        </div>
      </section>

      <div class="split" style="margin-bottom:18px">
        <section class="section"><div class="section-head"><div><p class="kicker">Carregadores</p><h2>Energia vendida por semana</h2><p>Últimas 8 semanas até a última recarga importada.</p></div></div>
          <div class="chart-box" style="height:260px"><canvas id="chSiteWeekly"></canvas></div></section>
        <section class="section"><div class="section-head"><div><p class="kicker">Tendência de 28 dias</p><h2>Cada carregador contra as 4 semanas anteriores</h2></div></div>
          <div class="table-wrap"><table><thead><tr><th>Carregador</th><th class="num">kWh (28 d)</th><th class="num">Anteriores</th><th class="num">Variação</th><th>Leitura</th></tr></thead>
            <tbody>${w.sites.map(s => `<tr><td><strong>${siteLink(s.site)}</strong><small>${s.ageDays} dias de operação</small></td><td class="num">${fmt.kwh0(s.kwh28)}</td><td class="num">${fmt.kwh0(s.kwhPrev28)}</td><td class="num">${trend(s.changePct)}</td>
              <td>${!s.mature ? `<span class="badge neutral">novo · sem alerta</span>` : s.level === "critico" ? `<span class="badge bad">queda forte</span>` : s.level === "atencao" ? `<span class="badge warn">queda</span>` : `<span class="badge ok">estável ou subindo</span>`}</td></tr>`).join("")}</tbody></table></div>
        </section>
      </div>

      <section class="section" id="alLista"><div class="section-head"><div><p class="kicker">Lista de ação</p><h2>Clientes que reduziram ou pararam (${fmt.int(list.length)})</h2>
          <p><strong>Consumo caiu</strong>: carregou menos de ${100 - c.dropPct}% do que carregava nos 30 dias anteriores (queda de ${c.dropPct}% ou mais, com pelo menos ${c.dropMinBaseKwh} kWh antes). <strong>Sumiu</strong>: está ausente há mais de ${c.gapFactor}× o intervalo normal dele (mínimo ${c.gapMinDays} dias). Urgente = cliente pesado (${c.heavyKwh}+ kWh/mês) com queda de ${c.dropCriticalPct}% ou mais, ou R$ ${c.valueUrgent}+ por mês.</p></div></div>
        <div class="toolbar" style="box-shadow:none">
          ${sel("alLevel", "Todos os níveis", [["critico", "Urgente"], ["atencao", "Atenção"], ["info", "Informativo"]], ui.al.level)}
          ${sel("alType", "Todos os tipos", Object.entries(TYPE), ui.al.type)}
          ${sel("alSite", "Todos os carregadores", sites.map(s => [s, s]), ui.al.site)}
          <input class="search" id="alSearch" placeholder="Buscar nome, e-mail ou telefone" value="${esc(ui.al.q)}">
          <span class="spacer"></span><button class="btn" type="button" id="alCsv" ${list.length ? "" : "disabled"}>Baixar lista (CSV)</button></div>
        <div class="table-wrap" style="max-height:620px"><table><thead><tr><th>Cliente</th><th>Carregador</th><th>Perfil</th><th>Situação</th><th>Última recarga</th><th class="num">Preço pago</th><th class="num">Receita/mês em risco</th><th class="num">Margem/mês em risco</th>${wa ? "<th>Contato</th>" : ""}</tr></thead>
          <tbody>${list.slice(0, 120).map(a => { const m = marginAtRisk(a, margin); return `<tr><td>${cli(a.key, a.name)}<small>${contact(a.phone || a.email)}</small></td><td>${siteLink(a.site)}</td>
            <td><span class="badge ${SEG[a.segment][0]}">${SEG[a.segment][1]}</span></td>
            <td style="white-space:normal;min-width:260px"><span class="badge ${LV[a.level][0]}">${LV[a.level][1]}</span> <strong>${esc(a.title)}</strong><small style="display:block;white-space:normal">${esc(a.reason)}</small><small style="display:block;white-space:normal">${esc(a.suggest)}</small></td>
            <td>${fmt.date(a.lastT)}<small>${a.daysSince} dia(s)</small></td><td class="num">${fmt.brl(a.pricePaid)}<small>${Math.round(a.voucherShare * 100)}% com cupom</small></td>
            <td class="num"><strong>${fmt.brl(a.monthlyValue)}</strong></td><td class="num">${m === null ? "—" : fmt.brl(m)}</td>${wa ? `<td style="min-width:170px;white-space:normal"><div data-ck="${esc(a.key)}">${window.UBY_CONTATO.celula(undefined)}</div><button class="btn" type="button" data-wa="${esc(a.key)}" style="margin-top:4px;padding:3px 9px;font-size:11px">Conversar</button></td>` : ""}</tr>`; }).join("") || `<tr><td colspan="${wa ? 9 : 8}" class="empty">Nenhum cliente com esse filtro.</td></tr>`}</tbody></table></div>
        ${list.length > 120 ? `<small>Mostrando 120 de ${list.length}; o CSV leva a lista inteira do filtro.</small>` : ""}
        <div class="note" style="margin-top:10px">A <strong>margem</strong> usa o resultado por kWh de cada carregador no último mês completo (energia, área, plataforma, gestão e impostos). Onde a margem é pequena, perder um cliente dói na receita mais do que no resultado: por isso a lista mostra as duas. Detalhes e simulações em <a href="#/precos">Estudos de preço</a>.</div>
      </section>

      <section class="section"><div class="section-head"><div><p class="kicker">Segmentos</p><h2>Quem são e quanto valem</h2><p>Pelo histórico de recargas válidas: frequente ${c.frequentSessions}+, regular ${c.regularSessions}–${c.frequentSessions - 1}, ocasional ${c.occasionalSessions}–${c.regularSessions - 1}, único 1.</p></div></div>
        <div class="table-wrap"><table><thead><tr><th>Perfil</th><th class="num">Clientes</th><th class="num">Ativos em 30 d</th><th class="num">% da receita</th><th class="num">R$/kWh pago</th><th class="num">Uso de cupom</th><th class="num">kWh 30 d</th><th class="num">kWh 30 d anteriores</th><th class="num">Variação</th></tr></thead>
          <tbody>${w.segments.map(s => `<tr><td><span class="badge ${SEG[s.id][0]}">${SEG[s.id][1]}</span></td><td class="num">${fmt.int(s.clients)}</td><td class="num">${fmt.int(s.active30)}</td><td class="num">${fmt.pct1(s.revenueShare)}</td>
            <td class="num">${fmt.brl(s.pricePaid)}</td><td class="num">${fmt.pct1(s.voucherShare)}</td><td class="num">${fmt.kwh0(s.kwh30)}</td><td class="num">${fmt.kwh0(s.kwhP30)}</td><td class="num">${trend(s.kwhP30 ? (s.kwh30 / s.kwhP30 - 1) * 100 : null)}</td></tr>`).join("")}</tbody></table></div>
      </section>

      <section class="section"><div class="section-head"><div><p class="kicker">Clientes-chave</p><h2>Maiores receitas dos últimos 90 dias</h2><p>Mesmos critérios dos alertas; quem não aparece na lista acima está dentro do normal dele.</p></div></div>
        <div class="table-wrap" style="max-height:520px"><table><thead><tr><th>#</th><th>Cliente</th><th>Carregador</th><th>Perfil</th><th class="num">Receita 90 d</th><th class="num">kWh 30 d</th><th class="num">Variação</th><th class="num">R$/kWh</th><th class="num">Cupom</th><th>Última</th></tr></thead>
          <tbody>${w.keyClients.map((k, i) => `<tr><td>${i + 1}</td><td>${cli(k.key, k.name)}<small>${contact(k.phone || k.email)}</small></td><td>${siteLink(k.site)}</td><td><span class="badge ${SEG[k.segment][0]}">${SEG[k.segment][1]}</span></td>
            <td class="num"><strong>${fmt.brl(k.revenue90)}</strong></td><td class="num">${fmt.kwh0(k.kwh30)}</td><td class="num">${trend(k.trendPct)}</td><td class="num">${fmt.brl(k.pricePaid)}</td><td class="num">${fmt.pct1(k.voucherShare * 100)}</td><td>${k.daysSince} d</td></tr>`).join("")}</tbody></table></div>
      </section>`;
  }

  // Situação de contato de cada cliente da lista (WhatsApp e anotações) e o botão Conversar.
  // Lida depois de desenhar a tela, para a lista não esperar a função do WhatsApp.
  // toCli: situação e resumo do cliente na janela de contato (padrão: lista de Alertas e risco).
  const alertaCli = a => ({ situacao: a.type === "queda" ? "caiu" : "sumiu", resumo: `${a.title} · ${a.site} · última recarga ${fmt.date(a.lastT)} (${a.daysSince} dia(s))` });
  function contatoNaLista(target, list, toCli = alertaCli) {
    const porKey = new Map(list.map(a => [a.key, a]));
    // A tela pode ser redesenhada enquanto a leitura corre (dados chegando): pinta no que estiver na página agora.
    const pintar = mapa => document.querySelectorAll("[data-ck]").forEach(d => { if (d.dataset.ck in mapa) d.innerHTML = window.UBY_CONTATO.celula(mapa[d.dataset.ck], ui.mask); });
    const ler = () => window.UBY_CONTATO.contatos(list).then(pintar).catch(err => document.querySelectorAll("[data-ck]").forEach(d => { d.innerHTML = `<small style="color:var(--uby-red)" title="${esc(err.message)}">não foi possível ler</small>`; }));
    ler();
    target.querySelectorAll("[data-wa]").forEach(b => b.onclick = () => {
      const a = porKey.get(b.dataset.wa); if (!a) return;
      window.UBY_CONTATO.abrir({ key: a.key, name: a.name, email: a.email, phone: a.phone, ...toCli(a) }, { mask: ui.mask, onChange: ler });
    });
  }

  function alertasCsv(wd) {
    const q = v => `"${String(v ?? "").replace(/"/g, '""')}"`;
    const head = ["Cliente", "Telefone", "E-mail", "Carregador", "Perfil", "Nível", "Situação", "Detalhe", "Última recarga", "Dias sem recarga", "R$/kWh pago", "Receita/mês em risco", "Margem/mês em risco"];
    const rows = filteredAlerts(wd.w).map(a => { const m = marginAtRisk(a, wd.margin);
      // Modo apresentação vale também para o arquivo: nome abreviado, sem telefone e sem e-mail.
      const nm = ui.mask ? String(a.name || "").split(/\s+/).map(p => p ? p[0] + "•••" : "").join(" ") : a.name;
      return [nm, ui.mask ? "" : a.phone, ui.mask ? "" : a.email, a.site, SEG[a.segment][1], LV[a.level][1], a.title, a.reason, new Date(a.lastT).toLocaleDateString("pt-BR"), a.daysSince,
        a.pricePaid.toFixed(2).replace(".", ","), a.monthlyValue.toFixed(2).replace(".", ","), m === null ? "" : m.toFixed(2).replace(".", ",")]; });
    const blob = new Blob(["﻿" + [head, ...rows].map(r => r.map(q).join(";")).join("\r\n")], { type: "text/csv;charset=utf-8" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob); a.download = `alertas-clientes-${new Date().toISOString().slice(0, 10)}.csv`;
    document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 2000);
  }

  // ---------------------------------------------------------------------
  // Todos os clientes: busca em toda a base e ficha detalhada de cada um.
  // Base: recargas importadas da operação UBY (sem parceiros), atualizadas a cada
  // importação (robô da Spott, Move, Raio ou planilha). Não depende do cadastro.
  // ---------------------------------------------------------------------
  const DIR_FILTERS = [["", "Todos"], ["ativos", "Ativos (30 dias)"], ["novos", "Novos (30 dias)"], ["queda", "Em queda"], ["parados", "Sem recarga há 30+ dias"], ["unico", "Só 1 recarga"]];
  const DOW = ["Dom", "Seg", "Ter", "Qua", "Qui", "Sex", "Sáb"];
  const asOfMs = d => Date.parse(d.asOf || "") || Date.now();
  const trendBadge = p => p === null || p === undefined ? `<span class="badge neutral">sem base</span>` : `<span class="badge ${p <= -25 ? "bad" : p <= -10 ? "warn" : p >= 10 ? "ok" : "neutral"}">${p >= 0 ? "+" : ""}${fmt.pct1(p)}</span>`;
  const daysBadge = d => d === null ? "—" : `<span class="badge ${d <= 7 ? "ok" : d <= 21 ? "neutral" : d <= 45 ? "warn" : "bad"}">${d === 0 ? "hoje" : d === 1 ? "1 dia" : `${d} dias`}</span>`;

  function dirFiltered(d) {
    const q = ui.dir.q.trim().toLowerCase(), qd = q.replace(/\D/g, ""), now = asOfMs(d), f = ui.dir.filter;
    return d.list.filter(c => {
      if (q && !(`${c.name} ${c.email}`.toLowerCase().includes(q) || (qd.length >= 4 && String(c.phone || "").replace(/\D/g, "").includes(qd)))) return false;
      if (ui.dir.site && !c.sites.includes(ui.dir.site)) return false;
      if (f === "ativos") return c.n30 > 0;
      if (f === "novos") return c.first && now - Date.parse(c.first) < 30 * 86400000;
      if (f === "queda") return c.trendPct !== null && c.trendPct <= -25;
      if (f === "parados") return c.daysSince !== null && c.daysSince >= 30;
      if (f === "unico") return c.valid === 1;
      return true;
    }).sort((a, b) => ui.dir.sort === "name" ? String(a.name).localeCompare(String(b.name), "pt-BR")
      : ui.dir.sort === "last" ? String(b.last).localeCompare(String(a.last))
      : ui.dir.sort === "kwh30" ? b.kwh30 - a.kwh30 : ui.dir.sort === "valid" ? b.valid - a.valid : b.revenue - a.revenue);
  }

  function todos(d) {
    const list = dirFiltered(d), sites = [...new Set(d.list.flatMap(c => c.sites))].sort();
    const active = d.list.filter(c => c.n30 > 0).length, stopped = d.list.filter(c => c.daysSince !== null && c.daysSince >= 30).length;
    return `
      <section class="section"><div class="section-head"><div><p class="kicker">Base completa · operação UBY</p><h2>Todos os clientes (${fmt.int(d.list.length)})</h2>
          <p>Busque qualquer cliente e clique para abrir a ficha: quando foi, onde carrega, como está o uso nos últimos dias, intervalo entre recargas e todas as recargas. Atualiza sozinho a cada importação de recargas (robô da Spott, Move, Raio ou planilha); o cadastro de motoristas só completa contato.</p></div>
          <div class="meta">última recarga importada ${esc(fmt.dt(d.asOf))}</div></div>
        <div class="grid g4" style="margin-bottom:12px">
          ${kpi("Clientes na base", fmt.int(d.list.length), "com pelo menos 1 recarga válida", "", "lead").replace('<article class="kpi', '<article data-dirf="" tabindex="0" role="button" title="Mostrar todos" class="kpi')}
          ${kpi("Ativos em 30 dias", fmt.int(active), `${fmt.pct1(d.list.length ? active / d.list.length * 100 : 0)} da base`).replace('<article class="kpi', '<article data-dirf="ativos" tabindex="0" role="button" title="Filtrar: ativos em 30 dias" class="kpi')}
          ${kpi("Sem recarga há 30+ dias", fmt.int(stopped), "contando da última recarga importada", "", stopped ? "warn" : "").replace('<article class="kpi', '<article data-dirf="parados" tabindex="0" role="button" title="Filtrar: sem recarga há 30+ dias" class="kpi')}
          ${kpi("Mostrando", fmt.int(list.length), "com a busca e os filtros")}
        </div>
        <div class="toolbar" style="box-shadow:none">
          <input class="search" id="dirSearch" placeholder="Buscar nome, e-mail ou telefone" value="${esc(ui.dir.q)}" style="min-width:240px">
          <select class="select" id="dirFilter">${DIR_FILTERS.map(([v, l]) => `<option value="${v}" ${ui.dir.filter === v ? "selected" : ""}>${l}</option>`).join("")}</select>
          <select class="select" id="dirSite"><option value="">Todos os carregadores</option>${sites.map(s => `<option value="${esc(s)}" ${ui.dir.site === s ? "selected" : ""}>${esc(s)}</option>`).join("")}</select>
          <select class="select" id="dirSort">${[["revenue", "Maior faturamento"], ["kwh30", "Mais kWh em 30 dias"], ["valid", "Mais recargas"], ["last", "Recarga mais recente"], ["name", "Nome"]].map(([v, l]) => `<option value="${v}" ${ui.dir.sort === v ? "selected" : ""}>${l}</option>`).join("")}</select>
        </div>
        <div class="table-wrap" style="max-height:680px"><table><thead><tr><th>Cliente</th><th>Carregadores</th><th class="num">Recargas</th><th class="num">Energia</th><th class="num">Faturamento</th><th class="num">kWh 30 d</th><th class="num">vs 30 d antes</th><th>Última recarga</th></tr></thead>
          <tbody>${list.slice(0, 600).map(c => `<tr${UBY.goAttr(UBY.clientHref(c.key), ui.mask ? "" : "Abrir a ficha do cliente")}><td><strong>${who(c.name)}</strong><small>${contact(c.phone || c.email)}</small></td>
            <td>${sitesLinks(c.sites) || "—"}</td><td class="num">${fmt.int(c.valid)}</td><td class="num">${fmt.kwh(c.energy)}</td><td class="num"><strong>${fmt.brl(c.revenue)}</strong></td>
            <td class="num">${fmt.kwh0(c.kwh30)}<small>${c.n30} recarga(s)</small></td><td class="num">${trendBadge(c.trendPct)}</td><td>${fmt.dt(c.last)}<small>${daysBadge(c.daysSince)}</small></td></tr>`).join("") || `<tr><td colspan="8" class="empty">Nenhum cliente com essa busca.</td></tr>`}</tbody></table></div>
        ${list.length > 600 ? `<small>Mostrando 600 de ${fmt.int(list.length)}. Refine a busca para achar quem falta.</small>` : ""}
      </section>`;
  }

  function ficha(p) {
    if (!p) return `<section class="section"><div class="note">Cliente não encontrado nas recargas da operação UBY. <a href="#/clientes/todos">Voltar para a lista</a></div></section>`;
    const t = p.totals, w = p.windows, now = Date.parse(p.asOf);
    const typical = p.interval.median;
    const nextT = typical && p.last ? Date.parse(p.last) + typical * 86400000 : null;
    const late = nextT && now > nextT ? Math.floor((now - nextT) / 86400000) : 0;
    const status = p.daysSince === null ? ["neutral", "Sem recarga válida"]
      : t.valid === 1 ? (p.daysSince <= 14 ? ["ok", "Novo, 1ª recarga"] : ["warn", "Fez só 1 recarga"])
      : typical && p.daysSince > Math.max(typical * 3, 14) ? ["bad", "Parou de carregar"]
      : typical && p.daysSince > Math.max(typical * 1.5, 7) ? ["warn", "Atrasado para o normal dele"]
      : ["ok", "Carregando no ritmo normal"];
    const al = p.watch?.alert;
    const chg = (a, b) => b > 0 ? (a / b - 1) * 100 : null;
    const day = iso => iso ? new Date(iso).toLocaleDateString("pt-BR") : "—";
    const hourTop = p.hours.map((n, h) => [h, n]).filter(x => x[1]).sort((a, b) => b[1] - a[1]).slice(0, 3).map(([h]) => `${String(h).padStart(2, "0")}h`).join(", ");
    const dowTop = p.dows.map((n, i) => [i, n]).filter(x => x[1]).sort((a, b) => b[1] - a[1]).slice(0, 2).map(([i]) => DOW[i]).join(" e ");
    return `
      <div class="toolbar" style="box-shadow:none;margin-bottom:10px"><button class="btn" id="fichaBack" type="button">← Todos os clientes</button><span class="spacer"></span><small>dados até a última recarga importada (${esc(fmt.dt(p.asOf))})</small></div>
      <section class="section"><div class="section-head"><div><p class="kicker">Ficha do cliente</p><h2>${who(p.name)}</h2>
          <p>${contact(p.phone)} · ${contact(p.email)}</p>
          <p><span class="badge ${status[0]}">${esc(status[1])}</span> ${al ? `<span class="badge ${al.level === "critico" ? "bad" : al.level === "atencao" ? "warn" : "neutral"}">${esc(al.title)}</span>` : ""} ${p.watch?.key ? `<span class="badge ok">cliente-chave (top 90 dias)</span>` : ""}</p>
          ${al ? `<p style="white-space:normal"><small>${esc(al.reason)} ${esc(al.suggest || "")}</small></p>` : ""}
          <div class="cli-atalhos">
            ${p.bySite.map(s => `<span class="cli-chip"><span aria-hidden="true">⚡</span> ${siteLink(s.site)} <small>${fmt.int(s.n)} recarga(s)</small></span>`).join("")}
            ${al ? `<a class="cli-chip go" href="#/clientes/alertas">Ver na lista de alertas →</a>` : ""}
            ${window.UBY_CONTATO?.isAdmin() ? `<a class="cli-chip go" href="#fichaContatoBox" data-rolar="fichaContatoBox">WhatsApp e anotações ↓</a><a class="cli-chip go" href="#/envios/respostas">Respostas no Envios WhatsApp →</a>` : ""}
            <span class="cli-chip" id="fichaClube" data-k="${esc(p.key)}"><span aria-hidden="true">✦</span> Clube UBY: <small>lendo…</small></span>
          </div></div>
          <div class="meta">cliente desde ${day(p.first)}</div></div>
        <div class="grid g6">
          ${kpi("Última recarga", day(p.last), `${p.daysSince === null ? "sem recarga válida" : p.daysSince === 0 ? "hoje" : `há ${p.daysSince} dia(s)`}${p.lastSite ? ` · ${siteLink(p.lastSite)}` : ""}`, "", "lead")}
          ${kpi("Intervalo típico", typical ? `${fmt.n1(typical)} dias` : "—", typical ? (late ? `devia ter voltado há ${late} dia(s)` : `próxima esperada ~${day(new Date(nextT).toISOString())}`) : "precisa de 2+ recargas", "", late > 3 ? "warn" : "")}
          ${kpi("Recargas válidas", fmt.int(t.valid), `${t.failed ? `${t.failed} falha(s) ou não concluída(s)` : "nenhuma falha"}`)}
          ${kpi("Energia total", fmt.kwh(t.energy), `${fmt.n1(t.kwhPerSession)} kWh por recarga`)}
          ${kpi("Faturamento total", fmt.brl(t.revenue), `ticket médio ${fmt.brl(t.ticket)}`)}
          ${kpi("R$/kWh médio pago", t.perKwh === null ? "—" : fmt.brl(t.perKwh), `${fmt.pct1(t.voucherShare * 100)} das recargas com cupom`)}
        </div>
      </section>
      ${window.UBY_CONTATO?.isAdmin() ? `<section class="section" id="fichaContatoBox"><div class="section-head"><div><p class="kicker">WhatsApp e anotações</p><h2>Contato com o cliente</h2>
          <p>Campanhas que recebeu, o que respondeu, mensagens nossas e anotações da equipe. Nada sai sozinho: só quando você clica em Enviar.</p></div></div>
        <div id="fichaContato"></div></section>` : ""}
      <section class="section"><div class="section-head"><div><p class="kicker">Uso recente</p><h2>Como está a utilização</h2><p>Janelas contadas a partir da última recarga importada da rede.</p></div></div>
        <div class="table-wrap"><table><thead><tr><th>Janela</th><th class="num">Recargas</th><th class="num">Energia</th><th class="num">Faturamento</th><th class="num">kWh por semana</th></tr></thead><tbody>
          ${[["Últimos 7 dias", w.d7, 7], ["Últimos 30 dias", w.d30, 30], ["30 dias anteriores (31 a 60)", w.p30, 30], ["Últimos 90 dias", w.d90, 90]].map(([l, x, n]) => `<tr><td><strong>${l}</strong></td><td class="num">${x.n}</td><td class="num">${fmt.kwh(x.kwh)}</td><td class="num">${fmt.brl(x.revenue)}</td><td class="num">${fmt.n1(x.kwh / n * 7)} kWh</td></tr>`).join("")}
          <tr><td><strong>Variação 30 dias × 30 anteriores</strong></td><td class="num">${trendBadge(chg(w.d30.n, w.p30.n))}</td><td class="num">${trendBadge(chg(w.d30.kwh, w.p30.kwh))}</td><td class="num">${trendBadge(chg(w.d30.revenue, w.p30.revenue))}</td><td></td></tr>
        </tbody></table></div>
        <div class="chart-box" style="height:240px;margin-top:14px"><canvas id="chCliDaily"></canvas></div>
        <small>Energia por dia nos últimos 90 dias.${hourTop ? ` Costuma carregar por volta de ${hourTop}${dowTop ? `, mais em ${dowTop}` : ""}.` : ""}</small>
      </section>
      <div class="split" style="margin-bottom:18px">
        <section class="section"><div class="section-head"><div><p class="kicker">Histórico</p><h2>Mês a mês</h2></div></div>
          <div class="chart-box" style="height:220px"><canvas id="chCliMonthly"></canvas></div>
          <div class="table-wrap" style="max-height:240px;margin-top:10px"><table><thead><tr><th>Mês</th><th class="num">Recargas</th><th class="num">Energia</th><th class="num">Faturamento</th></tr></thead>
            <tbody>${p.monthly.slice().reverse().map(m => `<tr><td>${esc(m.label)}</td><td class="num">${m.n}</td><td class="num">${fmt.kwh(m.kwh)}</td><td class="num">${fmt.brl(m.revenue)}</td></tr>`).join("")}</tbody></table></div>
        </section>
        <section class="section"><div class="section-head"><div><p class="kicker">Onde e como</p><h2>Carregadores, horários e pagamento</h2></div></div>
          <div class="table-wrap"><table><thead><tr><th>Carregador</th><th class="num">Recargas</th><th class="num">Energia</th><th class="num">Faturamento</th><th>Última</th></tr></thead>
            <tbody>${p.bySite.map(s => `<tr><td><strong>${siteLink(s.site)}</strong></td><td class="num">${s.n}</td><td class="num">${fmt.kwh(s.kwh)}</td><td class="num">${fmt.brl(s.revenue)}</td><td>${day(s.last)}</td></tr>`).join("")}</tbody></table></div>
          <div class="chart-box" style="height:170px;margin-top:12px"><canvas id="chCliHours"></canvas></div>
          <div class="list" style="margin-top:10px">
            <div class="list-row"><span>Forma de pagamento</span><span>${esc(p.methods.map(m => `${m.label} (${m.n})`).join(" · ") || "não informado")}</span></div>
            <div class="list-row"><span>Veículo</span><span>${esc(p.vehicles.map(v => `${v.label} (${v.n})`).join(" · ") || "não informado")}</span></div>
            <div class="list-row"><span>Dias da semana</span><span>${p.dows.map((n, i) => `${DOW[i]} ${n}`).join(" · ")}</span></div>
            <div class="list-row"><span>Tempo total carregando</span><span>${fmt.n1(t.hours)} h</span></div>
          </div>
        </section>
      </div>
      <section class="section"><div class="section-head"><div><p class="kicker">Recarga a recarga</p><h2>Todas as recargas (${fmt.int(p.sessionsTotal)})</h2></div></div>
        <div class="table-wrap" style="max-height:560px"><table><thead><tr><th>Data</th><th>Carregador</th><th>Duração</th><th class="num">Energia</th><th class="num">Valor</th><th class="num">R$/kWh</th><th>Pagamento</th><th>Cupom</th><th>Situação</th></tr></thead>
          <tbody>${p.sessions.map(s => `<tr class="${s.valid ? "" : "muted"}"><td>${fmt.dt(s.start)}</td><td>${siteLink(s.site)}${s.connector ? `<small>${esc(s.connector)}</small>` : ""}</td><td>${esc(s.duration || "—")}</td>
            <td class="num">${fmt.kwh(s.energy)}</td><td class="num">${fmt.brl(s.revenue)}</td><td class="num">${s.perKwh === null ? "—" : fmt.brl(s.perKwh)}</td>
            <td>${esc(s.method || s.app || "—")}${s.trigger ? `<small>${esc(s.trigger)}</small>` : ""}</td><td>${esc(s.voucher || "—")}</td><td>${s.valid ? `<span class="badge ok">válida</span>` : `<span class="badge warn">${esc(s.status || "não concluída")}</span>`}</td></tr>`).join("")}</tbody></table></div>
        ${p.sessionsTotal > p.sessions.length ? `<small>Mostrando as ${p.sessions.length} mais recentes.</small>` : ""}
      </section>`;
  }

  // Situação do cliente no Clube UBY (ranking do mês atual), lida depois de desenhar a ficha.
  const soTel = v => { const d = String(v || "").replace(/\D/g, ""); return d.length >= 8 ? d.slice(-8) : ""; };
  const soNome = v => String(v || "").toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/\s+/g, " ").trim();
  function fichaClube(target, p) {
    const el = target.querySelector("#fichaClube");
    if (!el || !p) return;
    const mesmo = r => (p.email && String(r.email || "").toLowerCase() === String(p.email).toLowerCase()) || (soTel(p.phone) && soTel(r.phone) === soTel(p.phone)) || (soNome(p.name) && soNome(r.name) === soNome(p.name));
    Promise.resolve().then(() => UBY.state.api.clubData()).then(c => {
      const alvo = document.getElementById("fichaClube");
      if (!alvo || alvo.dataset.k !== p.key) return;   // a tela já mudou de cliente
      const row = (c.rows || []).find(mesmo), cad = (c.participantsList || []).some(mesmo);
      alvo.classList.add("go");
      alvo.innerHTML = `<span aria-hidden="true">✦</span><span><a class="jump" href="#/clube" title="Abrir o Clube UBY">Clube UBY</a>: ${row
        ? `<strong>${fmt.int(row.position)}º</strong> em ${esc(c.label)} · ${fmt.int(row.points)} pts <small>· ${fmt.int(row.accumulatedPoints)} acumulados</small>`
        : `<small>sem pontos em ${esc(c.label)}</small>`} <small>· ${cad ? "com cadastro no formulário" : "sem cadastro no formulário"}</small></span>`;
    }).catch(() => { const alvo = document.getElementById("fichaClube"); if (alvo) alvo.innerHTML = `<span aria-hidden="true">✦</span> <a class="jump" href="#/clube">Clube UBY</a>`; });
  }

  function fichaCharts(p) {
    if (!p) return;
    const green = UBY.PALETTE[0], blue = UBY.PALETTE[1];
    const lbl = d => `${d.slice(8, 10)}/${d.slice(5, 7)}`;
    UBY.chart("chCliDaily", { type: "line", data: { labels: p.daily.map(x => lbl(x.day)), datasets: [
      { label: "kWh no dia", data: p.daily.map(x => +x.kwh.toFixed(2)), borderColor: green, backgroundColor: green + "26", fill: true, tension: 0.42, pointRadius: 0, borderWidth: 2 }] },
      options: UBY.baseChartOptions({ scales: { x: { grid: { display: false }, ticks: { maxTicksLimit: 12 } }, y: { beginAtZero: true, ticks: { callback: v => `${v} kWh` } } } }) });
    UBY.chart("chCliMonthly", { type: "line", data: { labels: p.monthly.map(m => m.label), datasets: [
      { label: "kWh", data: p.monthly.map(m => +m.kwh.toFixed(1)), borderColor: green, backgroundColor: green + "26", fill: true, tension: 0.42, pointRadius: 3, borderWidth: 2, yAxisID: "y" },
      { label: "Recargas", data: p.monthly.map(m => m.n), borderColor: blue, backgroundColor: "transparent", tension: 0.42, pointRadius: 3, borderWidth: 2, yAxisID: "y1" }] },
      options: UBY.baseChartOptions({ scales: { x: { grid: { display: false } }, y: { beginAtZero: true, ticks: { callback: v => `${v} kWh` } }, y1: { beginAtZero: true, position: "right", grid: { display: false }, ticks: { precision: 0 } } } }) });
    UBY.chart("chCliHours", { type: "line", data: { labels: p.hours.map((_, h) => `${String(h).padStart(2, "0")}h`), datasets: [
      { label: "Recargas por hora de início", data: p.hours, borderColor: blue, backgroundColor: blue + "26", fill: true, tension: 0.42, pointRadius: 0, borderWidth: 2 }] },
      options: UBY.baseChartOptions({ scales: { x: { grid: { display: false }, ticks: { maxTicksLimit: 12 } }, y: { beginAtZero: true, ticks: { precision: 0 } } } }) });
  }

  function cadastro(target) {
    if (!registry) return `<section class="section"><div class="loading" style="min-height:180px"><div class="spinner"></div><p>Lendo o cadastro de motoristas…</p></div></section>`;
    if (registry.error) return `<section class="section"><div class="note">Não foi possível ler o cadastro: ${esc(registry.error)}</div></section>`;
    const q = ui.search.trim().toLowerCase();
    const rows = registry.rows.filter(r => !q || `${r.name} ${r.email} ${r.phone}`.toLowerCase().includes(q)).sort((a, b) =>
      ui.sort === "name" ? String(a.name).localeCompare(String(b.name), "pt-BR") : Number(b[ui.sort] || 0) - Number(a[ui.sort] || 0));
    const live = registry.rows.filter(r => r.status !== "cadastro");
    const tot = live.reduce((a, r) => ({ transactions: a.transactions + r.transactions, energy: a.energy + r.energy, spent: a.spent + r.spent }), { transactions: 0, energy: 0, spent: 0 });
    const onlyReg = registry.rows.length - live.length, noReg = registry.rows.filter(r => r.status === "sem-cadastro").length;
    const united = (registry.rawRows || 0) - (registry.rows.length - noReg);
    const tag = r => r.status === "cadastro" ? ' <span class="badge neutral">só no cadastro</span>' : r.status === "sem-cadastro" ? ' <span class="badge warn">sem cadastro</span>' : "";
    return `
      <section class="section"><div class="section-head"><div><p class="kicker">Base oficial · cadastro de motoristas</p><h2>Cadastro geral de clientes</h2><p>Uma linha por pessoa (cadastros repetidos por e-mail, telefone ou nome são unidos). Recargas, energia, tempo e gasto vêm das planilhas importadas da operação UBY, sem parceiros. Quem não tem recarga nelas mostra o retrato antigo do cadastro. Importações novas: <a href="#/importar">Importar planilhas</a>.</p></div><div class="meta">cadastro atualizado ${fmt.dt(registry.updatedAt)}</div></div>
        <div class="grid g4" style="margin-bottom:14px">
          ${kpi("Clientes", fmt.int(registry.rows.length), `${fmt.int(united)} linha(s) repetida(s) unida(s) · ${fmt.int(noReg)} sem cadastro`, "", "lead")}
          ${kpi("Recargas válidas", fmt.int(tot.transactions), `soma das planilhas · ${fmt.int(live.length)} clientes`)}
          ${kpi("Energia", fmt.kwh0(tot.energy), "soma das planilhas", "", "warn")}
          ${kpi("Total gasto", fmt.brl(tot.spent), `${fmt.int(onlyReg)} só no cadastro fora da soma`)}
        </div>
        <div class="toolbar" style="box-shadow:none"><input class="search" id="regSearch" placeholder="Buscar nome, e-mail ou telefone" value="${esc(ui.search)}">
          <select class="select" id="regSort">${[["spent", "Maior gasto"], ["transactions", "Mais transações"], ["energy", "Mais energia"], ["name", "Nome"]].map(([v, l]) => `<option value="${v}" ${ui.sort === v ? "selected" : ""}>${l}</option>`).join("")}</select>
          <span class="spacer"></span><small>${rows.length} de ${registry.rows.length}</small></div>
        <div class="table-wrap" style="max-height:620px"><table><thead><tr><th>Cliente</th><th>Telefone</th><th>E-mail</th><th>Carregadores</th><th class="num">Recargas</th><th class="num">Energia</th><th>Tempo</th><th class="num">Total gasto</th></tr></thead>
          <tbody>${rows.slice(0, 800).map(r => `<tr class="${r.status === "cadastro" ? "muted" : ""}"><td>${r.status === "cadastro" ? `<strong>${who(r.name || "—")}</strong>` : cliBy({ name: r.name || "—", email: r.email, phone: r.phone })}${tag(r)}${r.complement ? `<small>${esc(r.complement)}</small>` : ""}</td><td>${contact(r.phoneDisplay || r.phone)}</td><td>${contact(r.email)}</td>
            <td>${sitesLinks(r.stations) || esc(String(r.chargers || "—"))}${r.last ? `<small>última ${fmt.dt(r.last)}</small>` : ""}</td><td class="num">${r.transactions}</td><td class="num">${fmt.kwh(r.energy)}</td><td>${esc(r.chargeTime || "—")}</td><td class="num"><strong>${fmt.brl(r.spent)}</strong></td></tr>`).join("") || `<tr><td colspan="8" class="empty">Nenhum cliente encontrado.</td></tr>`}</tbody></table></div>
      </section>`;
  }

  function render(target, params) {
    const tab = TABS.some(([id]) => id === params[0]) ? params[0] : "visao";
    // Busca geral (Ctrl+K): #/clientes/cadastro/<nome> abre o cadastro já filtrado.
    if (tab === "cadastro" && params[1] && params[1] !== ui.searchFrom) { ui.search = params[1]; ui.searchFrom = params[1]; }
    // Atalhos de outras telas: #/clientes/alertas/critico (ou atencao, info) abre a lista já filtrada.
    if (tab === "alertas" && LV[params[1]] && params[1] !== ui.alFrom) { ui.al.level = params[1]; ui.alFrom = params[1]; }
    if (tab !== "alertas") ui.alFrom = "";
    const r = UBY.data("clientIntelligence", monthArg());
    let body = "";
    let wd = null, prof = null;
    if (tab === "todos" && params[1]) { prof = UBY.data("customerProfile", UBY.clientKey(params[1])); body = ficha(prof); }
    else if (tab === "todos") body = todos(UBY.data("customerDirectory"));
    let trends = null;
    let nv = null;
    if (tab === "visao") { trends = trendsData(); body = visao(r, trends, nvData(monthRange(monthArg()))); }
    else if (tab === "novos") { nv = nvData(nvOpts()); body = novos(nv); }
    else if (tab === "alertas") { wd = watchData(); body = alertas(wd); }
    else if (tab === "ranking") body = ranking(UBY.data("clientRanking", monthArg(), ui.rk.from, ui.rk.to, ui.rk.station));
    else if (tab === "ausentes") body = ausentes(r);
    else if (tab === "coortes") body = coortes(r);
    else if (tab === "cadastro") {
      const key = UBY.state.status.loadedAt;
      if (registryKey !== key) {
        registryKey = key; registry = null;
        UBY.state.api.customerRegistry().then(res => { registry = res; }).catch(err => { registry = { error: err.message }; })
          .finally(() => { if (location.hash.startsWith("#/clientes/cadastro")) render(target, ["cadastro"]); });
      }
      body = cadastro(target);
    }
    target.innerHTML = head(r.period.label, tab) + body;
    target.querySelectorAll("#cliTabs button").forEach(b => b.onclick = () => UBY.go(`#/clientes/${b.dataset.tab}`));
    target.querySelector("#maskToggle").onchange = e => { ui.mask = e.target.checked; writeMask(ui.mask); render(target, params); };
    if (tab === "visao") {
      trendsCharts(trends);
      bindTrends(target, trends);
    }
    if (tab === "todos") {
      if (params[1]) {
        target.querySelector("#fichaBack")?.addEventListener("click", () => UBY.go("#/clientes/todos"));
        fichaCharts(prof);
        target.querySelectorAll("[data-rolar]").forEach(a => a.onclick = e => { e.preventDefault(); document.getElementById(a.dataset.rolar)?.scrollIntoView({ behavior: "smooth", block: "start" }); });
        fichaClube(target, prof);
        const fc = target.querySelector("#fichaContato");
        if (fc && prof) {
          const al = prof.watch?.alert;
          window.UBY_CONTATO.painel(fc, { key: prof.key, name: prof.name, email: prof.email, phone: prof.phone, situacao: al ? (al.type === "queda" ? "caiu" : "sumiu") : "" }, { mask: ui.mask });
        }
      } else {
        const dir = (k, v) => { ui.dir[k] = v; render(target, ["todos"]); };
        target.querySelectorAll("[data-dirf]").forEach(el => { el.onclick = () => dir("filter", el.dataset.dirf); el.onkeydown = e => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); dir("filter", el.dataset.dirf); } }; });
        target.querySelector("#dirFilter").onchange = e => dir("filter", e.target.value);
        target.querySelector("#dirSite").onchange = e => dir("site", e.target.value);
        target.querySelector("#dirSort").onchange = e => dir("sort", e.target.value);
        const s = target.querySelector("#dirSearch");
        s.oninput = () => { ui.dir.q = s.value; clearTimeout(s._t); s._t = setTimeout(() => { render(target, ["todos"]); const el = target.querySelector("#dirSearch"); el.focus(); el.setSelectionRange(el.value.length, el.value.length); }, 250); };
      }
    }
    if (tab === "novos") {
      const nvSet = (k, v) => { ui.nv[k] = v; render(target, ["novos"]); };
      target.querySelector("#nvSite")?.addEventListener("change", e => nvSet("site", e.target.value));
      target.querySelector("#nvPreset")?.addEventListener("change", e => nvSet("preset", e.target.value));
      target.querySelector("#nvFrom")?.addEventListener("change", e => nvSet("from", e.target.value));
      target.querySelector("#nvTo")?.addEventListener("change", e => nvSet("to", e.target.value));
      target.querySelector("#nvClear")?.addEventListener("click", () => { Object.assign(ui.nv, { site: "", preset: "30", from: "", to: "" }); render(target, ["novos"]); });
      target.querySelectorAll("tr[data-nvsite]").forEach(tr => tr.onclick = () => nvSet("site", ui.nv.site === tr.dataset.nvsite ? "" : tr.dataset.nvsite));
      target.querySelectorAll("#nvStage button").forEach(b => b.onclick = () => nvSet("stage", b.dataset.stage));
      target.querySelector("#nvSort")?.addEventListener("change", e => nvSet("sort", e.target.value));
      if (nv && !nv.error) {
        target.querySelector("#nvCsv")?.addEventListener("click", () => novosCsv(nv));
        if (window.UBY_CONTATO?.isAdmin()) {
          const seen = new Set(), lista = [...nvList(nv).slice(0, 200), ...nv.arrivals.slice(0, 200)].filter(x => !seen.has(x.key) && seen.add(x.key));
          contatoNaLista(target, lista, x => x.stage ? { situacao: "novo", resumo: `Novo na rede · começou em ${x.site} em ${fmt.date(x.first)} · ${STAGE[x.stage][1].toLowerCase()}` }
            : { situacao: "", resumo: `Estreou em ${x.site} em ${fmt.date(x.first)} · veio de ${x.from.join(" · ") || "outro carregador"}` });
        }
      }
      const s = target.querySelector("#nvSearch");
      if (s) s.oninput = () => { ui.nv.q = s.value; clearTimeout(s._t); s._t = setTimeout(() => { render(target, ["novos"]); const el = target.querySelector("#nvSearch"); el.focus(); el.setSelectionRange(el.value.length, el.value.length); }, 250); };
    }
    const rk = (k, v) => { ui.rk[k] = v; render(target, ["ranking"]); };
    target.querySelector("#rkStation")?.addEventListener("change", e => rk("station", e.target.value));
    target.querySelector("#rkFrom")?.addEventListener("change", e => rk("from", e.target.value));
    target.querySelector("#rkTo")?.addEventListener("change", e => rk("to", e.target.value));
    target.querySelector("#rkClear")?.addEventListener("click", () => { ui.rk.from = ui.rk.to = ""; render(target, ["ranking"]); });
    const search = target.querySelector("#regSearch");
    if (search) {
      search.oninput = () => { ui.search = search.value; clearTimeout(search._t); search._t = setTimeout(() => { render(target, ["cadastro"]); const el = target.querySelector("#regSearch"); el.focus(); el.setSelectionRange(el.value.length, el.value.length); }, 250); };
      target.querySelector("#regSort").onchange = e => { ui.sort = e.target.value; render(target, ["cadastro"]); };
    }
    if (tab === "alertas" && wd && !wd.error) {
      const al = (k, v) => { ui.al[k] = v; render(target, ["alertas"]); };
      target.querySelector("#alLevel").onchange = e => al("level", e.target.value);
      target.querySelector("#alType").onchange = e => al("type", e.target.value);
      target.querySelector("#alSite").onchange = e => al("site", e.target.value);
      target.querySelector("#alCsv").onclick = () => alertasCsv(wd);
      if (window.UBY_CONTATO?.isAdmin()) contatoNaLista(target, filteredAlerts(wd.w).slice(0, 120));
      const s = target.querySelector("#alSearch");
      s.oninput = () => { ui.al.q = s.value; clearTimeout(s._t); s._t = setTimeout(() => { render(target, ["alertas"]); const el = target.querySelector("#alSearch"); el.focus(); el.setSelectionRange(el.value.length, el.value.length); }, 250); };
      // curva suave com área, como o hora a hora do Comando
      const labels = Array.from({ length: 8 }, (_, i) => { const d = new Date(wd.w.asOf - (7 - i) * 7 * 86400000); return `${String(d.getDate()).padStart(2, "0")}/${String(d.getMonth() + 1).padStart(2, "0")}`; });
      UBY.chart("chSiteWeekly", { type: "line", data: { labels, datasets: wd.w.sites.map((s, i) => { const col = UBY.PALETTE[i % UBY.PALETTE.length];
        return { label: s.site, data: s.weekly.map(x => x.kwh), borderColor: col, backgroundColor: col + "26", fill: true, tension: 0.42, pointRadius: 0, borderWidth: 2 }; }) },
        options: UBY.baseChartOptions({ scales: { x: { grid: { display: false } }, y: { beginAtZero: true, ticks: { callback: v => `${v} kWh` } } } }) });
    }
    if (tab === "coortes") {
      const c = r.cohorts.slice().reverse();
      UBY.chart("chCohorts", { type: "bar", data: { labels: c.map(x => x.label), datasets: [
        { label: "Voltaram", data: c.map(x => x.recurring), backgroundColor: UBY.PALETTE[0], stack: "s", borderRadius: 3 },
        { label: "Sem retorno", data: c.map(x => x.newClients - x.recurring), backgroundColor: getComputedStyle(document.documentElement).getPropertyValue("--uby-line").trim() || "#dde2d7", stack: "s", borderRadius: 3 }
      ] }, options: UBY.baseChartOptions({ scales: { x: { stacked: true, grid: { display: false } }, y: { stacked: true, ticks: { precision: 0 } } } }) });
    }
  }

  UBY.register("clientes", { render, mask: () => ui.mask, who, contact });
})();
