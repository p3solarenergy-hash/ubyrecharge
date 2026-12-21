// Contas a receber: reembolso de energia do Lava Car (Central JK) cobrado para 10/12/2026 e não pago.
// Regra (usuário, 20/12/2026): o valor em aberto tem que aparecer na plataforma até ser marcado como recebido.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const source = fs.readFileSync('docs/nova/app/motor-api.js', 'utf8');
const slice = (from, to) => { const a = source.indexOf(from), b = source.indexOf(to, a); assert.ok(a > 0 && b > a, from); return source.slice(a, b); };

const months = {
  '2026-10': { kwh: 240, rate: 0, dueDate: '2026-11-10', paidAt: '2026-11-09' },
  '2026-11': { kwh: 240, rate: 0, dueDate: '2026-12-10', note: '' },
  '2026-12': { kwh: 240, rate: 0, dueDate: '2027-01-10' }
};
const settings = { chargers: { 'uby recharge central jk': { energyReimb: { payer: 'Lava Car', months },
  energyInvoices: [{ ref: '2026-11', end: '2026-11-24', fullRate: 1.019978, kwh: 5840, copelAmount: 941.37 }] } } };
const row = { workId: 'posto-central-jk', workName: 'Posto Central JK', stationName: 'UBY RECHARGE CENTRAL JK', included: true };
const norm = v => String(v || '').toLowerCase().trim();
const ctx = vm.createContext({
  S: { allRechargeRecords: { 'posto-central-jk': { financialSettings: settings } } },
  FV2: { rows: [row, { ...row }, { ...row, workId: 'outro', included: false }] },
  fv2Ensure: () => {}, n0: v => Number(v) || 0, isPlausibleMonthKey: k => /^\d{4}-\d{2}$/.test(k),
  normalizeStationForCompare: norm, canonicalStationNameForWork: (_, s) => s,
  fv2InvoiceList: () => settings.chargers['uby recharge central jk'].energyInvoices
});
vm.runInContext(slice('  function fv2EnergyReimbConfig(row)', '  const nextMonth =') + slice('  function energyReceivables(today)', '  const fmtPctPlain =')
  + '\nlist = energyReceivables(new Date(2026, 11, 20));', ctx);
const list = JSON.parse(JSON.stringify(ctx.list));

assert.equal(list.length, 2, 'outubro já recebido sai; a mesma estação repetida não duplica');
const [nov, dez] = list;
assert.equal(nov.competence, '2026-11');
assert.equal(nov.payer, 'Lava Car');
assert.equal(nov.amount, 244.79, '240 kWh × R$ 1,019978 da fatura de novembro');
assert.equal(nov.dueDate, '2026-12-10');
assert.equal(nov.days, -10);
assert.equal(nov.overdue, true, 'venceu dia 10 e não foi pago');
assert.equal(dez.competence, '2026-12');
assert.equal(dez.amount, 0, 'sem fatura de dezembro: aguarda a tarifa');
assert.equal(dez.overdue, false);

months['2026-11'].paidAt = '2026-12-21';
vm.runInContext('list = energyReceivables(new Date(2026, 11, 21));', ctx);
assert.equal(ctx.list.map(r => r.competence).join(), '2026-12', 'marcado como recebido sai da lista');
console.log('energy receivables tests ok: Lava Car R$ 244,79 vencido desde 10/12/2026');
