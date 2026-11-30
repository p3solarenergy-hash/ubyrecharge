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

assert.deepStrictEqual(core.clientTrends([]).months, []);
console.log('clientTrends OK');
