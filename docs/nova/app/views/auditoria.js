/* Auditoria do motor financeiro — v2 × plataforma original, antes de qualquer número oficial mudar. */
(function () {
  "use strict";
  const { fmt, esc, kpi } = UBY;
  const ui = { open: "" };

  const signed = v => `${v > 0 ? "+" : ""}${fmt.brl(v)}`;
  const cls = v => (Math.abs(v) < 0.005 ? "neutral" : v > 0 ? "ok" : "bad");
  const pb = m => (m > 0 ? `${fmt.n1(m)} meses` : "—");
  const FLAG_LABEL = {
    "fatura-copiada": "Fatura Copel igual à do mês de origem (copiada ao abrir o mês) — não entra como fatura do mês",
    "fatura-herdada": "Mês sem configuração própria: fatura antiga não é reaproveitada",
    "avulso-herdado": "Custo/receita avulso de outro mês não é reaproveitado",
    "antes-da-primeira-config": "Mês anterior à primeira configuração salva: usa a primeira, não a mais recente",
    "energia-por-fatura": "Energia calculada pelas faturas lançadas (pela data de leitura)",
    "energia-estimada": "Parte da energia ainda é estimativa: falta lançar a fatura dos últimos dias",
    "energia-media-do-mes": "Energia projetada pela média do mês (fatura ainda parcial)",
    "energia-parcial": "Fatura de energia cobre só parte do mês"
  };
  // Só estes pedem ação do gestor; os demais são informativos.
  const FLAG_ACTION = new Set(["energia-estimada", "energia-media-do-mes", "energia-parcial", "fatura-copiada", "fatura-herdada", "avulso-herdado"]);
  const FIELD_LABEL = { revenue: "Faturamento de recargas", totalRevenue: "Faturamento total", energyCost: "Energia", localExtraCosts: "Custos próprios do carregador", matrizCost: "Custos da matriz",
    extraCosts: "Custos extras", taxes: "Impostos", management: "Gestão P3", platform: "App / plataforma", ubyRoyalty: "Royalty UBY", areaParticipation: "Repasse da área",
    operationNet: "Resultado operacional", ubyNet: "Resultado UBY", p3SocietyProfit: "Sociedade P3", partnerShare: "Parte do parceiro", saRetention: "Reserva", investorDistribution: "Distribuição aos cotistas",
    partnerInvestorDistribution: "Distribuição do parceiro", paybackBase: "Base do payback", totalOperatingCost: "Custo total" };
  const mName = mk => { try { return UBY.state.api.monthName(mk) || mk; } catch (_) { return mk; } };

  function render(target) {
    const full = UBY.state.full;
    const parity = UBY.data("financeV2Parity");
    const impact = UBY.data("financeV2Impact");
    const speed = parity.v2Ms > 0 ? parity.legacyMs / parity.v2Ms : 0;
    const netSpeed = parity.v2NetMs > 0 ? parity.legacyNetMs / parity.v2NetMs : 0;
    const d = impact.all.delta;
    // ---- Situação em linguagem de gestor: o que está certo, o que pede atenção e onde corrigir ----
    const stations = UBY.data("financeStations");
    const keyOf = name => { const st = stations.find(x => x.station === name); return st ? `${st.workId}|${st.station}` : ""; };
    const energyHref = name => keyOf(name) ? `#/parametros/energia/${encodeURIComponent(keyOf(name))}` : "#/parametros/energia";
    // Avulso herdado se confere nos custos do carregador; o resto, nas faturas de energia.
    const flagHref = f => f.flags.every(x => x === "avulso-herdado") && keyOf(f.station) ? `#/parametros/carregador/${encodeURIComponent(keyOf(f.station))}//${f.monthKey}` : energyHref(f.station);
    let inv = null, matrix = null;
    try { inv = UBY.data("investorDistribution"); } catch (_) {}
    try { matrix = UBY.data("matrix", UBY.state.months.at(-1)); } catch (_) {}
    const actionFlags = impact.flags.map(f => ({ ...f, flags: f.flags.filter(x => FLAG_ACTION.has(x)) })).filter(f => f.flags.length);
    const estimated = impact.flags.filter(f => f.flags.some(x => /^energia-(estimada|media-do-mes|parcial)$/.test(x)));
    const copied = impact.flags.filter(f => f.flags.some(x => /^(fatura-copiada|fatura-herdada|avulso-herdado)$/.test(x)));
    const parityOk = parity.diffCount === 0 && !parity.netDiffs.length;
    const diffPairs = new Set(parity.diffs.map(x => `${x.station}|${x.monthKey}`));
    const invoicePairs = new Set(impact.flags.filter(f => f.flags.includes("energia-por-fatura")).map(f => `${f.station}|${f.monthKey}`));
    const diffWithInvoice = [...diffPairs].filter(k => invoicePairs.has(k)).length;
    const item = (level, title, text, href = "", action = "") => `<div class="aud-item ${level}"><span class="ico" aria-hidden="true">${level === "ok" ? "✓" : level === "bad" ? "✕" : "!"}</span>
      <div><strong>${title}</strong><small>${text}</small></div>${href.startsWith("@") ? `<button class="btn" type="button" data-scroll="${href.slice(1)}">${action} ↓</button>` : href ? `<a class="btn link-btn" href="${href}">${action} →</a>` : "<span></span>"}</div>`;
    const status = [
      inv ? (inv.valid ? item("ok", "Distribuição aos cotistas fecha", `O que foi dividido entre os cotistas (${fmt.brl(inv.totalAllocated)}) é igual ao pool apurado (${fmt.brl(inv.totalPool)}).`, "#/financeiro/investidores", "Ver cotistas")
        : item("bad", "Distribuição aos cotistas não fecha", `Dividido entre os cotistas: ${fmt.brl(inv.totalAllocated)} · pool apurado: ${fmt.brl(inv.totalPool)}. Revise as cotas e as datas de aporte.`, "#/parametros/cotas", "Corrigir cotas")) : "",
      inv ? (inv.taxRatePct ? item("ok", "Impostos cadastrados", `Alíquota de ${fmt.pct1(inv.taxRatePct)} sobre o recebido pela UBY (ou a guia lançada no mês).`, "#/parametros/cotas", "Ver impostos")
        : item("warn", "Impostos ainda não cadastrados", "Sem alíquota ou guia, o resultado e o repasse aos cotistas saem sem imposto.", "#/parametros/cotas", "Cadastrar")) : "",
      matrix && matrix.summary ? (matrix.summary.pending > 0.009 ? item("warn", "Custo central sem destino", `${fmt.brl(matrix.summary.pending)} de custos centrais de ${esc(matrix.label)} ainda não foram rateados a nenhum carregador.`, "#/parametros/matriz", "Revisar rateio")
        : item("ok", "Custos centrais 100% rateados", `${fmt.brl(matrix.summary.allocated)} de ${esc(matrix.label)} distribuídos entre os carregadores de destino.`, "#/financeiro/matriz", "Ver rateio")) : "",
      estimated.length ? item("warn", `Energia estimada em ${fmt.int(estimated.length)} mês(es) de carregador`, `O custo de energia destes meses ainda usa estimativa ou fatura parcial; o resultado acerta quando a fatura for lançada. ${esc([...new Set(estimated.map(f => f.station))].slice(0, 3).join(" · "))}`, energyHref(estimated.at(-1).station), "Lançar fatura")
        : item("ok", "Energia pelas faturas lançadas", "Nenhum mês depende de estimativa de energia.", "#/parametros/energia", "Ver faturas"),
      copied.length ? item("warn", `${fmt.int(copied.length)} mês(es) com fatura ou custo avulso copiado de outro mês`, "O motor não reaproveita esses valores (para não contar duas vezes). Confira se o mês tem a fatura e os avulsos próprios.", energyHref(copied.at(-1).station), "Conferir") : "",
      parityOk ? item("ok", "Motor novo reproduz a plataforma antiga", `Com as correções desligadas, ${fmt.int(parity.checked)} combinações carregador × mês batem ao centavo.`)
        : item("warn", "Motor novo e plataforma antiga não batem em tudo", `${fmt.int(parity.diffCount)} valor(es) diferentes em ${fmt.int(diffPairs.size)} mês(es) de carregador${diffWithInvoice ? `, ${fmt.int(diffWithInvoice)} deles em meses com fatura de energia lançada (recurso que a plataforma antiga não tinha)` : ""}. Os números oficiais das telas são os do motor novo; a lista completa está no item 1 abaixo.`, "@aud-paridade", "Ver diferenças")
    ].filter(Boolean).join("");
    const attention = (status.match(/aud-item (warn|bad)/g) || []).length;

    target.innerHTML = `
      <div class="hero"><div><p class="eyebrow">Gestão e governança · motor financeiro v2</p><h1>Auditoria do motor financeiro</h1>
        <p class="lead">O motor novo refaz todas as contas da plataforma original. Primeiro prova que chega aos mesmos centavos com a regra antiga; depois mostra, correção por correção, quanto cada ajuste muda o resultado. Nada aqui altera números oficiais nem grava na base.</p></div>
        <div class="callout"><strong>${attention ? `${attention} ponto(s) pedem sua atenção` : "Tudo conferido, nada a corrigir"}</strong>
          <small>${fmt.int(parity.checked)} combinações carregador × mês conferidas · ${parity.netMonths} competências da rede${full ? "" : " · histórico completo ainda carregando"}</small></div></div>

      <section class="section"><div class="section-head"><div><p class="kicker">Situação</p><h2>O que está certo e o que precisa de você</h2><p>Verde: conferido. Amarelo ou vermelho: tem um botão que leva direto para onde se corrige.</p></div></div>
        <div class="aud-status">${status}</div>
      </section>

      <section class="section" id="aud-paridade"><div class="section-head"><div><p class="kicker">1 · Comparação com a plataforma antiga</p><h2>O motor novo, com a regra antiga, chega aos mesmos números?</h2>
          <p>Todas as correções desligadas; cada valor de cada carregador e o resultado mensal da rede são comparados ao centavo com a plataforma original.</p></div></div>
        <div class="grid g4">
          ${kpi("Divergências por carregador", fmt.int(parity.diffCount), parity.diffCount ? "valores com mais de meio centavo de diferença" : "idêntico ao centavo", "", parity.diffCount ? "bad" : "lead")}
          ${kpi("Divergências na rede", fmt.int(parity.netDiffs.length), `${parity.netMonths} competências comparadas`, "", parity.netDiffs.length ? "bad" : "")}
          ${kpi("Velocidade por carregador", speed ? `${fmt.n1(speed)}× mais rápido` : "—", `${fmt.int(parity.legacyMs)} ms → ${fmt.int(parity.v2Ms)} ms`)}
          ${kpi("Velocidade da rede mensal", netSpeed ? `${fmt.n1(netSpeed)}× mais rápido` : "—", `${fmt.int(parity.legacyNetMs)} ms → ${fmt.int(parity.v2NetMs)} ms`)}
        </div>
        ${parity.diffCount ? `<div class="table-wrap" style="margin-top:12px;max-height:280px"><table><thead><tr><th>Carregador</th><th>Mês</th><th>Valor</th><th class="num">Plataforma antiga</th><th class="num">Motor novo</th><th class="num">Diferença</th></tr></thead>
          <tbody>${parity.diffs.map(x => `<tr${keyOf(x.station) ? UBY.goAttr(UBY.stationHref(...keyOf(x.station).split("|")), "Abrir o resultado deste carregador") : ""}><td>${esc(x.station)}</td><td>${esc(mName(x.monthKey))}</td><td>${esc(FIELD_LABEL[x.field] || x.field)}</td><td class="num">${fmt.brl(x.legacy)}</td><td class="num">${fmt.brl(x.v2)}</td><td class="num"><span class="badge ${cls(x.v2 - x.legacy)}">${signed(x.v2 - x.legacy)}</span></td></tr>`).join("")}</tbody></table></div>
          ${parity.diffCount > parity.diffs.length ? `<p class="source-line">Mostrando as primeiras ${fmt.int(parity.diffs.length)} de ${fmt.int(parity.diffCount)} diferenças.</p>` : ""}` : ""}
        ${parity.netDiffs.length ? `<div class="table-wrap" style="margin-top:12px"><table><thead><tr><th>Competência</th><th class="num">Resultado da rede · plataforma antiga</th><th class="num">Resultado da rede · motor novo</th><th class="num">Diferença</th></tr></thead><tbody>${parity.netDiffs.map(x => `<tr><td>${esc(mName(x.monthKey))}</td><td class="num">${fmt.brl(x.legacy)}</td><td class="num">${fmt.brl(x.v2)}</td><td class="num"><span class="badge ${cls(x.v2 - x.legacy)}">${signed(x.v2 - x.legacy)}</span></td></tr>`).join("")}</tbody></table></div>` : ""}
      </section>

      <section class="section"><div class="section-head"><div><p class="kicker">2 · Impacto total</p><h2>Todas as correções juntas × regra original</h2><p>Acumulado de todas as competências.</p></div></div>
        <div class="grid g5">
          ${[["Resultado da rede", "result"], ["Resultado distribuível", "distributable"], ["Pool dos cotistas", "investorPool"], ["Resultado dos ativos UBY", "ownedNet"], ["Resultado UBY + royalties", "ubyNet"]]
            .map(([l, k]) => kpi(l, fmt.brl(impact.base[k] + d[k]), `original ${fmt.brl(impact.base[k])} · <span class="badge ${cls(d[k])}">${signed(d[k])}</span>`)).join("")}
        </div>
        ${stationTable(impact.stationsAll)}
      </section>

      <section class="section"><div class="section-head"><div><p class="kicker">3 · Correção por correção</p><h2>O que cada ajuste muda</h2><p>Cada correção ligada sozinha. Clique para ver os carregadores afetados.</p></div></div>
        <div class="list">${impact.each.map(fx => {
          const dd = fx.delta;
          const moved = Object.values(dd).some(v => Math.abs(v) > 0.005) || fx.stations.length;
          return `<div class="list-row" style="display:block;white-space:normal">
            <button class="btn ghost" data-fix="${esc(fx.key)}" type="button" style="width:100%;display:flex;justify-content:space-between;align-items:center;height:auto;padding:6px 0;border:0;text-align:left">
              <span><strong style="color:var(--uby-ink)">${esc(fx.label)}</strong><br><small>${moved ? `${fx.stations.length} carregador(es) com mudança` : "sem efeito nos dados atuais"}</small></span>
              <span style="display:flex;gap:6px;flex-wrap:wrap;justify-content:flex-end">
                <span class="badge ${cls(dd.result)}">rede ${signed(dd.result)}</span>
                <span class="badge ${cls(dd.investorPool)}">cotistas ${signed(dd.investorPool)}</span>
                <span class="badge ${cls(dd.ubyNet)}">UBY ${signed(dd.ubyNet)}</span></span></button>
            ${ui.open === fx.key ? stationTable(fx.stations) : ""}</div>`;
        }).join("")}</div>
      </section>

      <div class="split" style="margin-bottom:18px">
        <section class="section" style="margin:0"><div class="section-head"><div><p class="kicker">4 · Distribuição</p><h2>Resultado da rede por competência</h2>
            <p>Com a correção, prejuízo acumulado é compensado antes de reservas e cotistas. Início da distribuição: ${esc(mName(impact.distributionStartMonth))} · cota ${fmt.brl(impact.quotaValue)} (configuráveis em <a href="#/parametros/cotas">Cotas, impostos e rodadas</a>).</p></div></div>
          <div class="table-wrap"><table><thead><tr><th>Competência</th><th class="num">Resultado</th><th class="num">Prejuízo a compensar</th><th class="num">Distribuível antes</th><th class="num">Distribuível agora</th><th class="num">Cotistas antes</th><th class="num">Cotistas agora</th></tr></thead>
            <tbody>${impact.networkMonths.after.map((m, i) => { const b = impact.networkMonths.before[i] || {}; return `<tr><td>${esc(UBY.state.api.monthName(m.monthKey))}</td><td class="num">${fmt.brl(m.result)}</td><td class="num">${m.carryIn < 0 ? fmt.brl(m.carryIn) : "—"}</td>
              <td class="num">${fmt.brl(b.distributable || 0)}</td><td class="num"><strong>${fmt.brl(m.distributable)}</strong></td><td class="num">${fmt.brl(b.investorPool || 0)}</td><td class="num"><strong>${fmt.brl(m.investorPool)}</strong></td></tr>`; }).join("")}</tbody></table></div>
        </section>
        <section class="section" style="margin:0"><div class="section-head"><div><p class="kicker">5 · Pontos para conferir</p><h2>Alertas que pedem conferência</h2></div></div>
          ${actionFlags.length ? `<div class="list" style="max-height:300px;overflow:auto">${actionFlags.slice().reverse().map(f => `<div class="list-row"${UBY.goAttr(flagHref(f), "Abrir onde isto se corrige")} style="display:block;white-space:normal"><strong style="color:var(--uby-ink)">${esc(f.station)}</strong> <small>${esc(mName(f.monthKey))}</small><br>${f.flags.map(x => `<small>• ${esc(FLAG_LABEL[x] || x)}</small>`).join("<br>")}</div>`).join("")}</div>
            <p class="source-line">Clique no alerta para abrir onde ele se corrige. ${fmt.int(impact.flags.length - actionFlags.length)} mês(es) só com energia calculada por fatura (normal) não aparecem aqui.</p>` : `<div class="note">Nenhum mês com estimativa de energia, fatura ou avulso reaproveitado de outro mês.</div>`}
          <h3 style="margin:14px 0 6px">Locais com mais de um carregador</h3>
          <p class="source-line" style="margin-top:0">O peso "por potência" divide a potência cadastrada do local entre os carregadores UBY dele. Confira se a potência abaixo é o total do local (ex.: 2 × 7 kW = 14 kW).</p>
          ${impact.multiChargerSites.length ? `<div class="list">${impact.multiChargerSites.map(w => `<div class="list-row"${UBY.goAttr(UBY.obraHref(w.workId), "Abrir esta obra")} style="display:block;white-space:normal"><strong style="color:var(--uby-ink)">${esc(w.workName)}</strong> · potência cadastrada <strong>${fmt.n1(w.power)} kW</strong><br><small>${w.chargers.map(c => `${esc(c.station)} (${esc(String(c.kind).toUpperCase())}${c.included ? "" : ", fora da UBY"})`).join(" · ")}</small></div>`).join("")}</div>` : `<div class="note">Nenhum local com mais de um carregador.</div>`}
        </section>
      </div>
      <details class="aud-tech"><summary>Detalhe técnico (para o desenvolvedor)</summary><p class="source-line">Motor v2: app/finance-core.js (contas puras) + adaptador em app/motor-api.js (cache por carregador × mês). Regra original: financeForCharges(), matrizCostItemsForRow() e networkUnifiedReportModel() de recargas_app.js.</p></details>`;

    target.querySelectorAll("[data-scroll]").forEach(b => b.onclick = () => document.getElementById(b.dataset.scroll)?.scrollIntoView({ behavior: "smooth", block: "start" }));
    target.querySelectorAll("[data-fix]").forEach(b => b.onclick = () => { ui.open = ui.open === b.dataset.fix ? "" : b.dataset.fix; render(target); });
  }

  function stationTable(rows) {
    if (!rows.length) return `<div class="note" style="margin-top:10px">Nenhum carregador muda.</div>`;
    const cell = ([a, b], money = true) => { const f = money ? fmt.brl : pb; const dl = b - a; return `<td class="num">${f(a)}${Math.abs(dl) > 0.005 ? `<br><strong>${f(b)}</strong>` : ""}</td>`; };
    return `<div class="table-wrap" style="margin-top:12px;max-height:360px"><table><thead><tr><th>Carregador</th><th class="num">Resultado operação</th><th class="num">Resultado UBY</th><th class="num">Energia</th><th class="num">Matriz</th><th class="num">Payback</th><th class="num">Retorno ao mês</th></tr></thead>
      <tbody>${rows.map(r => { const st = UBY.data("financeStations").find(x => x.station === r.station); return `<tr${st ? UBY.goAttr(UBY.stationHref(st.workId, st.station), "Abrir o resultado deste carregador") : ""}><td><strong>${esc(r.station)}</strong><small>${esc(r.workName || "")} · ${esc(UBY.modelLabel(r.model))}</small></td>${cell(r.operationNet)}${cell(r.ubyNet)}${cell(r.energyCost)}${cell(r.matrizCost)}${cell(r.paybackMonths, false)}
        <td class="num">${fmt.pct1(r.roiMonthly[0])}${Math.abs(r.roiMonthly[1] - r.roiMonthly[0]) > 0.005 ? `<br><strong>${fmt.pct1(r.roiMonthly[1])}</strong>` : ""}</td></tr>`; }).join("")}</tbody></table></div>
      <p class="source-line">Em cada célula: valor original em cima e, quando muda, o valor corrigido em negrito.</p>`;
  }

  UBY.register("auditoria", { render });
})();
