// Aviso diário de seguros e garantias (função uby-push, ação "vencimentos"): roda a função de verdade com Supabase, push e relógio simulados.
// Requer Node 22.13+ (tira os tipos do TypeScript sozinho).
(async () => {
const assert = require('assert');
const { readFileSync } = require('fs');
const { stripTypeScriptTypes } = require('module');
let src = readFileSync(require('path').join(__dirname, '../supabase/functions/uby-push/index.ts'), 'utf8');
src = src.replace(/^import .*$/mg, '');
src = stripTypeScriptTypes(src, { mode: 'strip' });
src = src.replace('Deno.serve(', 'globalThis.__handler = (');
// ---- mocks ----
// Um único aparelho inscrito: cada notificação enviada = uma entrada em state.sent.
const state = { today: '2026-12-21', seguros: [], subs: [{ id: 's1', user_id: 'u1', endpoint: 'https://push/x', p256dh: 'a', auth: 'b' }], sent: [] };
globalThis.Deno = { env: { get: k => ({ SUPABASE_URL: 'u', SUPABASE_SERVICE_ROLE_KEY: 'k', VAPID_PUBLIC_KEY: 'pub', VAPID_PRIVATE_KEY: 'priv' })[k] } };
globalThis.webpush = { generateRequestDetails: (s, body) => ({ endpoint: s.endpoint, method: 'POST', headers: {}, body }) };
globalThis.fetch = async (url, o) => { const p = JSON.parse(o.body); state.sent.push({ title: p.title, body: p.body, url: p.url, tag: p.tag }); return { status: 201, body: { cancel: async () => {} } }; };
const RealDTF = Intl.DateTimeFormat;
Intl.DateTimeFormat = function (loc, opt) { const f = new RealDTF(loc, opt); if (opt && opt.timeZone && !opt.hour) return { format: () => state.today }; return f; };
function q(table) {
  const f = { filters: [] };
  const res = () => {
    if (table === 'uby_cron_keys') return { data: { chave: 'SEG' } };
    if (table === 'uby_push_subscriptions') return { data: state.subs };
    if (table === 'profiles') return { data: [{ id: 'u1' }] };
    if (table === 'uby_seguros') return { data: state.seguros.filter(r => f.filters.every(([op, c, v]) => op === 'is' ? r[c] === v : v.includes(r[c]))).map(r => ({ ...r })) };
    return { data: null };
  };
  const b = {
    select: () => b, order: () => b, limit: () => b,
    is: (c, v) => (f.filters.push(['is', c, v]), b), in: (c, v) => (f.filters.push(['in', c, v]), b),
    eq: () => b, maybeSingle: async () => res(), then: (ok) => ok(res()),
    upsert: async () => ({}),
    update: (row) => ({ eq: async (c, v) => { if (table === 'uby_seguros') state.seguros.forEach(s => { if (s[c] === v) Object.assign(s, row); }); return {}; } }),
    delete: () => ({ eq: async () => ({}) }),
  };
  return b;
}
globalThis.createClient = () => ({ from: q });
new Function(src)();
const call = async (b) => (await globalThis.__handler(new Request('http://x', { method: 'POST', headers: { 'x-uby-cron': 'SEG' }, body: JSON.stringify(b) }))).json();
const seg = o => ({ id: o.id, tipo: 'seguro', descricao: 'Seguro Aurora', garante: 'Seguradora A', coberto: 'UBY', vence: '2027-01-20', renovado_por: null, encerrado_em: null, ultimo_marco: null, ultimo_aviso_dia: null, ...o });

state.today = '2026-12-21'; // segunda-feira
state.seguros = [seg({ id: '1', vence: '2027-01-20' })]; // faltam 30
let r = await call({ action: 'vencimentos' });
assert.strictEqual(state.sent.at(-1).title, 'UBY · seguro vence em 30 dias');
assert.strictEqual(state.sent.at(-1).body, 'Seguro Aurora vence em 30 dias (20/01/2027)');
assert.strictEqual(state.sent.at(-1).tag, 'uby-seguros');
assert.strictEqual(state.sent.at(-1).url, './index.html#/seguros');
r = await call({ action: 'vencimentos' });
assert(state.sent.length === 1 && r.motivo === 'nada a avisar hoje', 'segunda rodada no mesmo dia não repete');
state.seguros = [seg({ id: '2', vence: '2026-12-26' })]; // cadastrado faltando 5 dias
await call({ action: 'vencimentos' });
assert(state.sent.length === 2 && state.sent[1].title === 'UBY · seguro vence em 5 dias', 'só o marco de 7, não o de 30');
state.seguros = [seg({ id: '3', vence: '2026-12-21', ultimo_marco: '7' })];
await call({ action: 'vencimentos' }); assert.strictEqual(state.sent.at(-1).title, 'UBY · seguro vence hoje');
state.seguros = [seg({ id: '4', vence: '2026-12-10', ultimo_marco: '0' })];
state.today = '2026-12-22'; await call({ action: 'vencimentos' }); assert.strictEqual(state.sent.length, 3, 'vencido: terça não avisa');
state.today = '2026-12-28'; await call({ action: 'vencimentos' });
assert(state.sent.length === 4 && state.sent[3].body === 'Seguro Aurora venceu há 18 dias, sem renovação');
assert.strictEqual(state.sent[3].title, 'UBY · seguro vencido');
await call({ action: 'vencimentos' }); assert.strictEqual(state.sent.length, 4, 'vencido: uma vez por segunda');
// R11: vencido que nunca recebeu o aviso do dia 0 / vencido sai no dia seguinte, mesmo fora da segunda
const n0 = state.sent.length;
state.today = '2026-12-22'; // terça-feira
state.seguros = [seg({ id: '13', vence: '2026-12-18', ultimo_marco: '7' })];
await call({ action: 'vencimentos' });
assert(state.sent.length === n0 + 1 && state.sent.at(-1).title === 'UBY · seguro vencido', 'vencido perdido avisa na terça');
await call({ action: 'vencimentos' }); assert.strictEqual(state.sent.length, n0 + 1, 'mesmo dia: não repete');
state.today = '2026-12-23'; await call({ action: 'vencimentos' }); assert.strictEqual(state.sent.length, n0 + 1, 'quarta: não repete');
// singular e último dia
state.today = '2026-12-21';
state.seguros = [seg({ id: '14', vence: '2026-12-22' })];
await call({ action: 'vencimentos' });
assert(state.sent.at(-1).title === 'UBY · seguro vence em 1 dia' && state.sent.at(-1).body === 'Seguro Aurora vence em 1 dia (22/12/2026)');
state.seguros = [seg({ id: '15', tipo: 'garantia_equipamento', descricao: 'DC 60 kW', garante: 'Fabricante B', vence: '2026-12-21' })];
await call({ action: 'vencimentos' });
assert(state.sent.at(-1).title === 'UBY · garantia acaba hoje' && state.sent.at(-1).body === 'DC 60 kW: último dia para acionar Fabricante B (vence 21/12/2026)');
state.today = '2026-12-21';
state.seguros = [seg({ id: '5', tipo: 'garantia_equipamento', descricao: 'DC 60 kW', garante: 'Fabricante B', vence: '2027-01-15' }),
                 seg({ id: '6', tipo: 'garantia_servico', descricao: 'Instalação Jardins', garante: 'P3', coberto: 'cliente', vence: '2026-12-27' }),
                 seg({ id: '7', tipo: 'garantia_equipamento', vence: '2026-12-20' }),
                 seg({ id: '8', vence: '2027-01-01', renovado_por: '9' })];
await call({ action: 'vencimentos' });
assert.strictEqual(state.sent.at(-1).title, 'UBY · garantia acaba em 25 dias');
assert.strictEqual(state.sent.at(-1).body, 'DC 60 kW: último mês para acionar Fabricante B (vence 15/01/2027)');
state.seguros = [seg({ id: '10', vence: '2027-01-10' }), seg({ id: '11', descricao: 'Equipamentos', coberto: 'P3', vence: '2026-12-25' })];
const antes = state.sent.length;
r = await call({ action: 'vencimentos', simular: true });
assert(r.simulado && r.mensagem.title === 'UBY · 2 vencimentos' && /Equipamentos \(P3\) vence em 4 dias/.test(r.mensagem.body) && state.seguros.every(s => !s.ultimo_marco), 'simular não envia nem grava');
assert.strictEqual(state.sent.length, antes, 'simular não envia');
await call({ action: 'vencimentos' });
assert(state.seguros.every(s => s.ultimo_aviso_dia === '2026-12-21'), 'os dois marcados');
// sem aparelho: não envia nem marca
state.subs = []; state.seguros = [seg({ id: '12', vence: '2027-01-10' })];
r = await call({ action: 'vencimentos' });
assert(r.motivo === 'nenhum aparelho inscrito' && !state.seguros[0].ultimo_marco, 'sem aparelho: não marca');
console.log('ok - test_push_seguros');
})().catch(e => { console.error(e); process.exit(1); });
