/* Financeiro e fechamento por competência — leitura das mesmas regras de financeiro.html. */
(function () {
  "use strict";
  const { fmt, esc, kpi, mini } = UBY;
  const TABS = [["resultado", "Resultado"], ["estacao", "Por estação"], ["destinos", "Destinos do resultado"], ["dre", "DRE e fechamento"], ["matriz", "Custos centrais e rateio"],
    ["caixa", "Caixa e documentos"], ["investidores", "Investidores"], ["fechamentos", "Fechamentos arquivados"]];
  const docsCache = new Map();
  const ui = { station: "", reportsFilter: "all" };
  let reports = null, reportsKey = "";

  // Cartão de indicador clicável: leva para a tela onde o número nasce ou é detalhado.
  const kgo = (href, title, html) => html.replace(/^<article class="kpi/, `<article${UBY.goAttr(href, title)} class="kpi`);
  const mgo = (href, title, html) => html.replace(/^<div class="mini/, `<div${UBY.goAttr(href, title)} class="mini`);
  // Cor do tema em uso (claro ou night) para as linhas dos gráficos que precisam contrastar com o fundo.
  const cssVar = (name, fallback) => getComputedStyle(document.documentElement).getPropertyValue(name).trim() || fallback;
  const lastMonth = () => UBY.state.months.at(-1) || "";
  const closeHref = mk => `#/parametros/fechamento/-//${mk || lastMonth()}`;
  const payHref = mk => `#/parametros/pagamentos/-//${mk || lastMonth()}`;
  const paybackShort = m => !m || !Number.isFinite(m) ? "—" : m < 12 ? `${UBY.fmt.n1(m)} meses` : `${UBY.fmt.n1(m / 12)} anos`;
  const paybackLabel = m => !m || !Number.isFinite(m) ? "—" : m < 12 ? `${UBY.fmt.n1(m)} meses` : `${UBY.fmt.n1(m / 12)} anos (${Math.round(m)} meses)`;

  // ---------- Por estação ----------
  function estacao(mk) {
    const all = UBY.data("financeStations");
    const list = [...all.filter(s => UBY.isUbyModel(s.model)), ...all.filter(s => !UBY.isUbyModel(s.model))];
    // Vindo de um link (#/financeiro/estacao/<obra|estação>): acha a estação pela obra, mesmo com o nome da obra.
    if (ui.stationWant && list.length) { // só consome o link depois que a lista de estações carregou
      const [wid, st] = ui.stationWant.split("|");
      const norm = v => String(v || "").toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/^uby recharge\s*-\s*/, "").replace(/[^a-z0-9]+/g, " ").trim();
      const same = list.filter(s => String(s.workId) === String(wid));
      const hit = same.find(s => norm(s.station) === norm(st)) || (same.length === 1 ? same[0] : null)
        || same.find(s => norm(s.station).includes(norm(st)) || norm(st).includes(norm(s.station))) || (st ? list.find(s => norm(s.station) === norm(st)) : null);
      if (hit) ui.station = `${hit.workId}|${hit.station}`;
      ui.stationWant = "";
    }
    if (!list.some(s => `${s.workId}|${s.station}` === ui.station)) ui.station = list[0] ? `${list[0].workId}|${list[0].station}` : "";
    const [workId, station] = ui.station.split("|");
    const s = UBY.data("stationFinance", workId, station, mk || UBY.state.months.at(-1));
    if (!s || !s.finance) return `<section class="section"><div class="note">Sem dados financeiros para esta estação no período.</div></section>`;
    const f = s.finance, st = s.settings;
    const partner = f.model === "third_party_management";
    const line = (label, value, note = "", cls = "") => `<tr class="${cls}"><td>${label}${note ? `<small>${esc(note)}</small>` : ""}</td><td class="num">${value}</td></tr>`;
    const pct = v => f.totalRevenue > 0 ? `<small>${fmt.pct1(v / f.totalRevenue * 100)} do faturamento</small>` : "";
    // Economia da unidade só com o motor oficial: energia (Copel + arrendamento quando houver), demais custos e margem.
    const kwhSold = f.commercialEnergy || f.energy || 0;
    const perSold = v => kwhSold > 0 ? Number(v || 0) / kwhSold : null;
    const ec = s.energyComposition || {};
    // Cada custo leva direto para onde ele é editado (aba, carregador, competência e o campo em destaque).
    const month = mk || UBY.state.months.at(-1) || "";
    const edit = (tab, focus = "", ref = `${workId}|${station}`) => `#/parametros/${tab}/${encodeURIComponent(ref)}/${encodeURIComponent(focus)}/${month}`;
    const go = (label, href) => href ? `<a class="edit-link" href="${href}" title="Abrir onde este valor é editado">${label}<span aria-hidden="true"> ✎</span></a>` : label;
    const energyHref = ec.mode === "invoice" ? edit("energia") : edit("carregador", "energyCostPerKWh");
    const costHref = c => c.matrix ? edit("matriz", `cost:${c.id || c.label}`, "-") : edit("carregador", `rule:${c.id || c.label}`);
    const energyParts = (ec.mode === "invoice"
      ? [["Copel", ec.copelCost], ["Arrendamento", ec.leaseCost], ["Estimativa (dias sem fatura lançada)", ec.estimatedCost]]
      : ec.totalCost > 0 ? [["Copel", ec.copelCost], ["Arrendamento", ec.leaseCost]]
      : [[`Energia pela tarifa cadastrada (${fmt.brl(st.energyCostPerKWh || 0)}/kWh)`, f.energyCost]]).filter(([, v]) => Number(v) > 0);
    const AREA = "ownerRevenueSharePct,ownerNetProfitSharePct";
    const costName = c => c.matrix && !c.dedicated ? `Matriz · ${c.label}` : c.label;
    const otherCosts = [...s.costLines.map(c => [costName(c), c.actual, costHref(c)]),
      ["Gestão P3", f.management, edit("carregador", "managementPct")], ["App / plataforma", f.platform, edit("carregador", "platformPct")], ["Royalty UBY", f.ubyRoyalty, edit("carregador", "ubyRoyaltyPct")],
      [`Repasse da área${f.areaSharePct ? ` (${fmt.pct1(f.areaSharePct)})` : ""}`, f.areaParticipation, edit("carregador", AREA)], [f.receivedBase ? "Impostos sobre o recebido" : "Impostos", f.taxes, f.receivedBase ? "#/parametros/cotas" : edit("carregador", "taxRatePct")]].filter(([, v]) => Number(v) > 0);
    const otherTotal = otherCosts.reduce((a, [, v]) => a + Number(v || 0), 0);
    const uRow = (label, v, cls = "") => `<tr class="${cls}"><td>${label}</td><td class="num">${fmt.brl(v)}</td><td class="num">${perKwh(perSold(v))}</td></tr>`;
    return `
      ${window.UBY_SEGUROS ? UBY_SEGUROS.carimboHtml({ workId: s.workId, station: s.station, model: s.model || f.model }) : ""}
      <div class="toolbar"><label>Estação <select class="select" id="finStation">
          <optgroup label="Ativos UBY">${list.filter(x => UBY.isUbyModel(x.model)).map(x => `<option value="${esc(`${x.workId}|${x.station}`)}" ${`${x.workId}|${x.station}` === ui.station ? "selected" : ""}>${esc(x.station)}${x.model === "third_party_management" ? " (parceiro)" : ""}</option>`).join("")}</optgroup>
          <optgroup label="Fora da UBY · só gestão P3">${list.filter(x => !UBY.isUbyModel(x.model)).map(x => `<option value="${esc(`${x.workId}|${x.station}`)}" ${`${x.workId}|${x.station}` === ui.station ? "selected" : ""}>${esc(x.station)}</option>`).join("")}</optgroup>
        </select></label>
        <span class="badge ${UBY.isUbyModel(f.model) ? (partner ? "partner" : "ok") : "neutral"}">${esc(UBY.modelLabel(f.model))}</span><span class="spacer"></span>
        <a class="btn primary link-btn" href="#/importar/${encodeURIComponent(workId)}/${mk || UBY.state.months.at(-1) || new Date().toISOString().slice(0, 7)}/${encodeURIComponent("#/financeiro/estacao")}/${encodeURIComponent(station)}">⇪ Importar planilha desta estação</a>
        <a class="btn link-btn" href="#/parametros/carregador/${encodeURIComponent(`${workId}|${station}`)}">Editar valores</a>
        <a class="btn link-btn" href="${UBY.unitHref(workId, station)}" title="Recargas, clientes e uso deste carregador">Ver o carregador →</a></div>

      <section class="section"><div class="section-head"><div><p class="kicker">${esc(s.label)} · ${esc(s.workName)}</p><h2>${esc(s.station)}</h2><p>Cálculo financeiro do carregador na competência. Custos da matriz entram já rateados.</p></div>
          <div class="meta">Gestão ${fmt.pct1(st.managementPct)} · plataforma ${fmt.pct1(st.platformPct)} · tributos ${fmt.pct1(st.taxRatePct)}${st.ubyRoyaltyPct ? ` · royalty ${fmt.pct1(st.ubyRoyaltyPct)}` : ""}<br>energia ${perKwh(perSold(f.energyCost))} · investimento ${fmt.brl(st.investmentValue)}</div></div>
        <div class="grid g6">
          ${kgo(UBY.unitHref(workId, station), "Ver as recargas deste carregador", kpi("Faturamento", fmt.brl(f.revenue), `total ${fmt.brl(f.totalRevenue)} · ${fmt.kwh0(f.energy)}`, "", "lead big"))}
          ${kgo(edit("carregador"), "Editar os custos deste carregador", kpi("Custo total", fmt.brl(f.totalOperatingCost), `${perKwh(f.totalCostPerKWh)} efetivo`))}
          ${kpi(partner ? "Resultado do parceiro" : "Resultado operacional", signed(f.operationNet), `margem ${fmt.pct(f.operationMargin)}`, "", f.operationNet >= 0 ? "" : "bad")}
          ${kgo(energyHref, "Abrir a energia deste carregador", kpi("Custo por kWh", perKwh(f.totalCostPerKWh), `preço de venda ${perKwh(perSold(f.totalRevenue))}`))}
          ${s.returns ? kpi("Retorno no mês", fmt.pct(s.returns.month.roi), `acumulado ${fmt.pct(s.returns.toDate.recoveredPct)} do investido`)
            : kpi("Payback", paybackShort(f.paybackMonths), `${f.paybackMonths ? `${Math.round(f.paybackMonths)} meses · ` : ""}retorno ${fmt.pct(f.roiMonthly)} ao mês`)}
          ${kgo(partner ? "#/financeiro/destinos" : "#/financeiro/dre", partner ? "Ver os destinos do resultado" : "Ver a DRE consolidada", kpi(partner ? "Royalty UBY" : "Resultado UBY", fmt.brl(partner ? f.ubyRoyalty : f.ubyNet), partner ? "única receita da UBY neste ativo" : "vai para o resultado consolidado"))}
        </div>
      </section>

      <div class="split" style="margin-bottom:18px">
        <section class="section" style="padding:0;overflow:hidden"><div class="table-wrap" style="border:0;border-radius:0"><table class="fin-stmt"><tbody>
          <tr><th colspan="2" style="position:static">Receitas</th></tr>
          ${line(`<a class="edit-link" href="${UBY.unitHref(workId, station)}" title="Ver as recargas deste carregador">Recargas (plataforma)<span aria-hidden="true"> ↗</span></a>`, fmt.brl(f.revenue), `${fmt.kwh(kwhSold)} vendidos`)}
          ${f.extraRevenue ? line("Receitas operacionais complementares", fmt.brl(f.extraRevenue)) : ""}
          ${f.marketingRevenue ? line("Marketing e contratos (só no fechamento)", fmt.brl(f.marketingRevenue)) : ""}
          ${s.revenueLines.map(r => line(go(`· ${esc(r.label)}`, edit("carregador", `rule:${r.id || r.label}`)), fmt.brl(r.actual), r.rule)).join("")}
          <tr class="fin-sum"><td>Faturamento total</td><td class="num">${fmt.brl(f.totalRevenue)}</td></tr>
          <tr><th colspan="2" style="position:static">Custos</th></tr>
          ${line(go("Energia", energyHref), `${fmt.brl(f.energyCost)}${pct(f.energyCost)}`, [energyParts.map(([l, v]) => `${l} ${fmt.brl(v)}`).join(" + "), `${perKwh(perSold(f.energyCost))} sobre ${fmt.kwh(kwhSold)} vendidos`].filter(Boolean).join(" · "))}
          ${s.costLines.map(c => line(go(esc(costName(c)), costHref(c)), `${fmt.brl(c.actual)}${pct(c.actual)}`, [c.rule, c.perKWh != null ? `${perKwh(c.perKWh)}` : ""].filter(Boolean).join(" · "))).join("")}
          ${line(go("Gestão P3", edit("carregador", "managementPct")), `${fmt.brl(f.management)}${pct(f.management)}`, partner || f.model === "management_only" ? "sobre o líquido (faturamento − plataforma)" : "sobre o faturamento total")}
          ${line(go("App / plataforma", edit("carregador", "platformPct")), `${fmt.brl(f.platform)}${pct(f.platform)}`, "só sobre recargas e ociosidade")}
          ${f.ubyRoyalty ? line(go("Royalty UBY", edit("carregador", "ubyRoyaltyPct")), `${fmt.brl(f.ubyRoyalty)}${pct(f.ubyRoyalty)}`, "uso da marca · sobre o líquido (faturamento − plataforma)") : ""}
          ${line(go("Repasse da área", edit("carregador", AREA)), `${fmt.brl(f.areaParticipation)}${pct(f.areaParticipation)}`, f.areaSharePct ? `${fmt.pct1(f.areaSharePct)} do faturamento total` : "")}
          ${f.taxes ? line(go("Impostos", st.taxRatePct ? edit("carregador", "taxRatePct") : "#/parametros/cotas"), `${fmt.brl(f.taxes)}${pct(f.taxes)}`, f.receivedBase ? `${(f.taxes / f.receivedBase * 100).toLocaleString("pt-BR", { maximumFractionDigits: 2 })}% sobre ${fmt.brl(f.receivedBase)} recebidos pela UBY · alíquota central` : `${(f.revenue ? f.taxes / f.revenue * 100 : st.taxRatePct).toLocaleString("pt-BR", { maximumFractionDigits: 2 })}% do faturamento${st.taxRatePct ? "" : " · alíquota central da UBY"}`) : ""}
          </tbody><tfoot><tr><td>Custo total</td><td class="num">${fmt.brl(f.totalOperatingCost)}</td></tr><tr><td>= ${partner ? "Resultado do parceiro" : "Resultado operacional"}</td><td class="num">${signed(f.operationNet)}</td></tr></tfoot>
        </table></div></section>
        <section class="section"><div class="section-head"><div><p class="kicker">Economia da unidade</p><h2>Preço, custos e margem</h2><p>Valores oficiais da competência. "Por kWh" = valor ÷ ${fmt.kwh(kwhSold)} vendidos.</p></div></div>
          <div class="table-wrap"><table><thead><tr><th></th><th class="num">Total</th><th class="num">Por kWh</th></tr></thead><tbody>
            ${uRow("<strong>Preço de venda</strong>", f.totalRevenue, "lead")}
            <tr><th colspan="3" style="position:static">Energia</th></tr>
            ${energyParts.map(([l, v]) => uRow(`<span style="padding-left:12px">${go(esc(l), energyHref)}</span>`, v)).join("")}
            ${uRow("<strong>Total de energia</strong>", f.energyCost, "t")}
            <tr><th colspan="3" style="position:static">Demais custos</th></tr>
            ${otherCosts.map(([l, v, href]) => uRow(`<span style="padding-left:12px">${go(esc(l), href)}</span>`, v)).join("") || `<tr><td colspan="3"><small>Nenhum.</small></td></tr>`}
            ${uRow("<strong>Total dos demais custos</strong>", otherTotal, "t")}
            ${uRow("<strong>Custo total</strong>", f.totalOperatingCost, "t")}
          </tbody><tfoot><tr><td>${partner ? "Resultado do parceiro" : "Margem"} <small>${fmt.pct1(f.totalRevenue ? f.operationNet / f.totalRevenue * 100 : 0)} do faturamento</small></td><td class="num">${signed(f.operationNet)}</td><td class="num">${perKwh(perSold(f.operationNet))}</td></tr></tfoot></table></div>
          ${ec.estimatedCost ? `<p class="source-line">Energia inclui ${fmt.brl(ec.estimatedCost)} de estimativa (${fmt.date(ec.estimatedFrom + "T12:00:00")} a ${fmt.date(ec.estimatedTo + "T12:00:00")}): dias ainda sem fatura lançada. Acerta quando a próxima fatura entrar.</p>` : ""}
          ${f.courtesyCharges ? `<div class="note" style="margin-top:10px">Cortesia: ${fmt.kwh(f.courtesyEnergy)} em ${f.courtesyCharges} sessão(ões); ${fmt.brl(f.courtesyCostExcluded)} fora do resultado UBY.</div>` : ""}
          ${!partner && UBY.isUbyModel(f.model) ? (() => { const p = (UBY.data("finance", mk) || {}).dre?.policy || {}; return `<h3 style="margin:14px 0 8px">Destino do resultado</h3>
            <div class="note">O resultado deste carregador (${signed(f.operationNet)}) entra no resultado consolidado da UBY. O fundo de reserva (${fmt.pct1(p.expansionReservePct || 0)} do lucro líquido) e a parte dos cotistas são aplicados uma vez só, no total da rede: veja <a href="#/financeiro/dre">DRE e fechamento</a>. Os percentuais ficam em <a href="#/parametros/cotas">Cotas, impostos e rodadas</a>.</div>`; })() : ""}
          ${f.p3SocietyProfit ? `<div class="list" style="margin-top:10px"><div class="list-row"${UBY.goAttr("#/p3", "Abrir a visão da P3")}><span>Sociedade P3</span><strong>${fmt.brl(f.p3SocietyProfit)}</strong></div></div>` : ""}
        </section>
      </div>

      ${(() => {
        // Centro de custos: as contas a pagar deste carregador (competência e mês seguinte), cada uma clicável.
        let bills = [];
        try { bills = UBY.state.api.allBills(); } catch (_) { return ""; }
        const cur = mk || UBY.state.months.at(-1) || "";
        const [y, m] = cur.split("-").map(Number);
        const nxt = cur ? `${m === 12 ? y + 1 : y}-${String(m === 12 ? 1 : m + 1).padStart(2, "0")}` : "";
        const mine = bills.filter(b => [cur, nxt].includes(b.monthKey) && String(b.workId || "") === String(workId)).sort((a, b) => String(a.due).localeCompare(String(b.due)));
        const statusCls = b => b.paid ? "ok" : b.status === "overdue" ? "bad" : "warn";
        return `<section class="section"><div class="section-head"><div><p class="kicker">Centro de custos · contas a pagar</p><h2>Contas deste carregador</h2><p>Vencimentos de ${esc(UBY.state.api.monthName(cur))} e ${esc(UBY.state.api.monthName(nxt))}. Clique na conta para editar; para dar baixa, use Pagamentos.</p></div>
            <div><a class="btn link-btn" href="#/parametros/pagamentos/-//${nxt}">Pagamentos de ${esc(UBY.state.api.monthName(nxt))} →</a></div></div>
          <div class="table-wrap"><table><thead><tr><th>Vencimento</th><th>Conta</th><th class="num">Valor</th><th>Situação</th></tr></thead><tbody>
            ${mine.map(b => `<tr><td><strong>${fmt.date(b.due + "T12:00:00")}</strong></td><td><a class="edit-link" href="${billEditHref(b, b.monthKey)}">${esc(b.name)}<span aria-hidden="true"> ✎</span></a><small>${esc([b.source, b.supplier].filter(Boolean).join(" · "))}</small></td>
              <td class="num">${fmt.brl(b.amount)}</td><td><span class="badge ${statusCls(b)}">${esc(b.statusLabel || (b.paid ? "Pago" : "A pagar"))}</span>${b.paidAt ? `<small>em ${fmt.date(b.paidAt + "T12:00:00")}</small>` : ""}</td></tr>`).join("")
              || `<tr><td colspan="4" class="empty">Nenhuma conta deste carregador nesses meses. Custos rateados da matriz aparecem em <a href="#/financeiro/matriz">Custos centrais e rateio</a>.</td></tr>`}
          </tbody></table></div></section>`;
      })()}
      <section class="section"><div class="section-head"><div><p class="kicker">Histórico</p><h2>Mês a mês</h2><p>Cada competência com as configurações e custos vigentes naquele mês.</p></div></div>
        <div class="table-wrap"><table><thead><tr><th>Competência</th><th class="num">Faturamento</th><th class="num">Energia (custo)</th><th class="num">Matriz</th><th class="num">Gestão</th><th class="num">Plataforma</th><th class="num">Área</th><th class="num">Custo total</th><th class="num">Custo/kWh</th><th class="num">Resultado</th><th class="num">Margem</th><th class="num">Payback</th></tr></thead>
          <tbody>${s.monthly.slice().reverse().map(m => `<tr${m.key === s.monthKey ? ' style="background:var(--uby-green-soft)"' : ""}><td><strong>${esc(m.label)}</strong></td><td class="num">${fmt.brl(m.revenue)}</td><td class="num">${fmt.brl(m.energyCost)}</td><td class="num">${fmt.brl(m.matrizCost)}</td>
            <td class="num">${fmt.brl(m.management)}</td><td class="num">${fmt.brl(m.platform)}</td><td class="num">${fmt.brl(m.areaParticipation)}</td><td class="num">${fmt.brl(m.totalOperatingCost)}</td><td class="num">${perKwh(m.totalCostPerKWh)}</td>
            <td class="num"><strong>${signed(m.operationNet)}</strong></td><td class="num">${fmt.pct1(m.operationMargin)}</td><td class="num">${paybackLabel(m.paybackMonths)}</td></tr>`).join("")}</tbody></table></div>
        <div class="chart-box sm" style="margin-top:12px"><canvas id="chStationFin"></canvas></div>
      </section>`;
  }

  // ---------- Destinos ----------
  function destinos() {
    const d = UBY.data("destinations"), t = d.total, u = d.uby;
    const ubyUnits = d.units.filter(x => x.ubyAsset), outside = d.units.filter(x => !x.ubyAsset);
    const outsideIds = new Set(outside.map(x => String(x.workId)));
    const onlyUby = items => items.filter(i => !outsideIds.has(String(i.workId)));
    const onlyOutside = items => items.filter(i => outsideIds.has(String(i.workId)));
    const sum = items => items.reduce((s, i) => s + i.value, 0);
    const group = (title, cls, items, caption, empty) => `<article class="panel ${cls}"><div class="panel-head"><div><h2>${title}</h2><p>${caption}</p></div></div>
      <p style="margin:0 0 8px;font-size:22px;font-weight:850;color:var(--uby-forest)">${fmt.brl(sum(items))}</p>
      <div class="list">${items.slice().sort((a, b) => b.value - a.value).map(i => `<div class="list-row"${UBY.goAttr(UBY.stationHref(i.workId, i.station || ""), "Abrir o resultado deste carregador")}><span>${esc(i.workName)}<small style="display:block;color:var(--uby-muted)">${esc(UBY.modelLabel(i.model))}</small></span><strong>${fmt.brl(i.value)}</strong></div>`).join("") || `<div class="note">${empty}</div>`}</div></article>`;
    const unitRows = list => list.map(x => `<tr${UBY.goAttr(UBY.stationHref(x.workId, x.station || ""), "Abrir o resultado deste carregador")}><td><strong>${esc(x.workName)}</strong><small>${x.months} competência(s)</small></td><td>${esc(UBY.modelLabel(x.model))}</td><td class="num">${fmt.brl(x.revenue)}</td><td class="num">${fmt.brl(x.totalOperatingCost)}</td>
      <td>${signed(x.outcome)}<small>${esc(x.outcomeLabel)} → ${esc(x.destination)}</small></td><td class="num">${fmt.pct1(x.margin)}</td><td class="num">${x.investmentValue ? fmt.brl(x.investmentValue) : "—"}</td>
      <td class="num">${paybackLabel(x.paybackMonths)}</td><td class="num">${x.roiMonthly ? fmt.pct(x.roiMonthly) : "—"}</td></tr>`).join("");
    const unitHead = `<thead><tr><th>Unidade</th><th>Modelo</th><th class="num">Faturamento</th><th class="num">Custo total</th><th>Resultado</th><th class="num">Margem</th><th class="num">Investimento</th><th class="num">Payback</th><th class="num">Retorno/mês</th></tr></thead>`;
    const p3Uby = onlyUby(d.groups.p3);
    // Reservas e cotistas são centralizados (Investidores): somam as competências apuradas.
    const invMonths = (UBY.data("investorDistribution").months || []);
    const cent = invMonths.reduce((a, m) => ({ ...a, pool: a.pool + (m.investorPool || 0), legal: a.legal + (m.legalReserve || 0), expansion: a.expansion + (m.expansionReserve || 0) }), { pool: 0, legal: 0, expansion: 0, months: invMonths });
    return `
      <section class="section"><div class="section-head"><div><p class="kicker">Ativos da UBY · acumulado</p><h2>Para onde vai o resultado da UBY</h2><p>Ativos próprios distribuem por cotas; parceiros com a marca geram royalty. A P3 aparece como prestadora de serviço (gestão), depois da UBY.</p></div>
          <div class="meta">${u.units} ativo(s) UBY · investimento ${fmt.brl(u.investmentValue)}</div></div>
        <div class="grid g5">
          ${kgo("#/financeiro/dre", "Ver a DRE consolidada", kpi("Resultado UBY e royalties", signed(u.ubyNet), `royalties ${fmt.brl(u.ubyRoyalty)}`, "", "lead big"))}
          ${kgo("#/financeiro/investidores", "Ver a distribuição aos cotistas", kpi("Cotistas UBY", fmt.brl(cent.pool), "pool por cotas, após o fundo de reserva"))}
          ${kgo("#/parametros/cotas", "Abrir cotas, impostos e rodadas", kpi("Fundo de reserva", fmt.brl(cent.legal + cent.expansion), "do lucro líquido, centralizado"))}
          ${kpi("Payback dos ativos UBY", paybackShort(u.paybackMonths), `${u.paybackMonths ? `${Math.round(u.paybackMonths)} meses · ` : ""}retorno ${fmt.pct(u.roiMonthly)} ao mês`)}
          ${kgo("#/financeiro", "Ver o resultado por carregador", kpi("Faturamento dos ativos UBY", fmt.brl(u.revenue), `custo total ${fmt.brl(u.totalOperatingCost)}`))}
        </div>
      </section>
      <div class="grid g3" style="gap:14px;margin-bottom:18px">
        ${group("UBY", "dc", d.groups.uby, "Resultado dos ativos UBY e royalties de marca, antes da distribuição.", "Nenhuma unidade.")}
        <article class="panel ac"><div class="panel-head"><div><h2>Cotistas UBY</h2><p>Pool de cada competência, calculado sobre o resultado consolidado depois do fundo de reserva.</p></div></div>
          <p style="margin:0 0 8px;font-size:22px;font-weight:850;color:var(--uby-forest)">${fmt.brl(cent.pool)}</p>
          <div class="list">${cent.months.slice().reverse().map(m => `<div class="list-row"${UBY.goAttr("#/financeiro/investidores", "Ver a distribuição aos cotistas")}><span>${esc(m.label)}<small style="display:block;color:var(--uby-muted)">fundo de reserva ${fmt.brl(m.legalReserve + m.expansionReserve)} · ${fmt.brl(m.perQuota)}/cota</small></span><strong>${fmt.brl(m.investorPool)}</strong></div>`).join("") || `<div class="note">Nenhuma distribuição.</div>`}</div></article>
        ${group("P3 · gestão dos ativos UBY", "consolidated", p3Uby, `Prestação de serviço: gestão cobrada dos ativos UBY e de parceiros com a marca. <a href="#/p3">Ver a visão da P3</a>.`, "Nenhuma gestão.")}
      </div>
      <div class="fin-stack">
        <section class="section"><div class="section-head"><div><p class="kicker">Por ativo UBY · acumulado</p><h2>Retorno de cada ativo</h2><p>Clique no ativo para abrir o resultado dele mês a mês.</p></div></div>
          <div class="table-wrap"><table>${unitHead}<tbody>${unitRows(ubyUnits)}</tbody></table></div>
        </section>
        <section class="section"><div class="section-head"><div><p class="kicker">Por competência</p><h2>Royalties UBY e gestão P3</h2></div></div>
          <div class="table-wrap"><table><thead><tr><th>Competência</th><th class="num">Royalty UBY</th><th class="num">Gestão P3</th><th class="num">Sociedade P3</th></tr></thead>
            <tbody>${d.management.slice().reverse().map(m => `<tr><td><strong>${esc(m.label)}</strong></td><td class="num">${fmt.brl(m.ubyRoyalty)}</td><td class="num">${fmt.brl(m.management)}</td><td class="num">${fmt.brl(m.p3SocietyProfit)}</td></tr>`).join("")}</tbody></table></div>
          <div class="list" style="margin-top:12px">
            <div class="list-row"><span>Plataforma de terceiros (ativos UBY)</span><strong>${fmt.brl(u.platform)}</strong></div>
            <div class="list-row"><span>Participação dos parceiros de área (ativos UBY)</span><strong>${fmt.brl(u.areaParticipation)}</strong></div>
            <div class="list-row"${UBY.goAttr("#/p3", "Abrir a visão da P3")}><span>Gestão P3 cobrada dos ativos UBY</span><strong>${fmt.brl(u.management)}</strong></div>
            ${t.courtesyEnergy ? `<div class="list-row"><span>Cortesia de parceiros</span><strong>${fmt.kwh(t.courtesyEnergy)} · ${fmt.brl(t.courtesyCostExcluded)}</strong></div>` : ""}
          </div>
          <p class="source-line">A tabela por competência soma todas as unidades com base, inclusive as só com gestão.</p>
        </section>
      </div>
      ${outside.length ? `<details class="section"><summary style="cursor:pointer;font-weight:850;color:var(--uby-forest)">Fora da UBY: ${outside.length} unidade(s) só com gestão ou sociedade P3 (${esc(outside.map(x => x.workName).join(", "))})</summary>
        <p style="margin:10px 0">Estes carregadores não são ativos da UBY: não entram no resultado nem na distribuição da UBY. Ficam aqui para conferência da gestão prestada.</p>
        <div class="grid g3" style="gap:14px;margin-bottom:12px">
          ${kpi("Gestão P3 nestas unidades", fmt.brl(sum(onlyOutside(d.groups.p3))), "prestação de serviço")}
          ${kpi("Repasse aos parceiros", fmt.brl(sum(d.groups.partners)), "lucro dos donos dos ativos")}
          ${kpi("Rede completa (todas as unidades)", fmt.brl(t.revenue), `P3 total ${fmt.brl(t.p3Gross)} · payback geral ${paybackShort(t.paybackMonths)}`)}
        </div>
        <div class="table-wrap"><table>${unitHead}<tbody>${unitRows(outside)}</tbody></table></div>
      </details>` : ""}`;
  }

  // ---------- Fechamentos ----------
  function fechamentos(target) {
    const key = UBY.state.status.loadedAt;
    if (reportsKey !== key) {
      reportsKey = key; reports = null;
      UBY.state.api.financeReports().then(r => { reports = r; }).catch(err => { reports = { error: err.message }; })
        .finally(() => { if (location.hash.startsWith("#/financeiro/fechamentos")) render(target, ["fechamentos"]); });
    }
    if (!reports) return `<section class="section"><div class="loading" style="min-height:180px"><div class="spinner"></div><p>Lendo os fechamentos gravados…</p></div></section>`;
    if (reports.error) return `<section class="section"><div class="note">Não foi possível ler os fechamentos: ${esc(reports.error)}</div></section>`;
    const typeLabel = t => ({ charger_financial: "Financeiro do carregador", uby_partner: "Prestação de contas parceiro", uby_investor: "Relatório de investidores", network_unified: "Relatório unificado da rede",
      investor: "Relatório de investidores", partner_area: "Prestação de contas à área", partner: "Prestação de contas parceiro" }[t] || String(t || "—").replace(/_/g, " "));
    const stationByWork = new Map(UBY.data("financeStations").map(s => [String(s.workId), s.station]));
    // Fechamentos de carregadores só com gestão P3 ficam ocultos por padrão.
    const modelByWork = new Map(UBY.data("financeStations").map(s => [String(s.workId), s.model]));
    const isOutside = r => modelByWork.has(String(r.workId)) && !UBY.isUbyModel(modelByWork.get(String(r.workId)));
    const cloud = reports.filter(r => !r.local);
    const outsideCount = cloud.filter(isOutside).length;
    const official = ui.includeOutside ? cloud : cloud.filter(r => !isOutside(r));
    const localOnly = reports.length - cloud.length;
    const list = official.filter(r => ui.reportsFilter === "all" || r.status === ui.reportsFilter)
      .sort((a, b) => String(b.periodKey).localeCompare(String(a.periodKey)) || String(b.updatedAt).localeCompare(String(a.updatedAt)));
    const closed = official.filter(r => r.status === "closed").length;
    return `
      <section class="section"><div class="section-head"><div><p class="kicker">Histórico por carregador</p><h2>Relatórios e fechamentos por competência</h2><p>Versões preservadas de cada carregador: um fechamento arquivado não é recalculado quando a configuração muda depois. Os documentos oficiais enviados a cotistas e donos de área ficam em <a href="#/arquivo">Documentos publicados</a>; para aprovar e publicar um mês, use <a href="#/parametros/fechamento">Fechamento do mês</a>.</p></div>
          <div class="seg" id="repFilter">${[["all", `Todos (${official.length})`], ["closed", `Fechados (${closed})`], ["partial", `Parciais (${official.length - closed})`]].map(([v, l]) => `<button data-v="${v}" class="${ui.reportsFilter === v ? "on" : ""}">${l}</button>`).join("")}</div></div>
        ${outsideCount ? `<label style="display:flex;align-items:center;gap:6px;margin:0 0 10px;font-size:11.5px;color:var(--uby-muted)"><input type="checkbox" id="repOutside" ${ui.includeOutside ? "checked" : ""}> Incluir ${outsideCount} fechamento(s) de carregadores só com gestão P3 (fora da UBY)</label>` : ""}
        ${localOnly ? `<div class="note" style="margin-bottom:10px">${localOnly} rascunho(s) existem só neste navegador (criados ao abrir o relatório original nesta versão local, que não grava na base). Eles não aparecem aqui por não serem fechamentos oficiais.</div>` : ""}
        <div class="table-wrap" style="max-height:640px"><table><thead><tr><th>Competência</th><th>Estação / relatório</th><th>Tipo</th><th>Período</th><th class="num">Faturamento</th><th class="num">Resultado</th><th>Situação</th><th>Gerado</th></tr></thead>
          <tbody>${list.map(r => `<tr><td><strong>${esc(UBY.state.api.monthName(r.periodKey) || r.periodKey)}</strong></td><td>${stationByWork.has(String(r.workId)) ? UBY.stationLink(r.workId, stationByWork.get(String(r.workId)), r.stationName || stationByWork.get(String(r.workId))) : esc(r.stationName || r.workId)}</td><td>${esc(typeLabel(r.reportType))}</td>
            <td>${r.periodStart ? fmt.date(r.periodStart + "T12:00:00") : "—"} a ${r.periodEnd ? fmt.date(r.periodEnd + "T12:00:00") : "—"}</td>
            <td class="num">${r.summary.revenue ? fmt.brl(r.summary.revenue) : "—"}</td><td class="num">${r.summary.revenue || r.summary.result ? signed(r.summary.result) : "—"}</td>
            <td><span class="badge ${r.status === "closed" ? "ok" : "warn"}">${r.status === "closed" ? "fechado" : "parcial"}</span>${r.version > 1 ? ` <small>v${r.version}</small>` : ""}</td>
            <td>${fmt.dt(r.closedAt || r.updatedAt || r.generatedAt)}<small>${esc(r.by)}</small></td></tr>`).join("") || `<tr><td colspan="8" class="empty">Nenhum fechamento ${ui.reportsFilter === "all" ? "gravado ainda" : "nesta situação"}. Para fechar um mês, abra <a href="#/parametros/fechamento">Fechamento do mês</a>.</td></tr>`}</tbody></table></div>
      </section>`;
  }

  const perKwh = v => v == null || !Number.isFinite(v) ? "—" : `${fmt.brl(v)}/kWh`;
  const signed = v => `<span style="color:${v >= 0 ? "var(--uby-green)" : "var(--uby-red)"}">${fmt.brl(v)}</span>`;

  function monthArg() { const p = UBY.periodArg(); return p === undefined ? UBY.state.months.at(-1) || "" : p; }

  function head(f, tab) {
    return `
      <div class="hero"><div><p class="eyebrow">Gestão e governança · ${esc(f.period.label)}</p><h1>Financeiro e fechamento</h1>
        <p class="lead">Resultado dos ativos UBY, DRE por competência, custos centrais com rateio, agenda de caixa e distribuição aos cotistas. Parceiros ficam fora da matriz: entram só os royalties.</p></div>
        <div class="callout"><strong>Aqui você confere; para mudar, vá à origem</strong><small>Cada valor sublinhado abre a tela onde ele é lançado. Atalhos: <a href="${closeHref(f.period.monthKey)}">Fechamento do mês</a> · <a href="#/parametros/contas">Contas a pagar</a> · <a href="#/parametros/carregador">Custos por carregador</a> · <a href="#/relatorios">Relatórios</a></small></div></div>
      <div class="toolbar"><div class="seg" id="finTabs">${TABS.map(([id, label]) => `<button data-tab="${id}" class="${tab === id ? "on" : ""}">${label}</button>`).join("")}</div></div>`;
  }

  // ---------- Projeção do mês ----------
  // Cruza o ritmo do mês inteiro com o dos últimos 7 dias completos. O faturamento restante usa a média das duas
  // leituras; custos variáveis acompanham o faturamento; a matriz e os fixos do carregador entram uma vez no mês.
  function projecao(f) {
    const mk = f.period.monthKey, asOf = f.period.asOf ? new Date(f.period.asOf) : null;
    if (!mk || !asOf || Number.isNaN(asOf.getTime())) return "";
    const [y, m] = mk.split("-").map(Number);
    if (asOf.getFullYear() !== y || asOf.getMonth() + 1 !== m) return "";
    const dim = new Date(y, m, 0).getDate(), day = asOf.getDate();
    if (day >= dim) return "";
    const t = f.total, rem = dim - day;
    const netRev = f.rows.reduce((s, r) => s + (r.revenue || 0), 0);
    const dk = d => `${mk}-${String(d).padStart(2, "0")}`;
    const rev = d => Number(f.period.daily?.[dk(d)] || 0);
    // Dias completos: 1..day-1 (o último dia com recarga pode estar em andamento).
    const done = day - 1;
    let sumDone = 0; for (let d = 1; d <= done; d++) sumDone += rev(d);
    const avgMonth = done > 0 ? sumDone / done : 0;
    const n7 = Math.min(7, done); let sum7 = 0; for (let d = done - n7 + 1; d <= done; d++) sum7 += rev(d);
    const avg7 = n7 > 0 ? sum7 / n7 : 0;
    const ratio = avgMonth > 0 && n7 >= 3 ? avg7 / avgMonth : 1;           // >1 = últimos dias acima da média do mês
    // Ritmo só dos dias completos: tira do parcial a fatia do dia em andamento (no dia 1, usa o próprio parcial).
    const sumAll = sumDone + rev(day);
    const netDone = done > 0 && sumDone > 0 ? netRev * sumDone / sumAll : netRev;
    const elapsed = done > 0 && sumDone > 0 ? done : day;
    const base = netDone / elapsed, left = dim - elapsed;
    const pMonth = netDone + base * left, p7 = netDone + base * ratio * left;
    const pBlend = (pMonth + p7) / 2;
    const kB = netRev > 0 ? pBlend / netRev : 1;
    const matriz = t.matrizCost || 0, resPart = t.operationNet + (t.partnerRoyalty || 0);
    const fixos = matriz + (t.localFixedCosts || 0);
    const resProj = (resPart + fixos) * kB - fixos;
    const varPct = (ratio - 1) * 100;
    const trend = n7 < 3 ? "poucos dias para comparar" : Math.abs(varPct) < 3 ? "estável vs. média do mês" : `${varPct > 0 ? "acelerando" : "desacelerando"} ${fmt.pct1(Math.abs(varPct))} vs. média do mês`;
    return `<section class="section"><div class="section-head"><div><p class="kicker">Projeção da rede</p><h2>Fechamento estimado de ${esc(f.period.label)}</h2><p>Faturamento parcial até o dia ${day} de ${dim}, cruzando a média do mês com o ritmo dos últimos ${n7 || 0} dias.</p></div><div class="meta">${day} de ${dim} dias · ${fmt.pct1(day / dim * 100)} do mês</div></div>
      <div class="grid g4">
        ${kpi("Faturamento projetado", fmt.brl(pBlend), `parcial ${fmt.brl(netRev)} · faltam ${fmt.brl(pBlend - netRev)} em ${rem} dia(s)`, "", "lead big")}
        ${kpi("Média do mês", `${fmt.brl(avgMonth)}/dia`, `dias 1 a ${done} · fecha em ${fmt.brl(pMonth)}`)}
        ${kpi(`Últimos ${n7} dias`, `${fmt.brl(avg7)}/dia`, `${trend} · fecha em ${fmt.brl(p7)}`, "", ratio < 0.97 ? "warn" : "")}
        ${kpi("Resultado projetado", signed(resProj), `parcial ${signed(resPart)} · custos fixos ${fmt.brl(fixos)}`, "", resProj >= 0 ? "" : "bad")}
      </div>
      <div class="note" style="margin-top:10px">Faixa de fechamento: <strong>${fmt.brl(Math.min(pMonth, p7))}</strong> a <strong>${fmt.brl(Math.max(pMonth, p7))}</strong>. O valor central é a média das duas leituras. Não considera sazonalidade (fins de semana, feriados); o fechamento real vem das faturas e da guia de impostos.</div>
    </section>`;
  }

  // ---------- Resultado ----------
  function resultado(f) {
    const t = f.total, d = f.distribution;
    const compTotal = f.composition.reduce((s, c) => s + c.value, 0);
    const mk = f.period.monthKey || lastMonth();
    // Onde cada grupo de custo é lançado.
    const compHref = c => /energia/i.test(c.label) ? "#/parametros/energia" : /matriz/i.test(c.label) ? `#/parametros/matriz/-//${mk}` : "#/parametros/carregador";
    const pe = (r, tab, focus = "") => `#/parametros/${tab}/${encodeURIComponent(`${r.workId}|${r.station}`)}/${encodeURIComponent(focus)}/${mk}`;
    const cell = (r, tab, focus, value, title) => `<td class="num">${UBY.jump(pe(r, tab, focus), value, title)}</td>`;
    return `
      <section class="section"><div class="section-head"><div><p class="kicker">Ativos UBY</p><h2>Resultado da operação</h2><p>Parceiros com royalty não entram nestes custos nem no resultado.</p></div><div class="meta">${f.rows.length} carregador(es) no fechamento</div></div>
        <div class="grid g6">
          ${kgo("#/unidades", "Ver as recargas por carregador", kpi("Faturamento recargas", fmt.brl(t.revenue), `total com complementares ${fmt.brl(t.totalRevenue)}`, "", "lead big"))}
          ${kgo("#/financeiro/dre", "Ver cada custo na DRE", kpi(`Custos operacionais${t.matrizCost > 0 ? " (inclui matriz)" : ""}`, fmt.brl(t.totalOperatingCost), t.totalRevenue > 0 ? `${fmt.pct1(t.totalOperatingCost / t.totalRevenue * 100)} do faturamento · energia, gestão, plataforma, área, tributos` : "energia, gestão, plataforma, área, tributos"))}
          ${kgo("#/financeiro/matriz", "Ver os custos centrais e o rateio", kpi("Custos da matriz rateados", fmt.brl(t.matrizCost), "custos compartilhados atribuídos"))}
          ${kgo("#/financeiro/estacao", "Ver o custo por kWh de cada carregador", kpi("Custo efetivo por kWh", perKwh(t.totalCostPerKWh), t.plannedCostPerKWh ? `planejado ${perKwh(t.plannedCostPerKWh)}` : "custos ÷ energia comercial"))}
          ${kgo("#/financeiro/destinos", "Ver royalties e destinos do resultado", kpi("Royalties de parceiros", fmt.brl(t.partnerRoyalty), `${t.partnerCount} unidade(s) fora da matriz`))}
          ${kgo("#/financeiro/dre", "Ver a DRE consolidada", kpi(`Resultado ativos UBY · ${fmt.pct1(t.margin)}`, signed(t.operationNet), "antes da distribuição", "", t.operationNet >= 0 ? "" : "bad"))}
        </div>
        ${t.courtesyCharges ? `<div class="note" style="margin-top:10px">Cortesia de parceiros: ${fmt.kwh(t.courtesyEnergy)} em ${fmt.int(t.courtesyCharges)} sessão(ões). ${fmt.brl(t.courtesyCostExcluded)} ficam fora do resultado UBY.</div>` : ""}
      </section>

      <div class="split" style="margin-bottom:18px">
        <section class="section"><div class="section-head"><div><p class="kicker">Evolução</p><h2>Receita, custos e resultado por mês</h2><p>Sempre todos os meses, independentemente do período selecionado.</p></div></div><div class="chart-box"><canvas id="chFinMonthly"></canvas></div></section>
        <section class="section"><div class="section-head"><div><p class="kicker">Composição</p><h2>De onde vêm os custos</h2><p>Clique num grupo para abrir onde ele é lançado.</p></div></div>
          <div class="list">${f.composition.map((c, i) => `<div class="list-row"${UBY.goAttr(compHref(c), "Abrir onde este custo é lançado")} style="display:grid;grid-template-columns:1fr auto;gap:4px"><span><strong style="color:var(--uby-ink)">${esc(c.label)}</strong><small style="display:block;color:var(--uby-muted)">${esc(c.detail)}${compTotal ? ` · ${fmt.pct1(c.value / compTotal * 100)} dos custos` : ""}</small></span><strong>${fmt.brl(c.value)}</strong>
            <div class="bar" style="grid-column:1/-1"><span style="width:${compTotal ? c.value / compTotal * 100 : 0}%;background:${UBY.PALETTE[i]}"></span></div></div>`).join("")}</div>
        </section>
      </div>

      ${(() => { const r = f.dre, p = r.policy; return `<section class="section"><div class="section-head"><div><p class="kicker">Distribuição UBY · centralizada</p><h2>Como o resultado UBY se divide</h2><p>${r.networkResult > 0 ? "Reservas aplicadas uma vez só, sobre o resultado consolidado da rede (royalties, matriz e impostos já considerados). Os percentuais ficam em <a href='#/parametros/cotas'>Cotas, impostos e rodadas</a>." : "Sem destinação enquanto o resultado consolidado for prejuízo."}</p></div></div>
        <div class="grid g4">
          ${kgo("#/financeiro/dre", "Ver a DRE consolidada", kpi("Resultado consolidado", signed(r.networkResult), r.lossCarried ? `prejuízo anterior compensado ${fmt.brl(r.lossCarried)}` : "antes da distribuição", "", "lead"))}
          ${kgo("#/parametros/cotas", "Abrir cotas, impostos e rodadas", kpi(`Fundo de reserva (${fmt.pct1(p.expansionReservePct)})`, fmt.brl(r.expansionReserve), "do lucro líquido · fica na UBY"))}
          ${kgo("#/financeiro/investidores", "Ver a distribuição por cotista", kpi(`Cotistas (${fmt.pct1(p.investorPct)} após o fundo de reserva)`, fmt.brl(r.investorPool), `${fmt.brl(r.perQuota)} por cota`))}
          ${kgo(closeHref(f.period.monthKey), "Conferir e aprovar o fechamento", kpi("Fechamento do mês", "Conferir →", "aprovar, pagar e publicar os documentos"))}
        </div>
      </section>`; })()}

      ${projecao(f)}

      <section class="section"><div class="section-head"><div><p class="kicker">Por carregador</p><h2>Resultado por ativo</h2><p>Clique na linha para abrir o resultado detalhado do carregador; cada valor abre onde ele é lançado. Parceiros aparecem com o royalty UBY como única receita da marca.</p></div></div>
        <div class="table-wrap"><table>
          <thead><tr><th>Carregador</th><th>Modelo</th><th class="num">Faturamento</th><th class="num">Energia (custo)</th><th class="num">Gestão P3</th><th class="num">Plataforma</th><th class="num">Área</th><th class="num">Tributos</th><th class="num">Matriz</th><th class="num">Custo/kWh</th><th class="num">Resultado</th><th class="num">Margem</th></tr></thead>
          <tbody>${f.rows.map(r => `<tr${UBY.goAttr(UBY.stationHref(r.workId, r.station), "Abrir o resultado detalhado deste carregador")}>
            <td><strong>${UBY.unitLink(r.workId, r.station)}</strong><small>${esc(r.workName)} · ${r.months} competência(s)</small></td>
            <td><span class="badge ${r.partner ? "partner" : r.kind}">${esc(UBY.modelLabel(r.model))}</span></td>
            <td class="num">${UBY.jump(UBY.unitHref(r.workId, r.station), fmt.brl(r.revenue), "Ver as recargas deste carregador")}</td>
            ${r.partner ? `<td class="num">—</td>${cell(r, "carregador", "managementPct", fmt.brl(r.management), "Editar a gestão P3")}<td class="num">—</td><td class="num">—</td><td class="num">${fmt.brl(r.taxes)}</td><td class="num">—</td><td class="num">—</td><td class="num"><strong>${fmt.brl(r.ubyRoyalty)}</strong><small>royalty UBY</small></td><td class="num">—</td>`
              : `${cell(r, "energia", "", fmt.brl(r.energyCost), "Abrir as faturas de energia")}${cell(r, "carregador", "managementPct", fmt.brl(r.management), "Editar a gestão P3")}${cell(r, "carregador", "platformPct", fmt.brl(r.platform), "Editar a taxa da plataforma")}${cell(r, "area", "", fmt.brl(r.areaParticipation), "Abrir o repasse da área")}<td class="num">${UBY.jump("#/parametros/cotas", fmt.brl(r.taxes), "Abrir impostos")}</td><td class="num">${UBY.jump(`#/parametros/matriz/-//${mk}`, fmt.brl(r.matrizCost), "Abrir os custos centrais")}</td><td class="num">${perKwh(r.totalCostPerKWh)}</td><td class="num"><strong>${signed(r.operationNet)}</strong></td><td class="num">${fmt.pct1(r.operationMargin)}</td>`}
          </tr>`).join("") || `<tr><td colspan="12" class="empty">Nenhum carregador UBY no período.</td></tr>`}</tbody>
        </table></div>
      </section>`;
  }

  // ---------- DRE ----------
  function dre(f) {
    const d = f.dre, p = d.policy;
    const share = v => d.networkRevenue > 0 ? `<small>${fmt.pct1(v / d.networkRevenue * 100)} do faturamento</small>` : "";
    const line = (label, value, detail = "", cls = "", href = "") => `<tr class="${cls}"><td>${href ? `<a class="edit-link" href="${href}" title="Abrir de onde vem este valor">${label}<span aria-hidden="true"> ↗</span></a>` : label}${detail ? `<small>${esc(detail)}</small>` : ""}</td><td class="num">${fmt.brl(value)}</td></tr>`;
    const cost = (label, value, detail, href = "") => `<tr><td>${href ? `<a class="edit-link" href="${href}" title="Abrir onde este valor é editado">${label}<span aria-hidden="true"> ✎</span></a>` : label}<small>${esc(detail)}</small></td><td class="num">${fmt.brl(value)}${share(value)}</td></tr>`;
    const mkArg = (f.period && f.period.monthKey) || UBY.state.months.at(-1) || "";
    const matrizHref = `#/parametros/matriz/-//${mkArg}`;
    const group = label => `<tr><th colspan="2" style="position:static">${label}</th></tr>`;
    return `
      <section class="section"><div class="section-head"><div><p class="kicker">Fechamento por competência</p><h2>DRE consolidada da rede UBY</h2><p>${esc(f.period.label)}. Só ativos UBY; royalties entram como receita da marca e marketing só no fechamento, sem alterar as métricas de recarga.</p></div>
          <div class="meta">Prévia gerencial<br>${d.ownedCount} ativo(s) UBY · ${d.partnerCount} parceiro(s)<br><a class="btn link-btn" style="margin-top:8px" href="${closeHref(f.period.monthKey)}">Conferir e fechar o mês →</a></div></div>
        <div class="grid g4" style="margin-bottom:12px">
          ${kgo("#/financeiro", "Ver o resultado por carregador", kpi("Faturamento por competência", fmt.brl(d.networkRevenue), "recargas, complementares e marketing", "", "lead big"))}
          ${kpi("Resultado da DRE", signed(d.networkResult), "antes da distribuição aos cotistas", "", d.networkResult >= 0 ? "" : "bad")}
          ${kpi("Margem de resultado", fmt.pct(d.margin), "resultado ÷ faturamento")}
          ${kgo("#/parametros/energia", "Abrir as faturas de energia", kpi("Energia reconhecida", fmt.brl(d.energyCost), d.networkRevenue > 0 ? `${fmt.pct1(d.energyCost / d.networkRevenue * 100)} do faturamento · custo direto` : "custo direto da operação", "", "warn"))}
        </div>
        <div class="grid g3">
          ${kgo("#/financeiro/matriz", "Ver os custos centrais e o rateio", kpi("Rateio central", fmt.brl(d.matrizCost), "custos corporativos atribuídos aos pontos"))}
          ${kgo("#/parametros/cotas", "Abrir cotas, impostos e rodadas", kpi("Fundo de reserva", fmt.brl(d.reserve), `${fmt.pct1(p.expansionReservePct)} do lucro líquido`))}
          ${kgo("#/financeiro/investidores", "Ver a distribuição por cotista", kpi("Pool dos cotistas", fmt.brl(d.investorPool), `${fmt.pct1(p.investorPct)} após o fundo de reserva · ${d.soldQuotas} cotas · ${fmt.brl(d.perQuota)}/cota`))}
        </div>
      </section>
      <div class="split" style="margin-bottom:18px">
        <section class="section" style="padding:0;overflow:hidden"><div class="table-wrap" style="border:0;border-radius:0"><table class="fin-stmt"><tbody>
          ${group("Receitas da rede")}
          ${line("Faturamento de recargas dos ativos UBY", d.rechargeRevenue, "", "", "#/unidades")}
          ${line("Receitas operacionais complementares", d.extraRevenue, "", "", "#/parametros/carregador")}
          ${line("Royalties de parceiros (fora da matriz operacional)", d.royalties, "", "", "#/financeiro/destinos")}
          ${line("Marketing e contratos reconhecidos no fechamento", d.marketing, "", "", "#/parametros/carregador")}
          <tr class="fin-sum"><td>Faturamento total (base gestão P3 e área)</td><td class="num">${fmt.brl(d.networkRevenue)}</td></tr>
          ${group("Custos reconhecidos na rede")}
          ${cost("Energia", d.energyCost, "Fatura de energia vinculada às recargas dos ativos UBY.", "#/parametros/energia")}
          ${cost("Operação direta por ativo", d.directOperation, "Despesas próprias dos carregadores, sem tributos e sem rateio da matriz.", "#/parametros/carregador")}
          ${cost("Tributos corporativos centralizados", d.matrizTaxCost, "Impostos da matriz, distribuídos entre os destinos do rateio.", matrizHref)}
          ${d.matrizDedicated ? cost("Custos exclusivos de carregadores", d.matrizDedicated, "Lançados na matriz para um carregador só (ex.: seguro do Aurora DC); não são rateio.", matrizHref) : ""}
          ${cost("Demais custos centralizados da matriz", d.otherMatriz, "Aluguel, sistemas e outros custos divididos entre os carregadores.", matrizHref)}
          ${cost("Gestão P3", d.management, "Percentual sobre o faturamento total conforme contrato.", "#/parametros/carregador")}
          ${cost("App / plataforma", d.platform, "Somente sobre recargas e ociosidade; não incide sobre marketing ou royalties.", "#/parametros/carregador")}
          ${cost("Participação de área", d.areaParticipation, "Repasse ao parceiro da área sobre o faturamento total.", "#/parametros/area")}
          <tr class="fin-sum"><td>Resultado operacional dos ativos UBY (antes dos impostos)</td><td class="num">${fmt.brl(d.operationalResult + (d.taxes || 0))}</td></tr>
          ${group("Resultado final da rede")}
          ${line("Resultado operacional UBY (antes dos impostos)", d.operationalResult + (d.taxes || 0), "", "", "#/financeiro")}
          ${line("+ Royalties UBY", d.royalties, "", "", "#/financeiro/destinos")}
          ${line(`− Impostos sobre o recebido pela UBY (guia da matriz)${d.taxRatePct ? ` · ${Number(d.taxRatePct).toLocaleString("pt-BR", { maximumFractionDigits: 2 })}%` : ""}`, d.taxesTotal || 0, d.taxesTotal ? `sobre ${fmt.brl(d.networkTaxBase || 0)} recebidos pela UBY (faturamento dos ativos próprios menos a taxa das plataformas, P3 e área paga na origem, mais royalties)${d.taxes ? ` · ${fmt.brl(d.taxes)} já aparecem no resultado de cada carregador` : ""} · valor exato quando a guia for lançada em Parâmetros → Cotas, impostos e rodadas` : "ainda sem alíquota ou guia lançada para o período", "", "#/parametros/cotas")}
          <tr class="fin-sum"><td>= Resultado consolidado antes da distribuição</td><td class="num">${signed(d.networkResult)}</td></tr>
          ${group("Destinação do resultado")}
          ${d.lossCarried ? line("Prejuízo de meses anteriores compensado", d.lossCarried, "o lucro só é distribuído depois de cobrir prejuízos acumulados") : ""}
          ${line("Resultado distribuível", d.distributable || 0)}
          ${line(`− Fundo de reserva (${fmt.pct1(p.expansionReservePct)} do lucro líquido)`, d.expansionReserve, "", "", "#/parametros/cotas")}
          </tbody><tfoot><tr><td><a class="edit-link" href="#/financeiro/investidores" title="Ver a distribuição por cotista">= Pool dos cotistas (${fmt.pct1(p.investorPct)} após o fundo de reserva)<span aria-hidden="true"> ↗</span></a></td><td class="num">${fmt.brl(d.investorPool)}</td></tr></tfoot>
        </table></div></section>
        <section class="section"><div class="section-head"><div><p class="kicker">Política da rodada</p><h2>${esc(p.roundLabel || "Rodada")}</h2><p>Parâmetros salvos na plataforma. Edite em <a href="#/parametros/cotas">Cotas, impostos e rodadas</a>.</p></div></div>
          <div class="grid g2">
            ${mini("Cotas emitidas", fmt.int(p.totalQuotas))}${mgo("#/financeiro/investidores", "Ver os cotistas", mini("Cotas vendidas", fmt.int(p.soldQuotas), p.totalQuotas ? `${fmt.pct1(p.soldQuotas / p.totalQuotas * 100)} das emitidas` : ""))}
            ${mini("% cotistas", fmt.pct1(p.investorPct))}
            ${mini("% fundo de reserva", fmt.pct1(p.expansionReservePct), "do lucro líquido")}${mini("Valor por cota", fmt.brl(d.perQuota), "no período")}
            ${mini("Impostos sobre o recebido", p.taxRatePct ? `${Number(p.taxRatePct).toLocaleString("pt-BR", { maximumFractionDigits: 2 })}%` : "—", p.taxRatePct ? "ou valor lançado no mês" : "não cadastrado")}${mini("Impostos no período", fmt.brl(d.taxesTotal || 0))}
          </div>
          <div class="note" style="margin-top:12px">Prévia gerencial: confirme documentos, impostos e aprovação em <a href="${closeHref(f.period.monthKey)}">Fechamento do mês</a> antes de pagar ou contabilizar distribuição. Depois de aprovado, os documentos vão para <a href="#/arquivo">Documentos publicados</a>.</div>
        </section>
      </div>`;
  }

  // ---------- Matriz ----------
  function matriz(m) {
    const s = m.summary;
    const max = Math.max(1, ...m.series.map(x => x.competency));
    const mh = `#/parametros/matriz/-//${m.monthKey || lastMonth()}`;
    return `
      <section class="section"><div class="section-head"><div><p class="kicker">Central de custos</p><h2>Compromissos da matriz · ${esc(m.label)}</h2><p>Custos compartilhados, rateados só entre os destinos definidos. A atribuição fica separada da eficiência do carregador.</p></div><div class="meta fin-meta-wide">Destinos: ${esc(m.destinations.join(" · ") || "nenhum")}<br><a class="btn link-btn" style="margin-top:8px" href="${mh}">Editar custos centrais →</a></div></div>
        <div class="grid g5">
          ${kgo(mh, "Abrir os custos centrais", kpi("Compromissos ativos", fmt.int(s.active), "nesta competência", "", "lead"))}
          ${kgo(mh, "Abrir os custos centrais", kpi("Custo central", fmt.brl(s.planned), "reconhecido no mês"))}
          ${kpi("Rateado aos pontos", fmt.brl(s.allocated), "com destino definido")}
          ${kpi("Tributos centralizados", fmt.brl(s.centralTaxes), "incluídos na matriz")}
          ${kgo(mh, "Revisar o rateio", kpi("Pendente de destino", fmt.brl(s.pending), s.pending > 0.009 ? "revise o rateio" : "rateio completo", "", s.pending > 0.009 ? "warn" : ""))}
        </div>
      </section>
      <section class="section"><div class="section-head"><div><p class="kicker">Cadastro</p><h2>Custos compartilhados</h2></div></div>
        <div class="table-wrap"><table class="fin-wrap3"><thead><tr><th>Custo</th><th>Período</th><th>Rateio</th><th class="num">Competência</th><th class="num">Caixa</th><th class="num">Rateado</th></tr></thead>
          <tbody>${m.costs.map(c => `<tr class="${c.applies ? "" : "muted"}"><td><strong><a class="edit-link" href="#/parametros/matriz/-/${encodeURIComponent(`cost:${c.id}`)}/${esc(m.monthKey || "")}" title="Editar este custo">${esc(c.name)}<span aria-hidden="true"> ✎</span></a></strong><small>${esc([c.category, c.supplier, c.documentRef].filter(Boolean).join(" · "))}${c.enabled ? "" : " · desativado"}</small></td>
            <td>${esc(c.kindLabel)}<small>início ${esc(c.startMonth)} · venc. dia ${esc(c.dueDay)}</small></td>
            <td>${esc(c.method)}<small>${c.byUnit.length ? c.byUnit.map(u => `${esc(u.name)}: ${fmt.brl(u.amount)}`).join(" · ") : esc(c.targets.join(" · ") || "sem destino ativo")}</small></td>
            <td class="num">${c.applies ? fmt.brl(c.competency) : "fora da competência"}</td><td class="num">${c.applies ? fmt.brl(c.cash) : ""}</td><td class="num">${c.applies ? fmt.brl(c.allocated) : ""}</td></tr>`).join("") || `<tr><td colspan="6" class="empty">Nenhum custo compartilhado cadastrado.</td></tr>`}</tbody>
          <tfoot><tr><td colspan="3">Programado em ${esc(m.label)}</td><td class="num">${fmt.brl(s.planned)}</td><td class="num"></td><td class="num">${fmt.brl(s.allocated)}</td></tr></tfoot></table></div>
      </section>
      <section class="section"><div class="section-head"><div><p class="kicker">DRE mensal da matriz</p><h2>Competência, caixa e rateio</h2><p>A competência entra no resultado e no custo/kWh dos carregadores. O caixa mostra só as parcelas que vencem no mês e não altera o resultado contábil. Inclui 12 meses à frente.</p></div></div>
        <div class="table-wrap" style="max-height:420px"><table><thead><tr><th>Competência</th><th style="width:34%">Proporção</th><th class="num">Competência</th><th class="num">Caixa</th><th class="num">Rateado</th><th class="num">Pendente</th></tr></thead>
          <tbody>${m.series.map(x => `<tr${x.key === m.monthKey ? ' style="background:var(--uby-green-soft)"' : ""}><td><strong>${esc(x.label)}</strong></td><td><div class="bar"><span style="width:${x.competency / max * 100}%"></span></div></td>
            <td class="num">${fmt.brl(x.competency)}</td><td class="num">${fmt.brl(x.cash)}</td><td class="num">${fmt.brl(x.allocated)}</td><td class="num">${x.pending > 0.009 ? `<span class="badge warn">${fmt.brl(x.pending)}</span>` : "—"}</td></tr>`).join("")}</tbody></table></div>
      </section>`;
  }

  // ---------- Caixa ----------
  // Onde cada conta do calendário é editada (mesmos destinos da tela de Pagamentos).
  function billEditHref(b, mk) {
    const key = encodeURIComponent(`${b.workId || ""}|${b.station || ""}`);
    if (b.kind === "energia") return `#/parametros/energia/${key}/${encodeURIComponent(`inv:${b.invoiceId}`)}`;
    if (b.kind === "area") return `#/parametros/area/${key}`;
    if (b.kind === "ocupacao") return `#/parametros/carregador/${key}/${encodeURIComponent("sec:ocupacao")}`;
    const id = b.billId || b.id;
    if (b.source === "Pagamento programado") return `#/parametros/programados/-/${encodeURIComponent(`pay:${id}`)}/${mk}`;
    return `#/parametros/matriz/-/${encodeURIComponent(`cost:${id}`)}/${mk}`;
  }
  function caixa(p, docs) {
    const t = p.totals;
    const badge = { paid: "ok", overdue: "bad", today: "warn", soon: "warn", pending: "neutral" };
    return `
      <section class="section"><div class="section-head"><div><p class="kicker">Calendário de caixa · ${esc(p.label)}</p><h2>Pagamentos programados por carregador</h2><p>Pagamentos recorrentes e parcelas da matriz com vencimento no mês. Clique na conta para editar; para dar baixa ou reabrir, use a conciliação.</p></div>
          <div><a class="btn primary link-btn" href="${payHref(p.monthKey)}">Dar baixa / conciliar →</a> <a class="btn link-btn" href="#/parametros/contas">Contas a pagar</a></div></div>
        <div class="grid g4" style="margin-bottom:14px">
          ${kgo("#/parametros/contas", "Abrir contas a pagar", kpi("Programado no mês", fmt.brl(t.total), `${p.list.length} compromisso(s)`, "", "lead"))}
          ${kgo(payHref(p.monthKey), "Abrir os pagamentos do mês", kpi("Em aberto", fmt.brl(t.pending), t.total > 0 ? `${fmt.pct1(t.pending / t.total * 100)} do programado` : "", "", t.pending ? "warn" : ""))}
          ${kgo(payHref(p.monthKey), "Abrir os pagamentos do mês", kpi("Vencido", fmt.brl(t.overdue), t.overdue ? "pague ou renegocie" : "nada em atraso", "", t.overdue ? "bad" : ""))}
          ${kgo(payHref(p.monthKey), "Abrir os pagamentos do mês", kpi("Pago", fmt.brl(t.paid), t.total > 0 ? `${fmt.pct1(t.paid / t.total * 100)} do programado` : ""))}
        </div>
        <div class="table-wrap"><table><thead><tr><th>Pagamento</th><th>Carregador / obra</th><th>Vencimento</th><th class="num">Valor</th><th>Situação</th></tr></thead>
          <tbody>${p.list.map(x => `<tr><td><strong><a class="edit-link" href="${billEditHref(x, p.monthKey)}" title="Abrir onde esta conta é editada">${esc(x.name)}<span aria-hidden="true"> ✎</span></a></strong><small>${esc([x.source, x.category, x.supplier].filter(Boolean).join(" · "))}</small></td><td>${x.workId ? UBY.stationLink(x.workId, x.station) : esc(x.station)}<small>${esc(x.workName)}</small></td>
            <td>${fmt.date(x.due)}<small>todo dia ${esc(x.dueDay)}</small></td><td class="num">${fmt.brl(x.amount)}</td><td><span class="badge ${badge[x.status] || "neutral"}">${esc(x.statusLabel)}</span>${x.paidAt ? `<small>em ${fmt.date(x.paidAt)}</small>` : ""}</td></tr>`).join("") || `<tr><td colspan="5" class="empty">Nenhum pagamento programado nesta competência.</td></tr>`}</tbody></table></div>
      </section>
      <section class="section"><div class="section-head"><div><p class="kicker">Documentos</p><h2>Boletos e documentos da competência</h2><p>Boletos e comprovantes anexados às contas deste mês. O arquivo só é baixado quando você clica em abrir.</p></div><div><a class="btn link-btn" href="#/parametros/documentos">Gerenciar documentos →</a></div></div>
        ${docs === null ? `<div class="note">Carregando documentos…</div>` : docs.error ? `<div class="note">Não foi possível ler os documentos: ${esc(docs.error)}</div>` : `
        <div class="table-wrap"><table><thead><tr><th>Fornecedor</th><th>Vencimento</th><th class="num">Valor</th><th>Situação</th><th>Arquivo</th></tr></thead>
          <tbody>${docs.map(d => `<tr><td><strong>${esc(d.supplier || "Documento financeiro")}</strong><small>${esc([d.category, d.document_number, d.installment_number ? `parcela ${d.installment_number}${d.installment_total ? "/" + d.installment_total : ""}` : ""].filter(Boolean).join(" · "))}</small></td>
            <td>${d.due_date ? fmt.date(d.due_date + "T12:00:00") : "—"}</td><td class="num">${fmt.brl(d.amount)}</td><td><span class="badge ${d.status === "paid" ? "ok" : "warn"}">${d.status === "paid" ? "Pago" : "Pendente"}</span></td>
            <td>${d.storage_path ? `<button class="btn" data-doc="${esc(d.id)}">Abrir arquivo</button>` : '<small>sem arquivo</small>'}</td></tr>`).join("") || `<tr><td colspan="5" class="empty">Nenhum documento nesta competência.</td></tr>`}</tbody></table></div>`}
      </section>`;
  }

  // ---------- Investidores ----------
  // Grupos separados por tracejado: rodada 1 (investidores), rodada 1 (REBP), cotas 11 em diante e a taxa da desenvolvedora.
  function investorGroups(inv) {
    const list = inv.investors || [];
    if (!list.some(i => i.founder || i.newQuota)) return [{ rows: list }];
    const round1 = list.filter(i => !i.founder && !i.newQuota), founders = list.filter(i => i.founder);
    const later = list.filter(i => i.newQuota && !i.founder);
    const quotas = rows => rows.reduce((s, i) => s + Number(i.quotas || 0), 0);
    const start = founders.map(i => i.waitingOperation ? "" : i.eligibleFrom).filter(Boolean).sort()[0];
    return [
      { head: true, title: "Rodada 1 · investidores", note: `${fmt.n1(quotas(round1))} cota(s), valor cheio por cota` }, { rows: round1 },
      ...(founders.length ? [{ head: true, sep: true, title: "Rodada 1 · REBP", note: `${fmt.n1(quotas(founders))} cota(s) da REBP na rodada 1, valor cheio por cota${start ? `; recebem a partir de ${UBY.state.api.monthName(start)}` : "; aguardando o início da operação"}` }, { rows: founders }] : []),
      ...(later.length ? [{ head: true, sep: true, title: "Cotas 11 em diante", note: `${fmt.n1(quotas(later))} cota(s); cada uma recebe ${fmt.pct1(100 - inv.founderPct)} do valor por cota e ${fmt.pct1(inv.founderPct)} vão para a taxa da desenvolvedora` }, { rows: later },
        { head: true, sep: true, title: "Taxa da desenvolvedora", note: `${fmt.pct1(inv.founderPct)} do que recebem as cotas 11 em diante, pagos à REBP` },
        { fee: { allocations: inv.months.map(m => Number(m.developerFee || 0)), due: Number(inv.developerFee || 0) } }] : [])
    ];
  }
  const groupHead = (g, cols) => `<tr><td colspan="${cols}" style="${g.sep ? "border-top:2px dashed var(--uby-muted);" : ""}padding-top:${g.sep ? 14 : 6}px"><strong style="font-size:12px;letter-spacing:.04em;text-transform:uppercase">${esc(g.title)}</strong> <small style="display:inline;margin-left:6px">${esc(g.note)}</small></td></tr>`;

  function investidores(inv) {
    return `
      <section class="section"><div class="section-head"><div><p class="kicker">Rodada 1 · apuração por competência</p><h2>Distribuição por período de aporte</h2><p>Cada mês é dividido só entre as cotas habilitadas no primeiro dia do mês, sem proporcionalidade retroativa.${inv.investors.some(i => i.founder) ? ` Da cota 11 em diante, ${fmt.pct1(inv.founderPct)} do que cada cota recebe vão para a REBP como taxa da desenvolvedora (linha à parte); a rodada 1 recebe o valor cheio por cota.` : ""}</p></div>
          <div class="meta">${inv.valid ? '<span class="badge ok">conferência fecha</span>' : '<span class="badge bad">conferência não fecha</span>'}<br>alocado ${fmt.brl(inv.totalAllocated)} · pool ${fmt.brl(inv.totalPool)}</div></div>
        <div class="toolbar" style="margin-bottom:10px"><strong style="font-size:12px">Relatórios de repasse</strong>
          <select class="select" id="repMonth">${inv.months.slice().reverse().map(m => `<option value="${esc(m.key)}">${esc(m.label)}</option>`).join("")}</select>
          <button class="btn primary" id="repMonthBtn" type="button" ${inv.months.length ? "" : "disabled"}>Gerar relatório da competência</button>
          <a class="btn link-btn" href="#/parametros/cotas">Editar cotas e rodadas</a><span class="spacer"></span><small>${inv.taxRatePct ? `Impostos: ${fmt.pct1(inv.taxRatePct)} do recebido pela UBY (ou guia lançada no mês)` : `<span class="badge warn">impostos ainda não cadastrados</span> <a href="#/parametros/cotas">cadastrar</a>`}</small></div>
        <div class="table-wrap"><table class="fin-sticky1"><thead><tr><th>Competência</th><th class="num">Antes dos impostos</th><th class="num">Impostos</th><th class="num">Resultado</th><th class="num">Prejuízo compensado</th><th class="num">Fundo de reserva</th><th class="num">Pool cotistas</th><th class="num">Cotas habilitadas</th><th class="num">Por cota</th><th class="num">Cota 11+ recebe</th><th class="num">Taxa desenvolvedora</th><th>Pagamento</th></tr></thead>
          <tbody>${inv.months.map(m => `<tr><td><strong><a class="edit-link" href="${closeHref(m.key)}" title="Abrir o fechamento deste mês">${esc(m.label)}<span aria-hidden="true"> ↗</span></a></strong></td><td class="num">${signed(m.preTax ?? m.result)}</td><td class="num">${m.taxes ? fmt.brl(m.taxes) : "—"}<small>${esc(m.taxSource || "")}</small></td><td class="num">${signed(m.result)}</td><td class="num">${m.carryIn < 0 ? signed(m.carryIn) : "—"}</td><td class="num">${fmt.brl(m.legalReserve + m.expansionReserve)}</td><td class="num">${fmt.brl(m.investorPool)}</td><td class="num">${m.eligibleQuotas}</td><td class="num">${fmt.brl(m.perQuota)}</td><td class="num">${m.newQuotas ? fmt.brl(m.perNewQuota) : "—"}</td><td class="num">${m.newQuotas ? `${fmt.brl(m.developerFee)}<small>${fmt.pct1(m.founderPct)} de ${m.newQuotas} cota(s) 11+</small>` : "—"}</td>
            <td><span class="badge ${m.status === "pago" || m.status === "paid" ? "ok" : m.status === "aprovado" ? "dc" : "neutral"}">${esc(m.status)}</span></td></tr>`).join("") || `<tr><td colspan="12" class="empty">Sem competências apuradas.</td></tr>`}</tbody></table></div>
      </section>
      <section class="section"><div class="section-head"><div><p class="kicker">Cotistas</p><h2>Apuração por cotista</h2><p>Cada cotista usa o valor da cota da própria rodada (padrão ${fmt.brl(inv.quotaValue || window.UBY_CONFIG.quotaValueDefault)}); a distribuição por cota é igual para todas${inv.investors.some(i => i.founder) ? `, e as cotas 11+ ficam com ${fmt.pct1(100 - inv.founderPct)} dela` : ""}. Distribuição a partir de ${esc(UBY.state.api.monthName(inv.distributionStartMonth || window.UBY_CONFIG.distributionStartDefault))}. Payback indicativo pelo retorno anualizado.</p></div></div>
        <div class="table-wrap"><table class="fin-sticky1"><thead><tr><th>Cotista</th><th class="num">Cotas</th><th class="num">Valor da cota</th><th class="num">Investido</th><th>Início</th>${inv.months.map(m => `<th class="num">${esc(m.label)}</th>`).join("")}<th class="num">Total devido</th><th class="num">Retorno acum.</th><th class="num">Payback</th><th>Situação</th><th></th></tr></thead>
          <tbody>${investorGroups(inv).map(g => g.head ? groupHead(g, 10 + inv.months.length) : g.fee ? `<tr><td><strong>REBP</strong><small>taxa da desenvolvedora</small></td><td class="num">—</td><td class="num">—</td><td class="num">—</td><td>${fmt.pct1(inv.founderPct)} das cotas 11+</td>${g.fee.allocations.map(a => `<td class="num">${fmt.brl(a)}</td>`).join("")}<td class="num"><strong>${fmt.brl(g.fee.due)}</strong></td><td class="num">—</td><td class="num">—</td><td></td><td><button class="btn ghost" data-extrato="${esc(UBY.reports.FEE_KEY)}" type="button">Extrato</button></td></tr>` : g.rows.map(i => `<tr><td><strong>${UBY.jump("#/parametros/cotas", esc(i.name), "Abrir o cadastro de cotas")}</strong></td><td class="num">${i.quotas}</td><td class="num">${fmt.brl(i.quotaValue || inv.quotaValue || window.UBY_CONFIG.quotaValueDefault)}</td><td class="num">${fmt.brl(i.investment)}</td><td>${i.waitingOperation ? "aguardando operação" : esc(i.eligibleFrom ? UBY.state.api.monthName(i.eligibleFrom) : "—")}</td>${i.allocations.map(a => `<td class="num">${fmt.brl(a)}</td>`).join("")}
            <td class="num"><strong>${fmt.brl(i.due)}</strong></td><td class="num">${fmt.pct(i.returnRate * 100)}</td><td class="num">${i.paybackYears ? `${fmt.n1(i.paybackYears)} anos` : "—"}</td><td>${esc(i.status)}</td><td><button class="btn ghost" data-extrato="${esc(i.name)}" type="button">Extrato</button></td></tr>`).join("")).join("") || `<tr><td colspan="${10 + inv.months.length}" class="empty">Nenhum cotista cadastrado.</td></tr>`}</tbody></table></div>
      </section>`;
  }

  function render(target, params) {
    const tab = TABS.some(([id]) => id === params[0]) ? params[0] : "resultado";
    if (tab === "estacao" && params[1] && params[1] !== ui.stationLink) { ui.stationWant = params[1]; ui.stationLink = params[1]; }
    const mk = monthArg();
    const f = UBY.data("finance", mk);
    let body = "";
    if (tab === "resultado") body = resultado(f);
    else if (tab === "dre") body = dre(f);
    else if (tab === "matriz") body = matriz(UBY.data("matrix", mk || UBY.state.months.at(-1)));
    else if (tab === "caixa") {
      const cm = mk || UBY.state.months.at(-1);
      const key = `${cm}|${UBY.state.status.loadedAt}`;
      body = caixa(UBY.data("payments", cm), docsCache.has(key) ? docsCache.get(key) : null);
      if (!docsCache.has(key)) {
        docsCache.set(key, null);
        UBY.state.api.financeDocuments(cm).then(rows => docsCache.set(key, rows)).catch(err => docsCache.set(key, { error: err.message }))
          .finally(() => { if (location.hash.startsWith("#/financeiro/caixa") || location.hash === "#/financeiro") render(target, ["caixa"]); });
      }
    }
    else if (tab === "investidores") body = investidores(UBY.data("investorDistribution"));
    else if (tab === "estacao") body = estacao(mk);
    else if (tab === "destinos") body = destinos();
    else if (tab === "fechamentos") body = fechamentos(target);

    target.innerHTML = head(f, tab) + body;
    target.querySelectorAll("#finTabs button").forEach(b => b.onclick = () => UBY.go(`#/financeiro/${b.dataset.tab}`));
    target.querySelectorAll("[data-doc]").forEach(btn => btn.onclick = async () => {
      const win = window.open("", "_blank");
      try { const r = await UBY.state.api.openFinanceDocument(btn.dataset.doc); if (win) win.location.href = r.url; }
      catch (err) { if (win) win.close(); UBY.toast(err.message, "err"); }
    });

    const stSel = target.querySelector("#finStation"); if (stSel) stSel.onchange = e => { ui.station = e.target.value; render(target, ["estacao"]); };
    const repBtn = target.querySelector("#repMonthBtn"); if (repBtn) repBtn.onclick = () => UBY.reports.competencia(target.querySelector("#repMonth").value);
    target.querySelectorAll("[data-extrato]").forEach(b => b.onclick = () => UBY.reports.cotista(b.dataset.extrato));
    target.querySelectorAll("#repFilter button").forEach(b => b.onclick = () => { ui.reportsFilter = b.dataset.v; render(target, ["fechamentos"]); });
    const repOutside = target.querySelector("#repOutside"); if (repOutside) repOutside.onchange = e => { ui.includeOutside = e.target.checked; render(target, ["fechamentos"]); };
    if (tab === "estacao") {
      const [workId, station] = ui.station.split("|");
      const s = UBY.data("stationFinance", workId, station, mk || UBY.state.months.at(-1));
      if (s) UBY.chart("chStationFin", { type: "bar", data: { labels: s.monthly.map(x => x.label), datasets: [
        { label: "Faturamento", data: s.monthly.map(x => x.revenue), backgroundColor: "#187457", borderRadius: 4 },
        { label: "Custo total", data: s.monthly.map(x => x.totalOperatingCost), backgroundColor: "#b98527", borderRadius: 4 },
        { type: "line", label: "Resultado", data: s.monthly.map(x => x.operationNet), borderColor: cssVar("--uby-ink", "#173c30"), backgroundColor: cssVar("--uby-ink", "#173c30"), tension: .3 }
      ] }, options: UBY.baseChartOptions() });
    }
    if (tab === "resultado") {
      const m = f.monthly;
      UBY.chart("chFinMonthly", {
        type: "line",
        data: { labels: m.map(x => x.label), datasets: [
          { label: "Receita", data: m.map(x => x.revenue), borderColor: "#187457", backgroundColor: "rgba(24,116,87,.1)", fill: true, tension: .3 },
          { label: "Custos totais", data: m.map(x => x.cost), borderColor: "#b98527", backgroundColor: "#b98527", tension: .3 },
          { label: "Resultado UBY", data: m.map(x => x.result), borderColor: cssVar("--uby-ink", "#173c30"), backgroundColor: cssVar("--uby-ink", "#173c30"), borderDash: [5, 4], tension: .3 }
        ] },
        options: UBY.baseChartOptions()
      });
    }
  }

  UBY.register("financeiro", { render });
})();
