/* Shopping Aurora (AC + DC): os carregadores lado a lado e juntos. Só o Aurora é visto junto
   (usuário, 19/11/2026); cada ponto tem o próprio painel na página do carregador, e o R$/kW de todos
   fica em Unidades e carregadores. Só leitura: as mesmas contas de cada estação (motor oficial). */
(function () {
  "use strict";
  const { fmt, esc, kpi } = UBY;
  const ui = { place: "", day: "" };

  function monthArg() { const p = UBY.periodArg(); return p === undefined ? UBY.state.months.at(-1) || "" : p; }
  const signed = v => `<span style="color:${v >= 0 ? "var(--uby-green)" : "var(--uby-red)"}">${fmt.brl(v)}</span>`;
  const perKwh = v => v == null || !Number.isFinite(v) ? "—" : `${fmt.brl(v)}/kWh`;
  const pctOf = (a, b) => b > 0 ? a / b * 100 : 0;
  const perKwFmt = v => v == null || !Number.isFinite(v) ? "—" : `${fmt.brl(v)}/kW`;
  const night = () => document.documentElement.dataset.theme === "night";
  // Cores fixas por carregador (o tema night troca pelas equivalentes nos gráficos).
  const CHART = ["#187457", "#3d6f8e", "#b98527"];
  const INLINE = () => night() ? ["#00E07A", "#00E5FF", "#FFB020"] : CHART;
  const FLOW = () => night() ? ["#FFB020", "#B79CFF", "#00E5FF", "#FF9E6B", "#8A95A5", "#00E07A", "#FF6B6B"] : ["#b98527", "#77637d", "#3d6f8e", "#a0663f", "#68746b", "#187457", "#b75450"];
  // Modo apresentação da tela de Clientes vale aqui também.
  const masked = () => { try { return localStorage.getItem("uby-nova-mask") === "1"; } catch (_) { return false; } };
  const who = name => masked() ? String(name || "").split(/\s+/).map(p => p ? p[0] + "•••" : "").join(" ") : esc(name);
  // Nome do cliente -> ficha (mesmo no modo apresentação o clique funciona; o nome continua escondido).
  const whoLink = x => UBY.usageParts?.clientLink ? UBY.usageParts.clientLink(x.name, x.email, who(x.name)) : who(x.name);
  const short = st => esc(String(st || "").replace(/^UBY RECHARGE\s*-\s*/i, ""));
  const hm = h => !(h > 0) ? "—" : `${Math.floor(h)}h${String(Math.round((h % 1) * 60)).padStart(2, "0")}`;
  const hhmm = d => d ? new Date(d).toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" }) : "";

  // Curva suave hora a hora (mesmo desenho do Resultado do dia no Comando).
  function smoothPath(pts, top, base) {
    if (!pts.length) return "";
    const cl = v => Math.min(Math.max(v, top), base);
    let p = `M${pts[0][0].toFixed(1)},${pts[0][1].toFixed(1)}`;
    for (let i = 0; i < pts.length - 1; i++) {
      const p0 = pts[i - 1] || pts[i], p1 = pts[i], p2 = pts[i + 1], p3 = pts[i + 2] || p2;
      const c1 = [p1[0] + (p2[0] - p0[0]) / 6, cl(p1[1] + (p2[1] - p0[1]) / 6)];
      const c2 = [p2[0] - (p3[0] - p1[0]) / 6, cl(p2[1] - (p3[1] - p1[1]) / 6)];
      p += ` C${c1[0].toFixed(1)},${c1[1].toFixed(1)} ${c2[0].toFixed(1)},${c2[1].toFixed(1)} ${p2[0].toFixed(1)},${p2[1].toFixed(1)}`;
    }
    return p;
  }
  function wave(hourly, scale, nowHour, height = 44) {
    const W = 240, H = height, top = 4, base = H - 2;
    const last = Math.min(24, Math.ceil(nowHour));
    const x = i => (i + 0.5) / 24 * W;
    const yRev = v => base - (scale > 0 ? v / scale : 0) * (base - top);
    const yUse = v => base - Math.min(v, 100) / 100 * (base - top);
    const upto = hourly.slice(0, last);
    const rev = smoothPath([[0, base], ...upto.map((h, i) => [x(i), yRev(h.revenue)]), [last / 24 * W, upto.length ? yRev(upto.at(-1).revenue) : base]], top, base);
    const use = smoothPath([[0, base], ...upto.map((h, i) => [x(i), yUse(h.use)]), [last / 24 * W, upto.length ? yUse(upto.at(-1).use) : base]], top, base);
    const endX = (last / 24 * W).toFixed(1);
    const hl = h => `${String(h).padStart(2, "0")}h`;
    const tips = hourly.map((h, i) => `<rect x="${(i / 24 * W).toFixed(1)}" y="0" width="${(W / 24).toFixed(2)}" height="${H}" fill="transparent"><title>${hl(i)}–${hl(i + 1)} · ${fmt.int(h.starts || 0)} recarga(s) iniciada(s) · em uso ${fmt.pct(h.use)} da hora · ${fmt.brl(h.revenue)} · ${fmt.kwh(h.energy)}</title></rect>`).join("");
    return `<svg class="dt-wave" style="height:${H}px" viewBox="0 0 ${W} ${H}" preserveAspectRatio="none" role="img" aria-label="Faturamento e uso por hora">
      ${[6, 12, 18].map(h => `<line x1="${h / 24 * W}" x2="${h / 24 * W}" y1="${top}" y2="${base}" class="dt-gridline"/>`).join("")}
      <line x1="0" x2="${W}" y1="${base}" y2="${base}" class="dt-base"/>
      ${rev ? `<path d="${rev} L${endX},${base} L0,${base} Z" class="dt-rev-area"/><path d="${rev}" class="dt-rev"/>` : ""}
      ${use ? `<path d="${use}" class="dt-occ"/>` : ""}
      ${last < 24 ? `<rect x="${endX}" y="${top}" width="${(W - last / 24 * W).toFixed(1)}" height="${base - top}" class="dt-future"/><line x1="${endX}" x2="${endX}" y1="${top}" y2="${base}" class="dt-now"/>` : ""}
      ${tips}</svg>
      <div class="dt-hours"><span>0h</span><span>6h</span><span>12h</span><span>18h</span><span>24h</span></div>`;
  }
  // Série de curva suave com área em degradê para os gráficos do período (no lugar das barras).
  const toRgba = (hex, a) => { const h = String(hex).replace("#", ""); if (h.length !== 6) return hex; const n = parseInt(h, 16); return `rgba(${n >> 16 & 255},${n >> 8 & 255},${n & 255},${a})`; };
  function curve(label, data, color, extra = {}) {
    return { type: "line", label, data, borderColor: color, borderWidth: 2, tension: 0.42, cubicInterpolationMode: "monotone", pointRadius: 0, pointHoverRadius: 4, fill: "origin",
      backgroundColor: ctx => {
        const ch = ctx.chart, area = ch.chartArea, col = ctx.dataset.borderColor;
        if (!area) return toRgba(col, 0.12);
        const g = ch.ctx.createLinearGradient(0, area.top, 0, area.bottom);
        g.addColorStop(0, toRgba(col, 0.32)); g.addColorStop(1, toRgba(col, 0.02));
        return g;
      }, ...extra };
  }

  // Barra empilhada (divisão AC × DC e destino do faturamento).
  function stackBar(parts, total) {
    const ok = parts.filter(p => p.value > 0);
    return `<div style="display:flex;height:14px;border-radius:7px;overflow:hidden;background:var(--uby-line)">${ok.map(p => `<span title="${esc(p.label)} ${fmt.pct1(pctOf(p.value, total))}" style="width:${pctOf(p.value, total)}%;background:${p.color}"></span>`).join("")}</div>`;
  }
  function shareRow(label, values, fmtv, colors) {
    const total = values.reduce((s, v) => s + v, 0);
    return `<div style="margin:12px 0"><div style="display:flex;justify-content:space-between;gap:8px;flex-wrap:wrap;margin-bottom:6px"><strong>${label}</strong><small>${values.map((v, i) => `<span style="color:${colors[i]}">●</span> ${fmtv(v)} (${fmt.pct1(pctOf(v, total))})`).join(" &nbsp; ")}</small></div>
      ${stackBar(values.map((v, i) => ({ label: "", value: v, color: colors[i] })), total)}</div>`;
  }

  // Hoje (ou último dia com recarga) de cada carregador, com a mesma conta do Resultado do dia.
  // Dia escolhido (padrão: hoje ou o último dia com recarga), com as setas e o calendário do Comando.
  function todayStrip(v) {
    let res;
    try { res = UBY.data("dayTracking", ui.day || ""); } catch (_) { return ""; }
    if (!res || !res.day) return "";
    const units = v.members.map(m => res.units.find(u => String(u.workId) === String(m.workId) && String(u.station).toUpperCase() === String(m.station).toUpperCase()) || null);
    const when = new Date(res.day.date);
    const tot = k => units.reduce((s, u) => s + Number(u?.[k] || 0), 0);
    const occ = tot("maxKWh") > 0 ? tot("energy") / tot("maxKWh") * 100 : 0, prevOcc = tot("prevMaxKWh") > 0 ? tot("prevEnergy") / tot("prevMaxKWh") * 100 : 0;
    const dd = (a, b) => UBY.delta(a, b, { hasBase: true, label: "vs dia anterior" });
    const colors = INLINE();
    const have = units.filter(Boolean);
    const points = have.reduce((s, u) => s + Number(u.points || 1), 0) || 1;
    const joined = Array.from({ length: 24 }, (_, h) => {
      const sum = k => have.reduce((s, u) => s + Number(u.hourly?.[h]?.[k] || 0), 0);
      return { revenue: sum("revenue"), energy: sum("energy"), starts: sum("starts"), use: sum("busyMin") / (points * 60) * 100 };
    });
    const scale = Math.max(...have.flatMap(u => (u.hourly || []).map(h => h.revenue)), 0);
    const nowHour = res.day.nowHour;
    return `
      <section class="section"><div class="section-head"><div><p class="kicker">${res.day.isToday ? "Hoje · até agora" : "Resultado do dia"}</p><h2>${esc(when.toLocaleDateString("pt-BR", { weekday: "long", day: "2-digit", month: "long" }))}</h2></div>
          <div class="toolbar" style="box-shadow:none;margin:0">
            <div class="seg"><button type="button" id="plDayPrev" ${res.day.prevKey ? "" : "disabled"} title="Dia anterior com recarga">‹</button><button type="button" id="plDayNext" ${res.day.nextKey ? "" : "disabled"} title="Próximo dia com recarga">›</button></div>
            <input class="select" type="date" id="plDay" value="${esc(res.day.key)}" min="${esc(res.dayKeys[0] || "")}" max="${esc(res.dayKeys.at(-1) || "")}">
            ${ui.day ? `<button class="btn ghost" type="button" id="plDayToday">Hoje</button>` : ""}
            <a href="#/comando" style="font-size:12px">Resultado do dia da rede →</a></div></div>
        <div class="grid g4">
          ${kpi("Faturamento do dia", fmt.brl(tot("revenue")), `${fmt.int(tot("valid"))} recarga(s) · ${fmt.kwh(tot("energy"))}`, dd(tot("revenue"), tot("prevRevenue")), "lead")}
          ${kpi("Ocupação do dia", fmt.pct1(occ), v.members.length > 1 ? "energia ÷ capacidade dos carregadores" : "energia ÷ capacidade", dd(occ, prevOcc))}
          ${v.members.length > 1 ? units.map((u, i) => `<article class="kpi"${UBY.goAttr(UBY.unitHref(v.members[i].workId, v.members[i].station), "Abrir este carregador")}><span class="k">${esc(v.members[i].kind)} · ${short(v.members[i].station)}</span><strong class="v"><span style="color:${colors[i]}">${fmt.brl(u?.revenue || 0)}</span></strong><span class="s">${
            (u ? `${fmt.int(u.valid)} recarga(s) · ${fmt.kwh(u.energy)} · ocupação ${fmt.pct1(u.occupancy)}${u.lastStart ? ` · última às ${hhmm(u.lastStart)}` : ""}${u.failures ? ` · <span style="color:var(--uby-red)">${u.failures} falha(s)</span>` : ""}` : "sem recarga no dia")
              + (v.projection?.members?.[i] ? `<br><strong>Projeção do mês: ${fmt.brl(v.projection.members[i].revenue)}</strong>` : "")}</span>${
            u ? dd(u.revenue, u.prevRevenue) : ""}</article>`).join("") : kpi("Recargas do dia", fmt.int(tot("valid")), fmt.kwh(tot("energy")), dd(tot("valid"), tot("prevValid")))}
        </div>
        <div class="dt-card dt-total" style="margin-top:14px"><div style="display:flex;justify-content:space-between;gap:8px;flex-wrap:wrap"><strong>${esc(v.place.label)} · hora a hora${v.members.length > 1 ? ` · ${v.members.map(m => esc(m.kind)).join(" + ")}` : ""} ${fmt.brl(tot("revenue"))} · ${fmt.int(tot("valid"))} recarga(s) · ${fmt.kwh(tot("energy"))}</strong>
          <small class="dt-legend"><i class="dt-lg-rev"></i>Faturamento somado <i class="dt-lg-occ"></i>Em uso na hora</small></div>
          ${wave(joined, Math.max(...joined.map(h => h.revenue), 0), nowHour, 120)}</div>
        ${v.members.length > 1 ? `<div class="grid g${Math.max(Math.min(units.length, 4), 1)}" style="margin-top:12px">${units.map((u, i) => `<div class="dt-card ${u && u.sessions ? "" : "dt-idle"}">
          <div style="display:flex;justify-content:space-between;gap:8px"><strong><span style="color:${colors[i]}">●</span> ${UBY.unitLink(v.members[i].workId, v.members[i].station, `${esc(v.members[i].kind)} · ${short(v.members[i].station)}`)}</strong><strong style="color:${colors[i]}">${fmt.brl(u?.revenue || 0)}</strong></div>
          ${wave(u?.hourly || Array.from({ length: 24 }, () => ({ revenue: 0, energy: 0, use: 0 })), scale, nowHour, 64)}
          <small>${u ? `${fmt.int(u.valid)} recarga(s) · ${fmt.kwh(u.energy)}${u.lastStart ? ` · última às ${hhmm(u.lastStart)}` : ""}` : "sem recarga no dia"}</small></div>`).join("")}</div>` : ""}
      </section>`;
  }

  function render(target, params) {
    // Link direto para um local: #/locais/<chave> (vem da página do carregador).
    if (params && params[0] && params[0] !== ui.fromLink) { ui.fromLink = params[0]; if (UBY.data("places").some(p => p.key === params[0])) ui.place = params[0]; }
    if (!ui.place) ui.place = (UBY.data("places").find(p => /aurora/i.test(p.label)) || {}).key || "";
    const v = UBY.data("placeView", ui.place, monthArg());
    if (!v.place) {
      target.innerHTML = `<div class="hero"><div><p class="eyebrow">Rede de recargas</p><h1>Painel por local</h1></div></div><div class="note">Nenhum local com operação própria UBY neste período. Veja cada ponto em <a href="#/unidades">Unidades e carregadores</a>.</div>`;
      return;
    }
    ui.place = v.place.key;
    const colors = INLINE();
    const multi = v.members.length > 1, kinds = v.members.map(m => esc(m.kind)).join(" + ");
    const kw = UBY.data("revenuePerKw", monthArg());
    const pk = v.perKw || { members: [], total: {}, monthly: {} };
    const health = v.health || v.members.map(() => ({ attempts: 0, failures: 0, rate: 0 }));
    const cols = [...v.members.map((m, i) => ({ i, perKw: pk.members[i]?.perKw, head: `<span style="color:${colors[i]}">●</span> ${UBY.unitLink(m.workId, m.station, esc(m.kind || m.station))}<small>${short(m.station)} · ${UBY.stationLink(m.workId, m.station, "custos")}</small>`, ops: m.ops, fin: m.fin, clients: m.clients, health: health[i] })),
      ...(multi ? [{ head: `<strong>Juntos</strong><small>${esc(v.place.label)}</small>`, ops: v.total.ops, fin: v.total.fin, clients: v.total.ops.clients, total: true, perKw: pk.total.perKw,
        health: (() => { const a = health.reduce((s, h) => s + h.attempts, 0), fl = health.reduce((s, h) => s + h.failures, 0); return { attempts: a, failures: fl, rate: pctOf(fl, a) }; })() }] : [])];
    const t = v.total, o = t.ops, f = t.fin, cmp = v.compare, pj = v.projection;
    const line = (label, fn) => `<tr><td>${label}</td>${cols.map(c => `<td class="num"${c.total ? ' style="font-weight:800"' : ""}>${fn(c)}</td>`).join("")}</tr>`;
    const group = label => `<tr><th colspan="${cols.length + 1}" style="position:static">${label}</th></tr>`;
    const otherCosts = c => c.fin.localExtraCosts + c.fin.taxes + c.fin.ubyRoyalty;
    const dd = (a, b) => cmp ? UBY.delta(a, b, { hasBase: true, label: `vs ${cmp.label}` }) : "";
    const cmpOf = (c, k) => c.total ? cmp[k] : cmp.perMember[c.i][k];

    // Para onde vai o faturamento dos dois juntos.
    const fc = FLOW();
    const flow = [
      { label: "Área (local)", value: f.areaParticipation, color: fc[0] },
      { label: "Gestão P3", value: f.management, color: fc[1] },
      { label: "App / plataforma", value: f.platform, color: fc[2] },
      { label: "Energia", value: f.energyCost, color: fc[3] },
      { label: `Custos exclusivos${(f.dedicatedLabels || []).length ? ` (${f.dedicatedLabels.join(", ")})` : ""}`, value: f.matrizDedicatedCost || 0, color: fc[6 % fc.length] },
      { label: "Matriz (rateio), outros custos e impostos", value: f.matrizCost - (f.matrizDedicatedCost || 0) + f.localExtraCosts + f.taxes + f.ubyRoyalty, color: fc[4] },
      { label: "Resultado", value: Math.max(f.operationNet, 0), color: fc[5] }
    ];
    const c = v.clients;
    const bestDay = (v.daily || []).slice().sort((a, b) => b.revenue - a.revenue)[0];
    const hourTot = v.hourly.map(h => h.members.reduce((s, x) => s + x.sessions, 0)), hourMax = Math.max(...hourTot);
    const weekBest = v.weekday.slice().sort((a, b) => b.members.reduce((s, x) => s + x.revenue, 0) - a.members.reduce((s, x) => s + x.revenue, 0))[0];

    target.innerHTML = `
      <div class="hero"><div><p class="eyebrow">Rede de recargas · ${esc(v.label)}</p><h1>${esc(v.place.label)}${multi ? ` · ${kinds}` : ""}</h1>
        <p class="lead">${multi ? "Carregadores no mesmo local, que se complementam: cada um individualmente e juntos" : `Painel do local (${kinds || "carregador"})`}, com as mesmas contas das outras telas.</p></div>
        <div class="callout"><strong>${v.live ? "Mês em andamento" : "Só leitura"}</strong><small>${v.live && pj ? `${fmt.n1(pj.elapsedDays)} de ${pj.days} dias. No ritmo atual o mês fecha em ${fmt.brl(pj.revenue)} e ${fmt.int(pj.sessions)} recargas.` : "Os números de cada carregador continuam iguais em todas as outras telas."} Clique no nome de um carregador para abrir a página dele; "custos ↗" abre o centro de custos.</small></div></div>
      ${v.places.length > 1 ? `<div class="toolbar"><div class="seg" id="placeTabs" style="flex-wrap:wrap">${v.places.map(p => `<button data-place="${esc(p.key)}" class="${p.key === v.place.key ? "on" : ""}">${esc(p.label)} (${p.members.map(m => esc(m.kind)).join(" + ")})</button>`).join("")}</div></div>` : ""}


      <section class="section"><div class="section-head"><div><p class="kicker">${esc(v.place.label)} · juntos</p><h2>${multi ? `${kinds} no mesmo local` : esc(v.place.label)}</h2>${cmp ? `<p>Setas: comparação com ${esc(cmp.label)}${v.live ? " (mesmos dias do mês anterior)" : ""}.</p>` : ""}</div>
          <div class="meta">${fmt.int(o.power)} kW instalados<br>${v.monthKey ? esc(v.label) : `acumulado de ${v.months.length} mês(es)`}</div></div>
        <div class="grid g6">
          ${kpi("Faturamento", fmt.brl(f.totalRevenue), pj ? `projeção do mês ${fmt.brl(pj.revenue)}${multi && pj.members ? ` (${v.members.map((m, i) => `${esc(m.kind)} ${fmt.brl(pj.members[i].revenue)}`).join(" + ")})` : ""}` : `${fmt.brl(o.revenuePerKwh)}/kWh médio`, dd(o.revenue, cmp?.revenue), "lead")}
          ${kpi("Ocupação", fmt.pct1(o.occupancy), multi ? "energia ÷ capacidade dos carregadores" : "energia ÷ capacidade", "", "lead")}
          ${kpi("Faturamento por kW", perKwFmt(pk.total.perKw), `por mês · rede ${perKwFmt(kw.network.perKw)}`, "", (pk.total.perKw || 0) >= (kw.network.perKw || 0) ? "" : "warn")}
          ${kpi("Recargas", fmt.int(o.sessions), `${fmt.kwh0(o.energy)} entregues`, dd(o.sessions, cmp?.sessions))}
          ${kpi("Clientes", fmt.int(o.clients), `${fmt.int(c.newCount)} novo(s) no local${multi ? ` · ${fmt.int(t.sharedClients)} usaram mais de um` : ""}`, dd(o.clients, cmp?.clients))}
          ${kpi("Resultado", signed(f.operationNet), `margem ${fmt.pct1(pctOf(f.operationNet, f.totalRevenue))}`, "", f.operationNet >= 0 ? "" : "bad")}
        </div>
      </section>

      ${todayStrip(v)}

      <div class="split" style="margin-bottom:18px">
        ${multi ? `<section class="section"><div class="section-head"><div><p class="kicker">Complementares</p><h2>Quanto cada um responde</h2><p>Participação de cada carregador no período.</p></div></div>
          ${shareRow("Faturamento", v.members.map(m => m.fin.totalRevenue), fmt.brl, colors)}
          ${shareRow("Energia entregue", v.members.map(m => m.ops.energy), fmt.kwh0, colors)}
          ${shareRow("Recargas", v.members.map(m => m.ops.sessions), fmt.int, colors)}
          ${shareRow("Clientes", v.members.map(m => m.clients), fmt.int, colors)}
          ${shareRow("Potência instalada", v.members.map(m => m.ops.power), x => `${fmt.int(x)} kW`, colors)}
        </section>` : `<section class="section"><div class="section-head"><div><p class="kicker">Mês a mês</p><h2>Faturamento por kW instalado</h2><p>R$/kW de cada mês de operação; a linha tracejada é a rede no período escolhido.</p></div></div>
          <div class="chart-box"><canvas id="chPlaceKw"></canvas></div></section>`}
        <section class="section"><div class="section-head"><div><p class="kicker">Destino</p><h2>Para onde vai o faturamento</h2><p>${fmt.brl(f.totalRevenue)}${multi ? " dos carregadores juntos" : ""} no período.</p></div></div>
          ${stackBar(flow, flow.reduce((s, x) => s + x.value, 0))}
          <div class="list" style="margin-top:12px">${flow.filter(x => x.value > 0 || x.label === "Resultado").map(x => `<div class="list-row"><span><span style="color:${x.color}">■</span> ${esc(x.label)}</span><span><strong>${fmt.brl(x.value)}</strong> <small>${fmt.pct1(pctOf(x.value, f.totalRevenue))}</small></span></div>`).join("")}
            ${f.operationNet < 0 ? `<div class="list-row"><span style="color:var(--uby-red)">Prejuízo do período</span><strong>${signed(f.operationNet)}</strong></div>` : ""}</div>
        </section>
      </div>

      ${(v.daily || []).length ? `<section class="section"><div class="section-head"><div><p class="kicker">Dia a dia · ${esc(v.label)}</p><h2>${multi ? "Faturamento de cada carregador e ocupação juntos" : "Faturamento e ocupação"}</h2><p>${multi ? "Curvas: faturamento do dia de cada carregador. Tracejado: ocupação dos carregadores juntos (energia ÷ capacidade no horário de cada um)." : "Curva: faturamento do dia. Tracejado: ocupação (energia ÷ capacidade no horário do carregador)."}</p></div>
          <div class="meta">melhor dia ${bestDay && bestDay.revenue ? `${String(bestDay.day).padStart(2, "0")} · ${fmt.brl(bestDay.revenue)}` : "—"}<br>média ${fmt.brl(v.daily.reduce((s, d) => s + d.revenue, 0) / Math.max(v.daily.length, 1))}/dia</div></div>
        <div class="chart-box" style="height:280px"><canvas id="chPlaceDaily"></canvas></div></section>` : ""}

      <div class="split" style="margin-bottom:18px">
        <section class="section"><div class="section-head"><div><p class="kicker">Horários</p><h2>Recargas por hora de início</h2><p>Quando cada carregador é procurado no período.</p></div>
            <div class="meta">${hourMax ? `pico às ${hourTot.indexOf(hourMax)}h` : ""}</div></div>
          <div class="chart-box"><canvas id="chPlaceHour"></canvas></div></section>
        <section class="section"><div class="section-head"><div><p class="kicker">Semana</p><h2>Faturamento por dia da semana</h2><p>Soma do período; passe o mouse para ver as recargas.</p></div>
            <div class="meta">${weekBest && weekBest.members.some(x => x.revenue) ? `mais forte: ${esc(weekBest.label)}` : ""}</div></div>
          <div class="chart-box"><canvas id="chPlaceWeek"></canvas></div></section>
      </div>

      <section class="section"><div class="section-head"><div><p class="kicker">Evolução</p><h2>${multi ? "Faturamento de cada um e resultado juntos" : "Faturamento e resultado"}</h2></div></div>
          <div class="chart-box" style="height:280px"><canvas id="chPlace"></canvas></div></section>

      <section class="section"><div class="section-head"><div><p class="kicker">Lado a lado</p><h2>${multi ? "Cada carregador e os dois juntos" : "Operação e resultado"}</h2><p>Operação e resultado no período, linha a linha.</p></div></div><div class="table-wrap"><table class="place-cmp${multi ? " multi" : ""}">
          <thead><tr><th></th>${cols.map(c2 => `<th class="num">${c2.head}</th>`).join("")}</tr></thead><tbody>
          ${group("Operação")}
          ${line("Ocupação", c2 => fmt.pct1(c2.ops.occupancy))}
          ${line("Recargas", c2 => fmt.int(c2.ops.sessions))}
          ${line("Recargas por dia", c2 => fmt.n1(c2.ops.perDay || 0))}
          ${cmp ? line(`<small>Recargas em ${esc(cmp.label)}</small>`, c2 => `<small>${fmt.int(cmpOf(c2, "sessions"))}</small>`) : ""}
          ${line("Clientes", c2 => fmt.int(c2.clients))}
          ${line("Energia entregue", c2 => fmt.kwh0(c2.ops.energy))}
          ${line("Energia por recarga", c2 => `${fmt.n1(c2.ops.avgKwh)} kWh`)}
          ${line("Tempo médio", c2 => esc(c2.ops.avgDuration || "—"))}
          ${line("Ticket médio", c2 => fmt.brl(c2.ops.avgTicket))}
          ${line("Preço médio", c2 => perKwh(c2.ops.revenuePerKwh))}
          ${line("Faturamento por kW instalado <small>por mês</small>", c2 => perKwFmt(c2.perKw))}
          ${line("Potência", c2 => `${fmt.int(c2.ops.power)} kW`)}
          ${line("Tentativas com falha", c2 => `${fmt.int(c2.health.failures)} <small>${fmt.pct1(c2.health.rate)}</small>`)}
          ${line("Participação no faturamento", c2 => fmt.pct1(pctOf(c2.fin.totalRevenue, f.totalRevenue)))}
          ${group("Resultado")}
          ${line("Faturamento", c2 => fmt.brl(c2.fin.totalRevenue))}
          ${cmp ? line(`<small>Faturamento em ${esc(cmp.label)}</small>`, c2 => `<small>${fmt.brl(cmpOf(c2, "revenue"))}</small>`) : ""}
          ${pj?.members ? line("<strong>Projeção do mês</strong> <small>no ritmo atual</small>", c2 => fmt.brl(c2.total ? pj.revenue : pj.members[c2.i].revenue)) : ""}
          ${line("Energia", c2 => fmt.brl(c2.fin.energyCost))}
          ${line("Gestão P3", c2 => fmt.brl(c2.fin.management))}
          ${line("App / plataforma", c2 => fmt.brl(c2.fin.platform))}
          ${line("Repasse da área", c2 => fmt.brl(c2.fin.areaParticipation))}
          ${line(`Custos exclusivos${(f.dedicatedLabels || []).length ? `<small>${esc(f.dedicatedLabels.join(" · "))}</small>` : ""}`, c2 => fmt.brl(c2.fin.matrizDedicatedCost || 0))}
          ${line("Matriz (rateio)", c2 => fmt.brl(c2.fin.matrizCost - (c2.fin.matrizDedicatedCost || 0)))}
          ${line("Outros custos e impostos", c2 => fmt.brl(otherCosts(c2)))}
          ${line("<strong>Custo total</strong>", c2 => fmt.brl(c2.fin.totalOperatingCost))}
          ${line("Custo por kWh", c2 => perKwh(c2.fin.energy > 0 ? c2.fin.totalOperatingCost / c2.fin.energy : null))}
          ${line("<strong>Resultado</strong>", c2 => signed(c2.fin.operationNet))}
          ${line("Margem", c2 => fmt.pct1(pctOf(c2.fin.operationNet, c2.fin.totalRevenue)))}
          ${line("Investimento", c2 => c2.fin.investment ? fmt.brl(c2.fin.investment) : "—")}
          ${line("% do investido", c2 => c2.fin.investment ? fmt.pct(pctOf(c2.fin.operationNet, c2.fin.investment)) : "—")}
          </tbody></table></div></section>

      <section class="section"><div class="section-head"><div><p class="kicker">Clientes do local · ${esc(v.label)}</p><h2>Quem carrega no ${esc(v.place.label)}</h2><p>Recargas válidas em cada carregador. ${c.idle > 0 ? "R$/kWh acima da média do local fica destacado: costuma ser ociosidade cobrada (carro parado depois de carregar)." : ""} "Novo" = primeira recarga no local neste período.</p></div>
          <div class="meta"><a href="#/clientes/ranking">Ranking completo →</a>${multi ? "" : `<br><a href="${UBY.unitHref(v.members[0].workId, v.members[0].station)}">Página do carregador →</a>`}</div></div>
        <div class="grid g6" style="margin-bottom:12px">
          ${kpi("Clientes no período", fmt.int(c.total), `${fmt.int(c.recurring)} voltaram mais de uma vez`, "", "lead")}
          ${kpi("R$/kWh médio do local", perKwh(c.perKwh), "faturamento ÷ energia de todos os clientes")}
          ${c.idle > 0 ? kpi("Ociosidade cobrada", fmt.brl(c.idle), `${fmt.int(c.idleClients)} cliente(s) pagaram`, "", "warn") : kpi("Recorrentes", fmt.pct1(pctOf(c.recurring, c.total)), "dos clientes voltaram")}
          ${kpi("Novos no local", fmt.int(c.newCount), "primeira recarga aqui")}
          ${multi ? kpi("Usaram mais de um", fmt.int(c.both), "complementaridade") : kpi("Faturamento por cliente", fmt.brl(c.total ? f.totalRevenue / c.total : 0), "no período")}
          ${kpi("Peso dos 5 maiores", fmt.pct1(c.top5Share), "do faturamento do local")}
        </div>
        <div class="table-wrap" style="max-height:520px"><table><thead><tr><th>#</th><th>Cliente</th>${v.members.map((m, i) => `<th class="num"><span style="color:${colors[i]}">●</span> ${esc(m.kind)}</th>`).join("")}<th class="num">Recargas</th><th class="num">Energia</th><th class="num">kWh/recarga</th><th class="num">Tempo médio</th><th class="num">R$/kWh</th>${c.idle > 0 ? '<th class="num">Ociosidade</th>' : ""}<th class="num">Faturamento</th><th>Última</th></tr></thead>
          <tbody>${c.list.map((x, i) => `<tr><td>${i + 1}</td><td><strong>${whoLink(x)}</strong> ${x.isNew ? '<span class="badge ok">novo</span>' : ""}${x.both ? ` <span class="badge neutral">${kinds}</span>` : ""}</td>
            ${x.per.map(n => `<td class="num">${n || "—"}</td>`).join("")}<td class="num"><strong>${fmt.int(x.sessions)}</strong></td><td class="num">${fmt.kwh(x.energy)}</td>
            <td class="num">${x.sessions ? `${fmt.n1(x.energy / x.sessions)} kWh` : "—"}</td><td class="num">${hm(x.avgHours)}</td>
            <td class="num"${x.perKwh > c.perKwh * 1.15 ? ' style="color:var(--uby-amber);font-weight:800" title="Acima da média do local: pode ser ociosidade"' : ""}>${x.energy > 0 ? fmt.brl(x.perKwh) : "—"}</td>
            ${c.idle > 0 ? `<td class="num">${x.idle > 0 ? `<strong style="color:var(--uby-amber)">${fmt.brl(x.idle)}</strong><small>${fmt.int(x.idleCount)}×</small>` : "—"}</td>` : ""}
            <td class="num"><strong>${fmt.brl(x.revenue)}</strong></td><td>${fmt.dt(x.last)}</td></tr>`).join("") || `<tr><td colspan="${v.members.length + (c.idle > 0 ? 10 : 9)}" class="empty">Sem clientes no período.</td></tr>`}</tbody></table></div>
        ${c.total > c.list.length ? `<p class="meta" style="margin-top:8px">Mostrando os ${c.list.length} maiores de ${c.total}.</p>` : ""}
      </section>

      <section class="section"><div class="section-head"><div><p class="kicker">Mês a mês</p><h2>${esc(v.place.label)}${multi ? " juntos" : ""}</h2><p>${multi ? "Clientes contados uma vez só quando usaram mais de um carregador no mês. " : ""}R$/kW: faturamento do mês ÷ kW instalados naquele mês.</p></div></div>
        <div class="table-wrap"><table><thead><tr><th>Competência</th>${multi ? v.members.map(m => `<th class="num">Faturamento ${UBY.unitLink(m.workId, m.station, esc(m.kind))}</th>`).join("") : ""}<th class="num">Faturamento${multi ? " juntos" : ""}</th><th class="num">R$/kW</th><th class="num">Recargas</th><th class="num">Clientes</th><th class="num">Energia</th><th class="num">Resultado</th><th class="num">Margem</th></tr></thead>
          <tbody>${v.monthly.slice().reverse().map(m => `<tr${m.key === v.monthKey ? ' style="background:var(--uby-green-soft)"' : ""}><td><strong>${esc(m.label)}</strong></td>
            ${multi ? m.members.map(x => `<td class="num">${fmt.brl(x.revenue)}<small>${fmt.int(x.sessions)} recargas</small></td>`).join("") : ""}
            <td class="num"><strong>${fmt.brl(m.revenue)}</strong></td><td class="num">${perKwFmt(pk.monthly[m.key])}</td><td class="num">${fmt.int(m.sessions)}</td><td class="num">${fmt.int(m.clients)}</td><td class="num">${fmt.kwh0(m.energy)}</td>
            <td class="num">${signed(m.result)}</td><td class="num">${fmt.pct1(pctOf(m.result, m.revenue))}</td></tr>`).join("") || `<tr><td colspan="${(multi ? v.members.length : 0) + 8}" class="empty">Sem recargas.</td></tr>`}</tbody></table></div>
      </section>`;

    target.querySelectorAll("#placeTabs button").forEach(b => b.onclick = () => { ui.place = b.dataset.place; ui.fromLink = b.dataset.place; const h = `#/locais/${encodeURIComponent(ui.place)}`; if (location.hash === h) render(target); else UBY.go(h); });
    const day = UBY.data("dayTracking", ui.day || "").day || {};
    const goDay = k => { ui.day = k || ""; render(target); };
    target.querySelector("#plDayPrev")?.addEventListener("click", () => goDay(day.prevKey));
    target.querySelector("#plDayNext")?.addEventListener("click", () => goDay(day.nextKey));
    target.querySelector("#plDay")?.addEventListener("change", e => { if (/^\d{4}-\d{2}-\d{2}$/.test(e.target.value)) goDay(e.target.value); });
    target.querySelector("#plDayToday")?.addEventListener("click", () => goDay(""));
    const base = UBY.baseChartOptions();
    const lineOpts = (extra = {}) => ({ ...base, ...extra, scales: { ...(base.scales || {}), y: { ...(base.scales?.y || {}), beginAtZero: true }, ...(extra.scales || {}) } });
    UBY.chart("chPlace", { type: "line", data: { labels: v.monthly.map(m => m.label), datasets: [
      ...v.members.map((m, i) => curve(`Faturamento ${m.kind}`, v.monthly.map(x => x.members[i].revenue), CHART[i % CHART.length], { pointRadius: 3 })),
      ...(multi ? [curve(`Faturamento ${kinds}`, v.monthly.map(x => x.revenue), "#77637d", { fill: false, borderWidth: 3, pointRadius: 3 })] : []),
      curve(multi ? "Resultado juntos" : "Resultado", v.monthly.map(x => x.result), "#b98527", { fill: false, borderDash: [5, 4], pointRadius: 3 })
    ] }, options: lineOpts() });
    if ((v.daily || []).length) UBY.chart("chPlaceDaily", { type: "line", data: { labels: v.daily.map(d => String(d.day).padStart(2, "0")), datasets: [
      ...v.members.map((m, i) => curve(`Faturamento ${m.kind}`, v.daily.map(d => d.members[i].revenue), CHART[i % CHART.length], { yAxisID: "y", sessions: v.daily.map(d => d.members[i].sessions) })),
      ...(multi ? [curve(`Faturamento ${kinds}`, v.daily.map(d => Math.round(d.revenue * 100) / 100), "#77637d", { yAxisID: "y", fill: false, borderWidth: 3, sessions: v.daily.map(d => d.sessions) })] : []),
      curve(multi ? "Ocupação juntos (%)" : "Ocupação (%)", v.daily.map(d => Math.round(d.occ * 10) / 10), "#b98527", { yAxisID: "y1", fill: false, borderDash: [4, 3], borderWidth: 1.6 })
    ] }, options: lineOpts({ plugins: { ...(base.plugins || {}), tooltip: { ...(base.plugins?.tooltip || {}), callbacks: { label: ctx => ctx.dataset.sessions ? `${ctx.dataset.label}: ${fmt.brl(ctx.parsed.y)} · ${fmt.int(ctx.dataset.sessions[ctx.dataIndex] || 0)} recarga(s)` : `${ctx.dataset.label}: ${fmt.pct1(ctx.parsed.y)}` } } }, scales: { y1: { position: "right", beginAtZero: true, grid: { display: false }, border: { display: false }, ticks: { callback: x => `${x}%`, font: { size: 10 } } } } }) });
    if (!multi) UBY.chart("chPlaceKw", { type: "line", data: { labels: v.monthly.map(m => m.label), datasets: [
      curve("R$/kW no mês", v.monthly.map(m => pk.monthly[m.key] == null ? null : Math.round(pk.monthly[m.key] * 100) / 100), CHART[0], { pointRadius: 3 }),
      curve(`Rede · ${kw.label}`, v.monthly.map(() => kw.network.perKw == null ? null : Math.round(kw.network.perKw * 100) / 100), "#b98527", { fill: false, borderDash: [5, 4], pointRadius: 0 })
    ] }, options: lineOpts() });
    UBY.chart("chPlaceHour", { type: "line", data: { labels: v.hourly.map(h => `${h.hour}h`), datasets:
      [...v.members.map((m, i) => curve(m.kind, v.hourly.map(h => h.members[i].sessions), CHART[i % CHART.length])),
        ...(multi ? [curve(kinds, v.hourly.map(h => h.members.reduce((s, x) => s + x.sessions, 0)), "#77637d", { fill: false, borderWidth: 3 })] : [])] },
      options: lineOpts({ scales: { y: { ...(base.scales?.y || {}), beginAtZero: true, ticks: { ...(base.scales?.y?.ticks || {}), precision: 0 } } } }) });
    UBY.chart("chPlaceWeek", { type: "line", data: { labels: v.weekday.map(w => w.label), datasets:
      [...v.members.map((m, i) => curve(m.kind, v.weekday.map(w => Math.round(w.members[i].revenue * 100) / 100), CHART[i % CHART.length], { sessions: v.weekday.map(w => w.members[i].sessions), pointRadius: 3 })),
        ...(multi ? [curve(kinds, v.weekday.map(w => Math.round(w.members.reduce((s, x) => s + x.revenue, 0) * 100) / 100), "#77637d", { sessions: v.weekday.map(w => w.members.reduce((s, x) => s + x.sessions, 0)), fill: false, borderWidth: 3, pointRadius: 3 })] : [])] },
      options: lineOpts({ plugins: { ...(base.plugins || {}), tooltip: { ...(base.plugins?.tooltip || {}), callbacks: { label: ctx => `${ctx.dataset.label}: ${fmt.brl(ctx.parsed.y)} · ${ctx.dataset.sessions[ctx.dataIndex]} recarga(s)` } } } }) });
  }

  UBY.register("locais", { render });
})();
