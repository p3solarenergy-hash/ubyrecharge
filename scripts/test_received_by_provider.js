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

// Carregador de terceiro: a UBY recebe só o royalty.
const tp = C.computeMonth({ monthKey: '2026-11', model: 'third_party_management', cfg: { ...cfg, ubyRoyaltyPct: 2 }, revenue: 1000 }, C.FIXES_ON);
near(tp.spottToUby, tp.ubyRoyalty, 'terceiro: royalty da UBY');
near(tp.raioToUby, 0, 'terceiro: nada da Raio');
console.log('test_received_by_provider: ok');
