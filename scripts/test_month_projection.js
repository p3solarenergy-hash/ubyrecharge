// Projeção do mês: custo fixo mensal não cresce com o faturamento; o ritmo usa só dias completos.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
require('../docs/nova/app/finance-core.js');
const core = globalThis.UBY_FINANCE_CORE;
const read = f => fs.readFileSync(path.join(__dirname, '../docs/nova/app', f), 'utf8');

// Motor: separa a parte fixa das despesas próprias do carregador e soma entre carregadores.
const r = core.computeMonth({ monthKey: '2026-12', model: 'uby', revenue: 1000, energy: 500, acRevenue: 0, dcRevenue: 1000,
  cfg: { operationModel: 'uby', revenueRules: [], costRules: [{ basis: 'fixed', value: 140 }, { basis: 'per_kwh', value: 0.1 }, { basis: 'fixed', value: 99, enabled: false }] },
  planning: { energy: 500, revenue: 1000, count: 10 } }, core.FIXES_ON);
assert.equal(r.localFixedCosts, 140);
assert.equal(core.aggregate([r, r], core.FIXES_ON).localFixedCosts, 280);
assert.match(read('motor-api.js').match(/const FINANCE_FIELDS = \[[\s\S]*?\];/)[0], /"localFixedCosts"/, 'total da tela soma o fixo');

// Tela: roda a função projecao() real.
const src = read('views/financeiro.js');
const body = src.slice(src.indexOf('function projecao(f)'), src.indexOf('// ---------- Resultado ----------'));
const out = {};
const projecao = new Function('fmt', 'kpi', 'signed', 'esc', `${body}; return projecao;`)(
  { brl: v => v.toFixed(2), pct1: v => v.toFixed(1) }, (label, value) => { out[label] = value; return ''; }, v => v.toFixed(2), s => s);
const daily = {};
for (let d = 1; d <= 6; d++) daily[`2026-12-0${d}`] = 1000;
daily['2026-12-07'] = 400; // dia em andamento
// 6400 de faturamento; 2240 de variável sobra; menos 350 de matriz e 260 fixos.
const f = { period: { monthKey: '2026-12', label: 'Dez/2026', asOf: '2026-12-07T12:00:00', daily },
  rows: [{ revenue: 6400 }], total: { matrizCost: 350, localFixedCosts: 260, operationNet: 6400 * 0.35 - 610, partnerRoyalty: 0 } };
projecao(f);
assert.equal(out['Faturamento projetado'], '31000.00', '1000/dia × 31, sem contar o dia 7 como inteiro');
assert.equal(out['Resultado projetado'], (31000 * 0.35 - 610).toFixed(2), 'fixos entram uma vez só');

// Dia 1: sem dia completo, não zera.
projecao({ ...f, period: { ...f.period, asOf: '2026-12-01T12:00:00', daily: { '2026-12-01': 400 } }, rows: [{ revenue: 400 }] });
assert.equal(out['Faturamento projetado'], '12400.00');
console.log('month projection tests ok');
