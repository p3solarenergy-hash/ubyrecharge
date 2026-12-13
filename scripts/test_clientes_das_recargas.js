// Cadastro de clientes a partir das recargas importadas (sem o arquivo de clientes da Spott).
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
let store = { rows: [] };
const ctx = {
  CUSTOMER_REGISTRY_LOCAL_KEY: 'k',
  readJson: () => store,
  writeJson: (_, v) => { store = v; },
  normalizeTextForInsight: v => String(v || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase(),
  parseNumber: v => Number(String(v || 0).replace(',', '.')) || 0,
  isExecutedCharge: c => Number(c.energyKWh || 0) > 0
};
vm.createContext(ctx);
['safeText', 'canonicalClientName', 'normalizePhone', 'normalizeHeaderName', 'durToHours', 'formatRechargeDuration',
  'customerRegistryStore', 'customerRegistryIdentityKeys', 'consolidateCustomerRegistryRows', 'customerRegistryRowsFromCharges',
  'mergeCustomerRegistry'].forEach(fn => vm.runInContext(`${extract(fn)}; this.${fn} = ${fn};`, ctx));

const charges = [
  { userName: 'Ana Souza', userEmail: 'ANA@x.com', station: 'Posto A', energyKWh: 10, revenue: 20, duration: '1:00:00' },
  { userName: 'Ana Souza', userEmail: 'ana@x.com', station: 'Posto B', energyKWh: 5, revenue: 10, duration: '0:30:00' },
  { userName: 'Bia Lima', userPhone: '(11) 99999-0000', station: 'Posto A', energyKWh: 8, revenue: 16 },
  { userName: 'Visitante', station: 'Posto A', energyKWh: 3, revenue: 6 },
  { userName: 'caio', userEmail: 'caio@x.com', station: 'Posto C', energyKWh: 0, revenue: 0 }
];

// 1) Agrupa por e-mail/telefone, soma e ignora nome solto sem contato.
const rows = ctx.customerRegistryRowsFromCharges(charges);
assert.strictEqual(rows.length, 3, 'Ana, Bia, Caio (Visitante fica de fora)');
const ana = rows.find(r => r.email === 'ana@x.com');
assert.strictEqual(ana.name, 'Ana Souza');
assert.strictEqual(ana.transactions, 2);
assert.strictEqual(ana.energy, 15);
assert.strictEqual(ana.spent, 30);
assert.strictEqual(ana.chargers, 2);
assert.deepStrictEqual([...ana.locations], ['Posto A', 'Posto B']);
assert.strictEqual(ana.chargeTime, '1h 30min');
assert.strictEqual(rows.find(r => r.name === 'Bia Lima').phone, '11999990000');
assert.strictEqual(rows.find(r => r.email === 'caio@x.com').transactions, 0, 'sem energia não conta recarga');

// 2) Só acrescenta quem não existe; quem já está no cadastro fica como está.
store = { rows: [{ name: 'Ana S.', email: 'ana@x.com', cpf: '123', transactions: 99 }] };
const merged = ctx.mergeCustomerRegistry(rows, 'recargas importadas');
assert.strictEqual(merged.added.length, 2);
assert.strictEqual(merged.retained.length, 1);
assert.strictEqual(store.rows.find(r => r.email === 'ana@x.com').transactions, 99, 'retrato existente preservado');

// 3) Reimportar as mesmas recargas não duplica.
const again = ctx.mergeCustomerRegistry(ctx.customerRegistryRowsFromCharges(charges), 'recargas importadas');
assert.strictEqual(again.added.length, 0);
assert.strictEqual(store.rows.length, 3);

console.log('ok - clientes das recargas');
