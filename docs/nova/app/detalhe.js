/* UBY RECHARGE — cena da tela de cada carregador, no mesmo nível da inicial.
   Só desenha: todos os números chegam prontos do motor (UBY.data) pela tela views/unidades.js.
   - Relevo verde = faturamento por dia (por mês, no acumulado); relevo apagado = mês anterior, na mesma escala.
   - Ponto vermelho = dia com falha. Nível do carregador = ocupação do período. */
(function () {
  "use strict";
  const { fmt, esc, kpi, delta } = UBY;
  const C = window.UBY_CENA;
  const num = v => Number(v) || 0;
  const nowKey = () => { const t = new Date(); return `${t.getFullYear()}-${String(t.getMonth() + 1).padStart(2, "0")}`; };
  const monthName = x => x.key === nowKey() ? `${x.label}, até agora` : x.label;
  const schedule = s => String(s || "disponibilidade padrão").replace("Dom, Seg, Ter, Qua, Qui, Sex, Sab - ", "todos os dias, ");

  // Colunas do relevo: um mês só = dias do calendário; acumulado = meses.
  function columns(o) {
    if (!o.month) return { unit: "mês", until: o.d.monthly.length, rows: o.d.monthly.map(x => ({ name: monthName(x), short: x.label, mark: monthName(x), data: x })), before: null };
    const [y, mo] = o.month.split("-").map(Number), total = new Date(y, mo, 0).getDate(), now = new Date();
    const live = now.getFullYear() === y && now.getMonth() === mo - 1;
    const byDay = list => { const map = new Map((list || []).map(x => [num(x.key?.slice(8, 10)), x])); return i => map.get(i + 1) || null; };
    const cur = byDay(o.d.days), prev = o.beforeDays?.length ? byDay(o.beforeDays) : null;
    return { unit: "dia", live, until: live ? now.getDate() - 1 + Math.max(.05, (now.getHours() + now.getMinutes() / 60) / 24) : total,
      rows: Array.from({ length: total }, (_, i) => ({ name: `Dia ${i + 1}`, short: String(i + 1), data: cur(i) })),
      before: prev ? Array.from({ length: total }, (_, i) => prev(i)) : null };
  }

  function scene(o) {
    const { d, k, m } = o, col = columns(o), n = col.rows.length;
    const rev = col.rows.map(x => num(x.data?.revenue)), old = (col.before || []).map(x => num(x?.revenue));
    const max = Math.max(...rev, ...old, 0), { W, H, TOP, BASE } = C;
    const cur = n ? C.line(rev, max, col.until, n) : null, was = old.length ? C.line(old, max, n, n) : null;
    const best = rev.reduce((b, v, i) => v > rev[b] ? i : b, 0);
    const live = col.live && col.until < n, lastCol = Math.ceil(col.until) - 1;
    const px = i => (live && i === lastCol ? col.until : i + .5) / n * 100, py = v => (BASE - (max > 0 ? v / max : 0) * (BASE - TOP)) / H * 100;
    const marks = n <= 12 ? col.rows.map((x, i) => [i, x.mark || x.short]) : [1, 5, 10, 15, 20, 25, n].map(v => [v - 1, String(v)]);
    const has = !!k?.comparison?.hasPrevious, dd = (a, b, inverse) => k ? delta(a, b, { hasBase: has, inverse, label: "" }) : "";
    const cmp = k?.comparison?.label || "", occ = num(k ? k.occupancy : d.occupancy), on = num(m.sessions) > 0;
    const last = o.info?.lastDate ? `última recarga em ${fmt.date(o.info.lastDate)}` : "";
    const many = window.UBY_ARTE.unidades(d.equip), units = d.units;
    o.col = col;
    return `<section class="cena cena-noite det"><div class="det-corpo ${many > 1 ? (!d.equip.dc && many < 3 ? "par" : "fila") : ""}"><div class="det-esq">
      <div class="cena-top"><div class="cena-lead"><h1>${esc(d.station)}</h1><p class="cena-when">${o.badge} ${d.power ? `${fmt.int(d.power)} kW, ` : ""}${esc(schedule(d.schedule))} <a href="${o.editHref}">editar</a></p>
        <strong class="cena-num v" data-count>${fmt.brl(m.revenue)}</strong>${k ? delta(k.revenue, k.prev.revenue, { hasBase: has, label: cmp }) : ""}
        <p class="det-per">${esc(o.periodLabel)}${last ? `, ${last}` : ""}</p>${(d.moves || []).map(v => `<p class="det-per det-troca">Em ${fmt.date(v.at)}, 1 carregador ${v.came ? "veio de" : "foi para"} ${esc(v.other)}.</p>`).join("")}</div></div>
      <div class="cena-land" tabindex="0" role="img" aria-label="Faturamento por ${col.unit}. ${rev[best] > 0 ? `Melhor: ${esc(col.rows[best].name)}, com ${esc(fmt.brl(rev[best]))}.` : "Sem faturamento no período."}">
        <svg viewBox="0 0 ${W} ${H}" preserveAspectRatio="none" aria-hidden="true"><defs><linearGradient id="detR" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#00FF85" stop-opacity=".6"/><stop offset=".55" stop-color="#00C49A" stop-opacity=".25"/><stop offset="1" stop-color="#0A1628" stop-opacity=".1"/></linearGradient></defs>
          ${was ? `<path class="cn-prev" style="stroke:none" d="${was.d} L${W},${BASE} L0,${BASE}Z"/><path class="cn-prev" style="fill:none" d="${was.d}"/>` : ""}
          ${cur ? `<g class="cn-rise"><path style="fill:url(#detR)" d="${cur.d} L${cur.end},${BASE} L0,${BASE}Z"/><path class="cn-rev" d="${cur.d}"/></g>` : ""}</svg>
        ${col.rows.map((x, i) => num(x.data?.failures) ? `<i class="det-falha" style="left:${px(i).toFixed(2)}%;top:${py(rev[i]).toFixed(1)}%"></i>` : "").join("")}
        ${live ? `<i class="cn-now" style="left:${(col.until / n * 100).toFixed(2)}%;--y:${(cur.y / H * 100).toFixed(1)}%"></i>` : ""}
        ${rev[best] > 0 && n > 1 ? `<span class="cn-peak ${px(best) > 82 ? "esq" : px(best) < 12 ? "dir" : ""}" style="left:${px(best).toFixed(2)}%;top:${py(rev[best]).toFixed(1)}%">${col.unit === "dia" ? `melhor dia: ${col.rows[best].short}` : `melhor mês: ${esc(col.rows[best].short)}`}</span>` : ""}
        <span class="cn-tip" hidden></span></div>
      <div class="det-eixo" aria-hidden="true">${marks.map(([i, l]) => `<span style="left:${((i + .5) / n * 100).toFixed(2)}%">${esc(l)}</span>`).join("")}</div>
      </div>
      <aside class="det-dir"><div class="det-ctl cena-ctl">${o.pick}</div>${window.UBY_AO_VIVO?.detalhe(d.workId, d.station) || ""}<div class="det-arte" data-av="arte" data-av-work="${esc(d.workId)}" data-av-station="${esc(d.station)}" tabindex="0" role="img" aria-label="${esc(d.station)}: ${esc(fmt.pct1(occ))} ocupado, ${esc(fmt.brl(m.revenue))} no período.">${window.UBY_ARTE(o.arte = { kind: o.kind, equip: d.equip, occ: occ / 100, on, units, wide: true })}</div>
        <div class="det-occ"><strong data-count>${fmt.pct1(occ)}</strong><span>ocupado, faixa ${o.band}</span>${k ? `<small>antes ${fmt.pct1(k.prevOccupancy)}</small>` : ""}</div></aside></div>
      <p class="cena-leg"><span><i class="l1"></i>Faturamento por ${col.unit}</span>${was ? `<span><i class="l2"></i>${esc(o.beforeLabel)}</span>` : ""}${col.unit === "dia" ? `<span><i class="det-l3"></i>Dia com falha</span>` : ""}<span><i class="l4"></i>Nível do carregador: ocupação</span></p>
      <div class="cena-chips">
        ${kpi("Recargas", fmt.int(m.sessions), `${fmt.int(m.attempts)} tentativas`, k ? dd(k.sessions, k.prev.count) : "")}
        ${kpi("Energia", fmt.kwh0(m.energy), `${fmt.n1(m.avgKwh)} kWh por recarga`, k ? dd(k.energy, k.prev.energy) : "")}
        ${kpi("Clientes", fmt.int(k ? k.clients : m.clients), k?.clients ? `${fmt.n1(k.sessions / k.clients)} recargas cada` : "", k ? dd(k.clients, k.prev.clients) : "")}
        ${k ? kpi("Projeção do mês", fmt.brl0(k.projection), `${fmt.kwh0(k.projectionEnergy)} no ritmo atual`, dd(k.projection, k.prev.projection)) : ""}
        ${o.kw?.perKw != null ? kpi("Faturamento por kW", fmt.brl0(o.kw.perKw), `por mês${o.kw.network != null ? `, rede ${fmt.brl0(o.kw.network)}` : ""}${o.kw.rank ? `, ${o.kw.rank}º de ${o.kw.of}` : ""}`) : ""}
        ${kpi("Falhas", fmt.int(m.failed), m.attempts ? `${fmt.pct1(m.failed / m.attempts * 100)} das tentativas` : "", k && k.prev.failedCount ? dd(k.failed, k.prev.failedCount, true) : "", m.failed ? "bad" : "")}
      </div></section>`;
  }

  // Segunda linha de números: médias do período, num quadro só, sem repetir a base de comparação em cada um.
  function numbers(k, m, kw) {
    const has = !!k?.comparison?.hasPrevious, dd = (a, b, inverse) => k ? delta(a, b, { hasBase: has, inverse, label: "" }) : "";
    const cell = (l, v, s, x = "") => `<div><span>${l}</span><strong>${v}</strong>${x}<small>${s}</small></div>`;
    const list = k ? [
      cell("Ticket médio", fmt.brl(k.avgTicket), "por recarga", dd(k.avgTicket, k.prev.avgTicket)),
      cell("Preço médio", fmt.brl(k.revPerKwh), "por kWh", dd(k.revPerKwh, k.prev.revenuePerKwh)),
      cell("Tempo médio", fmt.hours(k.avgDuration), "por recarga", dd(k.avgDuration, k.prev.avgDuration)),
      cell("Faturamento por dia", fmt.brl(k.avgRevenueDay), `em ${fmt.int(k.calendarDays)} dias`, dd(k.avgRevenueDay, k.prev.avgRevenueDay)),
      cell("Recargas por dia", fmt.n1(k.avgSessionsDay), `em ${fmt.int(k.calendarDays)} dias`, dd(k.avgSessionsDay, k.prev.avgSessionsDay)),
      k.idleValue > 0 ? cell("Ociosidade cobrada", fmt.brl(k.idleValue), "parado após a recarga", dd(k.idleValue, k.prev.idleValue, true)) : cell("Curtas ou zeradas", fmt.int(m.shortOrZero), "recargas")
    ] : [
      cell("Ticket médio", fmt.brl(m.avgTicket), "por recarga"), cell("Preço médio", fmt.brl(m.revenuePerKwh), "por kWh"), cell("Tempo médio", esc(m.avgDuration), "por recarga"),
      cell("Curtas ou zeradas", fmt.int(m.shortOrZero), "recargas"), ...(m.idleValue > 0 ? [cell("Ociosidade cobrada", fmt.brl(m.idleValue), "parado após a recarga")] : [])
    ];
    return `<section class="section det-nums"><div class="det-cels">${list.join("")}</div>
      ${k ? `<details class="cena-regra"><summary>Como estes números são calculados</summary><p class="source-line">Período: ${fmt.dt(k.window.start)} até ${fmt.dt(k.window.end)}. Comparação: ${esc(k.comparison.label)}. Ocupação = kWh ÷ (potência × horas disponíveis): ${fmt.kwh(k.occEnergy)} ÷ (${fmt.n1(k.occPower)} kW × ${fmt.n1(k.occHours)} h). ${fmt.int(m.valid)} recargas válidas de ${fmt.int(m.attempts)} tentativas; ${fmt.int(m.shortOrZero)} curtas ou zeradas.</p></details>` : ""}</section>`;
  }

  function months(monthly, kw, sel) {
    const list = monthly.slice(-12), max = Math.max(...list.map(x => x.revenue), 1), cur = sel || monthly.at(-1)?.key;
    const perKw = x => kw?.monthly?.[x.key] != null ? fmt.brl0(kw.monthly[x.key]) : "—";
    return `<section class="section"><div class="section-head"><div><h2>Mês a mês</h2><p>Faturamento de cada mês${monthly.length > 12 ? ", últimos 12" : ""}.</p></div></div>
      <ol class="det-meses" style="--n:${list.length}">${list.map(x => `<li class="${x.key === cur ? "on" : ""}"><b>${fmt.brl0(x.revenue)}</b><div><i style="height:${Math.max(x.revenue / max * 100, 2).toFixed(1)}%"></i></div><span>${esc(monthName(x))}</span><small>${fmt.int(x.sessions)} recargas</small></li>`).join("")}</ol>
      <details class="cena-regra"><summary>Ver em tabela</summary><div class="table-wrap"><table><thead><tr><th>Mês</th><th class="num">Faturamento</th>${kw ? '<th class="num">R$/kW</th>' : ""}<th class="num">Recargas</th><th class="num">Energia</th></tr></thead>
        <tbody>${monthly.slice().reverse().map(x => `<tr><td>${esc(x.label)}</td><td class="num">${fmt.brl(x.revenue)}</td>${kw ? `<td class="num">${perKw(x)}</td>` : ""}<td class="num">${fmt.int(x.sessions)}</td><td class="num">${fmt.kwh(x.energy)}</td></tr>`).join("")}</tbody></table></div></details></section>`;
  }

  function connectors(list, kind, equip) {
    if (!list.length || (kind === "ac" && window.UBY_ARTE.unidades(equip) < 2)) return "";
    const total = list.reduce((s, c) => s + num(c.revenue), 0);
    // Um plug por carregador: o nome é só o carregador. Os nomes usados nas planilhas ficam na dica do mouse.
    const single = list.every(c => /^(Carregador \S+( · conector 1)?|Final \d+|[AD]C( \d+)?)$/.test(c.label)), name = c => single ? c.label.replace(" · conector 1", "") : c.label;
    return `<section class="section"><div class="section-head"><div><h2>${single ? "Carregadores" : "Conectores"}</h2><p>Quanto ${single ? "cada carregador" : "cada pistola"} rendeu.</p></div></div><div class="det-cons">${list.map(c => {
      const share = total > 0 ? c.revenue / total * 100 : 0;
      return `<article${(c.names || []).length > 1 ? ` title="Nas planilhas: ${esc(c.names.join(", "))}"` : ""}><header><b>${esc(name(c))}</b><strong>${fmt.brl(c.revenue)}</strong></header><div class="det-pista"><span style="width:${share.toFixed(1)}%"></span></div>
        <p><span>${fmt.pct1(share)} do total</span><span>${fmt.int(c.sessions)} recargas</span><span>${fmt.kwh0(c.energy)}</span>${c.failures ? `<span class="ruim">${fmt.int(c.failures)} ${c.failures === 1 ? "falha" : "falhas"}</span>` : ""}</p>
        ${(c.platforms || []).length > 1 ? `<p>${c.platforms.map(p => `<span>${esc(p.platform)} ${fmt.int(p.sessions)}</span>`).join("")}</p>` : ""}</article>`; }).join("")}</div></section>`;
  }

  // Passar o dedo, o mouse ou as setas lê cada coluna.
  function wire(root, o) {
    const arte = root.querySelector(".det-arte"), { d, k, m } = o;
    if (arte) window.UBY_ARTE.vida(arte, { arte: o.arte, title: UBY.shortStation(d.station), units: d.units, total: { occupancy: num(k ? k.occupancy : d.occupancy), revenue: m.revenue, sessions: m.valid }, many: window.UBY_ARTE.unidades(d.equip) > 1, touch: true });
    const land = root.querySelector(".det .cena-land"), tip = land?.querySelector(".cn-tip"), col = o.col, n = col?.rows.length;
    if (!land || !n) return;
    let at = Math.min(n - 1, Math.max(0, Math.ceil(col.until) - 1));
    const show = i => {
      at = Math.max(0, Math.min(n - 1, i));
      const x = col.rows[at].data, b = col.before?.[at];
      tip.hidden = false; tip.style.left = `${Math.min(Math.max((at + .5) / n * 100, 15), 85)}%`;
      tip.innerHTML = `<b>${esc(col.rows[at].name)}</b><span>${x ? fmt.brl(x.revenue) : at + 1 > Math.ceil(col.until) ? "ainda não chegou" : "sem recarga"}</span><small>${x ? `${fmt.int(x.sessions)} recargas, ${fmt.kwh0(x.energy)}${num(x.failures) ? `<br>${fmt.int(x.failures)} com falha` : ""}` : ""}${b ? `<br>${esc(o.beforeLabel)}: ${fmt.brl(b.revenue)}` : ""}</small>`;
    };
    const hide = () => { tip.hidden = true; };
    const move = e => { const r = land.getBoundingClientRect(); show(Math.floor((e.clientX - r.left) / r.width * n)); };
    land.addEventListener("pointermove", move); land.addEventListener("pointerdown", move);
    land.addEventListener("pointerleave", hide); land.addEventListener("blur", hide);
    land.addEventListener("keydown", e => { if (e.key === "ArrowRight" || e.key === "ArrowLeft") { e.preventDefault(); show(at + (e.key === "ArrowRight" ? 1 : -1)); } else if (e.key === "Escape") hide(); });
  }

  window.UBY_DETALHE = Object.freeze({ scene, numbers, months, connectors, wire });
})();
