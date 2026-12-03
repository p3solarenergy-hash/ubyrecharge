const assert = require('assert');

require('../docs/nova/app/bank.js');

const B = globalThis.UBY_BANK;
const identity = c => ({ paymentLedger: {}, ...c });
const NOW = '2026-10-19T12:00:00.000Z';

// Recebido de outubro (caso real: R$ 15.449,03 da Spott em 14/10) + ruído que não entra na base.
const tx = [
  { id: 'a', date: '2026-10-14', type: 'PIX', description: 'SPOTT TECNOLOGIA LTDA', amount: 15449.03 },
  { id: 'b', date: '2026-10-15', type: 'PIX', description: 'JOAO DA SILVA', amount: 399.57 },
  { id: 'c', date: '2026-10-16', type: 'RENDIMENTO', description: 'rendimento aplicacao', amount: 3.1 },
  { id: 'd', date: '2026-09-20', type: 'PIX', description: 'SPOTT TECNOLOGIA LTDA', amount: 11943.66 },
  { id: 'e', date: '2026-10-20', type: 'TED', description: 'MOVE SOLUCOES EM ELETROMOBILIDADE', amount: -50 }
];
const plan = B.taxPlan(tx, {});
assert.strictEqual(plan.lines.length, 2, 'setembro fica de fora (guia real); outubro gera PIS/COFINS e IRPJ/CSLL');
const pc = plan.lines.find(l => l.kind === 'pc'), ic = plan.lines.find(l => l.kind === 'ic');
assert.strictEqual(pc.id, 'ptaxauto-pc-2026-10');
assert.strictEqual(pc.base, 15449.03);
assert.strictEqual(pc.amount, 563.89);
assert.strictEqual(pc.dueDate, '2026-11-25');
assert.strictEqual(ic.id, 'ptaxauto-ic-2026-Q4');
assert.strictEqual(ic.amount, 1186.48, 'arredonda IRPJ e CSLL separadamente, como a guia');
assert.strictEqual(ic.dueDate, '2027-01-29', '31/01/2027 é domingo: último dia útil anterior');

// Reclassificar uma entrada à mão ("Não é da UBY") tira da base.
const reclass = B.taxPlan(tx, { a: { source: 'Não é da UBY (devolver)' } });
assert.strictEqual(reclass.lines.length, 0);

// Vencimento que cai no fim de semana antecipa (25/10/2026 é domingo → 23/10).
const nov = B.taxPlan([{ id: 'n', date: '2026-09-10', type: 'PIX', description: 'SPOTT', amount: 1000 }], {}, { from: '2026-09' });
assert.strictEqual(nov.lines.find(l => l.kind === 'pc').dueDate, '2026-10-23');

// Trimestre com adicional de IRPJ (base presumida de 64.000 > R$ 60 mil).
const big = B.taxPlan([{ id: 'g', date: '2026-11-05', type: 'PIX', description: 'SPOTT', amount: 200000 }], {});
assert.strictEqual(big.lines.find(l => l.kind === 'ic').amount, 9600 + 400 + 5760, 'IRPJ 9.600 + adicional 400 + CSLL 5.760');
assert.strictEqual(big.warnings.length, 1);

// --- applyTaxPlan ---
const legacyPc = { id: 'ptaxspott2609', name: 'antigo', amount: 1750.38, startMonth: '2026-10', endMonth: '2026-10', dueDay: 10, scheduledPayment: true, notes: '', paymentLedger: {}, createdAt: 'c' };
const darf = { id: 'ptaxspott2608', name: 'DARF', amount: 841.4, scheduledPayment: true, paymentLedger: {} };

// 1) adota a linha antiga (mesma conta, id novo) e cria a do IRPJ/CSLL
let r = B.applyTaxPlan([darf, legacyPc], plan.lines, identity, NOW);
assert.ok(r.changed);
assert.ok(!r.costs.some(c => c.id === 'ptaxspott2609'), 'linha antiga adotada, não duplicada');
assert.strictEqual(r.costs.find(c => c.id === 'ptaxauto-pc-2026-10').amount, 563.89);
assert.strictEqual(r.costs.find(c => c.id === 'ptaxauto-pc-2026-10').createdAt, 'c');
assert.strictEqual(r.costs.find(c => c.id === 'ptaxauto-ic-2026-Q4').dueDay, 29);
assert.strictEqual(r.costs.find(c => c.id === 'ptaxspott2608').amount, 841.4, 'guia real anterior intocada');

// 2) rodar de novo não muda nada
const again = B.applyTaxPlan(r.costs, plan.lines, identity, NOW);
assert.ok(!again.changed);

// 3) valor editado à mão (guia real) fica travado; "force" volta à projeção
const edited = r.costs.map(c => c.id === 'ptaxauto-pc-2026-10' ? { ...c, amount: 560.0 } : c);
r = B.applyTaxPlan(edited, plan.lines, identity, NOW);
assert.deepStrictEqual(r.report.locked, ['ptaxauto-pc-2026-10']);
assert.strictEqual(r.costs.find(c => c.id === 'ptaxauto-pc-2026-10').amount, 560.0);
r = B.applyTaxPlan(edited, plan.lines, identity, NOW, ['ptaxauto-pc-2026-10']);
assert.strictEqual(r.costs.find(c => c.id === 'ptaxauto-pc-2026-10').amount, 563.89);

// 4) conta já paga não muda, mesmo com recebido novo
const paid = again.costs.map(c => c.id === 'ptaxauto-pc-2026-10' ? { ...c, paymentLedger: { '2026-11': { status: 'paid' } } } : c);
const more = B.taxPlan([...tx, { id: 'z', date: '2026-10-30', type: 'PIX', description: 'SPOTT', amount: 100 }], {});
r = B.applyTaxPlan(paid, more.lines, identity, NOW);
assert.deepStrictEqual(r.report.paid, ['ptaxauto-pc-2026-10']);
assert.strictEqual(r.costs.find(c => c.id === 'ptaxauto-pc-2026-10').amount, 563.89);
assert.ok(r.report.updated.includes('ptaxauto-ic-2026-Q4'), 'IRPJ/CSLL do trimestre acompanha o recebido');

// 5) sem recebido, a linha automática sem pagamento é removida; a paga e as manuais ficam
r = B.applyTaxPlan(paid, [], identity, NOW);
assert.ok(!r.costs.some(c => c.id === 'ptaxauto-ic-2026-Q4'));
assert.ok(r.costs.some(c => c.id === 'ptaxauto-pc-2026-10'), 'paga permanece');
assert.ok(r.costs.some(c => c.id === 'ptaxspott2608'));

console.log('test_tax_plan: ok');

// --- Fornecedores de recebimento (NFs): Raio por Pix e por Stripe entram como faturamento ---
const rtx = [
  { id: 'r1', date: '2026-11-20', type: 'PIX', description: 'Pix recebido: Cp :10573521-RAIO CHARGE LTDA', amount: 300 },
  { id: 'r2', date: '2026-11-21', type: 'TED', description: 'Transferencia recebida STRIPE BRASIL SOLUCOES DE PAGAMENTO', amount: 120.5 },
  { id: 'r3', date: '2026-11-22', type: 'PIX', description: 'SPOTT TECNOLOGIA LTDA', amount: 1000 },
  { id: 'r4', date: '2026-11-23', type: 'RENDIMENTO', description: 'rendimento', amount: 1 }
];
assert.strictEqual(B.inflowSource(rtx[0]), 'Raio');
assert.strictEqual(B.inflowSource(rtx[1]), 'Raio', 'Stripe = cartão da Raio');
const nf = B.inflowsByProvider(rtx, {}, '2026-11');
assert.deepStrictEqual(nf.map(g => [g.source, g.total, g.count]), [['Spott', 1000, 1], ['Raio', 420.5, 2]], 'rendimento fora das NFs');
assert.strictEqual(B.taxPlan(rtx, {}).byMonth['2026-11'], 1420.5, 'Raio entra na base dos impostos');
assert.ok(B.INFLOW_SOURCES.includes('Raio'));
console.log('test_tax_plan (fornecedores): ok');

// --- Leitura de extratos: Inter (CSV "Data Lançamento;Histórico;Descrição") e Mercado Pago (xlsx) — dados fictícios ---
const inter = B.parseCSV(' Extrato Conta Corrente \n\nData Lançamento;Histórico;Descrição;Valor;Saldo\n30/11/2026;Transferência recebida;Stripe Brasil Solucoes De Pagamento;10,00;30,00\n12/11/2026;Pix recebido;Raio Charge Ltda;25,00;20,00\n03/11/2026;Pix enviado ;Fornecedor Exemplo;-5,00;-5,00\n');
assert.deepStrictEqual(inter.transactions.map(t => [t.date, t.description, t.amount]), [['2026-11-30', 'Stripe Brasil Solucoes De Pagamento', 10], ['2026-11-12', 'Raio Charge Ltda', 25], ['2026-11-03', 'Fornecedor Exemplo', -5]]);
const mp = B.parseRows([['INITIAL_BALANCE', 'CREDITS'], ['0,00', '10,00'], [], ['RELEASE_DATE', 'TRANSACTION_TYPE', 'REFERENCE_ID', 'TRANSACTION_NET_AMOUNT', 'PARTIAL_BALANCE'], ['13-11-2026', 'Pix recebido RAIO CHARGE', '1', '12,00', '12,00'], ['10-11-2026', 'Dinheiro reservado Economia', '2', '-2,00', '10,00']]);
assert.deepStrictEqual(mp.transactions.map(t => [t.date, t.amount, B.inflowSource(t)]), [['2026-11-13', 12, 'Raio'], ['2026-11-10', -2, 'Outras entradas']]);
console.log('test_tax_plan (extratos Inter e Mercado Pago): ok');
