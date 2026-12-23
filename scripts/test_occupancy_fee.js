// Custo condicionado à ocupação (usuário, 23/12/2026, Aurora DC): passou de 10% no mês, R$ 2.500 na competência
// daquele mês, com vencimento no mês seguinte; 10% ou menos, não paga.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
require('../docs/nova/app/finance-core.js');
const core = globalThis.UBY_FINANCE_CORE;
const source = fs.readFileSync(path.join(__dirname, '../docs/nova/app/motor-api.js'), 'utf8');

const cfg = { enabled: true, label: 'Adicional por ocupação', amount: 2500, threshold: 10, from: '2026-12', dueDay: 10 };

// Regra pura
assert.equal(core.occupancyFeeDue(cfg, '2026-12', 10.01), true, 'passou de 10%');
assert.equal(core.occupancyFeeDue(cfg, '2026-12', 10), false, '10% exato não paga');
assert.equal(core.occupancyFeeDue(cfg, '2027-01', 9.9), false, 'voltou a ficar abaixo: não paga');
assert.equal(core.occupancyFeeDue(cfg, '2026-11', 30), false, 'antes do início');
assert.equal(core.occupancyFeeDue({ ...cfg, enabled: false }, '2026-12', 30), false, 'desligada');
assert.equal(core.occupancyFeeDue({ ...cfg, from: '' }, '2026-12', 30), false, 'sem mês de início não vale');
assert.equal(core.occupancyFeeDue(null, '2026-12', 30), false);
assert.equal(core.occupancyFeeDue({ ...cfg, paid: { '2026-12': '2027-01-10' } }, '2026-12', 9), true, 'mês já pago continua no resultado');

assert.equal(core.occupancyFeeDue({ ...cfg, enabled: false, paid: { '2026-12': '2027-01-10' } }, '2026-12', 9), true, 'desligar a regra não apaga mês pago');
assert.equal(core.occupancyFeeDue({ ...cfg, from: '2027-02', paid: { '2026-12': '2027-01-10' } }, '2026-12', 9), true, 'mudar o início não apaga mês pago');

// Motor: custo na competência e conta a pagar no mês seguinte
const a = source.indexOf('  // Custo condicionado à ocupação'), b = source.indexOf('  // Fim do custo condicionado à ocupação');
assert.ok(a > 0 && b > a, 'bloco no motor');
const pct = { '2026-11': 8.7, '2026-12': 10.84, '2027-01': 9.5, '2027-02': 12 };
const row = { workId: 'aurora-dc', station: 'AURORA DC', workName: 'Aurora DC', included: true, charges: [] };
const ctx = vm.createContext({ CORE: () => core, S: { allRechargeRecords: { 'aurora-dc': { financialSettings: { chargers: { aurora: { occupancyFee: cfg } } } } } },
  normalizeStationForCompare: () => 'aurora', canonicalStationNameForWork: () => 'aurora', n0: v => Number(v) || 0, fmtPctPlain: v => `${v}%`,
  stationOccupancyForMonths: (_r, [mk], mode) => { assert.equal(mode, mk < '2027-02' ? 'closed' : 'mtd', 'mês encerrado usa o mês inteiro'); return { pct: pct[mk] }; },
  nextMonth: mk => { const [y, m] = mk.split('-').map(Number); return m === 12 ? `${y + 1}-01` : `${y}-${String(m + 1).padStart(2, '0')}`; },
  monthKey: () => '2027-02', monthLabel: v => v, fv2Ensure: () => {}, FV2: { rows: [row] }, fv2RowMonths: () => Object.keys(pct), ON: () => ({}) });
vm.runInContext(source.slice(a, b) + '\nrule = occupancyFeeRule; pay = occupancyFeePaymentsByMonth; month = occupancyFeeMonth;', ctx);
assert.equal(ctx.rule(row, '2026-11'), null);
const r = ctx.rule(row, '2026-12');
assert.equal(r.value, 2500);
assert.equal(r.id, 'occupancyFee');
assert.match(r.displayRule, /10,8%/);
assert.equal(ctx.month(row, '2027-02').provisional, true, 'mês em andamento é provisório');
const bills = ctx.pay();
assert.deepEqual([...bills.keys()], ['2027-01', '2027-03'], 'vence no mês seguinte');
const bill = bills.get('2027-01')[0];
assert.equal(bill.amount, 2500);
assert.equal(bill.due, '2027-01-10');
assert.equal(bill.competence, '2026-12');
assert.equal(bill.kind, 'ocupacao');
assert.match(bills.get('2027-03')[0].statusLabel, /Previsto/);
cfg.paid = { '2026-12': '2027-01-09' };
assert.equal(ctx.pay().get('2027-01')[0].status, 'paid');
cfg.paidAmounts = { '2026-12': 2500 }; cfg.amount = 3000;
assert.equal(ctx.pay().get('2027-01')[0].amount, 2500, 'mudar o valor não altera mês pago');
assert.equal(ctx.rule(row, '2026-12').value, 2500);
assert.equal(ctx.pay().get('2027-03')[0].amount, 3000);
delete cfg.paid; delete cfg.paidAmounts; cfg.amount = 2500;

// Resultado: só o resultado muda, exatamente R$ 2.500; repasse, gestão e plataforma não.
const base = { monthKey: '2026-12', model: 'uby', revenue: 10000, energy: 5000, acRevenue: 0, dcRevenue: 10000, planning: { energy: 5000, revenue: 10000, count: 100 },
  receivedTax: { pct: 11.33, areaAtSource: true }, cfg: { operationModel: 'uby', managementPct: 5, platformPct: 8, ownerTransferMode: 'gross', ownerRevenueSharePct: 50, costRules: [], revenueRules: [] } };
const sem = core.computeMonth(base, core.FIXES_ON), com = core.computeMonth({ ...base, cfg: { ...base.cfg, costRules: [r] } }, core.FIXES_ON);
assert.equal(Math.round((sem.operationNet - com.operationNet) * 100) / 100, 2500);
for (const k of ['areaParticipation', 'management', 'platform', 'taxes']) assert.equal(com[k], sem[k], k);
assert.equal(com.localFixedCosts, 2500, 'a projeção do mês não multiplica o valor');

// Ligações
assert.match(source, /occupancyFeeRule\(row, mk\)/);
assert.match(source, /occupancyFeePayments\(mk, pre\?\.occupancy\)/);
console.log('occupancy fee tests ok');
