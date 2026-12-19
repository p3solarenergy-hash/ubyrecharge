const assert = require('assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');

// Prestação de contas da área gerada pela Nova plataforma (docs/nova/app/reports.js,
// UBY.reports.build("area", …)). Antes: docs/obra-ev/finance_reports.js (areaReport).
// O relatório de investidores antigo (investorReport) não tem equivalente na Nova:
// o unificado da operação segue outro modelo (DRE da rede + pool dos cotistas).
const root = path.resolve(__dirname, '..');
const app = rel => fs.readFileSync(path.join(root, 'docs', 'nova', 'app', rel), 'utf8');
const shell = app('shell.js');
const reportsSource = app('reports.js');

// fmt/esc reais da Nova (shell.js), para os valores saírem como na tela.
const fmtStart = shell.indexOf('  const nf = ');
const escLine = shell.indexOf('  const esc = ', fmtStart);
assert(fmtStart > 0 && escLine > fmtStart, 'fmt/esc must exist in shell.js');
const helpers = vm.createContext({ Intl });
vm.runInContext(`${shell.slice(fmtStart, shell.indexOf('\n', escLine))}\nthis.fmt = fmt; this.esc = esc;`, helpers);

const areaModel = {
  workId: 'malassise',
  workName: 'Posto Malassise R.K.',
  station: 'UBY RECHARGE - POSTO ROBERT KOCH',
  config: { reimburseEnergy: true, payee: 'Posto Malassise R.K.' },
  months: [{
    key: '2026-06', label: 'Jun/2026', periodStart: '2026-06-08T12:00:00', periodEnd: '2026-06-30T12:00:00',
    revenue: 5139.53, energy: 3073.8, rate: 0.86, reimbursement: 2643.47, reimbursementExact: 2643.47,
    areaPct: 10, area: 513.95, areaExact: 513.95, total: 3157.42, due: '2026-07-10', paidAt: '',
    atSource: false, receivedByUby: false, adjusted: false, carryIn: 0, paidAmount: null, paidDiff: 0
  }]
};

const UBY = {
  fmt: helpers.fmt,
  esc: helpers.esc,
  state: { months: ['2026-06'], api: { areaAccount: () => JSON.parse(JSON.stringify(areaModel)), monthName: mk => mk } },
  data: () => { throw new Error('area report must not need other data'); }
};
vm.runInContext(reportsSource, vm.createContext({ UBY, console }));
assert.strictEqual(typeof UBY.reports.build, 'function', 'UBY.reports.build must exist');

const areaHtml = UBY.reports.build('area', { workId: 'malassise', station: areaModel.station, month: '2026-06' });
assert.ok(areaHtml.includes('Período do relatório'));
assert.ok(areaHtml.includes('08/06/2026 a 30/06/2026'));
assert.ok(areaHtml.includes('Faturamento do período'));
assert.ok(areaHtml.includes('Tarifa de energia'));
assert.ok(areaHtml.includes('Percentual contratado'));
assert.ok(areaHtml.includes('Acumulado do ponto'));
assert.ok(areaHtml.includes('Linha do tempo mensal'));
assert.ok(areaHtml.includes('5.139,53'));
assert.ok(areaHtml.includes('3.157,42'), 'total for the area must be shown');
assert.ok(areaHtml.includes('UBY RECHARGE LTDA'));
assert.ok(areaHtml.includes('66.737.561/0001-86'));
assert.ok(areaHtml.includes('Londrina - PR'));

console.log('finance report tests ok');
