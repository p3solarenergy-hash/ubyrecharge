// O que cai na conta da UBY por fornecedor (Spott × Raio), calculado pelo motor (finance-core).
const assert = require('assert');
require('../docs/nova/app/finance-core.js');
const C = globalThis.UBY_FINANCE_CORE;
const near = (a, b, msg) => assert.ok(Math.abs(a - b) < 0.006, `${msg}: ${a} ≠ ${b}`);
const cfg = { platformPct: 8, managementPct: 5 };

// Carregador UBY com Spott + Raio em nov/2026 (Raio sem P3 no mês): Spott 900, Raio 100 (Pix, 3%).
const nov = C.computeMonth({ monthKey: '2026-11', model: 'uby', cfg, revenue: 1000, raioRevenue: 100,
  raioCharges: [{ revenue: 100, day: '2026-11-10', card: false }], receivedTax: { pct: 0, areaAtSource: false } }, C.FIXES_ON);
near(nov.raioToUby, 97, 'Raio: 100 − 3% da Raio, P3 dispensada em nov');
near(nov.spottToUby, 828 - Math.round(828 * 5.43) / 100, 'Spott: 900 − 8% − 5,43% do líquido');
near(nov.spottToUby + nov.raioToUby + nov.extrasToUby, 1000 - 72 - 3 - Math.round(828 * 5.43) / 100, 'soma = recebido pela UBY');

// Dez/2026: a Raio retém a P3 na origem.
const dez = C.computeMonth({ monthKey: '2026-12', model: 'uby', cfg, revenue: 100, raioRevenue: 100,
  raioCharges: [{ revenue: 100, day: '2026-12-02', card: false }], receivedTax: { pct: 0, areaAtSource: false } }, C.FIXES_ON);
near(dez.raioToUby, 100 - 3.49 - 5, 'Raio dez: − (3% + 0,49) − 5% P3 na origem');
near(dez.spottToUby, 0, 'sem Spott');

// Retenção truncada no centavo e dia da entrada (casos conferidos nos extratos Inter/Mercado Pago/Stripe de nov–dez/2026).
const pay = (revenue, day, card, payBase) => C.raioChargeFees([{ revenue, day, card, payBase }], 5).payouts[0];
const eq = (a, b, msg) => assert.deepStrictEqual(a, b, msg);
eq(pay(48.97, '2026-11-28', true, '2026-11-28'), { day: '2026-11-28', pay: '2026-12-02', amount: 44.58 }, 'Stripe sáb: 1,95 + 2,44 truncados; seg + 2 úteis');
eq(pay(60, '2026-11-20', true, '2026-11-20'), { day: '2026-11-20', pay: '2026-11-25', amount: 57.71 }, 'Stripe no feriado de 20/11, ainda sem P3');
eq(pay(87.77, '2026-12-04', true, '2026-12-05'), { day: '2026-12-04', pay: '2026-12-09', amount: 80.27 }, 'Stripe: terminou após 21h (sáb em UTC)');
eq(pay(7.75, '2026-12-09', true, '2026-12-09'), { day: '2026-12-09', pay: '2026-12-11', amount: 5.88 }, 'mínimo 1,49 + P3 0,38');
eq(pay(26.71, '2026-11-18', false), { day: '2026-11-18', pay: '2026-11-19', amount: 25.91 }, 'Pix até 19/11: 3% truncado, dia seguinte');
eq(pay(41.98, '2026-11-15', false).pay, '2026-11-16', 'Pix de domingo cai na segunda');
near(C.computeMonth({ monthKey: '2026-12', model: 'uby', cfg, revenue: 48.97, raioRevenue: 48.97,
  raioCharges: [{ revenue: 48.97, day: '2026-12-02', card: true }], receivedTax: { pct: 0, areaAtSource: false } }, C.FIXES_ON).raioToUby, 44.58, 'raioToUby = soma das entradas');

// Carregador de terceiro: a UBY recebe só o royalty.
const tp = C.computeMonth({ monthKey: '2026-11', model: 'third_party_management', cfg: { ...cfg, ubyRoyaltyPct: 2 }, revenue: 1000 }, C.FIXES_ON);
near(tp.spottToUby, tp.ubyRoyalty, 'terceiro: royalty da UBY');
near(tp.raioToUby, 0, 'terceiro: nada da Raio');
console.log('test_received_by_provider: ok');
