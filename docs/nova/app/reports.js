/*
  Gerador de relatórios — números do motor financeiro v2 (oficiais da nova).
  Duas camadas:
    • Unificado da operação: rede inteira, todos os carregadores e cotistas (mês ou acumulado).
    • Individual por carregador: operação, resultado e destinação conforme o modelo do ponto.
  Mais o extrato do cotista. Tudo só leitura; a página sai pronta para imprimir/PDF.

  UBY.reports.build(tipo, opções) → HTML completo  (tipo: "unificado" | "carregador" | "todos" | "cotista")
  UBY.reports.unificado(mês) · carregador(obra, estação, mês) · todosCarregadores(mês) · cotista(nome)
  UBY.reports.competencia(mês) continua existindo (= unificado do mês).
*/
(function () {
  "use strict";
  const { fmt, esc } = UBY;
  const now = () => new Date().toLocaleString("pt-BR", { day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit" });
  const signed = v => `${v < 0 ? "−" : ""}${fmt.brl(Math.abs(v || 0))}`;
  const monthName = mk => (mk ? UBY.state.api.monthName(mk) : "Acumulado");
  const n = v => Number(v || 0);
  // Modo apresentação: "Amanda Bufalo" → "A.B."; nome de uma palavra só (ex.: R.EBP) fica como está.
  const initials = name => {
    const parts = String(name || "").trim().split(/\s+/).filter(Boolean);
    if (parts.length < 2) return parts[0] || "";
    // Já é sigla (com ponto ou toda maiúscula, ex.: "R.EBP 11ª Cota"): mostra a sigla, não "R.ª.C.".
    if (/\./.test(parts[0]) || /^\p{Lu}{2,}$/u.test(parts[0])) return parts[0];
    return parts.map(p => p.replace(/[^\p{L}]/gu, "").charAt(0).toUpperCase()).filter(Boolean).join(".") + ".";
  };

  const CSS = `
    *{box-sizing:border-box} body{margin:0;background:#eef1ec;font-family:Inter,Arial,sans-serif;color:#1d2a22;font-size:12.5px}
    .page{max-width:900px;margin:24px auto;background:#fff;border-radius:14px;padding:34px 38px;box-shadow:0 10px 30px rgba(0,0,0,.08)}
    .top{display:flex;justify-content:space-between;gap:20px;align-items:flex-start;border-bottom:3px solid #00c46a;padding-bottom:16px;margin-bottom:18px}
    .brand{font-weight:900;letter-spacing:.08em;font-size:11px;color:#0a1628;text-transform:uppercase}.brand b{color:#00a85a}
    h1{font-size:22px;margin:6px 0 4px;color:#0a1628} h2{font-size:13.5px;margin:22px 0 8px;color:#0a1628;text-transform:uppercase;letter-spacing:.05em}
    .sub{color:#5f6b62;font-size:11.5px;line-height:1.5} .badge{display:inline-block;border:1px solid #00a85a;color:#007a44;border-radius:99px;padding:5px 11px;font-weight:800;font-size:11px;white-space:nowrap}
    .badge.draft{border-color:#c98a1b;color:#9a6512}
    .kpis{display:grid;grid-template-columns:repeat(4,1fr);gap:10px;margin:14px 0}
    .kpi{border:1px solid #dfe6e0;border-radius:10px;padding:11px 12px;background:#f8faf7}.kpi b{display:block;font-size:16.5px;color:#0a1628;margin-bottom:3px}.kpi span{font-size:10.5px;color:#5f6b62;text-transform:uppercase;letter-spacing:.03em}
    .kpi small{display:block;color:#5f6b62;font-size:10.5px;margin-top:2px}
    .kpi.hl{background:#eafaf1;border-color:#9fe0bd}.kpi.hl b{color:#007a44}
    .kpis.k5{grid-template-columns:1.45fr repeat(4,1fr)}.kpi.big{background:#0a1628;border-color:#0a1628}.kpi.big b{font-size:25px;color:#fff;margin-bottom:5px}.kpi.big span,.kpi.big small{color:#b9c6d6}
    table{width:100%;border-collapse:collapse;margin:4px 0 6px} th{background:#f0f4f1;text-align:left;font-size:10px;padding:8px 8px;color:#3d4a41;text-transform:uppercase;letter-spacing:.03em}
    td{padding:7px 8px;border-bottom:1px solid #e6ebe7;vertical-align:top} td.n,th.n{text-align:right;white-space:nowrap} tr.t td{font-weight:800;background:#f4faf6} tr.s td{color:#5f6b62}
    tr.g td{font-weight:800;padding-top:12px;border-bottom:0;color:#0a1628}
    .two{display:grid;grid-template-columns:1fr 1fr;gap:20px}
    .note{margin-top:16px;padding:12px 14px;border-radius:10px;background:#fbf7ec;border:1px solid #eedcad;color:#6b5217;font-size:11.5px;line-height:1.5}
    .note .crit{margin:8px 0 10px;padding-left:18px}.note .crit li{margin:3px 0}
    .sign{display:grid;grid-template-columns:1fr 1fr;gap:40px;margin-top:46px}.sign div{border-top:1px solid #9aa59d;padding-top:6px;font-size:11px;color:#5f6b62;text-align:center}
    .foot{margin-top:24px;font-size:10px;color:#8a958c;text-align:center}
    table.tl{font-size:11px}table.tl th{white-space:normal;line-height:1.25;vertical-align:bottom}table.tl td,table.tl th{padding:6px 5px}
    .chart{border:1px solid #dfe6e0;border-radius:10px;padding:10px 12px 6px;background:#fbfdfb;margin:8px 0 4px;break-inside:avoid}
    .chart .ct{display:flex;justify-content:space-between;gap:10px;font-size:11px;color:#3d4a41;font-weight:700;margin-bottom:2px}
    .chart .lg{display:flex;gap:12px;font-weight:600;color:#5f6b62}.chart .lg i{display:inline-block;width:10px;height:3px;border-radius:2px;margin-right:4px;vertical-align:middle}
    .chart svg{width:100%;height:auto;display:block}.peak{display:inline-block;background:#0a1628;color:#fff;border-radius:99px;padding:3px 9px;font-size:10.5px;font-weight:800}
    .actions{max-width:900px;margin:18px auto 0;display:flex;gap:8px;justify-content:flex-end}.actions button{border:0;border-radius:8px;padding:9px 14px;font-weight:800;cursor:pointer;background:#0a1628;color:#fff}
    @media print{body{background:#fff}.page{box-shadow:none;margin:0;max-width:none;border-radius:0;padding:12mm;break-after:page}.page:last-child{break-after:auto}.actions{display:none}}`;

  // O título vira o nome do arquivo ao salvar em PDF: "Relatório - CENTRAL JK - Set-2026".
  // Sem "UBY RECHARGE - " repetido e sem "/" (o navegador cortava o nome na barra do mês).
  // Padrão: "UBY Recharge — Prestação de contas - Central JK - 09-26" (tipo, local, mês-ano).
  const placeName = s => String(s || "").replace(/^\s*UBY RECHARGE\s*-\s*/i, "").trim().toLowerCase()
    .replace(/(^|\s)(\S+)/g, (m, sp, w) => sp + (w.replace(/\./g, "").length <= 2 ? w.toUpperCase() : w.charAt(0).toUpperCase() + w.slice(1)));
  const mmYY = mk => /^\d{4}-\d{2}$/.test(mk || "") ? `${mk.slice(5, 7)}-${mk.slice(2, 4)}` : "Acumulado";
  const fileTitle = (type, place, mk) => [`UBY Recharge — ${type}`, place ? placeName(place) : "", mmYY(mk)].filter(Boolean).map(p => p.replace(/[\\/:*?"<>|]+/g, "-")).join(" - ");
  function doc(title, pages) {
    return `<!doctype html><html lang="pt-BR"><head><meta charset="utf-8"><title>${esc(title)}</title><style>${CSS}</style></head><body>
      <div class="actions"><button onclick="var o=parent.document.title;try{parent.document.title=document.title}catch(e){}window.addEventListener('afterprint',function(){try{parent.document.title=o}catch(e){}},{once:true});window.print()">Imprimir / salvar PDF</button></div>${pages.map(p => `<div class="page">${p}</div>`).join("")}</body></html>`;
  }
  function open(html) {
    const url = URL.createObjectURL(new Blob([html], { type: "text/html;charset=utf-8" }));
    const win = window.open(url, "_blank");
    if (!win) alert("O navegador bloqueou a nova aba. Libere pop-ups para este site e tente de novo.");
    setTimeout(() => URL.revokeObjectURL(url), 120000);
  }
  const header = (title, sub, status) => `<div class="top"><div><div class="brand">UBY <b>Recharge</b> · Relatório</div><h1>${esc(title)}</h1><div class="sub">${sub}</div></div>
    <span class="badge ${status === "pago" || status === "aprovado" ? "" : "draft"}">${esc(status === "pago" ? "Pago" : status === "aprovado" ? "Aprovado" : "Prévia para aprovação")}</span></div>`;
  const foot = () => `<div class="foot">Gerado em ${now()} pela Nova Plataforma UBY · motor financeiro v2 (regras auditadas em 26/09/2026). Valores em reais.</div>`;
  const kpi = (label, value, small = "", hl = false) => `<div class="kpi ${hl ? "hl" : ""}"><b>${value}</b><span>${esc(label)}</span>${small ? `<small>${small}</small>` : ""}</div>`;
  const row = (label, value, cls = "", note = "") => `<tr class="${cls}"><td>${label}${note ? `<div class="sub">${esc(note)}</div>` : ""}</td><td class="n">${signed(value)}</td></tr>`;

  // Mesmos grupos do Financeiro: rodada 1 (investidores), rodada 1 (REBP), cotas 11+ e a taxa da desenvolvedora.
  function repasseGroups(list, inv, fee) {
    if (!list.some(i => i.founder || i.newQuota)) return [{ rows: list }];
    const round1 = list.filter(i => !i.founder && !i.newQuota), founders = list.filter(i => i.founder);
    const later = list.filter(i => i.newQuota && !i.founder);
    return [
      { head: true, title: "Rodada 1 · investidores", note: "valor cheio por cota" }, { rows: round1 },
      ...(founders.length ? [{ head: true, sep: true, title: "Rodada 1 · REBP", note: "cotas da REBP na rodada 1, valor cheio por cota" }, { rows: founders }] : []),
      ...(later.length ? [{ head: true, sep: true, title: "Cotas 11 em diante", note: `cada cota recebe ${fmt.pct1(100 - inv.founderPct)} do valor por cota; ${fmt.pct1(inv.founderPct)} vão para a taxa da desenvolvedora` }, { rows: later },
        { head: true, sep: true, title: "Taxa da desenvolvedora", note: `${fmt.pct1(inv.founderPct)} do que recebem as cotas 11 em diante, pagos à REBP` }, { fee: { value: fee } }] : [])
    ];
  }

  // ---------------------------------------------------------------- unificado
  function pageUnificado(mk, until) {
    const acc = !mk;
    // Consolidado "do início até o fechamento de X": o motor calcula só até X (teto de competência).
    const capped = until && acc ? UBY.state.api.withUntil(until, () => ({ f: UBY.state.api.finance(""), inv: UBY.state.api.investorDistribution(), cmd: UBY.state.api.command("") })) : null;
    const f = capped ? capped.f : UBY.data("finance", mk || ""), inv = capped ? capped.inv : UBY.data("investorDistribution"), cmd = capped ? capped.cmd : UBY.data("command", mk || "");
    const d = f.dre, p = d.policy;
    const idx = acc ? -1 : inv.months.findIndex(x => x.key === mk);
    const m = idx >= 0 ? inv.months[idx] : null;
    const units = cmd.units || [];
    const sessions = units.reduce((s, u) => s + n(u.sessions), 0), energy = units.reduce((s, u) => s + n(u.energy), 0);
    const cotistas = acc ? inv.investors.map(i => ({ ...i, value: i.due })) : inv.investors.map(i => ({ ...i, value: idx >= 0 ? i.allocations[idx] || 0 : 0 })).filter(i => i.eligibleFrom <= mk);
    const devFee = acc ? n(inv.developerFee) : n(m?.developerFee);
    const monthsRows = inv.months.filter(x => acc || x.key === mk);
    const status = acc ? "pendente" : (m?.status || "pendente");
    const approval = !acc && m?.approvedAt ? ` · aprovado em ${fmt.dt(m.approvedAt)}${m.approvedBy ? ` por ${esc(m.approvedBy)}` : ""}${m.paidAt ? ` · pago em ${fmt.date(m.paidAt + "T12:00:00")}` : ""}` : "";
    const changed = !acc && m?.snapshot && (Math.abs(n(m.snapshot.investorPool) - n(m.investorPool)) > 0.009 || Math.abs(n(m.snapshot.result) - n(m.result)) > 0.009);
    return `${header(`Relatório unificado da operação · ${capped ? `consolidado do início até o fechamento de ${monthName(until)}` : monthName(mk)}`,`${d.ownedCount} ativo(s) UBY e ${d.partnerCount} parceiro(s) com royalty · ${inv.investors.length} cotista(s) · ${esc(p.roundLabel || "")}${acc ? ` · ${inv.months.length} competência(s) de distribuição` : ""}${approval}`, status)}
      ${changed ? `<div class="note" style="border-color:#e0a4a0;background:#fdf0ef;color:#8a2f2a"><strong>Os números mudaram depois da aprovação.</strong> Aprovado: resultado ${signed(m.snapshot.result)} · pool ${fmt.brl(m.snapshot.investorPool)} (${fmt.brl(m.snapshot.perQuota)} por cota). Agora: resultado ${signed(m.result)} · pool ${fmt.brl(m.investorPool)}. Revise em Parâmetros e custos → Fechamentos.</div>` : ""}
      <div class="kpis k5">
        <div class="kpi big"><b>${fmt.brl(d.networkRevenue)}</b><span>Faturamento bruto</span><small>${fmt.int(sessions)} recargas · ${fmt.kwh0(energy)}</small></div>
        ${kpi("Recebido pela UBY", fmt.brl(d.networkRevenue - d.platform - d.management - (d.areaAtSource || 0) + d.royalties), d.areaAtSource ? "após plataforma, P3 e área paga na origem, mais royalties" : "após plataforma e P3, mais royalties")}
        ${kpi("Resultado após impostos", signed(d.networkResult), d.taxesTotal ? `impostos do período ${fmt.brl(d.taxesTotal)}` : "sem imposto lançado")}
        ${kpi("Fundo de reserva", fmt.brl(d.reserve), `${fmt.pct1(p.expansionReservePct)} do lucro líquido`)}
        ${kpi("Pool dos cotistas", fmt.brl(d.investorPool), acc ? "soma das competências" : `${fmt.brl(m?.perQuota || 0)} por cota`, true)}
      </div>
      <h2>Operação por carregador</h2>
      <table><thead><tr><th>Carregador</th><th>Modelo</th><th class="n">Recargas</th><th class="n">Clientes</th><th class="n">Energia</th><th class="n">Faturamento</th><th class="n">Ocupação</th></tr></thead><tbody>
        ${units.map(u => `<tr><td>${esc(u.station)}<div class="sub">${esc(u.workName || "")}</div></td><td>${esc(UBY.modelLabel(u.model))}</td><td class="n">${fmt.int(u.sessions)}</td><td class="n">${fmt.int(u.clients)}</td><td class="n">${fmt.kwh0(u.energy)}</td><td class="n">${fmt.brl(u.revenue)}</td><td class="n">${fmt.pct1(u.occupancy)}</td></tr>`).join("") || `<tr><td colspan="7">Sem operação no período.</td></tr>`}
        <tr class="t"><td>Total</td><td></td><td class="n">${fmt.int(sessions)}</td><td></td><td class="n">${fmt.kwh0(energy)}</td><td class="n">${fmt.brl(units.reduce((s, u) => s + n(u.revenue), 0))}</td><td></td></tr>
      </tbody></table>
      <h2>Demonstração do resultado da rede</h2>
      <table><tbody>
        <tr class="g"><td colspan="2">Faturamento</td></tr>
        ${row("Recargas dos ativos UBY (faturamento bruto)", d.rechargeRevenue)}${d.extraRevenue ? row("Receitas operacionais complementares", d.extraRevenue) : ""}${d.marketing ? row("Marketing e contratos", d.marketing) : ""}
        ${row("Faturamento bruto", d.networkRevenue, "t")}
        <tr class="g"><td colspan="2">Splits retidos antes do repasse</td></tr>
        ${d.platform ? row("App / plataforma de recarga", -d.platform, "", "retido pela plataforma no repasse") : ""}${d.management ? row("Gestão P3", -d.management, "", "split pago direto à P3") : ""}
        ${d.areaAtSource ? row("Área paga na origem", -d.areaAtSource, "", "a plataforma divide direto com o local (ex.: Shopping Aurora); não passa pela conta da UBY") : ""}
        ${row("Repasse dos ativos UBY (cai na conta)", d.networkRevenue - d.platform - d.management - (d.areaAtSource || 0), "t")}
        ${d.royalties ? row("Royalties de parceiros", d.royalties) : ""}
        ${row("Recebido pela UBY", d.networkRevenue - d.platform - d.management - (d.areaAtSource || 0) + d.royalties, "t")}
        ${d.management || d.partnerManagement ? row("Recebido pela P3 (gestão)", d.management + (d.partnerManagement || 0), "", d.partnerManagement ? `${fmt.brl(d.management)} dos ativos UBY + ${fmt.brl(d.partnerManagement)} da gestão de parceiros` : "split pago direto à P3") : ""}
        <tr class="g"><td colspan="2">Custos da UBY</td></tr>
        ${row(d.energyReimbursement ? "Energia (já abatido o reembolso de energia recebido)" : "Energia", -d.energyCost, "", d.energyReimbursement ? `reembolso recebido de ${fmt.brl(d.energyReimbursement)} (kWh × tarifa da Copel), sem gestão, área ou imposto` : "")}${d.directOperation ? row("Operação direta dos carregadores", -d.directOperation) : ""}${d.matrizDedicated ? row("Custos exclusivos de carregadores", -d.matrizDedicated) : ""}${d.otherMatriz ? row("Custos centrais da matriz (rateio)", -d.otherMatriz) : ""}${d.matrizTaxCost ? row("Tributos centralizados da matriz", -d.matrizTaxCost) : ""}
        ${d.areaParticipation - (d.areaAtSource || 0) > 0.004 ? row("Participação da área", -(d.areaParticipation - (d.areaAtSource || 0))) : ""}
        ${row("Resultado antes dos impostos", d.operationalResult + (d.taxes || 0) + d.royalties, "t")}
        ${row(`Impostos sobre o recebido pela UBY${m?.taxSource ? ` (${m.taxSource})` : ""}`, -(d.taxesTotal || 0), "",
          d.taxesTotal ? `base: ${fmt.brl(d.networkTaxBase || 0)} recebidos pela UBY (faturamento bruto menos plataforma, P3 e área paga na origem, mais royalties)${d.taxes ? ` · ${fmt.brl(d.taxes)} já aparecem no resultado de cada carregador` : ""}` : "nenhum imposto lançado no período")}
        ${row("Resultado após impostos", d.networkResult, "t")}
        <tr class="g"><td colspan="2">Destinação</td></tr>
        ${!acc && m && m.carryIn < 0 ? row("Compensação de prejuízo de meses anteriores", m.carryIn, "s") : ""}
        ${row("Resultado distribuível", d.distributable || 0)}
        ${row(`Fundo de reserva (${fmt.pct1(p.expansionReservePct)} do lucro líquido)`, -d.expansionReserve)}
        ${row(`Pool dos cotistas (${fmt.pct1(p.investorPct)} após o fundo de reserva)`, d.investorPool, "t")}
      </tbody></table>
      <h2>Resultado por carregador</h2>
      <table><thead><tr><th>Carregador</th><th>Modelo</th><th class="n">Faturamento</th><th class="n">Custos</th><th class="n">Resultado</th><th class="n">Margem</th></tr></thead><tbody>
        ${f.rows.map(s => `<tr><td>${esc(s.station)}</td><td>${esc(s.modelLabel)}</td><td class="n">${fmt.brl(s.revenue)}</td><td class="n">${s.partner ? "—" : fmt.brl(s.totalOperatingCost)}</td><td class="n">${s.partner ? `${fmt.brl(s.ubyRoyalty)}<div class="sub">royalty UBY</div>` : signed(s.operationNet)}</td><td class="n">${s.partner ? "—" : fmt.pct1(s.operationMargin)}</td></tr>`).join("") || `<tr><td colspan="6">Sem carregadores no período.</td></tr>`}
      </tbody></table>
      <h2>${acc ? "Evolução por competência" : "Competência"}</h2>
      <table><thead><tr><th>Competência</th><th class="n">Antes dos impostos</th><th class="n">Impostos</th><th class="n">Resultado</th><th class="n">Prejuízo compensado</th><th class="n">Pool cotistas</th><th class="n">Cotas</th><th class="n">Por cota</th><th class="n">Taxa desenvolvedora</th><th>Situação</th></tr></thead><tbody>
        ${monthsRows.map(x => `<tr><td>${esc(x.label)}</td><td class="n">${signed(x.preTax ?? x.result)}</td><td class="n">${x.taxes ? fmt.brl(x.taxes) : "—"}</td><td class="n">${signed(x.result)}</td><td class="n">${x.carryIn < 0 ? signed(x.carryIn) : "—"}</td><td class="n">${fmt.brl(x.investorPool)}</td><td class="n">${x.eligibleQuotas}</td><td class="n">${fmt.brl(x.perQuota)}</td><td class="n">${x.newQuotas ? `${fmt.brl(x.developerFee)} (${fmt.pct1(x.founderPct)} de ${x.newQuotas} cota(s) 11+)` : "—"}</td><td>${esc(x.status)}</td></tr>`).join("") || `<tr><td colspan="10">Competência fora do período de distribuição (a partir de ${esc(monthName(inv.distributionStartMonth))}).</td></tr>`}
      </tbody></table>
      <h2>Repasse por cotista</h2>
      <table><thead><tr><th>Cotista</th><th class="n">Cotas</th><th class="n">Valor da cota</th><th class="n">Investido</th>${acc ? `<th class="n">Retorno acum.</th>` : `<th class="n">Por cota</th>`}<th class="n">${acc ? "Total a receber" : "Repasse do mês"}</th></tr></thead><tbody>
        ${repasseGroups(cotistas, inv, devFee).map(g => g.head ? `<tr class="g"><td colspan="6" style="${g.sep ? "border-top:2px dashed #68746b;" : ""}">${esc(g.title)}<div class="sub">${esc(g.note)}</div></td></tr>` : g.fee ? `<tr><td>REBP<div class="sub">taxa da desenvolvedora</div></td><td class="n">—</td><td class="n">—</td><td class="n">—</td><td class="n">${fmt.pct1(inv.founderPct)} das cotas 11+</td><td class="n"><strong>${fmt.brl(g.fee.value)}</strong></td></tr>` : g.rows.map(i => `<tr><td>${esc(initials(i.name))}</td><td class="n">${i.quotas}</td><td class="n">${fmt.brl(i.quotaValue)}</td><td class="n">${fmt.brl(i.investment)}</td><td class="n">${acc ? fmt.pct(i.returnRate * 100) : fmt.brl(i.newQuota && !i.founder && m?.newQuotas ? m.perNewQuota : m?.perQuota || 0)}</td><td class="n"><strong>${fmt.brl(i.value)}</strong></td></tr>`).join("")).join("") || `<tr><td colspan="6">Nenhum cotista habilitado.</td></tr>`}
        <tr class="t"><td>Total</td><td class="n">${cotistas.reduce((s, i) => s + n(i.quotas), 0)}</td><td></td><td class="n">${fmt.brl(cotistas.reduce((s, i) => s + n(i.investment), 0))}</td><td></td><td class="n">${fmt.brl(cotistas.reduce((s, i) => s + n(i.value), 0) + devFee)}</td></tr>
      </tbody></table>
      <div class="note">Cada competência é dividida somente entre as cotas habilitadas no primeiro dia do mês.${inv.investors.some(i => i.founder) ? ` Da cota 11 em diante, ${fmt.pct1(inv.founderPct)} do que cada cota recebe vão para a REBP como taxa da desenvolvedora (linha à parte); as 10 cotas da rodada 1 recebem o valor cheio.` : ""} O lucro só é distribuído depois de cobrir prejuízos de meses anteriores. Carregadores só de gestão P3 ficam fora do resultado da UBY; parceiros entram apenas pelo royalty. ${d.taxesTotal ? "" : "<strong>Atenção: não há imposto lançado no período.</strong> "}Confira documentos e aprove antes de pagar.</div>
      <div class="sign"><div>Responsável financeiro · UBY Recharge</div><div>Aprovação</div></div>${foot()}`;
  }

  // ---------------------------------------------------------------- individual
  function pageCarregador(workId, station, mk) {
    const s = UBY.data("stationFinance", workId, station, mk);
    if (!s || !s.finance) return `${header(`Relatório do carregador · ${station}`, "Sem competência com operação para este carregador.", "pendente")}${foot()}`;
    const f = s.finance, st = s.settings || {};
    let u = null;
    try { u = UBY.data("usage", { kind: "station", workId, station, monthKey: s.monthKey }).kpis; } catch (_) {}
    const model = f.model;
    // Fundo de reserva da SCP (10% do lucro líquido): aplicado de fato uma vez só no consolidado da rede;
    // aqui mostra a parte que este ponto gera, para o relatório chegar ao valor real do ponto.
    const reserveOn = (model === "uby" || model === "hybrid") && n(st.reservePct) > 0;
    const reserveOf = v => reserveOn ? Math.max(n(v), 0) * n(st.reservePct) / 100 : 0;
    const reserve = reserveOf(f.ubyNet), realValue = n(f.ubyNet) - reserve;
    const opRevenue = s.revenueLines.filter(l => l.scope !== "non_operational"), mkt = s.revenueLines.filter(l => l.scope === "non_operational");
    // Custo lançado na matriz para um carregador só (ex.: seguro) aparece como custo dele, não como rateio.
    const localCosts = s.costLines.filter(l => !l.matrix || l.dedicated), matrix = s.costLines.filter(l => l.matrix && !l.dedicated);
    const dest = {
      uby: () => reserveOn
        ? `${row("Resultado do ponto para a UBY (lucro líquido)", f.ubyNet)}${row(`Fundo de reserva (${fmt.pct1(st.reservePct)} do lucro líquido)`, -reserve, "", f.ubyNet > 0 ? "retido na UBY antes do pool dos cotistas" : "sem retenção em mês de prejuízo")}${row("Valor real do ponto (após o fundo de reserva)", realValue, "t")}`
        : row("Resultado do ponto para a UBY", f.ubyNet, "t"),
      hybrid: () => dest.uby() + (f.p3SocietyProfit ? row("Participação P3 (sociedade AC/DC)", f.p3SocietyProfit) : ""),
      third_party_management: () => `${row("Royalty de marca UBY", f.ubyRoyalty)}${row("Gestão P3", f.management)}${row("Resultado do parceiro (repasse)", f.partnerShare, "t")}`,
      management_only: () => `${row("Gestão P3", f.management)}${row("Resultado do parceiro (repasse)", f.partnerShare, "t")}`,
      p3_society: () => `${row("Gestão P3", f.management)}${row("Participação P3 na sociedade", f.p3SocietyProfit)}${row("Participação do sócio (repasse)", f.partnerShare, "t")}`
    };
    return `${header(`Relatório do carregador · ${s.station}`, `${esc(s.workName)} · ${esc(s.modelLabel)} · competência ${esc(monthName(s.monthKey))}`, "pendente")}
      <div class="kpis">
        ${kpi("Faturamento", fmt.brl(f.totalRevenue || f.revenue), `${fmt.int(u?.validSessions ?? u?.sessions ?? 0)} recargas · ${fmt.int(u?.clients ?? 0)} clientes`)}
        ${kpi("Energia entregue", fmt.kwh0(f.energy), u ? `ocupação ${fmt.pct1(u.occupancy)}` : "")}
        ${kpi("Custos totais", fmt.brl(f.totalOperatingCost), f.totalCostPerKWh ? `${fmt.brl(f.totalCostPerKWh)}/kWh` : "")}
        ${reserveOn ? kpi("Valor real do ponto", signed(realValue), `resultado ${signed(f.ubyNet)} − fundo de reserva ${fmt.brl(reserve)}`, true)
          : kpi(model === "third_party_management" ? "Repasse ao parceiro" : "Resultado do ponto", signed(model === "third_party_management" || model === "management_only" ? f.partnerShare : f.operationNet), f.operationMargin ? `margem ${fmt.pct1(f.operationMargin)}` : "", true)}
      </div>
      ${u ? `<h2>Operação</h2><div class="two"><table><tbody>
          <tr><td>Recargas</td><td class="n">${fmt.int(u.validSessions)}</td></tr><tr><td>Clientes</td><td class="n">${fmt.int(u.clients)}</td></tr>
          <tr><td>Energia por recarga</td><td class="n">${fmt.n1(u.avgKwh)} kWh</td></tr></tbody></table>
        <table><tbody>
          <tr><td>Ocupação real</td><td class="n">${fmt.pct1(u.occupancy)}</td></tr><tr><td>Ticket médio</td><td class="n">${fmt.brl(u.avgTicket)}</td></tr>
          <tr><td>Preço médio</td><td class="n">${fmt.brl(u.revPerKwh)}/kWh</td></tr><tr><td>Tempo médio</td><td class="n">${fmt.hours(u.avgDuration)}</td></tr>
          <tr><td>Ociosidade cobrada</td><td class="n">${fmt.brl(u.idleValue)}</td></tr></tbody></table></div>` : ""}
      <h2>Demonstração do resultado do ponto</h2>
      <table><tbody>
        <tr class="g"><td colspan="2">Receitas</td></tr>
        ${row("Recargas", f.revenue)}${opRevenue.map(l => row(esc(l.label), l.actual)).join("")}${mkt.map(l => row(`${esc(l.label)} (marketing)`, l.actual)).join("")}
        ${row("Faturamento total", f.totalRevenue || f.revenue, "t")}
        <tr class="g"><td colspan="2">Custos</td></tr>
        ${n(f.energyReimbursement) > 0 ? `${row("Energia (Copel + usina)", -n(f.energyCostGross))}${row(`Reembolso de energia — ${esc(f.energyReimb?.payer || "Lava Car")} (${fmt.kwh0(f.energyReimb?.kwh)} × ${fmt.brl(f.energyReimb?.rate)}/kWh)`, f.energyReimbursement, "", "devolução de energia já paga: não é receita e não gera gestão nem repasse da área")}` : row("Energia", -f.energyCost)}
        ${localCosts.map(l => row(esc(l.label), -l.actual)).join("")}
        ${matrix.map(l => row(`${esc(l.label)} (matriz)`, -l.actual, "", l.rule)).join("")}
        ${f.taxes ? row(f.receivedBase ? `Impostos sobre o recebido pela UBY (${(f.taxes / f.receivedBase * 100).toLocaleString("pt-BR", { maximumFractionDigits: 2 })}%)` : `Impostos (${(f.revenue ? f.taxes / f.revenue * 100 : st.taxRatePct).toLocaleString("pt-BR", { maximumFractionDigits: 2 })}%)`, -f.taxes, "", f.receivedBase ? `sobre ${fmt.brl(f.receivedBase)} que a UBY recebe deste carregador (faturamento − plataforma − P3${f.areaAtSource ? " − área paga na origem" : ""})` : "") : ""}
        ${row(`Gestão P3 (${fmt.pct1(st.managementPct)}${model === "third_party_management" || model === "management_only" ? " do líquido" : ""})`, -f.management)}${f.platform ? row(`App / plataforma (${fmt.pct1(st.platformPct)})`, -f.platform) : ""}
        ${f.areaParticipation ? row(`Participação da área (${fmt.pct1(f.areaSharePct)})`, -f.areaParticipation) : ""}${f.ubyRoyalty ? row(`Royalty de marca UBY (${fmt.pct1(st.ubyRoyaltyPct)} do líquido)`, -f.ubyRoyalty) : ""}
        ${row("Resultado operacional do ponto", f.operationNet, "t")}
        <tr class="g"><td colspan="2">Destinação</td></tr>
        ${(dest[model] || dest.uby)()}
      </tbody></table>
      ${(() => {
        // Evolução até a competência do relatório; % = resultado ÷ valor investido (no mês e no acumulado).
        const inv = n(s.returns?.investment || f.investmentValue);
        const list = s.monthly.filter(x => x.key <= s.monthKey);
        const sum = k => list.reduce((a, x) => a + n(x[k]), 0);
        const pct = v => inv > 0 ? fmt.pct(v / inv * 100) : "—";
        const accResult = sum("paybackBase");
        const accReserve = list.reduce((a, x) => a + reserveOf(x.ubyNet), 0);
        return `${inv ? `<h2>Valor investido</h2><table><tbody><tr><td>Investimento no ponto</td><td class="n">${fmt.brl(inv)}</td></tr></tbody></table>` : ""}
      <h2>Evolução mensal do ponto</h2>
      <table><thead><tr><th>Competência</th><th class="n">Energia</th><th class="n">Faturamento</th><th class="n">Custos</th><th class="n">Resultado</th>${reserveOn ? `<th class="n">Fundo de reserva</th><th class="n">Valor real</th>` : ""}${inv ? `<th class="n">% do investido</th>` : ""}</tr></thead><tbody>
        ${list.map(x => `<tr class="${x.key === s.monthKey ? "t" : ""}"><td>${esc(x.label)}</td><td class="n">${fmt.kwh0(x.energy)}</td><td class="n">${fmt.brl(x.totalRevenue || x.revenue)}</td><td class="n">${fmt.brl(x.totalOperatingCost)}</td><td class="n">${signed(x.operationNet)}</td>${reserveOn ? `<td class="n">${fmt.brl(reserveOf(x.ubyNet))}</td><td class="n">${signed(n(x.ubyNet) - reserveOf(x.ubyNet))}</td>` : ""}${inv ? `<td class="n">${pct(n(x.paybackBase))}</td>` : ""}</tr>`).join("")}
        <tr class="t"><td>Acumulado</td><td class="n">${fmt.kwh0(sum("energy"))}</td><td class="n">${fmt.brl(list.reduce((a, x) => a + n(x.totalRevenue || x.revenue), 0))}</td><td class="n">${fmt.brl(sum("totalOperatingCost"))}</td><td class="n">${signed(sum("operationNet"))}</td>${reserveOn ? `<td class="n">${fmt.brl(accReserve)}</td><td class="n">${signed(sum("ubyNet") - accReserve)}</td>` : ""}${inv ? `<td class="n">${pct(accResult)}</td>` : ""}</tr>
      </tbody></table>`;
      })()}
      ${reserveOn ? `<div class="note">O fundo de reserva (${fmt.pct1(st.reservePct)} do lucro líquido) é retido uma vez só, no resultado consolidado da rede, antes do pool dos cotistas; aqui aparece a parte gerada por este ponto para mostrar o valor real dele. Em mês de prejuízo não há retenção.</div>` : ""}
      ${(s.flags || []).includes("fatura-copiada") ? `<div class="note">A fatura de energia desta competência era cópia do mês anterior; o custo foi calculado por kWh × tarifa até a fatura real ser lançada.</div>` : ""}
      <div class="sign"><div>Responsável · UBY Recharge</div><div>${model === "third_party_management" || model === "management_only" || model === "p3_society" ? "Parceiro" : "Aprovação"}</div></div>${foot()}`;
  }

  // ---------------------------------------------------------------- cotista
  const FEE_KEY = "__taxa_desenvolvedora__";
  function pageTaxa() {
    const inv = UBY.data("investorDistribution");
    const rows = inv.months.filter(m => n(m.newQuotas) > 0);
    return `${header("Extrato da taxa da desenvolvedora · REBP", `${fmt.pct1(inv.founderPct)} do que recebem as cotas 11 em diante, desde o início de cada uma`, "pendente")}
      <div class="kpis">${kpi("Total da taxa", fmt.brl(inv.developerFee), "", true)}${kpi("Percentual", fmt.pct1(inv.founderPct))}</div>
      <h2>Mês a mês</h2>
      <table><thead><tr><th>Competência</th><th class="n">Valor por cota</th><th class="n">Cotas 11+</th><th class="n">Taxa (${fmt.pct1(inv.founderPct)})</th><th>Situação</th></tr></thead><tbody>
        ${rows.map(m => `<tr><td>${esc(m.label)}</td><td class="n">${fmt.brl(m.perQuota)}</td><td class="n">${n(m.newQuotas)}</td><td class="n"><strong>${fmt.brl(m.developerFee)}</strong></td><td>${esc(m.status)}</td></tr>`).join("") || `<tr><td colspan="5">Ainda não há cota 11+ recebendo.</td></tr>`}
        <tr class="t"><td>Total</td><td></td><td></td><td class="n">${fmt.brl(inv.developerFee)}</td><td></td></tr>
      </tbody></table>
      <div class="note">A taxa é separada das 2 cotas da REBP na rodada 1, que têm extrato próprio.</div>${foot()}`;
  }

  function pageCotista(name) {
    const inv = UBY.data("investorDistribution");
    if (name === FEE_KEY) return pageTaxa();
    const i = inv.investors.find(x => x.name === name);
    if (!i) return `${header("Extrato do cotista", "Cotista não encontrado.", "pendente")}${foot()}`;
    const rows = inv.months.map((m, k) => ({ m, value: i.allocations[k] || 0 })).filter(r => r.m.key >= i.eligibleFrom);
    const kindNote = i.newQuota ? ` · cota 11+: ${fmt.pct1(100 - inv.founderPct)} do valor por cota` : "";
    return `${header(`Extrato do cotista · ${i.name}`, `${i.quotas} cota(s) a ${fmt.brl(i.quotaValue)} · investido ${fmt.brl(i.investment)} · ${i.waitingOperation ? "aguardando início da operação de "+esc(i.linkedStation) : "habilitado desde "+esc(monthName(i.eligibleFrom))}${kindNote}`, i.status)}
      <div class="kpis">
        ${kpi("Investido", fmt.brl(i.investment))}${kpi("Total a receber", fmt.brl(i.due), "", true)}
        ${kpi("Retorno acumulado", fmt.pct(i.returnRate * 100))}${kpi("Retorno anualizado", i.annualized ? fmt.pct(i.annualized * 100) : "—")}
      </div>
      <h2>Mês a mês</h2>
      <table><thead><tr><th>Competência</th><th class="n">Resultado da rede</th><th class="n">Pool dos cotistas</th><th class="n">Cotas habilitadas</th><th class="n">Valor por cota</th><th class="n">Seu repasse</th><th>Situação</th></tr></thead><tbody>
        ${rows.map(r => `<tr><td>${esc(r.m.label)}</td><td class="n">${signed(r.m.result)}</td><td class="n">${fmt.brl(r.m.investorPool)}</td><td class="n">${r.m.eligibleQuotas}</td><td class="n">${fmt.brl(i.newQuota && !i.founder && r.m.newQuotas ? r.m.perNewQuota : r.m.perQuota)}</td><td class="n"><strong>${fmt.brl(r.value)}</strong></td><td>${esc(r.m.status)}</td></tr>`).join("") || `<tr><td colspan="7">Sem competências desde a habilitação.</td></tr>`}
        <tr class="t"><td>Total</td><td></td><td></td><td></td><td></td><td class="n">${fmt.brl(i.due)}</td><td></td></tr>
      </tbody></table>
      <div class="note">O resultado da rede já considera energia, custos dos carregadores, custos centrais, gestão, impostos sobre o recebido pela UBY (11,33%) e a compensação de prejuízos anteriores. O fundo de reserva (10% do lucro líquido) é descontado antes do pool dos cotistas.${i.founder ? ` A taxa da desenvolvedora (${fmt.pct1(inv.founderPct)} das cotas 11+) tem extrato próprio.` : i.newQuota ? ` Como cota 11+, você recebe ${fmt.pct1(100 - inv.founderPct)} do valor por cota; ${fmt.pct1(inv.founderPct)} vão para a desenvolvedora.` : ""}${i.paybackYears ? ` Payback indicativo no ritmo atual: ${fmt.n1(i.paybackYears)} anos.` : ""}</div>${foot()}`;
  }

  // ---------------------------------------------------------------- área (dono do local)
  // Prestação de contas ao parceiro da área: reembolso da energia (kWh vendidos ×
  // tarifa, quando o ponto usa a energia do local) + participação sobre o faturamento.
  // Gráfico de curvas suaves com área (SVG, imprime igual na tela e no PDF). Cada série tem a própria escala
  // (axis "right" usa a escala da direita); mark = faixa destacada (ex.: horário de pico).
  function curveChart({ title, labels, series, h = 150, legend = true, mark = null, tick = 1, shared = false }) {
    const W = 820, H = h, L = 40, R = series.some(s => s.axis === "right") ? 40 : 12, T = 10, B = 22, iw = W - L - R, ih = H - T - B;
    const xs = i => L + (labels.length > 1 ? i * iw / (labels.length - 1) : iw / 2);
    // Topo da escala em 4 passos redondos (1, 2, 2,5 ou 5 × 10ⁿ); shared = todas as séries na mesma escala.
    const maxOf = s => Math.max(...(shared ? series.flatMap(x => x.values) : s.values).map(v => n(v)), 0) || 1;
    const topOf = s => { const raw = maxOf(s) / 4, mag = Math.pow(10, Math.floor(Math.log10(raw))), f = raw / mag; return (f <= 1 ? 1 : f <= 2 ? 2 : f <= 2.5 ? 2.5 : f <= 5 ? 5 : 10) * mag * 4; };
    const scale = s => { const top = topOf(s); return v => T + ih - n(v) / top * ih; };
    const cl = y => Math.min(T + ih, Math.max(T, y));
    const path = pts => pts.length < 2 ? "" : pts.reduce((d, p, i) => {
      if (!i) return `M${p[0].toFixed(1)},${p[1].toFixed(1)}`;
      const p0 = pts[i - 2] || pts[i - 1], p1 = pts[i - 1], p3 = pts[i + 1] || p;
      const c1 = [p1[0] + (p[0] - p0[0]) / 6, cl(p1[1] + (p[1] - p0[1]) / 6)], c2 = [p[0] - (p3[0] - p1[0]) / 6, cl(p[1] - (p3[1] - p1[1]) / 6)];
      return `${d} C${c1[0].toFixed(1)},${c1[1].toFixed(1)} ${c2[0].toFixed(1)},${c2[1].toFixed(1)} ${p[0].toFixed(1)},${p[1].toFixed(1)}`; }, "");
    const left = series.find(s => s.axis !== "right"), right = series.find(s => s.axis === "right");
    const lab = (s, v) => (s.fmt || (x => x.toLocaleString("pt-BR", { maximumFractionDigits: x < 10 ? 1 : 0 })))(v);
    const grid = [0, .25, .5, .75, 1].map(f => { const y = T + ih - f * ih; return `<line x1="${L}" x2="${W - R}" y1="${y}" y2="${y}" stroke="#e3e9e4" stroke-width="1"/>`
      + (left ? `<text x="${L - 6}" y="${y + 3}" text-anchor="end" font-size="9.5" fill="#7a867d">${esc(lab(left, topOf(left) * f))}</text>` : "")
      + (right ? `<text x="${W - R + 6}" y="${y + 3}" font-size="9.5" fill="#7a867d">${esc(lab(right, topOf(right) * f))}</text>` : ""); }).join("");
    const xl = labels.map((lb, i) => i % tick === 0 || i === labels.length - 1 ? `<text x="${xs(i)}" y="${H - 6}" text-anchor="${labels.length > 1 && i === 0 ? "start" : labels.length > 1 && i === labels.length - 1 ? "end" : "middle"}" font-size="9.5" fill="#7a867d">${esc(lb)}</text>` : "").join("");
    const stepX = iw / Math.max(1, labels.length - 1);
    const band = mark ? `<rect x="${Math.max(L, xs(mark.from) - stepX / 2)}" y="${T}" width="${(mark.to - mark.from + 1) * stepX}" height="${ih}" fill="#00c46a" opacity=".1"/>` : "";
    const lines = series.map((s, k) => { const y = scale(s), pts = s.values.map((v, i) => [xs(i), y(v)]), d = path(pts); if (!d) return "";
      return (s.area ? `<path d="${d} L${pts[pts.length - 1][0]},${T + ih} L${pts[0][0]},${T + ih} Z" fill="url(#g${k})"/>` : "")
        + `<path d="${d}" fill="none" stroke="${s.color}" stroke-width="${s.width || 2.2}" ${s.dash ? 'stroke-dasharray="5 4"' : ""} stroke-linecap="round"/>`; }).join("");
    const defs = `<defs>${series.map((s, k) => `<linearGradient id="g${k}" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${s.color}" stop-opacity=".32"/><stop offset="1" stop-color="${s.color}" stop-opacity="0"/></linearGradient>`).join("")}</defs>`;
    return `<div class="chart"><div class="ct"><span>${title}</span>${legend ? `<span class="lg">${series.map(s => `<span><i style="background:${s.color}"></i>${esc(s.label)}</span>`).join("")}</span>` : ""}</div>
      <svg viewBox="0 0 ${W} ${H}" xmlns="http://www.w3.org/2000/svg">${defs}${band}${grid}${lines}${xl}</svg></div>`;
  }
  // Janela de pico: as 3 horas seguidas com mais tempo de carga.
  const peakWindow = arr => { let best = 0, at = 0; for (let i = 0; i < 22; i++) { const v = n(arr[i]) + n(arr[i + 1]) + n(arr[i + 2]); if (v > best) { best = v; at = i; } } return best > 0 ? { from: at, to: at + 2, label: `${at}h às ${at + 3}h` } : null; };

  function pageArea(workId, station, mk) {
    const a = UBY.state.api.areaAccount(workId, station);
    if (!a || !a.months.length) return `${header("Prestação de contas do ponto", "Sem competência com operação para este ponto.", "pendente")}${foot()}`;
    const m = a.months.find(x => x.key === mk) || a.months[a.months.length - 1];
    const upTo = a.months.filter(x => x.key <= m.key);
    // Acumulado pela soma dos valores exatos, arredondada uma vez (como nos relatórios já enviados).
    const sum = k => { const exact = { reimbursement: "reimbursementExact", area: "areaExact" }[k]; return Math.round(upTo.reduce((s, x) => s + n(exact && x[exact] !== undefined ? x[exact] : x[k]), 0) * 100) / 100; };
    const d = iso => iso ? fmt.date(iso) : "—";
    // Uso do ponto: cada item aparece só se marcado em Repasse à área ("Mostrar na prestação de contas").
    const cf = a.config, nil = v => v === null || v === undefined;
    const hm = h => { const t = Math.round(n(h) * 60); return t < 60 ? `${t} min` : `${Math.floor(t / 60)} h${t % 60 ? ` ${String(t % 60).padStart(2, "0")} min` : ""}`; };
    const USE = [
      ["showSessions", "Recargas", x => String(n(x.sessions)), x => ""],
      ["showAvgTime", "Tempo médio por recarga", x => nil(x.avgMinutes) ? "—" : hm(x.avgMinutes / 60), x => `${hm(x.busyHours)} carregando no período`],
      ["showClients", "Clientes", x => String(n(x.clients)), x => `${n(x.clientsToDate)} desde o início`],
      ["showOccTime", "Ocupação por tempo", x => nil(x.timeOccupancy) ? "—" : fmt.pct1(x.timeOccupancy), x => `${hm(x.busyHours)} carregando de ${hm(n(x.occPoints) * n(x.occHours))} possíveis (${n(x.occPoints)} carregador${n(x.occPoints) > 1 ? "es" : ""})`],
      ["showOccupancy", "Ocupação real (energia)", x => nil(x.occupancy) ? "—" : fmt.pct1(x.occupancy), x => `${fmt.kwh(x.energy)} de ${fmt.kwh(n(x.occCapKWh) || n(x.occPower) * n(x.occHours))} possíveis`]
    ].filter(([k]) => cf[k]);
    return `<div class="sub" style="margin-bottom:10px"><strong>UBY RECHARGE LTDA</strong> · CNPJ 66.737.561/0001-86 · Londrina - PR</div>
      ${header("Prestação de contas do ponto", `${esc(a.workName)} · parceiro da área: <strong>${esc(a.config.payee)}</strong><br>Período do relatório: <strong>${d(m.periodStart)} a ${d(m.periodEnd)}</strong> · competência ${esc(m.label)}`, m.paidAt ? "pago" : "aprovado")}
      ${(() => {
        const cards = [kpi("Faturamento do período", fmt.brl(m.revenue)), kpi(a.config.reimburseEnergy ? "Energia vendida" : "Energia entregue", fmt.kwh(m.energy)),
          ...(a.config.reimburseEnergy || !USE.length ? [kpi("Reembolso de energia", m.reimbursement ? fmt.brl(m.reimbursement) : "—", a.config.reimburseEnergy ? "" : "ponto com padrão próprio")] : []),
          kpi("Total para a área", fmt.brl(m.total), m.atSource ? "pago pela plataforma na origem" : m.paidAt ? `pago em ${fmt.date(m.paidAt + "T12:00:00")}` : `vence em ${fmt.date(m.due + "T12:00:00")}`, true)];
        return `<div class="kpis" style="grid-template-columns:repeat(${cards.length},1fr)">${cards.join("")}</div>`;
      })()}
      ${USE.length ? `<h2>Uso do ponto no período</h2>
      <div class="kpis" style="grid-template-columns:repeat(${USE.length},1fr)">${USE.map(([k, label, val, sub]) => kpi(label, val(m), sub(m), k === "showOccupancy")).join("")}</div>` : ""}
      ${cf.showPeak && m.hourly ? (() => {
        const pts = Math.max(1, n(m.occPoints)), days = Math.max(1, n(m.periodDays));
        const occH = m.hourly.map(x => Math.min(100, n(x.busyMin) / (pts * days * 60) * 100));
        const pk = peakWindow(m.hourly.map(x => x.busyMin)), top = occH.indexOf(Math.max(...occH));
        const WD = ["Dom", "Seg", "Ter", "Qua", "Qui", "Sex", "Sáb"], wd = m.weekday.map(x => n(x.sessions)), best = wd.indexOf(Math.max(...wd));
        return `<h2>Horários de pico</h2>
        <div class="sub">Quanto do tempo os carregadores ficaram ocupados em cada hora do dia, na média do período${pk ? ` · <span class="peak">pico: ${esc(pk.label)}</span>` : ""}${occH[top] > 0 ? ` · hora mais cheia: <strong>${top}h</strong> (${fmt.pct1(occH[top])} de ocupação)` : ""}</div>
        ${curveChart({ title: "Ocupação por hora do dia", labels: occH.map((_, i) => `${i}h`), tick: 2, mark: pk, series: [
          { label: "Ocupação (% do tempo)", values: occH, color: "#00a85a", area: true, fmt: v => `${v.toLocaleString("pt-BR", { maximumFractionDigits: 1 })}%` },
          { label: "Recargas iniciadas", values: m.hourly.map(x => x.starts), color: "#0a1628", axis: "right", dash: true, width: 1.6 }] })}
        ${curveChart({ title: `Recargas por dia da semana${wd[best] > 0 ? ` · mais movimentado: ${WD[best]}` : ""}`, labels: WD, h: 120, series: [
          { label: "Recargas", values: wd, color: "#00a85a", area: true },
          { label: "Energia (kWh)", values: m.weekday.map(x => x.kWh), color: "#0a1628", axis: "right", dash: true, width: 1.6 }] })}`;
      })() : ""}
      ${cf.showNewClients ? (() => {
        const pctNew = m.clients ? n(m.newClients) / m.clients * 100 : 0;
        return `<h2>Clientes</h2>
        <div class="kpis">${kpi("Clientes no período", String(n(m.clients)))}${kpi("Novos clientes", String(n(m.newClients)), `${fmt.pct1(pctNew)} dos clientes do período`, true)}${kpi("Recorrentes", String(n(m.returningClients)), "já tinham recarregado neste ponto")}${kpi("Clientes desde o início", String(n(m.clientsToDate)))}</div>
        ${upTo.length > 1 ? curveChart({ title: "Clientes por mês", labels: upTo.map(x => x.label), h: 130, shared: true, series: [
          { label: "Clientes", values: upTo.map(x => n(x.clients)), color: "#0a1628", area: true },
          { label: "Novos", values: upTo.map(x => n(x.newClients)), color: "#00a85a", area: true }] }) : ""}`;
      })() : ""}
      ${cf.showDaily && m.daily && m.daily.length ? `<h2>Movimento dia a dia</h2>
        ${curveChart({ title: `Recargas e energia por dia · ${esc(m.label)}`, labels: m.daily.map(x => String(x.day)), tick: m.daily.length > 16 ? 2 : 1, series: [
          { label: "Energia (kWh)", values: m.daily.map(x => x.kWh), color: "#00a85a", area: true },
          { label: "Recargas", values: m.daily.map(x => x.sessions), color: "#0a1628", axis: "right", dash: true, width: 1.6 }] })}` : ""}
      <h2>Composição do fechamento</h2>
      <table><tbody>
        ${a.config.reimburseEnergy ? `<tr class="g"><td colspan="2">Energia</td></tr>
        <tr><td>Energia vendida no período</td><td class="n">${fmt.kwh(m.energy)}</td></tr>
        <tr><td>Tarifa de energia</td><td class="n">${fmt.brl(m.rate)}/kWh</td></tr>
        <tr class="t"><td>Reembolso de energia</td><td class="n">${fmt.brl(m.reimbursement)}</td></tr>` : ""}
        <tr class="g"><td colspan="2">Participação da área</td></tr>
        <tr><td>Regra de repasse</td><td class="n">Faturamento bruto</td></tr>
        <tr><td>Percentual contratado</td><td class="n">${fmt.pct(m.areaPct)}</td></tr>
        <tr><td>Base do percentual</td><td class="n">${fmt.brl(m.revenue)}</td></tr>
        <tr class="t"><td>Participação</td><td class="n">${fmt.brl(m.area)}</td></tr>
        ${m.receivedByUby ? `<tr><td>Imposto (${String(m.withheldTaxPct).replace(".", ",")}%) sobre a participação, recolhido pela UBY (valor recebido integralmente na conta da UBY)</td><td class="n">${fmt.brl(-m.withheldTax)}</td></tr>` : m.adjusted && m.adjustment ? `<tr><td>Ajuste${m.adjustNote ? ` · ${esc(m.adjustNote)}` : ""}</td><td class="n">${fmt.brl(m.adjustment)}</td></tr>` : ""}
        ${m.carryIn ? `<tr><td>Diferença do pagamento de ${esc(m.carryFromLabel)}</td><td class="n">${fmt.brl(m.carryIn)}</td></tr>` : ""}
        ${m.paidAmount !== null && m.paidAmount !== undefined && m.paidDiff ? `<tr><td>Devido ${fmt.brl(m.dueAmount)} · diferença ${m.paidDiffMode === "next" ? "levada ao mês seguinte" : "zerada"}</td><td class="n">${fmt.brl(-m.paidDiff)}</td></tr>` : ""}
        <tr class="t"><td>Total a repassar no período</td><td class="n">${fmt.brl(m.total)}</td></tr>
      </tbody></table>
      <h2>Acumulado do ponto</h2>
      <div class="sub">Do início da operação até este fechamento</div>
      ${(() => { const acc = [kpi("Faturamento acumulado", fmt.brl(sum("revenue"))), kpi("Energia acumulada", fmt.kwh(sum("energy"))),
        ...(cf.showSessions ? [kpi("Recargas acumuladas", String(upTo.reduce((s, x) => s + n(x.sessions), 0)))] : []), ...(cf.showClients ? [kpi("Clientes desde o início", String(n(m.clientsToDate)))] : []),
        ...(a.config.reimburseEnergy || !(cf.showSessions || cf.showClients) ? [kpi("Energia reembolsada", fmt.brl(sum("reimbursement")))] : []), kpi("Total acumulado para a área", fmt.brl(sum("total")), "", true)];
        return `<div class="kpis" style="grid-template-columns:repeat(${acc.length},1fr)">${acc.join("")}</div>`; })()}
      <h2>Linha do tempo mensal</h2>
      <table class="tl"><thead><tr><th>Período</th><th class="n">Faturamento</th><th class="n">Energia</th>${USE.map(([, label]) => `<th class="n">${esc(label.replace(" por recarga", "").replace(" (energia)", ""))}</th>`).join("")}${cf.reimburseEnergy ? '<th class="n">R$/kWh</th>' : ""}<th class="n">% área</th>${cf.reimburseEnergy ? '<th class="n">Participação</th>' : ""}<th class="n">Total área</th><th>Situação</th></tr></thead><tbody>
        ${upTo.map(x => `<tr class="${x.key === m.key ? "t" : ""}"><td>${esc(x.label)}</td><td class="n">${fmt.brl(x.revenue)}</td><td class="n">${fmt.kwh(x.energy)}</td>${USE.map(([, , val]) => `<td class="n">${val(x)}</td>`).join("")}${cf.reimburseEnergy ? `<td class="n">${x.reimbursement ? `${fmt.brl(x.rate)}/kWh` : "—"}</td>` : ""}<td class="n">${fmt.pct(x.areaPct)}</td>${cf.reimburseEnergy ? `<td class="n">${fmt.brl(x.area)}</td>` : ""}<td class="n">${fmt.brl(x.total)}</td><td>${x.paidAt ? `pago ${fmt.date(x.paidAt + "T12:00:00")}` : esc(x.status)}</td></tr>`).join("")}
      </tbody></table>
      ${(() => {
        const crit = [
          ...(cf.showSessions || cf.showClients ? [["Recargas realizadas", "somente sessões de recarga efetivamente realizadas."]] : []),
          ...(cf.showAvgTime ? [["Tempo médio de recarga", "duração média entre o início e o término das sessões."]] : []),
          ...(cf.showOccTime ? [["Ocupação por tempo", "percentual do tempo disponível dos carregadores efetivamente utilizado em recargas."]] : []),
          ...(cf.showOccupancy ? [["Utilização da capacidade energética", "percentual da capacidade máxima teórica de fornecimento de energia efetivamente utilizada."]] : []),
          ...(cf.showPeak ? [["Horários de pico", "horários com maior ocupação dos carregadores. A faixa verde destaca as três horas consecutivas de maior utilização."]] : []),
          ...(cf.showNewClients ? [["Novos clientes", "usuários que realizaram sua primeira recarga no eletroposto durante o período analisado."], ["Clientes recorrentes", "usuários que já haviam utilizado o eletroposto anteriormente."]] : [])
        ];
        const energia = a.config.reimburseEnergy ? (a.config.energyShared ? "O reembolso de energia é o custo real da parte do eletroposto: fatura da Copel da unidade consumidora (com os custos da própria UC) e fatura da usina, divididas pelo consumo (medidor do carregador ou kWh vendidos no período da leitura ÷ consumo total da UC)." : "O reembolso de energia corresponde aos kWh vendidos no ponto multiplicados pela tarifa de energia do mês.") : "";
        return `<h2>Critérios de leitura do relatório</h2>
      <div class="note"><div>Relatório destinado ao parceiro da área.${energia ? ` ${energia}` : ""}</div>
        ${crit.length ? `<ul class="crit">${crit.map(([t, d]) => `<li><strong>${t}:</strong> ${d}</li>`).join("")}</ul>` : ""}
        <div>Conferir tarifa de energia, percentual contratual e documentos fiscais antes do envio final.</div></div>`;
      })()}
      <div class="sign"><div>Responsável · UBY Recharge</div><div>${esc(a.config.payee)}</div></div>${foot()}`;
  }

  // ---------------------------------------------------------------- cobrança do reembolso de energia
  // Página simples para enviar a quem usa o medidor do carregador (ex.: lava car): kWh × tarifa da Copel do mês.
  function pageReembolso(workId, station, mk) {
    const a = UBY.state.api.energyReimbursement(workId, station);
    const m = a && (a.months.find(x => x.key === mk) || a.months[a.months.length - 1]);
    if (!m) return `${header("Cobrança de reembolso de energia", "Nenhum reembolso de energia lançado para este carregador. Lance em Parâmetros · Por carregador · Reembolso de energia.", "pendente")}${foot()}`;
    const rate = n(m.rate), ok = rate > 0;
    const brl6 = v => `R$ ${Number(v || 0).toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 6 })}`;
    const prev = a.months.filter(x => x.key < m.key && !x.paidAt && n(x.amount) > 0);
    const open = prev.reduce((s, x) => s + n(x.amount), 0);
    return `${header("Cobrança de reembolso de energia", `${esc(a.payer)} · ${esc(placeName(a.station || a.workName))} · competência ${esc(monthName(m.key))}`, m.paidAt ? "pago" : "pendente").replace("Prévia para aprovação", "Em aberto")}
      <p class="sub" style="font-size:12.5px;line-height:1.6;margin:0 0 6px">A UBY Recharge fornece a energia do medidor do carregador <strong>${esc(placeName(a.station || a.workName))}</strong>. Parte do consumo é do(a) <strong>${esc(a.payer)}</strong>, que reembolsa os kWh utilizados pela tarifa da Copel do mês.</p>
      <div class="kpis" style="grid-template-columns:repeat(3,1fr)">
        ${kpi("Energia a reembolsar", fmt.kwh0(m.kwh), `competência ${esc(monthName(m.key))}`)}
        ${kpi("Tarifa da Copel", ok ? `${brl6(rate)}/kWh` : "—", esc(m.rateSource) + (m.nf ? ` · NF ${esc(m.nf)}` : ""))}
        ${kpi("Valor a pagar", ok ? fmt.brl(m.amount) : "—", m.dueDate ? `vencimento ${fmt.date(m.dueDate + "T12:00:00")}` : "", true)}
      </div>
      <h2>Cálculo</h2>
      <table><thead><tr><th>Descrição</th><th class="n">kWh</th><th class="n">Tarifa (R$/kWh)</th><th class="n">Valor</th></tr></thead><tbody>
        <tr><td>Energia consumida pelo(a) ${esc(a.payer)} no medidor do carregador · ${esc(monthName(m.key))}</td><td class="n">${fmt.n1(m.kwh)}</td><td class="n">${ok ? brl6(rate) : "—"}</td><td class="n">${ok ? fmt.brl(m.amount) : "—"}</td></tr>
        ${open > 0.004 ? `<tr class="s"><td colspan="3">Meses anteriores em aberto (${prev.map(x => esc(x.label)).join(", ")})</td><td class="n">${fmt.brl(open)}</td></tr>` : ""}
        <tr class="t"><td colspan="3">Total a pagar</td><td class="n">${fmt.brl((ok ? n(m.amount) : 0) + open)}</td></tr>
      </tbody></table>
      <div class="note">Tarifa: valor do kWh na fatura da Copel${m.uc ? ` (UC ${esc(m.uc)})` : ""} do mês, com tributos. ${esc(m.note || "")}${m.paidAt ? ` Pago em ${fmt.date(m.paidAt + "T12:00:00")}.` : ""}</div>
      <div class="sign"><div>UBY Recharge</div><div>${esc(a.payer)}</div></div><div class="foot">Gerado em ${now()} · UBY Recharge. Valores em reais.</div>`;
  }

  function build(kind, o = {}) {
    const latest = UBY.state.months.at(-1) || "";
    if (kind === "reembolso") return doc(fileTitle("Reembolso de energia", o.station, o.month || latest), [pageReembolso(o.workId, o.station, o.month)]);
    if (kind === "area") return doc(fileTitle("Prestação de contas", o.station, o.month || latest), [pageArea(o.workId, o.station, o.month)]);
    if (kind === "unificado" && o.until) return doc(`UBY Recharge — Consolidado até ${mmYY(o.until)}`, [pageUnificado("", o.until)]);
    if (kind === "unificado") return doc(fileTitle("Relatório unificado", "", o.month), [pageUnificado(o.month)]);
    if (kind === "carregador") {
      const s = UBY.data("stationFinance", o.workId, o.station, o.month);
      return doc(fileTitle("Relatório", s?.station || o.station, s?.monthKey || o.month || latest), [pageCarregador(o.workId, o.station, o.month)]);
    }
    if (kind === "todos") {
      const list = UBY.data("financeStations").filter(s => o.includeOutside || UBY.isUbyModel(s.model));
      return doc(fileTitle("Relatórios dos carregadores", "", o.month || latest), list.map(s => pageCarregador(s.workId, s.station, o.month)));
    }
    if (kind === "cotista") return doc(fileTitle("Extrato", o.name === FEE_KEY ? "Taxa da desenvolvedora REBP" : o.name, latest), [pageCotista(o.name)]);
    if (kind === "cotistas") return doc(fileTitle("Extratos dos cotistas", "", latest), UBY.data("investorDistribution").investors.map(i => pageCotista(i.name)));
    throw new Error(`Tipo de relatório desconhecido: ${kind}`);
  }

  UBY.reports = {
    build, open, FEE_KEY,
    // Página avulsa no mesmo modelo (ex.: relatório de usos do Clube): o título vira o nome do PDF.
    page: (title, html) => open(doc(title, [html])),
    unificado: mk => open(build("unificado", { month: mk })),
    competencia: mk => open(build("unificado", { month: mk })),
    carregador: (workId, station, mk) => open(build("carregador", { workId, station, month: mk })),
    todosCarregadores: mk => open(build("todos", { month: mk })),
    cotista: name => open(build("cotista", { name })),
    area: (workId, station, mk) => open(build("area", { workId, station, month: mk })),
    reembolso: (workId, station, mk) => open(build("reembolso", { workId, station, month: mk }))
  };
})();
