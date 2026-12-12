// Raio: dia com transação ainda fora do resumo diário (11/12/2026) não vira linhas falsas às 12:00.
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const src = fs.readFileSync(path.join(__dirname, '..', 'docs', 'nova', 'app', 'core', 'nucleo-recargas.js'), 'utf8');
function extract(name) {
  const start = src.indexOf(`function ${name}(`);
  assert(start >= 0, `${name} not found`);
  let depth = 0, i = src.indexOf('{', src.indexOf(') {', start));
  for (; i < src.length; i++) {
    if (src[i] === '{') depth++;
    else if (src[i] === '}' && --depth === 0) return src.slice(start, i + 1);
  }
  throw new Error(`${name} not closed`);
}
const ctx = {
  currentWorkId: 'malassise', currentWorkName: 'Robert Koch', RAIO_COUNTS_FROM: new Date(2026, 10, 1),
  requiredSpottLocalForWork: () => '', canonicalStationNameForWork: () => 'UBY RECHARGE - POSTO ROBERT KOCH',
  rowHasData: r => r.some(v => v !== '' && v != null),
  rowCellText: (r, i) => (i >= 0 && r[i] != null ? String(r[i]) : ''),
  readCell: (r, i) => (i >= 0 ? r[i] : ''),
  parseNumber: v => Number(String(v).replace(',', '.')) || 0,
  parseDate: () => null,
  findColumnIndex: (head, names) => head.findIndex(h => names.includes(h))
};
vm.createContext(ctx);
vm.runInContext(extract('raioDailyCharges') + '; this.raioDailyCharges = raioDailyCharges;', ctx);

const layout = { headerRow: 0, cols: { date: 0, count: 1, energy: 2, minutes: 3, idleMinutes: 4, gross: 5 } };
const daily = [['Data', 'Cargas', 'Energia (kWh)', 'Minutos', 'Ocioso', 'Bruto (R$)']];
const txHead = ['Data', 'Carregador', 'Conector', 'Local', 'Cliente', 'Email', 'Gateway', 'Status', 'Valor (R$)'];
const tx = (hhmm, client, value) => [`11/12/2026 ${hhmm}`, 'LIV-1', '-', 'RK', client, '-', 'Stripe', 'Aprovado', value];

// 1) Pagamento da recarga em andamento já na aba Transações, fora do resumo: usa as transações.
let rows = [...daily, ['11/12/2026', 2, 30, 60, 0, 45], ['__ABA__'], txHead, tx('10:00', 'Ana', 15), tx('11:00', 'Bia', 30), tx('20:57', 'Caio', 20)];
let out = ctx.raioDailyCharges(rows, layout, { name: 'f.xlsx' });
assert.strictEqual(out.length, 3);
assert(out.every(c => c.userName && !/resumo/.test(c.rawStatus)), 'sem linhas sem nome');
assert.strictEqual(out.map(c => c.startStr.slice(-5)).join(','), '10:00,11:00,20:57');
assert.strictEqual(Math.round(out.reduce((s, c) => s + c.energyKWh, 0) * 1000), 30000);

// 2) Resumo acima das transações: uma linha só com a diferença.
rows = [...daily, ['11/12/2026', 3, 30, 60, 0, 60], ['__ABA__'], txHead, tx('10:00', 'Ana', 15), tx('11:00', 'Bia', 30)];
out = ctx.raioDailyCharges(rows, layout, { name: 'f.xlsx' });
assert.strictEqual(out.length, 3);
const rest = out.filter(c => /diferença/.test(c.rawStatus));
assert.strictEqual(rest.length, 1);
assert.strictEqual(rest[0].revenue, 15);
assert.strictEqual(rest[0].id, 'raio:2026-12-11:diferenca');
assert.strictEqual(Math.round(out.reduce((s, c) => s + c.revenue, 0) * 100), 6000);

// 3) Transações batendo com o resumo: como antes.
rows = [...daily, ['11/12/2026', 2, 30, 60, 0, 45], ['__ABA__'], txHead, tx('10:00', 'Ana', 15), tx('11:00', 'Bia', 30)];
out = ctx.raioDailyCharges(rows, layout, { name: 'f.xlsx' });
assert.strictEqual(out.length, 2);
assert.strictEqual(out[0].id, 'raio:LIV-1:-:2026-12-11T100000');

// 4) Dia sem nenhuma transação: segue o rateio pelas Cargas.
rows = [...daily, ['10/12/2026', 2, 30, 60, 0, 45], ['__ABA__'], txHead];
out = ctx.raioDailyCharges(rows, layout, { name: 'f.xlsx' });
assert.strictEqual(out.length, 2);
assert(out.every(c => c.rawStatus === 'Raio · resumo diário'));

// A importação da Raio troca os dias que o arquivo cobre.
assert(src.includes('raioDayReplaced'), 'importação da Raio substitui os dias cobertos');
console.log('test_raio_daily: ok');
