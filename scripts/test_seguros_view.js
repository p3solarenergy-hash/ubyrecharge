// Tela "Seguros e garantias" (docs/nova/app/views/seguros.js): filtros, KPIs e entradas do menu.
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');

globalThis.window = globalThis;
globalThis.UBY = { register() {}, esc: s => String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;'), fmt: {}, data: () => [] };
const app = path.join(__dirname, '..', 'docs', 'nova', 'app');
vm.runInThisContext(fs.readFileSync(path.join(app, 'core/seguros-regras.js'), 'utf8'), { filename: 'core/seguros-regras.js' });
const file = path.join(app, 'views', 'seguros.js');
vm.runInThisContext(fs.readFileSync(file, 'utf8'), { filename: file });
const V = globalThis.UBY_SEGUROS_VIEW;

const H = '2026-12-21';
const itens = [
  { id: 'a', tipo: 'seguro', coberto: 'UBY', garante: 'Seg', inicio: '2025-12-10', vence: '2026-12-10' },
  { id: 'b', tipo: 'garantia_servico', coberto: 'cliente', cliente: 'J', garante: 'P3', garante_p3: true, inicio: '2025-12-27', vence: '2026-12-27' },
  { id: 'c', tipo: 'garantia_servico', coberto: 'UBY', garante: 'P3', garante_p3: true, inicio: '2026-03-02', vence: '2027-03-02' },
  { id: 'd', tipo: 'garantia_equipamento', coberto: 'UBY', garante: 'Fab', inicio: '2024-01-01', vence: '2026-01-01' },
  { id: 'r', tipo: 'seguro', coberto: 'UBY', garante: 'Seg', inicio: '2024-12-10', vence: '2025-12-10', renovado_por: 'a' }
];
const ids = l => l.map(i => i.id);
assert.deepStrictEqual(ids(V.filtrar(itens, 'todas', {}, H)), ['a', 'b', 'c']);
assert.deepStrictEqual(ids(V.filtrar(itens, 'p3', {}, H)), ['b', 'c']);
assert.deepStrictEqual(ids(V.filtrar(itens, 'uby', {}, H)), ['a', 'c']);
assert.deepStrictEqual(ids(V.filtrar(itens, 'todas', { mostrarFechados: true }, H)), ['r', 'd', 'a', 'b', 'c']);
assert.deepStrictEqual(ids(V.filtrar(itens, 'todas', { tipo: 'seguro' }, H)), ['a']);
assert.deepStrictEqual(V.kpis(V.filtrar(itens, 'todas', {}, H), H), { vencido: 1, ate7: 1, ate30: 0, ate90: 1, vigente: 0 });
assert.strictEqual(V.esperaLista('novo'), false);
assert(V.esperaLista('editar') && V.esperaLista('item') && V.esperaLista(undefined));
const shell = fs.readFileSync(path.join(__dirname, '../docs/nova/app/shell.js'), 'utf8');
assert(shell.includes('{ id: "seguros", label: "Seguros e garantias", type: "view" }') && shell.includes('["#/seguros/p3", "Seguros e garantias"]'));
console.log('seguros_view: ok');
