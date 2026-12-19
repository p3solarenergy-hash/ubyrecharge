const assert = require('assert');
const fs = require('fs');
const path = require('path');

// Navegação do financeiro na Nova plataforma (antes: docs/obra-ev/financeiro.html +
// recargas_app.js, com as abas internas result/commitments/cash/investors). Na Nova
// cada visão é uma rota própria do menu, desenhada só quando aberta.
const root = path.resolve(__dirname, '..');
const shell = fs.readFileSync(path.join(root, 'docs', 'nova', 'app', 'shell.js'), 'utf8');
const view = fs.readFileSync(path.join(root, 'docs', 'nova', 'app', 'views', 'financeiro.js'), 'utf8');

// Visões independentes: resultado, compromissos (contas a pagar), caixa (conciliação) e cotistas.
[
  ['financeiro', 'result'],
  ['#/parametros/contas', 'commitments'],
  ['#/parametros/pagamentos', 'cash'],
  ['#/parametros/cotas', 'investors']
].forEach(([tab, legacyView]) => {
  assert(shell.includes(`["${tab}", "`), `missing ${legacyView} navigation (${tab})`);
});
assert(view.includes('UBY.register("financeiro", { render })'), 'missing finance view controller');

// A DRE consolidada continua compacta: o pool dos cotistas fica nos KPIs e a composição
// dos custos é uma lista legível com a participação no faturamento, sem gráfico de rosca.
assert(view.includes('kpi("Pool dos cotistas"'), 'missing investor pool KPI');
assert(view.includes('do faturamento</small>'), 'missing cost share of revenue indicator');
assert(!/doughnut|type:\s*["']pie["']/.test(view), 'legacy donut chart is still present');

console.log('finance navigation shell tests ok');
