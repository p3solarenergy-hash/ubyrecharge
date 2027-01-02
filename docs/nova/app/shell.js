/* NOVA PLATAFORMA UBY — moldura, rotas e conexão com o motor (app/core). */
(function () {
  "use strict";

  // Ícones da moldura (revisão visual, 19/12/2026): sprite SVG inline, traço 1,75, desenhados à mão no estilo
  // Lucide (sem biblioteca nem CDN). Um ícone distinto por item do menu; o mesmo ícone para o mesmo destino
  // no menu e na barra de baixo do celular (app/mobile.js). Uso: UBY.icon("bell").
  const ICONS = {
    gauge: '<path d="M4.2 18.5a9 9 0 1 1 15.6 0"/><path d="m12 13.5 4.2-4.2"/><circle cx="12" cy="13.5" r="1.3"/>',
    zap: '<path d="M13 2.5 4.5 13.5H12l-1 8 8.5-11H12l1-8Z"/>',
    users: '<circle cx="9" cy="8" r="3.5"/><path d="M2.5 20a6.5 6.5 0 0 1 13 0"/><path d="M16 4.6a3.5 3.5 0 0 1 0 6.8"/><path d="M18 14.2a6.5 6.5 0 0 1 3.5 5.8"/>',
    receipt: '<path d="M5 3h14v18l-2.3-1.5-2.4 1.5-2.3-1.5-2.3 1.5-2.4-1.5L5 21Z"/><path d="M9 8h6M9 12h6M9 16h3"/>',
    chart: '<path d="M3.5 3.5v17h17"/><path d="M8 16v-4M12.5 16V7.5M17 16v-6"/>',
    sliders: '<path d="M4 6h9M17 6h3M4 12h3M11 12h9M4 18h11M19 18h1"/><circle cx="15" cy="6" r="2"/><circle cx="9" cy="12" r="2"/><circle cx="17" cy="18" r="2"/>',
    cone: '<path d="M10 3h4l4.6 16H5.4Z"/><path d="M8.6 9h6.8M7.2 14h9.6M3 21h18"/>',
    upload: '<path d="M4 15v3.5A1.5 1.5 0 0 0 5.5 20h13a1.5 1.5 0 0 0 1.5-1.5V15"/><path d="M12 15V4"/><path d="m7.5 8.5 4.5-4.5 4.5 4.5"/>',
    solar: '<path d="M4.5 4h15l1.5 10H3Z"/><path d="M3.8 9h16.4M9.5 4l-.6 10M14.5 4l.6 10M12 14v6M8 20h8"/>',
    gear: '<path d="M10.2 4.8 10.7 2.5 13.3 2.5 13.8 4.8 15.8 5.7 17.8 4.3 19.7 6.2 18.3 8.2 19.2 10.2 21.5 10.7 21.5 13.3 19.2 13.8 18.3 15.8 19.7 17.8 17.8 19.7 15.8 18.3 13.8 19.2 13.3 21.5 10.7 21.5 10.2 19.2 8.2 18.3 6.2 19.7 4.3 17.8 5.7 15.8 4.8 13.8 2.5 13.3 2.5 10.7 4.8 10.2 5.7 8.2 4.3 6.2 6.2 4.3 8.2 5.7Z"/><circle cx="12" cy="12" r="3"/>',
    bell: '<path d="M6 9a6 6 0 0 1 12 0c0 5.5 2 7.5 2 7.5H4S6 14.5 6 9"/><path d="M10 20a2.2 2.2 0 0 0 4 0"/>',
    moon: '<path d="M20.5 13.5A8.5 8.5 0 1 1 10.5 3.5a7 7 0 0 0 10 10Z"/>',
    sun: '<circle cx="12" cy="12" r="4"/><path d="M12 2.5v2M12 19.5v2M4.6 4.6 6 6M18 18l1.4 1.4M2.5 12h2M19.5 12h2M4.6 19.4 6 18M18 6l1.4-1.4"/>',
    refresh: '<path d="M20 11a8 8 0 0 0-14.3-4.5L4 8.5"/><path d="M4 3.5v5h5"/><path d="M4 13a8 8 0 0 0 14.3 4.5l1.7-2"/><path d="M20 20.5v-5h-5"/>',
    menu: '<path d="M4 6.5h16M4 12h16M4 17.5h16"/>',
    plus: '<path d="M12 5v14M5 12h14"/>',
    download: '<path d="M12 4v11"/><path d="m7.5 10.5 4.5 4.5 4.5-4.5"/><path d="M4 15v3.5A1.5 1.5 0 0 0 5.5 20h13a1.5 1.5 0 0 0 1.5-1.5V15"/>',
    x: '<path d="M6 6l12 12M18 6 6 18"/>',
    search: '<circle cx="11" cy="11" r="6.5"/><path d="m20 20-4.4-4.4"/>'
  };
  const ico = name => (ICONS[name] ? `<svg class="ico" aria-hidden="true" focusable="false"><use href="#i-${name}"/></svg>` : "");
  (function sprite() {
    if (!document.body || document.getElementById("ubyIcons")) return;
    document.body.insertAdjacentHTML("afterbegin", `<svg id="ubyIcons" xmlns="http://www.w3.org/2000/svg" aria-hidden="true" style="position:absolute;width:0;height:0;overflow:hidden">${Object.entries(ICONS).map(([k, d]) => `<symbol id="i-${k}" viewBox="0 0 24 24">${d}</symbol>`).join("")}</svg>`);
  })();

  // Camadas da plataforma nova (todas as telas são type 'view').
  const GROUPS = [
    { label: "ENTRADA DE DADOS", items: [
      { id: "lancamentos", label: "Central de lançamentos", type: "view" },
      { id: "importar", label: "Importar planilhas", type: "view" },
      { id: "backups", label: "Backups e restauração", type: "view" }
    ] },
    { label: "VISÃO E ESTRUTURA", items: [
      { id: "avisos", label: "Avisos e contas a vencer", type: "view" },
      { id: "seguros", label: "Seguros e garantias", type: "view" },
      { id: "resumo", label: "Resumo executivo", type: "view", period: true },
      { id: "modelo", label: "Modelo operacional", type: "view" }
    ] },
    { label: "REDE DE RECARGAS", items: [
      { id: "comando", label: "Comando da rede", type: "view", period: true },
      { id: "unidades", label: "Unidades e carregadores", type: "view", period: true },
      { id: "locais", label: "Shopping Aurora (AC + DC)", type: "view", period: true },
      { id: "uso", label: "Análise de uso", type: "view", period: true },
      { id: "comparar", label: "Comparar períodos", type: "view" },
      { id: "clientes", label: "Clientes", type: "view", period: true },
      { id: "precos", label: "Estudos de preço", type: "view" },
      { id: "clube", label: "Clube UBY", type: "view" },
      { id: "envios", label: "Envios WhatsApp", type: "view" },
      { id: "relacionamento", label: "Relacionamento", type: "view" }
    ] },
    { label: "GESTÃO DE OBRAS", items: [
      { id: "obras", label: "Obras, prazos e pendências", type: "view" },
      { id: "mapa", label: "Mapa de implantação", type: "view" },
      { id: "engenharia", label: "Engenharia e concessionária", type: "view" },
      { id: "analisadores", label: "Analisadores de energia", type: "view" },
      { id: "mercado", label: "Mercado EV", type: "view" }
    ] },
    // Financeiro no modelo de ERP (Conta Azul): contas a pagar, conciliação e o resultado por competência.
    // Itens com href abrem a aba certa de Parâmetros (onde a gravação é liberada).
    { label: "FINANCEIRO", items: [
      { id: "fin-pagar", label: "Contas a pagar e receber", type: "view", href: "#/parametros/contas" },
      { id: "fin-conciliar", label: "Conciliação bancária", type: "view", href: "#/parametros/pagamentos" },
      { id: "financeiro", label: "Resultado e fechamento", type: "view", period: true }
    ] },
    { label: "GESTÃO E GOVERNANÇA", items: [
      { id: "relatorios", label: "Gerador de relatórios", type: "view" },
      { id: "arquivo", label: "Documentos publicados", type: "view" },
      { id: "configuracao", label: "Configuração da rede", type: "view" },
      { id: "parametros", label: "Parâmetros e custos", type: "view" },
      { id: "auditoria", label: "Auditoria do motor financeiro", type: "view" },
      { id: "tarefas", label: "Tarefas", type: "view" }
    ] },
    // A P3 é prestadora de serviço da UBY: sempre depois da UBY.
    { label: "P3 · PRESTADORA", items: [
      { id: "p3", label: "P3 Solar · gestão", type: "view" }
    ] },
    { label: "AJUSTES", items: [
      { id: "ajustes", label: "Ajustes", type: "view" }
    ] }
  ];
  const ROUTES = Object.fromEntries(GROUPS.flatMap(g => g.items.map(item => [item.id, { ...item, group: g.label }])));
  // Menu enxuto (usuário, 14/10/2026: "menos abas, mais centralizado"): cada item do menu é um painel
  // com abas no topo para as telas relacionadas. As rotas não mudam (links antigos continuam valendo).
  // Aba = id de rota ou um caminho "#/..." (ex.: abas de Parâmetros).
  const NAV = [
    { label: "VISÃO GERAL", items: [
      { icon: "gauge", label: "Comando da rede", tabs: [["comando", "Comando da rede"], ["resumo", "Resumo executivo"], ["modelo", "Modelo operacional"], ["avisos", "Avisos e contas a vencer"], ["seguros", "Seguros e garantias"]] }
    ] },
    { label: "REDE DE RECARGAS", items: [
      { icon: "zap", label: "Carregadores e uso", tabs: [["unidades", "Unidades e carregadores"], ["uso", "Análise de uso"], ["comparar", "Comparar períodos"], ["locais", "Shopping Aurora (AC + DC)"], ["precos", "Estudos de preço"]] },
      { icon: "users", label: "Clientes e Clube", tabs: [["clientes", "Clientes"], ["clube", "Clube UBY"], ["envios", "Envios WhatsApp"], ["relacionamento", "Relacionamento"]] }
    ] },
    { label: "FINANCEIRO", items: [
      { icon: "receipt", label: "Contas a pagar e receber", tabs: [["#/parametros/contas", "Contas a pagar"], ["#/parametros/boleto", "Lançar boleto"], ["#/parametros/pagamentos", "Conciliação bancária"]] },
      { icon: "chart", label: "Resultado e fechamento", tabs: [["financeiro", "Resultado"], ["#/parametros/fechamento", "Fechamento do mês"], ["relatorios", "Relatórios"], ["arquivo", "Documentos publicados"]] },
      { icon: "sliders", label: "Parâmetros e custos", tabs: [["configuracao", "Visão geral da rede"], ["#/parametros/carregador", "Por carregador"], ["#/parametros/matriz", "Custos centrais"], ["#/parametros/documentos", "Documentos"], ["#/parametros/cotas", "Cotas, impostos e rodadas"], ["auditoria", "Auditoria do motor"]] }
    ] },
    { label: "OBRAS", items: [
      { icon: "cone", label: "Obras e implantação", tabs: [["obras", "Obras e pendências"], ["tarefas", "Tarefas"], ["mapa", "Mapa de implantação"], ["engenharia", "Engenharia e concessionária"], ["analisadores", "Analisadores de energia"], ["mercado", "Mercado EV"]] }
    ] },
    { label: "DADOS", items: [
      { icon: "upload", label: "Importar e lançar", tabs: [["importar", "Importar planilhas"], ["lancamentos", "Central de lançamentos"], ["backups", "Backups e restauração"]] }
    ] },
    // A P3 é prestadora de serviço da UBY: sempre depois da UBY.
    { label: "P3 · PRESTADORA", items: [
      { icon: "solar", label: "P3 Solar · gestão", tabs: [["p3", "P3 Solar · gestão"], ["#/seguros/p3", "Seguros e garantias"]] }
    ] },
    // Preferências do aparelho (tema, sessão, notificações, dados locais): no fim do menu, fora do caminho do dia a dia.
    { label: "AJUSTES", items: [
      { icon: "gear", label: "Ajustes", tabs: [["ajustes", "Ajustes"]] }
    ] }
  ];
  const tabHref = t => (t[0].startsWith("#/") ? t[0] : `#/${t[0]}`);
  // Painel (item do menu) da tela atual: primeiro pelos caminhos "#/..." (abas de Parâmetros), depois pelo id da rota.
  function hubOf(id) {
    for (const g of NAV) for (let k = 0; k < g.items.length; k++) {
      const t = g.items[k].tabs.find(x => x[0].startsWith("#/") && location.hash.startsWith(x[0]));
      if (t) return { hub: g.items[k], tab: t, key: `${g.label}|${k}`, group: g.label };
    }
    for (const g of NAV) for (let k = 0; k < g.items.length; k++) {
      const t = g.items[k].tabs.find(x => x[0] === id);
      if (t) return { hub: g.items[k], tab: t, key: `${g.label}|${k}`, group: g.label };
    }
    return null;
  }
  // Abas do painel no topo da tela (some quando o painel tem uma tela só).
  function renderHubTabs(id) {
    let bar = document.getElementById("hubTabs");
    if (!bar) { bar = document.createElement("nav"); bar.id = "hubTabs"; bar.className = "hub-tabs"; bar.setAttribute("aria-label", "Telas deste painel"); document.querySelector("main .topbar").after(bar); }
    const h = hubOf(id);
    if (!h || h.hub.tabs.length < 2) { bar.hidden = true; bar.innerHTML = ""; return h; }
    bar.hidden = false;
    bar.innerHTML = h.hub.tabs.map(t => `<a href="${tabHref(t)}" class="${t === h.tab ? "on" : ""}"${t === h.tab ? ' aria-current="page"' : ""}>${t[1]}</a>`).join("");
    const on = bar.querySelector(".on");
    // Só rola se a aba ativa estiver cortada à direita (assim a primeira aba continua à vista quando cabe).
    bar.scrollLeft = on && on.offsetLeft + on.offsetWidth > bar.clientWidth - 24 ? Math.max(0, on.offsetLeft - 32) : 0;
    hubTabsHint(bar);
    if (!bar.dataset.hint) { bar.dataset.hint = "1"; bar.addEventListener("scroll", () => hubTabsHint(bar), { passive: true }); window.addEventListener("resize", () => hubTabsHint(bar)); }
    return h;
  }
  // Degradê nas bordas só enquanto há abas escondidas para aquele lado.
  function hubTabsHint(bar) {
    bar.classList.toggle("more", bar.scrollWidth - bar.scrollLeft - bar.clientWidth > 4);
    bar.classList.toggle("less", bar.scrollLeft > 4);
  }
  const VIEWS = {};

  const state = { api: null, status: null, full: false, period: undefined, months: [], cache: new Map(), route: null, params: [], charts: [] };
  const $ = sel => document.querySelector(sel);

  // ---------- formatação ----------
  const nf = (d = 0) => new Intl.NumberFormat("pt-BR", { minimumFractionDigits: d, maximumFractionDigits: d });
  const fmt = {
    // Mesmo arredondamento do fmtBRL() original (toFixed), para bater ao centavo.
    brl: v => {
      const n = Number(v) || 0;
      const [int, dec] = Math.abs(n).toFixed(2).split(".");
      return `${n < 0 && Number(`${int}.${dec}`) !== 0 ? "-" : ""}R$ ${int.replace(/\B(?=(\d{3})+(?!\d))/g, ".")},${dec}`;
    },
    brl0: v => new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL", maximumFractionDigits: 0 }).format(Number(v) || 0),
    kwh: v => `${nf(2).format(Number(v) || 0)} kWh`,
    kwh0: v => `${nf(0).format(Number(v) || 0)} kWh`,
    pct: v => `${nf(2).format(Number(v) || 0)}%`,
    pct1: v => `${nf(1).format(Number(v) || 0)}%`,
    int: v => nf(0).format(Number(v) || 0),
    n1: v => nf(1).format(Number(v) || 0),
    date: v => v ? new Date(v).toLocaleDateString("pt-BR") : "—",
    dt: v => v ? new Date(v).toLocaleString("pt-BR", { day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit" }) : "—",
    hours: v => { const h = Number(v) || 0; const hh = Math.floor(h); const mm = Math.round((h - hh) * 60); return `${hh}h${String(mm).padStart(2, "0")}`; }
  };
  const esc = value => String(value ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

  // Variação percentual com a mesma leitura do painel original.
  function delta(current, previous, { hasBase = true, inverse = false, label = "vs mês anterior" } = {}) {
    if (!hasBase) return `<span class="delta flat">• <small>sem base anterior</small></span>`;
    if (!previous && !current) return `<span class="delta flat">• <small>sem movimento</small></span>`;
    if (!previous) return `<span class="delta up">↗ nova base <small>${esc(label)}</small></span>`;
    const d = (current - previous) / Math.abs(previous) * 100;
    const good = inverse ? d <= 0 : d >= 0;
    const cls = d === 0 ? "flat" : (good ? "up" : "down");
    return `<span class="delta ${cls}">${d > 0 ? "↗" : d < 0 ? "↘" : "•"} ${d >= 0 ? "+" : ""}${nf(1).format(d)}% <small>${esc(label)}</small></span>`;
  }

  // href (opcional) deixa o cartão inteiro clicável.
  function kpi(label, value, sub = "", extra = "", cls = "", href = "") {
    return `<article class="kpi ${cls}"${href ? goAttr(href) : ""}><span class="k">${esc(label)}</span><strong class="v" title="${esc(String(value).replace(/<[^>]+>/g, ""))}">${value}</strong>${sub ? `<span class="s">${sub}</span>` : ""}${extra}</article>`;
  }
  function mini(label, value, sub = "", extra = "", cls = "", href = "") {
    return `<div class="mini ${cls}"${href ? goAttr(href) : ""}><span class="k">${esc(label)}</span><strong class="v" title="${esc(String(value).replace(/<[^>]+>/g, ""))}">${value}</strong>${sub ? `<span class="s">${sub}</span>` : ""}${extra}</div>`;
  }

  // ---------- gráficos ----------
  const PALETTE = ["#187457", "#3d6f8e", "#b98527", "#77637d", "#b75450", "#8fa13a", "#2e8c8c", "#a0663f"];

  // ---------- tema: claro (padrão) ou night (manual de marca: Midnight + Volt/Solar/Cyan) ----------
  const THEME_KEY = "uby-theme-v1";
  const NIGHT_COLORS = {
    "#187457": "#00E07A", "#173c30": "#00FF85", "#3d6f8e": "#00E5FF", "#b98527": "#FFB020", "#77637d": "#B79CFF",
    "#b75450": "#FF6B6B", "#c6d449": "#FFD600", "#8fa13a": "#B8E986", "#2e8c8c": "#2FD3C8", "#a0663f": "#FF9E6B",
    "#68746b": "#8A95A5", "#465249": "#C9D2DE", "#202821": "#F5F7FA", "#eceee6": "rgba(138,149,165,.16)", "#dde2d7": "#1E3456",
    "#fffefa": "#0F1F38", "#fff": "#0F1F38", "#ffffff": "#0F1F38", "#8a9690": "#6F7E94", "#9aa39c": "#5F6B7C",
    "#c6a13a": "#FFD600", "#8a9630": "#D4E157", "rgba(24,116,87,.1)": "rgba(0,255,133,.12)"
  };
  const isNight = () => document.documentElement.dataset.theme === "night";
  // Troca as cores fixas das telas pelas equivalentes do tema night (só strings de cor exatas).
  function nightify(value) {
    if (typeof value === "string") return NIGHT_COLORS[value.toLowerCase()] || value;
    if (Array.isArray(value)) return value.map(nightify);
    if (value && typeof value === "object" && Object.getPrototypeOf(value) === Object.prototype) {
      const out = {};
      Object.keys(value).forEach(k => { out[k] = k === "labels" && Array.isArray(value[k]) ? value[k] : nightify(value[k]); });
      return out;
    }
    return value;
  }
  function applyTheme(theme, persist = true) {
    const night = theme === "night";
    if (night) document.documentElement.dataset.theme = "night"; else delete document.documentElement.dataset.theme;
    // Logo: as duas versões oficiais estão na página; o CSS mostra a do tema (app.css · .uby-logo).
    const btn = document.getElementById("themeButton");
    if (btn) { btn.innerHTML = ico(night ? "sun" : "moon"); btn.title = night ? "Voltar ao tema claro" : "Ver a versão night (azul escuro)"; btn.setAttribute("aria-label", btn.title); }
    if (window.Chart) { Chart.defaults.color = night ? "#AEB8C6" : "#666"; Chart.defaults.borderColor = night ? "rgba(138,149,165,.16)" : "rgba(0,0,0,.1)"; }
    if (persist) { try { localStorage.setItem(THEME_KEY, night ? "night" : "light"); } catch (_) {} }
  }

  function chart(canvasId, config) {
    const canvas = document.getElementById(canvasId);
    if (!canvas || !window.Chart) return null;
    const instance = new Chart(canvas, window.UBY_GRAF ? window.UBY_GRAF.style(isNight() ? nightify(config) : config, isNight(), nightify) : isNight() ? nightify(config) : config);
    state.charts.push(instance);
    return instance;
  }
  function baseChartOptions(extra = {}) {
    return {
      // Gráficos crescem e desenham ao abrir (sem animação com "reduzir movimento").
      responsive: true, maintainAspectRatio: false, animation: window.UBY_FX?.reduced?.() ? false : { duration: 750, easing: "easeOutQuart" },
      interaction: { mode: "index", intersect: false },
      plugins: { legend: { labels: { boxWidth: 10, font: { size: 11, family: "Inter" }, color: "#465249" } }, tooltip: { titleFont: { family: "Inter" }, bodyFont: { family: "Inter" } } },
      scales: {
        x: { grid: { display: false }, ticks: { font: { size: 10, family: "Inter" }, color: "#68746b", maxRotation: 0, autoSkip: true } },
        y: { grid: { color: "#eceee6" }, border: { display: false }, ticks: { font: { size: 10, family: "Inter" }, color: "#68746b" } }
      },
      ...extra
    };
  }
  function clearCharts() { state.charts.forEach(c => { try { c.destroy(); } catch (_) {} }); state.charts = []; }

  // ---------- motor ----------
  function setStatus(text, cls = "") {
    const el = $("#dataStatus");
    el.className = `pill hide-sm ${cls}`;
    el.querySelector("span").textContent = text;
    el.title = text; // em telas médias o selo mostra só o ponto (app.css)
  }

  function clone(value) { return value == null ? value : JSON.parse(JSON.stringify(value)); }

  // Motor na janela principal (migração 13/11/2026): o núcleo das regras (app/core/nucleo-recargas.js)
  // e a API (app/motor-api.js) já vêm carregados no index.html — nada de página antiga escondida.
  // "Atualizar" depois da primeira carga relê tudo do banco sem recarregar a página (recarregar()).
  let motorBooted = false;
  function bootMotor() {
    setStatus("Carregando motor…", "warn");
    if (motorBooted && window.UBY_MOTOR_API?.recarregar) {
      window.UBY_MOTOR_API.recarregar().catch(err => { console.error("[núcleo]", err); setStatus("Falha ao ler o banco: " + err.message, "err"); });
      return Promise.resolve(window.UBY_MOTOR_API);
    }
    motorBooted = true;
    if (!window.UBY_NUCLEO || !window.UBY_MOTOR_API) return Promise.reject(new Error("O motor não carregou (app/core)."));
    window.UBY_NUCLEO.iniciar().catch(err => { console.error("[núcleo]", err); setStatus("Falha ao ler o banco: " + err.message, "err"); });
    return Promise.resolve(window.UBY_MOTOR_API);
  }

  // Sem sessão no banco as leituras voltam vazias (sem erro) e a tela mostra só a cópia local do mês:
  // avisa em vez de exibir números parciais como se fossem completos.
  async function checkCloudSession() {
    const old = document.getElementById("sessionBanner");
    try {
      const sb = window.UBY_SUPABASE?.client?.();
      if (!sb) return;
      const { data, error } = await sb.auth.getUser();
      if (data?.user) { if (old) old.remove(); return; }
      if (error && !/auth|jwt|session|token/i.test(error.message || "")) return; // sem rede: não é sessão expirada
    } catch (_) { return; }
    if (old) return;
    const bar = document.createElement("div");
    bar.id = "sessionBanner";
    bar.setAttribute("role", "alert");
    bar.style.cssText = "position:sticky;top:0;z-index:50;display:flex;gap:12px;align-items:center;justify-content:center;flex-wrap:wrap;padding:10px 16px;background:#fdf0ef;color:#8a2f2a;border-bottom:1px solid #e0a4a0;font-weight:600";
    // Sessão guardada mas ilegível = o navegador ficou sem espaço (a biblioteca do banco testa a gravação antes de ler).
    let cheio = false;
    try { cheio = !!localStorage.getItem("sb-csxafzuaqbbsbdatuhrd-auth-token"); } catch (_) {}
    const msg = cheio
      ? "O armazenamento do navegador está cheio e a plataforma não consegue ler a sua sessão: o que aparece é só uma cópia parcial (mês atual) e não vale para fechamentos."
      : "Sua sessão com o banco expirou: o que aparece é só uma cópia parcial (mês atual) e não vale para fechamentos.";
    bar.innerHTML = `<span>${msg}</span><button type="button" class="btn" style="font-weight:700">${cheio ? "Liberar espaço e recarregar" : "Sair e entrar de novo"}</button>`;
    bar.querySelector("button").onclick = () => {
      if (!cheio) return $("#logoutButton").click();
      // Só o cache de recargas da Nova (refeito a partir da nuvem); nada da plataforma antiga, nem desfazer importação, nem dados lançados.
      ["uby-recargas-db-v1"].forEach(k => { try { localStorage.removeItem(k); } catch (_) {} });
      location.reload();
    };
    document.body.prepend(bar);
  }

  async function connect() {
    try {
      const mark = n => { try { performance.mark("uby:" + n); } catch (_) {} };
      const api = await bootMotor();
      mark("motor");
      state.api = api;
      setStatus("Lendo Supabase…", "warn");
      await api.waitForReady();
      mark("pronto");
      checkCloudSession();
      refreshMeta();
      setStatus(`Mês atual carregado · ${fmt.int(state.status.charges)} sessões`, "warn");
      rerender();
      mark("tela1");
      setStatus("Carregando histórico completo…", "warn");
      await api.loadFull();
      mark("historico");
      state.full = true;
      state.cache.clear();
      refreshMeta();
      const realStatus = () => setStatus(`Dados reais · ${fmt.int(state.status.charges)} sessões · ${new Date().toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" })}`, "");
      // Aberto com o histórico guardado no aparelho: confere com a nuvem em segundo plano e atualiza a tela se mudou.
      if (state.status?.fromCache && api.onHistoryUpdated) {
        setStatus(`Histórico do aparelho · conferindo com a nuvem…`, "warn");
        api.onHistoryUpdated(detail => {
          state.cache.clear();
          refreshMeta();
          if (detail.error) setStatus("Não consegui conferir com a nuvem; mostrando o histórico do aparelho", "warn"); else realStatus();
          if (detail.changed && !String(location.hash).startsWith("#/parametros")) rerender();
          updateBell();
          mark("conferido");
        });
      } else realStatus();
      rerender();
      mark("tela2");
      updateBell();
      loadBankScheduled();
      // Obras em segundo plano (a busca e os atalhos de obra passam a funcionar sem abrir o painel de obras antes).
      setTimeout(() => { obras().catch(() => {}); }, 2500);
    } catch (err) {
      console.error(err);
      setStatus("Falha ao ler dados", "err");
      renderError(err);
    }
  }

  // Sino do topo: número de avisos urgentes + atenção (contas vencidas, que vencem
  // em até 7 dias, carregadores parados, fechamentos). Clique abre #/avisos.
  // Contas já agendadas no banco (Contas a pagar · 📎 Agendar): o motor tira das vencidas nos avisos e no sino.
  async function loadBankScheduled() {
    try {
      const mw = window;
      const r = await mw?.UBY_SUPABASE?.loadBankData?.();
      if (!mw) return;
      mw.__UBY_BANK_SCHEDULED = r?.payload?.scheduled || {};
      state.bankLoaded = true;
      state.cache.clear();
      updateBell();
      if (state.route?.id === "avisos") rerender();
    } catch (err) { console.warn("[agendamentos]", err.message); }
  }
  function updateBell() {
    const bell = document.getElementById("alertBell");
    if (!bell || !state.api?.alerts) return;
    try {
      const a = data("alerts");
      const n = a.counts.critico + a.counts.atencao;
      const badge = bell.querySelector("b");
      badge.textContent = n > 99 ? "99+" : String(n);
      badge.hidden = !n;
      bell.classList.toggle("urgent", a.counts.critico > 0);
      bell.title = `${a.counts.critico} urgente(s) · ${a.counts.atencao} de atenção${a.nextBill ? ` · próxima conta ${a.nextBill.dueDate.split("-").reverse().join("/")}` : ""}`;
      // Avisos no celular: só com o histórico completo e os agendamentos do banco lidos
      // (antes disso contas já agendadas sairiam como vencidas).
      if (state.full && state.bankLoaded) window.UBY?.push?.publishAgenda?.(a);
    } catch (err) { console.warn("[avisos]", err.message); }
  }

  function refreshMeta() {
    state.status = clone(state.api.status());
    state.months = clone(state.api.months()) || [];
    const user = state.status.user || JSON.parse(localStorage.getItem("uby-auth-session-v1") || "{}");
    $("#userName").textContent = user.label || user.email || "Usuário";
    $("#userRole").textContent = user.role === "admin" ? "Administrador" : user.role === "engineering" ? "Engenharia" : (user.email || "");
    $("#userAvatar").textContent = String(user.label || user.email || "U").trim().charAt(0).toUpperCase();
    fillPeriod();
  }

  function fillPeriod() {
    const select = $("#periodSelect");
    const months = state.months.slice().reverse();
    const latest = months[0];
    const monthLabel = key => { const [y, m] = key.split("-").map(Number); return new Date(y, m - 1, 1).toLocaleDateString("pt-BR", { month: "short", year: "numeric" }).replace(".", ""); };
    select.innerHTML = months.map(key => `<option value="${key}">${key === latest ? `Mês atual (${monthLabel(key)})` : monthLabel(key)}</option>`).join("")
      + `<option value="__acc__">Acumulado${state.full ? "" : " (aguardando histórico)"}</option>`;
    const current = state.period === undefined ? latest : (state.period === "" ? "__acc__" : state.period);
    select.value = [...select.options].some(o => o.value === current) ? current : (latest || "__acc__");
  }

  // Resultado memorizado por período: o motor calcula uma vez por troca de filtro.
  function data(method, ...args) {
    const key = `${method}|${JSON.stringify(args)}|${state.full}`;
    if (!state.cache.has(key)) {
      const t0 = performance.now();
      state.cache.set(key, clone(state.api[method](...args)));
      const ms = performance.now() - t0;
      (state.timings = state.timings || []).push({ method, ms: Math.round(ms) });
    }
    return state.cache.get(key);
  }
  function periodArg() { return state.period; }

  // ---------- motor de obras (núcleo da janela principal) ----------
  // Migração (14/11/2026): sem página antiga escondida. app/core/nucleo-obras.js tem as regras
  // e a API (window.UBY_OBRAS_API); "forçar" relê tudo da nuvem.
  let obrasPromise = null;
  function obras(force = false) {
    if (force) obrasPromise = null;
    if (obrasPromise) return obrasPromise;
    obrasPromise = (async () => {
      const api = window.UBY_OBRAS_API;
      if (!api) throw new Error("O motor de obras não carregou.");
      await (force && api.recarregar ? api.recarregar() : api.ready());
      return { api, data: api.snapshot() };
    })();
    obrasPromise.catch(() => { obrasPromise = null; });
    return obrasPromise;
  }

  // Gravação de obras: só na tela Obras (escopo "obras" de UBY_SUPABASE.comGravacao).
  const OBRAS_WRITES = ["editObra", "createObra", "completeObra", "completeAll"];
  function obrasEdit() {
    if (!/^#\/obras(\/|$)/.test(location.hash)) return Promise.reject(new Error("A edição de obras só funciona na tela Obras."));
    const api = window.UBY_OBRAS_API;
    if (!api) return Promise.reject(new Error("O motor de obras não carregou."));
    const wrapped = Object.assign({}, api);
    OBRAS_WRITES.forEach(k => { if (typeof api[k] === "function") wrapped[k] = (...a) => window.UBY_SUPABASE.comGravacao("obras", () => api[k](...a)); });
    return api.ready().then(() => wrapped);
  }

  async function sha1(text) {
    const buf = await crypto.subtle.digest("SHA-1", new TextEncoder().encode(text));
    return [...new Uint8Array(buf)].map(b => b.toString(16).padStart(2, "0")).join("");
  }

  // ---------- rotas ----------
  function parseHash() {
    const parts = (location.hash.replace(/^#\/?/, "") || "comando").split("/").map(decodeURIComponent);
    return { id: parts[0], params: parts.slice(1) };
  }

  function renderNav() {
    $("#nav").innerHTML = NAV.map(group => `
      <section class="nav-group"><p class="nav-title">${group.label}</p>
        ${group.items.map((item, k) => `<a class="nav-item" data-hub="${group.label}|${k}" href="${tabHref(item.tabs[0])}"><i>${ico(item.icon)}</i><span>${item.label}</span></a>`).join("")}
      </section>`).join("");
  }

  function route() {
    const { id, params } = parseHash();
    let def = ROUTES[id] || ROUTES.comando;
    // Atalho de menu (ex.: #/fin-pagar) leva para a tela de verdade.
    if (def.href && id === def.id) { location.replace(def.href); return; }
    state.route = def; state.params = params;
    document.body.classList.remove("menu-open");
    // Menu: fica ativo o painel da tela atual; as telas irmãs aparecem como abas no topo.
    const hub = renderHubTabs(def.id);
    document.querySelectorAll(".nav-item").forEach(a => { const on = !!hub && a.dataset.hub === hub.key; a.classList.toggle("active", on); if (on) a.setAttribute("aria-current", "page"); else a.removeAttribute("aria-current"); });
    const cap = g => g.charAt(0) + g.slice(1).toLowerCase();
    $("#crumbGroup").textContent = hub ? (hub.hub.label === def.label ? cap(hub.group) : `${cap(hub.group)} / ${hub.hub.label}`) : cap(def.group);
    $("#crumbTitle").textContent = def.label;
    // Nome da tela na aba do navegador e no histórico (voltar/avançar ficam legíveis).
    document.title = `${def.label} · UBY Recharge`;
    $("#periodWrap").hidden = !(def.type === "view" && def.period);
    placePeriod();
    $("#view").hidden = false;
    window.UBY_SCROLL_KEEP?.reset();
    window.scrollTo({ top: 0 });
    rerender();
  }

  function rerender() {
    const def = state.route;
    if (!def || def.type !== "view") return;
    clearCharts();
    const view = VIEWS[def.id];
    const target = $("#view");
    // Arquivo da tela não carregou (rede instável ou publicação em andamento):
    // busca de novo sozinho, em vez de derrubar a tela.
    if (!view) { healView(def.id, target); return; }
    if (!state.api || !state.status) { target.innerHTML = loadingMarkup(); return; }
    // Recortes grandes (acumulado, detalhe com todas as sessões) levam alguns
    // segundos no motor: mostra o aviso antes de bloquear a tela no cálculo.
    const ticket = (state.renderTicket = (state.renderTicket || 0) + 1);
    busy(true);
    setTimeout(() => {
      if (ticket !== state.renderTicket) return;
      try {
        view.render(target, state.params);
        // Tela nova (outra rota ou outros parâmetros) entra com fade e leve deslize; recálculo da mesma tela não.
        const routeKey = `${def.id}|${(state.params || []).join("/")}`;
        if (routeKey !== state.fxRoute) { state.fxRoute = routeKey; window.UBY_FX?.enter?.(target); }
      } catch (err) {
        console.error(err);
        renderError(err);
      }
      busy(false);
    }, 30);
  }
  // Indicador discreto de cálculo: barra fina animada embaixo do topo (a animação é só transform,
  // continua rodando mesmo com o cálculo ocupando a página) e aria-busy na área da tela.
  function busy(on) {
    let bar = document.getElementById("calcBar");
    if (!bar) { bar = document.createElement("i"); bar.id = "calcBar"; bar.className = "calc-bar"; bar.setAttribute("aria-hidden", "true"); document.querySelector("main .topbar")?.appendChild(bar); }
    bar.classList.toggle("on", on);
    const view = $("#view");
    if (on) view.setAttribute("aria-busy", "true"); else view.removeAttribute("aria-busy");
  }

  // Seletor de período: no topo (computador) ou numa linha própria abaixo do topo (celular, até 860px),
  // para o título não ser cortado e o mês aparecer inteiro.
  const mqPhone = window.matchMedia("(max-width: 860px)");
  function placePeriod() {
    const wrap = $("#periodWrap"), row = $("#periodBar"), actions = $(".top-actions");
    if (!wrap || !row || !actions) return;
    if (mqPhone.matches) { if (wrap.parentElement !== row) row.appendChild(wrap); }
    else if (wrap.parentElement !== actions) { const sx = actions.querySelector(".sx-btn"); if (sx) sx.after(wrap); else actions.prepend(wrap); }
    row.hidden = !mqPhone.matches || wrap.hidden;
  }
  mqPhone.addEventListener?.("change", placePeriod);

  const healTries = {};
  function healView(id, target) {
    const n = (healTries[id] = (healTries[id] || 0) + 1);
    if (n > 4) { renderError(new Error("Esta tela não carregou. Confira a internet e toque em Tentar de novo.")); return; }
    target.innerHTML = `<div class="loading"><div class="spinner"></div><h2>Carregando a tela…</h2><p>Buscando os arquivos novamente (tentativa ${n}).</p></div>`;
    const s = document.createElement("script");
    s.src = `app/views/${encodeURIComponent(id)}.js?r=${Date.now()}`;
    s.onload = () => { if (VIEWS[id]) healTries[id] = 0; rerender(); };
    s.onerror = () => setTimeout(rerender, 1500 * n);
    document.body.appendChild(s);
  }

  // Esqueleto da tela enquanto o motor lê a base (mostra o formato do que vem, em vez de só um círculo girando).
  function loadingMarkup() {
    const card = '<div class="sk sk-card"><i class="sk-line w40"></i><i class="sk-line big w70"></i><i class="sk-line w55"></i></div>';
    return `<div class="sk-wrap" role="status" aria-live="polite">
      <div class="sk-head"><div class="spinner"></div><div><h2>Conectando à base real</h2>
      <p>Lendo obras, sessões e resumos no Supabase. Na primeira abertura leva alguns segundos; depois o mês atual fica guardado no aparelho.</p></div></div>
      <div class="sk-grid">${card.repeat(4)}</div>
      <div class="sk sk-block"></div>
      <div class="sk-grid two"><div class="sk sk-block sm"></div><div class="sk sk-block sm"></div></div></div>`;
  }

  function renderError(err) {
    $("#view").innerHTML = `<div class="loading"><h2>Não foi possível ler os dados</h2><p>${esc(err.message || err)}</p>
      <p>Confira a conexão com a internet e se o login ainda é válido.</p><div><a class="btn primary" href="login.html">Entrar novamente</a> <button class="btn" onclick="location.reload()">Tentar de novo</button></div></div>`;
  }

  // ---------- valores sempre inteiros nos cartões ----------
  // Um valor grande (ex.: "R$ 21.012,09") num cartão estreito era cortado com "…". Agora a letra
  // diminui só o necessário (até 62%) para o número caber inteiro; abaixo disso segue o "…" com o valor no title.
  let fitQueued = false;
  function fitValues() {
    fitQueued = false;
    const els = [...document.querySelectorAll("#view .kpi .v, #view .mini .v")];
    if (!els.length) return;
    els.forEach(el => { if (el.dataset.fit) { el.style.fontSize = ""; delete el.dataset.fit; } });
    const sizes = els.map(el => (el.scrollWidth > el.clientWidth + 1 && el.clientWidth > 0 ? [el, el.clientWidth / el.scrollWidth, parseFloat(getComputedStyle(el).fontSize)] : null));
    sizes.forEach(x => {
      if (!x) return;
      const [el, ratio, base] = x;
      el.style.fontSize = `${Math.max(base * 0.62, Math.floor(base * ratio * 10) / 10).toFixed(1)}px`;
      el.dataset.fit = "1";
    });
  }
  function queueFit() { if (fitQueued) return; fitQueued = true; requestAnimationFrame(fitValues); }
  function wireFit() {
    const view = $("#view");
    if (!view || !window.MutationObserver) return;
    new MutationObserver(queueFit).observe(view, { childList: true, subtree: true });
    window.addEventListener("resize", queueFit);
    document.fonts?.ready?.then(queueFit);
  }

  // ---------- aviso rápido (toast) e voltar ao topo ----------
  // UBY.toast("Copiado") · UBY.toast("Não deu para salvar", "err") · tipos: ok (padrão), warn, err.
  function toast(message, kind = "ok", ms = kind === "ok" ? 3200 : 5000) {
    let box = document.getElementById("ubyToasts");
    if (!box) { box = document.createElement("div"); box.id = "ubyToasts"; box.className = "uby-toasts"; box.setAttribute("role", "status"); box.setAttribute("aria-live", "polite"); document.body.appendChild(box); }
    const el = document.createElement("div");
    el.className = `uby-toast ${kind}`;
    el.textContent = String(message ?? "");
    box.appendChild(el);
    requestAnimationFrame(() => el.classList.add("show"));
    const out = () => { el.classList.remove("show"); setTimeout(() => el.remove(), 260); };
    el.onclick = out;
    setTimeout(out, ms);
    return el;
  }
  /** Janelas no padrão da plataforma (no lugar de confirm, alert e prompt do navegador).
   *  if (!await UBY.confirm({ title, text, ok, danger })) return;   Esc, clique fora ou troca de tela = `dismiss` (não).
   *  UBY.alert({ title, text, copy });                              copy = texto já selecionado para copiar.
   *  const v = await UBY.prompt({ title, text, type, value });      null = desistiu. type "date" exige uma data.
   *  O robô da Spott não tem quem responda: recebe "não" na hora. */
  let dialogOpen = null;
  function dialog({ title = "", text = "", ok = "OK", cancel = "Cancelar", danger = false, dismiss = false, input = null, copy = null }, { yes: onYes, no: onNo }) {
    if (window.UBY_SPOTT_ROBOT === true) { console.warn(`Janela sem resposta (robô): ${title} ${text}`); return Promise.resolve(dismiss); }
    dialogOpen?.();
    return new Promise(resolve => {
      const back = document.activeElement;
      const wrap = document.createElement("div");
      wrap.className = "uby-confirm";
      wrap.innerHTML = `<div class="uby-confirm-box" role="${input ? "dialog" : "alertdialog"}" aria-modal="true" aria-labelledby="ubyConfirmT" aria-describedby="ubyConfirmD">
        <h2 id="ubyConfirmT">${esc(title)}</h2>
        <div id="ubyConfirmD">${String(text).split(/\n+/).filter(Boolean).map(p => `<p>${esc(p)}</p>`).join("")}</div>
        ${input ? `<input class="select" data-field type="${esc(input.type || "text")}" value="${esc(input.value || "")}" placeholder="${esc(input.placeholder || "")}" aria-labelledby="ubyConfirmT">` : ""}
        ${copy != null ? `<textarea class="select" data-field readonly rows="6" aria-labelledby="ubyConfirmT">${esc(copy)}</textarea>` : ""}
        <div class="uby-confirm-act">${onNo ? `<button type="button" class="btn" data-no>${esc(cancel)}</button>` : ""}<button type="button" class="btn ${danger ? "danger" : "primary"}" data-yes>${esc(ok)}</button></div></div>`;
      const no = wrap.querySelector("[data-no]"), yes = wrap.querySelector("[data-yes]"), field = wrap.querySelector("[data-field]");
      const close = answer => {
        if (dialogOpen !== leave) return;
        dialogOpen = null;
        document.removeEventListener("keydown", key, true);
        window.removeEventListener("hashchange", leave);
        wrap.remove();
        if (back?.isConnected) back.focus?.({ preventScroll: true });
        resolve(answer);
      };
      const leave = () => close(dismiss);
      const accept = () => {
        if (input?.type === "date" && !/^\d{4}-\d{2}-\d{2}$/.test(field.value)) { field.focus(); toast("Informe a data.", "warn"); return; }
        close(onYes(field ? field.value : ""));
      };
      const key = e => {
        if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); leave(); }
        else if (e.key === "Enter" && input && document.activeElement === field) { e.preventDefault(); accept(); }
        else if (e.key === "Tab") {
          e.preventDefault();
          const stops = [field, no, yes].filter(Boolean), at = stops.indexOf(document.activeElement);
          stops[(at + (e.shiftKey ? -1 : 1) + stops.length) % stops.length].focus();
        }
      };
      dialogOpen = leave;
      if (no) no.onclick = () => close(onNo());
      yes.onclick = accept;
      wrap.addEventListener("click", e => { if (e.target === wrap) leave(); });
      document.addEventListener("keydown", key, true);
      window.addEventListener("hashchange", leave);
      document.body.appendChild(wrap);
      (field || (danger ? no : yes)).focus();
      if (field && field.type !== "date") field.select();
    });
  }
  const confirmBox = (o = {}) => dialog({ title: "Confirmar", ok: "Confirmar", ...o }, { yes: () => true, no: () => false });
  const alertBox = (o = {}) => dialog({ title: "Aviso", ok: "Entendi", ...o }, { yes: () => false });
  const promptBox = ({ type, value, placeholder, ...o } = {}) => dialog({ title: "Informe", ok: "Salvar", ...o, dismiss: null, input: { type, value, placeholder } }, { yes: v => v, no: () => null });
  function wireTopButton() {
    const btn = document.createElement("button");
    btn.type = "button"; btn.className = "to-top"; btn.title = "Voltar ao topo"; btn.setAttribute("aria-label", "Voltar ao topo"); btn.textContent = "↑"; btn.hidden = true;
    btn.onclick = () => window.scrollTo({ top: 0, behavior: window.UBY_FX?.reduced?.() ? "auto" : "smooth" });
    document.body.appendChild(btn);
    let tick = false;
    window.addEventListener("scroll", () => {
      if (tick) return; tick = true;
      requestAnimationFrame(() => { tick = false; btn.hidden = window.scrollY < 900; });
    }, { passive: true });
  }

  // ---------- início ----------
  function start() {
    renderNav();
    const chip = document.querySelector(".brand .chip");
    if (chip) {
      const local = /^(127\.0\.0\.1|localhost|\[::1\])$/.test(location.hostname);
      chip.textContent = "LOCAL";
      chip.hidden = !local;
    }
    let savedTheme = "night"; // padrão escuro; quem já escolheu o claro continua no claro
    try { savedTheme = localStorage.getItem(THEME_KEY) || "night"; } catch (_) {}
    $("#refreshButton").insertAdjacentHTML("beforebegin", '<button class="btn theme-toggle" id="themeButton" type="button"></button>');
    placePeriod();
    applyTheme(savedTheme, false);
    $("#themeButton").onclick = () => {
      applyTheme(isNight() ? "light" : "night");
      rerender();
    };
    $("#menuButton").onclick = () => document.body.classList.toggle("menu-open");
    $("#logoutButton").onclick = () => {
      localStorage.removeItem("uby-auth-session-v1");
      localStorage.removeItem("uby-auth-profile-v1");
      try { window.UBY_SUPABASE?.signOut?.(); } catch (_) {}
      setTimeout(() => location.replace("login.html"), 300);
    };
    $("#refreshButton").onclick = () => { state.cache.clear(); state.full = false; state.api = null; state.status = null; obrasPromise = null; rerender(); connect(); };
    $("#periodSelect").onchange = event => {
      const value = event.target.value;
      state.period = value === "__acc__" ? "" : (value === state.months.at(-1) ? undefined : value);
      rerender();
    };
    wireGo();
    wireFit();
    wireTopButton();
    window.addEventListener("hashchange", route);
    route();
    connect();
    watchVersion();
  }

  // Aba aberta antes de uma publicação continua com os arquivos antigos (o GitHub Pages guarda o
  // index.html por até 10 min): confere a versão publicada e avisa para atualizar (11/12/2026).
  function watchVersion() {
    const sig = html => String(html).match(/app\/[\w\/.-]+\.js\?v=\d+/g) || [];
    const mine = new Set(sig([...document.scripts].map(s => s.getAttribute("src") || "").join(" ")));
    if (!mine.size) return;
    let shown = false;
    const check = async () => {
      if (shown || document.hidden) return;
      try {
        const res = await fetch(`index.html?nv=${Date.now()}`, { cache: "no-store" });
        if (!res.ok) return;
        const live = sig(await res.text());
        if (!live.length || live.every(f => mine.has(f))) return;
        shown = true;
        const bar = document.createElement("div");
        bar.style.cssText = "position:sticky;top:0;z-index:60;display:flex;gap:12px;align-items:center;justify-content:center;flex-wrap:wrap;padding:10px 16px;background:#e8fbf1;color:#0b5a36;border-bottom:1px solid #9be3bf;font-weight:600";
        bar.innerHTML = `<span>Há uma versão nova da plataforma publicada. Os números desta aba podem estar desatualizados.</span><button type="button" class="btn" style="font-weight:700">Atualizar agora</button>`;
        bar.querySelector("button").onclick = () => location.reload();
        document.body.prepend(bar);
      } catch (_) {}
    };
    setTimeout(check, 5000);
    setInterval(check, 5 * 60 * 1000);
    document.addEventListener("visibilitychange", () => { if (!document.hidden) check(); });
  }

  // O painel é da UBY: modelos nomeados com a UBY na frente e a P3 como
  // prestadora de serviço (gestora). Ativos só com gestão P3 ficam fora da UBY.
  const UBY_MODELS = ["uby", "hybrid", "third_party_management"];
  const MODEL_LABELS = {
    uby: "Ativo UBY",
    hybrid: "Ativo UBY híbrido",
    third_party_management: "Parceiro · royalty UBY (gestão P3)",
    management_only: "Só gestão P3 · fora da UBY",
    p3_society: "Sociedade P3 · fora da UBY"
  };
  const modelLabel = model => MODEL_LABELS[model] || "Ativo UBY";
  const isUbyModel = model => UBY_MODELS.includes(model || "uby");
  // Centro de custos de um carregador (Financeiro › Por estação). O nome da estação pode vir da obra
  // ("POSTO CENTRAL JK") ou das recargas ("UBY RECHARGE - CENTRAL JK"): a tela acha pelo workId.
  // Nome curto do carregador para cartões pequenos (usuário, 19/10/2026: "abrevia, coloca JK, RK ou Aurora").
  const shortStation = name => {
    const s = String(name || "").replace(/^UBY RECHARGE\s*-\s*/i, "").trim();
    const n = s.toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "");
    if (/robert\s*koch|malassise/.test(n)) return "RK";
    if (/central\s*jk/.test(n)) return /\bac\b/.test(n) ? "JK AC" : "JK";
    if (/aurora/.test(n)) return /\bac\b/.test(n) ? "Aurora AC" : /\bdc\b/.test(n) ? "Aurora DC" : "Aurora";
    return s.replace(/^(posto|shopping|mercado)\s+/i, "") || s;
  };
  const stationHref = (workId, station) => workId || station ? `#/financeiro/estacao/${encodeURIComponent(`${workId || ""}|${station || ""}`)}` : "";
  const stationLink = (workId, station, label = station) => {
    const href = stationHref(workId, station);
    return href ? `<a class="edit-link" href="${href}" title="Abrir o centro de custos deste carregador">${esc(label)}<span aria-hidden="true"> ↗</span></a>` : esc(label);
  };

  // ---------- atalhos entre telas (um lugar só: toda tela liga ao mesmo detalhe) ----------
  const unitHref = (workId, station) => workId && station ? `#/unidades/${encodeURIComponent(workId)}/${encodeURIComponent(station)}` : "#/unidades";
  // Endereço da ficha sem dado pessoal: no lugar da chave do cliente (que traz nome ou e-mail)
  // vai um código curto, que só a própria plataforma sabe desfazer com a lista de clientes aberta.
  const clientCode = key => { let a = 2166136261, b = 5381; const t = String(key); for (let i = 0; i < t.length; i++) { const c = t.charCodeAt(i); a = Math.imul(a ^ c, 16777619); b = (Math.imul(b, 33) + c) | 0; } return "~" + (a >>> 0).toString(36) + (b >>> 0).toString(36); };
  let clientCodes = null, clientCodesAt = "";
  const clientKey = token => {
    const t = String(token || "");
    if (t[0] !== "~") return t;
    const stamp = `${state.status?.loadedAt || ""}|${state.full}`;
    if (!clientCodes || clientCodesAt !== stamp) { clientCodes = new Map(); clientCodesAt = stamp; try { data("customerDirectory").list.forEach(c => clientCodes.set(clientCode(c.key), c.key)); } catch (_) {} }
    return clientCodes.get(t) || "";
  };
  const clientHref = key => key ? `#/clientes/todos/${clientCode(key)}` : "#/clientes/todos";
  const obraHref = (id, tab = "") => id ? `#/obras/obra/${encodeURIComponent(id)}${tab ? `/${tab}` : ""}` : "#/obras";
  const jump = (href, label, title = "") => `<a class="jump" href="${esc(href)}"${title ? ` title="${esc(title)}"` : ""}>${label}</a>`;
  const unitLink = (workId, station, label) => workId && station ? jump(unitHref(workId, station), label ?? esc(station), "Abrir este carregador") : (label ?? esc(station));
  const clientLink = (key, label) => key ? jump(clientHref(key), label, "Abrir a ficha deste cliente") : label;
  const obraLink = (id, label, tab = "") => id ? jump(obraHref(id, tab), label, "Abrir esta obra") : label;
  // Cartão, linha ou bloco inteiro clicável: `<article class="kpi" ${UBY.goAttr("#/financeiro")}>`.
  function goAttr(href, title = "") { return href ? ` data-go="${esc(href)}" tabindex="0" role="link"${title ? ` title="${esc(title)}"` : ""}` : ""; }
  function wireGo() {
    const inner = "a,button,input,select,textarea,label,summary,[contenteditable]";
    const open = (el, ev) => {
      const href = el.dataset.go;
      if (!href) return;
      if (ev.ctrlKey || ev.metaKey || ev.button === 1) { window.open(location.pathname + href, "_blank"); return; }
      if (/^#\//.test(href)) location.hash = href; else location.href = href;
    };
    document.addEventListener("click", ev => {
      const el = ev.target.closest?.("[data-go]");
      if (!el || ev.defaultPrevented || el.closest(".sx")) return; // a busca trata os seus
      const stop = ev.target.closest(inner);
      if (stop && stop !== el && el.contains(stop)) return;
      if (String(window.getSelection?.() || "").trim()) return; // selecionando texto não navega
      open(el, ev);
    });
    document.addEventListener("keydown", ev => {
      if (ev.key !== "Enter" && ev.key !== " ") return;
      const el = ev.target;
      if (!el?.matches?.("[data-go]") || el.matches("a,button,input,select,textarea")) return;
      ev.preventDefault();
      open(el, ev);
    });
  }

  window.UBY = { toast, confirm: confirmBox, alert: alertBox, prompt: promptBox, nightify, isNight, unitHref, unitLink, clientHref, clientKey, clientLink, obraHref, obraLink, goAttr, jump, nav: NAV, routes: ROUTES, icon: ico, shortStation, start, checkCloudSession, state, fmt, esc, delta, kpi, mini, chart, baseChartOptions, PALETTE, data, periodArg, obras, obrasEdit, sha1, rerender, modelLabel, isUbyModel, stationHref, stationLink,
    register: (id, view) => { VIEWS[id] = view; }, go: hash => { location.hash = hash; }, ROUTES };
})();
