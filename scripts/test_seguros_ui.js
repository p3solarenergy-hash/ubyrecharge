// Módulo de interface de seguros e garantias (docs/nova/app/seguros.js): carimbo, Central e bloco da P3.
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');

let rerenders = 0;
globalThis.window = globalThis;
globalThis.UBY = { esc: s => String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;'), rerender() { rerenders++; } };
globalThis.UBY_SUPABASE = { listSeguros: () => new Promise(() => {}) };
const app = path.join(__dirname, '..', 'docs', 'nova', 'app');
for (const f of ['core/seguros-regras.js']) vm.runInThisContext(fs.readFileSync(path.join(app, f), 'utf8'), { filename: f });
globalThis.UBY_SEGUROS_REGRAS.hojeSP = () => '2026-12-21';
const file = path.join(app, 'seguros.js');
vm.runInThisContext(fs.readFileSync(file, 'utf8'), { filename: file });
const S = globalThis.UBY_SEGUROS;

assert(S.carimboHtml({ workId: '12', station: 'Aurora DC', model: 'uby' }).includes('data-seg="carimbo"'), 'marcador enquanto a leitura não chega');
S._definir([
  { id: 'v', tipo: 'seguro', descricao: 'Seguro Aurora', garante: 'Seguradora A', coberto: 'UBY', locais: [{ work_id: '12', station: '' }], inicio: '2025-12-10', vence: '2026-12-10' },
  { id: 'g', tipo: 'garantia_equipamento', descricao: 'DC 60 kW', garante: 'Fabricante B', contato: '0800 111 2222', coberto: 'UBY', locais: [{ work_id: '12', station: 'Aurora DC' }], inicio: '2025-01-15', vence: '2027-01-15' },
  { id: 'j', tipo: 'garantia_servico', descricao: 'Instalação Jardins', garante: 'P3', garante_p3: true, coberto: 'cliente', cliente: 'Cond. Jardins', locais: [], inicio: '2025-12-27', vence: '2026-12-27' },
  { id: 'e', tipo: 'seguro', descricao: 'Equipamentos P3', garante: 'Seguradora C', coberto: 'P3', toda_rede: true, locais: [], inicio: '2026-09-03', vence: '2027-09-03' }
]);
const c = S.carimboHtml({ workId: '12', station: 'UBY Recharge - Aurora DC', model: 'uby' });
assert(c.includes('Em garantia até 15/01/2027') && c.includes('Fabricante B') && c.includes('0800 111 2222'));
assert(c.includes('Seguro vencido em 10/12/2026') && c.includes('#/seguros/item/v'));
assert(S.carimboHtml({ workId: '99', station: 'Outro', model: 'uby' }).includes('Sem garantia nem seguro cadastrados'));
const central = S.centralHtml();
assert(central.includes('Seguro Aurora') && central.includes('DC 60 kW') && !central.includes('Instalação Jardins'));
assert(central.includes('Vencidos') && central.includes('até 30 dias') && central.includes('#/seguros/item/g'));
// R1: empresa marcada em cada linha
assert(/<span class="seg-emp">UBY<\/span>[^]*DC 60 kW/.test(central), 'empresa na linha da Central');
const p3 = S.p3BlocoHtml();
assert(p3.includes('Instalação Jardins') && !p3.includes('Seguro Aurora') && p3.includes('Mais 1 item'));
assert.deepStrictEqual(['uby', 'hybrid', 'management_only', 'p3_society', 'third_party_management'].map(S.donoDoModelo), ['UBY', 'UBY', 'P3', 'P3', '']);
assert.strictEqual(S.donoDoModelo(undefined), 'UBY');
assert.strictEqual(S.donoDoModelo(''), 'UBY');
assert.strictEqual(S.donoDoModelo('fora_da_operacao'), '');
// texto de usuário escapado
S._definir([{ id: 'x', tipo: 'garantia_equipamento', descricao: '<b>x</b>', garante: '<i>y</i>', contato: '<u>z</u>', coberto: 'UBY', locais: [{ work_id: '1', station: '' }], inicio: '2026-01-01', vence: '2026-12-25' }]);
const esc = S.carimboHtml({ workId: '1', station: 'A', model: 'uby' }) + S.centralHtml();
assert(!/<(b|i|u)>/.test(esc) && esc.includes('&lt;b&gt;'), 'escapa texto do usuário');
// item futuro: não convida a cadastrar de novo; "renovar" tem link próprio
S._definir([
  { id: 'f1', tipo: 'garantia_equipamento', descricao: 'Futura', garante: 'Fab Z', coberto: 'UBY', locais: [{ work_id: '7', station: '' }], inicio: '2027-02-01', vence: '2028-02-01' },
  { id: 'f2', tipo: 'garantia_equipamento', descricao: 'Mais futura', garante: 'Fab Y', coberto: 'UBY', locais: [{ work_id: '7', station: '' }], inicio: '2027-06-01', vence: '2028-06-01' }
]);
const fut = S.carimboHtml({ workId: '7', station: 'X', model: 'uby' });
assert(fut.includes('Garantia a partir de 01/02/2027 · Fab Z') && fut.includes('#/seguros/item/f1') && !fut.includes('Sem garantia nem seguro'));
S._definir([{ id: 'fs', tipo: 'seguro', descricao: 'Seg', garante: 'Seg Q', coberto: 'UBY', locais: [{ work_id: '7', station: '' }], inicio: '2027-02-01', vence: '2028-02-01' }]);
assert(S.carimboHtml({ workId: '7', station: 'X', model: 'uby' }).includes('Seguro a partir de 01/02/2027 · Seg Q'));
assert(c.includes('href="#/seguros/renovar/v"') && c.includes('>renovar</a>'));
assert(!S.centralHtml().includes('kicker'), 'título da Central só uma vez');
// módulo de regras ausente: nada quebra, tudo vazio
const guarda = globalThis.UBY_SEGUROS_REGRAS;
delete globalThis.UBY_SEGUROS_REGRAS;
assert.strictEqual(S.carimboHtml({ workId: '12', station: 'A', model: 'uby' }), '');
assert.strictEqual(S.centralHtml(), '');
assert.strictEqual(S.p3BlocoHtml(), '');
globalThis.UBY_SEGUROS_REGRAS = guarda;
S._definir([]);
assert(S.centralHtml().includes('Nada vence nos próximos 90 dias.'));
assert.strictEqual(rerenders, 0, 'nunca recarrega a tela inteira');
console.log('seguros_ui: ok');
