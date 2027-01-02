/* Análise de uso — substitui a Geral de recargas e o Painel mensal por estação.
   Escopo: operação UBY, rede toda (inclui fora da operação) ou uma estação. */
(function () {
  "use strict";
  const { fmt, esc, kpi, delta } = UBY;
  const ui = { kind: "uby", station: "" };
  const perKwFmt = v => v == null || !Number.isFinite(v) ? "—" : `${fmt.brl(v)}/kW`;

  function monthArg() { const p = UBY.periodArg(); return p === undefined ? UBY.state.months.at(-1) || "" : p; }

  // ---------- atalhos: nome do cliente -> ficha; nome da estação -> página do carregador ----------
  // As listas de uso trazem só o nome/e-mail; a ficha usa a chave do cadastro de clientes (operação UBY).
  // Quem não está no cadastro (parceiros, fora da operação) fica como texto simples.
  const low = v => String(v || "").trim().toLowerCase();
  let dirMemo = null;
  function clientIndex() {
    let list = [];
    try { list = UBY.data("customerDirectory").list || []; } catch (_) {}
    if (dirMemo && dirMemo.list === list) return dirMemo;
    const byEmail = new Map(), byName = new Map(), keys = new Set();
    list.forEach(u => { keys.add(u.key); if (u.email) byEmail.set(low(u.email), u.key); if (u.name) byName.set(low(u.name), u.key); });
    return (dirMemo = { list, byEmail, byName, keys });
  }
  const clientKey = (name, email) => { const ix = clientIndex(); return ix.byEmail.get(low(email)) || ix.byName.get(low(name)) || ix.byName.get(low(email)) || ""; };
  const hasClient = key => !!key && clientIndex().keys.has(key);
  // labelHtml já escapado por quem chama.
  const clientLink = (name, email, labelHtml) => UBY.clientLink(clientKey(name, email), labelHtml ?? esc(name));
  const normSt = v => String(v || "").replace(/^UBY RECHARGE\s*-\s*/i, "").trim().toUpperCase();
  function stationLink(name, labelHtml) {
    let hit = null;
    try { hit = UBY.data("stations", "").find(s => normSt(s.station) === normSt(name)); } catch (_) {}
    return hit ? UBY.unitLink(hit.workId, hit.station, labelHtml ?? esc(name)) : (labelHtml ?? esc(name));
  }

  // kw (opcional, página do carregador): R$/kW/mês do carregador e da rede.
  function kpiBlock(k, label, kw) {
    const has = k.comparison.hasPrevious;
    const d = (cur, prev, inverse = false) => delta(cur, prev, { hasBase: has, inverse, label: k.comparison.label });
    return `
      <section class="section"><div class="section-head"><div><p class="kicker">Painel mensal da estação</p><h2>${esc(label)}</h2>
          <p>Ocupação real = kWh ÷ (potência × horas disponíveis). ${fmt.kwh(k.occEnergy)} ÷ (${fmt.n1(k.occPower)} kW × ${fmt.n1(k.occHours)} h).</p></div>
          <div class="meta">${fmt.dt(k.window.start)} até ${fmt.dt(k.window.end)}${k.window.live ? "<br>leitura atualizada até agora" : ""}<br>comparação: ${esc(k.comparison.label)}</div></div>
        <div class="grid g6" style="margin-bottom:10px">
          ${kpi("Ocupação real", fmt.pct(k.occupancy), `anterior ${fmt.pct(k.prevOccupancy)}`, "", "lead big")}
          ${kpi("Faturamento", fmt.brl(k.revenue), `${fmt.int(k.sessions)} recarga(s)`, d(k.revenue, k.prev.revenue), "lead big")}
          ${kpi("Energia", fmt.kwh(k.energy), `${fmt.int(k.clients)} cliente(s)`, d(k.energy, k.prev.energy), "warn")}
          ${kpi("Projeção do mês", fmt.brl(k.projection), `${fmt.kwh0(k.projectionEnergy)} no ritmo atual`, d(k.projection, k.prev.projection))}
          ${kw ? kpi("Faturamento por kW", perKwFmt(kw.perKw), `por mês · rede ${perKwFmt(kw.network)}${kw.rank ? ` · ${kw.rank}º de ${kw.of}` : ""}`, "", (kw.perKw || 0) >= (kw.network || 0) ? "" : "warn")
            : kpi("Clientes", fmt.int(k.clients), "no período")}
          ${kpi("Falhas", fmt.int(k.failed), k.attempts ? `${fmt.pct1(k.failed / k.attempts * 100)} das ${fmt.int(k.attempts)} tentativas` : "", d(k.failed, k.prev.failedCount, true), k.failed ? "bad" : "")}
        </div>
        <div class="grid g6">
          ${kpi("Ticket médio", fmt.brl(k.avgTicket), `${fmt.n1(k.avgKwh)} kWh por recarga`, d(k.avgTicket, k.prev.avgTicket))}
          ${kpi("R$/kWh médio", fmt.brl(k.revPerKwh), "receita ÷ energia", d(k.revPerKwh, k.prev.revenuePerKwh))}
          ${k.idleValue > 0 ? kpi("Ociosidade cobrada", fmt.brl(k.idleValue), "valor parado após recarga", d(k.idleValue, k.prev.idleValue, true))
            : kpi("Sessão válida média", `${fmt.n1(k.avgKwh)} kWh`, `${fmt.int(k.validSessions)} executada(s)`, d(k.avgKwh, k.prev.avgKwh))}
          ${kpi("Tempo médio", fmt.hours(k.avgDuration), "sessões válidas com duração", d(k.avgDuration, k.prev.avgDuration))}
          ${kpi("Faturamento por dia", fmt.brl(k.avgRevenueDay), `${k.calendarDays} dia(s), inclui dias sem venda`, d(k.avgRevenueDay, k.prev.avgRevenueDay))}
          ${kpi("Recargas por dia", fmt.n1(k.avgSessionsDay), `${fmt.int(k.sessions)} em ${k.calendarDays} dia(s)`, d(k.avgSessionsDay, k.prev.avgSessionsDay))}
        </div>
      </section>`;
  }

  // Calendário: cada dia com faturamento, recargas, energia, falhas e ocupação do dia
  // (mesma regra da ocupação por dia da semana, calculada no motor).
  function calendar(days) {
    if (!days.length) return `<div class="note">Sem dias no período.</div>`;
    // Cor só por faturamento (usuário, 19/11/2026: "uma opção já serve"); a ocupação segue na barra de cada dia.
    const metric = d => d.revenue;
    const max = Math.max(...days.map(metric), 1);
    const best = days.reduce((b, d) => (metric(d) > metric(b) ? d : b), days[0]);
    const maxOcc = Math.max(...days.map(d => d.occ || 0), 1);
    const pad = new Date(days[0].date).getDay();
    return `<div class="cal">
      ${["Dom", "Seg", "Ter", "Qua", "Qui", "Sex", "Sáb"].map(d => `<div class="cal-h">${d}</div>`).join("")}
      ${Array.from({ length: pad }, () => "<div></div>").join("")}
      ${days.map(d => {
        const a = metric(d) / max;
        const occ = d.occ == null ? null : d.occ;
        const cls = ["cal-d", a > 0.55 ? "hot" : "", d === best && metric(d) > 0 ? "best" : "", !d.sessions && !d.failures ? "empty-day" : ""].join(" ");
        return `<div class="${cls}" role="button" tabindex="0" data-dia="${esc(d.label)}: ${fmt.brl(d.revenue)}, ${fmt.int(d.sessions)} recargas, ${fmt.kwh0(d.energy)}${occ != null ? `, ocupação ${fmt.pct1(occ)}` : ""}${d.failures ? `, ${fmt.int(d.failures)} falha(s)` : ""}" style="--a:${(0.06 + a * 0.62).toFixed(2)}" title="${esc(d.label)}: ${fmt.brl(d.revenue)} · ${d.sessions} recargas · ${fmt.kwh0(d.energy)}${occ != null ? ` · ocupação ${fmt.pct1(occ)} (${fmt.n1(d.occHours)} h disponíveis)` : ""}${d.failures ? ` · ${d.failures} falha(s)` : ""}">
          <div class="cal-top"><span>${esc(d.label)}</span>${d.failures ? `<span class="cal-fail">${d.failures}✕</span>` : ""}</div>
          <div class="cal-rev">${fmt.brl0(d.revenue).replace(/^R\$\s*/, "<i>R$ </i>")}</div>
          <div class="cal-sub">${d.sessions} rec. · ${fmt.kwh0(d.energy)}</div>
          <div class="cal-occ" title="Ocupação do dia">${occ != null ? `<div class="bar"><span style="width:${Math.min(occ / maxOcc * 100, 100)}%"></span></div>${fmt.pct1(occ)}` : `<span class="cal-sub">ocupação —</span>`}</div>
        </div>`; }).join("")}</div><p class="cal-info" aria-live="polite">Toque num dia para ver recargas, energia e falhas.</p>`;
  }

  function calendarSummary(days) {
    const withOcc = days.filter(d => d.occ != null);
    const bestRev = days.reduce((b, d) => (d.revenue > (b?.revenue ?? -1) ? d : b), null);
    const bestOcc = withOcc.reduce((b, d) => (d.occ > (b?.occ ?? -1) ? d : b), null);
    const avgOcc = withOcc.length ? withOcc.reduce((s, d) => s + d.occ, 0) / withOcc.length : 0;
    return `<div class="cal-legend"><span class="cal-scale"></span><span>menos → mais faturamento</span>
      <span>· contorno amarelo = melhor faturamento</span>
      ${bestRev ? `<span>· melhor faturamento: <b>${esc(bestRev.label)}</b> ${fmt.brl(bestRev.revenue)}</span>` : ""}
      ${bestOcc ? `<span>· maior ocupação: <b>${esc(bestOcc.label)}</b> ${fmt.pct1(bestOcc.occ)}</span>` : ""}
      ${withOcc.length ? `<span>· média simples dos dias: <b>${fmt.pct1(avgOcc)}</b></span>` : ""}</div>`;
  }

  function weekdayCards(rows) {
    const maxOcc = Math.max(...rows.map(w => w.occ), 0.1);
    const best = rows.reduce((b, w) => (w.occ > b.occ ? w : b), rows[0] || { occ: 0 });
    return `<div class="wk">${rows.map(w => `<article class="wk-card ${w === best && w.occ > 0 ? "best" : ""}">
        <span class="wk-name">${esc(w.label)}${w === best && w.occ > 0 ? " · pico" : ""}</span>
        <strong class="wk-occ">${fmt.pct1(w.occ)}</strong>
        <div class="wk-meter" title="Ocupação ${fmt.pct1(w.occ)}"><span style="height:${Math.max(w.occ / maxOcc * 100, 3)}%"></span></div>
        <small class="wk-l"><b>${fmt.brl(w.revenue)}</b><span>${fmt.brl(w.avgRevenue)}/dia</span></small>
        <small class="wk-l"><b>${fmt.n1(w.days ? w.valid / w.days : 0)} recargas/dia</b><span>${w.valid} em ${w.days} dia(s)</span>${w.failed ? `<span style="color:var(--uby-red)">${w.failed} falha(s)</span>` : ""}</small>
        <small class="wk-l"><span>${fmt.kwh0(w.energy)}</span><span>ticket ${fmt.brl(w.avgTicket)}</span></small>
      </article>`).join("")}</div>`;
  }

  // Blocos da análise (volume, calendário, semana, horários, pagamentos, cupons, ociosidade, avaliações,
  // diagnóstico). Também usados na página de cada carregador (views/unidades.js), com single = true.
  function details(u, scopeLabel, single) {
    const t = u.totals;
    const payTotal = u.payments.reduce((s, p) => s + p.count, 0) || 1;
    const couponTotal = u.coupons.reduce((s, c) => s + c.count, 0) || 1;
    return `
      ${single && u.kpis ? "" : `
      <section class="section"><div class="section-head"><div><p class="kicker">Volume do período</p><h2>${esc(scopeLabel)}</h2></div>
          <div class="meta">${t.acdc.acChargers} AC · ${t.acdc.dcChargers} DC carregador(es)<br>AC ${fmt.int(t.acdc.acCharges)} · DC ${fmt.int(t.acdc.dcCharges)} recargas${t.idleValue > 0 ? `<br>ociosidade ${fmt.brl(t.idleValue)}` : ""}</div></div>
        <div class="grid g4">
          ${kpi("Ocupação média", t.occupancy === null || t.occupancy === undefined ? "—" : fmt.pct(t.occupancy), t.occupancy === null || t.occupancy === undefined ? "sem potência ou horário configurado" : `${fmt.int(t.power)} kW · horário de cada carregador`, "", "lead big")}
          ${kpi("Faturamento", fmt.brl(t.revenue), `${fmt.brl(t.sessions ? t.revenue / t.sessions : 0)} por recarga`, "", "lead big")}
          ${kpi("Recargas", fmt.int(t.sessions), (() => { const v = u.days.reduce((s, d) => s + (d.sessions || 0), 0); return `${fmt.n1(u.days.length ? v / u.days.length : 0)} válidas por dia · ${fmt.int(v)} válidas em ${u.days.length} dia(s)`; })())}
          ${kpi("Energia", fmt.kwh0(t.energy), t.energy > 0 ? `${fmt.brl(t.revenue / t.energy)}/kWh em média` : "", "", "warn")}
        </div>
      </section>`}

      <section class="section" id="secCal"><div class="section-head"><div><p class="kicker">Calendário</p><h2>Faturamento por dia</h2><p>Cor pelo faturamento do dia. Cada dia mostra também recargas, energia e a ocupação do dia (energia ÷ potência × horas disponíveis do dia). Toque no dia para ver o detalhe.</p></div></div>
        ${calendar(u.days)}${calendarSummary(u.days)}</section>

      <section class="section" id="secSemana"><div class="section-head"><div><p class="kicker">Dinâmica semanal</p><h2>Ocupação por dia da semana</h2><p>Horas disponíveis de cada dia, recortadas ao período; hoje conta só as horas já passadas.</p></div></div>
        ${weekdayCards(u.weekday)}
        <div class="table-wrap"><table><thead><tr><th>Dia</th><th class="num">Dias</th><th class="num">Recargas</th><th class="num">Recargas/dia</th><th class="num">Falhas</th><th class="num">Faturamento</th><th class="num">Média/dia</th><th class="num">Energia</th><th class="num">Ticket</th><th style="min-width:120px">Ocupação</th></tr></thead>
          <tbody>${u.weekday.map(w => `<tr><td><strong>${esc(w.label)}</strong></td><td class="num">${w.days}</td><td class="num">${w.valid}</td><td class="num"><strong>${fmt.n1(w.days ? w.valid / w.days : 0)}</strong></td><td class="num">${w.failed || ""}</td><td class="num">${fmt.brl(w.revenue)}</td>
            <td class="num">${fmt.brl(w.avgRevenue)}</td><td class="num">${fmt.kwh0(w.energy)}</td><td class="num">${fmt.brl(w.avgTicket)}</td>
            <td><div style="display:flex;align-items:center;gap:6px"><div class="bar" style="flex:1"><span style="width:${Math.min(w.occ * 3, 100)}%"></span></div><strong>${fmt.pct1(w.occ)}</strong></div></td></tr>`).join("")}</tbody></table></div>
      </section>

      <div class="grid g2" id="secHorarios" style="gap:18px;margin-bottom:18px">
        <section class="section" style="margin:0"><div class="section-head"><div><p class="kicker">Últimos 7 dias do período</p><h2>Horários mais procurados</h2></div></div>
          <div class="chart-box sm"><canvas id="chHours"></canvas></div>
        </section>
        <section class="section" style="margin:0"><div class="section-head"><div><p class="kicker">Últimos 7 dias do período</p><h2>Tempo de permanência</h2></div></div><div class="chart-box sm"><canvas id="chStay"></canvas></div></section>
        <section class="section" style="margin:0"><div class="section-head"><div><p class="kicker">Formas de pagamento</p><h2>Como os clientes pagam</h2></div></div>
          <div class="list">${u.payments.map(p => `<div class="list-row" style="display:grid;grid-template-columns:1fr auto;gap:4px"><span><strong style="color:var(--uby-ink)">${esc(p.label)}</strong> <small>· ${p.count} (${fmt.pct1(p.count / payTotal * 100)})</small></span><strong>${fmt.brl(p.revenue)}</strong>
            <div class="bar" style="grid-column:1/-1"><span style="width:${p.count / payTotal * 100}%"></span></div></div>`).join("") || `<div class="note">Sem dados.</div>`}</div></section>
        <section class="section" style="margin:0"><div class="section-head"><div><p class="kicker">Cupons</p><h2>Uso de cupons no período</h2><p>Desconto estimado pelo percentual de cada cupom.</p></div></div>
          <div class="table-wrap"><table><thead><tr><th>Cupom</th><th class="num">Usos</th><th class="num">Participação</th><th class="num">Faturamento</th><th class="num">Ticket</th><th class="num">Desconto est.</th></tr></thead>
            <tbody>${u.coupons.map(c => `<tr><td><strong>${esc(c.coupon)}</strong></td><td class="num">${c.count}</td><td class="num">${fmt.pct1(c.count / couponTotal * 100)}</td><td class="num">${fmt.brl(c.revenue)}</td><td class="num">${fmt.brl(c.count ? c.revenue / c.count : 0)}</td><td class="num">${c.discount ? fmt.brl(c.discount) : "—"}</td></tr>`).join("")}</tbody></table></div></section>
      </div>

      <div id="secOcio" style="margin-bottom:18px">
        ${u.idleCount ? `<section class="section"><div class="section-head"><div><p class="kicker">Ociosidade cobrada</p><h2>Carros parados após a recarga (${u.idleCount})</h2><p>Só sessões em que a ociosidade foi cobrada, da maior para a menor.</p></div></div>
          <div class="table-wrap" style="max-height:360px"><table><thead><tr><th>Início</th><th>Cliente</th><th>Estação</th><th class="num">Energia</th><th class="num">Valor</th><th class="num">Parado</th><th class="num">Ociosidade (R$)</th></tr></thead>
            <tbody>${u.idle.map(i => `<tr><td>${fmt.dt(i.start)}</td><td>${clientLink(i.client)}</td><td>${single ? esc(i.station) : stationLink(i.station)}</td><td class="num">${fmt.kwh(i.energy)}</td><td class="num">${fmt.brl(i.revenue)}</td><td class="num"><span class="badge ${i.idleMin >= 30 ? "bad" : "warn"}">${fmt.hours(i.idleMin / 60)}</span></td><td class="num">${fmt.brl(i.idleValue)}</td></tr>`).join("") || `<tr><td colspan="7" class="empty">Nenhum alerta relevante.</td></tr>`}</tbody></table></div>
        </section>` : ""}
      </div>

      <section class="section" id="secTecnico"><div class="section-head"><div><p class="kicker">Diagnóstico técnico</p><h2>Potência entregue e produtividade</h2><p>Potência média = kWh ÷ horas conectadas. Horas equivalentes = kWh ÷ potência instalada.</p></div></div>
        <div class="grid g6">
          ${kpi("Potência média", `${fmt.n1(u.tech.avgPower)} kW`, "todas as sessões")}
          ${kpi("Potência mediana", `${fmt.n1(u.tech.medPower)} kW`, "sessão típica")}
          ${kpi("Potência máxima", `${fmt.n1(u.tech.maxPower)} kW`, "maior sessão")}
          ${kpi("Horas conectadas", fmt.n1(u.tech.connectedHours), "soma das durações")}
          ${kpi("Horas equivalentes", fmt.n1(u.tech.equivHours), "em potência plena")}
          ${kpi("Receita por hora conectada", fmt.brl(u.tech.revPerHour), "")}
        </div>
      </section>`;
  }
  function bind(target, u, rerender) {
    const cal = target.querySelector(".cal"), info = target.querySelector(".cal-info");
    const pick = e => {
      const d = e.target.closest("[data-dia]");
      if (!d || !info || (e.type === "keydown" && e.key !== "Enter" && e.key !== " ")) return;
      if (e.type === "keydown") e.preventDefault();
      cal.querySelectorAll(".sel").forEach(x => x.classList.remove("sel"));
      d.classList.add("sel"); info.textContent = d.dataset.dia;
    };
    if (cal) { cal.onclick = pick; cal.onkeydown = pick; }
    const top = Math.max(...u.hours.values);
    UBY.chart("chHours", { type: "bar", data: { labels: u.hours.labels.map(h => `${h}h`), datasets: [{ label: "Recargas", data: u.hours.values, backgroundColor: u.hours.values.map(v => v === top ? "#c6d449" : "#187457") }] },
      options: UBY.baseChartOptions({ plugins: { legend: { display: false } } }) });
    UBY.chart("chStay", { type: "bar", data: { labels: u.stay.labels, datasets: [{ label: "Sessões", data: u.stay.values, backgroundColor: "#3d6f8e", borderRadius: 4 }] },
      options: UBY.baseChartOptions({ plugins: { legend: { display: false } } }) });
  }

  // Link direto: #/uso/<uby|partner|all> ou #/uso/station/<obra>/<estação> (o endereço guarda o recorte).
  const KINDS = ["uby", "partner", "all", "station"];
  const hrefOf = (kind, ref) => kind === "station" && ref ? `#/uso/station/${ref.split("|").map(encodeURIComponent).join("/")}` : `#/uso/${kind}`;
  function render(target, params) {
    const month = monthArg();
    const stationList = UBY.data("stations", "").filter(s => s.sessions > 0);
    if (params && KINDS.includes(params[0])) {
      ui.kind = params[0];
      if (params[0] === "station" && params[1] && params[2]) {
        const hit = stationList.find(s => String(s.workId) === String(params[1]) && normSt(s.station) === normSt(params[2]));
        if (hit) ui.station = `${hit.workId}|${hit.station}`;
      }
    }
    if (ui.kind === "station" && !stationList.some(s => `${s.workId}|${s.station}` === ui.station)) ui.station = stationList[0] ? `${stationList[0].workId}|${stationList[0].station}` : "";
    const [workId, station] = ui.station.split("|");
    const u = UBY.data("usage", { kind: ui.kind, workId, station, monthKey: month });
    const scopeLabel = ui.kind === "uby" ? "Operação UBY (sem parceiros)" : ui.kind === "partner" ? "Parceiros" : ui.kind === "all" ? "Rede toda (inclui fora da operação UBY)" : station;

    target.innerHTML = `
      <div class="hero"><div><p class="eyebrow">Rede de recargas · ${esc(u.scope.label)}</p><h1>Análise de uso</h1>
        <p class="lead">Quando e como a rede é usada: dia da semana, horários, tempo de permanência, formas de pagamento, cupons, ociosidade, avaliações e desempenho técnico.</p></div>
        <div class="callout"><strong>${esc(scopeLabel)}</strong><small>${fmt.int(u.scope.stations)} estação(ões) · potência considerada ${fmt.int(u.scope.power)} kW${u.scope.bounds ? ` · ${fmt.dt(u.scope.bounds.start)} a ${fmt.dt(u.scope.bounds.end)}` : ""}</small></div></div>

      <div class="toolbar">
        <div class="seg" id="usoKind">${[["uby", "Operação UBY"], ["partner", "Parceiros"], ["all", "Rede toda"], ["station", "Uma estação"]].map(([v, l]) => `<button data-v="${v}" class="${ui.kind === v ? "on" : ""}">${l}</button>`).join("")}</div>
        ${ui.kind === "station" ? `<select class="select" id="usoStation">${stationList.map(s => `<option value="${esc(`${s.workId}|${s.station}`)}" ${`${s.workId}|${s.station}` === ui.station ? "selected" : ""}>${esc(s.station)}</option>`).join("")}</select>` : ""}
        <span class="spacer"></span>
        ${ui.kind === "station" && station ? `<a class="btn link-btn" href="${UBY.stationHref(workId, station)}">Centro de custos</a><a class="btn primary link-btn" href="${UBY.unitHref(workId, station)}">Abrir o carregador →</a>` : `<a class="btn link-btn" href="#/unidades">Ver os carregadores →</a>`}
      </div>

      ${u.kpis ? kpiBlock(u.kpis, station) : ""}

      ${details(u, scopeLabel, ui.kind === "station")}`;

    // Trocar o recorte muda o endereço (dá para copiar o link ou voltar com o botão do navegador).
    const goTo = (kind, ref) => { const h = hrefOf(kind, ref); if (location.hash === h) render(target); else UBY.go(h); };
    target.querySelectorAll("#usoKind button").forEach(b => b.onclick = () => { ui.kind = b.dataset.v; goTo(ui.kind, ui.station); });
    const sel = target.querySelector("#usoStation"); if (sel) sel.onchange = e => { ui.station = e.target.value; goTo("station", ui.station); };
    bind(target, u, () => render(target));
  }

  UBY.usageParts = { kpiBlock, details, bind, clientKey, hasClient, clientLink, stationLink, usageHref: hrefOf };
  UBY.register("uso", { render });
})();
