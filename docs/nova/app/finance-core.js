/*
  UBY · Motor financeiro v2 (Nova Plataforma)
  ------------------------------------------------------------------
  Contas puras, sem DOM e sem Supabase: recebem os números já lidos pelo
  adaptador (app/motor-api.js) e devolvem o resultado. Reproduz a regra de
  financeForCharges() da plataforma original e acrescenta as correções
  aprovadas em 26/09/2026, cada uma com uma chave própria:

    aggregation     um só jeito de somar meses (payback/ROI pela média mensal,
                    margem sobre o faturamento total)                 [E1, E2]
    zeroSaleMonths  meses sem venda também entram (custos fixos, matriz) [E3]
    hybridMarketing divisão AC/DC do híbrido inclui marketing          [E4]
    courtesyInvoice cortesia absorvida pelo parceiro sai também da fatura [E5]
    monthScope      fatura/avulsos valem só na própria competência     [E6]
    matrixCents     rateio da matriz fecha ao centavo
    powerPerCharger peso "por potência" divide a potência do local
    lossCarry       prejuízo é compensado antes de distribuir
    partnerNetBase  parceria (gestão de terceiro / só gestão): gestão P3 e
                    royalty UBY sobre o repasse líquido (já sem a plataforma);
                    nos carregadores UBY continuam sobre o bruto (02/10/2026)
    centralTax      imposto central (Parâmetros · Cotas, impostos) sai do resultado
                    de cada carregador próprio; a rede tributa só o restante (05/10/2026)
    spottSplit      bate com o repasse da Spott: gestão P3 dos carregadores UBY = % do
                    líquido (5% do bruto ÷ 0,92 = 5,43%, em 2 casas, como o split da Spott);
                    receita "ajuste de fechamento Spott" entra como recarga (taxa e split)
    matrixPaid      custo mensal da matriz pago com outro valor (baixa com valor informado)
                    usa o valor pago naquele mês; o previsto segue nos outros. E, de out/2026
                    em diante, a regra fixa do carregador (internet, aluguel…) usa a conta
                    mensal do mesmo tipo: valor pago ou, sem baixa, o previsto (03/11/2026)

  Com todas as chaves desligadas (FIXES_OFF) o resultado é idêntico ao da
  plataforma original — é o que a auditoria compara centavo a centavo.
*/
(function (global) {
  "use strict";

  const FIXES = Object.freeze(["aggregation", "zeroSaleMonths", "hybridMarketing", "courtesyInvoice", "monthScope", "matrixCents", "powerPerCharger", "lossCarry", "partnerNetBase", "centralTax", "spottSplit", "matrixPaid"]);
  const FIXES_ON = Object.freeze(Object.fromEntries(FIXES.map(k => [k, true])));
  const FIXES_OFF = Object.freeze(Object.fromEntries(FIXES.map(k => [k, false])));
  // Competências em que a Raio não paga gestão à P3 (100% UBY). Ver computeMonth.
  const RAIO_P3_WAIVED_MONTHS = Object.freeze(["2026-11"]);
  // Retenção da Raio por recarga (usuário, 01/12/2026; conferido nos extratos Inter/Mercado Pago/Stripe de nov/2026).
  //  - Pix até a troca (01–19/11): 3% do bruto, sem mínimo.
  //  - Cartão (Stripe) e, desde 01/12/2026, tudo: taxa = maior entre (3% + R$ 0,49) e R$ 1,49, por operação.
  //  - 5% (gestão P3) retido na origem por operação: no cartão desde 21/11/2026. Em nov/2026 o mês é caixa da UBY
  //    sem P3: o que a Raio reteve fica como custo da plataforma, não como gestão. Desde dez/2026 é a gestão da P3.
  const RAIO_RULES = Object.freeze({ pct: 3, fixed: 0.49, min: 1.49, ruleAllFrom: "2026-12-01", cardP3From: "2026-11-21" });
  const r2c = v => Math.round(v * 100) / 100;
  // A Raio trunca no centavo cada parte retida (conferido nos 39 Pix de nov–dez/2026: 3% de 48,97 = 1,46).
  const t2c = v => Math.floor(Math.round(v * 1e6) / 1e4) / 100;

  // ---------- quando o dinheiro da Raio cai na conta (conferido nos extratos de nov–dez/2026) ----------
  // Feriados nacionais: a Stripe só libera em dia útil (20/11/2026, Consciência Negra, empurrou o repasse).
  const HOLIDAYS = {};
  function holidaysOf(y) {
    if (HOLIDAYS[y]) return HOLIDAYS[y];
    const a = y % 19, b = Math.floor(y / 100), c = y % 100, d = Math.floor(b / 4), e = b % 4, f = Math.floor((b + 8) / 25), g = Math.floor((b - f + 1) / 3);
    const h = (19 * a + b - d - g + 15) % 30, i = Math.floor(c / 4), k = c % 4, l = (32 + 2 * e + 2 * i - h - k) % 7, m = Math.floor((a + 11 * h + 22 * l) / 451);
    const easter = Date.UTC(y, Math.floor((h + l - 7 * m + 114) / 31) - 1, ((h + l - 7 * m + 114) % 31) + 1);
    const md = t => new Date(t).toISOString().slice(5, 10);
    const set = new Set(["01-01", "04-21", "05-01", "09-07", "10-12", "11-02", "11-15", "11-20", "12-25"]);
    [-48, -47, -2, 60].forEach(n => set.add(md(easter + n * 864e5))); // carnaval, Sexta-feira Santa, Corpus Christi
    return (HOLIDAYS[y] = set);
  }
  const addDay = (iso, n = 1) => new Date(Date.parse(`${iso}T12:00:00Z`) + n * 864e5).toISOString().slice(0, 10);
  const weekend = iso => [0, 6].includes(new Date(`${iso}T12:00:00Z`).getUTCDay());
  const bizDay = iso => !weekend(iso) && !holidaysOf(Number(iso.slice(0, 4))).has(iso.slice(5));
  // Stripe: 2 dias úteis contados do dia (UTC) em que a recarga terminou; se esse dia não é útil, conta do próximo útil.
  // Pix pago pela própria Raio (Inter, Mercado Pago): no dia seguinte, e o de sábado/domingo na segunda.
  function raioPayDay(c) {
    const day = String(c.day || "");
    if (!/^\d{4}-\d{2}-\d{2}$/.test(day)) return day;
    if (c.card) {
      let d = /^\d{4}-\d{2}-\d{2}$/.test(String(c.payBase || "")) ? c.payBase : day;
      while (!bizDay(d)) d = addDay(d);
      for (let n = 0; n < 2; n++) { d = addDay(d); while (!bizDay(d)) d = addDay(d); }
      return d;
    }
    let d = addDay(day);
    while (weekend(d)) d = addDay(d);
    return d;
  }

  // charges: [{ revenue, day "AAAA-MM-DD", card (Stripe), payBase (dia UTC do fim, p/ a Stripe) }]; p3Pct = managementPct do carregador.
  // payouts: o que cada recarga deixa na conta da UBY (bruto − taxa − P3 retida) e o dia previsto da entrada.
  function raioChargeFees(charges, p3Pct = 5, rules = RAIO_RULES) {
    let platform = 0, p3AtSource = 0;
    const payouts = [];
    (charges || []).forEach(c => {
      const v = Math.max(num(c.revenue), 0);
      if (!v) return;
      const day = String(c.day || "");
      const ruled = c.card || day >= rules.ruleAllFrom;
      const fee = Math.min(v, ruled ? Math.max(t2c(v * rules.pct / 100) + rules.fixed, rules.min) : t2c(v * rules.pct / 100));
      const p3 = (day >= rules.ruleAllFrom || (c.card && day >= rules.cardP3From)) ? Math.min(v - fee, t2c(v * num(p3Pct) / 100)) : 0;
      platform += fee;
      if (day >= rules.ruleAllFrom) p3AtSource += p3; else platform += p3;
      payouts.push({ day, pay: raioPayDay(c), amount: r2c(v - fee - p3) });
    });
    return { platform: r2c(platform), p3AtSource: r2c(p3AtSource), payouts };
  }

  const num = v => { const n = Number(v); return Number.isFinite(n) ? n : 0; };
  const pos = v => Math.max(num(v), 0);

  // ---------- regras de custo/receita (mesma fórmula do finance_engine) ----------
  function ruleAmount(rule, ctx, planned) {
    if (!rule || rule.enabled === false) return 0;
    const value = pos(rule.value);
    const energy = planned ? pos(ctx.planningKWh) : pos(ctx.energy);
    const revenue = planned ? pos(ctx.planningRevenue) : pos(ctx.revenue);
    const count = planned ? pos(ctx.planningCharges) : pos(ctx.count);
    if (rule.basis === "per_kwh") return value * energy;
    if (rule.basis === "revenue_pct") return revenue * value / 100;
    if (rule.basis === "per_charge") return value * count;
    return value;
  }
  function evaluateRules(rules, ctx) {
    const details = (Array.isArray(rules) ? rules : []).map(rule => ({ ...rule, actual: ruleAmount(rule, ctx, false), planned: ruleAmount(rule, ctx, true) }));
    return { details, actual: details.reduce((s, d) => s + num(d.actual), 0), planned: details.reduce((s, d) => s + num(d.planned), 0) };
  }

  // Custo condicionado à ocupação do mês: passou do limite (maior, não igual), o valor fixo entra na competência.
  // Mês já pago continua no resultado, mesmo que a ocupação seja recalculada ou a regra desligada depois.
  function occupancyFeeDue(fee, mk, pct) {
    if (fee?.paid?.[mk]) return true;
    if (!fee || fee.enabled === false || !(num(fee.amount) > 0) || !/^\d{4}-\d{2}$/.test(fee.from || "") || mk < fee.from) return false;
    return num(pct) > num(fee.threshold);
  }

  function energyComposition(cfg) {
    const mode = cfg.energyBillingMode === "copel_lease" ? "copel_lease" : "copel";
    const copelCost = pos(cfg.energyCopelAmount);
    const creditedKWh = mode === "copel_lease" ? pos(cfg.energyLeaseCreditedKWh) : 0;
    const leaseRate = mode === "copel_lease" ? pos(cfg.energyLeaseRatePerKWh) : 0;
    const leaseCost = creditedKWh * leaseRate;
    const totalCost = copelCost + leaseCost;
    const baseKWh = pos(cfg.energyCopelKWh);
    return { mode, copelCost, copelKWh: baseKWh, creditedKWh, leaseRatePerKWh: leaseRate, leaseCost, totalCost, costPerKWh: baseKWh > 0 ? totalCost / baseKWh : 0 };
  }

  /*
    Faturas de energia por período de leitura (Copel + arrendamento).
    Cada fatura cobre [start, end): o dia da leitura final pertence à próxima.
    O custo da fatura entra inteiro na competência dela (ref) e o pagamento
    fica no vencimento. Mês com entrega sem fatura lançada entra como
    estimativa, pelo custo médio por kWh vendido no mês da fatura anterior, e fica
    marcado até a fatura chegar.
    invoices: [{id, ref, start, end, kwh, copelAmount, leaseKWh, leaseRate}]
    dailyKWh: { "AAAA-MM-DD": kWh entregue }
  */
  const addDays = (iso, n) => { const d = new Date(`${iso}T12:00:00Z`); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
  function invoiceTotals(inv) {
    // Arrendamento: vale o valor lançado em R$; sem ele, kWh compensados × tarifa.
    const copel = pos(inv.copelAmount), leaseKWh = pos(inv.leaseKWh), leaseRate = pos(inv.leaseRate);
    // Conta dividida com o local: a parte da usina inclui o custo da UC da geradora (Copel da usina).
    const ucGen = inv.shared ? Math.round(pos(inv.ucGenAmount) * 100) / 100 : 0;
    const lease = (pos(inv.leaseAmount) > 0 ? Math.round(pos(inv.leaseAmount) * 100) / 100 : Math.round(leaseKWh * leaseRate * 100) / 100) + ucGen;
    return { copel, lease, leaseKWh, leaseRate, ucGen, total: copel + lease, kwh: pos(inv.kwh) };
  }
  // Regra do usuário (09/10/2026): a fatura entra INTEIRA na competência dela (ref "AAAA-MM";
  // ex.: fatura Ago/2026 = custo de agosto), e é paga no vencimento (mês seguinte). O período de
  // leitura serve para os kWh entregues e a tarifa. Sem ref, vale o mês do último dia lido.
  const invoiceRef = i => /^\d{4}-\d{2}$/.test(i.ref || "") ? i.ref : addDays(i.end, -1).slice(0, 7);
  // ECR — Encargo Complementar de Recursos (Lei 15.269/2025, REN ANEEL 1.176/2026), a partir de 01/2027 para
  // GD II/III: (TUSD SCEE + TE SCEE − Fio B já pago) × fator ECR, com os tributos do crédito (PIS/COFINS).
  // GD I isento na Copel (mercado ≥ 700 GWh). Fator 52,9% aprovado pela ANEEL em 15/12/2026 (revisável em 2027).
  // Tarifas: Copel B3 convencional, REH 3.592/2026, dados abertos da ANEEL (vigência até 23/06/2027).
  // Entra SÓ na estimativa do mês sem fatura, com referência anterior ao início: a Copel aplica o encargo
  // reduzindo o desconto (jan a jun/2027 sem linha própria), então a fatura lançada já o contém. Leitura que
  // atravessa 01/01/2027 já traz o encargo proporcional aos dias de janeiro: só o restante é somado.
  // Ligado pelo usuário em 31/12/2026 (antes ficava pronto e desligado). Fator homologado: REH ANEEL 3.624/2026.
  const ECR = Object.freeze({
    enabled: true,
    startRef: "2027-01",
    factor: 0.529,
    tusd: 0.45717,
    te: 0.0302,
    fioB: 0.214536,
    grossUp: 1.079947,
    fioBPaid: Object.freeze({ 2026: 0.60, 2027: 0.75, 2028: 0.90 }),
    gd1: false
  });
  // R$ por kWh compensado (com tributos) na competência "AAAA-MM"; 0 antes do início.
  function ecrRate(ref, cfg = ECR) {
    if (!/^\d{4}-\d{2}$/.test(ref || "") || ref < cfg.startRef) return 0;
    const y = Number(ref.slice(0, 4)), years = Object.keys(cfg.fioBPaid).map(Number).filter(k => k <= y).sort((a, b) => a - b);
    const paid = years.length ? cfg.fioBPaid[years.at(-1)] : 0;
    return Math.round(Math.max(0, cfg.tusd + cfg.te - paid * cfg.fioB) * cfg.factor * cfg.grossUp * 1e6) / 1e6;
  }
  // kWh da fatura sujeitos ao ECR: GD II (na conta dividida, só os cobertos pelo carregador).
  const ecrKWh = (inv, cfg) => inv.shared ? (inv.gd2Covered ?? pos(inv.gd2KWh) * (inv.shareRatio || 0)) : pos(inv.gd2KWh) + (cfg.gd1 ? pos(inv.gd1KWh) : 0);
  function energyInvoiceMonths(invoices, dailyKWh = {}, opts = {}) {
    const ecr = opts.ecr || ECR;
    const list = (invoices || []).filter(i => /^\d{4}-\d{2}-\d{2}$/.test(i.start || "") && /^\d{4}-\d{2}-\d{2}$/.test(i.end || "") && i.end > i.start)
      .map(i => ({ ...i, ...invoiceTotals(i), ref: invoiceRef(i) })).sort((a, b) => a.start.localeCompare(b.start));
    const months = {};
    const month = mk => (months[mk] = months[mk] || { kwh: 0, copel: 0, lease: 0, leaseKWh: 0, total: 0, deliveredKWh: 0, parts: [], estimatedKWh: 0, estimatedCost: 0, estimatedDeliveredKWh: 0, estimatedFrom: "", estimatedTo: "" });
    list.forEach(inv => {
      const days = [];
      for (let d = inv.start; d < inv.end; d = addDays(d, 1)) days.push(d);
      const delivered = days.reduce((s, d) => s + pos(dailyKWh[d]), 0);
      inv.days = days.length; inv.deliveredKWh = delivered;
      // Conta da UC dividida com o local (usuário, 09/11/2026 — RK com usina): fatura da Copel da UC (com os
      // custos da própria UC) + fatura da usina, rateadas pelo consumo. Parte do carregador = medidor dele ou,
      // sem medidor, kWh vendidos no período da leitura ÷ kWh total da UC.
      if (inv.shared && inv.kwh > 0) {
        const own = pos(inv.chargerMeterKWh) > 0 ? pos(inv.chargerMeterKWh) : delivered;
        inv.ownKWh = own; inv.shareRatio = Math.min(1, own / inv.kwh);
        inv.copelFull = inv.copel; inv.leaseFull = inv.lease; inv.totalFull = inv.total;
        const gd2 = pos(inv.gd2KWh), full = pos(inv.fullRate);
        if (gd2 > 0 && full > 0) {
          // Só os créditos GD II (usina) são do carregador; GD I é do local (usuário, 09/11/2026). Por kWh coberto
          // pelo GD II: usina + o que a Copel cobra a mais (envio e tributos); acima deles, kWh cheio. Custos fixos
          // da UC pelo consumo; Copel da UC da usina pelos créditos GD II usados.
          const gd2Rate = pos(inv.gd2CreditValue) / gd2, covered = Math.min(own, gd2), extra = Math.max(0, own - gd2);
          const usinaRate = pos(inv.leaseAmount) > 0 ? pos(inv.leaseAmount) / gd2 : pos(inv.leaseRate);
          inv.gd2Covered = covered; inv.gd2Rate = gd2Rate; inv.residualRate = Math.max(0, full - gd2Rate); inv.extraKWh = extra;
          // Só por kWh consumido (usuário, 01/12/2026): usina 0,45 + o que a Copel cobra no kWh compensado
          // (~0,25). Custos fixos da UC e a Copel da UC da usina não entram na conta do carregador.
          inv.copel = Math.round((covered * inv.residualRate + extra * full) * 100) / 100;
          inv.lease = Math.round(covered * usinaRate * 100) / 100;
        } else {
          inv.copel = Math.round(inv.copel * inv.shareRatio * 100) / 100;
          inv.lease = Math.round(inv.lease * inv.shareRatio * 100) / 100;
        }
        inv.total = inv.copel + inv.lease;
      }
      inv.ratePerDelivered = delivered > 0 ? inv.total / delivered : 0;
      inv.ratePerMetered = inv.kwh > 0 ? (inv.shared ? inv.totalFull : inv.total) / inv.kwh : 0;
      // Medidor × vendido (usuário, 30/10/2026): a diferença custa o custo médio do kWh medido. Com medidor
      // próprio do carregador, separa o que ficou fora dele (consumo do local, cobrável) da perda do carregador.
      // Na conta dividida o medidor da Copel inclui o consumo do local: diferença não se aplica.
      inv.diffKWh = delivered > 0 && !inv.shared ? inv.kwh - delivered : 0;
      inv.diffPct = delivered > 0 && inv.kwh > 0 ? inv.diffKWh / inv.kwh * 100 : 0;
      inv.diffCost = Math.round(inv.diffKWh * inv.ratePerMetered * 100) / 100;
      inv.chargerMeterKWh = pos(inv.chargerMeterKWh);
      if (inv.chargerMeterKWh > 0) {
        inv.outsideKWh = inv.kwh - inv.chargerMeterKWh;
        inv.outsideCost = Math.round(inv.outsideKWh * inv.ratePerMetered * 100) / 100;
        inv.chargerLossKWh = delivered > 0 ? inv.chargerMeterKWh - delivered : 0;
        inv.chargerLossPct = delivered > 0 ? inv.chargerLossKWh / inv.chargerMeterKWh * 100 : 0;
      }
      const m = month(inv.ref);
      const part = { id: inv.id, ref: inv.ref, start: inv.start, end: inv.end, share: 1, kwh: inv.kwh, leaseKWh: inv.leaseKWh, copel: inv.copel, lease: inv.lease, total: inv.total,
        deliveredKWh: delivered, from: inv.start, to: addDays(inv.end, -1) };
      m.parts.push(part);
      m.kwh += part.kwh; m.leaseKWh += part.leaseKWh; m.copel += part.copel; m.lease += part.lease; m.total += part.total; m.deliveredKWh += part.deliveredKWh;
    });
    // Mês com vendas e sem fatura lançada = estimativa: kWh vendidos NO PRÓPRIO MÊS × custo médio por kWh
    // vendido no mês da fatura anterior, separado em Copel e arrendamento (usuário, 09 e 16/10/2026), até a
    // fatura do mês ser lançada. Como cada mês recebe uma fatura inteira, dias fora da leitura num mês que
    // já tem fatura (ex.: 24 a 30/09) não são levados ao mês seguinte — isso comparava 16 dias de faturamento
    // com 23 de energia na projeção. Antes da primeira fatura, vale o custo médio da primeira.
    if (list.length) {
      const covered = d => list.some(i => i.start <= d && d < i.end);
      const byMonth = {};
      Object.keys(dailyKWh).sort().forEach(d => { const kwh = pos(dailyKWh[d]); const mk = d.slice(0, 7); if (!(kwh > 0) || covered(d) || months[mk]?.parts.length) return; (byMonth[mk] = byMonth[mk] || []).push([d, kwh]); });
      Object.keys(byMonth).sort().forEach(mk => {
        const kwh = byMonth[mk].reduce((s, [, k]) => s + k, 0);
        const usable = list.filter(i => i.ratePerDelivered > 0).sort((a, b) => a.ref.localeCompare(b.ref) || a.start.localeCompare(b.start));
        const ref = usable.filter(i => i.ref < mk).pop() || usable[0];
        if (!ref) return;
        // Regra (usuário, 09/12/2026): o mês sem fatura segue o custo por kWh da fatura do mês anterior e
        // é projetado pelos kWh entregues do mês atual; quando a fatura é lançada, vale a apuração. Por isso
        // o custo por kWh da referência é fatura ÷ kWh entregues NO PERÍODO da fatura (a mesma base da
        // apuração em motor-api, fv2 energyInvoice). Dividir pelo mês calendário inflava a estimativa
        // (RK dez/2026: R$ 3.048,40 ÷ 3.472 kWh de nov = R$ 0,88, em vez de ÷ 4.322 kWh do período = R$ 0,71).
        const rm = months[ref.ref];
        const refBase = rm && rm.deliveredKWh > 0 ? rm.deliveredKWh : ref.deliveredKWh;
        const copelRate = rm ? rm.copel / refBase : ref.copel / ref.deliveredKWh;
        const leaseRate = rm ? rm.lease / refBase : ref.lease / ref.deliveredKWh;
        const meterRate = rm ? rm.kwh / refBase : ref.kwh / ref.deliveredKWh;
        const m = month(mk);
        m.estimatedDeliveredKWh = kwh;
        m.estimatedCopel = Math.round(kwh * copelRate * 100) / 100;
        // ECR na estimativa: a fatura de referência anterior ao início não tem o encargo; soma por kWh entregue
        // na proporção de kWh GD II da referência (mesma base do custo por kWh dela). Referência de 2027 em
        // diante já traz o encargo no custo por kWh: não soma de novo.
        const ecrStart = `${ecr.startRef}-01`;
        const daysOf = (a, b) => Math.max(0, Math.round((Date.parse(b) - Date.parse(a)) / 86400000));
        const pending = ref.end > ecrStart ? daysOf(ref.start, ecrStart) / daysOf(ref.start, ref.end) : ref.ecrInFatura ? 0 : 1;
        const ecrR = ecr.enabled && ref.ref < ecr.startRef ? ecrRate(mk, ecr) * pending : 0;
        m.estimatedEcr = ecrR > 0 && refBase > 0 ? Math.round(kwh * ecrR * ecrKWh(ref, ecr) / refBase * 100) / 100 : 0;
        m.estimatedCopel = Math.round((m.estimatedCopel + m.estimatedEcr) * 100) / 100;
        m.estimatedLease = Math.round(kwh * leaseRate * 100) / 100;
        m.estimatedCost = m.estimatedCopel + m.estimatedLease;
        m.estimatedCopelRate = copelRate; m.estimatedLeaseRate = leaseRate;
        m.estimatedBaseKWh = refBase;
        m.estimatedKWh = kwh * meterRate;
        m.estimatedRef = ref.ref || ref.id;
        m.estimatedFrom = byMonth[mk][0][0]; m.estimatedTo = byMonth[mk].at(-1)[0];
      });
    }
    Object.values(months).forEach(m => { m.estimatedCost = Math.round(m.estimatedCost * 100) / 100; m.cost = Math.round((m.total + m.estimatedCost) * 100) / 100; });
    return { invoices: list, months };
  }

  // ---------- rateio ao centavo (maior resto) ----------
  function allocate(amount, weights) {
    const cents = Math.round(pos(amount) * 100);
    const w = (weights || []).map(pos);
    if (!w.length || cents <= 0) return w.map(() => 0);
    const total = w.reduce((s, x) => s + x, 0);
    const ws = total > 0 ? w : w.map(() => 1);
    const den = ws.reduce((s, x) => s + x, 0);
    const raw = ws.map(x => cents * x / den);
    const floor = raw.map(Math.floor);
    const rest = cents - floor.reduce((s, x) => s + x, 0);
    raw.map((x, i) => ({ i, f: x - floor[i] })).sort((a, b) => b.f - a.f || a.i - b.i).slice(0, rest).forEach(({ i }) => { floor[i] += 1; });
    return floor.map(c => c / 100);
  }

  /*
    Resultado de um carregador numa competência.
    input: { model, cfg (configuração já resolvida e normalizada), revenue, energy,
             acRevenue, dcRevenue, courtesy {treatment, energy, energyCost, commercialEnergy, charges, revenue},
             planning {energy, revenue, count, planningKWh, planningRevenue, planningCharges},
             matrixItems [{id,label,category,amount,cashAmount}], monthKey }
  */
  function computeMonth(input, fixes = FIXES_OFF) {
    const cfg = input.cfg || {};
    const model = input.model || "uby";
    // Diferença do fechamento da Spott que não está nas planilhas: receita extra com "Spott" no nome
    // (ex.: "Ajuste de fechamento Spott") entra como recarga: sofre a taxa da plataforma e o split.
    const isSpottAdjust = d => d.scope !== "non_operational" && /spott/i.test(d.label || "") && /(fechamento|repasse)/i.test(d.label || "");
    const spottAdjust = fixes.spottSplit ? evaluateRules(cfg.revenueRules, input.planning || {}).details.filter(isSpottAdjust).reduce((s, d) => s + num(d.actual), 0) : 0;
    const revenue = num(input.revenue) + spottAdjust;
    const energy = num(input.energy);
    const acRevenue = num(input.acRevenue), dcRevenue = num(input.dcRevenue);
    const unknownRevenue = Math.max(revenue - acRevenue - dcRevenue, 0);
    const courtesy = input.courtesy || { treatment: "operational", energy: 0, energyCost: 0, commercialEnergy: energy, charges: 0, revenue: 0 };
    const commercialEnergy = courtesy.treatment === "partner_absorbed" ? num(courtesy.commercialEnergy) : energy;

    // Raio (desde nov/2026, junto com a Spott no Robert Koch): as recargas dela pagam a taxa da Raio
    // (3% do bruto, cfg.raioPlatformPct), não a da Spott. Ainda sem split: o líquido inteiro cai na UBY
    // (Pix D+1), a UBY paga a gestão da P3 (managementPct do bruto) e recolhe imposto sobre tudo que recebeu.
    const raioRevenue = Math.min(Math.max(num(input.raioRevenue), 0), revenue);
    const raioPct = cfg.raioPlatformPct === undefined || cfg.raioPlatformPct === null || cfg.raioPlatformPct === "" ? 3 : num(cfg.raioPlatformPct);
    const spottRevenue = revenue - raioRevenue;
    // Com as recargas (input.raioCharges), a retenção é por operação (raioChargeFees): taxa com fixo e mínimo e,
    // desde dez/2026, a gestão da P3 já retida na origem pela Raio. Sem elas, o cálculo antigo (3% do total).
    const raioFees = Array.isArray(input.raioCharges) ? raioChargeFees(input.raioCharges, cfg.managementPct, { ...RAIO_RULES, pct: raioPct }) : null;
    const raioPlatform = raioFees ? raioFees.platform : raioRevenue * raioPct / 100;
    const platform = spottRevenue * num(cfg.platformPct) / 100 + raioPlatform;
    // Parceria: a Spott retém a plataforma antes de repassar; gestão e royalty incidem sobre o líquido.
    const feesOnNet = !!fixes.partnerNetBase && (model === "third_party_management" || model === "management_only");
    const ubyRoyalty = model === "third_party_management" ? (feesOnNet ? revenue - platform : revenue) * num(cfg.ubyRoyaltyPct) / 100 : 0;
    // Imposto: com input.receivedTax (imposto central da UBY), sai do próprio carregador sobre o que a UBY
    // RECEBE dele — faturamento − plataforma − gestão P3 − área paga na origem —, calculado mais abaixo.
    const receivedTax = input.receivedTax && num(input.receivedTax.pct) > 0 ? input.receivedTax : null;
    let taxes = receivedTax ? 0 : revenue * num(cfg.taxRatePct) / 100;
    // Com faturas por período de leitura, a energia da competência vem delas
    // (parte das faturas + estimativa dos dias ainda sem fatura).
    const inv = input.energyInvoice || null;
    const comp = inv ? { mode: "invoice", copelCost: num(inv.copel), copelKWh: num(inv.kwh), creditedKWh: num(inv.leaseKWh), leaseRatePerKWh: 0, leaseCost: num(inv.lease),
      invoiceCost: num(inv.total), estimatedCost: num(inv.estimatedCost), estimatedKWh: num(inv.estimatedKWh), estimatedDeliveredKWh: num(inv.estimatedDeliveredKWh),
      estimatedFrom: inv.estimatedFrom || "", estimatedTo: inv.estimatedTo || "", estimatedRef: inv.estimatedRef || "", parts: inv.parts || [],
      totalCost: num(inv.cost), costPerKWh: energy > 0 ? num(inv.cost) / energy : 0 } : energyComposition(cfg);
    let energyCost = inv ? num(inv.cost) : comp.totalCost > 0 ? comp.totalCost : commercialEnergy * num(cfg.energyCostPerKWh);
    let courtesyInvoiceExcluded = 0;
    if (fixes.courtesyInvoice && comp.totalCost > 0 && courtesy.treatment === "partner_absorbed" && courtesy.energy > 0) {
      // A fatura cobre toda a energia do mês; a parte da cortesia absorvida pelo parceiro sai do custo UBY.
      const perKWh = energy > 0 ? comp.totalCost / energy : (comp.costPerKWh || num(cfg.energyCostPerKWh));
      courtesyInvoiceExcluded = Math.min(energyCost, courtesy.energy * perKWh);
      energyCost -= courtesyInvoiceExcluded;
    }
    // Reembolso de energia recebido de terceiro que usa o medidor do carregador (ex.: lava car, 240 kWh × tarifa da Copel
    // do mês — usuário, 01/12/2026). Devolve energia que a UBY já pagou: abate o custo de energia e NÃO é receita,
    // então não entra na base da gestão da P3, da participação da área nem do imposto sobre o recebido.
    const energyReimb = input.energyReimb && num(input.energyReimb.amount) > 0 ? input.energyReimb : null;
    const energyCostGross = energyCost;
    const energyReimbursement = energyReimb ? Math.round(num(energyReimb.amount) * 100) / 100 : 0;
    energyCost -= energyReimbursement;

    const planning = input.planning || {};
    const costEval = evaluateRules(cfg.costRules, planning);
    const revEval = evaluateRules(cfg.revenueRules, planning);
    const marketingRevenue = revEval.details.filter(d => d.scope === "non_operational").reduce((s, d) => s + num(d.actual), 0);
    const extraRevenue = revEval.details.filter(d => d.scope !== "non_operational" && !(fixes.spottSplit && isSpottAdjust(d))).reduce((s, d) => s + num(d.actual), 0);
    const matrixItems = (input.matrixItems || []).filter(i => num(i.amount) > 0);
    const matrizCost = matrixItems.reduce((s, i) => s + num(i.amount), 0);
    const matrizTaxCost = matrixItems.filter(i => /tribut|impost|taxa/i.test(`${i.category || ""} ${i.label || ""}`)).reduce((s, i) => s + num(i.amount), 0);
    const matrizCash = matrixItems.reduce((s, i) => s + num(i.cashAmount), 0);
    // Parte da matriz lançada para um carregador só (custo exclusivo dele, não rateio).
    const matrizDedicatedCost = matrixItems.filter(i => i.dedicated).reduce((s, i) => s + num(i.amount), 0);
    const localExtraCosts = costEval.actual;
    // Parte mensal fixa (ex.: internet): a projeção do mês não pode multiplicá-la pelo faturamento.
    const localFixedCosts = costEval.details.filter(d => !["per_kwh", "revenue_pct", "per_charge"].includes(d.basis)).reduce((s, d) => s + num(d.actual), 0);
    const extraCosts = localExtraCosts + matrizCost;

    const totalRevenue = revenue + extraRevenue + marketingRevenue;
    // Carregador UBY: a Spott divide o líquido (ex.: 94,57% UBY / 5,43% P3), não o bruto.
    const spottNetSplit = !!fixes.spottSplit && (model === "uby" || model === "hybrid") && num(cfg.platformPct) > 0 && num(cfg.platformPct) < 100 && num(cfg.managementPct) > 0;
    // Nov/2026 (usuário, 01/12/2026): a Raio mudou 3 vezes de regra no mês (conta de recebimento, repasse por
    // operação); tudo que entrou pela Raio em novembro fica 100% UBY, sem gestão da P3.
    const raioP3Waived = RAIO_P3_WAIVED_MONTHS.includes(String(input.monthKey || ""));
    const raioManagement = !(model === "uby" || model === "hybrid") || raioP3Waived ? 0 : raioFees ? raioFees.p3AtSource : raioRevenue * num(cfg.managementPct) / 100;
    const management = spottNetSplit
      ? ((spottRevenue - (platform - raioPlatform)) * Math.round(num(cfg.managementPct) / (1 - num(cfg.platformPct) / 100) * 100) / 100 + (totalRevenue - revenue) * num(cfg.managementPct)) / 100 + raioManagement
      : (feesOnNet ? totalRevenue - platform : totalRevenue) * num(cfg.managementPct) / 100;
    const areaEligible = model === "uby" || model === "hybrid";
    const areaSharePct = cfg.ownerTransferMode === "net" ? num(cfg.ownerNetProfitSharePct) : num(cfg.ownerRevenueSharePct);
    const areaParticipationCalc = areaEligible ? totalRevenue * areaSharePct / 100 : 0;
    // Ajuste manual do repasse ao local (valor final pago): a diferença entra na participação
    // da área; o reembolso de energia, quando há, já está no custo de energia.
    const adj = input.areaAdjust;
    // adj.total null = vale o calculado; adj.extra = saldo trazido do mês anterior.
    const areaParticipation = !areaEligible || !adj ? areaParticipationCalc
      : (adj.total !== null && adj.total !== undefined && Number.isFinite(Number(adj.total)) ? num(adj.total) - (adj.reimburse ? energyCostGross : 0) : areaParticipationCalc + num(adj.extra));
    // Área paga na origem (a Spott divide direto com o local, ex.: Shopping Aurora a partir de out/2026):
    // continua como custo do carregador, mas não passa pela conta da UBY nem entra na base do imposto.
    const areaAtSource = receivedTax && receivedTax.areaAtSource ? areaParticipation : 0;
    // Imposto sobre o que entra na conta da UBY: com o split na origem, a parte da área nem passa pela UBY e fica
    // fora da base; antes do split (ex.: Aurora set/2026) a UBY recebeu tudo e recolhe sobre tudo.
    // A gestão da P3 sobre a Raio passa pela UBY (sem split ainda): fica na base.
    // Desde dez/2026 (com as recargas) a Raio retém a P3 na origem: sai da base, como na Spott.
    const raioP3ViaUby = (model === "uby" || model === "hybrid") && !raioFees ? raioManagement : 0;
    const receivedBase = receivedTax ? Math.max(0, totalRevenue - platform - (management - raioP3ViaUby) - areaAtSource) : 0;
    if (receivedTax) taxes = receivedBase * num(receivedTax.pct) / 100;
    // O que cai na conta da UBY, por quem paga (conferência com o extrato e NFs por fornecedor):
    //  - Raio: recargas da Raio − taxa da Raio − gestão da P3 retida na origem (desde dez/2026);
    //  - outras receitas (reembolsos, marketing): não vêm da Spott, entram líquidas da gestão;
    //  - Spott: o restante do recebido (recargas − plataforma − gestão P3 − área paga na origem);
    //  - carregador de terceiro: o royalty da UBY, pago pela Spott no split.
    const ownedModel = model === "uby" || model === "hybrid";
    const raioToUby = ownedModel ? Math.max(0, raioRevenue - raioPlatform - (raioFees ? raioManagement : 0)) : 0;
    // Mesmo recebido de receivedBase, mas sem depender de haver alíquota (receivedBase é 0 sem imposto central).
    const areaOut = input.receivedTax && input.receivedTax.areaAtSource ? areaParticipation : 0;
    const receivedNet = Math.max(0, totalRevenue - platform - (management - raioP3ViaUby) - areaOut);
    const extrasToUby = ownedModel ? (totalRevenue - revenue) * (1 - num(cfg.managementPct) / 100) : 0;
    const spottToUby = ownedModel ? Math.max(0, receivedNet - raioToUby - extrasToUby) : ubyRoyalty;
    const costs = energyCost + extraCosts + taxes;
    const preAreaNet = totalRevenue - management - platform - ubyRoyalty - costs;
    const operationNet = preAreaNet - areaParticipation;

    const splitNet = part => {
      const ratio = revenue > 0 ? part / revenue : 0;
      const extras = fixes.hybridMarketing ? extraRevenue + marketingRevenue : extraRevenue;
      return part + extras * ratio - management * ratio - platform * ratio - (fixes.hybridMarketing ? ubyRoyalty * ratio : 0) - (costs + areaParticipation) * ratio;
    };
    const acNet = splitNet(acRevenue), dcNet = splitNet(dcRevenue), unknownNet = splitNet(unknownRevenue);

    let ubyNet = 0, p3SocietyProfit = 0, partnerShare = 0;
    if (model === "p3_society") { p3SocietyProfit = operationNet * num(cfg.p3SocietyPct) / 100; partnerShare = operationNet - p3SocietyProfit; }
    else if (model === "management_only") { partnerShare = operationNet; }
    else if (model === "third_party_management") { partnerShare = operationNet; ubyNet = ubyRoyalty; }
    else if (model === "hybrid") {
      const acP3 = acNet * num(cfg.p3AcEquityPct) / 100, dcP3 = dcNet * num(cfg.p3DcEquityPct) / 100;
      p3SocietyProfit = acP3 + dcP3;
      if (num(cfg.p3AcEquityPct) > 0) partnerShare += acNet - acP3; else ubyNet += acNet;
      if (num(cfg.p3DcEquityPct) > 0) partnerShare += dcNet - dcP3; else ubyNet += dcNet;
      ubyNet += unknownNet;
    } else { ubyNet = operationNet; }

    const investmentValue = num(cfg.investmentValue);
    const p3InvestmentValue = model === "p3_society" ? Math.max(investmentValue * num(cfg.p3SocietyPct) / 100, 0) : investmentValue;
    const partnerInvestmentValue = model === "p3_society" ? Math.max(investmentValue - p3InvestmentValue, 0) : 0;
    const isUbyInvestorAsset = model === "uby" || model === "hybrid";
    const saRetention = Math.max(ubyNet, 0) * num(cfg.saRetentionPct) / 100;
    const ubyDistributable = Math.max(ubyNet - saRetention, 0);
    const investorDistribution = isUbyInvestorAsset ? ubyDistributable * num(cfg.investorQuotaPct) / 100 : 0;
    const direct = model === "p3_society" || model === "management_only" || model === "third_party_management";
    const partnerInvestorDistribution = direct ? Math.max(partnerShare, 0) : 0;
    const ubyRetained = Math.max(ubyNet - investorDistribution, 0);
    const p3OperationalResult = management + p3SocietyProfit;
    const ownResult = ubyNet + p3SocietyProfit;
    const paybackBase = model === "p3_society" ? p3SocietyProfit : (model === "management_only" || model === "third_party_management") ? p3OperationalResult : ownResult;
    const paybackInvestmentValue = model === "p3_society" ? p3InvestmentValue : (model === "management_only" || model === "third_party_management") ? 0 : investmentValue;
    const totalOperatingCost = energyCost + extraCosts + taxes + management + platform + ubyRoyalty + areaParticipation;

    return {
      monthKey: input.monthKey || "", operationModel: model,
      revenue, chargingRevenue: revenue, energy, commercialEnergy, acRevenue, dcRevenue,
      extraRevenue, marketingRevenue, totalRevenue, spottAdjust, raioRevenue, raioPlatform, raioManagement, receivedBase, areaAtSource, raioToUby, raioPayouts: ownedModel && raioFees ? raioFees.payouts : [], spottToUby, extrasToUby, taxRateReceived: receivedTax ? num(receivedTax.pct) : 0,
      management, platform, ubyRoyalty, feesOnNet, taxes, energyCost, energyCostGross, energyReimbursement, energyReimb, energyComposition: comp, courtesyInvoiceExcluded,
      localExtraCosts, localFixedCosts, matrizCost, matrizTaxCost, matrizDedicatedCost, matrizCash, extraCosts, areaSharePct, areaParticipation, areaParticipationCalc,
      preAreaNet, operationNet, acNet, dcNet, unknownNet,
      ubyNet, p3SocietyProfit, p3AcEquity: model === "hybrid" ? acNet * num(cfg.p3AcEquityPct) / 100 : 0, p3DcEquity: model === "hybrid" ? dcNet * num(cfg.p3DcEquityPct) / 100 : 0,
      partnerShare, p3Gross: management + p3SocietyProfit, p3OperationalResult, ownResult,
      investmentValue, p3InvestmentValue, partnerInvestmentValue, paybackInvestmentValue, paybackBase,
      paybackMonths: paybackInvestmentValue > 0 && paybackBase > 0 ? paybackInvestmentValue / paybackBase : 0,
      roiMonthly: paybackInvestmentValue > 0 ? paybackBase / paybackInvestmentValue * 100 : 0,
      margin: totalRevenue ? ownResult / totalRevenue * 100 : 0,
      saRetention, ubyDistributable, investorDistribution, partnerInvestorDistribution,
      finalDistribution: direct ? partnerInvestorDistribution : investorDistribution, ubyRetained,
      totalOperatingCost, totalCostPerKWh: commercialEnergy > 0 ? totalOperatingCost / commercialEnergy : null,
      operationMargin: totalRevenue ? operationNet / totalRevenue * 100 : 0,
      courtesyCharges: num(courtesy.charges), courtesyEnergy: num(courtesy.energy), courtesyEnergyCost: num(courtesy.energyCost),
      courtesyCostExcluded: courtesy.treatment === "partner_absorbed" ? num(courtesy.energyCost) : 0,
      costRuleDetails: costEval.details, revenueRuleDetails: revEval.details, matrixItems
    };
  }

  // Campos que somam entre meses/carregadores.
  const ADDITIVE = ["revenue", "chargingRevenue", "energy", "commercialEnergy", "acRevenue", "dcRevenue", "extraRevenue", "marketingRevenue", "totalRevenue", "spottAdjust", "raioRevenue", "raioPlatform", "raioManagement", "receivedBase", "areaAtSource", "raioToUby", "spottToUby", "extrasToUby",
    "management", "platform", "ubyRoyalty", "taxes", "energyCost", "energyCostGross", "energyReimbursement", "courtesyInvoiceExcluded", "localExtraCosts", "localFixedCosts", "matrizCost", "matrizTaxCost", "matrizDedicatedCost", "matrizCash", "extraCosts",
    "areaParticipation", "preAreaNet", "operationNet", "ubyNet", "p3SocietyProfit", "partnerShare", "p3Gross", "p3OperationalResult", "ownResult", "paybackBase",
    "saRetention", "ubyDistributable", "investorDistribution", "partnerInvestorDistribution", "finalDistribution", "ubyRetained", "totalOperatingCost",
    "courtesyCharges", "courtesyEnergy", "courtesyEnergyCost", "courtesyCostExcluded"];

  /*
    Um único jeito de somar resultados mensais (de um carregador ou de vários).
    Payback e ROI usam a média mensal: investimento ÷ resultado médio do mês.
    Com fixes.aggregation desligado, reproduz a soma antiga (investimento ÷ soma).
  */
  function aggregate(results, fixes = FIXES_OFF, opts = {}) {
    const list = results || [];
    const total = Object.fromEntries(ADDITIVE.map(k => [k, list.reduce((s, r) => s + num(r[k]), 0)]));
    const months = opts.months || new Set(list.map(r => r.monthKey)).size || 1;
    total.months = months;
    total.raioPayouts = list.flatMap(r => r.raioPayouts || []);
    total.investmentValue = num(opts.investmentValue ?? list.reduce((m, r) => Math.max(m, num(r.investmentValue)), 0));
    total.paybackInvestmentValue = num(opts.paybackInvestmentValue ?? list.reduce((m, r) => Math.max(m, num(r.paybackInvestmentValue)), 0));
    const base = fixes.aggregation ? total.paybackBase / months : total.paybackBase;
    total.paybackMonths = total.paybackInvestmentValue > 0 && base > 0 ? total.paybackInvestmentValue / base : 0;
    total.roiMonthly = total.paybackInvestmentValue > 0 ? base / total.paybackInvestmentValue * 100 : 0;
    total.margin = fixes.aggregation ? (total.totalRevenue ? total.ownResult / total.totalRevenue * 100 : 0) : (total.revenue ? total.ownResult / total.revenue * 100 : 0);
    total.operationMargin = total.totalRevenue ? total.operationNet / total.totalRevenue * 100 : 0;
    total.totalCostPerKWh = total.commercialEnergy > 0 ? total.totalOperatingCost / total.commercialEnergy : null;
    total.resultPerKWh = total.energy > 0 ? total.operationNet / total.energy : null;
    total.operationModel = list.at(-1)?.operationModel || "uby";
    return total;
  }

  /*
    Resultado da rede por competência e distribuição aos cotistas.
    monthly: [{ monthKey, ownedNet, royalties }] em ordem.
    policy: { legalReservePct, expansionReservePct, investorPct, quotaValue, distributionStartMonth, founderPct, investors[{name, quotas, eligibleFrom, founder, newQuota}] }
    Com lossCarry, o prejuízo acumulado é compensado antes de reserva e distribuição.
    Rodada 1 (usuário, 20/10/2026): 10 cotas (8 de investidores + 2 da REBP). Da cota 11 em diante,
    founderPct% do que cada cota recebe é a taxa da desenvolvedora (REBP), em developerFee de cada mês.
  */
  function network(monthly, policy = {}, fixes = FIXES_OFF) {
    const legalPct = num(policy.legalReservePct), expPct = num(policy.expansionReservePct), invPct = num(policy.investorPct);
    const defaults = global.UBY_CONFIG;
    if (!defaults) throw new Error("app/config.js não foi carregado (padrões da plataforma).");
    const start = policy.distributionStartMonth || defaults.distributionStartDefault;
    const quotaValue = num(policy.quotaValue) || defaults.quotaValueDefault;
    // Impostos da UBY sobre tudo o que foi faturado no mês (ativos próprios + royalties):
    // percentual da política ou valor exato lançado para a competência (guia paga).
    const taxPct = num(policy.taxRatePct);
    const taxByMonth = policy.taxByMonth && typeof policy.taxByMonth === "object" ? policy.taxByMonth : {};
    let carry = 0;
    const months = (monthly || []).map(m => {
      const taxBase = num(m.taxBase);
      const manual = taxByMonth[m.monthKey] !== undefined && taxByMonth[m.monthKey] !== null && taxByMonth[m.monthKey] !== "";
      const pct = m.taxPct !== undefined ? num(m.taxPct) : taxPct;
      // taxesApplied: impostos que já saíram do resultado de cada carregador próprio; aqui fica só o restante
      // (royalties, receitas extras ou diferença para a guia lançada), sem cobrar duas vezes.
      const taxesTotal = manual ? num(taxByMonth[m.monthKey]) : taxBase * pct / 100;
      const taxesApplied = num(m.taxesApplied);
      const taxes = taxesTotal - taxesApplied;
      const preTax = num(m.ownedNet) + num(m.royalties);
      const result = preTax - taxes;
      const carryIn = carry;
      let distributable;
      if (fixes.lossCarry) {
        const balance = carry + result;
        distributable = Math.max(balance, 0);
        carry = Math.min(balance, 0);
      } else {
        distributable = Math.max(result, 0);
      }
      const legalReserve = distributable * legalPct / 100, expansionReserve = distributable * expPct / 100;
      const investorPool = (distributable - legalReserve - expansionReserve) * invPct / 100;
      return { monthKey: m.monthKey, ownedNet: num(m.ownedNet), royalties: num(m.royalties), rows: m.rows || [], taxBase, taxes, taxesTotal, taxesApplied, taxSource: manual ? "valor lançado" : (pct ? `${String(pct).replace(".", ",")}% do recebido pela UBY` : "sem imposto lançado"), preTax, result, carryIn, carryOut: carry, distributable, legalReserve, expansionReserve, investorPool, inDistribution: m.monthKey >= start };
    });
    const all = policy.investors || [];
    const founderPct = Math.min(100, Math.max(0, policy.founderPct === undefined || policy.founderPct === null || policy.founderPct === "" ? 20 : num(policy.founderPct)));
    // Rodada 1 (inclusive as 2 cotas da REBP, founder) recebe o valor cheio por cota. Cotas 11 em diante
    // (newQuota) ficam com 100% − founderPct; founderPct é a taxa da desenvolvedora (REBP), apurada à parte:
    // não depende de nenhum cotista marcado e vale desde o início de cada cota nova.
    months.forEach(mo => {
      const eligible = all.filter(x => x.eligibleFrom <= mo.monthKey);
      const eligibleQuotas = eligible.reduce((s, x) => s + num(x.quotas), 0);
      const founderQuotas = eligible.filter(x => x.founder).reduce((s, x) => s + num(x.quotas), 0);
      const newQuotas = eligible.filter(x => x.newQuota && !x.founder).reduce((s, x) => s + num(x.quotas), 0);
      const pool = mo.inDistribution && mo.investorPool > 0 ? mo.investorPool : 0;
      const perQuota = eligibleQuotas ? pool / eligibleQuotas : 0;
      const developerFee = perQuota * newQuotas * founderPct / 100;
      Object.assign(mo, { eligibleQuotas, perQuota, newQuotas, founderPct: newQuotas ? founderPct : 0, developerFee,
        perNewQuota: perQuota * (100 - founderPct) / 100, founderQuotas, founderPool: perQuota * founderQuotas });
    });
    const investors = all.map(inv => {
      const allocations = months.map(mo => !mo.inDistribution || mo.monthKey < inv.eligibleFrom ? 0
        : (inv.newQuota && !inv.founder ? mo.perNewQuota : mo.perQuota) * num(inv.quotas));
      const due = allocations.reduce((s, x) => s + x, 0);
      const investment = num(inv.investment) || num(inv.quotas) * (num(inv.quotaValue) || quotaValue);
      const activeMonths = months.filter(mo => mo.inDistribution && mo.monthKey >= inv.eligibleFrom && mo.investorPool > 0).length;
      const returnRate = investment ? due / investment : 0;
      const annualized = activeMonths ? returnRate / activeMonths * 12 : 0;
      return { ...inv, allocations, due, investment, returnRate, annualized, paybackYears: annualized > 0 ? 1 / annualized : null };
    });
    const sum = k => months.reduce((s, m) => s + num(m[k]), 0);
    return { months, investors, quotaValue, distributionStartMonth: start,
      founderPct,
      totals: { preTax: sum("preTax"), taxes: sum("taxes"), taxesTotal: sum("taxesTotal"), taxesApplied: sum("taxesApplied"), taxBase: sum("taxBase"), result: sum("result"), distributable: sum("distributable"), investorPool: sum("investorPool"), founderPool: sum("founderPool"), developerFee: sum("developerFee"), legalReserve: sum("legalReserve"), expansionReserve: sum("expansionReserve"), carryOut: carry } };
  }

  global.UBY_FINANCE_CORE = Object.freeze({ FIXES, FIXES_ON, FIXES_OFF, computeMonth, aggregate, network, allocate, evaluateRules, occupancyFeeDue, energyComposition, energyInvoiceMonths, ECR, ecrRate, raioChargeFees, raioPayDay, RAIO_RULES, ADDITIVE });
})(typeof window !== "undefined" ? window : globalThis);
