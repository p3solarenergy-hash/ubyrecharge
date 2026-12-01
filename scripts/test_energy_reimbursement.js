// Reembolso de energia recebido (ex.: lava car no medidor do Central JK DC, 240 kWh × tarifa da Copel).
// Regra (usuário, 01/12/2026): abate o custo de energia; não é receita, então gestão, área e imposto não mudam.
const assert = require('node:assert/strict');
require('../docs/nova/app/finance-core.js');
const core = globalThis.UBY_FINANCE_CORE;

const cfg = { operationModel: 'uby', managementPct: 10, platformPct: 5, ownerTransferMode: 'gross', ownerRevenueSharePct: 20, taxRatePct: 0,
  energyBillingMode: 'copel', energyCopelAmount: 1000, energyCopelKWh: 5000, costRules: [], revenueRules: [] };
const base = { monthKey: '2026-11', model: 'uby', cfg, revenue: 10000, energy: 5000, acRevenue: 0, dcRevenue: 10000,
  planning: { energy: 5000, revenue: 10000, count: 200, planningKWh: 5000, planningRevenue: 10000, planningCharges: 200 } };

const sem = core.computeMonth(base, core.FIXES_ON);
const com = core.computeMonth({ ...base, energyReimb: { payer: 'Lava Car', kwh: 240, rate: 1.019978, amount: Math.round(240 * 1.019978 * 100) / 100 } }, core.FIXES_ON);

assert.equal(com.energyReimbursement, 244.79);
assert.equal(com.energyCostGross, sem.energyCost);
assert.equal(Math.round((sem.energyCost - com.energyCost) * 100) / 100, 244.79, 'abate o custo de energia');
assert.equal(com.management, sem.management, 'não incide gestão');
assert.equal(com.areaParticipation, sem.areaParticipation, 'não incide repasse da área');
assert.equal(com.totalRevenue, sem.totalRevenue, 'não é receita');
assert.equal(com.platform, sem.platform);
assert.equal(Math.round((com.operationNet - sem.operationNet) * 100) / 100, 244.79, 'resultado sobe exatamente o reembolso');
assert.equal(sem.energyReimbursement, 0);

const soma = core.aggregate([com, com], core.FIXES_ON);
assert.equal(Math.round(soma.energyReimbursement * 100) / 100, 489.58);
console.log('energy reimbursement tests ok');
