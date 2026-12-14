// Tela Relacionamento (docs/nova/app/views/relacionamento.js): agrupamento e rótulos do relatório de aprovação.
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');

globalThis.window = globalThis;
globalThis.UBY = { register() {}, esc: s => String(s), fmt: {} };
const file = path.join(__dirname, '..', 'docs', 'nova', 'app', 'views', 'relacionamento.js');
vm.runInThisContext(fs.readFileSync(file, 'utf8'), { filename: file });

const { agrupar } = globalThis.UBY_RELAC;
const g = agrupar([
  { id: 1, etapa: 'risco', nome: 'Ana', diasSem: 24, intervalo: 5, contatoRecente: false },
  { id: 2, etapa: 'perdido', nome: 'Bia', diasSem: 24, intervalo: null, contatoRecente: true },
  { id: 3, etapa: 'risco', nome: 'Caio', diasSem: 40, intervalo: 0 }
]);
assert.deepStrictEqual(g.risco.map(i => i.id), [1, 3]);
assert.deepStrictEqual(g.perdido.map(i => i.id), [2]);
assert.strictEqual(g.risco[0].rotulo, '24 dias sem recarga (costumava 5)');
assert.strictEqual(g.perdido[0].rotulo, '24 dias sem recarga');
assert.strictEqual(g.risco[1].rotulo, '40 dias sem recarga');
assert.strictEqual(g.perdido[0].contatoRecente, true);
assert.deepStrictEqual(agrupar(null), { risco: [], perdido: [] });
// intervalo (mediana) pode ser fracionario: o rotulo mostra inteiro, no minimo 1
const fr = agrupar([{ id: 4, etapa: 'risco', diasSem: 30, intervalo: 4.5 }, { id: 5, etapa: 'risco', diasSem: 30, intervalo: 0.4 }]);
assert.deepStrictEqual(fr.risco.map(i => i.rotulo), ['30 dias sem recarga (costumava 5)', '30 dias sem recarga (costumava 1)']);
// KPI da fila automatica
const src = fs.readFileSync(file, 'utf8');
assert(src.includes('UBY.kpi("Na fila"'), 'KPI "Na fila"');
assert(!src.includes('Fila de hoje'), 'sem "Fila de hoje"');
const { rotuloEtapa } = globalThis.UBY_RELAC;
assert.deepStrictEqual(['boas_vindas', 'esfriando', 'risco', 'perdido'].map(rotuloEtapa), ['Boas-vindas', 'Esfriando', 'Risco', 'Perdido']);
console.log('Relacionamento view tests ok');
