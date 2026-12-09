// Evolução e gestão da base de clientes (docs/nova/app/analytics-core.js · clientTrends).
const assert = require('assert');
require('../docs/nova/app/analytics-core.js');
const core = globalThis.UBY_ANALYTICS_CORE;

const s = (key, day, site, kwh, revenue, valid = true) => ({ key, name: key, site, t: Date.parse(`${day}T12:00:00Z`), day, kwh, revenue, valid });
const sessions = [
  s('ana', '2026-07-01', 'JK', 20, 40), s('ana', '2026-07-05', 'JK', 20, 40),   // volta em 4 dias; some em agosto; volta em setembro
  s('ana', '2026-09-10', 'JK', 20, 40),
  s('bia', '2026-07-10', 'RK', 30, 60), s('bia', '2026-08-10', 'RK', 30, 60), s('bia', '2026-09-12', 'JK', 30, 60),
  s('caio', '2026-07-20', 'JK', 10, 20),                                          // uma recarga só, parado
  s('duda', '2026-09-15', 'JK', 40, 80),                                          // nova em setembro
  s('eva', '2026-08-01', 'RK', 5, 10, false),                                     // inválida: não conta
  s('ana', '2026-09-10', 'JK', 1, 2)                                              // mesmo dia: não é retorno
];
const r = core.clientTrends(sessions);
assert.deepStrictEqual(r.months.map(m => m.key), ['2026-07', '2026-08', '2026-09']);
const [jul, ago, set] = r.months;
assert.deepStrictEqual([jul.active, jul.fresh, jul.retained, jul.reactivated, jul.lost], [3, 3, 0, 0, 0]);
assert.deepStrictEqual([ago.active, ago.fresh, ago.retained, ago.reactivated, ago.lost], [1, 0, 1, 0, 2]);
assert.deepStrictEqual([set.active, set.fresh, set.retained, set.reactivated, set.lost], [3, 1, 1, 1, 0]);
assert.ok(Math.abs(ago.retentionPct - 100 / 3) < 1e-9);
assert.ok(set.partial && !ago.partial, 'setembro termina no dia 15: parcial');
assert.strictEqual(set.revenue, 182);
assert.strictEqual(jul.perClient, 53.33);

// situação: última recarga 15/09
const st = Object.fromEntries(r.status.map(x => [x.id, x]));
assert.strictEqual(st.ativo.clients, 3);
assert.strictEqual(st.esfriando.clients, 1, 'caio: 57 dias');
assert.strictEqual(st.esfriando.single, 1);

// frequência
const fq = Object.fromEntries(r.frequency.map(x => [x.id, x]));
assert.strictEqual(fq['1'].clients, 2);
assert.strictEqual(fq['4-9'].clients, 1, 'ana tem 4 recargas válidas');
assert.strictEqual(Math.round(r.frequency.reduce((t, x) => t + x.revenuePct, 0)), 100);

// 1ª volta: maduros = entraram há 30+ dias (ana, bia, caio)
assert.strictEqual(r.firstReturn.mature, 3);
assert.strictEqual(r.firstReturn.returned, 2);
assert.strictEqual(r.firstReturn.buckets.find(b => b.id === '7').clients, 1);
assert.strictEqual(r.firstReturn.buckets.find(b => b.id === '60').clients, 1, 'bia: 31 dias');

// concentração e carregadores
assert.strictEqual(r.pareto.points.at(-1).y, 100);
const jk = r.sites.find(x => x.site === 'JK');
assert.deepStrictEqual([jk.clients, jk.fresh, jk.recurring], [3, 2, 1], 'bia e duda estrearam no JK nos últimos 30 dias');

// semanas
assert.strictEqual(r.weeks.length, 16);
assert.strictEqual(r.weeks.at(-1).active, 3);
assert.strictEqual(r.weeks.at(-1).fresh, 1);

// ---- filtro de carregador: só JK (bia vira nova no JK em setembro) ----
const j = core.clientTrends(sessions, { site: 'JK' });
assert.deepStrictEqual(j.months.map(m => [m.key, m.active, m.fresh, m.retained, m.reactivated, m.lost]),
  [['2026-07', 2, 2, 0, 0, 0], ['2026-08', 0, 0, 0, 0, 2], ['2026-09', 3, 2, 0, 1, 0]]);
assert.deepStrictEqual(j.sitesAll, ['JK', 'RK'], 'lista de carregadores ignora o filtro');
assert.ok(core.clientTrends(sessions, { site: 'JK', from: '2026-07-01' }).sites.some(x => x.site === 'RK'), 'comparação por carregador ignora o filtro');

// ---- filtro de período: setembro ----
const p = core.clientTrends(sessions, { from: '2026-09-01' });
assert.deepStrictEqual(p.months.map(m => m.key), ['2026-09']);
assert.deepStrictEqual([p.months[0].fresh, p.months[0].retained, p.months[0].reactivated], [1, 1, 1], 'histórico anterior vale para novo/voltou');
assert.deepStrictEqual([p.periodTotals.clients, p.periodTotals.fresh, p.periodTotals.sessions], [3, 1, 4]);
assert.strictEqual(p.frequency.find(f => f.id === '2-3').clients, 1, 'ana: 2 recargas no período');
assert.strictEqual(p.clients.find(x => x.key === 'caio').nP, 0);
assert.strictEqual(p.clients.find(x => x.key === 'duda').isNew, true);
assert.strictEqual(p.clients[0].revP >= p.clients[1].revP, true, 'ordenado pela receita do período');
assert.strictEqual(p.sitesWindow, 'period');
assert.deepStrictEqual(core.clientTrends(sessions, { lastDays: 15 }).range.from, '2026-09-01');

// ---- fim do período: até agosto, setembro não existe ----
const ago2 = core.clientTrends(sessions, { to: '2026-08-31' });
assert.strictEqual(ago2.months.at(-1).key, '2026-08');
assert.strictEqual(ago2.clients.find(x => x.key === 'bia').status, 'ativo');
assert.strictEqual(ago2.clients.find(x => x.key === 'duda'), undefined);

assert.deepStrictEqual(core.clientTrends([]).months, []);
assert.deepStrictEqual(core.clientTrends(sessions, { site: 'XX' }).months, []);
console.log('clientTrends OK');

// ---- situação pelo ritmo do cliente ----
assert.strictEqual(core.statusFor(13, 2, 67), 'risco', 'voltava a cada 2 dias, sumiu há 13: em risco');
assert.strictEqual(core.statusFor(7, 2, 67), 'ativo');
assert.strictEqual(core.statusFor(9, 2, 67), 'esfriando');
assert.strictEqual(core.statusFor(31, 1, 50), 'perdido', 'diário parado há 31 dias');
assert.strictEqual(core.statusFor(25, 10, 12), 'esfriando', 'a cada 10 dias: ativo até 20, esfriando até 30');
assert.strictEqual(core.statusFor(45, 30, 5), 'esfriando', 'intervalo longo nunca alonga o teto fixo de 30');
assert.strictEqual(core.statusFor(13, 2, 2), 'ativo', 'sem ritmo (2 dias de recarga): regra fixa');
assert.strictEqual(core.statusFor(13, null, 1), 'ativo');
const pace = [];
for (let i = 0; i < 10; i++) pace.push(s('fab', `2026-08-${String(10 + i * 2).padStart(2, '0')}`, 'JK', 10, 20));   // a cada 2 dias até 28/08
const rp = core.clientTrends(sessions.concat(pace));
const fab = rp.clients.find(x => x.key === 'fab');
assert.strictEqual(fab.medianGap, 2);
assert.strictEqual(fab.status, 'risco', '18 dias parado, voltava a cada 2: em risco (perdido só após 30)');
assert.ok(fab.paced);
console.log('status por ritmo OK');
