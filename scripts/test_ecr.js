// ECR (REN ANEEL 1.176/2026): pronto e desligado; ligado, entra só na estimativa do mês sem fatura a partir de
// 01/2027. A fatura lançada já traz o encargo (desconto menor), então nunca recebe de novo.
const assert = require('assert');
require('../docs/nova/app/finance-core.js');
const core = globalThis.UBY_FINANCE_CORE;
const ON = { ecr: { ...core.ECR, enabled: true } };
const days = (mk, n, kwh) => Object.fromEntries(Array.from({ length: n }, (_, i) => [`${mk}-${String(i + 1).padStart(2, '0')}`, kwh]));

assert.strictEqual(core.ECR.enabled, false, 'ECR deve ficar desligado até o usuário determinar');
assert.strictEqual(core.ecrRate('2026-12'), 0);
// 2027: (0,45717 + 0,0302 − 75% × 0,214536) × 52,9% × 1,079947 ≈ 0,18651
const rate = core.ecrRate('2027-01');
assert.ok(Math.abs(rate - 0.186509) < 1e-5, String(rate));
assert.ok(core.ecrRate('2028-03') < core.ecrRate('2027-06'), 'Fio B pago maior em 2028 reduz a base');

// Fatura real do RK (conta dividida, GD II) como referência; janeiro sem fatura = estimativa com ECR.
const rk = { id: 'rk', ref: '2026-11', start: '2026-10-06', end: '2026-11-07', kwh: 9775, copelAmount: 2568.51, leaseKWh: 8030, leaseRate: 0.45,
  shared: true, gd1KWh: 1745, gd2KWh: 8030, gd2CreditValue: 6190.24, fullRate: 1.026311 };
const daily = { ...days('2026-10', 31, 140), ...days('2026-11', 30, 116), ...days('2027-01', 31, 110), ...days('2027-02', 28, 110) };
const off = core.energyInvoiceMonths([rk], daily).months, on = core.energyInvoiceMonths([rk], daily, ON).months;
assert.strictEqual(on['2026-11'].cost, off['2026-11'].cost, '2026 não muda');
const extra = Math.round((on['2027-01'].cost - off['2027-01'].cost) * 100) / 100;
assert.ok(Math.abs(extra - 31 * 110 * rate) < 0.02, String(extra));

// Fatura de janeiro/2027 lançada, com o desconto já reduzido pela Copel e sem linha de ECR: não soma de novo,
// nem nela nem na estimativa de fevereiro que a usa como referência.
const jan = { ...rk, id: 'rk27', ref: '2027-01', start: '2027-01-01', end: '2027-02-01', gd2CreditValue: 6190.24 - 8030 * rate };
const off27 = core.energyInvoiceMonths([rk, jan], daily).months, on27 = core.energyInvoiceMonths([rk, jan], daily, ON).months;
assert.strictEqual(on27['2027-01'].cost, off27['2027-01'].cost, 'fatura lançada não recebe o ECR de novo');
assert.strictEqual(on27['2027-02'].cost, off27['2027-02'].cost, 'estimativa sobre fatura de 2027 não recebe de novo');
assert.ok(Math.abs(on27['2027-01'].cost - on['2027-01'].cost) < 0.05, 'estimativa com ECR bate com a fatura real');

// GD I (Central JK) isento.
const jk = { id: 'jk', ref: '2026-11', start: '2026-10-23', end: '2026-11-24', kwh: 5840, copelAmount: 941.37, leaseAmount: 2583, gd1KWh: 5740, gd2KWh: 0 };
assert.strictEqual(core.energyInvoiceMonths([jk], daily, ON).months['2027-01'].cost, core.energyInvoiceMonths([jk], daily).months['2027-01'].cost);

console.log('test_ecr: ok', { rate2027: rate, extraJaneiroRK: extra });
