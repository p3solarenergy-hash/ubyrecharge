const assert = require('assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const root = path.resolve(__dirname, '..');
const htmlPath = path.join(root, 'docs', 'obra-ev', 'recargas.html');
const bridgePath = path.join(root, 'docs', 'obra-ev', 'supabase_bridge.js');
const backupPath = path.join(root, 'docs', 'obra-ev', 'backup_guard.js');
const financeReportsPath = path.join(root, 'docs', 'obra-ev', 'finance_reports.js');
const migrationPath = path.join(root, 'docs', 'obra-ev', 'supabase_recargas_integrity_20260714.sql');
const html = [
  fs.readFileSync(htmlPath, 'utf8'),
  fs.readFileSync(path.join(root, 'docs', 'obra-ev', 'recargas_app.js'), 'utf8')
].join('\n');
const bridge = fs.readFileSync(bridgePath, 'utf8');
const backup = fs.readFileSync(backupPath, 'utf8');
const financeReports = fs.readFileSync(financeReportsPath, 'utf8');
const migration = fs.readFileSync(migrationPath, 'utf8');

assert(
  html.includes('function rechargeMetadataSeed(workId)'),
  'completed works must support metadata before their first spreadsheet import'
);
assert(
  html.includes('function stationUbyOperationKey(workId, stationName, workName = \'\')'),
  'manual UBY classification must keep a stable station-level key'
);
assert(
  !html.includes('const occupied = rows.filter(row => row.count > 0)'),
  'schedule configuration must remain visible for zero-charge completed works'
);
assert(
  bridge.includes('Uma obra concluida pode receber configuracoes'),
  'Supabase metadata saving must create a safe empty base for a completed work'
);

function extractFunction(source, name) {
  const marker = `function ${name}(`;
  const start = source.indexOf(marker);
  assert(start >= 0, `function ${name} not found`);
  const signatureEnd = source.indexOf(') {', start);
  assert(signatureEnd >= 0, `function signature ${name} not found`);
  const bodyStart = signatureEnd + 2;
  let depth = 0;
  let quote = '';
  let escaped = false;
  for (let i = bodyStart; i < source.length; i += 1) {
    const char = source[i];
    if (quote) {
      if (escaped) escaped = false;
      else if (char === '\\') escaped = true;
      else if (char === quote) quote = '';
      continue;
    }
    if (char === '"' || char === "'" || char === '`') {
      quote = char;
      continue;
    }
    if (char === '{') depth += 1;
    if (char === '}') depth -= 1;
    if (depth === 0) return source.slice(start, i + 1);
  }
  throw new Error(`unterminated function ${name}`);
}

const context = {
  hydrateCharge: charge => ({ ...charge }),
  workNameById: id => id,
  currentWorkId: 'malassise',
  currentWorkName: '',
  workOptions: () => [],
  isRobertKochWorkId: () => false,
  isRobertKochCandidateText: () => false,
  stationAvailabilityFor: () => ({ operationStart: '' }),
  safeText: value => String(value == null ? '' : value),
  normalizeStationForCompare: value => String(value || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim(),
  canonicalStationNameForWork: workId => String(workId) === 'malassise' ? 'UBY RECHARGE - POSTO ROBERT KOCH' : String(workId || ''),
  normalizePhone: value => String(value || '').replace(/\D+/g, ''),
  parseDate: value => value ? new Date(value) : null,
  fmtDateOnly: value => {
    const date = new Date(value);
    return `${String(date.getDate()).padStart(2, '0')}/${String(date.getMonth() + 1).padStart(2, '0')}/${date.getFullYear()}`;
  },
  monthLabel: value => value,
  MAX_FINANCE_MONTHS: 600,
  normalizeHeaderName: value => String(value || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]/g, ''),
  console
};
vm.createContext(context);
vm.runInContext([
  extractFunction(html, 'monthKey'),
  extractFunction(html, 'isAuroraAcCandidateText'),
  extractFunction(html, 'canonicalStationNameForWork'),
  extractFunction(html, 'daysInMonth'),
  extractFunction(html, 'timeMinutes'),
  extractFunction(html, 'stationAvailableHours'),
  extractFunction(html, 'monthCanBeClosed'),
  extractFunction(html, 'rechargeRecordHasData'),
  extractFunction(html, 'updatedAtMs'),
  extractFunction(html, 'rechargePersonIdentity'),
  extractFunction(html, 'rechargeUniqueKey'),
  extractFunction(html, 'preferredRechargeVersion'),
  extractFunction(html, 'dedupeChargesByUniqueKey'),
  extractFunction(html, 'hydratedRechargeRecord'),
  extractFunction(html, 'expectedRechargeCount'),
  extractFunction(html, 'recordHasFullRechargeDetails'),
  extractFunction(html, 'mergeRechargeRecord'),
  extractFunction(html, 'clientIdentityKey'),
  extractFunction(html, 'clientKeyFromCharge'),
  extractFunction(html, 'normalizeClubEmail'),
  extractFunction(html, 'clubPersonTokens'),
  extractFunction(html, 'canonicalClubPersonName'),
  extractFunction(html, 'clubParticipantKeys'),
  extractFunction(html, 'clubClientRows'),
  extractFunction(html, 'financeReportPeriod'),
  extractFunction(html, 'isLegacyCrossMonthAreaReport'),
  extractFunction(html, 'operationStartForCharges'),
  extractFunction(html, 'ubyAreaOperationStart'),
  extractFunction(html, 'ubyAreaCurrentCycle'),
  extractFunction(html, 'ubyAreaCyclesUntil')
].join('\n'), context);

assert.strictEqual(
  context.canonicalStationNameForWork('aurora-ac-a', 'AURORA AC', 'Shopping Aurora'),
  'UBY RECHARGE - SHOPPING AURORA AC',
  'the two Aurora AC source records must share one canonical station identity'
);
assert(
  html.includes("return 'Aurora AC automatico';"),
  'Aurora AC must be included in the UBY operation without a browser-local manual override'
);

assert.strictEqual(context.monthCanBeClosed('2026-07', new Date(2026, 6, 18)), false, 'current month must remain partial before its last day');
assert.strictEqual(context.monthCanBeClosed('2026-07', new Date(2026, 6, 31)), true, 'current month may close on its last day');
assert.strictEqual(context.monthCanBeClosed('2026-06', new Date(2026, 6, 18)), true, 'past months may be closed');
assert.strictEqual(context.monthCanBeClosed('2026-08', new Date(2026, 6, 18)), false, 'future months must not be closed');

const jardinsSchedule = { open24h: false, openTime: '08:00', closeTime: '21:00', openDays: [0, 1, 2, 3, 4, 5, 6] };
const jardinsAvailableHours = context.stationAvailableHours(
  jardinsSchedule,
  new Date(2026, 7, 1, 0, 0, 0),
  new Date(2026, 7, 2, 13, 39, 0)
);
assert.strictEqual(Number(jardinsAvailableHours.toFixed(2)), 18.65, 'Jardins must use 13h opening hours plus the open portion of the current day');

assert.strictEqual(
  context.canonicalClubPersonName('Douglas Hugo De Oliveira Oliveira'),
  context.canonicalClubPersonName('Douglas Hugo de Oliveira'),
  'a repeated surname from the platform must still match the same club participant'
);

assert.strictEqual(
  context.normalizeClubEmail('gilberto.tobias82@hormail.com'),
  context.normalizeClubEmail('gilberto.tobias82@hotmail.com'),
  'a known Hotmail domain typo must resolve to the same club identity'
);

const clubPeople = context.clubClientRows([
  { userName: 'Douglas Hugo de Oliveira', userEmail: 'douglas.oliver698@gmail.com', revenue: 171.96, energyKWh: 101, startDate: new Date('2026-07-03') },
  { userName: 'Douglas Hugo de Oliveira Oliveira', userEmail: 'douglas.oliver698@gmail.com', revenue: 260.98, energyKWh: 162, startDate: new Date('2026-07-24') },
  { userName: 'Gilberto Francisco Tobias', userEmail: 'gilberto.tobias82@hormail.com', revenue: 325.89, energyKWh: 187.1, startDate: new Date('2026-07-20') },
  { userName: 'Gilberto Francisco Tobias', userEmail: 'gilberto.tobias82@hotmail.com', revenue: 263.11, energyKWh: 151.8, startDate: new Date('2026-07-24') }
]);
assert.strictEqual(clubPeople.length, 2, 'club ranking must consolidate alternate identities for Douglas and Gilberto');
const douglasClub = clubPeople.find(row => /douglas/i.test(row.name));
const gilbertoClub = clubPeople.find(row => /gilberto/i.test(row.name));
assert.strictEqual(douglasClub.count, 2, 'Douglas transactions must stay in one ranking row');
assert.strictEqual(Number(douglasClub.revenue.toFixed(2)), 432.94, 'Douglas revenue must be summed after identity matching');
assert.strictEqual(gilbertoClub.count, 2, 'Gilberto typo variants must stay in one ranking row');
assert.strictEqual(Number(gilbertoClub.revenue.toFixed(2)), 589, 'Gilberto revenue must include both email spellings');
assert.strictEqual(gilbertoClub.email, 'gilberto.tobias82@hotmail.com', 'the displayed Gilberto email must use the corrected domain');
const douglasParticipantKeys = context.clubParticipantKeys({
  name: 'Douglas Hugo de Oliveira',
  email: 'Dou',
  phone: '43999685570'
});
const douglasRankingKeys = context.clubParticipantKeys(douglasClub);
assert(
  douglasParticipantKeys.some(key => douglasRankingKeys.includes(key)),
  'Douglas form registration must match his charging history even when the form email is invalid'
);

assert.strictEqual(
  context.rechargeRecordHasData({ summary: { charges: 36 } }),
  true,
  'a cloud summary count must keep the work eligible before details finish loading'
);

const charges = Array.from({ length: 36 }, (_, index) => ({ id: index + 1 }));
const fullCloud = {
  workId: 'mercado-santarem-centro',
  charges,
  files: [{ name: 'jardins.xlsx' }],
  summary: { charges: 36, revenue: 447.8 },
  updatedAt: '2026-07-13T19:06:00Z'
};
const compactLocal = {
  workId: 'mercado-santarem-centro',
  charges: [],
  files: [],
  localCompact: true,
  summary: { charges: 36, revenue: 447.8 },
  updatedAt: '2026-07-13T20:00:00Z'
};

let merged = context.mergeRechargeRecord(fullCloud, compactLocal, 'local');
assert.strictEqual(merged.charges.length, 36, 'compact local cache must not erase cloud details');

merged = context.mergeRechargeRecord(compactLocal, fullCloud, 'cloud');
assert.strictEqual(merged.charges.length, 36, 'full cloud base must replace compact cache');

const unsyncedLocal = {
  ...fullCloud,
  charges: [...charges, { id: 37 }],
  summary: { charges: 37, revenue: 460 },
  cloudSyncPending: true,
  updatedAt: '2026-07-13T21:00:00Z'
};
merged = context.mergeRechargeRecord(unsyncedLocal, fullCloud, 'cloud');
assert.strictEqual(merged.charges.length, 37, 'a newer full local base must survive until it can be synchronized');

const legacyLocal = { ...unsyncedLocal, cloudSyncPending: false };
merged = context.mergeRechargeRecord(legacyLocal, fullCloud, 'cloud');
assert.strictEqual(merged.charges.length, 36, 'cloud must replace a stale legacy cache that has no pending write');

const summaryOnly = { ...compactLocal, summaryOnly: true, localCompact: false };
merged = context.mergeRechargeRecord(fullCloud, summaryOnly, 'cloud-summary');
assert.strictEqual(merged.charges.length, 36, 'summary refresh must preserve detailed charges');

const partialDetails = {
  ...fullCloud,
  charges: charges.slice(0, 5),
  partialDetails: true,
  summary: { charges: 36, revenue: 447.8 }
};
merged = context.mergeRechargeRecord(fullCloud, partialDetails, 'cloud-summary');
assert.strictEqual(merged.charges.length, 36, 'current-month overview data must not replace full history');
assert.strictEqual(context.recordHasFullRechargeDetails(partialDetails), false, 'current-month overview must be marked partial');
assert.strictEqual(context.recordHasFullRechargeDetails(fullCloud), true, 'full cloud record must be import-safe');

const partialSession = {
  workId: 'malassise',
  station: 'UBY RECHARGE - POSTO ROBERT KOCH',
  userName: 'Lucas Pereira Godoi',
  startDate: new Date('2026-07-15T22:02:00-03:00'),
  endDate: new Date('2026-07-15T22:40:00-03:00'),
  energyKWh: 20.2,
  revenue: 36.16
};
const laterPartialSession = {
  ...partialSession,
  endDate: new Date('2026-07-15T23:02:00-03:00'),
  energyKWh: 32.6,
  revenue: 58.35
};
const finalSession = {
  ...partialSession,
  sourcePlatform: 'Spott',
  userName: 'Lucas Pereira Godoi Godoi',
  endDate: new Date('2026-07-15T23:04:00-03:00'),
  energyKWh: 33.2,
  revenue: 59.43
};
const nextSession = {
  ...finalSession,
  startDate: new Date('2026-07-15T22:03:00-03:00'),
  endDate: new Date('2026-07-15T23:10:00-03:00'),
  energyKWh: 34.1,
  revenue: 61.04
};
const dedupedSessions = context.dedupeChargesByUniqueKey([partialSession, laterPartialSession, finalSession, nextSession]);
assert.strictEqual(dedupedSessions.length, 2, 'partial and final exports of one session must consolidate without merging a later session');
assert.strictEqual(dedupedSessions[0].energyKWh, 33.2, 'deduplication must keep the most complete session version');
assert.strictEqual(dedupedSessions[0].sourcePlatform, 'Spott', 'the final Spott session must replace legacy partial exports');

const robertRow = {
  workId: 'malassise',
  stationName: 'UBY RECHARGE - POSTO ROBERT KOCH',
  workName: 'Posto Malassise R.K.',
  charges: [
    { startDate: new Date('2026-06-08T08:00:00-03:00') },
    { startDate: new Date('2026-07-20T10:00:00-03:00') }
  ]
};
const robertJune = context.ubyAreaCurrentCycle(robertRow, new Date(2026, 5, 20, 12));
assert.strictEqual(context.fmtDateOnly(robertJune.start), '08/06/2026', 'Robert Koch first report must start on the first operation day');
assert.strictEqual(context.fmtDateOnly(robertJune.end), '30/06/2026', 'Robert Koch first report must close on the last day of June');
const robertJuly = context.ubyAreaCurrentCycle(robertRow, new Date(2026, 6, 26, 12));
assert.strictEqual(context.fmtDateOnly(robertJuly.start), '01/07/2026', 'subsequent reports must start on day one');
assert.strictEqual(context.fmtDateOnly(robertJuly.end), '31/07/2026', 'subsequent reports must close on the last day');
const robertCycles = context.ubyAreaCyclesUntil(robertRow, robertJuly);
assert.deepStrictEqual(
  Array.from(robertCycles, cycle => cycle.label),
  ['08/06/2026 a 30/06/2026', '01/07/2026 a 31/07/2026'],
  'monthly accounting must never carry a first-month cycle into the next month'
);

const futureRow = {
  workId: 'future',
  stationName: 'UBY FUTURA',
  charges: [{ startDate: new Date('2026-08-17T14:00:00-03:00') }]
};
const futureAugust = context.ubyAreaCurrentCycle(futureRow, new Date(2026, 7, 20, 12));
const futureSeptember = context.ubyAreaCurrentCycle(futureRow, new Date(2026, 8, 10, 12));
assert.strictEqual(context.fmtDateOnly(futureAugust.start), '17/08/2026', 'a future charger first report must start on its real operation day');
assert.strictEqual(context.fmtDateOnly(futureAugust.end), '31/08/2026', 'a future charger first report must end with its opening month');
assert.strictEqual(context.fmtDateOnly(futureSeptember.start), '01/09/2026', 'future charger reports after opening month must use calendar months');
const juneFinancePeriod = context.financeReportPeriod('2026-06', new Date(2026, 5, 8), new Date(2026, 6, 26));
const julyFinancePeriod = context.financeReportPeriod('2026-07', new Date(2026, 5, 8), new Date(2026, 6, 26));
assert.deepStrictEqual(
  { start: juneFinancePeriod.start, end: juneFinancePeriod.end },
  { start: '2026-06-08', end: '2026-06-30' },
  'financial report first competency must follow the operation start'
);
assert.deepStrictEqual(
  { start: julyFinancePeriod.start, end: julyFinancePeriod.end },
  { start: '2026-07-01', end: '2026-07-26' },
  'current financial report must start on day one and remain partial through today'
);
assert.strictEqual(context.isLegacyCrossMonthAreaReport({
  reportType: 'partner_area',
  periodKey: '2026-07-10',
  periodStart: '2026-06-08',
  periodEnd: '2026-07-10'
}), true, 'old cross-month area reports must be removed from browser caches');
assert.strictEqual(context.isLegacyCrossMonthAreaReport({
  reportType: 'partner_area',
  periodKey: '2026-06',
  periodStart: '2026-06-08',
  periodEnd: '2026-06-30'
}), false, 'the corrected first monthly report must remain available');

const clearedCloud = {
  workId: 'mercado-santarem-centro',
  charges: [],
  files: [],
  summary: { charges: 0, clearedAt: '2026-07-14T00:00:00Z' },
  updatedAt: '2026-07-14T00:00:00Z'
};
merged = context.mergeRechargeRecord(fullCloud, clearedCloud, 'cloud');
assert.strictEqual(merged.charges.length, 0, 'newer explicit cloud clear must remain authoritative');

assert(html.includes('const nextRecords = { ...allRechargeRecords };'), 'local sync must merge instead of replace');
assert(!html.includes("selector.addEventListener('change'"), 'work selector must not accumulate handlers');
assert(html.includes('selector.onchange = async () =>'), 'work selector must use one idempotent handler');
assert.strictEqual((html.match(/allRechargeRecords = \{\};/g) || []).length, 1, 'quota fallback must not erase in-memory cloud bases');
assert(html.includes('Gravacao vazia bloqueada'), 'ordinary empty saves must be blocked');
assert(html.includes('record.cloudSyncPending = true;'), 'local writes must be marked pending before cloud synchronization');
assert(html.includes('record.cloudSyncPending = false;'), 'successful cloud writes must clear the pending marker');
assert(html.includes('clearReason: emptyRecord.mutationIntent'), 'explicit empty saves must carry a server-verifiable reason');
assert(html.includes("mutationIntent: 'remove_file'"), 'file removal must be an explicit audited mutation');
assert(html.includes("removeFile('${escapeAttr(fileKey)}','${escapeAttr(name)}')"), 'file chips must remove one import by its stable key');
assert(html.includes('rechargeImportStationProfile'), 'imports must summarize source stations before saving');
assert(html.includes('confirmRechargeStationMismatch'), 'station mismatches must require explicit user confirmation');
assert(html.includes('await ensureCurrentWorkBaseReadyForImport();'), 'imports must load the authoritative full base before reading files');
assert(!html.includes("loadRechargeBase(currentWorkId, { skipCloud: true })"), 'opening a station must not trust a current-month-only overview');
assert(html.includes('partialDetails: true'), 'current-month overview records must be explicitly partial');
assert(html.includes('charge.rawStation || charge.station'), 'station validation must prefer the original platform station name');
assert(html.includes('derivedFiles = new Map()'), 'legacy bases must rebuild visible attached-file metadata from charges');
assert(bridge.includes('existingCharges > 0 && !explicitEmptyIntents.has(mutationIntent)'), 'cloud must reject accidental empty overwrite');
assert(bridge.includes('"remove_file"'), 'cloud must allow an explicit last-file removal');
assert(!bridge.includes('...(existing.resumo || {}),\n      ...incomingSummary'), 'metadata saves must not replace operational summary fields');
assert(bridge.includes('const existingSummary = existing?.resumo || {};'), 'metadata saves must start from the authoritative cloud summary when it exists');
assert(bridge.includes('stationAvailability: payload?.stationAvailability'), 'station schedules must persist in cloud metadata');
assert(!html.includes('duplicateGeneralLabels'), 'the general dashboard must not create duplicated KPI cards');
assert(html.includes('stationAvailableHours(config, window.start, window.end)'), 'general occupancy must use station availability windows');
// O comparativo do dia abre o painel (de propósito, 20/11/2026); o ranking vem logo depois dos KPIs,
// antes da evolução mensal.
assert(html.indexOf('id="usageGeneralDayCompare"') < html.indexOf('id="kpiGeneral"'), 'daily comparison opens the general dashboard');
assert(html.indexOf('id="kpiGeneral"') < html.indexOf('id="generalUnitRank"') && html.indexOf('id="generalUnitRank"') < html.indexOf('Evolucao mensal geral'), 'unit ranking must stay near the top of the general dashboard');
assert(html.indexOf('id="generalStationOccupancy"') > html.indexOf('id="generalUnitTable"'), 'station schedule configuration must stay at the end of the general dashboard');
assert(!html.includes('await window.UBY_SUPABASE.loadAllRechargeBases()'), 'startup must not download every full base in one response');
assert(html.includes('limit: OVERVIEW_PAGE_SIZE'), 'normalized sessions must load in bounded pages');
assert(html.includes('from: currentMonthStart'), 'startup must limit normalized sessions to the current month');
assert(bridge.includes('replace_recharge_sessions'), 'normalized session replacement must be transactional');
assert(html.includes('canonicalClubPersonName'), 'club participants must support conservative normalized-name matching');
assert(html.includes('person:${canonicalName}'), 'club identity keys must include the canonical participant name');
assert(html.includes('monthlyInsightsTimer = setTimeout'), 'monthly secondary insights must not block the primary dashboard');
assert(html.includes('function monthLiveSummary(mk, power = getPower())'), 'monthly rows must derive their values from the consolidated recharge base');
assert(html.includes('function reconcileMonthlyClosingsWithCharges()'), 'stored monthly closings must reconcile after complementary imports');
assert(html.includes('closingNeedsRefresh: Boolean(closedSummary && !matchesClosing)'), 'a stale closing must be flagged instead of silently replacing live monthly values');
assert(!html.includes("if (closedSummary?.source === 'manual') return closedSummary;"), 'manual snapshots must never hide later valid recharges');
assert(!html.includes('else await window.UBY_SUPABASE.saveRechargeBase(workId, record)'), 'metadata updates must never fall back to a full recharge overwrite');
assert(!html.includes('else if (window.UBY_SUPABASE?.saveRechargeBase)'), 'financial settings must never fall back to a full recharge overwrite');
assert(html.includes("const directPartnerDistribution = model === 'p3_society' || model === 'management_only' || model === 'third_party_management';"), 'direct partner models must treat partner profit as a direct distribution');
assert(html.includes('Lucro distribuido diretamente ao parceiro'), 'financial panel must identify direct partner profit clearly');
assert(html.includes('Royalty de marca UBY'), 'financial panel must keep the UBY brand royalty separate from P3 management and third-party platform costs');
assert(html.includes('Faturamento de gestao P3 por mes'), 'general finance must expose monthly P3 management income');
assert(financeReports.includes("current.operationModel === 'third_party_management'"), 'investor report must render third-party P3 and UBY management correctly');
assert(financeReports.includes('Lucro acumulado distribuido ao parceiro'), 'accumulated report must label direct partner profit as a distribution');
assert(bridge.includes('async function loadRechargeWorks()'), 'works must be loaded from the shared database');
assert(backup.includes('const MAX_BACKUPS = 5;'), 'browser backups must be bounded');
assert(backup.includes('"uby-recargas-db-v1"'), 'heavy cloud-backed recharge cache must be excluded from automatic browser backups');
assert(migration.includes('guard_recharge_base_integrity'), 'database migration must reject accidental empty overwrites');
assert(migration.includes('obra_recargas_base_obra_id_fkey'), 'recharge bases must remain linked to an existing work');

console.log('recargas integrity tests ok');
