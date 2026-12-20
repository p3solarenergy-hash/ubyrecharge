// Estimativa de energia do mês sem fatura (PR #79): custo por kWh da fatura de referência ÷ kWh
// entregues NO PERÍODO DA LEITURA (mesma base da apuração), × kWh do mês atual. Antes dividia pelos
// kWh do mês calendário da fatura e o RK dez/2026 saía a R$ 0,878/kWh (R$ 647,51) em vez de R$ 0,705.
// Dados reais do Posto Robert Koch (Supabase, recharge_sessions por dia local; fatura nov/2026).
const assert = require('assert');
require('../docs/nova/app/finance-core.js');
const core = globalThis.UBY_FINANCE_CORE;

const daily = {"2026-09-30":69.4,"2026-10-01":132.6,"2026-10-02":116.9,"2026-10-03":124.4,"2026-10-04":142.8,"2026-10-05":15.2,"2026-10-06":144.3,"2026-10-07":129.9,"2026-10-08":237.7,"2026-10-09":120.9,"2026-10-10":62.2,"2026-10-11":110.9,"2026-10-12":154,"2026-10-13":95.2,"2026-10-14":237.6,"2026-10-15":153.5,"2026-10-16":244.4,"2026-10-17":167.9,"2026-10-18":181.5,"2026-10-19":113.8,"2026-10-20":105.4,"2026-10-21":171.5,"2026-10-22":329.5,"2026-10-23":135.8,"2026-10-24":71.6,"2026-10-25":142.1,"2026-10-26":159.6,"2026-10-27":168.7,"2026-10-28":102.6,"2026-10-29":78.2,"2026-10-30":132.8,"2026-10-31":70.6,"2026-11-01":64.4,"2026-11-02":33.3,"2026-11-03":120.9,"2026-11-04":195.4,"2026-11-05":69.1,"2026-11-06":17,"2026-11-07":49,"2026-11-08":96.8,"2026-11-09":100.8,"2026-11-10":171.5,"2026-11-11":175.2,"2026-11-12":119.9,"2026-11-13":148.1,"2026-11-14":137.9,"2026-11-15":158.6,"2026-11-16":102.8,"2026-11-17":160.3,"2026-11-18":101.5,"2026-11-19":267.2,"2026-11-20":107,"2026-11-21":139.2,"2026-11-22":126.6,"2026-11-23":99.7,"2026-11-24":123.4,"2026-11-25":72.3,"2026-11-26":120,"2026-11-27":122.5,"2026-11-28":91.8,"2026-11-29":86.2,"2026-11-30":93.9,"2026-12-01":135.7,"2026-12-02":116.8,"2026-12-03":75.2,"2026-12-04":132.8,"2026-12-05":80,"2026-12-06":50.1,"2026-12-07":52.9,"2026-12-08":86,"2026-12-09":44.7,"2026-12-10":49.8,"2026-12-11":160.2,"2026-12-12":193.9,"2026-12-13":139.7,"2026-12-14":98.3,"2026-12-15":60.4,"2026-12-16":124.6,"2026-12-17":110,"2026-12-18":129.501,"2026-12-19":227,"2026-12-20":124.199};
const inv = { id: 'rk-2026-11', ref: '2026-11', start: '2026-10-06', end: '2026-11-07', kwh: 9775, copelAmount: 2568.51, leaseKWh: 8030, leaseRate: 0.45,
  leaseAmount: 0, ucGenAmount: 110.88, ucFixedAmount: 177.19, shared: true, gd1KWh: 1745, gd2KWh: 8030, gd2CreditValue: 6190.24, fullRate: 1.026311, chargerMeterKWh: 0 };
const upTo = to => Object.fromEntries(Object.entries(daily).filter(([d]) => d <= to));
const near = (a, b, tol, msg) => assert.ok(Math.abs(a - b) <= tol, `${msg}: ${a} ≠ ${b}`);

const r = core.energyInvoiceMonths([inv], upTo('2026-12-08'));
const nov = r.months['2026-11'], dez = r.months['2026-12'];
near(nov.deliveredKWh, 4322.3, 0.01, 'kWh entregues na leitura 06/10–06/11');
near(nov.total, 3049.05, 0.01, 'custo da fatura de novembro (parte do carregador)');

// Base da estimativa = período da leitura, não o mês calendário de novembro (3.472,3 kWh).
const novCal = Object.keys(daily).filter(d => d.startsWith('2026-11')).reduce((s, d) => s + daily[d], 0);
near(novCal, 3472.3, 0.01, 'kWh do calendário de novembro');
near(dez.estimatedBaseKWh, nov.deliveredKWh, 0.01, 'base da estimativa');
const rate = dez.estimatedCopelRate + dez.estimatedLeaseRate;
near(rate, 0.7054, 0.0001, 'R$/kWh da estimativa');
assert.ok(Math.abs(rate - nov.total / novCal) > 0.1, 'não pode voltar a dividir pelo mês calendário (R$ 0,878)');

// 01–08/12: 729,5 kWh × 0,7054 = R$ 514,61 (fórmula antiga: R$ 640,58).
near(dez.estimatedDeliveredKWh, 729.5, 0.01, 'kWh de dezembro até 08/12');
assert.strictEqual(dez.estimatedCost, 514.61);
assert.strictEqual(dez.cost, 514.61);
assert.strictEqual(dez.estimatedFrom, '2026-12-01');
assert.strictEqual(dez.estimatedRef, '2026-11');

// 01–20/12 (valor do card em 20/12/2026): 2.191,8 kWh → R$ 1.546,14.
const r20 = core.energyInvoiceMonths([inv], daily).months['2026-12'];
near(r20.estimatedDeliveredKWh, 2191.8, 0.01, 'kWh de dezembro até 20/12');
assert.strictEqual(r20.cost, 1546.14);

// Dias de novembro fora da leitura (07–30/11) não viram estimativa: o mês já tem a fatura.
assert.strictEqual(nov.estimatedCost, 0);

// Fatura de dezembro lançada: acaba a estimativa e vale a apuração.
const invDez = { ...inv, id: 'rk-2026-12', ref: '2026-12', start: '2026-11-07', end: '2026-12-07' };
const rDez = core.energyInvoiceMonths([inv, invDez], daily).months['2026-12'];
assert.ok(rDez.parts.length === 1, 'dezembro com a própria fatura');
assert.strictEqual(rDez.estimatedCost, 0);

console.log('test_energy_estimate: ok');
