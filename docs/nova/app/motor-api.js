/*
  NOVA PLATAFORMA — API do motor.

  Roda na janela principal sobre o núcleo das regras (app/core/nucleo-recargas.js,
  window.UBY_NUCLEO) e reorganiza os resultados em objetos simples para as telas.

  Regra: nenhuma formula nova. Cada numero abaixo reaproveita as funcoes do motor
  (getUbyChargerRows, cleanOperationStats, occByInterval, stationOccupancyForMonths,
  financeSettingsForUbyRow, dailyOperationalRows...). Os blocos mais longos sao
  transcricoes diretas de renderUbyOperation() sem a parte de HTML.
*/
(function () {
  "use strict";

  // MIGRAÇÃO (13/11/2026): roda na janela principal sobre o núcleo novo (app/core/nucleo-recargas.js).
  // S = estado vivo do núcleo; as regras abaixo vêm do núcleo (antes: globais da página antiga).
  const N = window.UBY_NUCLEO;
  const S = N.state;
  const getUbyChargerRows = (...a) => S.getUbyChargerRows(...a);
  const clientKeyFromCharge = (...a) => S.clientKeyFromCharge(...a);
  const {
    abbreviatedStationLabel,
    aggregateUbyFinanceRow,
    applyInvestorOperationStart,
    buildUbyMonthlySeries,
    calendarDayCount,
    canonicalStationNameForWork,
    chargeDayKeyFromDate,
    chargeMonthKey,
    chargerKind,
    cleanOperationStats,
    clientDisplayName,
    clientIdentityKey,
    clientRecurrenceStats,
    clubBenefitForPosition,
    clubClientRows,
    clubCompetitionMonths,
    clubFormEndpointUrl,
    clubParticipantKey,
    clubParticipantKeys,
    clubParticipantLookup,
    clubParticipantsFromRows,
    clubParticipantsStore,
    clubWinnerNotice,
    compareInvestorsByStart,
    consolidateCustomerRegistryRows,
    continuousOperationalRows,
    countDetailedCharges,
    couponControlIdentityKey,
    couponControlRowsFromSheet,
    courtesyFinanceBreakdown,
    customerRegistryRowsFromCloud,
    dailyOperationalRows,
    dateOnly,
    daysInMonth,
    dcComparisonRowKey,
    dcConnectorGroups,
    connectorIdentity,
    defaultFinanceSettings,
    durToHours,
    enrichClubClientRows,
    ensureAllOverviewSessionsLoaded,
    ensureClubParticipantsAutoSync,
    ensureMatrizCostsLoaded,
    ensureSpreadsheetLibrary,
    filterChargesByWindow,
    filterGeneralUnitDataByMonth,
    financeForCharges,
    financePlanningContext,
    financeSettingsForUbyRow,
    financeUnitOutcome,
    formatRechargeDuration,
    generalAcDcStats,
    generalFinanceByUnit,
    getAllGeneralCharges,
    getGeneralStationRows,
    getGeneralUnitData,
    getUbyOperationCharges,
    hydrateCharge,
    idleToMin,
    isCourtesyCharge,
    isCurrentMonthKey,
    isExecutedCharge,
    isFailedCharge,
    isPlausibleMonthKey,
    isSpottRecharge,
    loadFinanceReportArchive,
    loadMatrizCosts,
    loadNetworkDistribution,
    matrizAddMonths,
    matrizApplies,
    matrizCashAmount,
    matrizCompetencyAmount,
    matrizCostItemsForRow,
    matrizCoverageMonths,
    matrizEligibleRow,
    matrizEligibleRows,
    matrizMethodLabel,
    matrizMonthOffset,
    matrizMonthSequence,
    matrizResolveTargetRow,
    matrizRowsMatch,
    matrizScopeKey,
    matrizStationScope,
    matrizTargetMatchesRow,
    matrizWeight,
    median,
    mergeClubParticipants,
    monthKey,
    monthLabel,
    monthlyClientCohorts,
    monthlyEquivalentComparison,
    networkFinanceSum,
    networkHistoryCharges,
    networkInvestorDistributionModel,
    networkUnifiedReportModel,
    newClientInsights,
    normalizeFinanceRules,
    normalizeNetworkInvestors,
    normalizeOperationModel,
    normalizePhone,
    normalizeStationForCompare,
    occByInterval,
    occupationBand,
    operationModelLabel,
    operationStartForCharges,
    parseCsvRows,
    parseDate,
    parseRatingValue,
    pctChange,
    periodWindow,
    rangeRevenue,
    readCustomerRegistryCloud,
    recentCharges,
    rechargeControlIssue,
    recurringAbsentClients,
    safeText,
    scheduledPaymentApplies,
    scheduledPaymentDueDate,
    scheduledPaymentStatus,
    scheduledPaymentTarget,
    shiftToPreviousMonth,
    stationAvailabilityFor,
    stationAvailableHours,
    stationOccupancyForMonths,
    stationScheduleLabel,
    summarizeUbyChargerRow,
    summaryMetrics,
    syncClubParticipantsFromSheet,
    ubyNetworkProjectionForRow,
    unitOccupancyMarkup,
    usageSeries,
    weekdayOccupancyRows,
    workPowerById,
    capacityKWhFor,
    UBY_APP_VERSION
  } = N;

  let readyPromise = null;
  let fullPromise = null;

  // ---------------------------------------------------------------------
  // Velocidade (27/09/2026). Nada muda nos números — conferido com a
  // fotografia completa da API (ferramentas/snapshot-api.js) antes e depois.
  // 1) getUbyChargerRows(unitData) era refeito a cada chamada (~1 s cada) e a
  //    matriz o chamava por carregador × mês (23 s). Guardamos o resultado
  //    enquanto a base não muda (mesmo unitData e mesma versão das recargas).
  // 2) Este motor roda escondido: as telas antigas que ele desenhava sozinho
  //    (novos clientes, operação UBY, visão geral, gráficos…) não são vistas por
  //    ninguém e custavam ~20 s a cada carga. Aqui viram "não desenhar".
  // ---------------------------------------------------------------------
  (function speedUp() {
    const originalRows = S.getUbyChargerRows;
    if (typeof originalRows === "function") {
      const memo = new WeakMap();
      S.getUbyChargerRows = function (unitData = getGeneralUnitData()) {
        const version = typeof S.rechargeRecordsVersion !== "undefined" ? S.rechargeRecordsVersion : 0;
        const hit = unitData && typeof unitData === "object" ? memo.get(unitData) : null;
        if (hit && hit.version === version) return hit.rows.slice();
        const rows = originalRows.call(this, unitData);
        if (unitData && typeof unitData === "object") memo.set(unitData, { version, rows });
        return rows.slice();
      };
    }
  })();

  // ---------------------------------------------------------------------
  // Identidade do cliente (15/10/2026). A chave original usa o nome primeiro;
  // quando a Spott traz o nome escrito diferente com o mesmo e-mail ou telefone
  // ("Edilson Lima" × "Edilson pereira de lima"), virava outro cliente e gerava
  // alerta falso de "parado". Aqui as recargas que dividem nome, e-mail ou
  // telefone formam um só cliente; a chave do grupo é a chave original mais
  // usada nele. Vale para todo o motor (clientKeyFromCharge é global).
  // ---------------------------------------------------------------------
  // Raio × Spott (16/11/2026): a Raio grava o celular sem o 9 ("(43) 8861-7800") e a Spott não
  // traz celular na recarga, só no cadastro (recharge_customers). O telefone casa por DDD + 8
  // dígitos finais, e o cadastro entra como ponte telefone ↔ e-mail ↔ nome: quem pagou pela
  // Raio e pela Spott vira um cliente só.
  let lookupClientId = () => null;
  let registryBridge = [];
  // Mesma pessoa com nome escrito diferente e e-mails diferentes (sem telefone na recarga), então
  // nada liga os dois automaticamente. Cada item é uma lista de chaves (name:...) que viram um só
  // cliente. Novos casos são avaliados um a um antes de entrar aqui.
  const MANUAL_CLIENT_LINKS = [
    ["name:emylli machado", "name:emylli rodrigues machado"],       // Pet Capricho Londrina × veterinaria.emylli
    ["name:elaine correa", "name:elaine cristina correa"],          // e-mail Apple (relay) × Yahoo
    ["name:miguel venturini", "name:miguel louis oliveira venturini"], // e-mail com erro: hitmail.com
    ["name:kelvi leandro", "name:kelvi leandro da silva"],           // um só com e-mail, outro só com telefone
    ["name:marcos martins", "name:marcos martins ferreira junior"],  // um só com telefone, outro só com e-mail; mesmo posto, dias seguidos
    ["name:maycon douglas", "name:maycon douglas da silva"],         // Raio (só telefone) × Spott/carteira (e-mail); Robert Koch (usuário, 11/12/2026)
  ];
  let registryNames = new Map(); // celular (phoneId) → nome do cadastro de clientes
  let dropClientIndex = () => {};
  const phoneId = value => {
    let d = normalizePhone(value);
    if ((d.length === 12 || d.length === 13) && d.startsWith("55")) d = d.slice(2);
    if (d.length >= 10) d = d.slice(0, 2) + d.slice(-8);
    return d.length >= 8 ? `phone:${d}` : "";
  };
  (function unifyClientIdentity() {
    const baseKey = S.clientKeyFromCharge;
    if (typeof baseKey !== "function") return;
    let cache = null, building = false;
    dropClientIndex = () => { cache = null; };
    const idsOf = c => {
      const e = safeText(c.userEmail).trim().toLowerCase(), p = phoneId(c.userPhone);
      return [baseKey(c), e && `email:${e}`, p].filter(Boolean);
    };
    function index() {
      // Caminho rápido (chamado a cada recarga): getGeneralUnitData() relê o
      // localStorage, então só é chamado quando a versão das recargas muda.
      const version = typeof S.rechargeRecordsVersion !== "undefined" ? S.rechargeRecordsVersion : 0;
      const current = typeof S.generalUnitDataCache !== "undefined" ? S.generalUnitDataCache?.data : undefined;
      if (cache && cache.version === version && (current === undefined || current === cache.unitData)) return cache.map;
      building = true;
      try {
        const unitData = getGeneralUnitData();
        if (cache && cache.version === S.rechargeRecordsVersion && cache.unitData === unitData) return cache.map;
        const parent = new Map(), count = new Map();
        const find = x => { while (parent.get(x) !== x) { parent.set(x, parent.get(parent.get(x))); x = parent.get(x); } return x; };
        getUbyChargerRows(unitData).forEach(r => (r.charges || []).forEach(c => {
          const ids = idsOf(c);
          if (!ids.length) return;
          ids.forEach(i => { if (!parent.has(i)) parent.set(i, i); });
          count.set(ids[0], (count.get(ids[0]) || 0) + 1);
          ids.slice(1).forEach(i => { const a = find(ids[0]), b = find(i); if (a !== b) parent.set(b, a); });
        }));
        // Cadastro como ponte: só liga ids que já existem nas recargas (não cria cliente).
        // Ligações confirmadas à mão (27/11/2026) entram junto, pela mesma regra.
        registryBridge.concat(MANUAL_CLIENT_LINKS).forEach(ids => {
          const known = ids.filter(i => parent.has(i));
          known.slice(1).forEach(i => { const a = find(known[0]), b = find(i); if (a !== b) parent.set(b, a); });
        });
        const best = new Map();
        count.forEach((n, k) => { const root = find(k), cur = best.get(root); if (!cur || n > cur.n || (n === cur.n && k < cur.k)) best.set(root, { k, n }); });
        const map = new Map();
        parent.forEach((_, x) => { const b = best.get(find(x)); map.set(x, b ? b.k : x); });
        cache = { version: S.rechargeRecordsVersion, unitData, map };
        return map;
      } finally { building = false; }
    }
    S.clientKeyFromCharge = function (charge = {}) {
      const k = baseKey(charge);
      if (!k || building) return k;
      try { return index().get(k) || k; } catch (_) { return k; }
    };
    lookupClientId = id => { if (!id || building) return null; try { return index().get(id) || null; } catch (_) { return null; } };
  })();

  const iso = date => (date instanceof Date && !Number.isNaN(date.getTime())) ? date.toISOString() : null;
  const sumBy = (list, fn) => list.reduce((sum, item) => sum + Number(fn(item) || 0), 0);
  // ---------------------------------------------------------------------
  // MÉTRICAS ÚNICAS DE OPERAÇÃO (usuário, 10/12/2026: "cada lugar da plataforma mostra uma
  // métrica distinta"). Toda tela que mostra faturamento, energia, recargas, clientes, falhas
  // ou ticket usa opMetrics, a mesma regra do Resultado do dia (dailyOperationalRows):
  //  - faturamento e energia = soma de TODAS as linhas das planilhas (inclusive falha que cobrou);
  //  - recargas = só as válidas (isExecutedCharge); tentativas = todas as linhas; falhas = isFailedCharge;
  //  - clientes = clientes distintos (clientKeyFromCharge) entre as recargas válidas;
  //  - ticket = faturamento ÷ recargas; kWh por recarga = energia ÷ recargas; falhas % = falhas ÷ tentativas.
  // Conferência: node tests/conferir-metricas.js (todas as telas com o mesmo número).
  // ---------------------------------------------------------------------
  const clientsOf = charges => new Set(charges.filter(isExecutedCharge).map(charge => clientKeyFromCharge(charge)).filter(Boolean)).size;
  function opMetrics(charges = []) {
    const list = charges || [];
    const valid = list.filter(isExecutedCharge);
    const failures = list.filter(isFailedCharge).length;
    const revenue = sumBy(list, c => c.revenue), energy = sumBy(list, c => c.energyKWh);
    const durations = valid.map(c => durToHours(c.duration)).filter(h => h > 0);
    const n = valid.length;
    return {
      revenue, energy, sessions: n, valid: n, attempts: list.length, failures, shortOrZero: list.length - n - failures,
      clients: new Set(valid.map(c => clientKeyFromCharge(c)).filter(Boolean)).size,
      avgTicket: n ? revenue / n : 0, avgKwh: n ? energy / n : 0, revenuePerKwh: energy > 0 ? revenue / energy : 0,
      failureRate: list.length ? failures / list.length * 100 : 0, validPct: list.length ? n / list.length * 100 : 0,
      avgDuration: durations.length ? durations.reduce((s, h) => s + h, 0) / durations.length : 0, durationSessions: durations.length,
      idleValue: sumBy(list, c => c.idleValue)
    };
  }

  // ---------------------------------------------------------------------
  // PERÍODO ANTERIOR ÚNICO (usuário, 10/12/2026). Toda comparação "vs anterior" usa esta regra:
  //  - o período em andamento termina em "agora" (importedNow: relógio, limitado ao fim do último
  //    dia com recarga importada na rede); o anterior para no mesmo dia e no mesmo horário;
  //  - mês: o anterior começa no dia 1 do mês anterior; mês inteiro compara com o mês anterior inteiro;
  //  - semana / dia: 7 / 1 dia(s) antes; outro intervalo: o mesmo número de dias, logo antes.
  // start: início (inclusivo); end: fim pedido (exclusivo). Janelas meio abertas [início, fim).
  // ---------------------------------------------------------------------
  const MS_DAY = 86_400_000;
  const addDaysKeep = (d, n) => new Date(d.getFullYear(), d.getMonth(), d.getDate() + n, d.getHours(), d.getMinutes(), d.getSeconds(), d.getMilliseconds());
  const dayStartOf = d => new Date(d.getFullYear(), d.getMonth(), d.getDate());
  const ddmm = d => `${String(d.getDate()).padStart(2, "0")}/${String(d.getMonth() + 1).padStart(2, "0")}`;
  function comparisonWindow(start, end, unit = "mes", now = importedNow()) {
    const curEnd = new Date(Math.max(start.getTime(), Math.min(end.getTime(), now.getTime())));
    const live = curEnd < end;
    const midDay = curEnd.getTime() !== dayStartOf(curEnd).getTime();
    const cutTime = live && midDay ? `${String(curEnd.getHours()).padStart(2, "0")}:${String(curEnd.getMinutes()).padStart(2, "0")}` : "";
    const lastIncluded = new Date(curEnd.getTime() - 1);
    let prevStart, prevEnd, label;
    if (unit === "mes") {
      const monthEnd = new Date(start.getFullYear(), start.getMonth() + 1, 1);
      prevStart = new Date(start.getFullYear(), start.getMonth() - 1, Math.min(start.getDate(), daysInMonth(start.getFullYear(), start.getMonth())));
      const prevLimit = new Date(start.getFullYear(), start.getMonth(), 1);
      if (curEnd >= monthEnd) prevEnd = prevLimit;
      else {
        const elapsedDays = Math.round((dayStartOf(curEnd) - dayStartOf(start)) / MS_DAY);
        const tod = curEnd - dayStartOf(curEnd);
        const candidate = new Date(addDaysKeep(prevStart, elapsedDays).getTime() + tod);
        prevEnd = candidate > prevLimit ? prevLimit : candidate;
      }
      const prevMk = `${prevStart.getFullYear()}-${String(prevStart.getMonth() + 1).padStart(2, "0")}`;
      const prevLast = new Date(prevEnd.getTime() - 1);
      label = prevEnd.getTime() === prevLimit.getTime() && prevStart.getDate() === 1 ? `vs ${monthLabel(prevMk)}` : `vs ${monthLabel(prevMk)} (${prevStart.getDate()}-${prevLast.getDate()})`;
    } else {
      const back = unit === "semana" ? 7 : unit === "dia" ? 1 : Math.max(1, Math.round((dayStartOf(lastIncluded) - dayStartOf(start)) / MS_DAY) + 1);
      prevStart = addDaysKeep(start, -back);
      prevEnd = addDaysKeep(curEnd, -back);
      const prevLast = new Date(prevEnd.getTime() - 1);
      label = dayStartOf(prevStart).getTime() === dayStartOf(prevLast).getTime() ? `vs ${ddmm(prevStart)}` : `vs ${ddmm(prevStart)} a ${ddmm(prevLast)}`;
    }
    if (cutTime) label += ` até ${cutTime}`;
    return { start, end: curEnd, prevStart, prevEnd, live, cutTime, label };
  }
  const chargeIn = (c, a, b) => c?.startDate instanceof Date && !Number.isNaN(c.startDate.getTime()) && c.startDate >= a && c.startDate < b;

  function waitForReady() {
    if (readyPromise) return readyPromise;
    readyPromise = new Promise(resolve => {
      let done = false;
      const finish = () => { if (!done) { done = true; resolve(); } };
      document.addEventListener("uby:recharge-ready", finish, { once: true });
      // Seguranca: se o evento ja passou, verifica o estado periodicamente.
      const timer = setInterval(() => {
        if (Object.keys(S.allRechargeRecords || {}).length) { clearInterval(timer); setTimeout(finish, 300); }
      }, 400);
      setTimeout(() => { clearInterval(timer); finish(); }, 60000);
    });
    return readyPromise;
  }

  // Historico completo + matriz financeira: necessarios para comparativos,
  // acumulado e classificacao DC propria x parceiros.
  function loadFull() {
    if (fullPromise) return fullPromise;
    fullPromise = (async () => {
      await waitForReady();
      await ensureAllOverviewSessionsLoaded();
      try { await ensureMatrizCostsLoaded(); } catch (err) { console.warn("[motor-api] matriz:", err.message); }
      await loadRegistryBridge();
      return status();
    })();
    return fullPromise;
  }

  // "Atualizar" sem recarregar a página (antes: a página antiga escondida era refeita do zero).
  // Zera o que o núcleo guardou da última leitura e relê tudo do banco: obras, bases, histórico
  // completo e matriz — o mesmo que uma moldura nova fazia.
  function recarregar() {
    S.matrizCostsLoaded = false; S.matrizCostsLoadPromise = null;
    S.overviewSessionsFullyHydrated = false; S.overviewSessionsHydrationPromise = null;
    S.generalUnitDataCache = null; S.networkHistoryCache = null;
    S.financeReportArchiveLoaded = false; S.financeReportArchivePromise = null;
    S.fullRechargeWorkIds = new Set(); S.rechargeFullLoadPromises = new Map();
    fullPromise = null;
    readyPromise = N.iniciar().then(() => {});
    return readyPromise;
  }

  // Avisa a tela quando a conferência do histórico (aberto com o que estava no aparelho) termina.
  const historyListeners = [];
  window.addEventListener("uby:history-updated", e => historyListeners.splice(0).forEach(fn => { try { fn(e.detail || {}); } catch (_) {} }));
  function onHistoryUpdated(fn) { if (typeof fn === "function") historyListeners.push(fn); }

  function status() {
    const profile = window.UBY_AUTH?.current?.() || null;
    return {
      version: typeof UBY_APP_VERSION !== "undefined" ? UBY_APP_VERSION : "",
      works: (S.cloudRechargeWorks || []).length,
      records: Object.keys(S.allRechargeRecords || {}).length,
      charges: countDetailedCharges(),
      fullHistory: !!S.overviewSessionsFullyHydrated,
      fromCache: !!window.UBY_OVERVIEW_FROM_CACHE,
      readOnly: window.UBY_READ_ONLY !== false,
      user: profile ? { label: profile.label, email: profile.email, role: profile.role } : null,
      loadedAt: new Date().toISOString()
    };
  }

  // Parceiros (modelo parceria, ex.: JK AC) ficam fora das métricas de operação da Rede UBY
  // (médias, ocupação, clientes, rankings); no financeiro entram só como royalty (06/10/2026).
  // Classificação pelo modelo do último mês com recarga do carregador, para não mudar de grupo mês a mês.
  const rowKey = row => `${row.workId}|${normalizeStationForCompare(row.station || row.stationName || "")}`;
  function isPartnerRow(row) {
    if (!row || !row.included) return false;
    const ms = (row.charges || []).map(chargeMonthKey).filter(isPlausibleMonthKey).sort();
    return normalizeOperationModel(financeSettingsForUbyRow(row, ms.at(-1) || "").operationModel) === "third_party_management";
  }
  const partnerKeys = rows => new Set(rows.filter(isPartnerRow).map(rowKey));

  // Teto de competência para o consolidado "do início até o fechamento de X": só vale dentro de withUntil().
  let UNTIL = "";
  const capMonths = list => (UNTIL ? list.filter(m => m <= UNTIL) : list);
  const fv2Months = () => capMonths(FV2.months);
  function withUntil(until, fn) {
    const prev = UNTIL;
    UNTIL = /^\d{4}-\d{2}$/.test(until || "") ? until : "";
    try { return fn(); } finally { UNTIL = prev; }
  }

  function months() {
    const rows = getUbyChargerRows(getGeneralUnitData()).filter(row => row.included);
    return [...new Set(rows.flatMap(row => row.charges).map(chargeMonthKey).filter(key => key !== "unknown"))]
      .filter(isPlausibleMonthKey).sort();
  }

  function monthName(key) { return key ? monthLabel(key) : "Acumulado"; }

  // ---------------------------------------------------------------------
  // Comando da rede — transcricao de renderUbyOperation() sem HTML.
  // monthKey: 'YYYY-MM' para um mes, '' para acumulado, undefined = mes mais recente.
  // ---------------------------------------------------------------------
  function command(requestedMonth) {
    const sourceUnitData = getGeneralUnitData();
    const sourceRows = getUbyChargerRows(sourceUnitData);
    const partnerSet = partnerKeys(sourceRows);
    const isPartner = row => partnerSet.has(rowKey(row));
    const sourceIncluded = sourceRows.filter(row => row.included && !isPartner(row));
    const sourceUbyCharges = sourceIncluded.flatMap(row => row.charges);
    const sourceMonths = capMonths([...new Set(sourceUbyCharges.map(chargeMonthKey).filter(key => key !== "unknown"))].filter(isPlausibleMonthKey).sort());
    const capCharges = list => (UNTIL ? list.filter(c => { const k = chargeMonthKey(c); return k === "unknown" || k <= UNTIL; }) : list);
    const latestMonth = sourceMonths.at(-1) || "";
    const currentGeneralMonth = requestedMonth === undefined ? latestMonth : (sourceMonths.includes(requestedMonth) ? requestedMonth : "");
    let isMonthView = !!currentGeneralMonth;

    let visibleRows = sourceRows.map(row => summarizeUbyChargerRow(
      row,
      isMonthView ? row.charges.filter(charge => chargeMonthKey(charge) === currentGeneralMonth) : capCharges(row.charges)
    ));
    let included = visibleRows.filter(row => row.included && row.count > 0 && !isPartner(row));
    const monthFallbackToAccumulated = isMonthView && !included.length && sourceUbyCharges.length;
    if (monthFallbackToAccumulated) {
      isMonthView = false;
      visibleRows = sourceRows.map(row => summarizeUbyChargerRow(row, capCharges(row.charges)));
      included = visibleRows.filter(row => row.included && row.count > 0 && !isPartner(row));
    }
    included.sort((a, b) => b.revenue - a.revenue);
    const allUbyCharges = included.flatMap(row => row.charges);
    const financeScopeMonth = currentGeneralMonth || latestMonth;
    const modelOf = row => normalizeOperationModel(financeSettingsForUbyRow(row, financeScopeMonth).operationModel);
    const isOwnedUbyRow = row => ["uby", "hybrid"].includes(modelOf(row));

    const primaryDcRows = included.filter(row => row.kind === "dc" && isOwnedUbyRow(row));
    const primaryAcRows = included.filter(row => row.kind === "ac" && isOwnedUbyRow(row));
    const partnerRows = visibleRows.filter(row => row.included && row.count > 0 && isPartner(row));
    const primaryDcCharges = primaryDcRows.flatMap(row => row.charges);
    const primaryAcCharges = primaryAcRows.flatMap(row => row.charges);
    const partnerCharges = partnerRows.flatMap(row => row.charges);
    const revenue = sumBy(included, row => row.revenue);
    const energy = sumBy(included, row => row.energy);
    const totalCharges = allUbyCharges.length;

    const dailyAverage = rows => {
      const list = rows.map(row => {
        const dates = row.charges.map(charge => charge.startDate).filter(date => date && !Number.isNaN(date.getTime()));
        const firstDay = dates.length ? dateOnly(new Date(Math.min(...dates))) : null;
        const lastDay = dates.length ? dateOnly(new Date(Math.max(...dates))) : null;
        const days = firstDay && lastDay ? Math.round((lastDay - firstDay) / 86_400_000) + 1 : 0;
        return { station: row.stationName || row.workName || "Carregador", perDay: days ? row.charges.filter(isExecutedCharge).length / days : 0 };
      });
      return { list, avg: list.length ? list.reduce((s, r) => s + r.perDay, 0) / list.length : 0 };
    };

    const months = [...new Set(allUbyCharges.map(chargeMonthKey).filter(key => key !== "unknown"))].sort();
    const windows = [];
    const maxKWhFor = rows => {
      let max = 0;
      rows.forEach(row => {
        const operationStart = operationStartForCharges(row.charges, row);
        months.forEach(mk => {
          const monthCharges = row.charges.filter(charge => chargeMonthKey(charge) === mk);
          if (!monthCharges.length) return;
          const window = periodWindow(monthCharges, mk, "mtd", operationStart);
          if (rows === included) windows.push(window);
          max += occByInterval(monthCharges, workPowerById(row.workId, window), window, row).maxKWh;
        });
      });
      return max;
    };
    const totalMaxKWh = maxKWhFor(included);
    const totalOcc = totalMaxKWh > 0 ? energy / totalMaxKWh * 100 : 0;

    const daysCovered = charges => {
      const dates = charges.map(charge => charge?.startDate).filter(date => date && !Number.isNaN(date.getTime()));
      if (!dates.length) return 0;
      return Math.max(1, Math.round((dateOnly(new Date(Math.max(...dates))) - dateOnly(new Date(Math.min(...dates)))) / 86_400_000) + 1);
    };
    // Comparativo mensal dos painéis DC/AC: métricas únicas e período anterior único (comparisonWindow).
    const monthlyPanelComparison = (historyCharges = []) => {
      const scopeMonth = isMonthView && currentGeneralMonth ? currentGeneralMonth : latestMonth;
      const empty = { revenue: 0, energy: 0, count: 0, clients: 0, avgTicket: 0, avgKwh: 0, avgDuration: 0, failedCount: 0, perDay: 0 };
      if (!scopeMonth) return { hasBase: false, label: "sem base mensal", current: empty, previous: empty };
      const [year, month] = scopeMonth.split("-").map(Number);
      const win = comparisonWindow(new Date(year, month - 1, 1), new Date(year, month, 1), "mes");
      const cur = historyCharges.filter(c => chargeIn(c, win.start, win.end));
      const prev = historyCharges.filter(c => chargeIn(c, win.prevStart, win.prevEnd));
      if (!cur.length) return { hasBase: false, label: "sem base mensal", current: empty, previous: empty };
      const pick = list => {
        const m = opMetrics(list);
        return { revenue: m.revenue, energy: m.energy, count: m.sessions, clients: m.clients, avgTicket: m.avgTicket, avgKwh: m.avgKwh, avgDuration: m.avgDuration,
          failedCount: m.failures, perDay: m.sessions / (daysCovered(list.filter(isExecutedCharge)) || 1) };
      };
      return { hasBase: prev.length > 0, label: `${monthLabel(scopeMonth)} ${win.label}`, current: pick(cur), previous: pick(prev) };
    };

    const block = (rows, charges, sourceChargesForComparison) => {
      const m = opMetrics(charges);
      const maxKWh = maxKWhFor(rows);
      const perDay = dailyAverage(rows);
      const best = rows.slice().sort((a, b) => b.revenue - a.revenue)[0];
      return {
        chargers: rows.length,
        occupancy: maxKWh > 0 ? m.energy / maxKWh * 100 : 0,
        revenue: m.revenue,
        energy: m.energy,
        sessions: m.sessions,
        attempts: m.attempts,
        clients: m.clients,
        validSessions: m.sessions,
        avgTicket: m.avgTicket,
        avgKwh: m.avgKwh,
        avgDurationHours: m.avgDuration,
        avgDurationLabel: formatRechargeDuration(m.avgDuration),
        durationSessions: m.durationSessions,
        perDay: perDay.avg,
        perDayByStation: perDay.list,
        availability: m.validPct,
        failures: m.failures,
        failureRate: m.failureRate,
        shortOrZero: m.shortOrZero,
        best: best ? { station: best.stationName, revenue: best.revenue } : null,
        comparison: monthlyPanelComparison(sourceChargesForComparison)
      };
    };

    const dc = block(primaryDcRows, primaryDcCharges, sourceIncluded.filter(row => row.kind === "dc" && isOwnedUbyRow(row)).flatMap(row => row.charges));
    const ac = block(primaryAcRows, primaryAcCharges, sourceIncluded.filter(row => row.kind === "ac" && isOwnedUbyRow(row)).flatMap(row => row.charges));
    const networkOps = opMetrics(allUbyCharges);
    ac.networkShare = networkOps.sessions ? ac.sessions / networkOps.sessions * 100 : 0;
    dc.networkShare = networkOps.sessions ? dc.sessions / networkOps.sessions * 100 : 0;
    dc.revenueShare = revenue ? dc.revenue / revenue * 100 : 0;
    ac.revenueShare = revenue ? ac.revenue / revenue * 100 : 0;

    const partnerRevenue = sumBy(partnerRows, row => row.revenue);
    const partnerRoyalty = partnerRows.reduce((sum, row) => sum + Number(row.revenue || 0) * Number(financeSettingsForUbyRow(row, financeScopeMonth).ubyRoyaltyPct || 0) / 100, 0);

    const projectionMonth = isMonthView && currentGeneralMonth ? currentGeneralMonth : latestMonth;
    const forecasts = sourceIncluded.map(row => ubyNetworkProjectionForRow(row, projectionMonth)).filter(f => f.coveredDays > 0);

    // Comparativo DC por carregador (periodo do painel), mesma regra do painel original.
    const dcMonthKeys = isMonthView && currentGeneralMonth ? [currentGeneralMonth] : sourceMonths;
    const dcComparison = sourceIncluded.filter(row => row.kind === "dc" && isOwnedUbyRow(row)).map(sourceRow => {
      const row = summarizeUbyChargerRow(sourceRow, sourceRow.charges.filter(charge => dcMonthKeys.includes(chargeMonthKey(charge))));
      const occupancy = stationOccupancyForMonths(row, dcMonthKeys, "mtd");
      const m = opMetrics(row.charges);
      const valid = row.charges.filter(isExecutedCharge);
      return {
        key: dcComparisonRowKey(row), station: row.stationName || row.workName, workId: row.workId, workName: row.workName,
        revenue: m.revenue, occupancy: occupancy.pct, availability: m.validPct,
        completed: m.sessions, attempts: m.attempts, energy: m.energy, sessions: m.sessions, clients: m.clients,
        avgTicket: m.avgTicket, avgKwh: m.avgKwh, failures: m.failures,
        // Recargas válidas por dia: do primeiro ao último dia com recarga no período (mesma regra de "Média por dia").
        perDay: m.sessions / (daysCovered(valid) || 1),
        daily: dailySeries(row.charges)
      };
    }).sort((a, b) => b.revenue - a.revenue || String(a.station).localeCompare(String(b.station), "pt-BR"));

    // Todas as linhas (incluidas ou nao) com origem da regra, para auditoria.
    const chargerTable = visibleRows.map(row => ({
      workId: row.workId, workName: row.workName, station: row.station, kind: row.kind, included: row.included,
      ruleSource: row.ruleSource, model: row.included ? modelOf(row) : "", sessions: row.charges.filter(isExecutedCharge).length, attempts: row.count, energy: row.energy,
      revenue: row.revenue, clients: clientsOf(row.charges)
    }));

    // Ranking de unidades com ocupacao (unitOccupancyMarkup do original).
    const accessMonthKeys = isMonthView && currentGeneralMonth ? [currentGeneralMonth] : sourceMonths;
    const units = visibleRows.filter(row => row.included)
      .sort((a, b) => b.revenue - a.revenue || String(a.stationName || a.workName).localeCompare(String(b.stationName || b.workName), "pt-BR"))
      .map(unit => {
        const occ = stationOccupancyForMonths(unit, accessMonthKeys, "mtd");
        const band = occupationBand(occ.pct);
        const valid = (unit.charges || []).filter(isExecutedCharge);
        return { perDay: valid.length / (daysCovered(valid) || 1), validSessions: valid.length, workId: unit.workId, workName: unit.workName, station: unit.stationName || unit.workName, kind: unit.kind, model: modelOf(unit),
          revenue: unit.revenue, sessions: valid.length, attempts: unit.count, energy: unit.energy, clients: clientsOf(unit.charges || []), occupancy: occ.pct, occupancyHours: occ.hours,
          band: band.label, bandClass: band.className, lastDate: iso(unit.lastDate) };
      });

    const monthly = sourceMonths.map(mk => {
      const monthCharges = sourceUbyCharges.filter(charge => chargeMonthKey(charge) === mk);
      const own = sourceIncluded.filter(isOwnedUbyRow).flatMap(r => r.charges).filter(charge => chargeMonthKey(charge) === mk);
      return { key: mk, label: monthLabel(mk), revenue: sumBy(monthCharges, c => c.revenue), energy: sumBy(monthCharges, c => c.energyKWh),
        sessions: monthCharges.filter(isExecutedCharge).length, ownRevenue: sumBy(own, c => c.revenue) };
    });

    const days = dailySeries(allUbyCharges, sourceUbyCharges);
    const networkValid = allUbyCharges.filter(isExecutedCharge);
    const dates = allUbyCharges.map(charge => charge.startDate).filter(Boolean);
    const firstPeriod = windows.length ? new Date(Math.min(...windows.map(w => w.start).filter(Boolean))) : (dates.length ? new Date(Math.min(...dates)) : null);
    const lastPeriod = windows.length ? new Date(Math.max(...windows.map(w => w.end).filter(Boolean))) : (dates.length ? new Date(Math.max(...dates)) : null);
    const occBand = occupationBand(totalOcc);

    return {
      period: {
        monthKey: isMonthView ? currentGeneralMonth : "",
        label: monthFallbackToAccumulated ? `Acumulado (sem recargas em ${monthLabel(currentGeneralMonth)})` : (isMonthView ? monthLabel(currentGeneralMonth) : "Acumulado"),
        isLatest: isMonthView && currentGeneralMonth === latestMonth,
        start: iso(firstPeriod), end: iso(lastPeriod), months: sourceMonths, latestMonth
      },
      network: {
        revenue, energy, sessions: networkOps.sessions, attempts: totalCharges, failures: networkOps.failures, clients: networkOps.clients, chargers: included.length,
        validSessions: networkValid.length, perDay: networkValid.length / (daysCovered(networkValid) || 1), daysCovered: daysCovered(networkValid),
        units: new Set(included.map(row => row.workId)).size, occupancy: totalOcc, occupancyBand: occBand.label, occupancyRange: occBand.range,
        ownRevenue: dc.revenue + ac.revenue, projectedRevenue: sumBy(forecasts, f => f.projectedRevenue),
        projectedEnergy: sumBy(forecasts, f => f.projectedEnergy), projectionUnits: forecasts.length, projectionMonth,
        acdc: { ...generalAcDcStats(allUbyCharges), acCharges: networkValid.filter(c => chargerKind(c) === "ac").length, dcCharges: networkValid.filter(c => chargerKind(c) === "dc").length }
      },
      daily: dailyResult(days),
      dc, ac,
      partners: { chargers: partnerRows.length, sessions: partnerCharges.filter(isExecutedCharge).length, revenue: partnerRevenue, royalty: partnerRoyalty,
        rows: partnerRows.map(row => ({ station: row.stationName, workName: row.workName, revenue: row.revenue, sessions: row.charges.filter(isExecutedCharge).length,
          royaltyPct: Number(financeSettingsForUbyRow(row, financeScopeMonth).ubyRoyaltyPct || 0) })) },
      dcComparison, chargerTable, units, monthly, days, health: health(allUbyCharges)
    };
  }

  // ---------------------------------------------------------------------
  // Resultado por carregador e por operação (barras, estilo painel Spott) para qualquer intervalo.
  // range: { start: 'YYYY-MM-DD', end: 'YYYY-MM-DD' } inclusivo, horário local.
  // Soma com summarizeUbyChargerRow (mesma regra do comando) e compara com o
  // período imediatamente anterior de mesmo tamanho. Ordem: UBY primeiro,
  // parceiros, depois P3 (só gestão / sociedade) e o que está fora da UBY.
  // ---------------------------------------------------------------------
  function companyResults(range = {}) {
    const parse = (value, endOfDay) => {
      const [y, m, d] = String(value || "").split("-").map(Number);
      return y && m && d ? (endOfDay ? new Date(y, m - 1, d, 23, 59, 59, 999) : new Date(y, m - 1, d, 0, 0, 0, 0)) : null;
    };
    const rows = getUbyChargerRows(getGeneralUnitData());
    const dates = rows.flatMap(row => row.charges || []).map(c => c.startDate).filter(d => d instanceof Date && !Number.isNaN(d.getTime()));
    const bounds = dates.length ? { first: iso(new Date(Math.min(...dates))), last: iso(new Date(Math.max(...dates))) } : null;
    const start = parse(range.start, false);
    const endDay = parse(range.end, false);
    if (!start || !endDay || endDay < start) return { bounds, groups: [], range: null };
    // Período anterior único (comparisonWindow): em andamento, os dois lados param no mesmo dia e horário.
    const unit = ["mes", "semana", "dia"].includes(range.unit) ? range.unit : "intervalo";
    const win = comparisonWindow(start, new Date(endDay.getFullYear(), endDay.getMonth(), endDay.getDate() + 1), unit);
    const end = win.end, prevStart = win.prevStart, prevEnd = win.prevEnd;
    const lastIn = new Date(Math.max(start.getTime(), end.getTime() - 1));
    const monthKey = `${lastIn.getFullYear()}-${String(lastIn.getMonth() + 1).padStart(2, "0")}`;

    const units = rows.map(row => {
      const cur = opMetrics((row.charges || []).filter(c => chargeIn(c, start, end)));
      const prev = opMetrics((row.charges || []).filter(c => chargeIn(c, prevStart, prevEnd)));
      const model = row.included ? normalizeOperationModel(financeSettingsForUbyRow(row, monthKey).operationModel) : "";
      return { power: Number(workPowerById(row.workId, { start, end: lastIn }) || 0), workId: row.workId, workName: row.workName, station: row.station, kind: row.kind, included: row.included, model,
        revenue: cur.revenue, energy: cur.energy, sessions: cur.sessions, valid: cur.sessions, attempts: cur.attempts, failures: cur.failures, clients: cur.clients,
        prevRevenue: prev.revenue, prevEnergy: prev.energy, prevSessions: prev.sessions, prevAttempts: prev.attempts };
    }).filter(u => u.attempts || u.prevAttempts);

    const GROUPS = [
      { id: "uby", label: "Operação UBY", note: "ativos próprios UBY", test: u => u.included && !["third_party_management", "management_only", "p3_society"].includes(u.model) },
      { id: "partner", label: "Parceiros", note: "modelo parceria · royalty UBY", test: u => u.included && u.model === "third_party_management" },
      { id: "p3", label: "Só gestão P3", note: "gestão ou sociedade P3 · fora da UBY", test: u => u.included && ["management_only", "p3_society"].includes(u.model) },
      { id: "outside", label: "Fora da operação UBY", note: "carregadores não classificados na UBY", test: u => !u.included }
    ];
    const groups = GROUPS.map(g => {
      const list = units.filter(g.test).sort((a, b) => b.revenue - a.revenue);
      const sum = key => list.reduce((s, u) => s + Number(u[key] || 0), 0);
      return { id: g.id, label: g.label, note: g.note, units: list, revenue: sum("revenue"), energy: sum("energy"), sessions: sum("sessions"), attempts: sum("attempts"),
        failures: sum("failures"), prevRevenue: sum("prevRevenue"), prevEnergy: sum("prevEnergy"), prevSessions: sum("prevSessions") };
    }).filter(g => g.units.length);
    // end/prevEnd são exclusivos; last/prevLast = último instante incluído (para mostrar na tela).
    return { bounds, groups, range: { start: iso(start), end: iso(end), last: iso(lastIn), prevStart: iso(prevStart), prevEnd: iso(prevEnd),
      prevLast: iso(new Date(prevEnd.getTime() - 1)), cut: win.live, cutTime: win.cutTime, label: win.label } };
  }

  // ---------------------------------------------------------------------
  // Acompanhamento do dia por carregador: ocupação e faturamento hora a hora.
  // dayKey 'YYYY-MM-DD' (padrão = último dia com recarga). Ocupação do dia com a
  // mesma regra do motor (energia ÷ potência × horas disponíveis da estação no dia,
  // até agora se for hoje). Curva horária: energia e receita de cada sessão válida
  // espalhadas entre início e fim; ocupação da hora = kWh da hora ÷ potência.
  // ---------------------------------------------------------------------
  function dayTracking(dayKey) {
    const rows = getUbyChargerRows(getGeneralUnitData());
    const valid = d => d instanceof Date && !Number.isNaN(d.getTime());
    const dayKeys = [...new Set(rows.flatMap(row => row.charges || []).map(c => c.startDate).filter(valid)
      .map(d => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`))].sort();
    const key = dayKey && /^\d{4}-\d{2}-\d{2}$/.test(dayKey) ? dayKey : dayKeys.at(-1);
    if (!key) return { dayKeys, day: null, units: [] };
    const [y, m, d] = key.split("-").map(Number);
    const dayStart = new Date(y, m - 1, d), dayEnd = new Date(y, m - 1, d + 1);
    const prevStart = new Date(y, m - 1, d - 1);
    // Dia em andamento: compara com o dia anterior até o mesmo horário (mesma regra das outras telas).
    const win = comparisonWindow(dayStart, dayEnd, "dia");
    const prevEnd = win.prevEnd;
    const now = new Date();
    const isToday = now >= dayStart && now < dayEnd;
    const capEnd = isToday ? now : dayEnd;
    const monthKey = key.slice(0, 7);
    const inDay = (c, a, b) => valid(c.startDate) && c.startDate >= a && c.startDate < b;

    // points = quantos carros o ponto atende ao mesmo tempo (maior entre carregadores e conectores cadastrados).
    const spread = (charges, power, points = 1) => {
      const hours = Array.from({ length: 24 }, () => ({ revenue: 0, energy: 0, busyMin: 0, starts: 0 }));
      charges.filter(isExecutedCharge).forEach(c => {
        const start = c.startDate;
        // Recargas que começaram nesta hora (para o balão do gráfico hora a hora).
        if (start >= dayStart && start < dayEnd) hours[start.getHours()].starts += 1;
        const end = valid(c.endDate) && c.endDate > start ? c.endDate : new Date(start.getTime() + Math.max(durToHours(c.duration), 1 / 60) * 3_600_000);
        const total = end - start;
        for (let h = start.getHours(); h < 24; h++) {
          const hs = new Date(y, m - 1, d, h), he = new Date(y, m - 1, d, h + 1);
          if (hs >= end) break;
          const ov = Math.min(end, he) - Math.max(start, hs);
          if (ov <= 0) continue;
          const share = ov / total;
          hours[h].revenue += Number(c.revenue || 0) * share;
          hours[h].energy += Number(c.energyKWh || 0) * share;
          hours[h].busyMin += ov / 60000;
        }
      });
      // use = % da capacidade do ponto com carro conectado: minutos conectados ÷ (60 × pontos de recarga).
      // Antes dividia só por 60: um carro a hora inteira já dava 100% num ponto com 5 carregadores.
      // occupancy = kWh da hora ÷ potência (regra de energia).
      const cap = 60 * Math.max(1, Number(points) || 1);
      return hours.map(x => ({ revenue: x.revenue, energy: x.energy, starts: x.starts, busyMin: Math.min(x.busyMin, cap), points: Math.max(1, Number(points) || 1),
        use: Math.min(x.busyMin, cap) / cap * 100, occupancy: power > 0 ? Math.min(x.energy / power * 100, 100) : 0 }));
    };

    // Origem de cada recarga (plataforma que vendeu): Spott, Raio, Move...
    // Move não grava a plataforma: vem pelo arquivo "relatorio-recargas" ou pelo tipo de pagamento.
    const originOf = c => {
      const direct = safeText(c.sourcePlatform || c.platform).trim();
      if (direct) return direct;
      const pt = safeText(c.paymentType).trim().toLowerCase(), file = safeText(c._file);
      if (pt === "spott" || /lista-de-transacoes/i.test(file)) return "Spott";
      if (pt === "raio" || /^raio:/i.test(safeText(c.id)) || /fechamento/i.test(file)) return "Raio";
      if (/relatorio-recargas/i.test(file) || /^(wallet|pagbank)/i.test(pt)) return "Move";
      return "Outra";
    };
    const originsOf = charges => {
      const m = new Map();
      charges.forEach(c => {
        const k = originOf(c);
        const g = m.get(k) || { origin: k, revenue: 0, sessions: 0 };
        g.revenue += Number(c.revenue || 0); if (isExecutedCharge(c)) g.sessions += 1;
        m.set(k, g);
      });
      return [...m.values()].filter(g => g.revenue > 0 || g.sessions > 0).sort((a, b) => b.revenue - a.revenue);
    };

    const GROUP = u => !u.included ? "outside" : u.model === "third_party_management" ? "partner"
      : ["management_only", "p3_society"].includes(u.model) ? "p3" : "uby";

    const units = rows.map(row => {
      const all = (row.charges || []).map(hydrateCharge);
      const today = all.filter(c => inDay(c, dayStart, dayEnd));
      const before = all.filter(c => inDay(c, prevStart, prevEnd));
      // Entra todo carregador que operou nos últimos 35 dias (parado hoje também conta na capacidade da rede).
      // Antes era "no mês": na virada do mês os pontos sumiam até a 1ª recarga e a ocupação saía alta (Eduardo, 02/01/2027).
      if (!today.length && !before.length && !all.some(c => valid(c.startDate) && c.startDate >= new Date(y, m - 1, dayStart.getDate() - 35) && c.startDate < dayEnd)) return null;
      const station = row.stationName || row.station;
      const cur = opMetrics(today), prev = opMetrics(before);
      const config = stationAvailabilityFor(row.workId, station, row.workName);
      const power = Number(workPowerById(row.workId, { start: dayStart, end: capEnd }) || 0);
      const hoursAvail = stationAvailableHours(config, dayStart, capEnd);
      const prevHours = stationAvailableHours(config, prevStart, dayStart);
      // Capacidade com a potência de cada dia (o dia anterior pode ser de antes de uma troca de potência).
      const capNow = capacityKWhFor(row.workId, config, dayStart, capEnd, power);
      const capPrev = capacityKWhFor(row.workId, config, prevStart, prevEnd, power);
      const model = row.included ? normalizeOperationModel(financeSettingsForUbyRow(row, monthKey).operationModel) : "";
      const u = { workId: row.workId, workName: row.workName, station, kind: row.kind, included: row.included, model, power, equip: equipmentAt(row.workId, station, config, dayEnd.getTime() - 1),
        revenue: cur.revenue, energy: cur.energy, sessions: cur.sessions, valid: cur.valid, attempts: cur.attempts, failures: cur.failures,
        clients: cur.clients, hoursAvail, maxKWh: capNow,
        occupancy: capNow > 0 ? cur.energy / capNow * 100 : 0,
        prevRevenue: prev.revenue, prevEnergy: prev.energy, prevSessions: prev.sessions, prevValid: prev.valid, prevAttempts: prev.attempts, prevMaxKWh: capPrev,
        prevOccupancy: capPrev > 0 ? prev.energy / capPrev * 100 : 0,
        origins: originsOf(today),
        lastStart: iso(today.map(c => c.startDate).filter(valid).sort((a, b) => b - a)[0] || null),
        points: Math.max(1, Number(config.acChargers || 0) + Number(config.dcChargers || 0), Number(config.acPlugs || 0) + Number(config.dcPlugs || 0)),
        hourly: spread(today, power, Math.max(1, Number(config.acChargers || 0) + Number(config.dcChargers || 0), Number(config.acPlugs || 0) + Number(config.dcPlugs || 0))) };
      u.units = perUnit(today, all, u.equip, config, capNow, dayEnd);
      if (movesOf(row.workId, station).length) u.points = Math.max(1, u.equip.ac + u.equip.dc);
      u.group = GROUP(u);
      return u;
    }).filter(Boolean).sort((a, b) => b.revenue - a.revenue);

    // Números do dia da rede por escopo, com a mesma regra do Resultado do dia
    // (dailyOperationalRows: só sessões válidas; falhas à parte; cliente novo pelo histórico).
    const rowGroup = row => {
      const model = row.included ? normalizeOperationModel(financeSettingsForUbyRow(row, monthKey).operationModel) : "";
      return GROUP({ included: row.included, model });
    };
    const networkFor = test => {
      const history = rows.filter(row => test(rowGroup(row))).flatMap(row => (row.charges || []).map(hydrateCharge));
      const scoped = history.filter(c => inDay(c, dayStart, dayEnd) || inDay(c, prevStart, prevEnd));
      const days = dailySeries(scoped, history);
      const pick = k => { const r = days.find(x => x.key === k); return r ? { revenue: r.revenue, energy: r.energy, sessions: r.sessions, clients: r.clients, newClients: r.newClients, failures: r.failures } : null; };
      const prevKeyDay = `${prevStart.getFullYear()}-${String(prevStart.getMonth() + 1).padStart(2, "0")}-${String(prevStart.getDate()).padStart(2, "0")}`;
      return { day: pick(key) || { revenue: 0, energy: 0, sessions: 0, clients: 0, newClients: 0, failures: 0 }, previous: pick(prevKeyDay),
        origins: originsOf(history.filter(c => inDay(c, dayStart, dayEnd))) };
    };
    const network = { uby: networkFor(g => g === "uby"), partner: networkFor(g => g === "partner"), geral: networkFor(() => true) };

    const idx = dayKeys.indexOf(key);
    return { dayKeys, network, day: { key, date: iso(dayStart), isToday, compareLabel: win.label, nowHour: isToday ? now.getHours() + now.getMinutes() / 60 : 24,
      prevKey: idx > 0 ? dayKeys[idx - 1] : null, nextKey: idx >= 0 && idx < dayKeys.length - 1 ? dayKeys[idx + 1] : null }, units };
  }

  // Serie diaria com a mesma regra de dailyOperationalRows (falhas separadas).
  // Faturamento e energia do dia = soma de todas as linhas das planilhas (inclusive a
  // falha que cobrou algo), igual ao financeiro; recargas e clientes seguem só as válidas.
  function dailySeries(charges, history = charges) {
    const sums = {};
    charges.forEach(c => {
      if (!(c.startDate instanceof Date) || Number.isNaN(c.startDate.getTime())) return;
      const k = chargeDayKeyFromDate(c.startDate);
      const x = sums[k] || (sums[k] = { revenue: 0, energy: 0 });
      x.revenue += Number(c.revenue || 0); x.energy += Number(c.energyKWh || 0);
    });
    return dailyOperationalRows(charges, history).map(row => ({
      key: row.key, label: row.label, date: iso(row.date), revenue: sums[row.key]?.revenue || 0, energy: sums[row.key]?.energy || 0,
      sessions: row.count, clients: row.clientCount, newClients: row.newClientCount, failures: row.failed
    }));
  }

  function dailyResult(days) {
    const withMovement = days.filter(d => d.sessions > 0 || d.failures > 0);
    const last = withMovement.at(-1) || null;
    if (!last) return { hasData: false };
    const index = days.findIndex(d => d.key === last.key);
    const previous = index > 0 ? days[index - 1] : null;
    return { hasData: true, day: last, previous };
  }

  // Saude operacional: tentativas, falhas, sessoes curtas/zeradas e motivos.
  function health(charges) {
    const clean = cleanOperationStats(charges);
    const reasons = new Map();
    charges.forEach(charge => {
      const issue = rechargeControlIssue(charge);
      if (!issue) return;
      const label = issue.type === "near_zero" ? "Energia e faturamento próximos de zero" : String(issue.label || "Falha").slice(0, 80);
      reasons.set(label, (reasons.get(label) || 0) + 1);
    });
    return {
      attempts: clean.total, valid: clean.executed.length, failed: clean.failed.length, shortOrZero: clean.shortOrZero.length,
      validPct: clean.validPct, avgPower: clean.avgPower,
      reasons: [...reasons.entries()].map(([label, count]) => ({ label, count })).sort((a, b) => b.count - a.count).slice(0, 8)
    };
  }

  // ---------------------------------------------------------------------
  // Unidades: todas as estacoes (inclusive fora da operacao UBY), por periodo.
  // ---------------------------------------------------------------------
  function stations(monthKey) {
    const unitData = getGeneralUnitData();
    const rows = getGeneralStationRows(monthKey ? filterGeneralUnitDataByMonth(unitData, monthKey, true) : unitData);
    const monthKeys = monthKey ? [monthKey] : [...new Set(getAllGeneralCharges(unitData).map(chargeMonthKey).filter(k => k !== "unknown"))].sort();
    const uby = getUbyChargerRows(unitData);
    return rows.map(row => {
      const occ = stationOccupancyForMonths(row, monthKeys, "mtd");
      const m = opMetrics(row.charges || []);
      const match = uby.find(u => String(u.workId) === String(row.workId) && normalizeStationForCompare(u.station) === normalizeStationForCompare(row.stationName));
      const kinds = [...new Set((row.charges || []).map(chargerKind))];
      return {
        workId: row.workId, workName: row.workName, station: row.stationName, revenue: m.revenue, energy: m.energy,
        sessions: m.sessions, attempts: m.attempts, clients: m.clients, avgTicket: m.avgTicket, occupancy: occ.pct, power: occ.power,
        hours: occ.hours, maxKWh: occ.maxKWh, occEnergy: occ.energy, band: occupationBand(occ.pct).label, bandClass: occupationBand(occ.pct).className,
        valid: m.valid, failures: m.failures, availability: m.validPct,
        kind: match?.kind || (kinds.includes("dc") ? "dc" : kinds[0] || "unknown"), included: match ? !!match.included : false,
        model: match ? normalizeOperationModel(financeSettingsForUbyRow(match, monthKey || "").operationModel) : "",
        lastDate: iso(row.lastDate), files: (row.files || []).length
      };
    });
  }

  // ---------- Quantos carregadores o ponto tinha em cada data ----------
  // Regra (Eduardo, 02/01/2027: "tiramos 1 do Sabará e levamos pro Jardins, tem que ser automático a partir da troca"):
  //  1. vale o cadastro do ponto (Parâmetros → carregadores e conectores);
  //  2. se as planilhas mostram mais unidades trabalhando ao mesmo tempo do que o cadastro, valem as planilhas;
  //  3. mudança de lugar: um ponto passa a ter uma unidade a mais e outro da mesma rede, que tinha mais de uma, fica com
  //     uma a menos. A partir da 1ª recarga no lugar novo, os dois pontos mudam; antes dela continua como era.
  // Unidade parada não some: sem um ponto que a tenha recebido, continua contando pelo cadastro.
  const DAY_MS = 86_400_000;
  const timeOf = c => c.startDate instanceof Date ? c.startDate.getTime() : NaN;
  const providerName = c => normalizeStationForCompare(String(c.rawStation || c._sourceStation || "").replace(/^\s*raio\s*\|\s*/i, ""));
  // DC e AC no mesmo ponto: o tipo vem da recarga; com um tipo só no cadastro, é ele.
  const kindIn = (c, config) => { const ac = Number(config?.acChargers || 0), dc = Number(config?.dcChargers || 0); return ac && !dc ? "ac" : dc && !ac ? "dc" : chargerKind(c) === "ac" ? "ac" : "dc"; };
  // O provedor numera as estações do mesmo ponto ("Sabará 1", "Sabará 2", "Jardins 2")?
  const isNumbered = charges => { const names = new Set(charges.map(providerName).filter(Boolean)); return names.size > 1 && [...names].some(n => / \d$/.test(n)); };
  // Identidade da unidade: { key, no } (no = número conhecido) ou null quando a planilha não diz qual foi.
  function unitOfCharge(c, numbered) {
    if (numbered) { const name = providerName(c); return name ? { key: name, no: Number(/ (\d)$/.exec(name)?.[1] || 0) } : null; }
    const id = /^c([^|]+)\|/.exec(connectorIdentity(c).key)?.[1];
    return !id ? null : id.startsWith("id") ? { key: id.slice(2), no: 0, tail: id.slice(-3) } : { key: id, no: Number(id) || 0 };
  }
  // Máximo de unidades em atividade ao mesmo tempo no intervalo (nome que substitui outro não conta a mais).
  function atOnce(spans, from, to) {
    const edges = spans.map(s => [Math.max(s.first, from), Math.min(s.last, to)]).filter(([a, b]) => a <= b).flatMap(([a, b]) => [[a, 1], [b, -1]]).sort((x, y) => x[0] - y[0] || y[1] - x[1]);
    let open = 0, max = 0;
    edges.forEach(([, d]) => { open += d; if (open > max) max = open; });
    return max;
  }
  const currentMonthKey = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`; };
  let fleetCache = null;
  function fleet() {
    const unitData = getGeneralUnitData();
    if (fleetCache?.unitData === unitData) return fleetCache;
    const spots = [];
    getGeneralStationRows(unitData).forEach(row => {
      const config = stationAvailabilityFor(row.workId, row.stationName, row.workName), all = (row.charges || []).filter(c => Number.isFinite(timeOf(c)));
      const numbered = isNumbered(all);
      ["dc", "ac"].forEach(kind => {
        const own = all.filter(c => kindIn(c, config) === kind), base = Number((kind === "ac" ? config?.acChargers : config?.dcChargers) || 0);
        if (!own.length && !base) return;
        const map = new Map();
        own.forEach(c => { const u = unitOfCharge(c, numbered), t = timeOf(c); if (!u) return; const s = map.get(u.key); if (!s) map.set(u.key, { first: t, last: t }); else { s.first = Math.min(s.first, t); s.last = Math.max(s.last, t); } });
        const times = own.map(timeOf);
        spots.push({ workId: String(row.workId), station: row.stationName, name: normalizeStationForCompare(row.stationName), kind, base, spans: [...map.values()], start: times.length ? times.reduce((a, b) => Math.min(a, b)) : Infinity });
      });
    });
    const moves = [], family = s => s.name.split(" ")[0];
    spots.forEach(to => to.spans.slice().sort((a, b) => a.first - b.first).forEach(s => {
      const F = s.first;
      if (F - to.start < 20 * DAY_MS || atOnce(to.spans, F, Infinity) <= atOnce(to.spans, -Infinity, F - 1)) return;
      const from = spots.find(a => a !== to && a.kind === to.kind && family(a) === family(to) && !moves.some(m => m.from === a) && a.start < F
        && atOnce(a.spans, -Infinity, F - 1) > Math.max(1, atOnce(a.spans, F, Infinity)) && atOnce(a.spans, F - 90 * DAY_MS, F - 1) > 0);
      if (from) { const d = new Date(F); moves.push({ at: new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime(), from, to, kind: to.kind }); }
    }));
    return (fleetCache = { unitData, spots, moves });
  }
  const spotsOf = (workId, station) => { const name = normalizeStationForCompare(station); return fleet().spots.filter(s => s.workId === String(workId) && s.name === name); };
  const movesOf = (workId, station) => { const own = spotsOf(workId, station); return fleet().moves.filter(m => own.includes(m.from) || own.includes(m.to)).sort((a, b) => a.at - b.at); };
  function countAt(spot, when) {
    const cuts = fleet().moves.filter(m => m.from === spot || m.to === spot).map(m => m.at).sort((a, b) => a - b);
    if (!cuts.length) return Math.max(spot.base, atOnce(spot.spans, when - 45 * DAY_MS, when), 1);
    const start = cuts.filter(c => c <= when).at(-1) ?? -Infinity, end = cuts.find(c => c > when) ?? Infinity;
    return Math.max(1, atOnce(spot.spans, start, end - 1));
  }
  // { ac, dc, dcPlugs } do ponto na data (fim do período mostrado).
  function equipmentAt(workId, station, config, when) {
    const own = spotsOf(workId, station), n = kind => { const s = own.find(x => x.kind === kind); return s ? countAt(s, when) : 0; };
    const dc = n("dc"), perDc = Number(config?.dcChargers) > 0 && Number(config?.dcPlugs) > 0 ? config.dcPlugs / config.dcChargers : 0;
    return { ac: n("ac"), dc, dcPlugs: Math.round(dc * perDc) };
  }

  // Ocupação e faturamento de cada unidade do ponto no período, na ordem do desenho (DC, depois AC).
  // Devolve null se alguma recarga vier sem a unidade ou se aparecerem mais unidades do que o ponto tinha:
  // melhor não separar do que atribuir errado. Com DC e AC juntos a ocupação por unidade fica em branco,
  // porque o cadastro tem a potência do ponto inteiro, não a de cada tipo.
  function perUnit(charges, history, equip, config, maxKWh, end) {
    const total = equip.dc + equip.ac, mixed = equip.dc > 0 && equip.ac > 0, past = history || [];
    if (total < 2) return null;
    const numbered = isNumbered(past), out = [], from = end.getTime() - 45 * DAY_MS;
    for (const kind of ["dc", "ac"]) {
      const n = equip[kind];
      if (!n) continue;
      const own = charges.filter(c => kindIn(c, config) === kind), tag = mixed ? kind.toUpperCase() : "Carregador";
      const push = (label, list) => { const m = opMetrics(list); out.push({ label, kind, revenue: m.revenue, energy: m.energy, sessions: m.valid, failures: m.failures, occupancy: mixed || maxKWh === null ? null : maxKWh > 0 ? m.energy / (maxKWh / total) * 100 : 0 }); };
      if (n === 1) { push(mixed ? tag : `${tag} 1`, own); continue; }
      const found = new Map();
      for (const c of own) { const u = unitOfCharge(c, numbered); if (!u) return null; found.set(u.key, { ...u, t: Infinity }); }
      if (found.size > n) return null;
      const known = new Map();
      past.forEach(c => {
        const t = timeOf(c);
        if (!(t >= from && t < end.getTime()) || kindIn(c, config) !== kind) return;
        const u = unitOfCharge(c, numbered); if (u && !found.has(u.key) && !(known.get(u.key)?.t > t)) known.set(u.key, { ...u, t });
      });
      [...known.values()].sort((a, b) => b.t - a.t).slice(0, n - found.size).forEach(u => found.set(u.key, u));
      const list = [...found.values()], used = new Set(list.map(u => u.no).filter(Boolean));
      while (list.length < n) list.push({ key: "", no: 0 }); // unidade do cadastro sem recarga recente
      const free = () => { let k = 1; while (used.has(k)) k++; used.add(k); return k; };
      list.sort((a, b) => a.key.localeCompare(b.key, "pt-BR", { numeric: true })).map(u => ({ ...u, n: u.no || (u.tail ? 0 : free()) }))
        .sort((a, b) => (a.n || 99) - (b.n || 99)).forEach(u => push(u.n ? `${tag} ${u.n}` : `Final ${u.tail}`, u.key ? own.filter(c => unitOfCharge(c, numbered).key === u.key) : []));
    }
    return out;
  }

  function stationDetail(workId, stationName, monthKey) {
    const unitData = getGeneralUnitData();
    const scoped = monthKey ? filterGeneralUnitDataByMonth(unitData, monthKey, true) : unitData;
    const row = getGeneralStationRows(scoped).find(r => String(r.workId) === String(workId) && normalizeStationForCompare(r.stationName) === normalizeStationForCompare(stationName));
    if (!row) return null;
    const history = getGeneralStationRows(unitData).find(r => String(r.workId) === String(workId) && normalizeStationForCompare(r.stationName) === normalizeStationForCompare(stationName));
    const charges = row.charges || [];
    const metrics = opMetrics(charges);
    const monthKeys = monthKey ? [monthKey] : [...new Set((history?.charges || []).map(chargeMonthKey).filter(k => k !== "unknown"))].sort();
    const occ = stationOccupancyForMonths(row, monthKeys, "mtd");
    const config = stationAvailabilityFor(row.workId, row.stationName, row.workName);
    // Número de unidades no fim do período (hoje, no mês atual e no acumulado) e as unidades com os números do período.
    const past = history?.charges || charges, lastMonth = monthKeys.at(-1) || "";
    const until = monthKey && lastMonth < currentMonthKey() ? new Date(Number(lastMonth.slice(0, 4)), Number(lastMonth.slice(5, 7)), 1) : new Date();
    const equip = equipmentAt(row.workId, row.stationName, config, until.getTime() - 1);
    // Carregador que chegou ou saiu no meio do período: as unidades não tiveram o mesmo tempo, então a ocupação de cada uma fica em branco.
    const since = charges.map(timeOf).filter(Number.isFinite).reduce((a, b) => Math.min(a, b), Infinity);
    const midway = movesOf(row.workId, row.stationName).some(m => m.at > since + 3 * DAY_MS && m.at < until.getTime());
    const units = perUnit(charges, past, equip, config, midway ? null : occ.maxKWh, until);
    const dcGroups = dcConnectorGroups(charges), same = equip.ac > 0 && equip.dc > 0;
    // Só DC: por conector, como sempre. Com AC (sozinho ou junto do DC): por unidade.
    const groups = dcGroups.length && !same ? dcGroups : (units || []).map(u => ({ label: u.label, count: u.sessions, energy: u.energy, revenue: u.revenue, failed: u.failures }));
    const connectors = groups.map(g => ({ label: g.label,
      sessions: g.charges ? g.charges.filter(isExecutedCharge).length : g.count || 0, attempts: g.charges?.length || g.count || 0,
      energy: g.energy ?? sumBy(g.charges || [], c => c.energyKWh), revenue: g.revenue ?? sumBy(g.charges || [], c => c.revenue),
      failures: g.failed ?? (g.charges || []).filter(isFailedCharge).length,
      names: [...(g.names || [])], platforms: [...(g.platforms?.values() || [])] }));
    const histMonths = [...new Set((history?.charges || []).map(chargeMonthKey).filter(k => k !== "unknown"))].sort();
    const moves = movesOf(row.workId, row.stationName).filter(m => m.at < until.getTime()).map(m => { const came = spotsOf(row.workId, row.stationName).includes(m.to); return { at: iso(new Date(m.at)), came, kind: m.kind, other: (came ? m.from : m.to).station }; });
    return {
      units, moves,
      workId: row.workId, workName: row.workName, station: row.stationName, equip, power: occ.power, schedule: stationScheduleLabel(config),
      occupancy: occ.pct, hours: occ.hours, band: occupationBand(occ.pct).label,
      metrics: { revenue: metrics.revenue, energy: metrics.energy, sessions: metrics.sessions, attempts: metrics.attempts, clients: metrics.clients, avgTicket: metrics.avgTicket,
        revenuePerKwh: metrics.revenuePerKwh, avgKwh: metrics.avgKwh, avgDuration: formatRechargeDuration(metrics.avgDuration),
        idleValue: metrics.idleValue, failed: metrics.failures, valid: metrics.valid, shortOrZero: metrics.shortOrZero },
      connectors, days: dailySeries(charges, history?.charges || charges), health: health(charges),
      monthly: histMonths.map(mk => { const c = (history?.charges || []).filter(ch => chargeMonthKey(ch) === mk); return { key: mk, label: monthLabel(mk), revenue: sumBy(c, x => x.revenue), energy: sumBy(c, x => x.energyKWh), sessions: c.filter(isExecutedCharge).length, attempts: c.length }; }),
      sessions: charges.slice().sort((a, b) => (b.startDate || 0) - (a.startDate || 0)).map(sessionRow),
      breakdown: chargeBreakdown(charges)
    };
  }

  // Clientes, tarifas praticadas e meios de pagamento de um carregador (usuário, 11/11/2026: "por carregador o
  // kWh das recargas de cada cliente, agora estamos com tarifas variáveis, qual meio de pagamento").
  // R$ e kWh = soma de todas as linhas (faturamento = soma das planilhas); recargas contam só as válidas.
  // Forma de pagamento: coluna "Forma de pagamento" da planilha nova da Spott (nov/2026), gateway da Raio,
  // "Forma de Pagamento" da Go Grid. Importações anteriores não têm a coluna: ficam como "Não informado".
  const PAY_LABEL = { CARTAO: "Cartão", CARTEIRA: "Carteira", APPLE_PAY: "Apple Pay", GOOGLE_PAY: "Google Pay", PIX: "Pix", WALLET: "Carteira", PAGBANK_CARD: "Cartão", RFID: "RFID" };
  function paymentMethodOf(c) {
    const raw = safeText(c.paymentMethod).trim() || (/^raio/i.test(safeText(c.rawStatus)) ? (safeText(c.rawStatus).split("·")[1] || "").trim() : "");
    if (!raw || /resumo di/i.test(raw)) return "Não informado";
    const key = raw.normalize("NFD").replace(/[̀-ͯ]/g, "").toUpperCase().replace(/\s+/g, "_");
    return PAY_LABEL[key] || (/stripe|card|cart/i.test(raw) ? "Cartão" : /pix/i.test(raw) ? "Pix" : raw);
  }
  const isPriced = c => isExecutedCharge(c) && Number(c.energyKWh) >= 1 && Number(c.revenue) > 0;
  const isRaioCharge = c => /^raio$/i.test(String(c.paymentType || c.sourcePlatform || "").trim());
  // Dia local AAAA-MM-DD (as regras de taxa da Raio mudam por data).
  const localDayKey = d => d instanceof Date && !Number.isNaN(d.getTime()) ? `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}` : "";
  function chargeBreakdown(charges = []) {
    // Mesma identidade do resto da plataforma (une Raio × Spott, e-mail/telefone e ligações manuais).
    const clientKey = c => clientKeyFromCharge(c) || safeText(c.userEmail).trim().toLowerCase() || safeText(c.userName).trim().toLowerCase();
    const totals = { revenue: sumBy(charges, c => c.revenue), energy: sumBy(charges, c => c.energyKWh), sessions: charges.filter(isExecutedCharge).length,
      lines: charges.length, unknownMethod: charges.filter(c => paymentMethodOf(c) === "Não informado").length };
    const group = keyOf => {
      const map = new Map();
      charges.forEach(c => {
        const k = keyOf(c) || "Não informado";
        const g = map.get(k) || { label: k, sessions: 0, lines: 0, energy: 0, revenue: 0, clients: new Set() };
        g.lines++; if (isExecutedCharge(c)) g.sessions++;
        g.energy += Number(c.energyKWh || 0); g.revenue += Number(c.revenue || 0);
        const ck = clientKey(c); if (ck) g.clients.add(ck);
        map.set(k, g);
      });
      return [...map.values()].map(g => ({ ...g, clients: g.clients.size, perKwh: g.energy > 0 ? g.revenue / g.energy : 0,
        shareRevenue: totals.revenue > 0 ? g.revenue / totals.revenue * 100 : 0, shareEnergy: totals.energy > 0 ? g.energy / totals.energy * 100 : 0 }))
        .sort((a, b) => b.revenue - a.revenue);
    };
    const methods = group(paymentMethodOf);
    const triggers = group(c => safeText(c.trigger).trim());
    const operators = group(c => safeText(c.paymentType || c.sourcePlatform).trim());

    // Tarifa praticada = R$ ÷ kWh de cada recarga (válida, ≥ 1 kWh e com valor), em faixas de R$ 0,01.
    const priced = charges.filter(isPriced);
    const pricedEnergy = sumBy(priced, c => c.energyKWh);
    const tMap = new Map();
    const byHour = Array.from({ length: 24 }, (_, h) => ({ hour: h, energy: 0, revenue: 0, sessions: 0 }));
    const dayMap = new Map();
    priced.forEach(c => {
      const kwh = Number(c.energyKWh), rev = Number(c.revenue), p = rev / kwh, band = Math.round(p * 100) / 100;
      const t = tMap.get(band) || { price: band, sessions: 0, energy: 0, revenue: 0, hours: Array(24).fill(0), coupons: {}, first: null, last: null };
      t.sessions++; t.energy += kwh; t.revenue += rev;
      const cp = safeText(c.voucher).trim(); if (cp && cp !== "-") t.coupons[cp] = (t.coupons[cp] || 0) + 1;
      const d = new Date(c.startDate);
      if (!Number.isNaN(d.getTime())) {
        t.hours[d.getHours()]++; if (!t.first || d < t.first) t.first = d; if (!t.last || d > t.last) t.last = d;
        const b = byHour[d.getHours()]; b.energy += kwh; b.revenue += rev; b.sessions++;
        const dk = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
        const x = dayMap.get(dk) || { date: dk, energy: 0, revenue: 0, sessions: 0, min: Infinity, max: 0 };
        x.energy += kwh; x.revenue += rev; x.sessions++; x.min = Math.min(x.min, p); x.max = Math.max(x.max, p);
        dayMap.set(dk, x);
      }
      tMap.set(band, t);
    });
    const tariffs = [...tMap.values()].sort((a, b) => b.energy - a.energy).map(t => ({
      price: t.price, sessions: t.sessions, energy: t.energy, revenue: t.revenue, share: pricedEnergy > 0 ? t.energy / pricedEnergy * 100 : 0, hours: t.hours,
      coupon: Object.entries(t.coupons).sort((a, b) => b[1] - a[1])[0]?.[0] || "", first: iso(t.first), last: iso(t.last) }));
    const hourly = byHour.map(b => ({ hour: b.hour, sessions: b.sessions, energy: b.energy, perKwh: b.energy > 0 ? b.revenue / b.energy : null }));
    const daily = [...dayMap.values()].sort((a, b) => a.date.localeCompare(b.date)).map(x => ({ date: x.date, sessions: x.sessions, perKwh: x.revenue / x.energy, min: x.min, max: x.max }));

    // Clientes: kWh, R$ e tarifa média de cada um, com os meios de pagamento usados.
    const cMap = new Map();
    charges.forEach(c => {
      const k = clientKey(c) || "__sem__";
      const x = cMap.get(k) || { key: k, name: k === "__sem__" ? "Sem identificação (sem motorista na planilha)" : clientDisplayName(c), email: safeText(c.userEmail).trim(),
        vehicle: "", sessions: 0, lines: 0, energy: 0, revenue: 0, pricedEnergy: 0, pricedRevenue: 0, methods: {}, operators: {}, coupons: {}, first: null, last: null, minP: Infinity, maxP: 0 };
      // Cliente unido: mostra o nome mais completo e o e-mail de qualquer das plataformas.
      if (k !== "__sem__") { const nm = clientDisplayName(c); if (nm.length > x.name.length && !/^cliente sem nome$/i.test(nm)) x.name = nm; if (!x.email) x.email = safeText(c.userEmail).trim(); }
      x.lines++; if (isExecutedCharge(c)) x.sessions++;
      x.energy += Number(c.energyKWh || 0); x.revenue += Number(c.revenue || 0);
      const v = [c.vehicleBrand, c.vehicleModel].filter(Boolean).join(" ").trim(); if (v) x.vehicle = v;
      const m = paymentMethodOf(c); x.methods[m] = (x.methods[m] || 0) + 1;
      const op = safeText(c.paymentType || c.sourcePlatform).trim(); if (op) x.operators[op] = (x.operators[op] || 0) + 1;
      const cp = safeText(c.voucher).trim(); if (cp && cp !== "-") x.coupons[cp] = (x.coupons[cp] || 0) + 1;
      if (isPriced(c)) {
        const p = Number(c.revenue) / Number(c.energyKWh);
        x.pricedEnergy += Number(c.energyKWh); x.pricedRevenue += Number(c.revenue); x.minP = Math.min(x.minP, p); x.maxP = Math.max(x.maxP, p);
      }
      const d = new Date(c.startDate);
      if (!Number.isNaN(d.getTime())) { if (!x.first || d < x.first) x.first = d; if (!x.last || d > x.last) x.last = d; }
      cMap.set(k, x);
    });
    const customers = [...cMap.values()].map(x => ({ key: x.key, name: x.name, email: x.email, vehicle: x.vehicle, sessions: x.sessions, lines: x.lines,
      energy: x.energy, revenue: x.revenue, avgKwh: x.sessions ? x.energy / x.sessions : 0, perKwh: x.pricedEnergy > 0 ? x.pricedRevenue / x.pricedEnergy : null,
      minPerKwh: x.pricedEnergy > 0 ? x.minP : null, maxPerKwh: x.pricedEnergy > 0 ? x.maxP : null, shareEnergy: totals.energy > 0 ? x.energy / totals.energy * 100 : 0,
      methods: Object.entries(x.methods).sort((a, b) => b[1] - a[1]).map(([label, n]) => ({ label, n })),
      operators: Object.keys(x.operators), coupons: Object.keys(x.coupons), first: iso(x.first), last: iso(x.last), anonymous: x.key === "__sem__" }))
      .sort((a, b) => b.energy - a.energy);
    return { totals, methods, triggers, operators, tariffs, hourly, daily, customers };
  }

  function sessionRow(charge) {
    const issue = rechargeControlIssue(charge);
    return {
      id: charge.id, start: iso(charge.startDate), station: charge.station, connector: charge.connType, duration: charge.duration,
      energy: Number(charge.energyKWh || 0), revenue: Number(charge.revenue || 0), idleValue: Number(charge.idleValue || 0),
      client: clientDisplayName(charge), payment: charge.paymentType || "", method: paymentMethodOf(charge), trigger: safeText(charge.trigger).trim(), status: charge.rawStatus || charge.paymentStatus || "",
      valid: isExecutedCharge(charge), issue: issue ? issue.label : "", courtesy: typeof isCourtesyCharge === "function" ? isCourtesyCharge(charge) : false,
      vehicle: [charge.vehicleBrand, charge.vehicleModel].filter(Boolean).join(" "), file: charge._file || ""
    };
  }

  // ---------------------------------------------------------------------
  // Obras (cadastro na nuvem) para o resumo executivo.
  // ---------------------------------------------------------------------
  function works() {
    return (S.cloudRechargeWorks || []).map(work => ({
      id: work.id, nome: work.nome, cliente: work.cliente, local: work.local, status: work.statusExec || work.status || "",
      progresso: Number(work.pct || 0), potencia: Number(work.kw || 0), carregadores: work.carregadores || "", criticas: Number(work.crit || 0),
      updatedAt: work.updatedAt || ""
    }));
  }

  // ---------------------------------------------------------------------
  // Financeiro — mesmas funções de financeiro.html (renderUbyFinancialOverview,
  // renderNetworkDre, networkInvestorDistributionModel, renderMatrizCosts e
  // renderScheduledPayments), sem o HTML.
  // monthKey: 'YYYY-MM' ou '' para acumulado.
  // ---------------------------------------------------------------------
  const FINANCE_FIELDS = ["revenue", "extraRevenue", "marketingRevenue", "totalRevenue", "energy", "commercialEnergy", "courtesyCharges", "courtesyEnergy",
    "courtesyEnergyCost", "courtesyCostExcluded", "energyCost", "extraCosts", "localFixedCosts", "taxes", "matrizCost", "matrizTaxCost", "areaParticipation", "management",
    "platform", "ubyRoyalty", "totalOperatingCost", "operationNet", "plannedTotalCost", "planningKWh", "ubyNet", "saRetention", "investorDistribution", "ubyRetained"];

  function financeContext() {
    const unitData = getGeneralUnitData();
    const ubyRows = getUbyChargerRows(unitData);
    const includedRows = ubyRows.filter(row => row.included);
    const sourceMonths = [...new Set(includedRows.flatMap(row => row.charges || []).map(chargeMonthKey).filter(k => k !== "unknown"))].sort();
    return { unitData, ubyRows, includedRows, sourceMonths };
  }

  function financeMonths() { return financeContext().sourceMonths; }

  function financeLegacy(monthKey) {
    const { includedRows, sourceMonths } = financeContext();
    const isMonthView = !!monthKey && sourceMonths.includes(monthKey);
    const mk = isMonthView ? monthKey : "";
    const rows = includedRows.map(row => aggregateUbyFinanceRow(row, sourceMonths, isMonthView, mk))
      .sort((a, b) => Number(b.finance.operationNet || 0) - Number(a.finance.operationNet || 0));
    const isPartner = row => normalizeOperationModel(row.finance?.operationModel) === "third_party_management";
    const partnerRows = rows.filter(isPartner);
    const ownRows = rows.filter(row => !isPartner(row));
    const total = Object.fromEntries(FINANCE_FIELDS.map(f => [f, sumBy(ownRows, row => row.finance?.[f])]));
    const partnerRoyalty = sumBy(partnerRows, row => row.finance?.ubyRoyalty);
    const totalCostPerKWh = total.commercialEnergy > 0 ? total.totalOperatingCost / total.commercialEnergy : null;
    const plannedCostPerKWh = total.planningKWh > 0 ? total.plannedTotalCost / total.planningKWh : null;
    const margin = total.totalRevenue > 0 ? total.operationNet / total.totalRevenue * 100 : 0;

    // Distribuição UBY (renderUbyDistribution): sem destinação enquanto houver prejuízo.
    const ubyNet = Number(total.ubyNet || 0);
    const profit = ubyNet > 0;
    const saRet = profit ? Math.max(0, Number(total.saRetention || 0)) : 0;
    const investor = profit ? Math.max(0, Number(total.investorDistribution || 0)) : 0;
    const distribution = { ubyNet, hasProfit: profit, saRetention: saRet, investors: investor, retained: profit ? Math.max(0, Number(total.ubyRetained || 0)) : 0,
      quotaPct: (ubyNet - saRet) > 0 ? investor / (ubyNet - saRet) * 100 : 0 };

    // DRE consolidada (renderNetworkDre).
    const dreRows = includedRows.map(row => aggregateUbyFinanceRow(row, sourceMonths, isMonthView, mk));
    const ownedDre = dreRows.filter(row => ["uby", "hybrid"].includes(normalizeOperationModel(row.finance?.operationModel)));
    const partnerDre = dreRows.filter(isPartner);
    const dreFields = ["revenue", "extraRevenue", "marketingRevenue", "energyCost", "extraCosts", "matrizCost", "matrizTaxCost", "taxes", "areaParticipation", "management", "platform", "operationNet", "ubyRoyalty"];
    const owned = networkFinanceSum(ownedDre, dreFields);
    const partners = networkFinanceSum(partnerDre, dreFields);
    const policy = loadNetworkDistribution();
    const royalties = Number(partners.ubyRoyalty || 0);
    const operationalResult = Number(owned.operationNet || 0);
    const networkResult = operationalResult + royalties;
    const positive = Math.max(networkResult, 0);
    const legalReserve = 0; // SCP: sem reserva legal (26/10/2026)
    const expansionReserve = positive * Number(policy.expansionReservePct || 0) / 100;
    const investorPool = (positive - legalReserve - expansionReserve) * Number(policy.investorPct || 0) / 100;
    const soldQuotas = Math.min(Number(policy.soldQuotas || 0), Number(policy.totalQuotas || 1));
    const networkRevenue = Number(owned.revenue || 0) + Number(owned.extraRevenue || 0) + Number(owned.marketingRevenue || 0);
    const dre = {
      ownedCount: ownedDre.length, partnerCount: partnerDre.length,
      rechargeRevenue: Number(owned.revenue || 0), extraRevenue: Number(owned.extraRevenue || 0), royalties, marketing: Number(owned.marketingRevenue || 0),
      networkRevenue, energyCost: Number(owned.energyCost || 0),
      directOperation: Math.max(0, Number(owned.extraCosts || 0) - Number(owned.matrizCost || 0)),
      taxes: Number(owned.taxes || 0), matrizTaxCost: Number(owned.matrizTaxCost || 0),
      otherMatriz: Math.max(0, Number(owned.matrizCost || 0) - Number(owned.matrizTaxCost || 0)), matrizCost: Number(owned.matrizCost || 0),
      management: Number(owned.management || 0), platform: Number(owned.platform || 0), areaParticipation: Number(owned.areaParticipation || 0),
      operationalResult, networkResult, margin: networkRevenue ? networkResult / networkRevenue * 100 : 0,
      legalReserve, expansionReserve, reserve: legalReserve + expansionReserve, investorPool, soldQuotas, perQuota: soldQuotas > 0 ? investorPool / soldQuotas : 0,
      policy: { roundLabel: policy.roundLabel, totalQuotas: Number(policy.totalQuotas || 0), soldQuotas, investorPct: Number(policy.investorPct || 0),
        legalReservePct: 0, expansionReservePct: Number(policy.expansionReservePct || 0) }
    };

    const monthly = buildUbyMonthlySeries(ownRows, sourceMonths).map(m => ({ key: m.mk, label: m.label, revenue: m.revenue, cost: m.totalOperatingCost,
      result: m.operationNet, matrizCost: m.matrizCost, energy: m.energy, costPerKWh: m.commercialEnergy > 0 ? m.totalOperatingCost / m.commercialEnergy : null }));

    return {
      period: { monthKey: mk, label: isMonthView ? monthLabel(mk) : "Acumulado", months: sourceMonths },
      total: { ...total, totalCostPerKWh, plannedCostPerKWh, margin, partnerRoyalty, partnerCount: partnerRows.length },
      composition: [
        { label: "Energia", value: total.energyCost, detail: "faturas de energia vinculadas às recargas" },
        { label: "Gestão e plataforma", value: total.management + total.platform, detail: "gestão P3 e tecnologia da operação" },
        { label: "Operação por carregador", value: Math.max(total.extraCosts - total.matrizCost, 0), detail: "despesas próprias dos ativos, sem matriz" },
        { label: "Custos da matriz rateados", value: total.matrizCost, detail: "custos compartilhados distribuídos aos destinos" }
      ],
      distribution, dre, monthly,
      rows: rows.map(row => {
        const f = row.finance;
        return {
          workId: row.workId, workName: row.workName, station: row.stationName || row.station, kind: row.kind, partner: isPartner(row),
          model: normalizeOperationModel(f.operationModel), modelLabel: operationModelLabel(f.operationModel), months: row.financeMonths.length,
          revenue: f.revenue, extraRevenue: f.extraRevenue, marketingRevenue: f.marketingRevenue, totalRevenue: f.totalRevenue, energy: f.energy,
          energyCost: f.energyCost, extraCosts: f.extraCosts, matrizCost: f.matrizCost, taxes: f.taxes, management: f.management, platform: f.platform,
          areaParticipation: f.areaParticipation, ubyRoyalty: f.ubyRoyalty, totalOperatingCost: f.totalOperatingCost, operationNet: f.operationNet,
          operationMargin: f.operationMargin, totalCostPerKWh: f.totalCostPerKWh, resultPerKWh: f.resultPerKWh,
          courtesyCharges: f.courtesyCharges, courtesyEnergy: f.courtesyEnergy, courtesyCostExcluded: f.courtesyCostExcluded, receivedBase: f.receivedBase, areaAtSource: f.areaAtSource
        };
      })
    };
  }

  function investorDistributionLegacy() {
    const d = networkInvestorDistributionModel();
    return {
      valid: d.valid, totalAllocated: d.totalAllocated, totalPool: d.totalPool,
      months: d.months.map(m => ({ key: m.monthKey, label: monthLabel(m.monthKey), result: m.result, legalReserve: m.legalReserve, expansionReserve: m.expansionReserve,
        investorPool: m.investorPool, eligibleQuotas: m.eligibleQuotas, perQuota: m.valuePerQuota, status: m.payment?.status || "pendente" })),
      quotaValue: Number(loadNetworkDistribution().quotaValue) || window.UBY_CONFIG.quotaValueDefault, distributionStartMonth: loadNetworkDistribution().distributionStartMonth || window.UBY_CONFIG.distributionStartDefault,
      investors: d.investors.map(i => ({ name: i.name, quotas: i.quotas, eligibleFrom: i.eligibleFrom, status: i.status, allocations: i.allocations, due: i.due,
        quotaValue: Number(i.quotaValue) || Number(loadNetworkDistribution().quotaValue) || window.UBY_CONFIG.quotaValueDefault,
        investment: i.investment, returnRate: i.returnRate, annualized: i.annualized, paybackYears: i.paybackYears }))
    };
  }

  // Custos centrais da matriz e rateio (renderMatrizCosts + renderMatrizMonthlyDre).
  function matrix(monthKey) {
    const { unitData, includedRows } = financeContext();
    const mk = monthKey || months().at(-1) || "";
    const rows = matrizEligibleRows(unitData, mk);
    const costs = loadMatrizCosts().filter(item => !item.scheduledPayment);
    const allocFor = row => matrizCostItemsForRow(row, mk, unitData);
    const rowAllocations = rows.map(row => ({ row, items: allocFor(row) }));
    const planned = costs.filter(item => matrizApplies(item, mk)).reduce((s, item) => s + matrizCompetencyAmount(item), 0);
    const allocated = rowAllocations.reduce((s, r) => s + sumBy(r.items, i => i.amount), 0);
    const centralTaxes = costs.filter(item => matrizApplies(item, mk) && /tribut|impost|taxa/i.test(`${item.category || ""} ${item.name || ""}`))
      .reduce((s, item) => s + matrizCompetencyAmount(item), 0);

    const list = costs.map(item => {
      const parcel = matrizMonthOffset(item.startMonth, mk) + 1;
      const activeTargets = (item.targets || []).filter(t => !t.startMonth || t.startMonth <= mk);
      const byUnit = rowAllocations.map(r => { const a = r.items.find(c => c.id === item.id); return a ? { name: r.row.station || r.row.workName, amount: Number(a.amount || 0), cash: Number(a.cashAmount || 0) } : null; }).filter(Boolean);
      return {
        id: item.id, name: item.name, category: item.category, supplier: item.supplier || "", documentRef: item.documentRef || "", enabled: !!item.enabled,
        kind: item.costKind, kindLabel: item.costKind === "installment" ? `parcela ${Math.max(1, parcel)} de ${item.installments} · cobertura ${matrizCoverageMonths(item)} mês(es)` : item.costKind === "one_off" ? "lançamento único" : "recorrente mensal",
        startMonth: item.startMonth ? monthLabel(item.startMonth) : "—", dueDay: item.dueDay, method: matrizMethodLabel(item.allocation),
        targets: activeTargets.map(t => matrizResolveTargetRow(t, rows)?.station || t.station || "").filter(Boolean),
        applies: matrizApplies(item, mk), competency: matrizCompetencyAmount(item), cash: matrizCashAmount(item, mk),
        allocated: sumBy(byUnit, a => a.amount), byUnit
      };
    });

    // Série mensal da matriz: histórico + 12 competências à frente.
    const chargeMonths = includedRows.flatMap(row => (row.charges || []).map(chargeMonthKey)).filter(k => k !== "unknown");
    const starts = costs.map(item => item.startMonth).filter(k => /^\d{4}-\d{2}$/.test(k));
    const coverageEnds = costs.filter(item => item.costKind === "installment" && item.startMonth).map(item => matrizAddMonths(item.startMonth, matrizCoverageMonths(item) - 1));
    const candidates = [...new Set([...chargeMonths, ...starts, ...coverageEnds, mk].filter(k => /^\d{4}-\d{2}$/.test(k)))].sort();
    let series = [];
    if (candidates.length) {
      const horizonEnd = [candidates.at(-1), matrizAddMonths(mk, 11)].sort().at(-1);
      series = matrizMonthSequence(candidates[0], horizonEnd).map(m => {
        const competency = costs.filter(item => matrizApplies(item, m)).reduce((s, item) => s + matrizCompetencyAmount(item), 0);
        const cash = costs.reduce((s, item) => s + matrizCashAmount(item, m), 0);
        const alloc = includedRows.reduce((s, row) => s + sumBy(matrizCostItemsForRow(row, m), i => i.amount), 0);
        return { key: m, label: monthLabel(m), competency, cash, allocated: alloc, pending: Math.max(competency - alloc, 0) };
      });
    }
    return {
      monthKey: mk, label: mk ? monthLabel(mk) : "—",
      summary: { active: costs.filter(item => matrizApplies(item, mk)).length, planned, allocated, centralTaxes, pending: Math.max(planned - allocated, 0) },
      destinations: rows.map(row => row.station || row.workName), costs: list, series
    };
  }

  // Agenda de pagamentos (renderScheduledPayments).
  function payments(monthKeyValue, pre = null) {
    const mk = monthKeyValue || monthKey(new Date());
    const list = loadMatrizCosts().filter(item => scheduledPaymentApplies(item, mk))
      .sort((a, b) => scheduledPaymentDueDate(a, mk) - scheduledPaymentDueDate(b, mk))
      .map(item => {
        const target = scheduledPaymentTarget(item);
        const status = scheduledPaymentStatus(item, mk);
        // Boleto do mês com valor diferente do cadastro (ex.: internet R$ 140 em vez de R$ 106,97): vale o do boleto.
        const ovr = item.paymentLedger?.[mk]?.billAmount, billOverride = ovr !== undefined && ovr !== null && ovr !== "" && Number.isFinite(Number(ovr)) ? Number(ovr) : null;
        const planned = billOverride !== null ? billOverride : item.scheduledPayment ? Number(item.amount || 0) : matrizCashAmount(item, mk);
        // Pago com valor diferente (desconto, juros, mês proporcional): vale o pago; o previsto fica em dueAmount.
        const led = item.paymentLedger?.[mk];
        const paidAmount = led?.status === "paid" && led.amount !== undefined && led.amount !== null && led.amount !== "" ? Number(led.amount) : null;
        const amount = paidAmount !== null ? paidAmount : planned;
        return { id: item.id, kind: "matriz", costId: item.id, workId: target.targetCount === 1 ? target.workId : "", targetCount: target.targetCount, name: item.name, category: item.category, supplier: item.supplier || "", source: item.scheduledPayment ? "Pagamento programado" : "Custo da matriz",
          // Sem destino ou com vários (ex.: Aluguel Matriz) a conta é da rede; só com um destino ela é do carregador.
          station: target.targetCount === 1 ? target.station || "Carregador não identificado" : "Rede UBY · central", workName: target.targetCount > 1 ? `rateado para ${target.targetCount} carregadores` : target.workName || "",
          due: iso(scheduledPaymentDueDate(item, mk)), dueDay: item.dueDay, amount, status: status.key, statusLabel: status.label,
          paidAt: item.paymentLedger?.[mk]?.paidAt || "", paidAmount, dueAmount: planned };
      }).concat(energyPayments(mk, pre?.energy), areaPayments(mk, pre?.area), occupancyFeePayments(mk, pre?.occupancy)).sort((a, b) => String(a.due).localeCompare(String(b.due)));
    const totals = list.reduce((acc, p) => { acc.total += p.amount; if (p.status === "paid") acc.paid += p.amount; else acc.pending += p.amount; if (p.status === "overdue") acc.overdue += p.amount; return acc; }, { total: 0, paid: 0, pending: 0, overdue: 0 });
    return { monthKey: mk, label: monthLabel(mk), list, totals };
  }

  async function financeDocuments(monthKeyValue) {
    if (!window.UBY_SUPABASE?.loadFinanceDocuments) return [];
    const rows = await window.UBY_SUPABASE.loadFinanceDocuments({ scope: "matrix", competenceKey: monthKeyValue, limit: 200 });
    return JSON.parse(JSON.stringify(rows || []));
  }

  async function openFinanceDocument(id) {
    return window.UBY_SUPABASE?.openFinanceDocument?.(id);
  }

  // ---------------------------------------------------------------------
  // Clientes — cadastro oficial (recharge_customers), inteligência calculada
  // sobre as sessões da operação UBY e Clube UBY.
  // ---------------------------------------------------------------------
  // Ponte do cadastro para a identidade do cliente (ver unifyClientIdentity).
  function setRegistryBridge(rows = []) {
    registryNames = new Map();
    rows.forEach(r => {
      const p = phoneId(r.phone), n = String(r.name || "").trim();
      if (p && /[a-zA-ZÀ-ÿ]{2,}/.test(n) && !registryNames.has(p)) registryNames.set(p, n);
    });
    registryBridge = rows.map(r => {
      const e = String(r.email || "").trim().toLowerCase();
      return [clientIdentityKey(r.name, r.email, r.phone), e && `email:${e}`, phoneId(r.phone)].filter(Boolean);
    }).filter(ids => ids.length > 1);
    dropClientIndex();
  }
  let registryBridgePromise = null;
  function loadRegistryBridge() {
    if (!registryBridgePromise) registryBridgePromise = readCustomerRegistryCloud()
      .then(official => { if (official) setRegistryBridge(customerRegistryRowsFromCloud(official.rows)); })
      .catch(err => console.warn("[motor-api] ponte do cadastro:", err.message));
    return registryBridgePromise;
  }

  async function customerRegistry() {
    // Leitura direta: não usa loadCustomerRegistry(), que tenta sincronizar a
    // cópia local de volta para a nuvem.
    const official = await readCustomerRegistryCloud();
    if (!official) return { rows: [], total: 0 };
    // A tabela tem duas linhas para a mesma pessoa (importação manual por e-mail e
    // outra gerada das recargas, com chave hash) e os acumulados são retratos
    // antigos. Aqui: 1 linha por pessoa e os números vêm das recargas importadas
    // (operação UBY, sem parceiros): R$ e kWh = soma das linhas; recargas = válidas.
    const raw = customerRegistryRowsFromCloud(official.rows);
    setRegistryBridge(raw);
    const stats = {};
    getUbyChargerRows(getGeneralUnitData()).filter(r => r.included && !isPartnerRow(r)).forEach(r => (r.charges || []).forEach(c => {
      const k = clientKeyFromCharge(c); if (!k) return;
      const s = stats[k] || (stats[k] = { name: c.userName || c.userEmail || "", email: c.userEmail || "", phone: c.userPhone || "", transactions: 0, energy: 0, spent: 0, hours: 0, stations: new Set(), last: null });
      s.energy += Number(c.energyKWh || 0); s.spent += Number(c.revenue || 0);
      if (isExecutedCharge(c)) { s.transactions += 1; s.hours += durToHours(c.duration) || 0; }
      if (c.station) s.stations.add(abbreviatedStationLabel(r.station));
      if (c.startDate instanceof Date && !Number.isNaN(c.startDate.getTime()) && (!s.last || c.startDate > s.last)) s.last = c.startDate;
      if (!s.email && c.userEmail) s.email = c.userEmail;
      if (!s.phone && c.userPhone) s.phone = c.userPhone;
    }));
    const keyOfRow = r => {
      const e = String(r.email || "").trim().toLowerCase(), p = phoneId(r.phone);
      const ids = [clientIdentityKey(r.name, r.email, r.phone), e && `email:${e}`, p].filter(Boolean);
      for (const id of ids) { const k = lookupClientId(id); if (k) return k; }
      return null;
    };
    // Agrupa por cliente das recargas; quem não aparece nelas é unido por CPF/e-mail/telefone.
    const groups = new Map(), loose = [];
    raw.forEach(r => { const k = keyOfRow(r); if (k) (groups.get(k) || groups.set(k, []).get(k)).push(r); else loose.push(r); });
    const pickContact = list => {
      const first = f => (list.find(x => x[f]) || {})[f] || "";
      return { name: first("name"), email: first("email"), phone: first("phone"), phoneDisplay: first("phoneDisplay") || first("phone"), complement: first("complement") };
    };
    const out = [];
    groups.forEach((list, k) => {
      const s = stats[k];
      delete stats[k];
      // só carregou em parceiro (fora das métricas): fica com o retrato do cadastro
      if (!s || !(s.transactions || s.spent)) { loose.push(...list); return; }
      out.push({ ...pickContact(list), chargers: s.stations.size, stations: [...s.stations], transactions: s.transactions, energy: s.energy, spent: s.spent,
        chargeTime: formatRechargeDuration(s.hours), last: iso(s.last), status: "ok", merged: list.length });
    });
    consolidateCustomerRegistryRows(loose).forEach(r => out.push({ ...r, phoneDisplay: r.phoneDisplay || r.phone, stations: r.locations || [], last: null, status: "cadastro", merged: 1 }));
    Object.values(stats).filter(s => s.transactions || s.spent).forEach(s => out.push({ name: s.name, email: s.email, phone: normalizePhone(s.phone), phoneDisplay: s.phone, complement: "",
      chargers: s.stations.size, stations: [...s.stations], transactions: s.transactions, energy: s.energy, spent: s.spent, chargeTime: formatRechargeDuration(s.hours),
      last: iso(s.last), status: "sem-cadastro", merged: 0 }));
    return JSON.parse(JSON.stringify({ rows: out, total: official.total, rawRows: raw.length,
      updatedAt: official.rows.reduce((max, r) => (r.updated_at || "") > max ? r.updated_at : max, "") }));
  }

  function clientIntelligence(monthKey) {
    // Mesmos conjuntos do painel Operação UBY: sourceUbyCharges (histórico) e
    // allUbyCharges (período, via summarizeUbyChargerRow).
    const unitData = getGeneralUnitData();
    const sourceIncluded = getUbyChargerRows(unitData).filter(row => row.included && !isPartnerRow(row));
    const history = sourceIncluded.flatMap(row => row.charges);
    const monthKeys = [...new Set(history.map(chargeMonthKey).filter(k => k !== "unknown"))].filter(isPlausibleMonthKey).sort();
    const mk = monthKey === "" ? "" : (monthKeys.includes(monthKey) ? monthKey : monthKeys.at(-1) || "");
    const period = sourceIncluded
      .map(row => summarizeUbyChargerRow(row, mk ? row.charges.filter(c => chargeMonthKey(c) === mk) : row.charges))
      .filter(row => row.count > 0)
      // Mesma ordem do painel original (included.sort por faturamento): o
      // newClientInsights usa a primeira sessão encontrada de cada cliente.
      .sort((a, b) => b.revenue - a.revenue)
      .flatMap(row => row.charges);
    const valid = period.filter(isExecutedCharge);
    const networkHistory = networkHistoryCharges(history);

    // Novos clientes (renderNewClients).
    const insight = newClientInsights(period, history, networkHistory);
    const newRows = [
      ...insight.newNetwork.map(row => ({ ...row, type: "network" })),
      ...insight.newStationExisting.map(row => ({ ...row, type: "station" }))
    ].map(row => ({ type: row.type, name: row.name, phone: row.phone || "", firstDate: iso(row.firstDate),
      startedAt: abbreviatedStationLabel(row.startedAt), stations: (row.allStations || []).map(abbreviatedStationLabel),
      previous: (row.previousStations || []).map(abbreviatedStationLabel) }));

    // Ranking do período (renderClientsTable) com recorrência.
    const byUser = {};
    period.forEach(c => {
      const name = c.userName || c.userEmail || "Cliente sem nome";
      const key = clientKeyFromCharge(c) || clientIdentityKey(name);
      if (!byUser[key]) byUser[key] = { key, name, email: c.userEmail || "", phone: c.userPhone || "", sessions: 0, valid: 0, energy: 0, revenue: 0, last: null, stations: new Set() };
      const u = byUser[key];
      u.sessions += 1; if (isExecutedCharge(c)) u.valid += 1;
      u.energy += Number(c.energyKWh || 0); u.revenue += Number(c.revenue || 0);
      if (c.startDate && (!u.last || c.startDate > u.last)) u.last = c.startDate;
      if (c.station) u.stations.add(abbreviatedStationLabel(canonicalStationNameForWork(c.workId, c.station, c.workName)));
      if (!u.phone && c.userPhone) u.phone = c.userPhone;
    });
    const historyCount = {};
    history.filter(isExecutedCharge).forEach(c => { const k = clientKeyFromCharge(c); if (k) historyCount[k] = (historyCount[k] || 0) + 1; });
    const totalRevenue = Object.values(byUser).reduce((s, u) => s + u.revenue, 0);
    const ranking = Object.values(byUser).sort((a, b) => b.revenue - a.revenue).map(u => ({
      name: u.name, email: u.email, phone: u.phone, sessions: u.sessions, valid: u.valid, energy: u.energy, revenue: u.revenue,
      share: totalRevenue ? u.revenue / totalRevenue * 100 : 0, perKwh: u.energy ? u.revenue / u.energy : 0, last: iso(u.last),
      stations: [...u.stations], historySessions: historyCount[u.key] || 0
    }));

    const recurrence = clientRecurrenceStats(history.filter(isExecutedCharge));
    const periodRecurrence = clientRecurrenceStats(valid);
    // Regra oficial: só planilhas Spott (evita falso ausente por cadastro duplicado
    // na Move). A lista ampliada usa todas as plataformas e fica sinalizada.
    const spottHistory = history.filter(isSpottRecharge);
    const officialList = recurringAbsentClients(spottHistory, 7, 2);
    const absentOfficial = officialList.length;
    const officialKeys = new Set(officialList.map(a => a.key));
    const absent = recurringAbsentClients(history, 7, 2).map(a => ({ official: officialKeys.has(a.key), name: a.name, email: a.email, station: abbreviatedStationLabel(a.station),
      sessions: a.count, energy: a.energy, revenue: a.revenue, lastDate: iso(a.lastDate), daysAbsent: a.daysAbsent, avgTicket: a.avgTicket, avgKwh: a.avgKwh }));
    const cohorts = monthlyClientCohorts(history).map(c => ({ key: c.key, label: monthLabel(c.key), newClients: c.newClients, recurring: c.recurring,
      rate: c.newClients ? c.recurring / c.newClients * 100 : 0, firstRevenue: c.firstRevenue }));

    // Leituras automáticas (renderNetworkIntelligence).
    const rows = continuousOperationalRows(period, history, 14);
    const seven = rangeRevenue(rows, 7, 0), previous = rangeRevenue(rows, 7, 7);
    const hasPrevWeek = previous.count > 0 || previous.revenue > 0;
    const latest = rows.at(-1);
    const spottAbsent = recurringAbsentClients(history.filter(isSpottRecharge), 7, 2).length;
    const failures7 = recentCharges(period, 7).charges.filter(isFailedCharge).length;

    return {
      period: { monthKey: mk, label: mk ? monthLabel(mk) : "Acumulado", months: monthKeys },
      summary: { clients: new Set(valid.map(clientKeyFromCharge).filter(Boolean)).size, sessions: valid.length, revenue: sumBy(period, c => c.revenue),
        newNetwork: insight.newNetwork.length, newStation: insight.newStationExisting.length, multiStation: insight.multiStation,
        withPhone: newRows.filter(r => r.phone).length, recurrence, periodRecurrence, absent: absent.length,
        absentRevenue: sumBy(absent, a => a.revenue), absentOfficial, spottSessions: spottHistory.length, historySessions: history.length },
      signals: {
        latest: latest ? { label: latest.label, revenue: latest.revenue, growthPct: latest.growthPct } : null,
        seven: seven.revenue, previous: previous.revenue, hasPrevWeek, growth: hasPrevWeek ? pctChange(seven.revenue, previous.revenue) : 0,
        spottAbsent, failures7
      },
      newClients: newRows, ranking, absent, cohorts
    };
  }

  // Ranking de clientes por período (mês, acumulado ou datas de/até) e por estação.
  // Mesma base do ranking da Inteligência (operação UBY); conta tentativas e válidas.
  function clientRanking(monthKey, from, to, stationRef) {
    const unitData = getGeneralUnitData();
    const rows = getUbyChargerRows(unitData).filter(row => row.included);
    const refOf = row => `${row.workId}|${row.station}`;
    const stations = rows.filter(row => (row.charges || []).length).map(row => ({ ref: refOf(row), label: abbreviatedStationLabel(row.station) + (isPartnerRow(row) ? " (parceiro)" : ""), partner: isPartnerRow(row), workId: row.workId, station: row.station }))
      .sort((a, b) => a.partner - b.partner || a.label.localeCompare(b.label, "pt-BR"));
    const picked = stationRef ? rows.filter(row => refOf(row) === stationRef) : rows.filter(row => !isPartnerRow(row));
    const history = rows.flatMap(row => row.charges || []);
    const monthKeys = [...new Set(history.map(chargeMonthKey).filter(k => k !== "unknown"))].filter(isPlausibleMonthKey).sort();
    const ymd = d => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
    const okDate = d => d instanceof Date && !Number.isNaN(d.getTime());
    const byDates = /^\d{4}-\d{2}-\d{2}$/.test(from || "") || /^\d{4}-\d{2}-\d{2}$/.test(to || "");
    const mk = byDates || monthKey === "" ? "" : (monthKeys.includes(monthKey) ? monthKey : monthKeys.at(-1) || "");
    const inPeriod = c => {
      if (byDates) { if (!okDate(c.startDate)) return false; const k = ymd(c.startDate); return (!from || k >= from) && (!to || k <= to); }
      return !mk || chargeMonthKey(c) === mk;
    };
    const period = picked.flatMap(row => (row.charges || []).filter(inPeriod));
    const byUser = {};
    period.forEach(c => {
      const name = c.userName || c.userEmail || "Cliente sem nome";
      const key = clientKeyFromCharge(c) || clientIdentityKey(name);
      if (!byUser[key]) byUser[key] = { key, name, email: c.userEmail || "", phone: c.userPhone || "", sessions: 0, valid: 0, energy: 0, revenue: 0, first: null, last: null, stations: new Set() };
      const u = byUser[key];
      u.sessions += 1; if (isExecutedCharge(c)) u.valid += 1;
      u.energy += Number(c.energyKWh || 0); u.revenue += Number(c.revenue || 0);
      if (okDate(c.startDate) && (!u.last || c.startDate > u.last)) u.last = c.startDate;
      if (okDate(c.startDate) && (!u.first || c.startDate < u.first)) u.first = c.startDate;
      if (c.station) u.stations.add(abbreviatedStationLabel(canonicalStationNameForWork(c.workId, c.station, c.workName)));
      if (!u.phone && c.userPhone) u.phone = c.userPhone;
    });
    const historyCount = {};
    history.filter(isExecutedCharge).forEach(c => { const k = clientKeyFromCharge(c); if (k) historyCount[k] = (historyCount[k] || 0) + 1; });
    const list = Object.values(byUser).filter(u => u.valid > 0 || u.revenue > 0);
    const totalRevenue = list.reduce((s, u) => s + u.revenue, 0);
    const ranking = list.sort((a, b) => b.revenue - a.revenue || b.valid - a.valid).map(u => ({
      name: u.name, email: u.email, phone: u.phone, sessions: u.sessions, valid: u.valid, energy: u.energy, revenue: u.revenue,
      share: totalRevenue ? u.revenue / totalRevenue * 100 : 0, perKwh: u.energy ? u.revenue / u.energy : 0, ticket: u.valid ? u.revenue / u.valid : 0,
      first: iso(u.first), last: iso(u.last), stations: [...u.stations], historySessions: historyCount[u.key] || 0
    }));
    const br = k => k ? k.split("-").reverse().join("/") : "";
    const label = byDates ? (from && to ? `${br(from)} a ${br(to)}` : from ? `desde ${br(from)}` : `até ${br(to)}`) : mk ? monthLabel(mk) : "Acumulado";
    const st = stationRef ? stations.find(x => x.ref === stationRef) : null;
    const allLabel = "Rede UBY (sem parceiros)";
    return { label, monthKey: mk, from: from || "", to: to || "", byDates, station: stationRef || "", stationLabel: st ? st.label : allLabel, stations, ranking,
      summary: { clients: ranking.length, valid: ranking.reduce((s, u) => s + u.valid, 0), revenue: totalRevenue, energy: ranking.reduce((s, u) => s + u.energy, 0) } };
  }

  // ---------------------------------------------------------------------
  // Base de cálculo de clientes e preço (app/analytics-core.js, funções puras).
  // Aqui só se normalizam as recargas e se leem os custos já calculados pelo
  // financeiro v2; nenhuma conta nova de resultado é feita neste arquivo.
  // ---------------------------------------------------------------------
  // scope "uby" (padrão): operação UBY sem parceiros (mesma regra da tela de Clientes);
  // "all": todos os carregadores com recargas (inclui os só-gestão P3, para os estudos de preço).
  function analyticsSessions(scope) {
    const pad = n => String(n).padStart(2, "0");
    const rows = getUbyChargerRows(getGeneralUnitData()).filter(r => scope === "all" ? (r.charges || []).length : r.included && !isPartnerRow(r));
    const out = [];
    rows.forEach(row => {
      const site = abbreviatedStationLabel(row.station);
      (row.charges || []).forEach(c => {
        const d = c.startDate;
        if (!(d instanceof Date) || Number.isNaN(d.getTime())) return;
        const revenue = Number(c.revenue || 0);
        // cortesia (receita 0) não é recarga paga: fica de fora das contas de preço e de cliente
        out.push({ key: clientKeyFromCharge(c) || "", name: c.userName || c.userEmail || "", email: c.userEmail || "", phone: c.userPhone || "", site, ref: `${row.workId}|${row.station}`,
          workId: String(row.workId), own: !!row.included, partner: isPartnerRow(row), t: d.getTime(), day: `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`, hour: d.getHours(), dow: d.getDay(),
          // exec = recarga válida pela regra única (Comparar); valid = válida e paga (preço e clientes pagantes).
          kwh: Number(c.energyKWh || 0), revenue, exec: isExecutedCharge(c), valid: isExecutedCharge(c) && revenue > 0, voucher: String(c.voucher || "") });
      });
    });
    return out;
  }

  // Comparação de períodos (tela Comparar). Escopo de cada lado: "uby" (operação UBY sem parceiros,
  // a mesma regra de Clientes), "all" (todos os carregadores), "ref:<obra|estação>" ou "work:<obra>" (local inteiro).
  function compareOptions() {
    const rows = getUbyChargerRows(getGeneralUnitData()).filter(r => (r.charges || []).length);
    const stations = rows.map(r => ({ ref: `${r.workId}|${r.station}`, workId: String(r.workId), workName: r.workName || "", station: r.station,
      label: abbreviatedStationLabel(r.station), own: !!r.included, partner: isPartnerRow(r) }))
      .sort((a, b) => (b.own && !b.partner) - (a.own && !a.partner) || a.label.localeCompare(b.label, "pt-BR"));
    const byWork = {};
    stations.forEach(s => { (byWork[s.workId] = byWork[s.workId] || { workId: s.workId, workName: s.workName, stations: [] }).stations.push(s.label); });
    return { stations, works: Object.values(byWork).filter(w => w.stations.length > 1) };
  }
  function compare(a, b, opts = {}) {
    const matcher = scope => {
      const sc = String(scope || "uby");
      if (sc === "all") return () => true;
      if (sc.startsWith("ref:")) { const ref = sc.slice(4); return s => s.ref === ref; }
      if (sc.startsWith("work:")) { const id = sc.slice(5); return s => s.workId === id; }
      return s => s.own && !s.partner;
    };
    const side = p => ({ from: p.from, to: p.to, match: matcher(p.scope) });
    // now = o mesmo "agora" das outras telas (relógio limitado à última importação).
    return JSON.parse(JSON.stringify(window.UBY_ANALYTICS_CORE.comparePeriods(analyticsSessions("all"), side(a), side(b), { now: importedNow().getTime(), ...opts })));
  }

  function customerWatch() {
    return JSON.parse(JSON.stringify(window.UBY_ANALYTICS_CORE.customerWatch(analyticsSessions("uby"))));
  }

  // Evolução e gestão da base (gráficos da aba Inteligência). Todo o histórico da operação UBY.
  function clientTrends(opts) {
    return JSON.parse(JSON.stringify(window.UBY_ANALYTICS_CORE.clientTrends(analyticsSessions("uby"), opts || {})));
  }

  // Clientes novos por carregador (aba Clientes novos e cartões da Inteligência). Operação UBY.
  function newClients(opts) {
    return JSON.parse(JSON.stringify(window.UBY_ANALYTICS_CORE.newClients(analyticsSessions("uby"), opts || {})));
  }

  // ---------------------------------------------------------------------
  // Ficha do cliente: lista de TODOS os clientes (operação UBY, sem parceiros) e o
  // detalhe de um deles. Vem das recargas importadas (robô/planilhas), não do cadastro.
  // Datas e "dias sem carregar" contam a partir da última recarga importada da rede.
  // ---------------------------------------------------------------------
  function customerCharges() {
    const out = [];
    getUbyChargerRows(getGeneralUnitData()).filter(r => r.included && !isPartnerRow(r)).forEach(row => {
      const site = abbreviatedStationLabel(row.station);
      (row.charges || []).forEach(c => {
        const d = c.startDate;
        if (!(d instanceof Date) || Number.isNaN(d.getTime())) return;
        const key = clientKeyFromCharge(c) || clientIdentityKey(c.userName || c.userEmail || "");
        if (!key) return;
        out.push({ key, c, site, t: d.getTime() });
      });
    });
    return out;
  }

  function customerDirectory() {
    const all = customerCharges();
    const asOf = all.reduce((m, x) => isExecutedCharge(x.c) ? Math.max(m, x.t) : m, 0);
    const map = new Map();
    all.forEach(({ key, c, site, t }) => {
      let u = map.get(key);
      if (!u) { u = { key, name: c.userName || c.userEmail || "Cliente sem nome", email: c.userEmail || "", phone: c.userPhone || "", valid: 0, failed: 0, energy: 0, revenue: 0, first: 0, last: 0, kwh30: 0, kwhP30: 0, n30: 0, sites: {} }; map.set(key, u); }
      const ok = isExecutedCharge(c);
      if (ok) { u.valid += 1; u.sites[site] = (u.sites[site] || 0) + 1; if (!u.first || t < u.first) u.first = t; if (t > u.last) u.last = t; }
      else u.failed += 1;
      u.energy += Number(c.energyKWh || 0); u.revenue += Number(c.revenue || 0);
      const age = asOf - t;
      if (ok && age >= 0 && age < 30 * 86400000) { u.kwh30 += Number(c.energyKWh || 0); u.n30 += 1; }
      else if (ok && age >= 30 * 86400000 && age < 60 * 86400000) u.kwhP30 += Number(c.energyKWh || 0);
      if (!u.email && c.userEmail) u.email = c.userEmail;
      if (!u.phone && c.userPhone) u.phone = c.userPhone;
    });
    // Mesma base de Alertas e Recorrência: só quem tem pelo menos 1 recarga válida.
    const list = [...map.values()].filter(u => u.valid).map(u => ({ key: u.key, name: u.name, email: u.email, phone: u.phone, valid: u.valid, failed: u.failed,
      energy: u.energy, revenue: u.revenue, first: u.first ? new Date(u.first).toISOString() : "", last: u.last ? new Date(u.last).toISOString() : "",
      daysSince: u.last ? Math.floor((asOf - u.last) / 86400000) : null, n30: u.n30, kwh30: u.kwh30, kwhP30: u.kwhP30,
      trendPct: u.kwhP30 > 0 ? (u.kwh30 / u.kwhP30 - 1) * 100 : null,
      sites: Object.entries(u.sites).sort((a, b) => b[1] - a[1]).map(([s]) => s) }))
      .sort((a, b) => b.revenue - a.revenue);
    return { asOf: asOf ? new Date(asOf).toISOString() : "", list };
  }

  function customerProfile(key) {
    const all = customerCharges();
    const asOf = all.reduce((m, x) => isExecutedCharge(x.c) ? Math.max(m, x.t) : m, 0);
    const mine = all.filter(x => x.key === key).sort((a, b) => b.t - a.t);
    if (!mine.length) return null;
    const DAY = 86400000, pad = n => String(n).padStart(2, "0");
    const dayOf = t => { const d = new Date(t); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`; };
    const pick = f => (mine.find(x => x.c[f]) || {}).c?.[f] || "";
    const sessions = mine.map(({ c, site, t }) => {
      const energy = Number(c.energyKWh || 0), revenue = Number(c.revenue || 0);
      return { start: new Date(t).toISOString(), day: dayOf(t), site, connector: c.connType || "", duration: c.duration || "", hours: durToHours(c.duration) || 0,
        energy, revenue, perKwh: energy > 0 && revenue > 0 ? revenue / energy : null, valid: isExecutedCharge(c), method: paymentMethodOf(c), trigger: safeText(c.trigger).trim(),
        app: c.paymentType || "", voucher: safeText(c.voucher).trim(), status: c.rawStatus || c.paymentStatus || "",
        vehicle: [c.vehicleBrand, c.vehicleModel].filter(Boolean).join(" ") };
    });
    const valid = sessions.filter(s => s.valid);
    const sum = (l, f) => l.reduce((s, x) => s + Number(x[f] || 0), 0);
    const tOf = s => Date.parse(s.start);
    const win = (from, to) => valid.filter(s => { const a = asOf - tOf(s); return a >= from * DAY && a < to * DAY; });
    const period = (from, to) => { const l = win(from, to); return { n: l.length, kwh: sum(l, "energy"), revenue: sum(l, "revenue") }; };
    // Uso diário dos últimos 90 dias (até a última recarga da rede).
    const daily = [];
    for (let i = 89; i >= 0; i--) { const day = dayOf(asOf - i * DAY); daily.push({ day, kwh: 0, revenue: 0, n: 0 }); }
    const dIdx = new Map(daily.map((d, i) => [d.day, i]));
    valid.forEach(s => { const i = dIdx.get(s.day); if (i !== undefined) { daily[i].kwh += s.energy; daily[i].revenue += s.revenue; daily[i].n += 1; } });
    // Por mês, carregador, hora e dia da semana.
    const monthly = {}, bySite = {}, hours = Array(24).fill(0), dows = Array(7).fill(0), methods = {}, vehicles = {};
    valid.forEach(s => {
      const mk = s.day.slice(0, 7);
      const m = monthly[mk] || (monthly[mk] = { key: mk, label: monthLabel(mk), n: 0, kwh: 0, revenue: 0 });
      m.n += 1; m.kwh += s.energy; m.revenue += s.revenue;
      const b = bySite[s.site] || (bySite[s.site] = { site: s.site, n: 0, kwh: 0, revenue: 0, last: "" });
      b.n += 1; b.kwh += s.energy; b.revenue += s.revenue; if (s.start > b.last) b.last = s.start;
      const d = new Date(tOf(s)); hours[d.getHours()] += 1; dows[d.getDay()] += 1;
      if (s.method) methods[s.method] = (methods[s.method] || 0) + 1;
      if (s.vehicle) vehicles[s.vehicle] = (vehicles[s.vehicle] || 0) + 1;
    });
    const asc = valid.slice().sort((a, b) => tOf(a) - tOf(b));
    const gaps = asc.slice(1).map((s, i) => (tOf(s) - tOf(asc[i])) / DAY).filter(g => g >= 0.04);
    const median = l => { if (!l.length) return null; const x = l.slice().sort((a, b) => a - b), h = Math.floor(x.length / 2); return x.length % 2 ? x[h] : (x[h - 1] + x[h]) / 2; };
    const last = asc.at(-1), first = asc[0];
    const priced = valid.filter(s => s.perKwh !== null);
    let watch = null;
    try { const w = customerWatch(); watch = { alert: w.alerts.find(a => a.key === key) || null, key: w.keyClients.find(k => k.key === key) || null }; } catch (_) {}
    const top = o => Object.entries(o).sort((a, b) => b[1] - a[1]).map(([label, n]) => ({ label, n }));
    return JSON.parse(JSON.stringify({
      key, asOf: asOf ? new Date(asOf).toISOString() : "", name: pick("userName") || pick("userEmail") || "Cliente sem nome", email: pick("userEmail"), phone: pick("userPhone"),
      totals: { valid: valid.length, failed: sessions.length - valid.length, energy: sum(valid, "energy"), revenue: sum(sessions, "revenue"), hours: sum(valid, "hours"),
        ticket: valid.length ? sum(valid, "revenue") / valid.length : 0, kwhPerSession: valid.length ? sum(valid, "energy") / valid.length : 0,
        perKwh: sum(priced, "energy") > 0 ? sum(priced, "revenue") / sum(priced, "energy") : null,
        voucherShare: valid.length ? valid.filter(s => s.voucher).length / valid.length : 0 },
      first: first ? first.start : "", last: last ? last.start : "", lastSite: last ? last.site : "",
      daysSince: last ? Math.floor((asOf - tOf(last)) / DAY) : null,
      interval: { median: median(gaps), avg: gaps.length ? gaps.reduce((a, b) => a + b, 0) / gaps.length : null },
      windows: { d7: period(0, 7), d30: period(0, 30), p30: period(30, 60), d90: period(0, 90) },
      daily, monthly: Object.values(monthly).sort((a, b) => a.key.localeCompare(b.key)), bySite: Object.values(bySite).sort((a, b) => b.n - a.n),
      hours, dows, methods: top(methods), vehicles: top(vehicles), sessions: sessions.slice(0, 300), sessionsTotal: sessions.length, watch
    }));
  }

  // Parâmetros de cada carregador próprio lidos do financeiro do último mês completo
  // (custo de energia por kWh, % variáveis, custos fixos), mais preço, perfil de carga e
  // reajustes detectados. As telas deixam editar os parâmetros só na simulação.
  function pricingBase() {
    const core = window.UBY_ANALYTICS_CORE;
    const pad = n => String(n).padStart(2, "0");
    const all = analyticsSessions("all");
    const asOf = all.reduce((t, s) => s.valid ? Math.max(t, s.t) : t, 0);
    const asOfDate = new Date(asOf);
    const curMk = `${asOfDate.getFullYear()}-${pad(asOfDate.getMonth() + 1)}`;
    const sites = getUbyChargerRows(getGeneralUnitData()).filter(r => r.included && !isPartnerRow(r)).map(row => {
      const ref = `${row.workId}|${row.station}`;
      const mine = all.filter(s => s.ref === ref);
      if (!mine.some(s => s.valid)) return null;
      const months = [...new Set((row.charges || []).map(chargeMonthKey).filter(isPlausibleMonthKey))].sort();
      let mk = months.at(-1) || "";
      if (mk === curMk && months.length > 1 && asOfDate.getDate() < 28) mk = months.at(-2);
      // Mês de inauguração é incompleto (ex.: Aurora AC set/2026, 54 recargas): usa o mês atual projetado no
      // ritmo de agora (usuário, 23/10/2026: "a ocupação do AC do Aurora não é essa").
      const firstT = mine.filter(x => x.valid).reduce((m, x) => Math.min(m, x.t), Infinity);
      const firstDay = new Date(firstT);
      const firstMk = `${firstDay.getFullYear()}-${pad(firstDay.getMonth() + 1)}`;
      if (mk === firstMk && mk !== curMk && months.includes(curMk)) mk = curMk;
      const projected = mk === curMk;
      // Custos reais: motor oficial (v2, o dos relatórios) — energia por fatura/estimativa, área, gestão,
      // plataforma, custos fixos e da matriz. Imposto central (sobre o recebido pela UBY) entra à parte.
      const fvRow = (FV2.rows || []).find(r => String(r.workId) === String(row.workId) && normalizeStationForCompare(r.stationName || r.station) === normalizeStationForCompare(row.station));
      let f = null;
      try { f = fvRow ? fv2Month(fvRow, mk, ON()) : null; } catch (_) {}
      if (!f || !(f.energy > 0) || !(f.revenue > 0)) return null;
      const ageDays = (asOf - mine.reduce((m, x) => Math.min(m, x.t), Infinity)) / 86400000;
      const power = Number(workPowerById(row.workId) || 0);
      // capacidade = potência × horas disponíveis, contando só desde a primeira recarga (mês de inauguração);
      // no mês atual, a ocupação é a de até agora e o volume é projetado para o mês inteiro no mesmo ritmo.
      const [cy, cm] = mk.split("-").map(Number);
      const mStart = new Date(cy, cm - 1, 1), mEnd = new Date(cy, cm, 1);
      const from = firstT > mStart.getTime() ? new Date(firstDay.getFullYear(), firstDay.getMonth(), firstDay.getDate()) : mStart;
      const avail = stationAvailabilityFor(row.workId, row.station, row.workName);
      let hoursFull = 0, hoursSoFar = 0;
      try { hoursFull = stationAvailableHours(avail, from, mEnd); hoursSoFar = projected ? stationAvailableHours(avail, from, new Date(Math.min(asOf, mEnd.getTime()))) : hoursFull; } catch (_) {}
      const factor = projected && hoursSoFar > 0 && hoursFull > hoursSoFar ? hoursFull / hoursSoFar : 1;
      let capacityKwh = power * hoursFull;
      try { capacityKwh = capacityKWhFor(row.workId, avail, from, mEnd, power); } catch (_) {}
      const own = ["uby", "hybrid"].includes(f.operationModel);
      const taxRate = own ? taxRateFor(mk) / 100 : 0;
      const taxCost = taxRate * Math.max(0, f.revenue - f.platform - f.management);
      const variablePct = (f.areaParticipation + f.platform + f.management + f.ubyRoyalty + f.taxes + taxCost) / f.revenue;
      // Custo fixo é projeção: vale o previsto de agora (mês atual), não o que foi pago no mês de referência
      // (usuário, 07/11/2026: internet do Aurora DC R$ 140 na projeção; desconto de pagamento só no relatório).
      let fixedSrc = f;
      if (mk !== curMk) { try { const fc = fv2Month(fvRow, curMk, ON()); if (fc && Number(fc.matrizCost || 0) + Number(fc.localExtraCosts || 0) > 0) fixedSrc = fc; } catch (_) {} }
      const fixedMonth = Number(fixedSrc.matrizCost || 0) + Number(fixedSrc.localExtraCosts || 0) + Number(fixedSrc.matrizTaxCost || 0);
      const kwhMonth = f.energy * factor, revMonth = f.revenue * factor;
      const netMonth = revMonth * (1 - variablePct) - f.energyCost / f.energy * kwhMonth - fixedMonth;
      const profiles = core.customerProfiles(mine, asOf);
      const freq = profiles.filter(p => p.n >= core.DEFAULTS.frequentSessions);
      const sum = k => freq.reduce((t, p) => t + p[k], 0);
      return {
        site: abbreviatedStationLabel(row.station), ref, workId: row.workId, station: row.station, kind: row.kind, power, capacityKwh, model: operationModelLabel(f.operationModel),
        month: mk, monthLabel: projected ? `${monthLabel(mk)} projetado (ritmo até ${pad(asOfDate.getDate())}/${pad(asOfDate.getMonth() + 1)})` : monthLabel(mk),
        projected, factor, ageDays: Math.round(ageDays), short: ageDays < 56,
        params: { kwh: kwhMonth, price: f.revenue / f.energy, listNow: core.listPrice(mine, asOf) || f.revenue / f.energy,
          energyPerKwh: f.energyCost / f.energy, pctCost: variablePct, fixedMonth },
        result: { operationNet: netMonth, margin: revMonth ? netMonth / revMonth * 100 : 0 },
        costParts: { area: f.areaParticipation / f.revenue, platform: f.platform / f.revenue, management: f.management / f.revenue, tax: (f.taxes + taxCost) / f.revenue, taxRatePct: taxRate * 100 },
        ladder: core.priceLadder(mine.filter(x => asOf - x.t < 90 * 86400000)),
        profile: core.loadProfile(mine, asOf, n0(workPowerById(row.workId, { start: new Date(asOf - 56 * 86400000), end: new Date(asOf) })) || power, 56),
        freq: { clients: freq.length, active: freq.filter(p => p.n30 > 0).length, kwh30: sum("kwh30"), rev30: sum("rev30"), kwhP30: sum("kwhP30"), price30: sum("kwh30") ? sum("rev30") / sum("kwh30") : 0 }
      };
    }).filter(Boolean);
    const ownBySite = new Map(all.map(s => [s.site, s.own]));
    const events = core.priceEvents(all.filter(s => s.valid), asOf).map(e => ({ ...e, own: ownBySite.get(e.site) !== false }));
    return JSON.parse(JSON.stringify({ asOf: asOf ? new Date(asOf).toISOString() : null, sites, events }));
  }

  function club(monthKey) {
    try { ensureClubParticipantsAutoSync(); } catch (_) {}
    const unitData = getGeneralUnitData();
    const charges = getUbyOperationCharges(unitData).filter(c => Number(c.revenue || 0) > 0);
    const monthsList = clubCompetitionMonths(charges);
    const mk = monthsList.includes(monthKey) ? monthKey : monthsList.at(-1) || "";
    const monthCharges = mk ? charges.filter(c => chargeMonthKey(c) === mk) : [];
    const participants = clubParticipantsStore().rows;
    // Quem só pagou pela Raio sem nome: o cadastro de clientes dá o nome pelo celular.
    const named = list => list.map(r => (r.named === false && registryNames.get(phoneId(r.phone)))
      ? { ...r, name: registryNames.get(phoneId(r.phone)), named: true } : r);
    const clubRows = list => enrichClubClientRows(named(clubClientRows(list)), participants);
    const accumulated = clubRows(charges);
    const accByKey = new Map();
    accumulated.forEach(row => clubParticipantKeys(row).forEach(key => accByKey.set(key, row)));
    const monthRows = clubRows(monthCharges);
    const rows = monthRows.map((row, index) => {
      const acc = clubParticipantKeys(row).map(key => accByKey.get(key)).find(Boolean);
      return { position: index + 1, name: row.name, email: row.email, phone: row.phone, points: row.points, revenue: row.revenue, energy: row.energy,
        sessions: row.count, registered: !!row.registered, lastDate: iso(row.lastDate), accumulatedPoints: acc?.points || row.points,
        benefit: clubBenefitForPosition(index + 1) };
    });
    const rankKeys = new Map();
    monthRows.forEach(row => clubParticipantKeys(row).forEach(k => rankKeys.set(k, row)));
    const store = clubParticipantsStore();
    return {
      monthKey: mk, label: mk ? monthLabel(mk) : "—", months: monthsList.map(k => ({ key: k, label: monthLabel(k) })),
      summary: { participants: rows.length, points: sumBy(rows, r => r.points), revenue: sumBy(rows, r => r.revenue),
        withPhone: rows.filter(r => r.phone).length, registered: rows.filter(r => r.registered).length },
      rows,
      form: {
        total: participants.length, updatedAt: store.updatedAt || "", source: store.source || "", endpoint: !!clubFormEndpointUrl(),
        lgpd: participants.filter(p => p.acceptedLgpd).length,
        withVehicle: participants.filter(p => p.vehicleBrand || p.vehicleModel || p.vehiclePlate).length,
        matched: participants.filter(p => clubParticipantKeys(p).some(k => rankKeys.has(k))).length
      },
      notice: clubWinnerNotice(monthRows, mk)
    };
  }

  // Clube UBY com a base na nuvem (linha "club-uby"): parceiros, usos de cupons
  // e participantes importados. Só leitura aqui; a gravação é da tela Clube.
  let clubCloud = { payload: null, updatedAt: null, loadedAt: 0, error: "" };
  async function clubCloudLoad(force) {
    if (!force && clubCloud.loadedAt && Date.now() - clubCloud.loadedAt < 60000) return clubCloud;
    try {
      const r = await window.UBY_SUPABASE.loadClubData();
      clubCloud = { payload: r.payload, updatedAt: r.updatedAt, loadedAt: Date.now(), error: "" };
    } catch (err) { clubCloud = { ...clubCloud, loadedAt: Date.now(), error: err.message || String(err) }; }
    const manual = clubCloud.payload?.participants?.rows;
    if (Array.isArray(manual) && manual.length) { try { mergeClubParticipants(manual, "nuvem (importação)"); } catch (_) {} }
    return clubCloud;
  }
  function clubCouponSummary(rowsAll, mk, monthClients, participants) {
    const eligible = rowsAll.filter(r => !mk || String(r.dateKey || "").startsWith(`${mk}-`));
    const pLookup = clubParticipantLookup(participants);
    const cLookup = new Map();
    monthClients.forEach(c => clubParticipantKeys(c).forEach(k => { if (!cLookup.has(k)) cLookup.set(k, c); }));
    const matchedClients = new Set();
    const groups = new Map();
    eligible.forEach(row => {
      const keys = clubParticipantKeys(row);
      const participant = keys.map(k => pLookup.get(k)).find(Boolean);
      const client = keys.map(k => cLookup.get(k)).find(Boolean);
      const ck = client ? clubParticipantKey(client) : "";
      if (ck) matchedClients.add(ck);
      const coupon = String(row.coupon || "").trim() || "SEM CÓDIGO";
      const g = groups.get(coupon) || { coupon, uses: 0, clubMatches: 0, clients: new Map(), value: 0, discount: 0 };
      g.uses += 1; g.clubMatches += participant ? 1 : 0; g.value += n0(row.value); g.discount += n0(row.discount);
      if (client && ck) g.clients.set(ck, client);
      groups.set(coupon, g);
    });
    return {
      total: rowsAll.length, undated: rowsAll.filter(r => !r.dateKey).length, uses: eligible.length,
      clubMatches: eligible.filter(r => clubParticipantKeys(r).some(k => pLookup.has(k))).length,
      value: sumBy(eligible, r => r.value), discount: sumBy(eligible, r => r.discount),
      clientsRevenue: [...matchedClients].reduce((s, k) => s + n0(cLookup.get(k)?.revenue), 0),
      groups: [...groups.values()].sort((a, b) => b.uses - a.uses || b.value - a.value).map(g => ({ coupon: g.coupon, uses: g.uses, clubMatches: g.clubMatches, clients: g.clients.size,
        value: g.value, discount: g.discount, revenue: [...g.clients.values()].reduce((s, c) => s + n0(c.revenue), 0) })),
      rows: eligible.slice(0, 500).map(r => ({ key: r.key || couponControlIdentityKey(r), dateKey: r.dateKey, coupon: r.coupon, name: r.name, email: r.email, phone: r.phone, partner: r.partner, value: n0(r.value), discount: n0(r.discount), status: r.status || "" }))
    };
  }
  async function clubData(monthKey, force) {
    await waitForReady();
    await clubCloudLoad(force);
    const base = club(monthKey);
    const payload = clubCloud.payload || {};
    const participants = clubParticipantsStore().rows;
    const charges = getUbyOperationCharges(getGeneralUnitData()).filter(c => Number(c.revenue || 0) > 0);
    const monthCharges = base.monthKey ? charges.filter(c => chargeMonthKey(c) === base.monthKey) : [];
    const consumedKeys = new Set();
    clubClientRows(charges).forEach(r => clubParticipantKeys(r).forEach(k => consumedKeys.add(k)));
    return JSON.parse(JSON.stringify({
      ...base,
      cloud: { exists: !!clubCloud.payload, updatedAt: clubCloud.updatedAt, error: clubCloud.error, legacyImportedAt: payload.legacyImportedAt || "" },
      partners: Array.isArray(payload.partners) ? payload.partners : [],
      partnerProgram: payload.partnerProgram && typeof payload.partnerProgram === "object" ? payload.partnerProgram : {},
      coupons: clubCouponSummary(Array.isArray(payload.coupons?.rows) ? payload.coupons.rows : [], base.monthKey, clubClientRows(monthCharges), participants),
      couponsMeta: { updatedAt: payload.coupons?.updatedAt || "", source: payload.coupons?.source || "" },
      participantsList: participants.map(p => ({ key: clubParticipantKey(p), name: p.name, phone: p.phone, email: p.email, createdAt: p.createdAtMs ? new Date(p.createdAtMs).toISOString() : "",
        vehicle: [p.vehicleBrand, p.vehicleModel].filter(Boolean).join(" "), plate: p.vehiclePlate || "", lgpd: !!p.acceptedLgpd, regulation: !!p.acceptedRegulation,
        desiredBenefit: p.desiredBenefit || "", region: p.regionInterest || "", indication: [p.indication, p.indicationContact].filter(Boolean).join(" · "),
        consumes: clubParticipantKeys(p).some(k => consumedKeys.has(k)) })),
      manualParticipants: Array.isArray(payload.participants?.rows) ? payload.participants.rows.length : 0
    }));
  }
  // CSV com separador escolhido e aspas ("a;b" dentro de aspas não quebra a coluna).
  function splitDelimited(text, sep) {
    const out = []; let row = [], cell = "", quoted = false;
    for (let i = 0; i < text.length; i++) {
      const ch = text[i];
      if (quoted) { if (ch === '"') { if (text[i + 1] === '"') { cell += '"'; i++; } else quoted = false; } else cell += ch; continue; }
      if (ch === '"') quoted = true;
      else if (ch === sep) { row.push(cell); cell = ""; }
      else if (ch === "\n" || ch === "\r") { if (ch === "\r" && text[i + 1] === "\n") i++; row.push(cell); cell = ""; if (row.some(c => String(c).trim())) out.push(row); row = []; }
      else cell += ch;
    }
    row.push(cell); if (row.some(c => String(c).trim())) out.push(row);
    return out;
  }
  // Leitura de planilha (CSV/Excel) para as importações do Clube, com as mesmas regras da plataforma.
  async function clubParseSheet(file, kind) {
    const buffer = await file.arrayBuffer();
    let rows = [];
    if (/\.csv$/i.test(file.name) || /csv/i.test(file.type || "")) {
      const text = new TextDecoder("utf-8").decode(buffer).replace(/^﻿/, "");
      const first = text.split(/\r?\n/, 1)[0] || "";
      // Excel em português exporta CSV com ";" — lê os dois formatos.
      rows = (first.split(";").length > first.split(",").length) ? splitDelimited(text, ";") : parseCsvRows(text);
    } else {
      const XLSX = await ensureSpreadsheetLibrary();
      const wb = XLSX.read(new Uint8Array(buffer), { type: "array" });
      rows = XLSX.utils.sheet_to_json(wb.Sheets[wb.SheetNames[0]], { header: 1, raw: false, blankrows: false });
    }
    // Valor com ponto decimal ("45.00") viraria 4.500 na leitura brasileira: normaliza para "45,00".
    rows = rows.map(r => Array.isArray(r) ? r.map(c => (typeof c === "string" && /^\s*(R\$\s*)?-?\d+\.\d{1,2}\s*$/.test(c)) ? c.replace(".", ",") : c) : r);
    const out = kind === "coupons" ? couponControlRowsFromSheet(rows).map(r => ({ ...r, key: couponControlIdentityKey(r) })) : clubParticipantsFromRows(rows);
    return JSON.parse(JSON.stringify(out));
  }
  async function clubSyncForm() {
    const merged = await syncClubParticipantsFromSheet({ force: true, silent: true });
    return { total: (merged || []).length };
  }

  // ---------------------------------------------------------------------
  // Análise de uso (Geral de recargas + Painel mensal por estação):
  // horários, permanência, dia da semana, cupons, pagamentos, ociosidade,
  // avaliações e diagnóstico técnico. scope: { kind: 'uby'|'all'|'station',
  // workId, station, monthKey ('' = acumulado) }.
  // ---------------------------------------------------------------------
  function usage(scope = {}) {
    const kind = scope.kind || "uby";
    const unitData = getGeneralUnitData();
    let rows = [];
    if (kind === "station") {
      rows = getGeneralStationRows(unitData).filter(r => String(r.workId) === String(scope.workId) && normalizeStationForCompare(r.stationName) === normalizeStationForCompare(scope.station));
    } else if (kind === "all") {
      rows = getGeneralStationRows(unitData).filter(r => (r.charges || []).length);
    } else if (kind === "partner") {
      rows = getUbyChargerRows(unitData).filter(r => r.included && isPartnerRow(r)).map(r => ({ ...r, stationName: r.station }));
    } else {
      rows = getUbyChargerRows(unitData).filter(r => r.included && !isPartnerRow(r)).map(r => ({ ...r, stationName: r.station }));
    }
    const history = rows.flatMap(r => r.charges || []);
    const monthList = [...new Set(history.map(chargeMonthKey).filter(k => k !== "unknown"))].filter(isPlausibleMonthKey).sort();
    const mk = scope.monthKey === "" ? "" : (monthList.includes(scope.monthKey) ? scope.monthKey : monthList.at(-1) || "");
    const inMonth = c => !mk || chargeMonthKey(c) === mk;
    const charges = history.filter(inMonth);

    // Janela do período: mesma periodWindow('mtd') de cada estação/mês.
    const windows = [];
    rows.forEach(r => {
      const opStart = operationStartForCharges(r.charges || [], r);
      (mk ? [mk] : monthList).forEach(m => {
        const mc = (r.charges || []).filter(c => chargeMonthKey(c) === m);
        if (mc.length) windows.push(periodWindow(mc, m, "mtd", opStart));
      });
    });
    const bounds = windows.length ? { start: new Date(Math.min(...windows.map(w => w.start))), end: new Date(Math.max(...windows.map(w => w.end))) } : null;
    const powerWhen = bounds || mk || undefined;
    const power = kind === "station" ? Number(workPowerById(scope.workId, powerWhen) || 0)
      : rows.filter(r => (r.charges || []).some(inMonth)).reduce((s, r) => s + Number(workPowerById(r.workId, powerWhen) || 0), 0);

    // Capacidade do intervalo: soma, carregador a carregador, potência × horas disponíveis
    // pelo horário de cada um (mesma regra do Resultado do dia). Antes usava a potência
    // somada × o horário de um só carregador, e a ocupação do mesmo dia saía diferente.
    const activeRows = rows.filter(r => (r.charges || []).some(inMonth)).map(r => ({
      workId: r.workId, power: Number(workPowerById(r.workId, powerWhen) || 0), config: stationAvailabilityFor(r.workId, r.stationName || r.station, r.workName) }));
    const capacity = (a, b) => b > a ? activeRows.reduce((s, r) => s + capacityKWhFor(r.workId, r.config, new Date(a), new Date(b), r.power), 0) : 0;
    // Mesma conta de antes para as horas do dia (potência fixa ÷ potência = horas ponderadas).
    const capacityFixed = (a, b) => b > a ? activeRows.reduce((s, r) => s + r.power * stationAvailableHours(r.config, new Date(a), new Date(b)), 0) : 0;
    const dayHoursCap = ref => {
      if (!bounds) return 0;
      const dayStart = new Date(ref.getFullYear(), ref.getMonth(), ref.getDate());
      const dayEnd = new Date(dayStart); dayEnd.setDate(dayEnd.getDate() + 1);
      return capacityFixed(Math.max(dayStart.getTime(), bounds.start.getTime()), Math.min(dayEnd.getTime(), bounds.end.getTime()));
    };
    const dayCapacity = ref => {
      if (!bounds) return 0;
      const dayStart = new Date(ref.getFullYear(), ref.getMonth(), ref.getDate());
      const dayEnd = new Date(dayStart); dayEnd.setDate(dayEnd.getDate() + 1);
      return capacity(Math.max(dayStart.getTime(), bounds.start.getTime()), Math.min(dayEnd.getTime(), bounds.end.getTime()));
    };

    // Para uma estação, o painel mensal usa a estação "aberta" (S.currentWorkId...).
    const saved = { id: S.currentWorkId, name: S.currentWorkName, station: S.currentStationReportName };
    let weekday = [], kpis = null, days = [];
    try {
      if (kind === "station" && rows[0]) {
        S.currentWorkId = String(rows[0].workId); S.currentWorkName = rows[0].workName || ""; S.currentStationReportName = rows[0].stationName || "";
      }
      const wdCap = {};
      if (bounds) for (let c = new Date(bounds.start.getFullYear(), bounds.start.getMonth(), bounds.start.getDate()), g = 0; c <= bounds.end && g < 400; c.setDate(c.getDate() + 1), g++)
        wdCap[c.getDay()] = (wdCap[c.getDay()] || 0) + dayCapacity(c);
      const WD = { Dom: 0, Seg: 1, Ter: 2, Qua: 3, Qui: 4, Sex: 5, Sab: 6, "Sáb": 6 };
      weekday = weekdayOccupancyRows(charges, power, bounds).map(w => {
        const cap = wdCap[w.idx ?? WD[w.label]] || 0;
        return { label: w.label, days: w.days, count: w.count, valid: w.validCount, failed: w.failed,
          revenue: w.revenue, energy: w.energy, clients: w.clientCount, occ: cap > 0 ? w.energy / cap * 100 : 0, avgRevenue: w.avgRevenue, avgKwh: w.avgKwh, avgTicket: w.avgTicket };
      });

      // Ocupação de cada dia do calendário: mesma regra de weekdayOccupancyRows
      // (horas disponíveis do dia recortadas ao período; hoje só as horas já passadas).
      days = dailySeries(charges, history).map(d => {
        const ref = new Date(d.date);
        if (!bounds || !(power > 0) || Number.isNaN(ref.getTime())) return { ...d, occ: null, occHours: 0 };
        const cap = dayCapacity(ref);
        return { ...d, occ: cap > 0 ? d.energy / cap * 100 : null, occHours: power > 0 ? dayHoursCap(ref) / power : 0 };
      });

      if (kind === "station" && mk && rows[0] && charges.length) {
        // renderKPIs() do painel mensal.
        const row = rows[0];
        const window = periodWindow(charges, mk, "mtd", operationStartForCharges(row.charges, row));
        const inWindow = filterChargesByWindow(charges, window);
        const ctx = { workId: row.workId, workName: row.workName, stationName: row.stationName };
        const occ = occByInterval(inWindow, power, window, ctx);
        // Números do mês = todas as linhas do mês, com a regra única (opMetrics); a janela
        // (periodWindow) fica só para a ocupação e para as médias por dia.
        const cur = opMetrics(charges);
        const energy = cur.energy, rev = cur.revenue;
        const days = Math.max(window.hours / 24, 1);
        const dMonth = daysInMonth(mk.split("-")[0], mk.split("-")[1]);
        const calendarDays = Math.max(calendarDayCount(window.start, window.end), 1);
        const cmp = monthlyEquivalentComparison(inWindow, row.charges, window, occ, occ.power);
        // Período anterior: regra única (comparisonWindow) — mesmo dia e horário do mês anterior.
        const [yy, mm] = mk.split("-").map(Number);
        const win = comparisonWindow(new Date(yy, mm - 1, 1), new Date(yy, mm, 1), "mes");
        const prevCharges = (row.charges || []).filter(c => chargeIn(c, win.prevStart, win.prevEnd));
        const prev = opMetrics(prevCharges);
        const prevDays = Math.max(calendarDayCount(win.prevStart, new Date(win.prevEnd.getTime() - 1)), 1);
        kpis = {
          window: { start: iso(window.start), end: iso(window.end), hours: window.hours, live: window.mode === "mtd" && isCurrentMonthKey(mk) },
          occupancy: occ.pct, occEnergy: occ.energy, occPower: occ.power, occHours: occ.hours, prevOccupancy: cmp.occupation,
          comparison: { hasPrevious: prevCharges.length > 0, label: win.label },
          revenue: rev, energy, sessions: cur.sessions, attempts: cur.attempts, clients: cur.clients,
          avgTicket: cur.avgTicket, revPerKwh: cur.revenuePerKwh, avgKwh: cur.avgKwh, validSessions: cur.valid,
          avgDuration: cur.avgDuration, projection: rev * dMonth / Math.max(days, 1),
          projectionEnergy: energy * dMonth / Math.max(days, 1), idleValue: cur.idleValue, failed: cur.failures,
          avgRevenueDay: rev / calendarDays, avgSessionsDay: cur.sessions / calendarDays, calendarDays,
          prev: { revenue: prev.revenue, energy: prev.energy, count: prev.sessions, attempts: prev.attempts, clients: prev.clients, avgTicket: prev.avgTicket, revenuePerKwh: prev.revenuePerKwh,
            avgKwh: prev.avgKwh, avgDuration: prev.avgDuration, idleValue: prev.idleValue, failedCount: prev.failures,
            projection: prev.revenue * dMonth / prevDays, avgRevenueDay: prev.revenue / prevDays, avgSessionsDay: prev.sessions / prevDays }
        };
      }
    } finally {
      S.currentWorkId = saved.id; S.currentWorkName = saved.name; S.currentStationReportName = saved.station;
    }

    const series = usageSeries(charges);
    const payments = {};
    // count = recargas válidas (regra única); R$ = todas as linhas.
    charges.forEach(c => { const k = c.paymentType || "Não informado"; (payments[k] ||= { label: k, count: 0, revenue: 0 }); if (isExecutedCharge(c)) payments[k].count++; payments[k].revenue += Number(c.revenue || 0); });
    // Ociosidade só quando houve cobrança (usuário, 19/11/2026).
    const idle = charges.map(c => ({ c, min: idleToMin(c.idleTime) })).filter(x => x.min >= 1 && Number(x.c.idleValue || 0) > 0).sort((a, b) => b.min - a.min)
      .map(({ c, min }) => ({ start: iso(c.startDate), client: clientDisplayName(c), station: abbreviatedStationLabel(c.station), energy: Number(c.energyKWh || 0),
        revenue: Number(c.revenue || 0), idleMin: min, idleValue: Number(c.idleValue || 0) }));
    const rated = charges.map(c => ({ value: parseRatingValue(c.rating), comment: safeText(c.reviewComment).trim(), start: iso(c.startDate), client: clientDisplayName(c) }))
      .filter(x => x.value > 0 || x.comment);
    const onlyRated = rated.filter(x => x.value > 0);
    const powers = charges.filter(c => durToHours(c.duration) > 0).map(c => c.energyKWh / durToHours(c.duration)).sort((a, b) => a - b);
    const totalH = sumBy(charges, c => durToHours(c.duration));

    return {
      scope: { kind, workId: scope.workId || "", station: scope.station || "", monthKey: mk, label: mk ? monthLabel(mk) : "Acumulado", months: monthList,
        power, bounds: bounds ? { start: iso(bounds.start), end: iso(bounds.end) } : null, stations: rows.length },
      totals: { sessions: charges.filter(isExecutedCharge).length, attempts: charges.length, revenue: sumBy(charges, c => c.revenue), energy: sumBy(charges, c => c.energyKWh), idleValue: sumBy(charges, c => c.idleValue),
        acdc: generalAcDcStats(charges),
        // Ocupação do período: mesma regra do calendário (energia ÷ potência × horas disponíveis).
        // Mesma regra do Comando: cada carregador com a própria potência e o próprio horário, somados.
        ...(() => {
          if (kpis) return { occupancy: kpis.occupancy, occupancyHours: kpis.occHours, power };
          const occ = rows.filter(r => (r.charges || []).some(inMonth)).map(r => stationOccupancyForMonths({ ...r, stationName: r.stationName || r.station }, mk ? [mk] : monthList, "mtd"));
          const maxKWh = sumBy(occ, o => o.maxKWh), energyOcc = sumBy(occ, o => o.energy);
          return { occupancy: maxKWh > 0 ? energyOcc / maxKWh * 100 : null, occupancyHours: occ.length ? Math.max(...occ.map(o => o.hours)) : 0, power };
        })() },
      kpis, weekday,
      recent: { labels: series.labels, count: series.count, energy: series.energy, revenue: series.revenue, idleValue: series.idleValue },
      hours: { labels: series.hourLabels, values: series.hourValues },
      stay: { labels: series.stayLabels, values: series.stayValues },
      coupons: series.couponDetails.map(x => ({ coupon: x.coupon, count: x.count, energy: x.energy, revenue: x.revenue, discount: x.discount })),
      payments: Object.values(payments).sort((a, b) => b.count - a.count),
      idle: idle.slice(0, 80), idleCount: idle.length,
      reviews: { avg: onlyRated.length ? onlyRated.reduce((s, x) => s + x.value, 0) / onlyRated.length : 0, rated: onlyRated.length, comments: rated.filter(x => x.comment).length,
        coverage: charges.length ? onlyRated.length / charges.length * 100 : 0,
        dist: [5, 4, 3, 2, 1].map(st => ({ stars: st, count: onlyRated.filter(x => Math.round(x.value) === st).length })),
        latest: rated.filter(x => x.comment).sort((a, b) => String(b.start).localeCompare(String(a.start))).slice(0, 20) },
      tech: { avgPower: totalH > 0 ? sumBy(charges, c => c.energyKWh) / totalH : 0, medPower: powers.length ? powers[Math.floor(powers.length / 2)] : 0,
        maxPower: powers.length ? Math.max(...powers) : 0, equivHours: power > 0 ? sumBy(charges, c => c.energyKWh) / power : 0,
        revPerHour: totalH > 0 ? sumBy(charges, c => c.revenue) / totalH : 0, connectedHours: totalH },
      days
    };
  }

  // ---------------------------------------------------------------------
  // Financeiro por estação — mesmo cálculo de aggregateUbyFinanceRow(), mês a
  // mês, com o detalhe completo do financeForCharges() do mês escolhido.
  // ---------------------------------------------------------------------
  function financeStations() {
    return getUbyChargerRows(getGeneralUnitData()).filter(r => (r.charges || []).length).map(r => ({
      workId: r.workId, workName: r.workName, station: r.station, kind: r.kind, included: r.included,
      model: normalizeOperationModel(financeSettingsForUbyRow(r, months().at(-1) || "").operationModel)
    }));
  }

  function financeForRowMonth(row, mk) {
    const monthCharges = (row.charges || []).filter(c => chargeMonthKey(c) === mk);
    const settings = financeSettingsForUbyRow(row, mk);
    const matrizCostItems = matrizCostItemsForRow(row, mk);
    const result = financeForCharges(monthCharges, settings, { monthKey: mk, historyCharges: row.charges || [], power: workPowerById(row.workId, mk), matrizCostItems,
      workId: row.workId, workName: row.workName, stationName: row.stationName || row.station,
      courtesyConfig: stationAvailabilityFor(row.workId, row.stationName || row.station, row.workName) });
    return { result, settings, matrizCostItems };
  }

  const pickFinance = r => ({
    model: r.operationModel, revenue: r.revenue, extraRevenue: r.extraRevenue, marketingRevenue: r.marketingRevenue, totalRevenue: r.totalRevenue,
    energy: r.energy, commercialEnergy: r.commercialEnergy, energyCost: r.energyCost, energyRate: r.energyRate, taxes: r.taxes, taxRatePct: r.taxRatePct,
    localExtraCosts: r.localExtraCosts, matrizCost: r.matrizCost, matrizTaxCost: r.matrizTaxCost, matrizCash: r.matrizCash, management: r.management,
    platform: r.platform, ubyRoyalty: r.ubyRoyalty, areaParticipation: r.areaParticipation, areaSharePct: r.areaSharePct, totalOperatingCost: r.totalOperatingCost,
    operationNet: r.operationNet, operationMargin: r.operationMargin, totalCostPerKWh: r.totalCostPerKWh, directCostPerKWh: r.directCostPerKWh,
    resultPerKWh: r.resultPerKWh, contributionPerKWh: r.contributionPerKWh, breakEvenKWh: r.breakEvenKWh, variableCostPerKWh: r.variableCostPerKWh,
    plannedTotalCost: r.plannedTotalCost, plannedTotalCostPerKWh: r.plannedTotalCostPerKWh, ubyNet: r.ubyNet, p3OperationalResult: r.p3OperationalResult,
    p3SocietyProfit: r.p3SocietyProfit, partnerShare: r.partnerShare, saRetention: r.saRetention, investorDistribution: r.investorDistribution,
    partnerInvestorDistribution: r.partnerInvestorDistribution, ubyRetained: r.ubyRetained, investmentValue: r.investmentValue,
    paybackInvestmentValue: r.paybackInvestmentValue, paybackBase: r.paybackBase, paybackMonths: r.paybackMonths, roiMonthly: r.roiMonthly,
    courtesyCharges: r.courtesyCharges, courtesyEnergy: r.courtesyEnergy, courtesyCostExcluded: r.courtesyCostExcluded, receivedBase: r.receivedBase, areaAtSource: r.areaAtSource
  });

  function stationFinanceLegacy(workId, station, monthKey) {
    const row = getUbyChargerRows(getGeneralUnitData()).find(r => String(r.workId) === String(workId) && normalizeStationForCompare(r.station) === normalizeStationForCompare(station));
    if (!row) return null;
    const rowMonths = [...new Set((row.charges || []).map(chargeMonthKey).filter(k => k !== "unknown"))].filter(isPlausibleMonthKey).sort();
    const mk = rowMonths.includes(monthKey) ? monthKey : rowMonths.at(-1) || "";
    const monthly = rowMonths.map(m => { const { result } = financeForRowMonth(row, m); return { key: m, label: monthLabel(m), ...pickFinance(result) }; });
    const detail = mk ? financeForRowMonth(row, mk) : null;
    const r = detail?.result;
    const cfg = detail ? { ...defaultFinanceSettings(), ...detail.settings } : {};
    return {
      workId: row.workId, workName: row.workName, station: row.station, kind: row.kind, included: row.included, monthKey: mk, label: mk ? monthLabel(mk) : "—",
      months: rowMonths.map(m => ({ key: m, label: monthLabel(m) })), modelLabel: r ? operationModelLabel(r.operationModel) : "",
      finance: r ? pickFinance(r) : null,
      settings: detail ? { managementPct: Number(cfg.managementPct || 0), platformPct: Number(cfg.platformPct || 0), taxRatePct: Number(cfg.taxRatePct || 0),
        ubyRoyaltyPct: Number(cfg.ubyRoyaltyPct || 0), energyCostPerKWh: Number(cfg.energyCostPerKWh || 0), investmentValue: Number(cfg.investmentValue || 0),
        saRetentionPct: Number(cfg.saRetentionPct || 0), investorQuotaPct: Number(cfg.investorQuotaPct || 0), p3SocietyPct: Number(cfg.p3SocietyPct || 0),
        energyBillingMode: cfg.energyBillingMode || "" } : null,
      energyComposition: r?.energyComposition ? JSON.parse(JSON.stringify(r.energyComposition)) : null,
      costLines: r ? r.costRuleDetails.filter(d => d.enabled !== false && (Number(d.actual || 0) || Number(d.planned || 0))).map(d => ({ label: d.label, rule: d.displayRule || "",
        actual: Number(d.actual || 0), planned: Number(d.planned || 0), perKWh: d.actualPerKWh, matrix: !!d.isMatrix })) : [],
      revenueLines: r ? r.revenueRuleDetails.filter(d => d.enabled !== false && (Number(d.actual || 0) || Number(d.planned || 0))).map(d => ({ label: d.label, rule: d.displayRule || "",
        actual: Number(d.actual || 0), planned: Number(d.planned || 0), scope: d.scope || "" })) : [],
      planning: r?.planning ? { planningKWh: r.planning.planningKWh, planningRevenue: r.planning.planningRevenue, salePricePerKWh: r.planning.salePricePerKWh,
        targetOccPct: r.planning.targetOccPct, realOccPct: r.planning.realOccPct } : null,
      monthly
    };
  }

  // Destinos do resultado (renderGeneralFinance + renderGeneralFinanceOverview).
  function destinationsLegacy() {
    const unitData = getGeneralUnitData();
    const active = unitData.filter(u => Array.isArray(u.charges) && u.charges.length && (Number(u.count) > 0 || Number(u.energy) > 0 || Number(u.revenue) > 0));
    const rows = generalFinanceByUnit(active).sort((a, b) => {
      const d = financeUnitOutcome(b.finance).value - financeUnitOutcome(a.finance).value;
      return Math.abs(d) > 0.009 ? d : (Number(b.finance?.revenue) || 0) - (Number(a.finance?.revenue) || 0);
    });
    // Mesma soma do renderGeneralFinance(); aplicada à rede toda e, separadamente,
    // só aos ativos da UBY (próprios, híbridos e parceiros com royalty).
    const sumRows = list => {
      const t = list.reduce((acc, row) => { Object.entries(row.finance || {}).forEach(([k, v]) => { if (!["margin", "paybackMonths", "roiMonthly"].includes(k) && Number.isFinite(v)) acc[k] = (acc[k] || 0) + v; }); return acc; }, {});
      t.margin = t.revenue ? t.ownResult / t.revenue * 100 : 0;
      t.paybackMonths = t.paybackInvestmentValue > 0 && t.paybackBase > 0 ? t.paybackInvestmentValue / t.paybackBase : 0;
      t.roiMonthly = t.paybackInvestmentValue > 0 ? t.paybackBase / t.paybackInvestmentValue * 100 : 0;
      return t;
    };
    const m = row => normalizeOperationModel(row.finance?.operationModel);
    const UBY_MODELS = ["uby", "hybrid", "third_party_management"];
    const total = sumRows(rows);
    const ubyTotal = sumRows(rows.filter(r => UBY_MODELS.includes(m(r))));
    const ownTotal = sumRows(rows.filter(r => ["uby", "hybrid"].includes(m(r))));
    const unit = (row, value) => ({ workId: row.workId, workName: row.workName, station: row.stationName || row.workName, model: m(row), modelLabel: operationModelLabel(row.finance?.operationModel), value: Number(value || 0) });
    const byMonth = new Map();
    rows.forEach(row => (row.financeMonths || []).forEach(({ monthKey: mk, result }) => {
      const item = byMonth.get(mk) || { key: mk, label: monthLabel(mk), management: 0, ubyRoyalty: 0, p3SocietyProfit: 0 };
      item.management += Number(result.management || 0); item.ubyRoyalty += Number(result.ubyRoyalty || 0); item.p3SocietyProfit += Number(result.p3SocietyProfit || 0);
      byMonth.set(mk, item);
    }));
    return {
      total: { revenue: total.revenue || 0, extraRevenue: total.extraRevenue || 0, platform: total.platform || 0, ubyRoyalty: total.ubyRoyalty || 0, costs: total.costs || 0,
        areaParticipation: total.areaParticipation || 0, totalOperatingCost: total.totalOperatingCost || 0, management: total.management || 0, p3SocietyProfit: total.p3SocietyProfit || 0,
        p3Gross: total.p3Gross || 0, ubyNet: total.ubyNet || 0, saRetention: total.saRetention || 0, investorDistribution: total.investorDistribution || 0,
        partnerInvestorDistribution: total.partnerInvestorDistribution || 0, ubyRetained: total.ubyRetained || 0, investmentValue: total.investmentValue || 0,
        paybackMonths: total.paybackMonths, roiMonthly: total.roiMonthly, margin: total.margin, courtesyEnergy: total.courtesyEnergy || 0, courtesyCostExcluded: total.courtesyCostExcluded || 0 },
      uby: { revenue: ubyTotal.revenue || 0, totalOperatingCost: ubyTotal.totalOperatingCost || 0, ubyNet: ubyTotal.ubyNet || 0, ubyRoyalty: ubyTotal.ubyRoyalty || 0,
        saRetention: ubyTotal.saRetention || 0, investorDistribution: ubyTotal.investorDistribution || 0, ubyRetained: ubyTotal.ubyRetained || 0,
        management: ubyTotal.management || 0, platform: ubyTotal.platform || 0, areaParticipation: ubyTotal.areaParticipation || 0,
        investmentValue: ownTotal.investmentValue || 0, paybackMonths: ownTotal.paybackMonths, roiMonthly: ownTotal.roiMonthly,
        units: rows.filter(r => UBY_MODELS.includes(m(r))).length },
      groups: {
        uby: rows.filter(r => ["uby", "hybrid", "third_party_management"].includes(m(r))).map(r => unit(r, r.finance?.ubyNet)),
        p3: rows.filter(r => Number(r.finance?.p3OperationalResult || 0) > 0).map(r => unit(r, r.finance?.p3OperationalResult)),
        investors: rows.filter(r => ["uby", "hybrid"].includes(m(r)) && Number(r.finance?.investorDistribution || 0) > 0).map(r => unit(r, r.finance?.investorDistribution)),
        partners: rows.filter(r => ["p3_society", "management_only", "third_party_management"].includes(m(r)) && Number(r.finance?.partnerInvestorDistribution || 0) > 0).map(r => unit(r, r.finance?.partnerInvestorDistribution))
      },
      units: rows.map(r => { const f = r.finance || {}; const o = financeUnitOutcome(f); return { workId: r.workId, workName: r.workName, station: r.stationName || r.workName,
        model: m(r), ubyAsset: UBY_MODELS.includes(m(r)), modelLabel: operationModelLabel(f.operationModel), revenue: f.revenue || 0, totalOperatingCost: f.totalOperatingCost || 0, outcomeLabel: o.label, outcome: o.value,
        destination: o.destination, investmentValue: f.investmentValue || 0, paybackMonths: f.paybackMonths || 0, roiMonthly: f.roiMonthly || 0, margin: f.margin || 0,
        months: (r.financeMonths || []).length }; }),
      management: [...byMonth.values()].sort((a, b) => b.key.localeCompare(a.key))
    };
  }

  async function financeReports() {
    const list = await loadFinanceReportArchive(true);
    // "local-*" são rascunhos que existem só neste navegador (a tela original
    // salva uma cópia ao abrir o relatório; a nuvem está bloqueada aqui).
    return JSON.parse(JSON.stringify((list || []).map(r => ({ id: r.id, local: String(r.id || "").startsWith("local-"), workId: r.workId, stationName: r.stationName || r.stationKey || "", reportType: r.reportType,
      periodKey: r.periodKey, periodStart: r.periodStart, periodEnd: r.periodEnd, status: r.status, version: r.version, generatedAt: r.generatedAt, closedAt: r.closedAt,
      updatedAt: r.updatedAt, by: r.generatedByEmail || "",
      summary: (() => { const p = r.payload || {}; const f = p.finance || p.result || p.totals || p; return { revenue: Number(f.revenue || f.totalRevenue || 0), result: Number(f.operationNet ?? f.ubyNet ?? f.result ?? 0) }; })() }))));
  }

  // ---------------------------------------------------------------------
  // Configuração da rede — parâmetros vigentes de cada carregador (competência
  // mais recente), inclusão na operação UBY, horário e arranjo físico.
  // ---------------------------------------------------------------------
  function networkConfig() {
    const latest = months().at(-1) || "";
    const unitData = getGeneralUnitData();
    return getUbyChargerRows(unitData).map(row => {
      const station = row.station || row.stationName || row.workName;
      const cfg = { ...defaultFinanceSettings(), ...financeSettingsForUbyRow({ ...row, stationName: station }, latest) };
      const model = normalizeOperationModel(cfg.operationModel);
      const avail = stationAvailabilityFor(row.workId, station, row.workName);
      const rules = kind => { try { return normalizeFinanceRules(cfg, kind).filter(r => r.enabled !== false).map(r => ({ label: r.label || r.name || "", basis: r.basis || "", value: Number(r.value || 0), scope: r.scope || "" })); } catch (_) { return []; } };
      const dates = (row.charges || []).map(c => c.startDate).filter(Boolean);
      return {
        workId: row.workId, workName: row.workName, station, kind: row.kind, included: !!row.included, ruleSource: row.ruleSource || "", model,
        sessions: (row.charges || []).length, lastDate: dates.length ? iso(new Date(Math.max(...dates))) : null,
        power: Number(workPowerById(row.workId) || 0),
        schedule: stationScheduleLabel(avail), open24h: avail.open24h !== false, operationStart: avail.operationStart || "",
        layout: { acChargers: avail.acChargers, acPlugs: avail.acPlugs, dcChargers: avail.dcChargers, dcPlugs: avail.dcPlugs },
        managementPct: Number(cfg.managementPct || 0), platformPct: Number(cfg.platformPct || 0), taxRatePct: Number(cfg.taxRatePct || 0),
        ubyRoyaltyPct: Number(cfg.ubyRoyaltyPct || 0), p3SocietyPct: Number(cfg.p3SocietyPct || 0),
        areaMode: cfg.ownerTransferMode || "gross", areaPct: cfg.ownerTransferMode === "net" ? Number(cfg.ownerNetProfitSharePct || 0) : Number(cfg.ownerRevenueSharePct || 0),
        energyCostPerKWh: Number(cfg.energyCostPerKWh || 0), energyBillingMode: cfg.energyBillingMode || "",
        investmentValue: Number(cfg.investmentValue || 0), investorQuotaPct: Number(cfg.investorQuotaPct || 0), saRetentionPct: Number(cfg.saRetentionPct || 0),
        targetOccPct: Number(cfg.targetOccPct || 0), costRules: rules("cost"), revenueRules: rules("revenue"), month: latest
      };
    });
  }

  // =====================================================================
  // Motor financeiro v2 — adaptador.
  // Lê a base uma vez (carregadores, sessões por mês, configurações, matriz),
  // guarda em cache e entrega as contas ao núcleo puro (app/finance-core.js).
  // Nada aqui grava: é leitura e cálculo.
  // =====================================================================
  const CORE = () => window.UBY_FINANCE_CORE;
  const n0 = v => { const x = Number(v); return Number.isFinite(x) ? x : 0; };
  const FV2 = { stamp: "", rows: null, unitData: null, months: [], rowMonths: new Map(), eligible: new Map(), matrix: new Map(), results: new Map() };
  const FIX_LABELS = {
    aggregation: "Payback, ROI e margem pela média mensal (E1/E2)",
    zeroSaleMonths: "Meses sem venda e período ativo do carregador (E3/E7)",
    hybridMarketing: "Híbrido: marketing na divisão AC/DC (E4)",
    courtesyInvoice: "Cortesia do parceiro fora da fatura de energia (E5)",
    monthScope: "Fatura e avulsos só na própria competência (E6)",
    matrixCents: "Rateio da matriz fechando ao centavo",
    powerPerCharger: "Peso por potência dividido no local",
    lossCarry: "Prejuízo compensado antes de distribuir",
    partnerNetBase: "Parceria: gestão e royalty sobre o líquido da plataforma",
    centralTax: "Imposto central no resultado de cada carregador próprio",
    spottSplit: "Gestão P3 pelo líquido, como o split da Spott, e ajuste de fechamento Spott como recarga",
    matrixPaid: "Custo da matriz e regra fixa do carregador usam a conta do mês (valor pago)"
  };
  const MONTH_SPECIFIC = ["energyCopelAmount", "energyCopelKWh", "energyLeaseCreditedKWh"];

  // Último instante com recarga válida e faturamento por dia (todos os carregadores): base da projeção do mês.
  function projectionBase() {
    const daily = {}; let last = 0;
    analyticsSessions("all").forEach(x => { if (!x.valid) return; last = Math.max(last, x.t); daily[x.day] = (daily[x.day] || 0) + x.revenue; });
    return { asOf: last ? new Date(last).toISOString() : "", daily };
  }

  function fv2Stamp() {
    let charges = 0, updated = "";
    Object.values(S.allRechargeRecords || {}).forEach(r => {
      charges += Array.isArray(r?.charges) ? r.charges.length : 0;
      const u = String(r?.updatedAt || r?.summary?.updatedAt || "");
      if (u > updated) updated = u;
    });
    let matrix = 0;
    // Quantidade de custos + valores e baixas: pagar com outro valor muda o resultado do mês.
    try { matrix = JSON.stringify((loadMatrizCosts() || []).map(i => [i.id, i.amount, i.paymentLedger || null])); } catch (_) {}
    let tax = "";
    try { const p = loadNetworkDistribution(); tax = JSON.stringify([p.taxRatePct, p.taxRateFrom, p.taxByMonth]); } catch (_) {}
    return `${Object.keys(S.allRechargeRecords || {}).length}|${charges}|${updated}|${matrix}|${tax}|${window.UBY_RECORDS_VERSION || 0}`;
  }
  function fv2Ensure() {
    const stamp = fv2Stamp();
    if (FV2.rows && FV2.stamp === stamp) return;
    FV2.stamp = stamp;
    FV2.rowMonths.clear(); FV2.eligible.clear(); FV2.matrix.clear(); FV2.results.clear(); FV2.energy = new Map();
    FV2.unitData = getGeneralUnitData();
    FV2.rows = getUbyChargerRows(FV2.unitData).map((row, i) => ({ ...row, stationName: row.station, fv2Id: `${row.workId}::${normalizeStationForCompare(row.station || row.workName || "")}::${i}` }));
    FV2.rows.forEach(row => {
      const by = new Map();
      (row.charges || []).forEach(c => { const mk = chargeMonthKey(c); if (mk === "unknown") return; if (!by.has(mk)) by.set(mk, []); by.get(mk).push(c); });
      FV2.rowMonths.set(row.fv2Id, by);
    });
    FV2.months = [...new Set(FV2.rows.filter(r => r.included).flatMap(r => [...FV2.rowMonths.get(r.fv2Id).keys()]))].filter(isPlausibleMonthKey).sort();
  }
  function fv2Fixes(spec) {
    if (spec === "on" || spec === true) return CORE().FIXES_ON;
    if (!spec || spec === "off") return CORE().FIXES_OFF;
    return Object.fromEntries(CORE().FIXES.map(k => [k, !!spec[k]]));
  }
  const fixKey = fixes => CORE().FIXES.map(k => (fixes[k] ? 1 : 0)).join("");
  const rowFirstMonth = row => [...(FV2.rowMonths.get(row.fv2Id)?.keys() || [])].filter(isPlausibleMonthKey).sort()[0] || "";

  // Configuração da competência. Com monthScope: fatura e avulsos nunca herdam
  // de mês antigo, e mês anterior à primeira configuração não herda a mais recente.
  function fv2Settings(row, mk, fixes) {
    const rec = S.allRechargeRecords[row.workId] || {};
    const root = rec.financialSettings || rec.summary?.financialSettings || {};
    const stationName = row.stationName || row.station || row.workName || "";
    const key = normalizeStationForCompare(canonicalStationNameForWork(row.workId, stationName, row.workName));
    const scoped = root?.chargers?.[key] || {};
    const E = window.UBY_FINANCE_ENGINE;
    const res = E.resolveMonthlySettings(defaultFinanceSettings(), root, scoped, mk);
    let settings = res.settings;
    const flags = [];
    if (fixes.monthScope) {
      const saved = [...new Set([...E.monthKeys(root), ...E.monthKeys(scoped)])].sort();
      if (!res.exact && !res.previousMonth && saved.length) {
        const first = saved[0];
        settings = { ...defaultFinanceSettings(), ...(root[first] || {}), ...(scoped[first] || {}) };
        flags.push("antes-da-primeira-config");
      }
      let inherited = !res.exact;
      const src = res.exact ? settings.periodMeta?.inheritedFrom : "";
      let prior = null;
      if (src && src !== mk && n0(settings.energyCopelAmount) > 0) {
        prior = E.resolveMonthlySettings(defaultFinanceSettings(), root, scoped, src).settings;
        if (MONTH_SPECIFIC.every(f => n0(settings[f]) === n0(prior[f]))) { inherited = true; flags.push("fatura-copiada"); }
      }
      if (inherited) {
        if (!flags.includes("fatura-copiada") && (n0(settings.energyCopelAmount) > 0 || n0(settings.energyLeaseCreditedKWh) > 0)) flags.push("fatura-herdada");
        settings = { ...settings };
        MONTH_SPECIFIC.forEach(f => { settings[f] = 0; });
        ["costRules", "revenueRules"].forEach(k => {
          if (Array.isArray(settings[k]) && settings[k].some(r => r?.basis === "one_off" && r.enabled !== false)) {
            // Mês salvo como cópia de outro (fatura-copiada): só desliga o avulso que já vinha do mês de
            // origem; avulso lançado no próprio mês (ex.: ajuste de fechamento Spott de set/2026) vale.
            const fromSrc = r => !res.exact || !prior || (prior[k] || []).some(o => o?.basis === "one_off" && o.enabled !== false && (o.id === r.id || o.label === r.label));
            settings[k] = settings[k].map(r => (r?.basis === "one_off" && fromSrc(r) ? { ...r, enabled: false } : r));
            flags.push("avulso-herdado");
          }
        });
      }
    }
    return { settings, flags, exact: res.exact, sourceMonth: res.sourceMonth };
  }
  // Mesma preparação do início de financeForCharges().
  function fv2Cfg(settings) {
    const cfg = { ...defaultFinanceSettings(), ...settings };
    if (!settings.operationModel && (n0(settings.p3AcEquityPct) > 0 || n0(settings.p3DcEquityPct) > 0)) cfg.operationModel = "hybrid";
    cfg.costItems = { ...(settings.costItems || {}), ...(settings.extraCosts || {}) };
    if (n0(settings.otherCosts) > 0 && !cfg.costItems.otherCostsLegacy) cfg.costItems.otherCostsLegacy = n0(settings.otherCosts);
    cfg.revenueItems = { ...(settings.revenueItems || {}), ...(settings.extraRevenue || {}) };
    cfg.costRules = normalizeFinanceRules({ ...settings, costItems: cfg.costItems }, "cost");
    cfg.revenueRules = normalizeFinanceRules({ ...settings, revenueItems: cfg.revenueItems }, "revenue");
    cfg.operationModel = normalizeOperationModel(cfg.operationModel);
    return cfg;
  }

  // Com zeroSaleMonths, o rateio da matriz só considera carregadores já em operação
  // na competência: a parte de quem ainda não operava vai para quem operava.
  function fv2Eligible(mk, fixes = CORE().FIXES_OFF) {
    const k = `${mk}|${fixes.zeroSaleMonths ? 1 : 0}`;
    if (!FV2.eligible.has(k)) FV2.eligible.set(k, FV2.rows.filter(r => matrizEligibleRow(r, mk) && (!fixes.zeroSaleMonths || (rowFirstMonth(r) && mk >= rowFirstMonth(r)))));
    return FV2.eligible.get(k);
  }
  // Rateio de um custo da matriz entre todos os destinos da competência (calculado uma vez).
  // Valor pago informado na baixa do mês (Contas a pagar), ou null.
  const matrizPaidIn = (item, mk) => { const led = item.paymentLedger?.[mk]; const v = led?.status === "paid" ? led.amount : null; return v === null || v === undefined || v === "" || !Number.isFinite(Number(v)) ? null : Number(v); };
  function fv2MatrixAlloc(item, mk, fixes) {
    const k = `${item.id}|${mk}|${fixes.matrixCents ? 1 : 0}${fixes.powerPerCharger ? 1 : 0}${fixes.zeroSaleMonths ? 1 : 0}${fixes.matrixPaid ? matrizPaidIn(item, mk) : ""}`;
    if (FV2.matrix.has(k)) return FV2.matrix.get(k);
    const rows = fv2Eligible(mk, fixes);
    const targets = (item.targets || []).filter(t => !t.startMonth || t.startMonth <= mk)
      .map(t => ({ target: t, row: matrizResolveTargetRow(t, rows) || rows.find(c => matrizTargetMatchesRow(t, c)) || null }));
    const byScope = new Map();
    targets.filter(e => e.row).forEach(e => { const s = matrizStationScope(e.row) || matrizScopeKey(e.row); if (!byScope.has(s)) byScope.set(s, e); });
    const active = [...byScope.values()];
    const weights = active.map(e => {
      if (item.allocation === "power" && fixes.powerPerCharger) {
        const sameLocal = rows.filter(r => String(r.workId) === String(e.row.workId)).length || 1;
        return Math.max(0, n0(workPowerById(e.row.workId, mk))) / sameLocal;
      }
      return matrizWeight(e.row, e.target, item, mk);
    });
    let comp = matrizCompetencyAmount(item), cash = matrizCashAmount(item, mk);
    // Custo mensal (competência = caixa) pago com outro valor: o mês usa o pago. Custos diluídos (seguro anual) não.
    const paid = fixes.matrixPaid && !item.scheduledPayment ? matrizPaidIn(item, mk) : null;
    if (paid !== null && cash > 0 && Math.abs(comp - cash) < 0.005) { comp = paid; cash = paid; }
    let shares, cashShares;
    if (fixes.matrixCents) { shares = CORE().allocate(comp, weights); cashShares = CORE().allocate(cash, weights); }
    else {
      const tw = weights.reduce((s, w) => s + w, 0);
      shares = weights.map(w => (tw > 0 ? comp * w / tw : comp / weights.length));
      cashShares = weights.map(w => (tw > 0 ? cash * w / tw : cash / weights.length));
    }
    const out = { active, shares, cashShares };
    FV2.matrix.set(k, out);
    return out;
  }
  function fv2MatrixItems(row, mk, fixes) {
    if (!fixes.matrixCents && !fixes.powerPerCharger && !fixes.zeroSaleMonths) return matrizCostItemsForRow(row, mk, FV2.unitData);
    if (!fv2Eligible(mk, fixes).some(r => r.fv2Id === row.fv2Id)) return [];
    return loadMatrizCosts().filter(item => matrizApplies(item, mk)).flatMap(item => {
      const { active, shares, cashShares } = fv2MatrixAlloc(item, mk, fixes);
      if (!active.length) return [];
      let idx = active.findIndex(e => matrizRowsMatch(e.row, row));
      if (idx < 0) {
        const same = active.map((e, i) => [e, i]).filter(([e]) => String(e.row.workId || "") === String(row.workId || ""));
        if (same.length === 1) idx = same[0][1];
      }
      if (idx < 0 || !(shares[idx] > 0)) return [];
      return [{ id: item.id, label: item.name, category: item.category || "Outros custos", amount: shares[idx], cashAmount: cashShares[idx],
        // Lançado na matriz mas para um carregador só (ex.: seguro do Aurora DC): custo exclusivo dele, não rateio.
        dedicated: (item.targets || []).length === 1,
        coverageMonths: matrizCoverageMonths(item), rule: (item.targets || []).length === 1 ? "exclusivo deste carregador (lançado na matriz)" : `${matrizMethodLabel(item.allocation)} | ${active.length} destino(s)` }];
    });
  }

  // Faturas de energia por período de leitura do carregador (Parâmetros e custos ·
  // Faturas de energia). Ficam em financialSettings.chargers[estação].energyInvoices.
  function fv2InvoiceList(workId, stationName, workName) {
    const rec = S.allRechargeRecords[workId] || {};
    const root = rec.financialSettings || rec.summary?.financialSettings || {};
    const key = normalizeStationForCompare(canonicalStationNameForWork(workId, stationName || workName || "", workName));
    const list = root?.chargers?.[key]?.energyInvoices;
    return Array.isArray(list) ? list : [];
  }
  const localDay = c => {
    const d = c?.startDate || parseDate(c?.startStr || "");
    if (!d || Number.isNaN(d.getTime())) return "";
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
  };
  function dailyDelivered(charges) {
    const out = {};
    (charges || []).forEach(c => { const day = localDay(c); if (day) out[day] = (out[day] || 0) + n0(c.energyKWh); });
    return out;
  }
  function fv2EnergyFor(row) {
    if (!FV2.energy) FV2.energy = new Map();
    if (FV2.energy.has(row.fv2Id)) return FV2.energy.get(row.fv2Id);
    const list = fv2InvoiceList(row.workId, row.stationName || row.station, row.workName);
    if (!list.length) { FV2.energy.set(row.fv2Id, null); return null; }
    // A divisão pela energia entregue precisa do histórico completo; enquanto
    // ele carrega, divide por dia (aproximado, marcado) e pede a carga completa.
    const full = typeof S.overviewSessionsFullyHydrated !== "undefined" && !!S.overviewSessionsFullyHydrated;
    if (!full) { try { loadFull(); } catch (_) {} }
    const out = CORE().energyInvoiceMonths(list, full ? dailyDelivered(row.charges) : {});
    out.partial = !full;
    // Conta rateada com o local começou depois da operação (RK): os meses antes da 1ª fatura rateada seguem
    // com a energia de antes (tarifa da competência), sem estimativa pela fatura nova.
    const refs = out.invoices.map(i => i.ref).sort();
    const firstShared = out.invoices.filter(i => i.shared).map(i => i.ref).sort()[0] || "";
    out.keepBefore = firstShared && firstShared === refs[0] ? firstShared : "";
    FV2.energy.set(row.fv2Id, out);
    return out;
  }

  // Regra fixa do carregador ↔ conta mensal do mesmo tipo (mesma ligação de Parâmetros · Custos e contas).
  // De out/2026 em diante o resultado usa a conta do mês (pago, ou previsto sem baixa); setembro já fechado fica.
  const BILL_RULES_FROM = "2026-10";
  const ENERGY_AVG_FROM = "2026-11";
  const COST_KINDS = [/internet|dados|chip|camera|câmera/i, /alug|loca|vaga/i, /segur/i, /manut/i, /limpez|conserva/i, /monitor|telemetr/i, /licen|software/i];
  const costKindOf = txt => COST_KINDS.findIndex(re => re.test(String(txt || "")));
  function billRuleValues(row, mk, rules) {
    if (mk < BILL_RULES_FROM || !Array.isArray(rules) || !rules.length) return rules;
    let bills = [];
    try { bills = loadMatrizCosts().filter(i => i.scheduledPayment && i.enabled !== false && scheduledPaymentApplies(i, mk) && (i.targets || []).some(t => matrizTargetMatchesRow(t, row))); } catch (_) { return rules; }
    if (!bills.length) return rules;
    const used = new Set();
    return rules.map(r => {
      if (r.basis !== "fixed" || r.enabled === false || !(Number(r.value) > 0)) return r;
      const kind = costKindOf(`${r.id} ${r.label}`);
      const bill = kind < 0 ? null : bills.find(i => !used.has(i.id) && costKindOf(`${i.name} ${i.category}`) === kind);
      if (!bill) return r;
      used.add(bill.id);
      const ov = bill.paymentLedger?.[mk]?.billAmount, override = ov !== undefined && ov !== null && ov !== "" && Number.isFinite(Number(ov)) ? Number(ov) : null;
      const paid = matrizPaidIn(bill, mk), value = paid !== null ? paid : override !== null ? override : Number(bill.amount) || 0;
      return value > 0 ? { ...r, value, billId: bill.id } : r;
    });
  }
  function fv2Month(row, mk, fixes) {
    const k = `${row.fv2Id}|${mk}|${fixKey(fixes)}`;
    if (FV2.results.has(k)) return FV2.results.get(k);
    const charges = FV2.rowMonths.get(row.fv2Id)?.get(mk) || [];
    const resolved = fv2Settings(row, mk, fixes);
    const settings = resolved.settings;
    let flags = resolved.flags;
    let energyInvoice = null;
    if (fixes.monthScope) {
      const e = fv2EnergyFor(row);
      if (e && !(e.keepBefore && mk < e.keepBefore)) {
        energyInvoice = e.months[mk] || { cost: 0, total: 0, parts: [] };
        // Mês em andamento com a fatura dele já lançada: a projeção é kWh vendidos até agora × custo médio por kWh
        // da fatura (Copel + usina/arrendamento), não a fatura inteira — ela só vale inteira no fechamento
        // (usuário, 09/11/2026).
        // De nov/2026 em diante vale também no mês fechado (usuário, 01/12/2026: "manter o raciocínio, diluir no
        // mês seguinte, não ficar pro mês anterior"): a fatura cobre a leitura (ex.: RK 06/10–06/11), então cada
        // mês paga só os kWh que vendeu × o custo médio; o resto da leitura já foi custo do mês dele.
        if ((mk === monthKey(new Date()) || mk >= ENERGY_AVG_FROM) && energyInvoice.parts?.length) {
          const del = energyInvoice.parts.reduce((s, p) => s + n0(p.deliveredKWh), 0);
          const kwh = charges.reduce((s, c) => s + n0(c.energyKWh), 0);
          if (del > 0) {
            const copel = Math.round(n0(energyInvoice.copel) / del * kwh * 100) / 100, lease = Math.round(n0(energyInvoice.lease) / del * kwh * 100) / 100;
            energyInvoice = { ...energyInvoice, copel, lease, total: copel + lease, cost: copel + lease, estimatedCost: 0, estimatedCopel: 0, estimatedLease: 0, projectedAvg: true, avgRate: (n0(energyInvoice.copel) + n0(energyInvoice.lease)) / del };
          }
        }
        flags = flags.filter(f => f !== "fatura-copiada" && f !== "fatura-herdada").concat("energia-por-fatura");
        if (energyInvoice.projectedAvg) flags.push("energia-media-do-mes");
        if (energyInvoice.estimatedCost > 0) flags.push("energia-estimada");
        if (e.partial) flags.push("energia-parcial");
      }
    }
    const cfg = fv2Cfg(settings);
    if (fixes.matrixPaid) cfg.costRules = billRuleValues(row, mk, cfg.costRules);
    if (fixes.monthScope) { const feeRule = occupancyFeeRule(row, mk); if (feeRule) cfg.costRules = [...cfg.costRules, feeRule]; }
    // Imposto da UBY é centralizado (decisão de 08/10/2026): a guia é emitida pela matriz sobre tudo o
    // que a UBY faturou, não por carregador. O resultado de cada carregador próprio fica antes do imposto;
    // a rede cobra o imposto inteiro (taxBase × alíquota ou valor da guia) numa linha própria.
    if (fixes.centralTax && ["uby", "hybrid"].includes(cfg.operationModel)) cfg.taxRatePct = 0;
    const stationName = row.stationName || row.station;
    const courtesy = courtesyFinanceBreakdown(charges, stationAvailabilityFor(row.workId, stationName, row.workName), cfg.energyCostPerKWh);
    const planning = financePlanningContext(charges, mk, cfg, row.charges || [], workPowerById(row.workId, mk));
    // Valor do repasse ao local ajustado à mão em Parâmetros · Área (substitui o calculado no resultado);
    // saldo levado de um mês para o seguinte ou zerado também entra aqui.
    const areaCfg = fv2AreaConfig(row);
    const aa = areaAdjustState(areaCfg, mk);
    // Pago com valor informado → fica o pago; valor lançado → lançado + saldo; senão calculado + saldo.
    const areaAdjust = !aa.touched ? null
      : aa.paidAmount !== null ? { total: aa.paidAmount, reimburse: !!areaCfg?.reimburseEnergy }
      : aa.own !== null ? { total: aa.own + aa.carryIn, reimburse: !!areaCfg?.reimburseEnergy }
      : { total: null, extra: aa.carryIn, reimburse: !!areaCfg?.reimburseEnergy };
    const result = CORE().computeMonth({
      monthKey: mk, model: cfg.operationModel, cfg,
      revenue: charges.reduce((s, c) => s + c.revenue, 0), energy: charges.reduce((s, c) => s + c.energyKWh, 0),
      acRevenue: charges.filter(c => chargerKind(c) === "ac").reduce((s, c) => s + c.revenue, 0),
      dcRevenue: charges.filter(c => chargerKind(c) === "dc").reduce((s, c) => s + c.revenue, 0),
      // Recargas da Raio (operadora em paralelo com a Spott): taxa e gestão próprias no financeiro.
      raioRevenue: charges.filter(isRaioCharge).reduce((s, c) => s + c.revenue, 0),
      // Retenção da Raio por operação (taxa com fixo/mínimo, P3 na origem): precisa do dia e do gateway de cada uma.
      // payBase: dia (UTC) em que a recarga terminou — a Stripe conta o prazo de repasse a partir dele.
      raioCharges: charges.filter(isRaioCharge).map(c => {
        const end = c.endDate instanceof Date && !isNaN(c.endDate) && c.endDate > c.startDate ? c.endDate : c.startDate;
        const payBase = end instanceof Date && !isNaN(end) ? end.toISOString().slice(0, 10) : "";
        return { revenue: c.revenue, day: localDayKey(c.startDate), payBase, card: /stripe/i.test(`${c.paymentMethod || ""} ${c.rawStatus || ""}`) };
      }),
      courtesy: { treatment: courtesy.treatment, energy: courtesy.energy, energyCost: courtesy.energyCost, commercialEnergy: courtesy.commercialEnergy, charges: courtesy.charges, revenue: courtesy.revenue },
      planning, matrixItems: fv2MatrixItems(row, mk, fixes), energyInvoice, areaAdjust, energyReimb: fv2EnergyReimbFor(row, mk),
      // Imposto da UBY sobre o recebido, já no carregador (usuário, 26/10/2026: "aparecer já no relatório e nas
      // leituras individuais, sem duplicar"). A rede cobra o total e desconta o que saiu de cada carregador.
      receivedTax: fixes.centralTax && ["uby", "hybrid"].includes(cfg.operationModel) ? { pct: taxRateFor(mk), areaAtSource: areaAtSourceIn(areaCfg, mk) } : null
    }, fixes);
    result.flags = flags;
    result.sessions = charges.length;
    FV2.results.set(k, result);
    return result;
  }
  // Meses que entram para o carregador: com zeroSaleMonths, do primeiro mês com
  // venda em diante (com ou sem venda); sem a correção, como a plataforma original.
  function fv2RowMonths(row, fixes, monthKey) {
    const own = capMonths([...(FV2.rowMonths.get(row.fv2Id)?.keys() || [])].filter(isPlausibleMonthKey).sort());
    if (monthKey) return fixes.zeroSaleMonths ? (own[0] && monthKey >= own[0] ? [monthKey] : []) : [monthKey];
    return fixes.zeroSaleMonths ? fv2Months().filter(m => own[0] && m >= own[0]) : own;
  }
  // Alíquota de impostos da UBY na competência: a última "a partir de" até o mês; senão a alíquota geral.
  function taxRateFor(mk) {
    const p = loadNetworkDistribution();
    const from = p.taxRateFrom || {};
    const key = Object.keys(from).filter(k => k <= mk).sort().pop();
    return key ? n0(from[key]) : n0(p.taxRatePct);
  }
  function fv2Policy() {
    const p = loadNetworkDistribution();
    // SCP, não S.A. (usuário, 26/10/2026): sem reserva legal, desde o início; fica só o fundo de reserva
    // (expansionReservePct, 10% do lucro líquido).
    return { legalReservePct: 0, expansionReservePct: p.expansionReservePct, investorPct: p.investorPct, founderPct: p.founderPct,
      quotaValue: p.quotaValue, distributionStartMonth: p.distributionStartMonth, investors: applyInvestorOperationStart(normalizeNetworkInvestors(p.investors)).sort(compareInvestorsByStart),
      taxRatePct: p.taxRatePct || 0, taxRateFrom: p.taxRateFrom || {}, taxByMonth: p.taxByMonth || {}, paymentLedger: p.paymentLedger || {} };
  }
  function fv2NetworkMonthly(fixes) {
    const included = FV2.rows.filter(r => r.included);
    return fv2Months().map(mk => {
      let ownedNet = 0, royalties = 0, taxBase = 0, taxesApplied = 0;
      const rows = [];
      included.forEach(row => {
        const active = !!(rowFirstMonth(row) && mk >= rowFirstMonth(row));
        if (fixes.zeroSaleMonths && !active) return;
        const r = fv2Month(row, mk, fixes);
        const owned = r.operationModel === "uby" || r.operationModel === "hybrid";
        // Imposto sobre o que a UBY RECEBE (usuário, 14/10/2026): a Spott retém a plataforma e repassa a gestão
        // da P3 direto (split); só o restante cai na conta da UBY. Com centralTax; sem ele, faturamento total.
        if (owned) { ownedNet += r.operationNet; taxBase += fixes.centralTax ? (r.taxRateReceived ? n0(r.receivedBase) : n0(r.totalRevenue) - n0(r.platform) - n0(r.management)) : r.totalRevenue; if (fixes.centralTax) taxesApplied += n0(r.taxes); }
        else if (r.operationModel === "third_party_management") { royalties += r.ubyRoyalty; taxBase += r.ubyRoyalty; }
        if (owned || r.operationModel === "third_party_management") rows.push({ station: row.stationName, active, model: r.operationModel, revenue: r.revenue, energyCost: r.energyCost,
          localExtraCosts: r.localExtraCosts, matrizCost: r.matrizCost, taxes: r.taxes, operationNet: r.operationNet, royalty: r.ubyRoyalty, flags: r.flags });
      });
      return { monthKey: mk, ownedNet, royalties, taxBase, taxesApplied, taxPct: fixes.centralTax ? taxRateFor(mk) : undefined, rows };
    });
  }

  // Resultado único com óticas: por carregador (acumulado ou mês), rede por mês e distribuição.
  function financeV2(opts = {}) {
    fv2Ensure();
    const fixes = fv2Fixes(opts.fixes ?? "on");
    const monthKey = opts.monthKey || "";
    const stations = FV2.rows.filter(r => r.included).map(row => {
      const months = fv2RowMonths(row, fixes, monthKey);
      const results = months.map(mk => fv2Month(row, mk, fixes));
      const total = CORE().aggregate(results, fixes, { months: results.length || 1 });
      return { workId: row.workId, workName: row.workName, station: row.stationName, kind: row.kind, model: total.operationModel,
        firstMonth: rowFirstMonth(row), months: results.map(r => ({ monthKey: r.monthKey, revenue: r.revenue, operationNet: r.operationNet, ubyNet: r.ubyNet, energyCost: r.energyCost, matrizCost: r.matrizCost, flags: r.flags })),
        finance: total, flags: [...new Set(results.flatMap(r => r.flags || []))] };
    });
    const net = CORE().network(fv2NetworkMonthly(fixes), fv2Policy(), fixes);
    return { fixes, months: FV2.months, stations, network: net };
  }

  // Paridade: v2 com correções desligadas contra financeForCharges() original, carregador × mês.
  function financeV2Parity() {
    fv2Ensure();
    const OFF = CORE().FIXES_OFF;
    const fields = ["revenue", "totalRevenue", "energyCost", "energyReimbursement", "localExtraCosts", "matrizCost", "extraCosts", "taxes", "management", "platform", "ubyRoyalty",
      "areaParticipation", "operationNet", "ubyNet", "p3SocietyProfit", "partnerShare", "saRetention", "investorDistribution", "partnerInvestorDistribution", "paybackBase", "totalOperatingCost"];
    const included = FV2.rows.filter(r => r.included);
    const t0 = performance.now();
    const legacy = new Map();
    included.forEach(row => FV2.months.forEach(mk => {
      const charges = FV2.rowMonths.get(row.fv2Id)?.get(mk) || [];
      const stationName = row.stationName || row.station;
      legacy.set(`${row.fv2Id}|${mk}`, financeForCharges(charges, financeSettingsForUbyRow(row, mk), { monthKey: mk, historyCharges: row.charges || [], power: workPowerById(row.workId, mk),
        matrizCostItems: matrizCostItemsForRow(row, mk), workId: row.workId, workName: row.workName, stationName, courtesyConfig: stationAvailabilityFor(row.workId, stationName, row.workName) }));
    }));
    const legacyMs = performance.now() - t0;
    FV2.results.clear(); FV2.matrix.clear(); FV2.eligible.clear();
    const t1 = performance.now();
    let checked = 0;
    const diffs = [];
    included.forEach(row => FV2.months.forEach(mk => {
      const v = fv2Month(row, mk, OFF), l = legacy.get(`${row.fv2Id}|${mk}`);
      checked += 1;
      fields.forEach(f => {
        const a = n0(l[f]), b = n0(v[f]);
        if (Math.abs(a - b) > 0.005) diffs.push({ station: row.stationName, monthKey: mk, field: f, legacy: a, v2: b });
      });
    }));
    const v2Ms = performance.now() - t1;
    // Rede por mês: networkUnifiedReportModel original × v2 sem correções.
    const t2 = performance.now();
    const legacyNet = FV2.months.map(mk => ({ monthKey: mk, result: n0(networkUnifiedReportModel({ monthKey: mk }).result) }));
    const legacyNetMs = performance.now() - t2;
    const t3 = performance.now();
    const v2Net = CORE().network(fv2NetworkMonthly(OFF), { ...fv2Policy(), taxRatePct: 0, taxByMonth: {} }, OFF).months;
    const v2NetMs = performance.now() - t3;
    const netDiffs = legacyNet.map((m, i) => ({ monthKey: m.monthKey, legacy: m.result, v2: v2Net[i]?.result || 0 })).filter(m => Math.abs(m.legacy - m.v2) > 0.005);
    return { checked, fields: fields.length, diffs: diffs.slice(0, 200), diffCount: diffs.length, legacyMs, v2Ms, legacyNetMs, v2NetMs, netMonths: legacyNet.length, netDiffs };
  }

  // Impacto de cada correção sozinha e de todas juntas, contra a regra original.
  function financeV2Impact() {
    fv2Ensure();
    const base = financeV2({ fixes: "off" });
    const summarize = r => ({ result: r.network.totals.result, distributable: r.network.totals.distributable, investorPool: r.network.totals.investorPool,
      ownedNet: r.stations.filter(s => s.model === "uby" || s.model === "hybrid").reduce((s, x) => s + x.finance.operationNet, 0),
      ubyNet: r.stations.reduce((s, x) => s + x.finance.ubyNet, 0) });
    const b = summarize(base);
    const compare = run => run.stations.map(s => {
      const o = base.stations.find(x => x.workId === s.workId && x.station === s.station)?.finance || {};
      const f = s.finance;
      return { station: s.station, workName: s.workName, model: s.model,
        operationNet: [n0(o.operationNet), n0(f.operationNet)], ubyNet: [n0(o.ubyNet), n0(f.ubyNet)], matrizCost: [n0(o.matrizCost), n0(f.matrizCost)],
        energyCost: [n0(o.energyCost), n0(f.energyCost)], paybackMonths: [n0(o.paybackMonths), n0(f.paybackMonths)], roiMonthly: [n0(o.roiMonthly), n0(f.roiMonthly)], margin: [n0(o.margin), n0(f.margin)] };
    }).filter(r => ["operationNet", "ubyNet", "matrizCost", "energyCost", "paybackMonths", "roiMonthly", "margin"].some(k => Math.abs(r[k][0] - r[k][1]) > 0.005));
    const each = CORE().FIXES.map(key => {
      const run = financeV2({ fixes: { [key]: true } });
      const s = summarize(run);
      return { key, label: FIX_LABELS[key], delta: Object.fromEntries(Object.keys(b).map(k => [k, s[k] - b[k]])), stations: compare(run) };
    });
    const allRun = financeV2({ fixes: "on" });
    const flags = allRun.stations.flatMap(s => s.months.filter(m => (m.flags || []).length).map(m => ({ station: s.station, monthKey: m.monthKey, flags: m.flags })));
    const multi = [...new Set(FV2.rows.map(r => r.workId))].map(workId => {
      const rows = FV2.rows.filter(r => String(r.workId) === String(workId));
      return { workId, workName: rows[0]?.workName || workId, power: workPowerById(workId), chargers: rows.map(r => ({ station: r.stationName, kind: r.kind, included: r.included })) };
    }).filter(w => w.chargers.length > 1);
    return { base: b, all: { ...summarize(allRun), delta: Object.fromEntries(Object.keys(b).map(k => [k, summarize(allRun)[k] - b[k]])) }, each, flags,
      multiChargerSites: multi, stationsAll: compare(allRun), quotaValue: allRun.network.quotaValue, distributionStartMonth: allRun.network.distributionStartMonth,
      networkMonths: { before: base.network.months, after: allRun.network.months }, investors: { before: base.network.investors, after: allRun.network.investors } };
  }

  // =====================================================================
  // Financeiro oficial da nova — motor v2 com as correções aprovadas em
  // 26/09/2026 ("se você tiver certeza que agora estão corretos pode seguir").
  // Mesmo formato de saída das versões originais (…Legacy), para as telas.
  // =====================================================================
  const ON = () => CORE().FIXES_ON;
  function fv2RowAgg(row, monthKey = "") {
    const fixes = ON();
    const months = fv2RowMonths(row, fixes, monthKey);
    const results = months.map(mk => fv2Month(row, mk, fixes));
    const f = CORE().aggregate(results, fixes, { months: results.length || 1 });
    f.costs = f.energyCost + f.extraCosts + f.taxes;
    return { row, months, results, f };
  }
  // Soma de vários carregadores: investimento soma; payback = investimento ÷ resultado médio mensal da carteira.
  function fv2SumRows(list) {
    const t = Object.fromEntries(CORE().ADDITIVE.map(k => [k, list.reduce((s, x) => s + n0(x.f[k]), 0)]));
    t.investmentValue = list.reduce((s, x) => s + n0(x.f.investmentValue), 0);
    t.paybackInvestmentValue = list.reduce((s, x) => s + n0(x.f.paybackInvestmentValue), 0);
    const months = new Set(list.flatMap(x => x.months)).size || 1;
    const base = t.paybackBase / months;
    t.paybackMonths = t.paybackInvestmentValue > 0 && base > 0 ? t.paybackInvestmentValue / base : 0;
    t.roiMonthly = t.paybackInvestmentValue > 0 ? base / t.paybackInvestmentValue * 100 : 0;
    t.margin = t.totalRevenue ? t.ownResult / t.totalRevenue * 100 : 0;
    t.costs = t.energyCost + t.extraCosts + t.taxes;
    return t;
  }
  function fv2Network() { return CORE().network(fv2NetworkMonthly(ON()), fv2Policy(), ON()); }

  function finance(monthKey) {
    fv2Ensure();
    const sourceMonths = fv2Months();
    const isMonthView = !!monthKey && sourceMonths.includes(monthKey);
    const mk = isMonthView ? monthKey : "";
    const aggs = FV2.rows.filter(r => r.included).map(r => fv2RowAgg(r, mk)).filter(x => x.results.length)
      .sort((a, b) => n0(b.f.operationNet) - n0(a.f.operationNet));
    const isPartner = x => x.f.operationModel === "third_party_management";
    const partnerRows = aggs.filter(isPartner), ownRows = aggs.filter(x => !isPartner(x));
    const total = Object.fromEntries(FINANCE_FIELDS.map(f => [f, ownRows.reduce((s, x) => s + n0(x.f[f]), 0)]));
    const partnerRoyalty = partnerRows.reduce((s, x) => s + n0(x.f.ubyRoyalty), 0);
    const totalCostPerKWh = total.commercialEnergy > 0 ? total.totalOperatingCost / total.commercialEnergy : null;
    const margin = total.totalRevenue > 0 ? total.operationNet / total.totalRevenue * 100 : 0;
    const ubyNet = n0(total.ubyNet), profit = ubyNet > 0;
    const saRet = profit ? Math.max(0, n0(total.saRetention)) : 0, investor = profit ? Math.max(0, n0(total.investorDistribution)) : 0;
    const distribution = { ubyNet, hasProfit: profit, saRetention: saRet, investors: investor, retained: profit ? Math.max(0, n0(total.ubyRetained)) : 0,
      quotaPct: (ubyNet - saRet) > 0 ? investor / (ubyNet - saRet) * 100 : 0 };

    // DRE consolidada da rede: ativos UBY + royalties − impostos, com reservas e cotistas pela regra corrigida.
    const ownedDre = aggs.filter(x => ["uby", "hybrid"].includes(x.f.operationModel));
    const sumF = (list, k) => list.reduce((s, x) => s + n0(x.f[k]), 0);
    const owned = Object.fromEntries(["revenue", "extraRevenue", "marketingRevenue", "energyCost", "energyReimbursement", "extraCosts", "matrizCost", "matrizTaxCost", "matrizDedicatedCost", "taxes", "areaParticipation", "management", "platform", "operationNet", "ubyRoyalty", "raioToUby", "spottToUby", "extrasToUby"].map(k => [k, sumF(ownedDre, k)]));
    const net = fv2Network();
    const policy = loadNetworkDistribution();
    const nm = isMonthView ? (net.months.find(m => m.monthKey === mk) || {}) : null;
    const pick = k => (isMonthView ? n0(nm[k]) : n0(net.totals[k]));
    const royalties = partnerRoyalty;
    const operationalResult = n0(owned.operationNet);
    const networkTaxes = pick("taxes");
    const networkResult = operationalResult + royalties - networkTaxes;
    const legalReserve = pick("legalReserve"), expansionReserve = pick("expansionReserve"), investorPool = pick("investorPool");
    const soldQuotas = Math.min(n0(policy.soldQuotas), n0(policy.totalQuotas) || 1);
    const networkRevenue = n0(owned.revenue) + n0(owned.extraRevenue) + n0(owned.marketingRevenue);
    const dre = {
      ownedCount: ownedDre.length, partnerCount: partnerRows.length,
      rechargeRevenue: n0(owned.revenue), extraRevenue: n0(owned.extraRevenue), royalties, marketing: n0(owned.marketingRevenue),
      networkRevenue, energyCost: n0(owned.energyCost), energyReimbursement: n0(owned.energyReimbursement), directOperation: Math.max(0, n0(owned.extraCosts) - n0(owned.matrizCost)),
      taxes: n0(owned.taxes), areaAtSource: n0(owned.areaAtSource), matrizTaxCost: n0(owned.matrizTaxCost), matrizDedicated: n0(owned.matrizDedicatedCost),
      otherMatriz: Math.max(0, n0(owned.matrizCost) - n0(owned.matrizTaxCost) - n0(owned.matrizDedicatedCost)), matrizCost: n0(owned.matrizCost),
      management: n0(owned.management), platform: n0(owned.platform), areaParticipation: n0(owned.areaParticipation),
      partnerManagement: sumF(partnerRows, "management"),
      // O que a UBY deve receber por fornecedor (Spott inclui o royalty dos carregadores de terceiros, pago no split).
      toUby: { spott: n0(owned.spottToUby) + n0(royalties), raio: n0(owned.raioToUby), other: n0(owned.extrasToUby) },
      // Cada recarga da Raio com o dia previsto da entrada na conta (conferência pelo extrato, que é por data de entrada).
      raioPayouts: ownedDre.flatMap(x => x.f.raioPayouts || []),
      networkTaxes, networkTaxBase: pick("taxBase"), taxRatePct: isMonthView ? taxRateFor(mk) : n0(policy.taxRatePct), taxesTotal: n0(owned.taxes) + networkTaxes,
      operationalResult, networkResult, margin: networkRevenue ? networkResult / networkRevenue * 100 : 0,
      distributable: pick("distributable"), lossCarried: isMonthView ? n0(nm.carryIn) : n0(net.totals.carryOut),
      legalReserve, expansionReserve, reserve: legalReserve + expansionReserve, investorPool, soldQuotas, perQuota: soldQuotas > 0 ? investorPool / soldQuotas : 0,
      policy: { roundLabel: policy.roundLabel, totalQuotas: n0(policy.totalQuotas), soldQuotas, investorPct: n0(policy.investorPct),
        legalReservePct: n0(policy.legalReservePct), expansionReservePct: n0(policy.expansionReservePct), taxRatePct: n0(policy.taxRatePct) }
    };
    const accAggs = isMonthView ? FV2.rows.filter(r => r.included).map(r => fv2RowAgg(r, "")).filter(x => x.results.length && x.f.operationModel !== "third_party_management") : ownRows;
    const monthly = sourceMonths.map(m => {
      const rs = accAggs.flatMap(x => x.results.filter(r => r.monthKey === m));
      const g = k => rs.reduce((s, r) => s + n0(r[k]), 0);
      return { key: m, label: monthLabel(m), revenue: g("revenue"), cost: g("totalOperatingCost"), result: g("operationNet"), matrizCost: g("matrizCost"), energy: g("energy"),
        costPerKWh: g("commercialEnergy") > 0 ? g("totalOperatingCost") / g("commercialEnergy") : null };
    });
    return {
      engine: "v2", period: { monthKey: mk, label: isMonthView ? monthLabel(mk) : "Acumulado", months: sourceMonths, ...projectionBase() },
      total: { ...total, totalCostPerKWh, plannedCostPerKWh: null, margin, partnerRoyalty, partnerCount: partnerRows.length },
      composition: [
        { label: "Energia", value: total.energyCost, detail: "faturas de energia vinculadas às recargas" },
        { label: "Gestão e plataforma", value: total.management + total.platform, detail: "gestão P3 e tecnologia da operação" },
        { label: "Operação por carregador", value: Math.max(total.extraCosts - total.matrizCost, 0), detail: "despesas próprias dos ativos, sem matriz" },
        { label: "Custos da matriz rateados", value: total.matrizCost, detail: "custos compartilhados distribuídos aos destinos" }
      ],
      distribution, dre, monthly,
      rows: aggs.map(x => {
        const f = x.f, row = x.row;
        return { workId: row.workId, workName: row.workName, station: row.stationName || row.station, kind: row.kind, partner: isPartner(x),
          model: f.operationModel, modelLabel: operationModelLabel(f.operationModel), months: x.results.length,
          revenue: f.revenue, extraRevenue: f.extraRevenue, marketingRevenue: f.marketingRevenue, totalRevenue: f.totalRevenue, energy: f.energy,
          energyCost: f.energyCost, extraCosts: f.extraCosts, matrizCost: f.matrizCost, taxes: f.taxes, management: f.management, platform: f.platform,
          areaParticipation: f.areaParticipation, ubyRoyalty: f.ubyRoyalty, totalOperatingCost: f.totalOperatingCost, operationNet: f.operationNet,
          operationMargin: f.operationMargin, totalCostPerKWh: f.totalCostPerKWh, resultPerKWh: f.resultPerKWh,
          courtesyCharges: f.courtesyCharges, courtesyEnergy: f.courtesyEnergy, courtesyCostExcluded: f.courtesyCostExcluded, receivedBase: f.receivedBase, areaAtSource: f.areaAtSource };
      })
    };
  }

  function investorDistribution() {
    fv2Ensure();
    const net = fv2Network();
    const policy = fv2Policy();
    const idx = net.months.map((m, i) => (m.inDistribution ? i : -1)).filter(i => i >= 0);
    const months = idx.map(i => {
      const m = net.months[i];
      // preTax e taxes mostram o imposto inteiro do mês (o que saiu dos carregadores + o restante da rede).
      return { key: m.monthKey, label: monthLabel(m.monthKey), taxBase: m.taxBase, taxes: n0(m.taxes) + n0(m.taxesApplied), taxSource: m.taxSource, preTax: m.preTax + n0(m.taxesApplied), result: m.result,
        carryIn: m.carryIn, carryOut: m.carryOut, distributable: m.distributable, legalReserve: m.legalReserve, expansionReserve: m.expansionReserve,
        investorPool: m.investorPool, eligibleQuotas: m.eligibleQuotas, perQuota: m.perQuota,
        founderQuotas: m.founderQuotas, founderPct: m.founderPct, founderPool: m.founderPool, newQuotas: m.newQuotas, developerFee: m.developerFee, perNewQuota: m.perNewQuota,
        status: policy.paymentLedger?.[m.monthKey]?.status || "pendente",
        approvedAt: policy.paymentLedger?.[m.monthKey]?.approvedAt || "", approvedBy: policy.paymentLedger?.[m.monthKey]?.approvedBy || "",
        paidAt: policy.paymentLedger?.[m.monthKey]?.paidAt || "", snapshot: policy.paymentLedger?.[m.monthKey]?.snapshot || null };
    });
    const investors = net.investors.map(inv => ({ name: inv.name, quotas: inv.quotas, eligibleFrom: inv.eligibleFrom, status: inv.status, founder: !!inv.founder, newQuota: !!inv.newQuota,
      linkedStation: inv.linkedStation || "", baseEligibleFrom: inv.baseEligibleFrom || inv.eligibleFrom, operationFrom: inv.operationFrom || "", waitingOperation: !!inv.waitingOperation,
      allocations: idx.map(i => inv.allocations[i]), due: inv.due, quotaValue: n0(inv.quotaValue) || net.quotaValue,
      investment: inv.investment, returnRate: inv.returnRate, annualized: inv.annualized, paybackYears: inv.paybackYears }));
    // A taxa da desenvolvedora sai do pool como os repasses: entra na conferência.
    const developerFee = months.reduce((s, m) => s + n0(m.developerFee), 0);
    const totalAllocated = investors.reduce((s, i) => s + i.due, 0) + developerFee;
    const totalPool = months.filter(m => m.eligibleQuotas > 0).reduce((s, m) => s + m.investorPool, 0);
    return { engine: "v2", valid: Math.abs(totalAllocated - totalPool) < 0.02, totalAllocated, totalPool, months, investors, founderPct: net.founderPct, developerFee,
      quotaValue: net.quotaValue, distributionStartMonth: net.distributionStartMonth, taxRatePct: n0(policy.taxRatePct),
      totals: { taxes: months.reduce((s, m) => s + m.taxes, 0), preTax: months.reduce((s, m) => s + m.preTax, 0), result: months.reduce((s, m) => s + m.result, 0) } };
  }

  function stationFinance(workId, station, monthKey) {
    fv2Ensure();
    const row = FV2.rows.find(r => String(r.workId) === String(workId) && normalizeStationForCompare(r.station) === normalizeStationForCompare(station));
    if (!row) return null;
    const fixes = ON();
    const rowMonths = fv2RowMonths(row, fixes, "");
    const mk = rowMonths.includes(monthKey) ? monthKey : rowMonths.at(-1) || "";
    const v2Pick = r => ({ model: r.operationModel, revenue: r.revenue, extraRevenue: r.extraRevenue, marketingRevenue: r.marketingRevenue, totalRevenue: r.totalRevenue,
      energy: r.energy, commercialEnergy: r.commercialEnergy, energyCost: r.energyCost, energyCostGross: r.energyCostGross, energyReimbursement: r.energyReimbursement, energyReimb: r.energyReimb, taxes: r.taxes, localExtraCosts: r.localExtraCosts, matrizCost: r.matrizCost,
      matrizTaxCost: r.matrizTaxCost, matrizDedicatedCost: r.matrizDedicatedCost, matrizCash: r.matrizCash, management: r.management, platform: r.platform, ubyRoyalty: r.ubyRoyalty, areaParticipation: r.areaParticipation,
      areaSharePct: r.areaSharePct, totalOperatingCost: r.totalOperatingCost, operationNet: r.operationNet, operationMargin: r.operationMargin, totalCostPerKWh: r.totalCostPerKWh,
      resultPerKWh: r.energy > 0 ? r.operationNet / r.energy : null, ubyNet: r.ubyNet, p3OperationalResult: r.p3OperationalResult, p3SocietyProfit: r.p3SocietyProfit,
      partnerShare: r.partnerShare, saRetention: r.saRetention, investorDistribution: r.investorDistribution, partnerInvestorDistribution: r.partnerInvestorDistribution,
      ubyRetained: r.ubyRetained, investmentValue: r.investmentValue, paybackInvestmentValue: r.paybackInvestmentValue, paybackBase: r.paybackBase,
      courtesyCharges: r.courtesyCharges, courtesyEnergy: r.courtesyEnergy, courtesyCostExcluded: r.courtesyCostExcluded, receivedBase: r.receivedBase, areaAtSource: r.areaAtSource });
    const monthly = rowMonths.map(m => ({ key: m, label: monthLabel(m), ...v2Pick(fv2Month(row, m, fixes)) }));
    const v = mk ? fv2Month(row, mk, fixes) : null;
    const legacy = mk ? financeForRowMonth(row, mk).result : null; // só métricas de planejamento (break-even, custo variável, meta)
    const acc = CORE().aggregate(rowMonths.map(m => fv2Month(row, m, fixes)), fixes, { months: rowMonths.length || 1 });
    const cfg = mk ? { ...defaultFinanceSettings(), ...fv2Settings(row, mk, fixes).settings } : {};
    const finance = v ? { ...(legacy ? pickFinance(legacy) : {}), ...v2Pick(v), paybackMonths: acc.paybackMonths, roiMonthly: acc.roiMonthly, energyRate: legacy?.energyRate, taxRatePct: n0(cfg.taxRatePct) } : null;
    return {
      engine: "v2", workId: row.workId, workName: row.workName, station: row.station, kind: row.kind, included: row.included, monthKey: mk, label: mk ? monthLabel(mk) : "—",
      months: rowMonths.map(m => ({ key: m, label: monthLabel(m) })), modelLabel: v ? operationModelLabel(v.operationModel) : "",
      flags: v ? v.flags || [] : [], finance,
      // Retorno explicado: o mês sozinho e o acumulado desde o início da operação até esta competência.
      returns: v ? (() => {
        const upTo = rowMonths.filter(m => m <= mk);
        const t = CORE().aggregate(upTo.map(m => fv2Month(row, m, fixes)), fixes, { months: upTo.length || 1 });
        const inv = n0(v.paybackInvestmentValue);
        return { investment: inv,
          month: { key: mk, label: monthLabel(mk), result: n0(v.paybackBase), roi: n0(v.roiMonthly), payback: n0(v.paybackMonths) },
          toDate: { months: upTo.length, from: upTo[0] || "", fromLabel: upTo[0] ? monthLabel(upTo[0]) : "", to: mk, result: n0(t.paybackBase), average: upTo.length ? n0(t.paybackBase) / upTo.length : 0,
            roi: n0(t.roiMonthly), payback: n0(t.paybackMonths), recoveredPct: inv > 0 ? n0(t.paybackBase) / inv * 100 : 0, remaining: Math.max(inv - n0(t.paybackBase), 0) } };
      })() : null,
      settings: v ? { managementPct: n0(cfg.managementPct), platformPct: n0(cfg.platformPct), taxRatePct: n0(cfg.taxRatePct), ubyRoyaltyPct: n0(cfg.ubyRoyaltyPct),
        energyCostPerKWh: n0(cfg.energyCostPerKWh), investmentValue: n0(cfg.investmentValue), saRetentionPct: n0(cfg.saRetentionPct), investorQuotaPct: n0(cfg.investorQuotaPct),
        p3SocietyPct: n0(cfg.p3SocietyPct), energyBillingMode: cfg.energyBillingMode || "",
        reservePct: n0(fv2Policy().expansionReservePct) } : null, // fundo de reserva da SCP (% do lucro líquido), só para leitura por ponto
      energyComposition: v?.energyComposition ? JSON.parse(JSON.stringify(v.energyComposition)) : null,
      costLines: v ? [
        ...v.costRuleDetails.filter(d => d.enabled !== false && (n0(d.actual) || n0(d.planned))).map(d => ({ id: d.id || "", label: d.label, rule: d.displayRule || "", actual: n0(d.actual), planned: n0(d.planned), perKWh: v.energy > 0 ? n0(d.actual) / v.energy : null, matrix: false })),
        ...v.matrixItems.map(i => ({ id: i.id || "", label: /tribut|impost|taxa/i.test(`${i.category || ""} ${i.label || ""}`) ? `Tributo centralizado — ${i.label}` : i.label, rule: i.rule || "Rateio da matriz", actual: n0(i.amount), planned: n0(i.amount), perKWh: v.energy > 0 ? n0(i.amount) / v.energy : null, matrix: true, dedicated: !!i.dedicated }))
      ] : [],
      revenueLines: v ? v.revenueRuleDetails.filter(d => d.enabled !== false && (n0(d.actual) || n0(d.planned))).map(d => ({ id: d.id || "", label: d.label, rule: d.displayRule || "", actual: n0(d.actual), planned: n0(d.planned), scope: d.scope || "" })) : [],
      planning: legacy?.planning ? { planningKWh: legacy.planning.planningKWh, planningRevenue: legacy.planning.planningRevenue, salePricePerKWh: legacy.planning.salePricePerKWh,
        targetOccPct: legacy.planning.targetOccPct, realOccPct: legacy.planning.realOccPct } : null,
      monthly
    };
  }

  function destinations() {
    fv2Ensure();
    const aggs = FV2.rows.filter(r => (r.charges || []).length).map(r => fv2RowAgg(r, "")).filter(x => x.results.length)
      .map(x => ({ ...x, outcome: financeUnitOutcome(x.f) }))
      .sort((a, b) => (Math.abs(b.outcome.value - a.outcome.value) > 0.009 ? b.outcome.value - a.outcome.value : n0(b.f.revenue) - n0(a.f.revenue)));
    const m = x => x.f.operationModel;
    const UBY_MODELS = ["uby", "hybrid", "third_party_management"];
    const total = fv2SumRows(aggs), ubyTotal = fv2SumRows(aggs.filter(x => UBY_MODELS.includes(m(x)))), ownTotal = fv2SumRows(aggs.filter(x => ["uby", "hybrid"].includes(m(x))));
    const unit = (x, value) => ({ workId: x.row.workId, workName: x.row.workName, station: x.row.stationName || x.row.workName, model: m(x), modelLabel: operationModelLabel(m(x)), value: n0(value) });
    const byMonth = new Map();
    aggs.forEach(x => x.results.forEach(r => {
      const item = byMonth.get(r.monthKey) || { key: r.monthKey, label: monthLabel(r.monthKey), management: 0, ubyRoyalty: 0, p3SocietyProfit: 0 };
      item.management += n0(r.management); item.ubyRoyalty += n0(r.ubyRoyalty); item.p3SocietyProfit += n0(r.p3SocietyProfit);
      byMonth.set(r.monthKey, item);
    }));
    return {
      engine: "v2",
      total: { revenue: total.revenue, extraRevenue: total.extraRevenue, platform: total.platform, ubyRoyalty: total.ubyRoyalty, costs: total.costs, areaParticipation: total.areaParticipation,
        totalOperatingCost: total.totalOperatingCost, management: total.management, p3SocietyProfit: total.p3SocietyProfit, p3Gross: total.p3Gross, ubyNet: total.ubyNet,
        saRetention: total.saRetention, investorDistribution: total.investorDistribution, partnerInvestorDistribution: total.partnerInvestorDistribution, ubyRetained: total.ubyRetained,
        investmentValue: total.investmentValue, paybackMonths: total.paybackMonths, roiMonthly: total.roiMonthly, margin: total.margin, courtesyEnergy: total.courtesyEnergy, courtesyCostExcluded: total.courtesyCostExcluded },
      uby: { revenue: ubyTotal.revenue, totalOperatingCost: ubyTotal.totalOperatingCost, ubyNet: ubyTotal.ubyNet, ubyRoyalty: ubyTotal.ubyRoyalty, saRetention: ubyTotal.saRetention,
        investorDistribution: ubyTotal.investorDistribution, ubyRetained: ubyTotal.ubyRetained, management: ubyTotal.management, platform: ubyTotal.platform, areaParticipation: ubyTotal.areaParticipation,
        investmentValue: ownTotal.investmentValue, paybackMonths: ownTotal.paybackMonths, roiMonthly: ownTotal.roiMonthly, units: aggs.filter(x => UBY_MODELS.includes(m(x))).length },
      groups: {
        uby: aggs.filter(x => UBY_MODELS.includes(m(x))).map(x => unit(x, x.f.ubyNet)),
        p3: aggs.filter(x => n0(x.f.p3OperationalResult) > 0).map(x => unit(x, x.f.p3OperationalResult)),
        investors: aggs.filter(x => ["uby", "hybrid"].includes(m(x)) && n0(x.f.investorDistribution) > 0).map(x => unit(x, x.f.investorDistribution)),
        partners: aggs.filter(x => ["p3_society", "management_only", "third_party_management"].includes(m(x)) && n0(x.f.partnerInvestorDistribution) > 0).map(x => unit(x, x.f.partnerInvestorDistribution))
      },
      units: aggs.map(x => ({ workId: x.row.workId, workName: x.row.workName, station: x.row.stationName || x.row.workName, model: m(x), ubyAsset: UBY_MODELS.includes(m(x)),
        modelLabel: operationModelLabel(m(x)), revenue: x.f.revenue, totalOperatingCost: x.f.totalOperatingCost, outcomeLabel: x.outcome.label, outcome: x.outcome.value,
        destination: x.outcome.destination, investmentValue: x.f.investmentValue, paybackMonths: x.f.paybackMonths, roiMonthly: x.f.roiMonthly, margin: x.f.margin, months: x.results.length })),
      management: [...byMonth.values()].sort((a, b) => b.key.localeCompare(a.key))
    };
  }

  // Faturas de energia de um carregador, com a divisão por competência de consumo.
  // `draft` (opcional) simula uma lista ainda não gravada.
  function energyInvoices(workId, station, draft) {
    fv2Ensure();
    const row = FV2.rows.find(r => String(r.workId) === String(workId) && normalizeStationForCompare(r.stationName || r.station || "") === normalizeStationForCompare(station || ""))
      || FV2.rows.find(r => String(r.workId) === String(workId));
    if (!row) return null;
    const list = Array.isArray(draft) ? draft : fv2InvoiceList(row.workId, row.stationName || row.station, row.workName);
    const daily = dailyDelivered(row.charges);
    const fullHistory = typeof S.overviewSessionsFullyHydrated !== "undefined" && !!S.overviewSessionsFullyHydrated;
    const res = CORE().energyInvoiceMonths(list, daily);
    const monthly = {};
    Object.keys(daily).forEach(d => { const mk = d.slice(0, 7); monthly[mk] = (monthly[mk] || 0) + daily[d]; });
    return JSON.parse(JSON.stringify({ workId: row.workId, station: row.stationName || row.station, workName: row.workName, stored: fv2InvoiceList(row.workId, row.stationName || row.station, row.workName),
      invoices: res.invoices, months: res.months, deliveredByMonth: monthly, keepBefore: (() => { const refs = res.invoices.map(i => i.ref).sort(); const fs = res.invoices.filter(i => i.shared).map(i => i.ref).sort()[0] || ""; return fs && fs === refs[0] ? fs : ""; })(), lastDelivery: Object.keys(daily).sort().pop() || "", fullHistory }));
  }
  // Repasse à área (dono do local): participação sobre o faturamento e, quando o
  // ponto ainda usa a energia do local, o reembolso dos kWh vendidos × tarifa do mês.
  // Configuração em financialSettings.chargers[estação].areaAccount.
  function fv2AreaConfig(row) {
    const rec = S.allRechargeRecords[row.workId] || {};
    const root = rec.financialSettings || rec.summary?.financialSettings || {};
    const key = normalizeStationForCompare(canonicalStationNameForWork(row.workId, row.stationName || row.station || row.workName || "", row.workName));
    const c = root?.chargers?.[key]?.areaAccount;
    return c && typeof c === "object" ? c : null;
  }
  // Reembolso de energia recebido de quem usa o medidor do carregador (ex.: lava car no Central JK DC).
  // Configuração em financialSettings.chargers[estação].energyReimb = { payer, months: { "AAAA-MM": { kwh, rate, note, paidAt } } }.
  // Valor do mês = kWh × tarifa (R$/kWh da Copel na fatura do mês, com tributos). Sem tarifa lançada, vale a "fullRate" da
  // fatura do mês (kWh Copel) e, na falta dela, o custo médio por kWh da fatura. Abate o custo de energia;
  // não é receita (sem gestão, sem área, sem imposto).
  function fv2EnergyReimbConfig(row) {
    const rec = S.allRechargeRecords[row.workId] || {};
    const root = rec.financialSettings || rec.summary?.financialSettings || {};
    const key = normalizeStationForCompare(canonicalStationNameForWork(row.workId, row.stationName || row.station || row.workName || "", row.workName));
    const c = root?.chargers?.[key]?.energyReimb;
    return c && typeof c === "object" ? c : null;
  }
  function fv2EnergyReimbFor(row, mk) {
    const cfg = fv2EnergyReimbConfig(row);
    const m = cfg?.months?.[mk];
    const kwh = m ? n0(m.kwh) : 0;
    if (!(kwh > 0)) return null;
    let rate = n0(m.rate), rateSource = "informada";
    const inv = fv2InvoiceList(row.workId, row.stationName || row.station, row.workName).filter(i => i.ref === mk).sort((a, b) => String(b.end || "").localeCompare(String(a.end || "")))[0];
    if (!(rate > 0)) {
      if (inv && n0(inv.fullRate) > 0) { rate = n0(inv.fullRate); rateSource = "kWh Copel da fatura do mês"; }
      else if (inv && n0(inv.kwh) > 0 && n0(inv.copelAmount) > 0) { rate = n0(inv.copelAmount) / n0(inv.kwh); rateSource = "fatura da Copel (média)"; }
    }
    if (!(rate > 0)) return null;
    return { payer: cfg.payer || "Lava Car", kwh, rate, amount: Math.round(kwh * rate * 100) / 100, rateSource, note: m.note || "", paidAt: m.paidAt || "", uc: inv?.uc || "", nf: inv?.nfNumber || "", invoiceRef: inv?.ref || "" };
  }
  const nextMonth = mk => { const [y, m] = mk.split("-").map(Number); const d = new Date(y, m, 1); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`; };
  const prevMonth = mk => { const [y, m] = mk.split("-").map(Number); const d = new Date(y, m - 2, 1); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`; };
  // Estado do repasse de um mês. adjust[mês] = { total, note }: valor do próprio mês lançado à mão
  // (own = null → vale o calculado). paidInfo[mês] = { amount, due, diff, diffMode }: valor
  // efetivamente pago; a diferença (devido − pago, gravada no pagamento) vai ao mês seguinte
  // (diffMode "next") ou é zerada ("drop"). Pago = valor que fica no resultado do mês.
  // Área paga na origem: a Spott divide direto com o local a partir do mês marcado (ex.: Shopping Aurora,
  // out/2026). A UBY não paga esse repasse nem recolhe imposto sobre ele.
  // Exceção por mês (adjust[mês].receivedByUby): o split não funcionou e a UBY recebeu tudo (Aurora, set e
  // out/2026). O mês volta a ser conta a pagar da UBY, que recolhe o imposto sobre tudo e repassa a parte do
  // local já sem esse imposto (adjust[mês].total = parte do local − imposto; dueDate = vencimento combinado).
  const areaReceivedByUby = (cfg, mk) => !!cfg?.adjust?.[mk]?.receivedByUby;
  const areaAtSourceIn = (cfg, mk) => !!(cfg && cfg.adjust?.[mk]?.receivedByUby !== true && /^\d{4}-\d{2}$/.test(cfg.splitAtSourceFrom || "") && mk >= cfg.splitAtSourceFrom);
  // Acertos pontuais conservam a competência e podem vencer em outra data.
  function areaPaymentDue(cfg, mk, dueDay) {
    const date = cfg?.adjust?.[mk]?.dueDate;
    if (/^\d{4}-\d{2}-\d{2}$/.test(date || "") && Number.isFinite(Date.parse(date)) && new Date(date).toISOString().slice(0, 10) === date) return date;
    return `${nextMonth(mk)}-${String(dueDay).padStart(2, "0")}`;
  }
  function areaAdjustState(cfg, mk) {
    const adj = cfg?.adjust?.[mk];
    const own = adj && adj.total !== null && adj.total !== "" && Number.isFinite(Number(adj.total)) ? Math.round(Number(adj.total) * 100) / 100 : null;
    const pm = prevMonth(mk);
    const prevInfo = cfg?.paidInfo?.[pm];
    const carryIn = cfg?.paid?.[pm] && prevInfo?.diffMode === "next" ? Math.round(n0(prevInfo.diff) * 100) / 100 : 0;
    const info = cfg?.paid?.[mk] && cfg?.paidInfo?.[mk] && Number.isFinite(Number(cfg.paidInfo[mk].amount)) ? cfg.paidInfo[mk] : null;
    const paidAmount = info ? Math.round(Number(info.amount) * 100) / 100 : null;
    return { own, carryIn, carryFrom: carryIn ? pm : "", paidAmount, diff: info ? n0(info.diff) : 0, diffMode: info?.diffMode || "",
      note: adj?.note || "", touched: !!adj || carryIn !== 0 || paidAmount !== null };
  }
  function areaAccountRow(row) {
    const fixes = ON();
    const cfg = fv2AreaConfig(row) || {};
    const reimburse = !!cfg.reimburseEnergy;
    const dueDay = Math.min(Math.max(Number(cfg.dueDay) || 10, 1), 28);
    // Ocupação do mês (opcional na prestação de contas): kWh ÷ (potência × horas disponíveis), desde a 1ª recarga
    // e, no mês corrente, até agora — a mesma conta do painel da estação.
    const occPower = n0(workPowerById(row.workId));
    let occAvail = null;
    try { occAvail = stationAvailabilityFor(row.workId, row.stationName || row.station, row.workName); } catch (_) {}
    const seenClients = new Set();
    // 1ª recarga de cada cliente neste ponto (para "novos clientes" do mês na prestação de contas).
    const firstMonthOf = new Map();
    (row.charges || []).filter(c => isExecutedCharge(c)).forEach(c => { const k = clientKeyFromCharge(c), mk0 = chargeMonthKey(c); if (k && mk0 !== "unknown" && (!firstMonthOf.has(k) || mk0 < firstMonthOf.get(k))) firstMonthOf.set(k, mk0); });
    // Carregadores do ponto, para a ocupação por tempo. Vale o cadastro do local (Parâmetros → conectores:
    // carregadores AC + DC), porque a Spott renomeia conectores (19/11/2026: "DC 60kW - 1" → "ROBERT KOCH
    // DC 60kW - 1", "…SHOPPING AURORA DC 1" → "AURORA DC 1", JK 60 kW → "JK DC 80kW"). Sem cadastro: nomes
    // de conector sem o nº (ex.: "…AURORA DC 3 - 1" → "…AURORA DC 3"), contando só os em uso ao mesmo tempo
    // (nome que SUBSTITUI outro não é carregador a mais).
    const occConfigured = Math.round(n0(occAvail?.acChargers) + n0(occAvail?.dcChargers));
    const occPoints = occConfigured > 0 ? occConfigured : (() => {
      const spans = new Map();
      (row.charges || []).forEach(c => {
        const name = String(c.connType || "").trim().replace(/\s*-\s*\d+$/, "");
        const t = c.startDate instanceof Date ? c.startDate.getTime() : NaN;
        if (!name || !Number.isFinite(t)) return;
        const s = spans.get(name);
        if (!s) spans.set(name, [t, t]); else { if (t < s[0]) s[0] = t; if (t > s[1]) s[1] = t; }
      });
      const edges = [...spans.values()].flatMap(([a, b]) => [[a, 1], [b, -1]]).sort((x, y) => x[0] - y[0] || y[1] - x[1]);
      let open = 0, max = 0;
      edges.forEach(([, d]) => { open += d; if (open > max) max = open; });
      return Math.max(1, max);
    })();
    const months = fv2RowMonths(row, fixes, "").map(mk => {
      const r = fv2Month(row, mk, fixes);
      const charges = FV2.rowMonths.get(row.fv2Id)?.get(mk) || [];
      const dates = charges.map(c => c.startDate).filter(d => d instanceof Date && !Number.isNaN(d.getTime())).sort((a, b) => a - b);
      const [y, m] = mk.split("-").map(Number);
      const monthStart = new Date(y, m - 1, 1), monthEnd = new Date(y, m, 0);
      const first = dates[0] && dates[0] > monthStart && mk === rowFirstMonth(row) ? dates[0] : monthStart;
      const energy = n0(r.commercialEnergy ?? r.energy);
      const reimbursement = reimburse ? Math.round(n0(r.energyCost) * 100) / 100 : 0;
      // Base calculada (% × faturamento); o ajuste manual, se houver, fica em total/adjustment.
      const areaCalc = n0(r.areaParticipationCalc ?? r.areaParticipation);
      const area = Math.round(areaCalc * 100) / 100;
      const receivedByUby = areaReceivedByUby(cfg, mk);
      const due = areaPaymentDue(cfg, mk, dueDay);
      const paidAt = cfg.paid?.[mk] || "";
      // Total = soma dos valores exatos, arredondada uma vez (como nas prestações de contas já enviadas).
      const computedTotal = Math.round(((reimburse ? n0(r.energyCost) : 0) + areaCalc) * 100) / 100;
      // Valor do mês (calculado ou lançado à mão) + saldo do mês anterior = devido; se já foi pago
      // com valor informado, o total é o pago e a diferença vai ao mês seguinte ou é zerada.
      const aa = areaAdjustState(cfg, mk);
      const own = aa.own === null ? computedTotal : aa.own;
      const dueAmount = Math.round((own + aa.carryIn) * 100) / 100;
      const total = aa.paidAmount !== null ? aa.paidAmount : dueAmount;
      const atSource = areaAtSourceIn(cfg, mk);
      let occHours = 0, occCap = 0;
      try {
        const occEnd = new Date(Math.min(new Date(y, m, 1).getTime(), Date.now()));
        occHours = occAvail ? stationAvailableHours(occAvail, first, occEnd) : 0;
        occCap = occAvail ? capacityKWhFor(row.workId, occAvail, first, occEnd, occPower) : 0;
      } catch (_) {}
      const occupancy = occPower > 0 && occHours > 0 && occCap > 0 ? n0(r.energy) / occCap * 100 : null;
      // Uso do ponto (opcional na prestação de contas): recargas executadas, tempo médio, clientes e ocupação por
      // tempo = horas carregando somadas de todos os carregadores ÷ (nº de carregadores × horas disponíveis).
      const exec = charges.filter(c => isExecutedCharge(c) && c.startDate instanceof Date && !Number.isNaN(c.startDate.getTime()));
      const spans = exec.map(c => { const s = c.startDate.getTime(); const e = c.endDate instanceof Date && c.endDate.getTime() > s ? c.endDate.getTime() : s + Math.max(n0(durToHours(c.duration)), 1 / 60) * 3600000; return [s, e]; });
      const busyHours = spans.reduce((t, [s, e]) => t + (e - s), 0) / 3600000;
      const monthClients = new Set(exec.map(c => clientKeyFromCharge(c)).filter(Boolean));
      monthClients.forEach(k => seenClients.add(k));
      const sessions = exec.length, avgMinutes = sessions ? busyHours * 60 / sessions : null;
      const newClients = [...monthClients].filter(k => firstMonthOf.get(k) === mk).length;
      // Perfil do mês para os gráficos: minutos carregando e kWh por hora do dia (rateados pelo tempo de cada
      // recarga), início de recargas por dia da semana e totais dia a dia.
      const hourly = Array.from({ length: 24 }, () => ({ busyMin: 0, kWh: 0, starts: 0 }));
      const weekday = Array.from({ length: 7 }, () => ({ sessions: 0, kWh: 0 }));
      const lastDay = Math.min(monthEnd.getDate(), mk === new Date().toISOString().slice(0, 7) ? new Date().getDate() : monthEnd.getDate());
      const daily = Array.from({ length: lastDay }, (_, i) => ({ day: i + 1, sessions: 0, kWh: 0, revenue: 0 }));
      exec.forEach((c, i) => {
        const [s, e] = spans[i], kwh = n0(c.energyKWh), tot = e - s || 1;
        const st = new Date(s); hourly[st.getHours()].starts += 1; weekday[st.getDay()].sessions += 1; weekday[st.getDay()].kWh += kwh;
        const dd = daily[st.getDate() - 1]; if (dd) { dd.sessions += 1; dd.kWh += kwh; dd.revenue += n0(c.revenue); }
        for (let t = s; t < e;) { const d = new Date(t), he = new Date(d.getFullYear(), d.getMonth(), d.getDate(), d.getHours() + 1).getTime(), ov = Math.min(e, he) - t;
          hourly[d.getHours()].busyMin += ov / 60000; hourly[d.getHours()].kWh += kwh * ov / tot; t = he; }
      });
      const periodDays = Math.max(1, (Math.min(new Date(y, m, 1).getTime(), Date.now()) - first.getTime()) / 86400000);
      // Ponto que ganhou ou perdeu carregador: conta os que ele tinha no fim daquele mês.
      const moved = movesOf(row.workId, row.stationName || row.station).length ? equipmentAt(row.workId, row.stationName || row.station, occAvail, new Date(y, m, 1).getTime() - 1) : null;
      const monthPoints = moved ? Math.max(1, moved.ac + moved.dc) : occPoints;
      const timeOccupancy = occHours > 0 ? Math.min(100, busyHours / (monthPoints * occHours) * 100) : null;
      const status = atSource ? "na origem (Spott)" : paidAt ? "pago" : total < 0 ? "saldo negativo" : !(total > 0) ? "sem repasse" : (new Date(`${due}T23:59:59`) < new Date() ? "vencido" : "a pagar");
      return { key: mk, label: monthLabel(mk), periodStart: iso(first), periodEnd: iso(monthEnd), revenue: n0(r.totalRevenue), energy, rate: energy > 0 ? n0(r.energyCost) / energy : 0,
        reimbursement, reimbursementExact: reimburse ? n0(r.energyCost) : 0, areaExact: areaCalc, areaPct: n0(r.areaSharePct), areaMode: "gross", area, total, due, paidAt,
        computedTotal, own, dueAmount, adjusted: aa.own !== null, adjustment: Math.round((own - computedTotal) * 100) / 100, adjustNote: aa.note,
        carryIn: aa.carryIn, carryFrom: aa.carryFrom, carryFromLabel: aa.carryFrom ? monthLabel(aa.carryFrom) : "",
        paidAmount: aa.paidAmount, paidGap: aa.paidAmount !== null ? Math.round((dueAmount - aa.paidAmount - aa.diff) * 100) / 100 : 0, paidDiff: aa.paidAmount !== null ? aa.diff : 0, paidDiffMode: aa.diffMode, status, atSource,
        // Recebido inteiro pela UBY: imposto retido = parte do local − valor a repassar.
        receivedByUby, withheldTax: receivedByUby ? Math.round((computedTotal - own) * 100) / 100 : 0, withheldTaxPct: receivedByUby ? n0(cfg.adjust[mk].taxPct) || taxRateFor(mk) : 0, occupancy, occHours, occPower: n0(workPowerById(row.workId, mk)) || occPower, occCapKWh: occCap,
        sessions, busyHours, avgMinutes, occPoints: monthPoints, timeOccupancy, clients: monthClients.size, clientsToDate: seenClients.size,
        newClients, returningClients: monthClients.size - newClients, hourly, weekday, daily, periodDays };
    }).filter(m => m.total !== 0 || m.revenue > 0);
    const sum = k => months.reduce((s, m) => s + n0(m[k]), 0);
    return { workId: row.workId, workName: row.workName, station: row.stationName || row.station, kind: row.kind,
      config: { reimburseEnergy: reimburse, payee: cfg.payee || row.workName, payeeEmail: cfg.payeeEmail || "", dueDay, paid: cfg.paid || {}, paidInfo: cfg.paidInfo || {}, adjust: cfg.adjust || {}, splitAtSourceFrom: cfg.splitAtSourceFrom || "", energyShared: (() => { try { return !!fv2EnergyFor(row)?.invoices?.some(i => i.shared); } catch (_) { return false; } })(), showOccupancy: !!cfg.showOccupancy, showSessions: !!cfg.showSessions, showAvgTime: !!cfg.showAvgTime, showClients: !!cfg.showClients, showOccTime: !!cfg.showOccTime, showPeak: !!cfg.showPeak, showNewClients: !!cfg.showNewClients, showDaily: !!cfg.showDaily, energyByHost: !!cfg.energyByHost, configured: !!fv2AreaConfig(row) },
      months, totals: { revenue: sum("revenue"), energy: sum("energy"), reimbursement: sum("reimbursement"), area: sum("area"), total: sum("total"),
        paid: months.filter(m => m.paidAt).reduce((s, m) => s + m.total, 0) } };
  }
  function areaAccount(workId, station) {
    fv2Ensure();
    const row = FV2.rows.find(r => String(r.workId) === String(workId) && normalizeStationForCompare(r.stationName || r.station || "") === normalizeStationForCompare(station || ""))
      || FV2.rows.find(r => String(r.workId) === String(workId));
    return row ? JSON.parse(JSON.stringify(areaAccountRow(row))) : null;
  }
  // Reembolso de energia recebido (lava car etc.) de um carregador, mês a mês, para a tela e o PDF de cobrança.
  function energyReimbursement(workId, station) {
    fv2Ensure();
    const row = FV2.rows.find(r => String(r.workId) === String(workId) && normalizeStationForCompare(r.stationName || r.station || "") === normalizeStationForCompare(station || ""))
      || FV2.rows.find(r => String(r.workId) === String(workId));
    if (!row) return null;
    const cfg = fv2EnergyReimbConfig(row) || {};
    const keys = Object.keys(cfg.months || {}).filter(isPlausibleMonthKey).sort();
    const months = keys.map(mk => {
      const r = fv2EnergyReimbFor(row, mk), m = cfg.months[mk] || {};
      return { key: mk, label: monthName(mk), kwh: n0(m.kwh), rate: r ? r.rate : n0(m.rate), amount: r ? r.amount : 0, rateSource: r ? r.rateSource : "sem tarifa", uc: r?.uc || "", nf: r?.nf || "", note: m.note || "", paidAt: m.paidAt || "", dueDate: m.dueDate || "" };
    });
    return JSON.parse(JSON.stringify({ workId: row.workId, workName: row.workName, station: row.stationName || row.station, payer: cfg.payer || "Lava Car", payerDoc: cfg.payerDoc || "", months,
      totals: { kwh: months.reduce((a, m) => a + m.kwh, 0), amount: months.reduce((a, m) => a + m.amount, 0), paid: months.filter(m => m.paidAt).reduce((a, m) => a + m.amount, 0) } }));
  }
  // Contas a receber (20/12/2026): reembolso de energia cobrado e ainda não recebido (usuário: "o cara do Lava
  // Rápido não pagou ainda os 240 … tem que aparecer na plataforma"). Sai da lista ao marcar recebido.
  function energyReceivables(today) {
    fv2Ensure();
    const DAY = 86400000, seen = new Set(), list = [];
    const t0 = new Date(today.getFullYear(), today.getMonth(), today.getDate(), 12);
    FV2.rows.filter(r => r.included).forEach(row => {
      const cfg = fv2EnergyReimbConfig(row);
      Object.keys(cfg?.months || {}).filter(isPlausibleMonthKey).forEach(mk => {
        const m = cfg.months[mk] || {}, station = row.stationName || row.station || "";
        if (m.paidAt || !(n0(m.kwh) > 0)) return;
        const key = `${row.workId}|${normalizeStationForCompare(station)}|${mk}`;
        if (seen.has(key)) return;
        seen.add(key);
        const r = fv2EnergyReimbFor(row, mk);
        const due = /^\d{4}-\d{2}-\d{2}$/.test(m.dueDate || "") ? m.dueDate : "";
        const days = due ? Math.round((new Date(`${due}T12:00:00`) - t0) / DAY) : null;
        list.push({ id: `reimb-${row.workId}-${mk}`, kind: "energyReimb", payer: cfg.payer || "Lava Car", workId: row.workId, workName: row.workName || "", station,
          competence: mk, kwh: n0(m.kwh), rate: r ? r.rate : 0, amount: r ? r.amount : 0, dueDate: due, days, overdue: days !== null && days < 0, note: m.note || "" });
      });
    });
    return list.sort((a, b) => (a.dueDate || "9999").localeCompare(b.dueDate || "9999") || a.competence.localeCompare(b.competence));
  }
  const fmtPctPlain = v => `${String(Math.round(n0(v) * 100) / 100).replace(".", ",")}%`;
  // Repasses à área de todos os meses, por mês de vencimento. Calcular uma vez e filtrar por mês: refazer a
  // conta de área de todos os carregadores para cada mês deixava Contas a pagar ~1 s mais lenta.
  function areaPaymentsByMonth() {
    fv2Ensure();
    const byMonth = new Map();
    FV2.rows.filter(r => r.included && fv2AreaConfig(r)).forEach(row => {
      const acc = areaAccountRow(row);
      acc.months.filter(m => m.total > 0 && !m.atSource).forEach(m => {
        const mk = String(m.due).slice(0, 7);
        if (!byMonth.has(mk)) byMonth.set(mk, []);
        byMonth.get(mk).push({ id: `area-${row.workId}-${m.key}`, kind: "area", workId: row.workId, competence: m.key, dueAmount: m.dueAmount, paidAmount: m.paidAmount,
          name: `Repasse à área · ${acc.config.payee} · ${m.label}`, category: "Repasse à área", supplier: acc.config.payee,
          station: acc.station, workName: row.workName, due: m.due, dueDay: Number(m.due.slice(8, 10)), amount: m.total,
          status: m.paidAt ? "paid" : m.status === "vencido" ? "overdue" : "pending", statusLabel: m.paidAt ? "Pago" : m.status === "vencido" ? "Vencido" : "A pagar",
          paidAt: m.paidAt, source: `Repasse à área (${m.reimbursement ? "energia + " : ""}${fmtPctPlain(m.areaPct)} do faturamento)` });
      });
    });
    return byMonth;
  }
  // Custo condicionado à ocupação (usuário, 23/12/2026, Aurora DC): "se passarmos de 10% de ocupação temos que
  // pagar 2.500 reais no mês seguinte (entra na competência do mês que passou dos 10%)"; abaixo disso não paga.
  // Configuração em financialSettings.chargers[estação].occupancyFee = { enabled, label, payee, amount, threshold, from, dueDay, paid, paidAmounts }.
  // Ocupação = a da plataforma: kWh vendidos ÷ (potência × horas abertas). No mês em andamento vale a de até agora.
  function occupancyFeeConfig(row) {
    const rec = S.allRechargeRecords[row.workId] || {};
    const root = rec.financialSettings || rec.summary?.financialSettings || {};
    const key = normalizeStationForCompare(canonicalStationNameForWork(row.workId, row.stationName || row.station || row.workName || "", row.workName));
    const c = root?.chargers?.[key]?.occupancyFee;
    return c && typeof c === "object" ? c : null;
  }
  function occupancyFeeMonth(row, mk) {
    const cfg = occupancyFeeConfig(row);
    if (!cfg) return null;
    // Mês encerrado conta o mês inteiro, mesmo que a última recarga lida seja antes do dia 30/31.
    const provisional = mk >= monthKey(new Date());
    const pct = n0(stationOccupancyForMonths({ ...row, stationName: row.stationName || row.station }, [mk], provisional ? "mtd" : "closed").pct);
    return { key: mk, label: monthLabel(mk), pct, amount: n0((cfg.paid?.[mk] && cfg.paidAmounts?.[mk]) || cfg.amount), due: CORE().occupancyFeeDue(cfg, mk, pct), started: !!cfg.from && mk >= cfg.from, provisional, paidAt: cfg.paid?.[mk] || "" };
  }
  function occupancyFeeRule(row, mk) {
    const m = occupancyFeeMonth(row, mk);
    if (!m?.due) return null;
    const cfg = occupancyFeeConfig(row), pct = String(Math.round(m.pct * 10) / 10).replace(".", ",");
    return { id: "occupancyFee", label: cfg.label || "Adicional por ocupação", enabled: true, basis: "fixed", value: m.amount, scope: "operational", custom: true,
      displayRule: `ocupação ${pct}% (acima de ${fmtPctPlain(cfg.threshold)})${m.provisional ? " · provisório até fechar o mês" : ""}` };
  }
  function occupancyFeePaymentsByMonth() {
    fv2Ensure();
    const byMonth = new Map();
    FV2.rows.filter(r => r.included && occupancyFeeConfig(r)).forEach(row => {
      const cfg = occupancyFeeConfig(row);
      fv2RowMonths(row, ON()).forEach(mk => {
        const m = occupancyFeeMonth(row, mk);
        if (!m.due) return;
        const payMonth = nextMonth(mk), [y, mo] = payMonth.split("-").map(Number);
        const dueDay = Math.min(Math.max(Math.round(n0(cfg.dueDay)) || 10, 1), new Date(y, mo, 0).getDate());
        const due = `${payMonth}-${String(dueDay).padStart(2, "0")}`;
        const overdue = !m.paidAt && new Date(`${due}T23:59:59`) < new Date();
        if (!byMonth.has(payMonth)) byMonth.set(payMonth, []);
        byMonth.get(payMonth).push({ id: `ocupacao-${row.workId}-${mk}`, kind: "ocupacao", workId: row.workId, competence: mk,
          name: `${cfg.label || "Adicional por ocupação"} · ${m.label}`, category: "Adicional por ocupação", supplier: cfg.payee || "",
          station: row.stationName || row.station, workName: row.workName, due, dueDay, amount: m.amount,
          status: m.paidAt ? "paid" : overdue ? "overdue" : "pending", statusLabel: m.paidAt ? "Pago" : overdue ? "Vencido" : m.provisional ? "Previsto (mês em andamento)" : "A pagar",
          paidAt: m.paidAt, source: `Ocupação acima de ${fmtPctPlain(cfg.threshold)}` });
      });
    });
    return byMonth;
  }
  const occupancyFeePayments = (mk, pre) => ((pre || occupancyFeePaymentsByMonth()).get(mk) || []).slice();
  // Para Parâmetros: configuração e ocupação mês a mês.
  function occupancyFee(workId, station) {
    fv2Ensure();
    const row = FV2.rows.find(r => String(r.workId) === String(workId) && (r.stationName || r.station) === station) || FV2.rows.find(r => String(r.workId) === String(workId));
    const cfg = row && occupancyFeeConfig(row);
    return cfg ? { config: JSON.parse(JSON.stringify(cfg)), months: fv2RowMonths(row, ON()).map(mk => occupancyFeeMonth(row, mk)) } : null;
  }
  // Fim do custo condicionado à ocupação
  const areaPayments = (mk, pre) => ((pre || areaPaymentsByMonth()).get(mk) || []).slice();

  // Vencimentos das faturas de energia (Copel e arrendamento) no mês de pagamento.
  function energyPaymentsByMonth() {
    fv2Ensure();
    const byMonth = new Map();
    const seen = new Set();
    FV2.rows.forEach(row => {
      const list = fv2InvoiceList(row.workId, row.stationName || row.station, row.workName);
      // Conta da UC dividida com o local: a parte do carregador é paga ao local no repasse à área (reembolso de
      // energia); sem reembolso ativo, vira conta só da parte do carregador.
      const sharedCalc = list.some(i => i.shared) ? new Map((CORE().energyInvoiceMonths(list, dailyDelivered(row.charges)).invoices || []).map(i => [i.id, i])) : null;
      const reimbursed = !!fv2AreaConfig(row)?.reimburseEnergy;
      list.forEach(inv => {
        const key = `${row.workId}|${inv.id}`;
        if (seen.has(key)) return; seen.add(key);
        if (inv.shared && reimbursed) return;
        if (inv.shared) { const c = sharedCalc?.get(inv.id); inv = { ...inv, copelAmount: c ? c.copel : 0, leaseAmount: c ? c.lease : 0, leaseKWh: 0 }; }
        const lease = n0(inv.leaseAmount) > 0 ? Math.round(n0(inv.leaseAmount) * 100) / 100 : Math.round(n0(inv.leaseKWh) * n0(inv.leaseRate) * 100) / 100;
        [[inv.shared ? "Copel (parte do carregador)" : "Copel", n0(inv.copelAmount), inv.dueDate, inv.paidAt], [inv.shared ? "Usina (parte do carregador)" : "Arrendamento de energia", lease, inv.leaseDueDate || inv.dueDate, inv.leasePaidAt !== undefined ? inv.leasePaidAt : inv.paidAt]].forEach(([name, amount, due, paidAt]) => {
          if (!(amount > 0) || !due) return;
          const overdue = !paidAt && new Date(`${due}T23:59:59`) < new Date();
          const mk = String(due).slice(0, 7);
          if (!byMonth.has(mk)) byMonth.set(mk, []);
          byMonth.get(mk).push({ id: `energia-${inv.id}-${name}`, kind: "energia", workId: row.workId, invoiceId: inv.id, part: name === "Copel" ? "copel" : "lease",
            name: `${name} · fatura ${inv.ref || inv.start}`, category: "Energia", supplier: name === "Copel" ? "Copel" : "Arrendamento",
            station: row.stationName || row.station, workName: row.workName, due, dueDay: Number(String(due).slice(8, 10)), amount,
            status: paidAt ? "paid" : overdue ? "overdue" : "pending", statusLabel: paidAt ? "Pago" : overdue ? "Vencido" : "A pagar", paidAt: paidAt || "", source: "Fatura de energia" });
        });
      });
    });
    return byMonth;
  }
  const energyPayments = (mk, pre) => ((pre || energyPaymentsByMonth()).get(mk) || []).slice();

  // ---------------------------------------------------------------------
  // Central de avisos (27/09/2026). Contas a pagar em primeiro lugar (usuário:
  // "crie mais na parte de contas a vencer"), depois operação e fechamentos.
  // Só lê o que as outras telas já calculam (payments, investorDistribution, v2).
  // ---------------------------------------------------------------------
  function alerts(nowIso) {
    fv2Ensure();
    const now = nowIso ? new Date(nowIso) : new Date();
    const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
    const DAY = 86400000;
    const ymd = d => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
    const mkOf = d => ymd(d).slice(0, 7);
    const addMonths = (mk, n) => { const [y, m] = mk.split("-").map(Number); return mkOf(new Date(y, m - 1 + n, 1)); };
    const cur = mkOf(today);
    const prev = addMonths(cur, -1);
    const n1 = v => String(Math.round(v * 10) / 10).replace(".", ",");
    const items = [];
    const add = (level, kind, title, detail, link, extra = {}) => items.push({ id: `${kind}-${items.length}`, level, kind, title, detail, link, ...extra });

    // 1) Contas: 3 meses para trás (vencidas e não marcadas como pagas) até o próximo mês.
    const bills = [];
    const seen = new Set();
    [-3, -2, -1, 0, 1].forEach(off => {
      const mk = addMonths(cur, off);
      let list = [];
      try { list = payments(mk).list; } catch (_) { return; }
      list.forEach(p => {
        if (p.status === "paid" || !(Number(p.amount) > 0)) return;
        const key = `${p.id}|${mk}`;
        if (seen.has(key)) return;
        seen.add(key);
        const raw = String(p.due || "");
        const due = raw.length === 10 ? new Date(`${raw}T12:00:00`) : new Date(raw);
        if (Number.isNaN(due.getTime())) return;
        const dueDay = new Date(due.getFullYear(), due.getMonth(), due.getDate());
        const days = Math.round((dueDay - today) / DAY);
        if (days > 45) return;
        // Pagamento já agendado no banco (Contas a pagar): não é vencida; passada a data, pede confirmação no extrato.
        const sc = (window.__UBY_BANK_SCHEDULED || {})[key];
        const bucket = sc ? (sc.date <= ymd(today) ? "debitar" : "agendada")
          : days < 0 ? "vencida" : days === 0 ? "hoje" : days <= 3 ? "3dias" : days <= 7 ? "7dias" : mkOf(dueDay) === cur ? "mes" : "proximo";
        bills.push({ id: p.id, key, scheduledDate: sc?.date || "", name: p.name, category: p.category, supplier: p.supplier, station: p.station, workName: p.workName, source: p.source,
          amount: Number(p.amount) || 0, dueDate: ymd(dueDay), days, bucket, monthKey: mk });
      });
    });
    bills.sort((a, b) => a.dueDate.localeCompare(b.dueDate) || b.amount - a.amount);
    const BUCKETS = ["vencida", "hoje", "3dias", "7dias", "mes", "proximo", "debitar", "agendada"];
    const totals = Object.fromEntries(BUCKETS.map(b => [b, { count: 0, amount: 0 }]));
    bills.forEach(b => { totals[b.bucket].count += 1; totals[b.bucket].amount += b.amount; });
    const nextBill = bills.find(b => b.days >= 0) || null;

    // 1b) Contas a receber: reembolso de energia (lava car etc.) cobrado e não recebido.
    let receivables = [];
    try { receivables = energyReceivables(today); } catch (err) { console.warn("[contas a receber]", err.message); }

    // 2) Distribuição aos cotistas: aprovada e ainda não paga; meses sem imposto lançado.
    let inv = null;
    try { inv = investorDistribution(); } catch (_) {}
    (inv?.months || []).forEach(m => {
      if (m.status === "aprovado" && !m.paidAt && m.investorPool > 0) {
        add("atencao", "cotistas", `Distribuição de ${m.label} aprovada e não paga`, `${m.eligibleQuotas} cota(s) · R$ ${n1(m.perQuota)} por cota`, "#/parametros/fechamentos", { amount: m.investorPool });
      }
      if (m.key <= prev && /sem imposto/.test(m.taxSource || "") && m.status !== "pago") {
        add("atencao", "fechamento", `Impostos de ${m.label} não lançados`, "O resultado dos cotistas sai sem imposto até ser lançado em Parâmetros → Cotas, impostos e rodadas.", "#/parametros/cotas");
      }
    });
    const prevMonth = (inv?.months || []).find(m => m.key === prev);
    if (prevMonth && prevMonth.status === "pendente" && today.getDate() >= 5) {
      add(today.getDate() >= 15 ? "atencao" : "info", "fechamento", `Fechamento de ${prevMonth.label} ainda não aprovado`, "Aprovar congela os números do mês para relatórios e pagamentos.", "#/parametros/fechamentos");
    }

    // 3) Faturas de energia do mês passado que ainda são estimativa.
    FV2.rows.filter(r => r.included).forEach(row => {
      try {
        const res = fv2Month(row, prev, ON());
        if ((res.flags || []).includes("energia-estimada") && res.sessions > 0) {
          add("info", "energia", `Fatura de energia de ${monthLabel(prev)} não lançada · ${row.stationName || row.station}`, "O custo de energia dos dias sem fatura está estimado. Lance a fatura (pode ler o PDF da Copel).", "#/parametros/energia");
        }
      } catch (_) {}
    });

    // 4) Importações e carregadores parados.
    const lastOf = row => (row.charges || []).reduce((t, c) => Math.max(t, (c.endDate || c.startDate)?.getTime?.() || 0), 0);
    const active = FV2.rows.filter(r => r.included && (r.charges || []).length);
    const newest = active.reduce((t, r) => Math.max(t, lastOf(r)), 0);
    const hoursNet = newest ? (now - newest) / 3600000 : null;
    if (hoursNet !== null && hoursNet > 24) {
      add(hoursNet > 48 ? "critico" : "atencao", "importacao", `Nenhuma recarga nova há ${Math.round(hoursNet)} h`, "As planilhas do dia das plataformas (Spott, Raio, Move) provavelmente não foram importadas. Importar em Entrada de dados → Importar planilhas.", "#/importar");
    } else {
      active.forEach(row => {
        const last = lastOf(row);
        if (!last) return;
        const recent = row.charges.filter(c => (c.startDate?.getTime?.() || 0) > now - 30 * DAY).length / 30;
        const limit = recent >= 3 ? 24 : recent >= 1 ? 48 : 96;
        const hours = (now - last) / 3600000;
        if (hours > limit) {
          add(hours > limit * 2 ? "critico" : "atencao", "carregador", `${row.stationName || row.station} sem recargas há ${Math.round(hours)} h`,
            `Média de ${n1(recent)} recarga(s) por dia nos últimos 30 dias. Confira se o carregador está ligado e disponível.`, `#/unidades/${encodeURIComponent(row.workId)}/${encodeURIComponent(row.stationName || row.station)}`);
        }
      });
    }

    // 5) Clientes e carregadores (base de cálculo em app/analytics-core.js; detalhes em Clientes → Alertas).
    try {
      const w = customerWatch();
      const crit = w.alerts.filter(a => a.level === "critico" && a.type !== "perdido");
      if (crit.length) {
        const risk = crit.reduce((s, a) => s + a.monthlyValue, 0);
        const int = v => Math.round(v).toLocaleString("pt-BR");
        add("atencao", "cliente", `${crit.length} cliente(s) importante(s) reduziram ou pararam de carregar`, `Cerca de R$ ${int(risk)} de receita por mês em risco. Veja quem são e o que fazer.`, "#/clientes/alertas");
      }
      w.sites.filter(s => s.mature && (s.level === "critico" || s.level === "atencao")).forEach(s => {
        add(s.level === "critico" ? "atencao" : "info", "cliente", `${s.site}: energia vendida ${n1(s.changePct)}% em 28 dias`,
          `${Math.round(s.kwh28).toLocaleString("pt-BR")} kWh nas últimas 4 semanas contra ${Math.round(s.kwhPrev28).toLocaleString("pt-BR")} nas 4 anteriores.`, "#/clientes/alertas");
      });
    } catch (err) { console.warn("[alertas de clientes]", err.message); }

    const billLevel = b => (b.bucket === "vencida" || b.bucket === "hoje") ? "critico" : (b.bucket === "3dias" || b.bucket === "7dias" || b.bucket === "debitar") ? "atencao" : "info";
    const counts = { critico: 0, atencao: 0, info: 0 };
    bills.forEach(b => { counts[billLevel(b)] += 1; });
    items.forEach(i => { counts[i.level] += 1; });
    receivables.forEach(r => { if (r.days !== null && r.days <= 0) counts.critico += 1; else if (r.days !== null && r.days <= 7) counts.atencao += 1; });
    return { generatedAt: now.toISOString(), today: ymd(today), bills, totals, nextBill, items, counts, receivables, lastRecharge: newest ? new Date(newest).toISOString() : null };
  }

  // Contas pagas (controle): tudo o que foi marcado como pago — custos da matriz e pagamentos
  // programados, faturas de energia (Copel e arrendamento), repasses às áreas e distribuição aos
  // cotistas — com data, valor e origem. Percorre as competências com operação até o mês seguinte.
  // Todas as contas (pagas e em aberto) de todas as competências até o mês seguinte, com chave
  // estável `${id}|${mês do vencimento}` — base da lista de pagas e da conferência com o extrato.
  // ---------------------------------------------------------------------
  // Locais com mais de um carregador (ex.: Shopping Aurora AC + DC): visão
  // conjunta, só leitura. Soma as mesmas contas oficiais de cada estação
  // (stationFinance e métricas de recarga); nenhuma outra visão muda.
  // ---------------------------------------------------------------------
  const placeKey = name => normalizeStationForCompare(String(name || "").replace(/^\s*uby\s+recharge\s*-?\s*/i, ""))
    .split(/\s+/).filter(t => t && t !== "ac" && t !== "dc").join(" ");
  // Só o Shopping Aurora é visto junto (AC + DC) — usuário, 19/11/2026: "JK não deve juntar, é pra ver
  // por ponto; deixa só o Aurora pré-junto". Os demais pontos ficam na página de cada carregador.
  // Parceiros não entram (isPartnerRow, regra de 06/10/2026).
  const PLACES_JOINED = ["shopping aurora"];
  function places() {
    const groups = new Map();
    getUbyChargerRows(getGeneralUnitData()).filter(r => r.included && !isPartnerRow(r)).forEach(r => {
      const k = placeKey(r.station);
      if (!k) return;
      if (!groups.has(k)) groups.set(k, []);
      groups.get(k).push(r);
    });
    return [...groups.entries()].filter(([key, list]) => list.length > 1 && PLACES_JOINED.includes(key)).map(([key, list]) => ({
      key,
      label: String(list[0].station || "").replace(/^\s*UBY\s+RECHARGE\s*-?\s*/i, "").replace(/\s+(AC|DC)\s*$/i, "").trim(),
      members: list.map(r => ({ workId: String(r.workId), station: r.station, workName: r.workName || "", kind: String(r.kind || "").toUpperCase() }))
        .sort((a, b) => a.kind.localeCompare(b.kind))
    })).sort((a, b) => b.members.length - a.members.length || a.label.localeCompare(b.label, "pt-BR"));
  }

  // "Agora" das telas de período = fim do último dia com recarga importada (planilhas chegam com atraso).
  function importedNow() {
    const okD = d => d instanceof Date && !Number.isNaN(d.getTime());
    const clock = new Date();
    const last = getUbyChargerRows(getGeneralUnitData()).flatMap(r => r.charges || []).reduce((a, c) => okD(c.startDate) && (!a || c.startDate > a) ? c.startDate : a, null);
    return last ? new Date(Math.min(clock.getTime(), new Date(last.getFullYear(), last.getMonth(), last.getDate() + 1).getTime())) : clock;
  }

  // Faturamento por kW instalado (R$/kW/mês) — usuário, 16/11 e 19/11/2026.
  // Faturamento oficial do mês (stationFinance) ÷ kW·mês efetivos: cada mês usa a potência que
  // valia nele (JK 60 kW até 18/11/2026, 75 kW depois) e só conta a parte do mês em que o carregador
  // já operava (1ª recarga) e, no mês em andamento, os dias já importados — assim o começo do mês e
  // o mês de estreia não derrubam a métrica. Acumulado = soma do faturamento ÷ soma dos kW·mês.
  function revenuePerKwOf(members, monthKeys, now = importedNow()) {
    const okD = d => d instanceof Date && !Number.isNaN(d.getTime());
    let revenue = 0, kwMonths = 0, partial = false;
    members.forEach(m => {
      const first = (m.charges || []).filter(c => okD(c.startDate)).reduce((a, c) => !a || c.startDate < a ? c.startDate : a, null);
      if (!first) return;
      const firstDay = new Date(first.getFullYear(), first.getMonth(), first.getDate());
      const s = stationFinance(m.workId, m.station, monthKeys.at(-1) || "");
      (s?.monthly || []).filter(x => monthKeys.includes(x.key)).forEach(x => {
        const [y, mo] = x.key.split("-").map(Number);
        const a = new Date(Math.max(new Date(y, mo - 1, 1).getTime(), firstDay.getTime())), b = new Date(Math.min(new Date(y, mo, 1).getTime(), now.getTime()));
        if (!(b > a)) return;
        const frac = (b - a) / (new Date(y, mo, 1) - new Date(y, mo - 1, 1));
        if (frac < 0.999) partial = true;
        revenue += n0(x.totalRevenue);
        kwMonths += n0(workPowerById(String(m.workId), x.key)) * frac;
      });
    });
    return { revenue, kwMonths, perKw: kwMonths > 0 ? revenue / kwMonths : null, partial };
  }
  function revenuePerKw(monthKey) {
    const rows = getUbyChargerRows(getGeneralUnitData()).filter(r => r.included && !isPartnerRow(r));
    const all = [...new Set(rows.flatMap(r => (r.charges || []).map(chargeMonthKey)))].filter(k => k !== "unknown" && isPlausibleMonthKey(k)).sort();
    const mk = monthKey === "" ? "" : (all.includes(monthKey) ? monthKey : all.at(-1) || "");
    const keys = mk ? [mk] : all;
    const now = importedNow();
    const byRow = r => ({ workId: String(r.workId), station: r.station, charges: r.charges || [] });
    const powerOf = r => n0(workPowerById(String(r.workId), mk || undefined));
    // Por ponto (cada carregador) e, à parte, os locais vistos juntos (Shopping Aurora).
    const chargers = rows.map(r => ({ workId: String(r.workId), station: r.station, kind: String(r.kind || "").toUpperCase(),
      label: String(r.station || "").replace(/^\s*UBY\s+RECHARGE\s*-?\s*/i, "").trim(), power: powerOf(r), ...revenuePerKwOf([byRow(r)], keys, now) }))
      .filter(c => c.kwMonths > 0).sort((a, b) => (b.perKw ?? -1) - (a.perKw ?? -1));
    const placeList = places().map(p => {
      const ms = p.members.map(m => rows.find(r => String(r.workId) === m.workId && normalizeStationForCompare(r.station) === normalizeStationForCompare(m.station))).filter(Boolean);
      return { key: p.key, label: p.label, kinds: p.members.map(m => m.kind), power: ms.reduce((s, r) => s + powerOf(r), 0), ...revenuePerKwOf(ms.map(byRow), keys, now) };
    });
    return { monthKey: mk, label: mk ? monthLabel(mk) : "Acumulado", live: !!mk && isCurrentMonthKey(mk),
      network: { ...revenuePerKwOf(rows.map(byRow), keys, now), power: rows.reduce((s, r) => s + powerOf(r), 0) }, chargers, places: placeList };
  }
  // R$/kW/mês de um carregador: no período e mês a mês (página do carregador).
  function stationRevenuePerKw(workId, station, monthKey) {
    const row = getUbyChargerRows(getGeneralUnitData()).find(r => r.included && !isPartnerRow(r) && String(r.workId) === String(workId) && normalizeStationForCompare(r.station) === normalizeStationForCompare(station));
    if (!row) return null;
    const m = { workId: String(row.workId), station: row.station, charges: row.charges || [] };
    const all = [...new Set(m.charges.map(chargeMonthKey))].filter(k => k !== "unknown" && isPlausibleMonthKey(k)).sort();
    const mk = monthKey === "" ? "" : (all.includes(monthKey) ? monthKey : all.at(-1) || "");
    const now = importedNow();
    const net = revenuePerKw(mk);
    return { ...revenuePerKwOf([m], mk ? [mk] : all, now), network: net.network.perKw, label: net.label, live: net.live,
      rank: net.chargers.findIndex(c => c.workId === m.workId && normalizeStationForCompare(c.station) === normalizeStationForCompare(m.station)) + 1, of: net.chargers.length,
      monthly: Object.fromEntries(all.map(k => [k, revenuePerKwOf([m], [k], now).perKw])) };
  }
  function placeView(key, monthKey) {
    const all = places();
    const place = all.find(p => p.key === key) || all[0];
    if (!place) return { places: all, place: null };
    const stationRows = getGeneralStationRows(getGeneralUnitData());
    const members = place.members.map(m => {
      const row = stationRows.find(r => String(r.workId) === m.workId && normalizeStationForCompare(r.stationName) === normalizeStationForCompare(m.station));
      return { ...m, row, charges: row?.charges || [] };
    });
    const months = [...new Set(members.flatMap(m => m.charges.map(chargeMonthKey)).filter(k => k !== "unknown"))].filter(isPlausibleMonthKey).sort();
    const mk = monthKey === "" ? "" : (months.includes(monthKey) ? monthKey : months.at(-1) || "");
    const periodMonths = mk ? [mk] : months;
    const inPeriod = c => periodMonths.includes(chargeMonthKey(c));

    const ops = (charges, rows) => {
      const m = opMetrics(charges);
      let occEnergy = 0, maxKWh = 0, power = 0;
      rows.filter(Boolean).forEach(r => {
        const withCharges = periodMonths.filter(k => (r.charges || []).some(c => chargeMonthKey(c) === k));
        const o = stationOccupancyForMonths(r, withCharges, "mtd");
        occEnergy += n0(o.energy); maxKWh += n0(o.maxKWh); power += n0(o.power);
      });
      const vd = charges.filter(isExecutedCharge).map(c => c.startDate).filter(d => d instanceof Date && !Number.isNaN(d.getTime()));
      const spanDays = vd.length ? Math.round((dateOnly(new Date(Math.max(...vd))) - dateOnly(new Date(Math.min(...vd)))) / 86400000) + 1 : 0;
      return { perDay: spanDays ? m.sessions / spanDays : 0, revenue: m.revenue, energy: m.energy, sessions: m.sessions, attempts: m.attempts, failures: m.failures, clients: m.clients, avgTicket: m.avgTicket, revenuePerKwh: m.revenuePerKwh,
        avgKwh: m.avgKwh, avgDuration: formatRechargeDuration(m.avgDuration), idleValue: n0(m.idleValue), power, occupancy: maxKWh > 0 ? occEnergy / maxKWh * 100 : 0 };
    };
    const FIN = ["totalRevenue", "energyCost", "management", "platform", "areaParticipation", "matrizCost", "matrizDedicatedCost", "localExtraCosts", "taxes", "ubyRoyalty", "totalOperatingCost", "operationNet", "energy"];
    const finOf = m => {
      const s = stationFinance(m.workId, m.station, mk || months.at(-1) || "");
      const list = (s?.monthly || []).filter(x => periodMonths.includes(x.key));
      const out = Object.fromEntries(FIN.map(k => [k, list.reduce((a, x) => a + n0(x[k]), 0)]));
      out.investment = n0(s?.settings?.investmentValue || s?.finance?.investmentValue);
      out.dedicatedLabels = [...new Set((s?.costLines || []).filter(c => c.dedicated && c.actual > 0).map(c => c.label))];
      out.monthly = (s?.monthly || []).map(x => ({ key: x.key, revenue: n0(x.totalRevenue), result: n0(x.operationNet), cost: n0(x.totalOperatingCost), energy: n0(x.energy) }));
      return out;
    };
    const per = members.map(m => {
      const ch = m.charges.filter(inPeriod);
      return { workId: m.workId, station: m.station, workName: m.workName, kind: m.kind, ops: ops(ch, [m.row]), fin: finOf(m),
        keys: new Set(ch.filter(isExecutedCharge).map(clientKeyFromCharge).filter(Boolean)), charges: m.charges };
    });
    const combinedCharges = members.flatMap(m => m.charges.filter(inPeriod));
    const fin = Object.fromEntries(FIN.map(k => [k, per.reduce((a, p) => a + n0(p.fin[k]), 0)]));
    fin.dedicatedLabels = [...new Set(per.flatMap(p => p.fin.dedicatedLabels || []))];
    fin.investment = per.reduce((a, p) => a + p.fin.investment, 0);
    const seen = new Map();
    per.forEach(p => p.keys.forEach(k => seen.set(k, (seen.get(k) || 0) + 1)));
    const shared = [...seen.values()].filter(v => v > 1).length;
    const monthly = months.map(k => {
      const byMember = per.map(p => {
        const x = p.fin.monthly.find(y => y.key === k) || { revenue: 0, result: 0, cost: 0, energy: 0 };
        return { kind: p.kind, revenue: x.revenue, result: x.result, cost: x.cost, energy: x.energy, sessions: cleanOperationStats(p.charges.filter(c => chargeMonthKey(c) === k)).executed.length };
      });
      const sm = opMetrics(members.flatMap(m => m.charges.filter(c => chargeMonthKey(c) === k)));
      const sum = f => byMember.reduce((a, x) => a + x[f], 0);
      return { key: k, label: monthLabel(k), members: byMember, revenue: sum("revenue"), result: sum("result"), cost: sum("cost"), energy: sum("energy"),
        sessions: sm.sessions, clients: sm.clients };
    });
    // ---- Detalhes do painel (02/10/2026): comparação, projeção, dia a dia, horários,
    // dias da semana, clientes do local, falhas e destino do faturamento.
    const okD = d => d instanceof Date && !Number.isNaN(d.getTime());
    const ymdOf = d => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
    // "Agora" = fim do último dia com recarga importada na rede (planilhas chegam com atraso);
    // assim o dia ainda sem importação não aparece zerado nem derruba a projeção.
    const now = importedNow();
    const live = !!mk && isCurrentMonthKey(mk);
    // R$/kW/mês de cada carregador, do local e mês a mês (mesma conta de revenuePerKw).
    const kwMembers = members.map(m => ({ workId: m.workId, station: m.station, charges: m.charges }));
    const perKw = { members: kwMembers.map(m => revenuePerKwOf([m], periodMonths, now)), total: revenuePerKwOf(kwMembers, periodMonths, now),
      monthly: Object.fromEntries(months.map(k => [k, revenuePerKwOf(kwMembers, [k], now).perKw])) };
    const inMk = c => okD(c.startDate) && chargeMonthKey(c) === mk;
    const memberInfo = members.map(m => ({ workId: m.workId, kind: m.kind, power: n0(workPowerById(m.workId, mk || undefined)), config: stationAvailabilityFor(m.workId, m.station, m.workName),
      first: m.charges.filter(c => okD(c.startDate)).reduce((a, c) => !a || c.startDate < a ? c.startDate : a, null) }));
    const sumOps = list => { const v = list.filter(isExecutedCharge); return { revenue: sumBy(list, c => c.revenue), energy: sumBy(list, c => c.energyKWh), sessions: v.length,
      clients: new Set(v.map(clientKeyFromCharge).filter(Boolean)).size }; };

    // Mesmo período do mês anterior (até o mesmo dia/hora quando o mês está em andamento).
    let compare = null;
    if (mk) {
      // Regra única de período anterior (comparisonWindow): mesmo dia e horário do mês anterior.
      const [y, m] = mk.split("-").map(Number);
      const win = comparisonWindow(new Date(y, m - 1, 1), new Date(y, m, 1), "mes", now);
      const pStart = win.prevStart, pEnd = win.prevEnd;
      const prevList = members.flatMap(x => x.charges.filter(c => okD(c.startDate) && c.startDate >= pStart && c.startDate < pEnd));
      if (prevList.length) compare = { label: win.label.replace(/^vs /, ""), ...sumOps(prevList),
        perMember: members.map(x => sumOps(x.charges.filter(c => okD(c.startDate) && c.startDate >= pStart && c.startDate < pEnd))) };
    }
    // Projeção do mês em andamento pelo ritmo dos dias já passados.
    let projection = null;
    if (live) {
      const [y, m] = mk.split("-").map(Number);
      const elapsed = (now - new Date(y, m - 1, 1)) / 86400000, dim = daysInMonth(y, m);
      const cur = sumOps(combinedCharges);
      if (elapsed > 0.5) {
        const proj = o => ({ revenue: o.revenue / elapsed * dim, sessions: o.sessions / elapsed * dim, energy: o.energy / elapsed * dim });
        // Projeção de cada carregador (AC e DC) no mesmo ritmo; a soma delas é a projeção do local.
        projection = { ...proj(cur), members: members.map(x => proj(sumOps(x.charges.filter(inPeriod)))), elapsedDays: elapsed, days: dim };
      }
    }
    // Dia a dia do mês: faturamento de cada carregador e ocupação conjunta.
    const daily = [];
    if (mk) {
      const [y, m] = mk.split("-").map(Number);
      for (let d = 1; d <= daysInMonth(y, m); d++) {
        const a = new Date(y, m - 1, d), b = new Date(y, m - 1, d + 1);
        if (a >= now) break;
        const end = b > now ? now : b;
        const per = members.map((x, i) => {
          const list = x.charges.filter(c => okD(c.startDate) && c.startDate >= a && c.startDate < b);
          const info = memberInfo[i];
          const cap = info.first && info.first < end ? capacityKWhFor(info.workId, info.config, a < info.first ? new Date(info.first.getFullYear(), info.first.getMonth(), info.first.getDate()) : a, end, info.power) : 0;
          return { ...sumOps(list), failures: list.filter(isFailedCharge).length, cap };
        });
        const energy = per.reduce((s, x) => s + x.energy, 0), cap = per.reduce((s, x) => s + x.cap, 0);
        daily.push({ key: ymdOf(a), day: d, weekday: a.getDay(), members: per.map(x => ({ revenue: x.revenue, energy: x.energy, sessions: x.sessions, occ: x.cap > 0 ? x.energy / x.cap * 100 : 0 })),
          revenue: per.reduce((s, x) => s + x.revenue, 0), energy, sessions: per.reduce((s, x) => s + x.sessions, 0), occ: cap > 0 ? energy / cap * 100 : 0 });
      }
    }
    // Horário de início das recargas válidas e dias da semana (período escolhido).
    const hourly = Array.from({ length: 24 }, (_, h) => ({ hour: h, members: members.map(() => ({ sessions: 0, revenue: 0 })) }));
    const weekday = [1, 2, 3, 4, 5, 6, 0].map(w => ({ weekday: w, label: ["Dom", "Seg", "Ter", "Qua", "Qui", "Sex", "Sáb"][w], days: new Set(), members: members.map(() => ({ sessions: 0, revenue: 0, energy: 0 })) }));
    members.forEach((x, i) => x.charges.filter(c => inPeriod(c) && okD(c.startDate)).forEach(c => {
      const wd = weekday.find(w => w.weekday === c.startDate.getDay());
      wd.days.add(ymdOf(c.startDate));
      wd.members[i].revenue += n0(c.revenue); wd.members[i].energy += n0(c.energyKWh);
      if (!isExecutedCharge(c)) return;
      hourly[c.startDate.getHours()].members[i].sessions += 1; hourly[c.startDate.getHours()].members[i].revenue += n0(c.revenue);
      wd.members[i].sessions += 1;
    }));
    // Clientes do local no período: quem carregou, em qual carregador, e quem é novo no local.
    const firstAtPlace = {};
    members.flatMap(x => x.charges).filter(c => isExecutedCharge(c) && okD(c.startDate)).forEach(c => {
      const k = clientKeyFromCharge(c); if (k && (!firstAtPlace[k] || c.startDate < firstAtPlace[k])) firstAtPlace[k] = c.startDate;
    });
    const periodStart = mk ? new Date(Number(mk.slice(0, 4)), Number(mk.slice(5, 7)) - 1, 1) : null;
    const byClient = {};
    members.forEach((x, i) => x.charges.filter(inPeriod).forEach(c => {
      const k = clientKeyFromCharge(c); if (!k) return;
      const u = byClient[k] || (byClient[k] = { name: c.userName || c.userEmail || "Cliente", email: c.userEmail || "", phone: c.userPhone || "", revenue: 0, energy: 0, sessions: 0, idle: 0, idleCount: 0, hours: 0, last: null, per: members.map(() => 0) });
      u.revenue += n0(c.revenue); u.energy += n0(c.energyKWh);
      if (n0(c.idleValue) > 0) { u.idle += n0(c.idleValue); u.idleCount += 1; }
      if (isExecutedCharge(c)) { u.sessions += 1; u.per[i] += 1; u.hours += durToHours(c.duration) || 0; }
      if (okD(c.startDate) && (!u.last || c.startDate > u.last)) u.last = c.startDate;
    }));
    const clientList = Object.entries(byClient).filter(([, u]) => u.sessions > 0 || u.revenue > 0).map(([k, u]) => ({ ...u, last: iso(u.last),
      perKwh: u.energy > 0 ? u.revenue / u.energy : 0, ticket: u.sessions ? u.revenue / u.sessions : 0, avgHours: u.sessions ? u.hours / u.sessions : 0, both: u.per.filter(n => n > 0).length > 1,
      isNew: !!(periodStart && firstAtPlace[k] && firstAtPlace[k] >= periodStart), recurring: u.sessions > 1 })).sort((a, b) => b.revenue - a.revenue);
    const health = members.map(x => { const list = x.charges.filter(inPeriod); const f = list.filter(isFailedCharge).length; return { kind: x.kind, attempts: list.length, failures: f, rate: list.length ? f / list.length * 100 : 0 }; });

    return {
      places: all.map(p => ({ key: p.key, label: p.label, members: p.members })),
      live, compare, projection, daily, hourly, perKw, weekday: weekday.map(w => ({ ...w, days: w.days.size })), health,
      clients: { list: clientList.slice(0, 60), total: clientList.length, newCount: clientList.filter(c => c.isNew).length, both: clientList.filter(c => c.both).length,
        recurring: clientList.filter(c => c.recurring).length, idle: clientList.reduce((a, c2) => a + c2.idle, 0), idleClients: clientList.filter(c2 => c2.idle > 0).length,
        perKwh: (() => { const e = clientList.reduce((a, c2) => a + c2.energy, 0); return e > 0 ? clientList.reduce((a, c2) => a + c2.revenue, 0) / e : 0; })(), top5Share: clientList.length ? clientList.slice(0, 5).reduce((s, c) => s + c.revenue, 0) / Math.max(clientList.reduce((s, c) => s + c.revenue, 0), 0.01) * 100 : 0 },
      place: { key: place.key, label: place.label }, monthKey: mk, label: mk ? monthLabel(mk) : "Acumulado", months: months.map(k => ({ key: k, label: monthLabel(k) })),
      members: per.map(p => ({ workId: p.workId, station: p.station, workName: p.workName, kind: p.kind, ops: p.ops, fin: p.fin, clients: p.keys.size })),
      total: { ops: ops(combinedCharges, members.map(m => m.row)), fin, sharedClients: shared },
      monthly
    };
  }

  function allBills() {
    fv2Ensure();
    const cur = monthKey(new Date());
    const months = [...new Set([...(FV2.months || []), cur, nextMonth(cur)])].filter(isPlausibleMonthKey).sort();
    const out = [];
    const seen = new Set();
    let pre = null;
    try { pre = { area: areaPaymentsByMonth(), energy: energyPaymentsByMonth(), occupancy: occupancyFeePaymentsByMonth() }; } catch (_) {}
    months.forEach(mk => {
      let list = [];
      try { list = payments(mk, pre).list; } catch (_) { return; }
      list.forEach(p => {
        const key = `${p.id}|${mk}`;
        if (seen.has(key) || !(Number(p.amount) > 0)) return;
        seen.add(key);
        out.push({ ...p, key, id: key, billId: p.id, paid: p.status === "paid", paidAt: String(p.paidAt || "").slice(0, 10), due: String(p.due || "").slice(0, 10),
          category: p.category || "", supplier: p.supplier || "", source: p.source || "", station: p.station || "", workName: p.workName || "", amount: Number(p.amount) || 0, monthKey: mk });
      });
    });
    return out;
  }
  function paidBills() {
    const out = allBills().filter(b => b.paid);
    let inv = null;
    try { inv = investorDistribution(); } catch (_) {}
    (inv?.months || []).filter(m => m.paidAt).forEach(m => {
      out.push({ id: `cotistas|${m.key}`, paidAt: String(m.paidAt).slice(0, 10), due: "", name: `Distribuição aos cotistas · ${m.label}`, category: "Cotistas", supplier: `${m.eligibleQuotas} cota(s)`,
        source: "Fechamento aprovado", station: "Rede UBY", workName: "", amount: Number(m.snapshot?.investorPool ?? m.investorPool) || 0, monthKey: m.key });
    });
    out.sort((a, b) => String(b.paidAt).localeCompare(String(a.paidAt)) || b.amount - a.amount);
    return { list: out, total: out.reduce((s, p) => s + p.amount, 0) };
  }

  window.UBY_MOTOR_API = { occupancyFee, energyReimbursement, energyReceivables, recarregar, onHistoryUpdated, withUntil, alerts, paidBills, allBills, places, placeView, revenuePerKw, stationRevenuePerKw, waitForReady, energyInvoices, areaAccount, clubData, clubParseSheet, clubSyncForm, loadFull, status, months, monthName, command, companyResults, dayTracking, stations, stationDetail, works, usage, networkConfig,
    financeStations, stationFinance, destinations, financeReports,
    finance, financeMonths, investorDistribution, matrix, payments, financeDocuments, openFinanceDocument,
    customerRegistry, clientIntelligence, clientRanking, customerWatch, clientTrends, newClients, customerDirectory, customerProfile, compare, compareOptions, pricingBase, club, financeV2, financeV2Parity, financeV2Impact,
    financeLegacy, investorDistributionLegacy, stationFinanceLegacy, destinationsLegacy };
  document.dispatchEvent(new CustomEvent("uby:motor-api-ready"));
})();
