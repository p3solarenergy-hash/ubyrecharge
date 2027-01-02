/* UBY RECHARGE — cena viva da tela Comando e trilha do mês.
   Só desenha: todos os números chegam prontos do motor (UBY.data) pelas telas. Nenhuma conta de faturamento aqui.
   - Relevo verde = faturamento da rede hora a hora; relevo apagado atrás = dia anterior, na mesma escala.
   - Totem = carregador; a carga dentro dele é a ocupação do dia. Apagado = sem recarga no dia. */
(function () {
  "use strict";
  const W = 1000, H = 260, TOP = 14, BASE = 258;
  const { fmt, esc } = UBY;
  const hh = h => `${String(h).padStart(2, "0")}h`;

  // Curva monótona: passa por cada hora sem inventar subida ou descida entre elas.
  function smooth(pts) {
    const n = pts.length, s = [], m = [];
    for (let i = 0; i < n - 1; i++) s.push((pts[i + 1][1] - pts[i][1]) / ((pts[i + 1][0] - pts[i][0]) || 1));
    for (let i = 0; i < n; i++) {
      const l = s[i - 1], r = s[i];
      m.push(l === undefined ? r || 0 : r === undefined ? l : l * r <= 0 ? 0 : 2 * l * r / (l + r));
    }
    let p = `M${pts[0][0].toFixed(1)},${pts[0][1].toFixed(1)}`;
    for (let i = 0; i < n - 1; i++) {
      const [x0, y0] = pts[i], [x1, y1] = pts[i + 1], k = (x1 - x0) / 3;
      p += ` C${(x0 + k).toFixed(1)},${(y0 + m[i] * k).toFixed(1)} ${(x1 - k).toFixed(1)},${(y1 - m[i + 1] * k).toFixed(1)} ${x1.toFixed(1)},${y1.toFixed(1)}`;
    }
    return p;
  }
  // until = hora em que a linha para. Hoje ela termina no "agora", com o valor da hora em andamento.
  const line = (values, max, until, n = 24) => {
    const y = v => BASE - (max > 0 ? Math.min(v / max, 1) : 0) * (BASE - TOP), end = until / n * W;
    const at = Math.min(n - 1, Math.ceil(until) - 1), full = until >= n ? n : at;
    const pts = [[0, n === 24 ? BASE : y(values[0] || 0)], ...values.slice(0, full).map((v, i) => [(i + .5) / n * W, y(v)])];
    pts.push([end, full === n ? pts.at(-1)[1] : y(values[at] || 0)]);
    return { d: smooth(pts), end, y: pts.at(-1)[1] };
  };

  // Luz do céu pela hora mostrada: madrugada, amanhecer, dia, entardecer, noite.
  const sky = h => h < 5 ? "noite" : h < 8 ? "amanhecer" : h < 17 ? "dia" : h < 20 ? "entardecer" : "noite";

  // DC: totem de chão, alto. AC: wallbox pequeno de parede, com o cabo enrolado no gancho.
  const ART = {
    dc: `<svg viewBox="0 0 64 112" aria-hidden="true"><path class="ct-cord" d="M47 44c11 2 12 12 10 24s-3 26-11 26"/><rect class="ct-body" x="12" y="6" width="36" height="98" rx="10"/><rect class="ct-well" x="19" y="15" width="22" height="54" rx="6"/><rect class="ct-fill" x="19" y="15" width="22" height="54" rx="6"/><path class="ct-bolt" d="M32 26l-8 16h6l-2 13 9-17h-6l1-12z"/><path class="ct-foot" d="M8 106h44"/></svg>`,
    ac: `<svg viewBox="0 0 64 112" aria-hidden="true"><path class="ct-post" d="M32 72v33"/><path class="ct-foot" d="M22 106h20"/><path class="ct-cord" d="M39 73c0 9 4 20 11 20s9-9 6-15-12-5-12 3 7 11 12 7"/><rect class="ct-body" x="14" y="36" width="36" height="38" rx="11"/><rect class="ct-well" x="21" y="43" width="22" height="24" rx="7"/><rect class="ct-fill" x="21" y="43" width="22" height="24" rx="7"/><path class="ct-bolt" d="M33 46l-6 10h4.500l-1.500 8 7-11h-4.500l.500-7z"/></svg>`
  };
  const totem = u => {
    const occ = Math.max(0, Math.min(100, Number(u.occupancy) || 0)), lit = u.sessions > 0;
    return `<a class="ct ${lit ? "on" : "off"} ${u.kind === "ac" ? "ac" : "dc"}" href="${UBY.unitHref(u.workId, u.station)}" style="--occ:${(occ / 100).toFixed(3)}" aria-label="${esc(u.station)}: ${esc(fmt.brl(u.revenue))} no dia, ocupação ${esc(fmt.pct1(occ))}, ${esc(fmt.int(u.valid))} recargas. Abrir carregador.">
      ${ART[u.kind === "ac" ? "ac" : "dc"]}
      <span class="ct-txt"><b>${esc(UBY.shortStation(u.station))}${u.n > 1 ? ` <i>${u.n} carregadores</i>` : ""}</b><strong>${fmt.brl0(u.revenue)}</strong><small>${fmt.pct1(occ)} ocupado${u.failures ? `, <em>${fmt.int(u.failures)} ${u.failures === 1 ? "falha" : "falhas"}</em>` : ""}</small></span></a>`;
  };

  // Vários equipamentos com o mesmo nome no mesmo ponto viram um totem só (soma; ocupação = energia ÷ capacidade, como na rede).
  function byPlace(units) {
    const map = new Map();
    units.forEach(u => {
      const k = `${u.workId}|${u.station}`, g = map.get(k);
      if (!g) { map.set(k, { ...u, n: 1 }); return; }
      ["revenue", "energy", "sessions", "valid", "failures", "maxKWh"].forEach(f => { g[f] = (Number(g[f]) || 0) + (Number(u[f]) || 0); });
      g.n += 1; g.occupancy = g.maxKWh > 0 ? g.energy / g.maxKWh * 100 : 0;
    });
    return [...map.values()].sort((a, b) => b.revenue - a.revenue);
  }

  /** o: { title, when, revenue, delta, hourly, previous, nowHour, isToday, units, controls, chips } */
  function scene(o) {
    const until = o.isToday ? Math.min(24, Math.max(.05, o.nowHour)) : 24, live = until < 24;
    const rev = o.hourly.map(h => h.revenue), prev = (o.previous || []).map(h => h.revenue);
    const max = Math.max(...rev, ...prev, 0);
    const r = line(rev, max, until), p = prev.length ? line(prev, max, 24) : null;
    const peak = rev.reduce((b, v, i) => v > rev[b] ? i : b, 0);
    const peakX = live && peak === Math.ceil(until) - 1 ? until : peak + .5;
    return `<div class="cena cena-${sky(o.isToday ? o.nowHour : 21)}">
      <div class="cena-top"><div class="cena-lead"><h1>${esc(o.title)}</h1><p class="cena-when">${esc(o.when)}</p>
        <strong class="cena-num v" data-count>${fmt.brl(o.revenue)}</strong>${o.delta}</div><div class="cena-ctl">${o.controls}</div></div>
      <div class="cena-land" tabindex="0" role="img" aria-label="Faturamento da rede hora a hora. ${rev[peak] > 0 ? `Pico às ${hh(peak)}, com ${esc(fmt.brl(rev[peak]))}.` : "Sem faturamento no dia."}">
        <svg viewBox="0 0 ${W} ${H}" preserveAspectRatio="none" aria-hidden="true"><defs><linearGradient id="cenaR" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#00FF85" stop-opacity=".62"/><stop offset=".55" stop-color="#00C49A" stop-opacity=".25"/><stop offset="1" stop-color="#0A1628" stop-opacity=".1"/></linearGradient></defs>
          ${p ? `<path class="cn-prev" d="${p.d} L${W},${BASE} L0,${BASE}Z"/>` : ""}
          <g class="cn-rise"><path class="cn-area" d="${r.d} L${r.end},${BASE} L0,${BASE}Z"/><path class="cn-rev" d="${r.d}"/></g></svg>
        ${live ? `<i class="cn-now" style="left:${(o.nowHour / 24 * 100).toFixed(2)}%;--y:${(r.y / H * 100).toFixed(1)}%"></i>` : ""}
        ${rev[peak] > 0 ? `<span class="cn-peak ${peak > 18 ? "esq" : ""}" style="left:${(peakX / 24 * 100).toFixed(2)}%;top:${((BASE - rev[peak] / max * (BASE - TOP)) / H * 100).toFixed(1)}%">pico às ${hh(peak)}</span>` : ""}
        <span class="cn-tip" hidden></span></div>
      <div class="cena-hours" aria-hidden="true"><span>0h</span><span>6h</span><span>12h</span><span>18h</span><span>24h</span></div>
      <div class="cena-road ${o.units.some(u => u.sessions) ? "flui" : ""}"><div class="cena-totens">${byPlace(o.units).map(totem).join("")}</div></div>
      <p class="cena-leg"><span><i class="l1"></i>Faturamento por hora</span>${p ? `<span><i class="l2"></i>Dia anterior</span>` : ""}<span><i class="l4"></i>Carga do totem: ocupação do dia</span></p>
      <div class="cena-chips">${o.chips}</div></div>`;
  }

  // Passar o dedo, o mouse ou as setas do teclado lê cada hora.
  function wire(box, o) {
    const land = box.querySelector(".cena-land"), tip = box.querySelector(".cn-tip");
    if (!land || !tip) return;
    let at = Math.min(23, Math.floor(o.nowHour));
    const show = i => {
      at = Math.max(0, Math.min(23, i));
      const h = o.hourly[at], p = o.previous?.[at];
      tip.hidden = false; tip.style.left = `${Math.min(Math.max((at + .5) / 24 * 100, 14), 86)}%`;
      tip.innerHTML = `<b>${hh(at)} às ${hh(at + 1)}</b><span>${fmt.brl(h.revenue)}</span><small>${fmt.int(h.starts || 0)} ${Number(h.starts) === 1 ? "recarga iniciada" : "recargas iniciadas"}${p ? `<br>Dia anterior: ${fmt.brl(p.revenue)}` : ""}</small>`;
    };
    const hide = () => { tip.hidden = true; };
    const move = e => { const b = land.getBoundingClientRect(); show(Math.floor((e.clientX - b.left) / b.width * 24)); };
    land.addEventListener("pointermove", move); land.addEventListener("pointerdown", move);
    land.addEventListener("pointerleave", hide); land.addEventListener("blur", hide);
    land.addEventListener("keydown", e => { if (e.key === "ArrowRight" || e.key === "ArrowLeft") { e.preventDefault(); show(at + (e.key === "ArrowRight" ? 1 : -1)); } else if (e.key === "Escape") hide(); });
  }

  /** Trilha do mês: uma barra por dia (altura = faturamento do dia) e o caminho até o total do mês anterior. Sem meta inventada. */
  function trail(r, days, monthly) {
    const key = days.find(d => d.key)?.key?.slice(0, 7), i = monthly.findIndex(m => m.key === key || m.monthKey === key);
    if (!key || days.some(d => d.key.slice(0, 7) !== key)) return ""; // acumulado: a trilha é de um mês só
    const [y, m] = key.split("-").map(Number), total = new Date(y, m, 0).getDate();
    const by = new Map(days.map(d => [Number(d.key.slice(8, 10)), d])), max = Math.max(...days.map(d => d.revenue), 0);
    const sum = days.reduce((s, d) => s + Number(d.revenue || 0), 0), lastDay = Math.max(...by.keys());
    const label = k => k === 1 || k === lastDay || (k % 5 === 0 && Math.abs(k - lastDay) > 2); // número perto do último dia não encavala
    const before = i > 0 ? monthly[i - 1] : null, goal = before?.revenue || 0, pct = goal > 0 ? sum / goal * 100 : null;
    return `<section class="section trilha" data-mod="trilha" data-mod-nome="Trilha do mês">
      <div class="section-head"><div><h2>Trilha do mês</h2><p>Cada barra é um dia; quanto mais alta, maior o faturamento.</p></div>
        <div class="trilha-sum"><strong class="v" data-count>${fmt.brl(sum)}</strong><small>${pct == null ? "sem mês anterior para comparar" : pct >= 100 ? `já passou ${esc(before.label)}, que fechou em ${fmt.brl(goal)}` : `${fmt.pct1(pct)} do total de ${esc(before.label)} (${fmt.brl(goal)})`}</small></div></div>
      <ol class="trilha-dias" style="--n:${total}">${Array.from({ length: total }, (_, k) => { const d = by.get(k + 1), a = d && max > 0 ? d.revenue / max : 0;
        return `<li class="${d ? "on" : ""} ${k + 1 === lastDay ? "hoje" : ""}" style="--a:${a.toFixed(3)};--i:${k}" title="${d ? `Dia ${k + 1}: ${esc(fmt.brl(d.revenue))}, ${fmt.int(d.sessions)} recargas` : `Dia ${k + 1}: sem dados`}"><i></i>${label(k + 1) ? `<span>${k + 1}</span>` : ""}</li>`; }).join("")}</ol>
      ${pct == null ? "" : `<div class="trilha-pista" role="img" aria-label="${esc(fmt.pct1(pct))} do total do mês anterior"><span style="width:${Math.min(pct, 100).toFixed(2)}%"></span></div>`}</section>`;
  }

  window.UBY_CENA = Object.freeze({ scene, wire, trail, line, W, H, TOP, BASE });
})();
