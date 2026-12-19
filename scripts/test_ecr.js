// ECR (REN ANEEL 1.176/2026): pronto e desligado; ligado, soma no kWh GD II a partir de 01/2027.
const assert = require('assert');
require('../docs/nova/app/finance-core.js');
const core = globalThis.UBY_FINANCE_CORE;

assert.strictEqual(core.ECR.enabled, false, 'ECR deve ficar desligado até o usuário determinar');
assert.strictEqual(core.ecrRate('2026-12'), 0);
// 2027: (0,45717 − 75% × 0,214565) × 52,4% × 1,079947 ≈ 0,16764
assert.ok(Math.abs(core.ecrRate('2027-01') - 0.167643) < 1e-5, String(core.ecrRate('2027-01')));
assert.ok(core.ecrRate('2028-03') < core.ecrRate('2027-06'), 'Fio B pago maior em 2028 reduz a base');

// Fatura RK (conta dividida, GD II) em 2027 + dias sem fatura depois dela.
const daily = {};
for (let d = 6; d <= 31; d++) daily[`2027-01-${String(d).padStart(2, '0')}`] = 130;
for (let d = 1; d <= 6; d++) daily[`2027-02-0${d}`] = 130;
for (let d = 8; d <= 20; d++) daily[`2027-02-${String(d).padStart(2, '0')}`] = 130;
const inv = { id: 'rk', ref: '2027-01', start: '2027-01-06', end: '2027-02-07', kwh: 9775, copelAmount: 2568.51, leaseKWh: 8030, leaseRate: 0.45,
  shared: true, gd1KWh: 1745, gd2KWh: 8030, gd2CreditValue: 6190.24, fullRate: 1.026311 };

const off = core.energyInvoiceMonths([inv], daily);
const on = core.energyInvoiceMonths([inv], daily, { ecr: { ...core.ECR, enabled: true } });
const delivered = off.invoices[0].deliveredKWh;
assert.strictEqual(off.invoices[0].ecrAmount, 0);
assert.strictEqual(on.invoices[0].ecrKWh, delivered);
const expected = Math.round(delivered * core.ecrRate('2027-01') * 100) / 100;
assert.strictEqual(on.invoices[0].ecrAmount, expected);
assert.strictEqual(Math.round((on.months['2027-01'].copel - off.months['2027-01'].copel) * 100) / 100, expected);
assert.strictEqual(on.months['2027-01'].ecr, expected);

// Fatura que já traz o ECR da Copel não recebe de novo.
const billed = core.energyInvoiceMonths([{ ...inv, ecrInFatura: true }], daily, { ecr: { ...core.ECR, enabled: true } });
assert.strictEqual(billed.invoices[0].ecrAmount, 0);

// Estimativa de mês sem fatura a partir de referência de 2026 (sem ECR): soma o encargo.
const inv26 = { ...inv, ref: '2026-12', start: '2026-12-06', end: '2027-01-06' };
const d2 = {}; for (let d = 6; d <= 31; d++) d2[`2026-12-${String(d).padStart(2, '0')}`] = 130; for (let d = 6; d <= 20; d++) d2[`2027-01-${String(d).padStart(2, '0')}`] = 130;
const eOff = core.energyInvoiceMonths([inv26], d2).months['2027-01'];
const eOn = core.energyInvoiceMonths([inv26], d2, { ecr: { ...core.ECR, enabled: true } }).months['2027-01'];
assert.ok(eOn.estimatedEcr > 0);
assert.strictEqual(Math.round((eOn.estimatedCopel - eOff.estimatedCopel) * 100) / 100, eOn.estimatedEcr);
// GD I (Central JK) isento.
const jk = core.energyInvoiceMonths([{ id: 'jk', ref: '2027-01', start: '2027-01-06', end: '2027-02-07', kwh: 5840, copelAmount: 941.37, leaseAmount: 2583, gd1KWh: 5740, gd2KWh: 0 }], daily, { ecr: { ...core.ECR, enabled: true } });
assert.strictEqual(jk.invoices[0].ecrAmount, 0);

console.log('test_ecr: ok', { rate2027: core.ecrRate('2027-01'), exemploRK: expected });
