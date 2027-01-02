/* UBY RECHARGE — estilo único dos gráficos (Chart.js). Chamado por UBY.chart (shell.js) em todas as telas.
   Só aparência: não muda valores, rótulos, escalas nem os textos das dicas que cada tela define. */
(function () {
  "use strict";
  const parse = c => {
    if (typeof c !== "string") return null;
    const h = c.match(/^#([\da-f]{3}|[\da-f]{6})$/i);
    if (h) { const s = h[1].length === 3 ? h[1].replace(/./g, "$&$&") : h[1], n = parseInt(s, 16); return [n >> 16 & 255, n >> 8 & 255, n & 255, 1]; }
    const r = c.match(/^rgba?\(\s*(\d+)[\s,]+(\d+)[\s,]+(\d+)(?:[\s,/]+([\d.]+))?\s*\)$/i);
    return r ? [+r[1], +r[2], +r[3], r[4] === undefined ? 1 : +r[4]] : null;
  };
  const rgba = (p, a) => `rgba(${p[0]},${p[1]},${p[2]},${a})`;
  const hex = p => `#${p.slice(0, 3).map(v => v.toString(16).padStart(2, "0")).join("")}`;
  const gradient = (p, from, to, flat) => ctx => {
    const { chart } = ctx, a = chart.chartArea;
    if (!a) return rgba(p, from);
    const g = flat ? chart.ctx.createLinearGradient(a.right, 0, a.left, 0) : chart.ctx.createLinearGradient(0, a.top, 0, a.bottom);
    g.addColorStop(0, rgba(p, from)); g.addColorStop(1, rgba(p, to));
    return g;
  };

  /** cfg: configuração já com as cores do tema; toNight: troca uma cor fixa pela equivalente do tema night. */
  function style(cfg, night, toNight) {
    const toTheme = night ? toNight : c => c;
    const ink = night ? "#F5F7FA" : "#0A1628", muted = night ? "#A3B0C2" : "#5B665E", grid = night ? "rgba(170,205,245,.09)" : "rgba(10,22,40,.07)";
    // Cores com transparência escapavam da troca de tema e ficavam apagadas: aqui a base também passa por ela.
    const color = c => { const p = parse(c); if (!p) return null; const q = parse(toTheme(hex(p))) || p; return [q[0], q[1], q[2], p[3]]; };
    const round = cfg.type === "doughnut" || cfg.type === "pie", flat = cfg.options?.indexAxis === "y";
    const sets = cfg.data?.datasets || [], n = cfg.data?.labels?.length || 0;
    const isLine = d => (d.type || cfg.type) === "line";
    const mixed = sets.some(isLine) && sets.some(d => !isLine(d));
    const stacked = Object.values(cfg.options?.scales || {}).some(s => s?.stacked);
    const filled = sets.filter(d => isLine(d) && d.fill).length; // várias áreas juntas: tons mais calmos e transparentes
    const calm = p => filled > 1 ? [0, 1, 2].map(i => Math.round(p[i] * .82 + (night ? [120, 150, 185] : [90, 110, 120])[i] * .18)).concat(p[3]) : p;
    sets.forEach(d => {
      if (round) { d.borderWidth = 0; d.spacing = n > 1 ? 3 : 0; d.borderRadius = 5; d.hoverOffset = 4; return; }
      if (isLine(d)) {
        const raw = color(d.borderColor), p = raw && calm(raw);
        if (p) { p[3] = 1; d.borderColor = d._cor = rgba(p, 1); }
        else if (typeof d.borderColor === "function") d._cor = toTheme("#187457"); // degradê próprio da tela: a legenda usa o verde da rede
        d.borderWidth = d.borderDash ? 1.8 : 2.6; d.borderCapStyle = "round"; d.borderJoinStyle = "round";
        d.cubicInterpolationMode = "monotone"; // a curva nunca passa do valor real
        d.pointRadius = n <= 1 ? 4 : n <= 14 && !d.borderDash ? 3 : 0; d.pointHoverRadius = 5; d.pointHitRadius = 12; d.pointBorderWidth = 0;
        if (p) { d.pointBackgroundColor = rgba(p, 1); if (d.fill) d.backgroundColor = gradient(p, filled > 1 ? .20 : .30, filled > 1 ? .02 : 0); }
        if (mixed) d.order = -1; // a linha fica sempre à frente das barras
        return;
      }
      const many = Array.isArray(d.backgroundColor), list = (many ? d.backgroundColor : [d.backgroundColor]).map(color);
      if (list.every(Boolean)) {
        d._cor = rgba(list[0], 1);
        const fills = list.map(p => gradient(p, Math.max(p[3], .9), stacked ? .72 : .42, flat));
        d.backgroundColor = ctx => fills[many ? ctx.dataIndex % fills.length : 0](ctx);
        d.hoverBackgroundColor = many ? list.map(p => rgba(p, 1)) : rgba(list[0], 1);
      }
      d.borderWidth = 0; d.borderRadius = stacked ? 4 : 7; d.maxBarThickness = flat ? 22 : 44;
      if (d.barPercentage == null) d.barPercentage = .82;
    });

    const o = cfg.options = cfg.options || {}; o.locale = "pt-BR";
    if (round) o.cutout = "74%";
    const pl = o.plugins = { ...(o.plugins || {}) };
    if (pl.legend?.display !== false) {
      const old = pl.legend?.labels || {};
      pl.legend = { ...(pl.legend || {}), align: pl.legend?.align || (round ? "center" : "start"), labels: { ...old, usePointStyle: true, pointStyle: "circle", boxWidth: 7, boxHeight: 7, padding: 16, color: muted, font: { size: 12, family: "Inter", weight: "600" },
        ...(round ? {} : { generateLabels: chart => Chart.defaults.plugins.legend.labels.generateLabels(chart).map(l => { const c = chart.data.datasets[l.datasetIndex]?._cor; return c ? { ...l, fillStyle: c, strokeStyle: c, lineWidth: 0, lineDash: [], fontColor: muted } : l; }) }) } };
    }
    if (pl.title?.display) pl.title = { ...pl.title, color: ink, padding: { bottom: 12 }, font: { ...(pl.title.font || {}), size: 13, family: "Inter", weight: "700" } };
    const cb = pl.tooltip?.callbacks || {};
    pl.tooltip = { ...(pl.tooltip || {}), backgroundColor: night ? "rgba(8,18,34,.94)" : "rgba(255,255,255,.97)", titleColor: ink, bodyColor: ink, footerColor: muted, borderColor: night ? "rgba(200,225,255,.28)" : "rgba(10,22,40,.14)", borderWidth: 1,
      cornerRadius: 14, padding: 12, caretSize: 0, caretPadding: 10, boxPadding: 5, usePointStyle: true, titleFont: { family: "Inter", size: 12, weight: "600" }, bodyFont: { family: "Inter", size: 13, weight: "700" }, footerFont: { family: "Inter", size: 12, weight: "500" },
      callbacks: { ...cb, ...(round || cb.labelColor ? {} : { labelColor: i => { const c = i.dataset._cor || muted; return { backgroundColor: c, borderColor: c, borderWidth: 0 }; }, labelPointStyle: () => ({ pointStyle: "circle", rotation: 0 }) }) } };
    Object.entries(round ? {} : o.scales || {}).forEach(([id, s]) => {
      const cat = (id[0] === "x") !== flat; // eixo das categorias
      s.border = { ...(s.border || {}), display: false };
      s.grid = { ...(s.grid || {}), color: grid, drawTicks: false, display: cat ? false : s.grid?.display !== false };
      s.ticks = { ...(s.ticks || {}), color: muted, padding: 8, font: { size: 11, family: "Inter" } };
      if (!cat && s.ticks.maxTicksLimit == null) s.ticks.maxTicksLimit = 6;
      if (cat && !flat && n > 12) s.ticks.autoSkipPadding = 12;
      // Nome comprido em coluna estreita: inclina em vez de encavalar.
      if (cat && !flat && n >= 5 && n <= 12 && (cfg.data.labels || []).some(l => Array.isArray(l) || String(l).length > 9)) { s.ticks.maxRotation = 38; s.ticks.font.size = 10; }
      if (s.title?.display) s.title = { ...s.title, color: muted, font: { size: 11, family: "Inter" } };
    });
    return cfg;
  }
  window.UBY_GRAF = Object.freeze({ style });
})();
