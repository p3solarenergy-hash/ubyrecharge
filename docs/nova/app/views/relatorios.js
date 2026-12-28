/* Gerador de relatórios — Gestão e governança.
   Camada 1: unificado da operação (só o resultado da rede). Camada 2: individual por carregador.
   Mais extratos dos cotistas. Prévia na própria tela; abrir em outra aba / imprimir / PDF. */
(function () {
  "use strict";
  const { esc } = UBY;
  const ui = { kind: "unificado", month: "", station: "", investor: "", includeOutside: false, html: "" };

  const TYPES = [
    ["unificado", "Unificado da operação", "Rede inteira: operação por carregador, DRE, impostos, fundo de reserva e compensação de prejuízo. Não mostra cotistas: o de cada um sai no extrato individual."],
    ["carregador", "Individual por carregador", "Um ponto: operação, resultado detalhado (energia, custos, matriz, gestão, área) e destinação conforme o modelo — UBY, parceiro, só gestão ou sociedade."],
    ["area", "Prestação de contas à área", "Para o dono do local: reembolso da energia (kWh vendidos × tarifa, quando o ponto usa a energia do local), participação sobre o faturamento, acumulado e linha do tempo."],
    ["reembolso", "Cobrança de reembolso de energia", "Para quem usa o medidor do carregador (ex.: lava car): kWh reembolsados × tarifa da Copel do mês, em uma página simples para enviar e cobrar."],
    ["todos", "Todos os carregadores", "Um relatório individual por carregador, todos no mesmo documento (uma página cada)."],
    ["cotista", "Extrato do cotista", "Mês a mês de um cotista: pool, cotas habilitadas, valor por cota, repasse, retorno e payback."],
    ["cotistas", "Extratos de todos os cotistas", "Um extrato por cotista no mesmo documento."]
  ];

  function render(target) {
    const months = (UBY.state.months || []).slice().reverse();
    const stations = UBY.data("financeStations");
    const inv = UBY.data("investorDistribution");
    if (!ui.month && ui.kind !== "unificado") ui.month = months[0] || "";
    if (!ui.station && stations.length) { const first = stations.find(s => UBY.isUbyModel(s.model)) || stations[0]; ui.station = `${first.workId}|${first.station}`; }
    if (!ui.investor && inv.investors.length) ui.investor = inv.investors[0].name;
    const needsMonth = ["unificado", "carregador", "todos", "area", "reembolso"].includes(ui.kind);
    const allowAcc = ui.kind === "unificado";
    const type = TYPES.find(t => t[0] === ui.kind);
    // Sem o dado de que o relatório depende, avisa em vez de gerar um documento vazio.
    const needsSomething = !months.length ? "Ainda não há meses com recargas importadas para gerar relatórios."
      : ["cotista", "cotistas"].includes(ui.kind) && !inv.investors.length ? "Nenhum cotista cadastrado ainda. Cadastre em Parâmetros e custos → Cotas e impostos."
      : ["carregador", "area", "todos"].includes(ui.kind) && !stations.length ? "Nenhum carregador com base financeira ainda." : "";

    target.innerHTML = `
      <div class="hero"><div><p class="eyebrow">Gestão e governança</p><h1>Gerador de relatórios</h1>
        <p class="lead">Relatórios oficiais a partir do motor financeiro auditado: o unificado com o resultado da operação, o extrato individual de cada cotista e o individual de cada carregador para acompanhar o ponto ou prestar contas ao parceiro e à área.</p></div>
        <div class="callout"><strong>Prévia para aprovação</strong><small>Os relatórios saem marcados como prévia até a competência ser aprovada/paga em <a href="#/parametros/fechamento">Fechamento do mês</a>. Lance os impostos em <a href="#/parametros/cotas">Cotas e impostos</a> antes dos repasses. As versões finais publicadas ficam em <a href="#/arquivo">Documentos publicados</a>.</small></div></div>
      <section class="section"><div class="section-head"><div><p class="kicker">1 · Tipo</p><h2>Qual relatório você precisa?</h2></div></div>
        <div class="rep-types" id="repKind">${TYPES.map(([v, l, d]) => `<button type="button" data-v="${v}" class="rep-type ${ui.kind === v ? "on" : ""}" aria-pressed="${ui.kind === v}"><strong>${esc(l)}</strong><small>${esc(d)}</small></button>`).join("")}</div>
      </section>
      <section class="section"><div class="section-head"><div><p class="kicker">2 · ${esc(type[1])}</p><h2>Escolha o período e gere</h2><p>${esc(type[2])}</p></div></div>
        <div class="toolbar" style="margin:0;flex-wrap:wrap;gap:10px">
          ${needsMonth ? `<label>Competência <select class="select" id="repMonth">${allowAcc ? `${months.length > 1 ? `<optgroup label="Consolidado do início até o fechamento de…">${months.slice(1).map(m => `<option value="until:${m}" ${ui.month === `until:${m}` ? "selected" : ""}>Consolidado até ${esc(UBY.state.api.monthName(m))}</option>`).join("")}</optgroup>` : ""}<optgroup label="Todo o período"><option value="" ${ui.month === "" ? "selected" : ""}>Acumulado (até hoje)</option></optgroup><optgroup label="Um mês">` : ""}${months.map(m => `<option value="${m}" ${m === ui.month ? "selected" : ""}>${esc(UBY.state.api.monthName(m))}</option>`).join("")}${allowAcc ? "</optgroup>" : ""}</select></label>` : ""}
          ${ui.kind === "carregador" || ui.kind === "area" || ui.kind === "reembolso" ? `<label>Carregador <select class="select" id="repStation">
            <optgroup label="Operação UBY e parceiros">${stations.filter(s => UBY.isUbyModel(s.model)).map(s => `<option value="${esc(`${s.workId}|${s.station}`)}" ${ui.station === `${s.workId}|${s.station}` ? "selected" : ""}>${esc(s.station)}</option>`).join("")}</optgroup>
            <optgroup label="Fora da UBY (só gestão P3 / sociedade)">${stations.filter(s => !UBY.isUbyModel(s.model)).map(s => `<option value="${esc(`${s.workId}|${s.station}`)}" ${ui.station === `${s.workId}|${s.station}` ? "selected" : ""}>${esc(s.station)}</option>`).join("")}</optgroup></select></label>` : ""}
          ${ui.kind === "todos" ? `<label><input type="checkbox" id="repOutside" ${ui.includeOutside ? "checked" : ""}> incluir carregadores fora da UBY</label>` : ""}
          ${ui.kind === "cotista" ? `<label>Cotista <select class="select" id="repInvestor">${inv.investors.map(i => `<option ${ui.investor === i.name ? "selected" : ""}>${esc(i.name)}</option>`).join("")}</select></label>` : ""}
          <span class="spacer"></span>
          ${ui.kind === "carregador" || ui.kind === "area" ? `<a class="btn link-btn" href="${UBY.stationHref(...ui.station.split("|"))}" title="Abrir o resultado deste carregador na tela">Ver na tela</a>` : ""}${ui.kind === "cotista" || ui.kind === "cotistas" ? `<a class="btn link-btn" href="#/financeiro/investidores" title="Abrir a apuração dos cotistas na tela">Ver na tela</a>` : ""}${ui.kind === "unificado" ? `<a class="btn link-btn" href="#/financeiro/dre" title="Abrir a DRE na tela">Ver na tela</a>` : ""}
          <button class="btn primary" id="repGen" type="button" ${needsSomething ? "disabled" : ""}>Gerar prévia</button>
          <button class="btn" id="repOpen" type="button" ${ui.html ? "" : "disabled"}>Abrir em nova aba</button>
          <button class="btn" id="repPrint" type="button" ${ui.html ? "" : "disabled"}>Imprimir / PDF</button>
        </div>
      </section>
      <section class="section" style="padding:0;overflow:hidden">
        ${ui.html ? `<iframe id="repFrame" class="rep-frame" title="Prévia do relatório"></iframe>` : `<div class="note" style="margin:18px">${needsSomething ? esc(needsSomething) : `Escolha o tipo e clique em "Gerar prévia". O documento aparece aqui, pronto para imprimir ou salvar em PDF.`}</div>`}
      </section>`;

    const $ = s => target.querySelector(s);
    target.querySelectorAll("#repKind button").forEach(b => b.onclick = () => { ui.kind = b.dataset.v; ui.html = ""; if (ui.kind !== "unificado" && (ui.month === "" || /^until:/.test(ui.month))) ui.month = months[0] || ""; render(target); });
    if ($("#repMonth")) $("#repMonth").onchange = e => { ui.month = e.target.value; ui.html = ""; render(target); };
    if ($("#repStation")) $("#repStation").onchange = e => { ui.station = e.target.value; ui.html = ""; render(target); };
    if ($("#repInvestor")) $("#repInvestor").onchange = e => { ui.investor = e.target.value; ui.html = ""; render(target); };
    if ($("#repOutside")) $("#repOutside").onchange = e => { ui.includeOutside = e.target.checked; ui.html = ""; };
    $("#repGen").onclick = () => {
      const [workId, station] = ui.station.split("|");
      try {
        const until = /^until:\d{4}-\d{2}$/.test(ui.month) ? ui.month.slice(6) : "";
        ui.html = UBY.reports.build(ui.kind, { month: until ? "" : ui.month, until, workId, station, name: ui.investor, includeOutside: ui.includeOutside });
      } catch (err) { ui.html = `<p style="font-family:Inter,Arial;padding:24px">Não foi possível gerar: ${esc(err.message)}</p>`; }
      render(target);
    };
    if ($("#repOpen")) $("#repOpen").onclick = () => UBY.reports.open(ui.html);
    const frame = $("#repFrame");
    if (frame) {
      frame.srcdoc = ui.html;
      frame.onload = () => { try { frame.style.height = Math.max(800, frame.contentDocument.documentElement.scrollHeight + 20) + "px"; } catch (_) {} };
      // O nome sugerido ao salvar em PDF vem do título da página principal; empresta o título do relatório durante a impressão.
      $("#repPrint").onclick = () => {
        const old = document.title;
        try {
          document.title = frame.contentDocument.title || old;
          window.addEventListener("afterprint", () => { document.title = old; }, { once: true });
          frame.contentWindow.focus(); frame.contentWindow.print();
        } catch (_) { document.title = old; UBY.reports.open(ui.html); }
      };
    }
  }

  UBY.register("relatorios", { render });
})();
