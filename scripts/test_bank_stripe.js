// Extrato da Stripe (balance_history.csv): leitura e saques casados com o crédito "STRIPE" no banco.
const assert = require('assert');
require('../docs/nova/app/bank.js');
const B = globalThis.UBY_BANK;
const csv = `id,Type,Source,Amount,Fee,Net,Currency,Created (UTC),Available On (UTC)
txn_1,payment,py_1UmuCDJ4hEe0LzT2cLfhGdSj,5.38,0.00,5.38,brl,2026-12-15 11:47,2026-12-17 00:00
txn_2,payout,po_1UmNM4J4hEe0LzT2ZzDEMjjc,-208.34,0.00,-208.34,brl,2026-12-14 00:43,2026-12-15 00:00
txn_3,payment,py_1UlcTjJ4hEe0LzT2Ot6rRqEG,75.47,0.00,75.47,brl,2026-12-11 22:39,2026-12-15 00:00
txn_4,payment,py_1UkAEwJ4hEe0LzT2IwtfmnkN,1234.50,10.00,1224.50,brl,2026-12-07 22:18,2026-12-09 00:00
`;
const st = B.parseCSV(csv);
assert.strictEqual(st.meta.bank, 'Stripe');
assert.deepStrictEqual([st.meta.from, st.meta.to], ['2026-12-09', '2026-12-17']);
assert.strictEqual(st.transactions.length, 4);
const [pay, po] = st.transactions;
assert.deepStrictEqual([pay.date, pay.amount, pay.type], ['2026-12-17', 5.38, 'Stripe payment'], 'data de disponível, valor líquido');
assert.strictEqual(st.transactions[3].amount, 1224.5, 'usa o Net (com tarifa)');
assert.strictEqual(B.inflowSource(pay), 'Raio', 'pagamento da Stripe é a Raio no cartão');
assert.strictEqual(new Set(st.transactions.map(t => t.id)).size, 4, 'ids distintos');
assert.deepStrictEqual(B.parseCSV(csv).transactions.map(t => t.id), st.transactions.map(t => t.id), 'reimportar dá os mesmos ids');

// Banco (Inter) com o crédito do saque e outro crédito Stripe sem saque correspondente.
const bank = B.parseCSV(`Data Lançamento;Descrição;Valor
15/12/2026;Transferencia recebida STRIPE BRASIL SOLUCOES DE PAGAMENTO;208,34
10/12/2026;Transferencia recebida STRIPE BRASIL SOLUCOES DE PAGAMENTO;9,14
`);
const all = B.merge(B.merge({}, st, 'stripe.csv').payload, bank, 'inter.csv').payload.transactions;
const ret = B.returnedPairs(all);
assert.ok(ret.out.has(po.id), 'saque Stripe não pede conta');
const credit = all.find(t => t.amount === 208.34);
assert.ok(ret.inn.has(credit.id), 'crédito do saque não é receita de novo');
const raio = B.inflowList(all).filter(t => t.source === 'Raio');
assert.deepStrictEqual(raio.map(t => t.amount).sort((a, b) => a - b), [5.38, 9.14, 75.47, 1224.5], 'Raio = pagamentos Stripe + crédito sem saque');
assert.ok(!B.reconcile(all, []).outflows.some(t => t.id === po.id), 'saque fora da conferência de saídas');

// Só o extrato do banco (sem Stripe): nada muda.
assert.strictEqual(B.inflowList(bank.transactions).filter(t => t.source === 'Raio').length, 2);
console.log('test_bank_stripe: ok');
