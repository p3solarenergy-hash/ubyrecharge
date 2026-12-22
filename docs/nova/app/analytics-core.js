/*
  UBY · Base de cálculo de clientes e preço (Nova Plataforma)
  ------------------------------------------------------------------
  Contas puras, sem DOM e sem Supabase (mesmo desenho do finance-core.js):
  recebem sessões já normalizadas pelo adaptador (app/motor-api.js) e devolvem
  alertas de clientes, tendência por carregador, escada de preços, eventos de
  reajuste e simulações de margem. Nada aqui altera o financeiro.

  Sessão de entrada (apenas recargas válidas contam, `valid`):
    { key, name, email, phone, site, t (ms), day ("AAAA-MM-DD" local), hour (0-23),
      dow (0-6), kwh, revenue, valid, voucher }

  Referência de tempo (`asOf`): a ÚLTIMA recarga importada, não o relógio — se a
  importação atrasa, ninguém vira "sumido" por falta de planilha.

  Estudo de 06/10/2026 que originou as regras (ver memória estudo-preco-concorrencia):
    - custo variável = % (área + plataforma + gestão + imposto) × preço + energia/kWh
    - RK no ponto de equilíbrio; JK com folga; clientes frequentes concentram a receita
*/
(function (global) {
  "use strict";

  const DAY = 86400000;
  const num = v => Number.isFinite(Number(v)) ? Number(v) : 0;
  const r2 = v => Math.round(v * 100) / 100;
  const dayIndex = day => Math.round(Date.parse(`${day}T00:00:00Z`) / DAY);
  const median = list => {
    if (!list.length) return null;
    const s = list.slice().sort((a, b) => a - b), m = Math.floor(s.length / 2);
    return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
  };

  const DEFAULTS = Object.freeze({
    windowDays: 30,          // janela "atual" e "anterior" para comparar consumo
    dropMinBaseKwh: 100,     // só vale alerta de queda se o cliente consumia isso na janela anterior
    dropPct: 50,             // queda mínima (%) para avisar
    dropCriticalPct: 70,     // queda (%) que vira urgente quando o cliente é pesado
    heavyKwh: 200,           // kWh na janela anterior que torna o cliente "pesado"
    minSessionsGap: 4,       // histórico mínimo para a regra de sumiço
    gapFactor: 3,            // sumiu = ausente há mais de 3× o intervalo típico dele
    gapMinDays: 10,          // ...e nunca menos que isto
    lostAfterDays: 90,       // depois disso vira "perdido" (só contagem/lista informativa)
    valueUrgent: 400,        // R$/mês de um cliente que sumiu para ser urgente
    valueAttention: 150,
    frequentSessions: 10,    // segmentos pelo histórico de recargas válidas
    regularSessions: 4,
    occasionalSessions: 2,
    concentrationTop: 10,
    concentrationWarnPct: 40,
    siteDropAttentionPct: 15,
    siteDropCriticalPct: 25,
    siteMinAgeDays: 56       // carregador mais novo que isto não gera alerta de tendência
  });
  const opt = o => Object.assign({}, DEFAULTS, o || {});

  // ------------------------------------------------------------------
  // Clientes
  // ------------------------------------------------------------------
  function customerProfiles(sessions, asOf, o) {
    const c = opt(o), W = c.windowDays * DAY;
    const map = new Map();
    sessions.forEach(s => {
      if (!s.valid || !s.key) return;
      let p = map.get(s.key);
      if (!p) { p = { key: s.key, name: s.name || "", email: s.email || "", phone: s.phone || "", n: 0, kwh: 0, revenue: 0, firstT: Infinity, lastT: 0,
        sites: {}, voucherN: 0, days: new Set(), kwh30: 0, rev30: 0, n30: 0, kwhP30: 0, revP30: 0, nP30: 0, list: [] }; map.set(s.key, p); }
      p.n += 1; p.kwh += num(s.kwh); p.revenue += num(s.revenue);
      p.list.push([s.t, num(s.revenue), num(s.kwh)]);
      if (!p.name && s.name) p.name = s.name;
      if (!p.phone && s.phone) p.phone = s.phone;
      if (s.t < p.firstT) p.firstT = s.t;
      if (s.t > p.lastT) p.lastT = s.t;
      p.sites[s.site] = (p.sites[s.site] || 0) + num(s.kwh);
      if (s.voucher) p.voucherN += 1;
      if (s.day) p.days.add(dayIndex(s.day));
      const age = asOf - s.t;
      if (age >= 0 && age < W) { p.kwh30 += num(s.kwh); p.rev30 += num(s.revenue); p.n30 += 1; }
      else if (age >= W && age < 2 * W) { p.kwhP30 += num(s.kwh); p.revP30 += num(s.revenue); p.nP30 += 1; }
    });
    return [...map.values()].map(p => {
      const idx = [...p.days].sort((a, b) => a - b);
      const gaps = idx.slice(1).map((d, i) => d - idx[i]);
      const spanDays = Math.max(1, (p.lastT - p.firstT) / DAY);
      // R$/mês que o cliente costumava gerar: últimos 60 dias antes da última recarga dele.
      const rev60 = p.list.reduce((s, [t, v]) => p.lastT - t < 60 * DAY ? s + v : s, 0);
      const kwh60 = p.list.reduce((s, [t, , k]) => p.lastT - t < 60 * DAY ? s + k : s, 0);
      const monthlyValue = spanDays >= 60 ? rev60 / 2 : p.revenue * 30 / Math.max(spanDays, 30);
      const monthlyKwh = spanDays >= 60 ? kwh60 / 2 : p.kwh * 30 / Math.max(spanDays, 30);
      const mainSite = Object.entries(p.sites).sort((a, b) => b[1] - a[1])[0]?.[0] || "";
      const { days, list, ...rest } = p;
      return { ...rest, daysSince: Math.floor((asOf - p.lastT) / DAY), medianGap: median(gaps), monthlyValue: r2(monthlyValue), monthlyKwh: r2(monthlyKwh), mainSite,
        pricePaid: p.kwh ? p.revenue / p.kwh : 0, voucherShare: p.n ? p.voucherN / p.n : 0, spanDays: Math.round(spanDays), activeDays: idx.length };
    });
  }

  function segmentOf(p, c) {
    return p.n >= c.frequentSessions ? "frequente" : p.n >= c.regularSessions ? "regular" : p.n >= c.occasionalSessions ? "ocasional" : "unico";
  }

  // Alertas por cliente. Cada item: { id, level, type, key, name, ..., monthlyValue, suggest }.
  function customerAlerts(profiles, asOf, o) {
    const c = opt(o), items = [];
    profiles.forEach(p => {
      const seg = segmentOf(p, c);
      const base = { key: p.key, name: p.name, email: p.email, phone: p.phone, site: p.mainSite, segment: seg, lastT: p.lastT, daysSince: p.daysSince,
        sessions: p.n, pricePaid: p.pricePaid, voucherShare: p.voucherShare, kwh30: p.kwh30, kwhP30: p.kwhP30 };
      // 1) Queda de consumo (ainda aparece, mas bem menos).
      if (p.kwh30 > 0 && p.kwhP30 >= c.dropMinBaseKwh) {
        const drop = (1 - p.kwh30 / p.kwhP30) * 100;
        if (drop >= c.dropPct) {
          const critical = drop >= c.dropCriticalPct && p.kwhP30 >= c.heavyKwh;
          items.push({ ...base, id: `queda-${p.key}`, type: "queda", level: critical ? "critico" : "atencao", dropPct: drop,
            monthlyValue: r2(Math.max(0, p.revP30 - p.rev30)), kwhAtRisk: r2(Math.max(0, p.kwhP30 - p.kwh30)),
            title: `Consumo caiu ${Math.round(drop)}%`, reason: `${Math.round(p.kwhP30)} kWh na janela anterior contra ${Math.round(p.kwh30)} kWh nos últimos ${c.windowDays} dias.`,
            suggest: "Falar com o cliente; avaliar tarifa do clube onde a margem permite." });
          return;
        }
      }
      // 2) Sumiu: ausente há bem mais que o intervalo típico dele.
      if (p.n >= c.minSessionsGap) {
        const typical = Math.max(c.gapMinDays, c.gapFactor * (p.medianGap || 0));
        if (p.daysSince > typical && p.daysSince <= c.lostAfterDays) {
          const v = p.monthlyValue;
          items.push({ ...base, id: `sumiu-${p.key}`, type: "sumiu", level: v >= c.valueUrgent ? "critico" : v >= c.valueAttention ? "atencao" : "info", monthlyValue: v, kwhAtRisk: p.monthlyKwh,
            title: `Sem recarga há ${p.daysSince} dias`, reason: p.medianGap != null ? `Costumava voltar a cada ${Math.max(1, Math.round(p.medianGap))} dia(s); ${p.n} recargas no histórico.` : `${p.n} recarga(s) no histórico, sem intervalo típico ainda.`,
            suggest: "Mensagem de reativação; conferir se não trocou de cadastro." });
        } else if (p.daysSince > c.lostAfterDays && p.monthlyValue >= c.valueAttention) {
          items.push({ ...base, id: `perdido-${p.key}`, type: "perdido", level: "info", monthlyValue: p.monthlyValue, kwhAtRisk: p.monthlyKwh,
            title: `Parado há ${p.daysSince} dias`, reason: `Era um cliente ${seg}; ${p.n} recargas.`, suggest: "Campanha de retorno, não alerta individual." });
        }
      }
    });
    const order = { critico: 0, atencao: 1, info: 2 };
    return items.sort((a, b) => order[a.level] - order[b.level] || b.monthlyValue - a.monthlyValue);
  }

  function segmentSummary(profiles, asOf, o) {
    const c = opt(o), out = {};
    ["frequente", "regular", "ocasional", "unico"].forEach(id => { out[id] = { id, clients: 0, active30: 0, revenue: 0, kwh: 0, rev30: 0, kwh30: 0, kwhP30: 0, voucherSessions: 0, sessions: 0 }; });
    profiles.forEach(p => {
      const s = out[segmentOf(p, c)];
      s.clients += 1; s.revenue += p.revenue; s.kwh += p.kwh; s.sessions += p.n; s.voucherSessions += p.voucherN;
      if (p.n30 > 0) s.active30 += 1;
      s.rev30 += p.rev30; s.kwh30 += p.kwh30; s.kwhP30 += p.kwhP30;
    });
    const totalRev = profiles.reduce((s, p) => s + p.revenue, 0) || 1;
    return Object.values(out).map(s => ({ ...s, revenueShare: s.revenue / totalRev * 100, pricePaid: s.kwh ? s.revenue / s.kwh : 0, voucherShare: s.sessions ? s.voucherSessions / s.sessions * 100 : 0 }));
  }

  function concentration(profiles, o) {
    const c = opt(o);
    const rev = profiles.filter(p => p.rev30 > 0).map(p => p.rev30).sort((a, b) => b - a);
    const total = rev.reduce((s, v) => s + v, 0);
    const top = rev.slice(0, c.concentrationTop).reduce((s, v) => s + v, 0);
    const pct = total ? top / total * 100 : 0;
    return { top: c.concentrationTop, clients: rev.length, total, topRevenue: top, pct, warn: pct >= c.concentrationWarnPct };
  }

  // Clientes-chave: maiores receitas dos últimos 90 dias, com a leitura de cada um.
  function keyClients(profiles, sessions, asOf, limit, o) {
    const c = opt(o), since = asOf - 90 * DAY, rev = new Map();
    sessions.forEach(s => { if (s.valid && s.t >= since) rev.set(s.key, (rev.get(s.key) || 0) + num(s.revenue)); });
    return profiles.filter(p => rev.has(p.key)).map(p => ({ key: p.key, name: p.name, email: p.email, phone: p.phone, site: p.mainSite, segment: segmentOf(p, c), revenue90: rev.get(p.key),
      kwh30: p.kwh30, kwhP30: p.kwhP30, daysSince: p.daysSince, pricePaid: p.pricePaid, voucherShare: p.voucherShare, sessions: p.n,
      trendPct: p.kwhP30 ? (p.kwh30 / p.kwhP30 - 1) * 100 : null }))
      .sort((a, b) => b.revenue90 - a.revenue90).slice(0, limit || 20);
  }

  // ------------------------------------------------------------------
  // Carregadores: tendência semanal e perfil de carga
  // ------------------------------------------------------------------
  function siteTrend(sessions, asOf, o) {
    const c = opt(o), W = 7 * DAY, bySite = {};
    sessions.forEach(s => { if (s.valid) (bySite[s.site] = bySite[s.site] || []).push(s); });
    return Object.entries(bySite).map(([site, list]) => {
      const first = list.reduce((m, s) => Math.min(m, s.t), Infinity);
      const weeks = Array.from({ length: 8 }, () => ({ kwh: 0, n: 0, clients: new Set() }));
      list.forEach(s => { const age = asOf - s.t; if (age < 0 || age >= 8 * W) return; const w = weeks[7 - Math.floor(age / W)]; w.kwh += num(s.kwh); w.n += 1; w.clients.add(s.key); });
      const cur = weeks.slice(4).reduce((s, w) => s + w.kwh, 0), prev = weeks.slice(0, 4).reduce((s, w) => s + w.kwh, 0);
      const ageDays = (asOf - first) / DAY, mature = ageDays >= c.siteMinAgeDays;
      const changePct = prev > 0 ? (cur / prev - 1) * 100 : null;
      const level = !mature || changePct === null ? "info" : changePct <= -c.siteDropCriticalPct ? "critico" : changePct <= -c.siteDropAttentionPct ? "atencao" : "ok";
      return { site, ageDays: Math.round(ageDays), mature, kwh28: cur, kwhPrev28: prev, changePct, level,
        weekly: weeks.map(w => ({ kwh: r2(w.kwh), sessions: w.n, clients: w.clients.size })) };
    }).sort((a, b) => b.kwh28 - a.kwh28);
  }

  // kWh por hora do dia (média por dia), no horário local fornecido pelo adaptador.
  function loadProfile(sessions, asOf, powerKw, days) {
    const span = days || 56, since = asOf - span * DAY;
    const list = sessions.filter(s => s.valid && s.t >= since && s.t <= asOf);
    const hours = Array(24).fill(0), counts = Array(24).fill(0), dows = Array(7).fill(0);
    list.forEach(s => { hours[s.hour] += num(s.kwh); counts[s.hour] += 1; dows[s.dow] += num(s.kwh); });
    // dias corridos da primeira à última recarga da janela (limitado à janela)
    const idx = list.map(s => dayIndex(s.day));
    const nDays = idx.length ? Math.max(1, Math.min(span, idx.reduce((m, v) => Math.max(m, v), -Infinity) - idx.reduce((m, v) => Math.min(m, v), Infinity) + 1)) : 1;
    const kwhPerDay = hours.map(v => v / nDays);
    const util = powerKw > 0 ? kwhPerDay.map(v => v / powerKw) : kwhPerDay.map(() => 0);
    const total = kwhPerDay.reduce((s, v) => s + v, 0);
    return { days: nDays, kwhPerDay, sessionsPerDay: counts.map(v => v / nDays), util, peakUtil: Math.max(...util), avgUtil: powerKw > 0 ? total / (powerKw * 24) : 0,
      totalPerDay: total, kwhByDow: dows.map(v => v / Math.max(1, nDays / 7)) };
  }
  const kwhInHours = (profile, hours) => hours.reduce((s, h) => s + (profile.kwhPerDay[h] || 0), 0);

  // ------------------------------------------------------------------
  // Preço: escada, preço de lista, eventos de reajuste
  // ------------------------------------------------------------------
  function priceLadder(sessions, o) {
    const minN = (o && o.minSessions) || 5, tiers = new Map();
    sessions.forEach(s => {
      if (!s.valid || num(s.kwh) < 3) return;
      const price = Math.round(num(s.revenue) / num(s.kwh) * 100) / 100;
      let t = tiers.get(price);
      if (!t) { t = { price, n: 0, kwh: 0, voucherN: 0, vouchers: {}, first: s.day, last: s.day }; tiers.set(price, t); }
      t.n += 1; t.kwh += num(s.kwh);
      if (s.voucher) { t.voucherN += 1; t.vouchers[s.voucher] = (t.vouchers[s.voucher] || 0) + 1; }
      if (s.day < t.first) t.first = s.day;
      if (s.day > t.last) t.last = s.day;
    });
    return [...tiers.values()].filter(t => t.n >= minN).sort((a, b) => b.n - a.n);
  }

  // Preço de lista = moda do preço por kWh das recargas SEM cupom nos últimos 60 dias.
  function listPrice(sessions, asOf) {
    const counts = new Map();
    sessions.forEach(s => {
      if (!s.valid || s.voucher || num(s.kwh) < 3 || asOf - s.t > 60 * DAY) return;
      const p = Math.round(num(s.revenue) / num(s.kwh) * 100) / 100;
      counts.set(p, (counts.get(p) || 0) + 1);
    });
    return [...counts.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] || 0;
  }

  // Detecta reajustes de lista por carregador. Usa só recargas sem cupom e 3+ kWh e olha o preço
  // por kWh: quando a mediana das N recargas seguintes difere ≥ 4,5% da das N anteriores (e a
  // maioria de cada lado fica perto da própria mediana), acha o melhor ponto de corte de dois
  // níveis na janela. Tolera ruído real (promoções sem cupom, taxa de ociosidade, arredondamento).
  // Mede os kWh/semana antes e depois e a sensibilidade implícita.
  function priceEvents(sessions, asOf, o) {
    const N = (o && o.run) || 6, bySite = {}, events = [];
    const mean = a => a.reduce((s, v) => s + v, 0) / a.length;
    const share = (arr, m) => arr.filter(v => Math.abs(v - m) <= 0.05 * m).length / arr.length;
    sessions.forEach(s => { if (s.valid) (bySite[s.site] = bySite[s.site] || []).push(s); });
    Object.entries(bySite).forEach(([site, all]) => {
      all.sort((a, b) => a.t - b.t);
      const list = all.filter(s => !s.voucher && num(s.kwh) >= 3).map(s => ({ t: s.t, day: s.day, p: num(s.revenue) / num(s.kwh) }));
      const firstT = all[0].t;
      let lastEvent = -Infinity, i = N;
      while (i + N <= list.length) {
        const before = list.slice(i - N, i).map(x => x.p), after = list.slice(i, i + N).map(x => x.p);
        const mb = median(before), ma = median(after);
        if (Math.abs(ma - mb) / mb < 0.045 || share(before, mb) < 0.6 || share(after, ma) < 0.6) { i += 1; continue; }
        const win = list.slice(i - N, i + N).map(x => x.p);
        let best = null;
        for (let k = 3; k <= win.length - 3; k++) {
          const L = win.slice(0, k), R = win.slice(k), ml = mean(L), mr = mean(R);
          const sse = L.reduce((s, v) => s + (v - ml) ** 2, 0) + R.reduce((s, v) => s + (v - mr) ** 2, 0);
          if (!best || sse < best.sse) best = { k, sse };
        }
        const idx = i - N + best.k, t0 = list[idx].t;
        i = idx + N;
        if (t0 - lastEvent < 14 * DAY) continue;
        lastEvent = t0;
        const p0 = median(win.slice(0, best.k)), p1 = median(win.slice(best.k));
        const sum = (from, to) => all.reduce((s, x) => x.t >= from && x.t < to ? s + num(x.kwh) : s, 0);
        const bDays = Math.min(42, (t0 - firstT) / DAY), aDays = Math.min(42, (asOf - t0) / DAY);
        const enough = bDays >= 21 && aDays >= 21;
        const rateB = bDays > 0 ? sum(t0 - bDays * DAY, t0) / (bDays / 7) : 0, rateA = aDays > 0 ? sum(t0, t0 + aDays * DAY) / (aDays / 7) : 0;
        const ageDays = (t0 - firstT) / DAY;
        const lowVolume = enough && Math.min(rateB, rateA) < 60; // ~3 recargas/semana: o acaso pesa mais que o preço
        events.push({ site, date: list[idx].day, priceFrom: r2(p0), priceTo: r2(p1), pricePct: (p1 / p0 - 1) * 100,
          kwhWeekBefore: rateB, kwhWeekAfter: rateA, volumePct: rateB > 0 ? (rateA / rateB - 1) * 100 : null, daysBefore: Math.round(bDays), daysAfter: Math.round(aDays),
          elasticity: enough && rateB > 0 && rateA > 0 ? Math.log(rateA / rateB) / Math.log(p1 / p0) : null,
          confidence: !enough ? "insuficiente" : ageDays < 56 || lowVolume ? "baixa" : "media",
          note: !enough ? "Menos de 3 semanas de dados de um dos lados." : ageDays < 56 ? "Carregador novo: a curva de lançamento se mistura com o efeito do preço."
            : lowVolume ? "Volume pequeno (menos de 60 kWh por semana): a variação ao acaso esconde o efeito do preço." : "" });
      }
    });
    return events.sort((a, b) => b.date.localeCompare(a.date));
  }

  // ------------------------------------------------------------------
  // Margem e cenários
  // ------------------------------------------------------------------
  // site: { kwh, price, energyPerKwh, pctCost (0-1: área+plataforma+gestão+imposto), fixedMonth, listNow }
  const margin = (site, price) => price * (1 - num(site.pctCost)) - num(site.energyPerKwh);

  function breakeven(site) {
    const keep = 1 - num(site.pctCost);
    if (keep <= 0) return { priceVariable: null, priceFull: null };
    const fixedPerKwh = site.kwh > 0 ? num(site.fixedMonth) / site.kwh : 0;
    return { priceVariable: num(site.energyPerKwh) / keep, priceFull: (num(site.energyPerKwh) + fixedPerKwh) / keep };
  }

  // Preço de lista novo e sensibilidade do volume ao preço (elasticidade, negativa).
  function scenario(site, newList, elasticity) {
    const listNow = num(site.listNow) || num(site.price);
    const ratio = listNow > 0 ? newList / listNow : 1;
    const price = site.price * ratio;
    const volMult = Math.pow(ratio, elasticity);
    const kwh = site.kwh * volMult;
    const m = margin(site, price);
    const res = kwh * m - num(site.fixedMonth);
    const m0 = margin(site, site.price), res0 = site.kwh * m0 - num(site.fixedMonth);
    return { list: newList, price, kwh, volumePct: (volMult - 1) * 100, marginPerKwh: m, revenue: kwh * price, result: res, resultNow: res0, delta: res - res0,
      // volume (múltiplo do atual) para manter o resultado de hoje; null se a margem por kWh não é positiva
      volumeNeeded: m > 0 && site.kwh > 0 ? (res0 + num(site.fixedMonth)) / (m * site.kwh) : null };
  }
  function sweep(site, lists, elasticities) {
    return lists.map(l => ({ list: l, byElasticity: Object.fromEntries(elasticities.map(e => [e, scenario(site, l, e)])), needed: scenario(site, l, -1).volumeNeeded }));
  }

  // Desconto para um segmento (clientes frequentes, janela fora do pico...).
  // baseKwh: kWh/mês do segmento hoje; extraKwhPct: volume novo atraído; retainedKwh: kWh que sairiam e ficam.
  function segmentScenario(site, { baseKwh, priceNow, priceNew, extraKwhPct = 0, retainedKwh = 0 }) {
    const m0 = margin(site, priceNow), m1 = margin(site, priceNew);
    const now = baseKwh * m0;
    const after = (baseKwh + retainedKwh) * m1 + (baseKwh * extraKwhPct / 100) * m1;
    // volume extra (kWh/mês) que paga o desconto: (base+ret+extra)*m1 = now
    const extraNeeded = m1 > 0 ? Math.max(0, now / m1 - baseKwh - retainedKwh) : null;
    return { marginNow: m0, marginNew: m1, resultNow: now, resultAfter: after, delta: after - now, extraKwhNeeded: extraNeeded,
      extraNeededPct: extraNeeded !== null && baseKwh > 0 ? extraNeeded / baseKwh * 100 : null };
  }

  // ------------------------------------------------------------------
  // Comparação de períodos (ex.: julho da JK × setembro da JK, ou JK × RK no mesmo mês)
  // ------------------------------------------------------------------
  // a, b: { from: "AAAA-MM-DD", to: "AAAA-MM-DD", match: s => bool } — match escolhe as recargas
  // (carregador, local, rede). Só recargas válidas contam; `sessions` é o histórico inteiro, que
  // serve para separar cliente novo (primeira recarga da vida na UBY) de cliente que voltou.
  // sameDays: corta os dois períodos no mesmo número de dias (mês em andamento × mês fechado).
  const addDays = (day, n) => new Date(Date.parse(`${day}T00:00:00Z`) + n * DAY).toISOString().slice(0, 10);
  // Regra única das telas (usuário, 10/12/2026): faturamento e energia = soma de TODAS as linhas;
  // recargas e clientes = só as recargas válidas (s.exec = isExecutedCharge, cortesia inclusa);
  // ticket = faturamento ÷ recargas. Sem s.exec (dados antigos), vale s.valid.
  function comparePeriods(sessions, a, b, o) {
    const sameDays = !!(o && o.sameDays);
    const isExec = s => (s.exec === undefined ? !!s.valid : !!s.exec);
    const valid = sessions.filter(s => s.day);
    const lastDay = valid.reduce((m, s) => (s.day > m ? s.day : m), "");
    const firstEver = new Map();
    valid.forEach(s => { if (isExec(s) && s.key && !(firstEver.get(s.key) <= s.day)) firstEver.set(s.key, s.day); });
    // Dias que já passaram de cada período (um período no futuro ou em andamento para na última recarga importada).
    const span = p => { const end = p.to < lastDay ? p.to : lastDay; return Math.max(0, dayIndex(end) - dayIndex(p.from) + 1); };
    const full = p => Math.max(0, dayIndex(p.to) - dayIndex(p.from) + 1);
    const daysA = span(a), daysB = span(b);
    const cut = sameDays ? Math.min(daysA, daysB) : null;
    const cutTo = (p, days) => ({ ...p, days, toUsed: days > 0 ? addDays(p.from, days - 1) : p.from, partial: days < full(p) });
    const wa = cutTo(a, cut ?? daysA), wb = cutTo(b, cut ?? daysB);
    // Dia de hoje ainda em andamento: com "mesmos dias", o último dia dos dois lados para no mesmo
    // horário da última recarga importada (senão hoje às 8h30 é comparado com o dia inteiro do outro mês).
    const nowD = new Date(o && o.now ? o.now : Date.now()), pad2 = n => String(n).padStart(2, "0");
    const today = `${nowD.getFullYear()}-${pad2(nowD.getMonth() + 1)}-${pad2(nowD.getDate())}`;
    const minuteOf = t => { const d = new Date(t); return d.getHours() * 60 + d.getMinutes(); };
    // Corte = "agora" (o.now = relógio limitado à última importação, o mesmo das outras telas);
    // sem o.now, o horário da última recarga importada de hoje.
    // Com o.now o corte é ao milissegundo (início < agora), igual a comparisonWindow no motor.
    let cutMinute = null, cutMs = null;
    const msOfDay = t => { const d = new Date(t); return t - new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime(); };
    if (sameDays && lastDay === today && (wa.toUsed === lastDay || wb.toUsed === lastDay)) {
      const lastT = valid.reduce((m, s) => (s.day === lastDay && num(s.t) > m ? num(s.t) : m), 0);
      if (o && o.now) { cutMinute = minuteOf(nowD.getTime()); cutMs = msOfDay(nowD.getTime()); }
      else if (lastT) cutMinute = minuteOf(lastT);
    }
    const inTime = (s, w) => cutMinute === null || s.day !== w.toUsed || !s.t
      || (cutMs !== null ? msOfDay(num(s.t)) < cutMs : minuteOf(s.t) <= cutMinute);
    const pick = w => valid.filter(s => s.day >= w.from && s.day <= w.toUsed && w.days > 0 && w.match(s) && inTime(s, w));

    function summarize(w, list) {
      const clients = new Map(), sites = new Map(), daily = Array(w.days).fill(0), activeDays = new Set();
      let revenue = 0, kwh = 0, n = 0;
      const allClients = new Map();
      list.forEach(s => {
        const ok = isExec(s);
        revenue += num(s.revenue); kwh += num(s.kwh); if (ok) { n += 1; activeDays.add(s.day); }
        const i = dayIndex(s.day) - dayIndex(w.from);
        if (i >= 0 && i < daily.length) daily[i] += num(s.revenue);
        if (s.key) {
          let c = allClients.get(s.key);
          if (!c) { c = { key: s.key, name: s.name, phone: s.phone, n: 0, kwh: 0, revenue: 0, sites: {} }; allClients.set(s.key, c); }
          c.kwh += num(s.kwh); c.revenue += num(s.revenue);
          if (ok) { c.n += 1; c.sites[s.site] = (c.sites[s.site] || 0) + 1; }
        }
        let st = sites.get(s.ref || s.site);
        if (!st) { st = { ref: s.ref || s.site, site: s.site, sessions: 0, kwh: 0, revenue: 0, clients: new Set() }; sites.set(st.ref, st); }
        st.kwh += num(s.kwh); st.revenue += num(s.revenue); if (ok) { st.sessions += 1; if (s.key) st.clients.add(s.key); }
      });
      // Cliente = quem teve ao menos uma recarga válida no período (R$ dele inclui todas as linhas).
      allClients.forEach((c, k) => { if (c.n > 0) clients.set(k, c); });
      const days = Math.max(1, w.days);
      const newClients = [...clients.keys()].filter(k => firstEver.get(k) >= w.from).length;
      let acc = 0;
      return {
        from: w.from, to: w.to, toUsed: w.toUsed, days: w.days, partial: w.partial,
        totals: { revenue: r2(revenue), kwh: r2(kwh), sessions: n, clients: clients.size, newClients, activeDays: activeDays.size,
          ticket: n ? revenue / n : 0, pricePerKwh: kwh ? revenue / kwh : 0, kwhPerSession: n ? kwh / n : 0,
          revenuePerDay: revenue / days, kwhPerDay: kwh / days, sessionsPerDay: n / days, sessionsPerClient: clients.size ? n / clients.size : 0 },
        cumulative: daily.map(v => r2(acc += v)),
        clients, sites: [...sites.values()].map(x => ({ ...x, clients: x.clients.size }))
      };
    }
    const A = summarize(wa, pick(wa)), B = summarize(wb, pick(wb));

    const pct = (x, y) => (x ? (y / x - 1) * 100 : null);
    const deltas = Object.fromEntries(Object.keys(A.totals).map(k => [k, { a: A.totals[k], b: B.totals[k], diff: B.totals[k] - A.totals[k], pct: pct(A.totals[k], B.totals[k]) }]));

    // Por carregador: soma A e B pela mesma referência.
    const siteMap = new Map();
    [["a", A], ["b", B]].forEach(([side, P]) => P.sites.forEach(x => {
      const row = siteMap.get(x.ref) || { ref: x.ref, site: x.site, a: { sessions: 0, kwh: 0, revenue: 0, clients: 0 }, b: { sessions: 0, kwh: 0, revenue: 0, clients: 0 } };
      row[side] = { sessions: x.sessions, kwh: r2(x.kwh), revenue: r2(x.revenue), clients: x.clients };
      siteMap.set(x.ref, row);
    }));
    const bySite = [...siteMap.values()].map(r => ({ ...r, revenuePct: pct(r.a.revenue, r.b.revenue), kwhPct: pct(r.a.kwh, r.b.kwh) }))
      .sort((x, y) => (y.b.revenue + y.a.revenue) - (x.b.revenue + x.a.revenue));

    // Movimento de clientes de A para B.
    const ca = A.clients, cb = B.clients, moves = { kept: [], lost: [], returned: [], fresh: [] };
    const row = (k, x, y) => {
      const ref = y || x;
      const site = Object.entries(ref.sites).sort((p, q) => q[1] - p[1])[0]?.[0] || "";
      return { key: k, name: ref.name || "", phone: ref.phone || "", site, aRevenue: r2(x?.revenue || 0), bRevenue: r2(y?.revenue || 0), aKwh: r2(x?.kwh || 0), bKwh: r2(y?.kwh || 0),
        aSessions: x?.n || 0, bSessions: y?.n || 0, diff: r2((y?.revenue || 0) - (x?.revenue || 0)) };
    };
    ca.forEach((x, k) => (cb.has(k) ? moves.kept : moves.lost).push(row(k, x, cb.get(k))));
    cb.forEach((y, k) => { if (!ca.has(k)) (firstEver.get(k) >= wb.from ? moves.fresh : moves.returned).push(row(k, null, y)); });
    const sumOf = (list, f) => r2(list.reduce((s, c) => s + c[f], 0));
    const group = list => ({ count: list.length, aRevenue: sumOf(list, "aRevenue"), bRevenue: sumOf(list, "bRevenue"), diff: sumOf(list, "diff") });
    const byDiff = list => list.slice().sort((x, y) => y.diff - x.diff);

    const strip = P => { const { clients, sites, ...rest } = P; return rest; };
    return {
      lastDay, sameDays, cutTime: cutMinute === null ? null : `${pad2(Math.floor(cutMinute / 60))}:${pad2(cutMinute % 60)}`, a: strip(A), b: strip(B), deltas, bySite,
      clients: {
        kept: group(moves.kept), lost: group(moves.lost), returned: group(moves.returned), fresh: group(moves.fresh),
        // Ponte do faturamento: B = A + mantidos (diferença) − perdidos + voltaram + novos.
        bridge: { a: A.totals.revenue, kept: sumOf(moves.kept, "diff"), lost: -sumOf(moves.lost, "aRevenue"), returned: sumOf(moves.returned, "bRevenue"), fresh: sumOf(moves.fresh, "bRevenue"), b: B.totals.revenue },
        gainers: byDiff(moves.kept.concat(moves.returned, moves.fresh)).filter(c => c.diff > 0).slice(0, 15),
        losers: byDiff(moves.kept.concat(moves.lost)).reverse().filter(c => c.diff < 0).slice(0, 15),
        lostList: moves.lost.sort((x, y) => y.aRevenue - x.aRevenue), freshList: moves.fresh.sort((x, y) => y.bRevenue - x.bRevenue)
      }
    };
  }

  // ------------------------------------------------------------------
  // Evolução e gestão da base (aba Inteligência de Clientes)
  //   months:   por mês, quem ficou (retidos), quem voltou depois de um mês fora
  //             (reativados), quem chegou (novos) e quem estava no mês anterior e não
  //             voltou (perdidos). Mais receita e recargas por cliente ativo.
  //   weeks:    últimas N janelas de 7 dias até a última recarga (clientes, novos, R$).
  //   status:   situação da base hoje pela última recarga (ativo, esfriando, em risco, perdido).
  //   frequency: faixas de recargas no histórico × receita (onde está o dinheiro).
  //   firstReturn: dias entre a 1ª e a 2ª recarga (só clientes com 30+ dias de casa).
  //   pareto:   % da receita dos últimos 90 dias nas mãos de x% dos clientes.
  //   sites:    clientes de cada carregador nos últimos 30 dias (novos × recorrentes).
  // ------------------------------------------------------------------
  // Situação: teto fixo por dias sem recarga (vale para quem tem 1 ou 2 recargas) e, para
  // quem já tem ritmo (3+ dias com recarga), prazos proporcionais ao intervalo típico dele
  // (mediana): quem voltava a cada 2 dias e some há 13 já não está "ativo". O prazo relativo
  // só encurta, nunca alonga o teto fixo. Esfriando termina onde o alerta "sumiu" dispara.
  const STATUS = [["ativo", "Ativo", 0, 30], ["esfriando", "Esfriando", 31, 60], ["risco", "Em risco", 61, 90], ["perdido", "Perdido", 91, Infinity]];
  const STATUS_PACE = { minDays: 3, ativo: [2, 7], esfriando: [3, 10], risco: [8, 30] };   // [× intervalo, mínimo de dias]
  function statusLimits(gap, nDays) {
    const fixed = { ativo: 30, esfriando: 60, risco: 90 };
    if (!(gap > 0) || nDays < STATUS_PACE.minDays) return fixed;
    const lim = {};
    ["ativo", "esfriando", "risco"].forEach(k => { const [f, m] = STATUS_PACE[k]; lim[k] = Math.min(fixed[k], Math.max(m, Math.ceil(f * gap))); });
    return lim;
  }
  function statusFor(daysSince, gap, nDays) {
    const lim = statusLimits(gap, nDays);
    return daysSince <= lim.ativo ? "ativo" : daysSince <= lim.esfriando ? "esfriando" : daysSince <= lim.risco ? "risco" : "perdido";
  }
  const FREQ = [["1", "1 recarga", 1, 1], ["2-3", "2 a 3", 2, 3], ["4-9", "4 a 9", 4, 9], ["10+", "10 ou mais", 10, Infinity]];
  const RETURN = [["7", "até 7 dias", 0, 7], ["15", "8 a 15", 8, 15], ["30", "16 a 30", 16, 30], ["60", "31 a 60", 31, 60], ["60+", "mais de 60", 61, Infinity]];

  // Filtros (o): site (só um carregador), from/to ("AAAA-MM-DD") ou lastDays (últimos N dias
  // até a última recarga). O histórico ANTES do período continua valendo para saber quem é
  // novo, quem voltou e há quanto tempo cada cliente não aparece.
  function clientTrends(sessions, o) {
    const c = Object.assign({ weeks: 16, maturityDays: 30, site: "", from: "", to: "", lastDays: 0 }, o || {});
    const allValid = sessions.filter(s => s.valid && s.key && s.day);
    const sitesAll = [...new Set(allValid.map(s => s.site).filter(Boolean))].sort((x, y) => x.localeCompare(y, "pt-BR"));
    const empty = { asOf: 0, range: { from: "", to: "", site: c.site, days: 0, filtered: false }, sitesAll, months: [], weeks: [], status: [], frequency: [],
      firstReturn: { buckets: [], never: 0, mature: 0, returned: 0, medianDays: null, returnPct: 0 }, pareto: { points: [], top20: 0, clients: 0, total: 0 }, sites: [], sitesWindow: "", clients: [], periodTotals: { clients: 0, sessions: 0, revenue: 0, kwh: 0, fresh: 0 } };
    if (!allValid.length) return empty;
    const pad = n => String(n).padStart(2, "0");
    const dayStr = t => { const d = new Date(t); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`; };
    const lastAllT = allValid.reduce((t, s) => Math.max(t, s.t), 0);
    const to = /^\d{4}-\d{2}-\d{2}$/.test(c.to) ? c.to : dayStr(lastAllT);
    let from = /^\d{4}-\d{2}-\d{2}$/.test(c.from) ? c.from : "";
    if (!from && c.lastDays > 0) from = dayStr(Date.parse(`${to}T12:00:00`) - (c.lastDays - 1) * DAY);
    const byPlace = allValid.filter(s => s.day <= to && (!c.site || s.site === c.site));
    const valid = byPlace;                                   // histórico até o fim do período
    if (!valid.length) return { ...empty, range: { from, to, site: c.site, days: 0, filtered: true } };
    const inP = s => !from || s.day >= from;
    const period = valid.filter(inP);
    const asOf = valid.reduce((t, s) => Math.max(t, s.t), 0);
    const sorted = valid.slice().sort((a, b) => a.t - b.t);
    const firstDay = sorted[0].day, fromEff = from || firstDay;
    const periodDays = Math.max(1, dayIndex(to) - dayIndex(fromEff) + 1);

    const cli = new Map();
    sorted.forEach(s => {
      let p = cli.get(s.key);
      if (!p) { p = { key: s.key, name: s.name || "", email: s.email || "", phone: s.phone || "", first: s.t, firstDay: s.day, last: s.t, n: 0, revenue: 0, kwh: 0,
        nP: 0, revP: 0, kwhP: 0, days: [], firstSite: {}, siteN: {} }; cli.set(s.key, p); }
      p.n += 1; p.revenue += num(s.revenue); p.kwh += num(s.kwh); p.last = s.t;
      if (inP(s)) { p.nP += 1; p.revP += num(s.revenue); p.kwhP += num(s.kwh); }
      if (!p.name && s.name) p.name = s.name;
      if (!p.email && s.email) p.email = s.email;
      if (!p.phone && s.phone) p.phone = s.phone;
      if (p.days[p.days.length - 1] !== s.day) p.days.push(s.day);
      if (p.firstSite[s.site] === undefined) p.firstSite[s.site] = s.t;
      p.siteN[s.site] = (p.siteN[s.site] || 0) + 1;
    });
    const all = [...cli.values()];
    const gapOf = p => median(p.days.slice(1).map((d, i) => dayIndex(d) - dayIndex(p.days[i])));
    all.forEach(p => { p.medianGap = gapOf(p); p.status = statusFor(Math.floor((asOf - p.last) / DAY), p.medianGap, p.days.length); });
    const statusOf = p => p.status;

    // ---- meses: calcula em todo o histórico, mostra só os do período ----
    const mkOf = d => d.slice(0, 7);
    const lastDay = sorted[sorted.length - 1].day, lastMk = mkOf(lastDay);
    const mks = [];
    for (let [y, m] = mkOf(firstDay).split("-").map(Number); ; ) {
      const k = `${y}-${pad(m)}`; mks.push(k);
      if (k >= lastMk || mks.length > 240) break;
      m += 1; if (m > 12) { m = 1; y += 1; }
    }
    const mAgg = new Map(mks.map(k => [k, { key: k, active: new Set(), revenue: 0, sessions: 0, kwh: 0 }]));
    valid.forEach(s => { const m = mAgg.get(mkOf(s.day)); m.active.add(s.key); m.revenue += num(s.revenue); m.sessions += 1; m.kwh += num(s.kwh); });
    const firstMonth = new Map(all.map(p => [p.key, mkOf(p.firstDay)]));
    const daysInMonth = k => { const [y, m] = k.split("-").map(Number); return new Date(Date.UTC(y, m, 0)).getUTCDate(); };
    const months = mks.map((k, i) => {
      const m = mAgg.get(k), prev = i ? mAgg.get(mks[i - 1]).active : new Set();
      let fresh = 0, retained = 0, reactivated = 0, lost = 0;
      m.active.forEach(key => { if (firstMonth.get(key) === k) fresh += 1; else if (prev.has(key)) retained += 1; else reactivated += 1; });
      prev.forEach(key => { if (!m.active.has(key)) lost += 1; });
      const active = m.active.size;
      return { key: k, active, fresh, retained, reactivated, lost, revenue: r2(m.revenue), sessions: m.sessions, kwh: r2(m.kwh),
        perClient: active ? r2(m.revenue / active) : 0, sessionsPerClient: active ? Math.round(m.sessions / active * 100) / 100 : 0,
        retentionPct: prev.size ? (prev.size - lost) / prev.size * 100 : null,
        partial: (k === lastMk && Number(lastDay.slice(8, 10)) < daysInMonth(k)) || (!!from && k === mkOf(from) && from.slice(8, 10) !== "01") };
    }).filter(m => m.key >= mkOf(fromEff));

    // ---- semanas: janelas de 7 dias terminando na última recarga do período ----
    const nWeeks = from ? Math.max(4, Math.min(c.weeks * 2, Math.ceil(periodDays / 7))) : c.weeks;
    const weeks = [];
    for (let i = nWeeks - 1; i >= 0; i--) {
      const end = asOf - i * 7 * DAY, start = end - 7 * DAY;
      const inWin = valid.filter(s => s.t > start && s.t <= end);
      const act = new Set(inWin.map(s => s.key));
      let fresh = 0; act.forEach(k => { const f = cli.get(k).first; if (f > start && f <= end) fresh += 1; });
      weeks.push({ end, active: act.size, fresh, returning: act.size - fresh, revenue: r2(inWin.reduce((t, s) => t + num(s.revenue), 0)), sessions: inWin.length });
    }

    // ---- situação da base no fim do período (todos os clientes conhecidos até ali) ----
    const status = STATUS.map(([id, label, a, b]) => {
      const list = all.filter(p => statusOf(p) === id);
      const rec = list.filter(p => p.n >= 2);
      return { id, label, from: a, to: Number.isFinite(b) ? b : null, clients: list.length, recurring: rec.length, single: list.length - rec.length, revenue: r2(list.reduce((t, p) => t + p.revenue, 0)) };
    });

    // ---- frequência × receita (recargas e receita DENTRO do período) ----
    const act = all.filter(p => p.nP > 0);
    const totalRev = act.reduce((t, p) => t + p.revP, 0) || 1;
    const frequency = FREQ.map(([id, label, a, b]) => {
      const list = act.filter(p => p.nP >= a && p.nP <= b), rev = list.reduce((t, p) => t + p.revP, 0);
      return { id, label, clients: list.length, clientsPct: act.length ? list.length / act.length * 100 : 0, revenue: r2(rev), revenuePct: rev / totalRev * 100 };
    });

    // ---- tempo até a 2ª recarga: clientes que ENTRARAM no período, com 30+ dias de casa ----
    const mature = all.filter(p => p.firstDay >= fromEff && asOf - p.first >= c.maturityDays * DAY);
    const gaps = mature.filter(p => p.days.length >= 2).map(p => dayIndex(p.days[1]) - dayIndex(p.days[0]));
    const firstReturn = { mature: mature.length, returned: gaps.length, never: mature.length - gaps.length, medianDays: median(gaps),
      returnPct: mature.length ? gaps.length / mature.length * 100 : 0,
      buckets: RETURN.map(([id, label, a, b]) => ({ id, label, clients: gaps.filter(g => g >= a && g <= b).length })) };

    // ---- concentração: receita do período (sem período: últimos 90 dias) ----
    const inConc = s => from ? inP(s) : asOf - s.t < 90 * DAY;
    const revC = new Map();
    valid.forEach(s => { if (inConc(s)) revC.set(s.key, (revC.get(s.key) || 0) + num(s.revenue)); });
    const rc = [...revC.values()].filter(v => v > 0).sort((a, b) => b - a), totC = rc.reduce((t, v) => t + v, 0);
    const shareTop = pct => { const n = Math.max(1, Math.round(rc.length * pct / 100)); return totC ? rc.slice(0, n).reduce((t, v) => t + v, 0) / totC * 100 : 0; };
    const pareto = { clients: rc.length, total: r2(totC), top20: shareTop(20), points: [0, 5, 10, 20, 30, 40, 50, 60, 70, 80, 90, 100].map(x => ({ x, y: x ? shareTop(x) : 0 })) };

    // ---- por carregador: período (sem período: últimos 30 dias). Ignora o filtro de
    // carregador para dar a comparação; quem é "novo" usa o histórico de cada carregador.
    const anyPlace = allValid.filter(s => s.day <= to);
    const asOfAll = anyPlace.reduce((t, s) => Math.max(t, s.t), 0);
    const inSiteWin = s => from ? s.day >= from : asOfAll - s.t < 30 * DAY;
    const firstAt = new Map();
    anyPlace.forEach(s => { const k = `${s.key}|${s.site}`; if (!firstAt.has(k) || s.t < firstAt.get(k)) firstAt.set(k, s.t); });
    const siteMap = new Map();
    anyPlace.forEach(s => {
      if (!inSiteWin(s)) return;
      const x = siteMap.get(s.site) || siteMap.set(s.site, { site: s.site, clients: new Set(), revenue: 0, sessions: 0, kwh: 0 }).get(s.site);
      x.clients.add(s.key); x.revenue += num(s.revenue); x.sessions += 1; x.kwh += num(s.kwh);
    });
    const sites = [...siteMap.values()].map(x => {
      let fresh = 0; x.clients.forEach(k => { const f = firstAt.get(`${k}|${x.site}`); if (from ? dayStr(f) >= from : asOfAll - f < 30 * DAY) fresh += 1; });
      return { site: x.site, clients: x.clients.size, fresh, recurring: x.clients.size - fresh, revenue: r2(x.revenue), sessions: x.sessions, kwh: r2(x.kwh), perClient: x.clients.size ? r2(x.revenue / x.clients.size) : 0 };
    }).sort((a, b) => b.clients - a.clients);

    // ---- lista de clientes (controle) ----
    const clients = all.map(p => ({ key: p.key, name: p.name, email: p.email, phone: p.phone, status: statusOf(p), daysSince: Math.floor((asOf - p.last) / DAY),
      first: p.first, last: p.last, isNew: p.firstDay >= fromEff && !!from, n: p.n, revenue: r2(p.revenue), kwh: r2(p.kwh), nP: p.nP, revP: r2(p.revP), kwhP: r2(p.kwhP),
      ticket: p.n ? r2(p.revenue / p.n) : 0, mainSite: Object.entries(p.siteN).sort((x, y) => y[1] - x[1])[0]?.[0] || "", sites: Object.keys(p.siteN).length,
      medianGap: p.medianGap, paced: p.medianGap > 0 && p.days.length >= STATUS_PACE.minDays }))
      .sort((x, y) => y.revP - x.revP || y.revenue - x.revenue);

    const periodTotals = { clients: act.length, sessions: period.length, revenue: r2(period.reduce((t, s) => t + num(s.revenue), 0)), kwh: r2(period.reduce((t, s) => t + num(s.kwh), 0)),
      fresh: all.filter(p => p.firstDay >= fromEff).length };
    return { asOf, range: { from: fromEff, to, site: c.site, days: periodDays, filtered: !!(from || c.to || c.site) }, sitesAll, months, weeks, status, frequency, firstReturn, pareto,
      sites, sitesWindow: from ? "period" : "30d", clients, periodTotals };
  }

  // ------------------------------------------------------------------
  // Clientes novos (aba "Clientes novos"). Duas entradas diferentes, sempre por carregador:
  //  - novo na rede: a 1ª recarga válida em qualquer carregador UBY caiu no período;
  //  - chegou de outro carregador: já usava a rede e, num dia posterior, fez a 1ª recarga
  //    NESTE carregador dentro do período. Com 2 carregadores "nesta estação" dizia onde;
  //    com vários, cada carregador conta à parte e a linha diz de onde o cliente veio.
  // Acompanhamento da 2ª recarga dos novos na rede, contado até a última recarga importada
  // (asOf), mesmo quando o período é antigo: voltou · aguardando (até waitDays) · chamar
  // (até coolDays sem voltar: é a hora do contato) · esfriou (passou disso).
  // Prazo mais longo para quem só usa carregadores de um local com público variado
  // (slowSites, pelo nome do carregador). Usuário (19/12/2026): "os clientes que forem só do
  // Aurora esse prazo pode ser maior, porque lá temos mais clientes variados que não são
  // ubers e não vão precisar carregar sempre". Quem também usa outro carregador segue o padrão.
  // ------------------------------------------------------------------
  const NEW_SLOW_SITES = [{ match: "aurora", label: "Aurora", waitDays: 30, coolDays: 90 }];
  const NEW_STAGES = [["chamar", "Chamar"], ["aguardando", "Aguardando 2ª"], ["voltou", "Voltou"], ["esfriou", "Esfriou"]];
  function newClients(sessions, o) {
    const c = Object.assign({ site: "", from: "", to: "", lastDays: 0, waitDays: 14, coolDays: 45, slowSites: NEW_SLOW_SITES }, o || {});
    const slowRule = sites => (c.slowSites || []).find(r => sites.length && sites.every(x => String(x || "").toLowerCase().includes(String(r.match).toLowerCase())));
    const all = sessions.filter(s => s.valid && s.key && s.day).sort((a, b) => a.t - b.t);
    const sitesAll = [...new Set(all.map(s => s.site).filter(Boolean))].sort((x, y) => x.localeCompare(y, "pt-BR"));
    const zero = { network: 0, returned: 0, aguardando: 0, chamar: 0, esfriou: 0, mature: 0, returnPct: 0, arrivals: 0, arrivalClients: 0, revenue: 0, firstRevenue: 0, kwh: 0 };
    if (!all.length) return { asOf: 0, range: { from: "", to: "", days: 0, site: c.site, filtered: false }, sitesAll, stages: NEW_STAGES, settings: { waitDays: c.waitDays, coolDays: c.coolDays, slowSites: c.slowSites || [] }, totals: zero, bySite: [], network: [], arrivals: [] };
    const pad = n => String(n).padStart(2, "0");
    const dayStr = t => { const d = new Date(t); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`; };
    const asOf = all[all.length - 1].t, asOfDay = all[all.length - 1].day;
    const isDay = v => /^\d{4}-\d{2}-\d{2}$/.test(v);
    const to = isDay(c.to) ? c.to : asOfDay;
    let from = isDay(c.from) ? c.from : "";
    if (!from && c.lastDays > 0) from = dayStr(Date.parse(`${to}T12:00:00`) - (c.lastDays - 1) * DAY);
    const fromEff = from || all[0].day;
    const inP = d => d >= fromEff && d <= to;

    const cli = new Map();
    all.forEach(s => {
      let p = cli.get(s.key);
      if (!p) { p = { key: s.key, name: s.name || "", email: s.email || "", phone: s.phone || "", first: s.t, firstDay: s.day, firstSite: s.site, firstKwh: 0, firstRevenue: 0,
        n: 0, revenue: 0, kwh: 0, last: s.t, days: [], sites: new Map() }; cli.set(s.key, p); }
      if (s.day === p.firstDay && s.site === p.firstSite) { p.firstKwh += num(s.kwh); p.firstRevenue += num(s.revenue); }
      p.n += 1; p.revenue += num(s.revenue); p.kwh += num(s.kwh); p.last = s.t;
      if (!p.name && s.name) p.name = s.name;
      if (!p.email && s.email) p.email = s.email;
      if (!p.phone && s.phone) p.phone = s.phone;
      if (p.days[p.days.length - 1] !== s.day) p.days.push(s.day);
      const st = p.sites.get(s.site);
      if (!st) p.sites.set(s.site, { first: s.t, day: s.day, n: 1, revenue: num(s.revenue), kwh: num(s.kwh) });
      else { st.n += 1; st.revenue += num(s.revenue); st.kwh += num(s.kwh); }
    });

    const stageOf = (returned, age, pace) => returned ? "voltou" : age <= pace.waitDays ? "aguardando" : age <= pace.coolDays ? "chamar" : "esfriou";
    const networkAll = [], arrivalsAll = [];
    cli.forEach(p => {
      const contact = { key: p.key, name: p.name, email: p.email, phone: p.phone };
      if (inP(p.firstDay)) {
        const returned = p.days.length >= 2, age = dayIndex(asOfDay) - dayIndex(p.firstDay);
        const slow = slowRule([...p.sites.keys()]), pace = slow || c;
        networkAll.push({ ...contact, first: p.first, firstDay: p.firstDay, site: p.firstSite, firstKwh: r2(p.firstKwh), firstRevenue: r2(p.firstRevenue),
          n: p.n, visits: p.days.length, revenue: r2(p.revenue), kwh: r2(p.kwh), last: p.last, ageDays: age, daysSince: dayIndex(asOfDay) - dayIndex(p.days[p.days.length - 1]),
          returned, secondDay: returned ? p.days[1] : "", daysToReturn: returned ? dayIndex(p.days[1]) - dayIndex(p.days[0]) : null,
          sites: [...p.sites.keys()], stage: stageOf(returned, age, pace), waitDays: pace.waitDays, coolDays: pace.coolDays, pace: slow ? slow.label : "" });
      }
      p.sites.forEach((st, site) => {
        if (site === p.firstSite || st.day <= p.firstDay || !inP(st.day)) return;
        const before = [...p.sites.entries()].filter(([x, y]) => x !== site && y.day < st.day).sort((a, b) => a[1].first - b[1].first).map(([x]) => x);
        arrivalsAll.push({ ...contact, site, first: st.first, firstDay: st.day, from: before, clientSince: p.firstDay, newNetworkToo: inP(p.firstDay),
          n: st.n, revenue: r2(st.revenue), kwh: r2(st.kwh), totalN: p.n, last: p.last, daysSince: dayIndex(asOfDay) - dayIndex(p.days[p.days.length - 1]) });
      });
    });

    // Por carregador: ignora o filtro de carregador para dar a comparação.
    const bySiteMap = new Map();
    const row = site => bySiteMap.get(site) || bySiteMap.set(site, { site, network: 0, arrivals: 0, returned: 0, chamar: 0, mature: 0, revenue: 0, origins: {} }).get(site);
    networkAll.forEach(n => { const x = row(n.site); x.network += 1; x.revenue += n.revenue; if (n.returned) x.returned += 1; if (n.stage === "chamar") x.chamar += 1; if (n.ageDays > n.waitDays) x.mature += 1; });
    arrivalsAll.forEach(a => { const x = row(a.site); x.arrivals += 1; const o = a.from[a.from.length - 1]; if (o) x.origins[o] = (x.origins[o] || 0) + 1; });
    const bySite = [...bySiteMap.values()].map(x => ({ site: x.site, network: x.network, arrivals: x.arrivals, total: x.network + x.arrivals, returned: x.returned, chamar: x.chamar,
      mature: x.mature, revenue: r2(x.revenue), origins: Object.entries(x.origins).sort((a, b) => b[1] - a[1]).map(([site, n]) => ({ site, n })) }))
      .sort((a, b) => b.total - a.total || a.site.localeCompare(b.site, "pt-BR"));

    const network = networkAll.filter(n => !c.site || n.site === c.site).sort((a, b) => b.first - a.first);
    const arrivals = arrivalsAll.filter(a => !c.site || a.site === c.site).sort((a, b) => b.first - a.first);
    const count = id => network.filter(n => n.stage === id).length;
    const returned = count("voltou");
    const matureList = network.filter(n => n.ageDays > n.waitDays);
    const matureBack = matureList.filter(n => n.returned).length;
    const totals = { network: network.length, returned, aguardando: count("aguardando"), chamar: count("chamar"), esfriou: count("esfriou"),
      mature: matureList.length, returnPct: matureList.length ? matureBack / matureList.length * 100 : 0, medianReturn: median(network.filter(n => n.returned).map(n => n.daysToReturn)),
      arrivals: arrivals.length, arrivalClients: new Set(arrivals.map(a => a.key)).size, arrivalsOld: new Set(arrivals.filter(a => !a.newNetworkToo).map(a => a.key)).size,
      revenue: r2(network.reduce((t, n) => t + n.revenue, 0)), firstRevenue: r2(network.reduce((t, n) => t + n.firstRevenue, 0)), kwh: r2(network.reduce((t, n) => t + n.kwh, 0)) };
    return { asOf, range: { from: fromEff, to, days: dayIndex(to) - dayIndex(fromEff) + 1, site: c.site, filtered: !!(from || c.to || c.site) }, sitesAll, stages: NEW_STAGES,
      settings: { waitDays: c.waitDays, coolDays: c.coolDays, slowSites: c.slowSites || [] }, totals: { ...totals, slow: network.filter(n => n.pace).length }, bySite, network, arrivals };
  }

  // ------------------------------------------------------------------
  // Pacote completo para a tela de Clientes
  // ------------------------------------------------------------------
  function customerWatch(sessions, o) {
    const valid = sessions.filter(s => s.valid && s.key);
    const asOf = valid.reduce((t, s) => Math.max(t, s.t), 0);
    const profiles = customerProfiles(valid, asOf, o);
    const alerts = customerAlerts(profiles, asOf, o);
    const counts = { critico: 0, atencao: 0, info: 0 };
    alerts.forEach(a => { counts[a.level] += 1; });
    const c = opt(o);
    const newNoReturn = profiles.filter(p => p.n === 1 && asOf - p.lastT >= 14 * DAY && asOf - p.lastT < 45 * DAY).length;
    return { asOf, settings: c, alerts, counts, segments: segmentSummary(profiles, asOf, o), concentration: concentration(profiles, o),
      keyClients: keyClients(profiles, valid, asOf, 20, o), sites: siteTrend(valid, asOf, o),
      totals: { clients: profiles.length, active30: profiles.filter(p => p.n30 > 0).length, newNoReturn,
        atRiskMonthly: alerts.filter(a => a.level !== "info" && a.type !== "perdido").reduce((s, a) => s + a.monthlyValue, 0) } };
  }

  global.UBY_ANALYTICS_CORE = Object.freeze({ DEFAULTS, customerProfiles, customerAlerts, segmentSummary, concentration, keyClients, siteTrend, loadProfile, kwhInHours,
    priceLadder, listPrice, priceEvents, margin, breakeven, scenario, sweep, segmentScenario, customerWatch, comparePeriods, clientTrends, newClients, statusFor, statusLimits });
})(typeof window !== "undefined" ? window : globalThis);
