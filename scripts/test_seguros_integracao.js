const assert = require('assert');
const fs = require('fs');
const path = require('path');

const ler = f => fs.readFileSync(path.join(__dirname, '../docs/nova', f), 'utf8');
const av = ler('app/views/avisos.js');
assert(av.indexOf('UBY_SEGUROS.centralHtml()') > -1 && av.indexOf('UBY_SEGUROS.centralHtml()') < av.indexOf('receivablesSection(a.receivables'));
assert(ler('app/views/p3.js').includes('UBY_SEGUROS.p3BlocoHtml()'));
for (const f of ['app/views/unidades.js', 'app/views/financeiro.js', 'app/views/parametros.js']) assert(ler(f).includes('UBY_SEGUROS.carimboHtml('), f);
const idx = ler('index.html');
const pos = s => idx.indexOf(s);
assert(pos('app/core/seguros-regras.js') > -1 && pos('app/core/seguros-regras.js') < pos('app/seguros.js') && pos('app/seguros.js') < pos('app/views/seguros.js'));
for (const s of ['avisos.js?v=10', 'p3.js?v=4', 'unidades.js?v=17', 'financeiro.js?v=29', 'parametros.js?v=107']) assert(idx.includes(s), s);
const pa = ler('app/views/parametros.js'); const ci = pa.indexOf('UBY_SEGUROS.carimboHtml('); assert(pa.slice(ci - 700, ci + 200).includes('fora_da_operacao'));
console.log('seguros_integracao: ok');
