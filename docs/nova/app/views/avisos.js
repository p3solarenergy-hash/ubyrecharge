/* Central de avisos — contas a vencer em destaque; depois operação e fechamentos (motor alerts()). */
(function () {
  "use strict";
  const { fmt, esc, kpi } = UBY;
  const ui = { bucket: "", paidMonth: "", paidCat: "", paidAll: false };
  const PAID_FIRST = 12; // contas pagas mostradas antes do "ver todas"
  // Cartão inteiro clicável (UBY.kpi não aceita link): põe o destino na primeira tag.
  const go = (html, href, title = "") => href ? html.replace(/^(\s*<\w+)/, `$1${UBY.goAttr(href, title)}`) : html;
  // Nome do carregador → detalhe dele (a conta só traz o nome; a obra vem da configuração da rede).
  let workOf = new Map();
  function loadUnits() {
    try { workOf = new Map(UBY.data("networkConfig").map(r => [r.station, r.workId])); } catch (_) { workOf = new Map(); }
  }
  const stationCell = x => `${x.station ? (workOf.has(x.station) ? UBY.unitLink(workOf.get(x.station), x.station) : esc(x.station)) : "—"}${x.workName ? `<br><small>${esc(x.workName)}</small>` : ""}`;
  // Para onde cada tipo de aviso leva quando o motor não manda o atalho.
  const KIND_LABEL = { cotistas: "Abrir o fechamento", fechamento: "Abrir o fechamento", energia: "Lançar a fatura", importacao: "Importar planilhas", carregador: "Abrir o carregador", cliente: "Ver os clientes" };
  const MONTHS = ["janeiro", "fevereiro", "março", "abril", "maio", "junho", "julho", "agosto", "setembro", "outubro", "novembro", "dezembro"];
  const monthName = mk => { const [y, m] = String(mk).split("-"); return `${MONTHS[Number(m) - 1] || m} de ${y}`; };
  const catOf = p => /energia/i.test(p.category) ? "Energia" : /área/i.test(p.category) ? "Repasse à área" : /cotista/i.test(p.category) ? "Cotistas" : "Custos e pagamentos";
  const BUCKETS = [
    ["vencida", "Vencidas", "bad"], ["hoje", "Vencem hoje", "bad"], ["3dias", "Próximos 3 dias", "warn"],
    ["7dias", "Próximos 7 dias", "warn"], ["mes", "Resto do mês", ""], ["proximo", "Próximo mês", ""],
    ["debitar", "Agendadas · confirmar", "warn"], ["agendada", "Agendadas no banco", ""]
  ];
  const LEVEL = { critico: ["bad", "Urgente"], atencao: ["warn", "Atenção"], info: ["neutral", "Informativo"] };
  const when = d => d < 0 ? `venceu há ${Math.abs(d)} dia${Math.abs(d) > 1 ? "s" : ""}` : d === 0 ? "vence hoje" : d === 1 ? "vence amanhã" : `em ${d} dias`;
  const payLink = () => "#/parametros/contas";
  const fmtDay = s => { const [y, m, d] = String(s).split("-"); return `${d}/${m}/${y}`; };

  // Bandeira tarifária da ANEEL pela função uby-dados-publicos (a API da ANEEL não aceita chamada
  // direta do site). Busca uma vez por sessão; sem a função publicada, o aviso só não aparece.
  const flags = { list: null, loading: false };
  function loadFlags() {
    if (flags.list || flags.loading) return;
    let sb = null;
    try { sb = window.UBY_SUPABASE?.client?.() || null; } catch (_) {}
    if (!sb) return;
    flags.loading = true;
    sb.functions.invoke("uby-dados-publicos", { body: { action: "bandeira" } })
      .then(({ data }) => { if (data && data.ok && Array.isArray(data.months)) flags.list = data.months; })
      .catch(() => {})
      .finally(() => { flags.loading = false; if (flags.list && location.hash.startsWith("#/avisos")) UBY.rerender(); });
  }
  // Mês mais recente publicado pela ANEEL (no fim do mês já sai a bandeira do mês seguinte).
  function flagItem() {
    const [cur, prev] = flags.list || [];
    if (!cur) return null;
    const per100 = v => `R$ ${(v / 10).toLocaleString("pt-BR", { minimumFractionDigits: 3, maximumFractionDigits: 3 })}`;
    const up = cur.rsPerMWh > 0;
    return { level: up ? "atencao" : "info", title: `Bandeira tarifária de ${monthName(cur.month)}: ${cur.flag}${up ? ` · +${per100(cur.rsPerMWh)} a cada 100 kWh` : " · sem adicional"}`,
      detail: `${prev ? `Em ${monthName(prev.month)} foi ${prev.flag}${prev.rsPerMWh > 0 ? ` (+${per100(prev.rsPerMWh)} a cada 100 kWh)` : ""}. ` : ""}Vale para a energia comprada da Copel nos postos. Fonte: ANEEL, dados abertos.` };
  }

  // Contas pagas: lista geral para controle (data, conta, origem, valor), filtrável por mês do pagamento e tipo.
  function paidSection() {
    let p;
    try { p = UBY.data("paidBills"); } catch (_) { return `<section class="section"><div class="note">Contas pagas: atualizando os números…</div></section>`; }
    const months = [...new Set(p.list.map(x => String(x.paidAt).slice(0, 7)).filter(Boolean))].sort().reverse();
    const cats = ["Custos e pagamentos", "Energia", "Repasse à área", "Cotistas"].filter(c => p.list.some(x => catOf(x) === c));
    const list = p.list.filter(x => (!ui.paidMonth || String(x.paidAt).startsWith(ui.paidMonth)) && (!ui.paidCat || catOf(x) === ui.paidCat));
    const total = list.reduce((s, x) => s + x.amount, 0);
    const shown = ui.paidAll ? list : list.slice(0, PAID_FIRST);
    const byCat = cats.map(c => [c, list.filter(x => catOf(x) === c).reduce((s, x) => s + x.amount, 0)]).filter(([, v]) => v);
    return `<section class="section"><div class="section-head"><div><p class="kicker">Controle</p><h2>Contas pagas</h2>
        <p>Tudo o que foi marcado como pago: custos da matriz e pagamentos programados, faturas de energia (Copel e arrendamento), repasses às áreas e distribuição aos cotistas.</p></div></div>
      <div class="toolbar"><select class="select" id="avPaidMonth"><option value="">Todos os meses</option>${months.map(m => `<option value="${m}" ${ui.paidMonth === m ? "selected" : ""}>Pagas em ${esc(monthName(m))}</option>`).join("")}</select>
        <select class="select" id="avPaidCat"><option value="">Todos os tipos</option>${cats.map(c => `<option ${ui.paidCat === c ? "selected" : ""}>${esc(c)}</option>`).join("")}</select>
        <span class="spacer"></span><small>${fmt.int(list.length)} pagamento(s) · <strong>${fmt.brl(total)}</strong></small></div>
      ${byCat.length > 1 ? `<div class="grid g4" style="margin-bottom:10px">${byCat.map(([c, v]) => `<button type="button" class="kpi av-cat ${ui.paidCat === c ? "lead" : ""}" data-cat="${esc(c)}" title="Filtrar por este tipo"><span class="k">${esc(c)}</span><strong class="v">${fmt.brl(v)}</strong></button>`).join("")}</div>` : ""}
      ${list.length ? `<div class="table-wrap av-table"><table><thead><tr><th>Pago em</th><th>Conta</th><th>Pago a</th><th>De onde</th><th>Competência</th><th class="num">Valor</th></tr></thead><tbody>
        ${shown.map(x => `<tr><td><strong>${x.paidAt ? esc(fmtDay(x.paidAt)) : "—"}</strong>${x.due ? `<br><small>venc. ${esc(fmtDay(x.due))}</small>` : ""}</td>
          <td>${esc(x.name)}<br><small>${esc(catOf(x))}${x.source ? ` · ${esc(x.source)}` : ""}</small></td><td>${esc(x.supplier || "—")}</td>
          <td>${stationCell(x)}</td><td>${esc(monthName(x.monthKey))}</td>
          <td class="num"><strong>${fmt.brl(x.amount)}</strong></td></tr>`).join("")}
      </tbody></table></div>
      ${list.length > PAID_FIRST ? `<p class="av-more"><button class="btn" id="avPaidAll" type="button">${ui.paidAll ? "Mostrar só as últimas" : `Ver todas as ${fmt.int(list.length)} contas pagas`}</button> <small>${ui.paidAll ? "" : `mostrando as ${PAID_FIRST} mais recentes`}</small></p>` : ""}` : `<div class="note">Nenhuma conta paga ${ui.paidMonth || ui.paidCat ? "com esse filtro" : "registrada ainda"}.</div>`}
    </section>`;
  }

  // Contas a receber: reembolso de energia cobrado (ex.: lava car no medidor) e ainda não recebido; vencidas em vermelho.
  function receivablesSection(list) {
    if (!list.length) return "";
    const late = list.filter(r => r.overdue);
    const sum = l => l.reduce((s, r) => s + r.amount, 0);
    const rate = v => `R$ ${Number(v).toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 6 })}/kWh`;
    const link = r => `#/parametros/carregador/${encodeURIComponent(`${r.workId}|${r.station}`)}/sec:energia/${r.competence}`;
    return `<section class="section"><div class="section-head"><div><p class="kicker">Contas a receber</p><h2>Em aberto para recebimento</h2>
        <p>Reembolsos de energia cobrados de quem usa o medidor do carregador e ainda não recebidos. Saem daqui quando marcados como recebidos (Parâmetros → carregador → Energia).</p></div></div>
      <div class="grid g3">
        ${kpi("Vencido, sem pagamento", fmt.brl(sum(late)), `${fmt.int(late.length)} cobrança(s)`, "", late.length ? "bad" : "")}
        ${kpi("Total em aberto", fmt.brl(sum(list)), `${fmt.int(list.length)} cobrança(s)`)}
      </div>
      <div class="table-wrap" style="margin-top:10px"><table><thead><tr><th>Vencimento</th><th>Quem deve</th><th>Referente a</th><th>Carregador</th><th class="num">Valor</th><th></th></tr></thead><tbody>
        ${list.map(r => `<tr><td><strong>${r.dueDate ? esc(fmtDay(r.dueDate)) : "—"}</strong><br>${r.overdue ? `<span class="badge bad">${esc(when(r.days))}</span>` : `<small>${r.dueDate ? esc(when(r.days)) : "sem vencimento"}</small>`}</td>
          <td><strong>${esc(r.payer)}</strong>${r.note ? `<br><small>${esc(r.note)}</small>` : ""}</td>
          <td>Reembolso de energia de ${esc(monthName(r.competence))}<br><small>${fmt.kwh(r.kwh)}${r.rate ? ` × ${esc(rate(r.rate))}` : " · aguarda a fatura da Copel do mês"}</small></td>
          <td>${esc(r.station)}${r.workName ? `<br><small>${esc(r.workName)}</small>` : ""}</td>
          <td class="num"><strong>${r.amount ? fmt.brl(r.amount) : "—"}</strong></td>
          <td><a class="btn" href="${esc(link(r))}">Marcar recebido →</a></td></tr>`).join("")}
      </tbody></table></div></section>`;
  }

  function render(target) {
    const a = UBY.data("alerts");
    const t = a.totals;
    loadFlags();
    loadUnits();
    const flag = flagItem(), items = flag ? [...a.items, flag] : a.items;
    const bills = a.bills.filter(b => !ui.bucket || b.bucket === ui.bucket);
    const urgentTotal = t.vencida.amount + t.hoje.amount;
    const weekTotal = urgentTotal + t["3dias"].amount + t["7dias"].amount;
    const groups = BUCKETS.map(([id, label, cls]) => ({ id, label, cls, list: bills.filter(b => b.bucket === id) })).filter(g => g.list.length);

    target.innerHTML = `
      <div class="hero"><div><p class="eyebrow">Central de avisos · atualizada ${esc(fmt.dt(a.generatedAt))}</p><h1>Avisos e contas a vencer</h1>
        <p class="lead">Tudo o que precisa de ação: contas vencidas e a vencer, valores a receber, repasses, faturas de energia, pagamento aos cotistas, fechamentos e carregadores sem recarga.</p></div>
        <div class="callout"><strong>${a.nextBill ? `Próxima conta: ${esc(fmtDay(a.nextBill.dueDate))}` : "Nenhuma conta a vencer"}</strong><small>${a.nextBill ? `${esc(a.nextBill.name)} · ${fmt.brl(a.nextBill.amount)}` : "Contas marcadas como pagas saem desta lista."}</small></div></div>

      <section class="section"><div class="section-head"><div><p class="kicker">Contas a pagar</p><h2>Por prazo</h2>
        <p>Custos da matriz, pagamentos programados, faturas de energia (Copel e arrendamento) e repasses às áreas que ainda não foram marcados como pagos. Clique num prazo para filtrar.</p></div></div>
        <div class="grid g6" id="avBuckets">
          ${BUCKETS.filter(([id]) => !["debitar", "agendada"].includes(id) || t[id]?.count).map(([id, label, cls]) => `<button type="button" class="kpi av-bucket ${t[id].count ? cls : ""} ${ui.bucket === id ? "lead" : ""}" data-b="${id}" title="Filtrar por este prazo">
            <span class="k">${esc(label)}</span><strong class="v">${fmt.brl(t[id].amount)}</strong><span class="s">${fmt.int(t[id].count)} conta(s)</span></button>`).join("")}
        </div>
        <div class="grid g3" style="margin-top:10px">
          ${go(kpi("Para pagar até hoje", fmt.brl(urgentTotal), "vencidas + hoje", "", urgentTotal > 0 ? "bad" : ""), "#/parametros/contas", "Abrir contas a pagar")}
          ${go(kpi("Próximos 7 dias (com as vencidas)", fmt.brl(weekTotal), "para separar o caixa da semana", "", weekTotal > 0 ? "warn" : ""), "#/parametros/contas", "Abrir contas a pagar")}
          ${go(kpi("Última recarga recebida", a.lastRecharge ? esc(fmt.dt(a.lastRecharge)) : "—", "confirma se as importações estão em dia"), "#/importar", "Abrir a importação de planilhas")}
        </div>
        ${ui.bucket ? `<p style="margin-top:10px"><button class="btn" id="avAll" type="button">Mostrar todos os prazos</button></p>` : ""}
        ${groups.length ? groups.map(g => `
          <h3 style="margin:18px 0 8px;font-size:13px"><span class="badge ${g.cls || "neutral"}">${esc(g.label)}</span> <small style="color:var(--uby-muted)">${fmt.int(g.list.length)} · ${fmt.brl(g.list.reduce((s, b) => s + b.amount, 0))}</small></h3>
          <div class="table-wrap av-table"><table><thead><tr><th>Vencimento</th><th>Conta</th><th>Fornecedor</th><th>Carregador / origem</th><th class="num">Valor</th><th></th></tr></thead><tbody>
            ${g.list.map(b => `<tr${UBY.goAttr(payLink(b), "Abrir contas a pagar")}><td><strong>${esc(fmtDay(b.dueDate))}</strong><br><small>${esc(b.scheduledDate ? `agendada p/ ${fmtDay(b.scheduledDate)}` : when(b.days))}</small></td>
              <td>${esc(b.name)}<br><small>${esc(b.category || "")}</small></td><td>${esc(b.supplier || "—")}</td>
              <td>${stationCell(b)}</td>
              <td class="num"><strong>${fmt.brl(b.amount)}</strong></td>
              <td class="av-act"><a class="btn" href="${payLink(b)}">${b.scheduledDate ? "Confirmar →" : "Pagar ou agendar →"}</a></td></tr>`).join("")}
          </tbody></table></div>`).join("")
        : `<div class="note" style="margin-top:12px">Nenhuma conta ${ui.bucket ? "neste prazo" : "em aberto"}.</div>`}
        <p class="source-line">Para pagar, agendar no banco ou anexar o boleto: Contas a pagar (botão 📎 em cada conta). Conta agendada não conta como vencida. Contas de até 3 meses atrás não pagas continuam aparecendo como vencidas.</p>
      </section>

      ${window.UBY_SEGUROS ? UBY_SEGUROS.centralHtml() : ""}

      ${receivablesSection(a.receivables || [])}

      <section class="section"><div class="section-head"><div><p class="kicker">Operação e fechamentos</p><h2>Outros avisos</h2><p>Cada aviso abre a tela onde ele se resolve.</p></div></div>
        ${items.length ? `<div class="list">${items.slice().sort((x, y) => ["critico", "atencao", "info"].indexOf(x.level) - ["critico", "atencao", "info"].indexOf(y.level)).map(i => `
          <div class="list-row av-item"${UBY.goAttr(i.link, KIND_LABEL[i.kind] || "Abrir")}><span><span class="badge ${LEVEL[i.level][0]}">${LEVEL[i.level][1]}</span> <strong>${esc(i.title)}</strong>${i.amount ? ` · ${fmt.brl(i.amount)}` : ""}<br><small>${esc(i.detail)}</small></span>
            ${i.link ? `<a class="btn" href="${esc(i.link)}">${esc(KIND_LABEL[i.kind] || "Abrir")} →</a>` : ""}</div>`).join("")}</div>`
        : `<div class="note">Sem avisos de operação: importações em dia, carregadores com recargas recentes e fechamentos em ordem.</div>`}
      </section>

      ${paidSection()}`;

    const pm = target.querySelector("#avPaidMonth"), pc = target.querySelector("#avPaidCat");
    if (pm) pm.onchange = () => { ui.paidMonth = pm.value; render(target); };
    if (pc) pc.onchange = () => { ui.paidCat = pc.value; render(target); };
    const pa = target.querySelector("#avPaidAll");
    if (pa) pa.onclick = () => { ui.paidAll = !ui.paidAll; render(target); };
    target.querySelectorAll(".av-cat[data-cat]").forEach(btn => { btn.onclick = () => { ui.paidCat = ui.paidCat === btn.dataset.cat ? "" : btn.dataset.cat; render(target); }; });
    target.querySelectorAll("#avBuckets [data-b]").forEach(btn => { btn.onclick = () => { ui.bucket = ui.bucket === btn.dataset.b ? "" : btn.dataset.b; render(target); }; });
    const all = target.querySelector("#avAll");
    if (all) all.onclick = () => { ui.bucket = ""; render(target); };
  }

  UBY.register("avisos", { render });
})();
