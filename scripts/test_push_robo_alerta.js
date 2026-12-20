// Aviso do robô parado (função uby-push, ação "robo"): roda a função de verdade com Supabase, push e relógio simulados.
// Requer Node 22.13+ (tira os tipos do TypeScript sozinho).
(async () => {
const { readFileSync } = require("fs");
const { stripTypeScriptTypes } = require("module");
let src = readFileSync(require('path').join(__dirname, '../supabase/functions/uby-push/index.ts'), 'utf8');
src = src.replace(/^import .*$/mg, '');
src = stripTypeScriptTypes(src, { mode: 'strip' });
src = src.replace('Deno.serve(', 'globalThis.__handler = (');
// ---- mocks ----
const H = 3600000;
const state = { audit: [], robo: null, subs: [{ id: 's1', user_id: 'u1', endpoint: 'https://push/x', p256dh: 'a', auth: 'b' }], sent: [], hour: 10 };
globalThis.Deno = { env: { get: k => ({ SUPABASE_URL: 'u', SUPABASE_SERVICE_ROLE_KEY: 'k', VAPID_PUBLIC_KEY: 'pub', VAPID_PRIVATE_KEY: 'priv' })[k] } };
globalThis.webpush = { generateRequestDetails: (s, body) => ({ endpoint: s.endpoint, method: 'POST', headers: {}, body }) };
globalThis.fetch = async (url, o) => { state.sent.push(JSON.parse(o.body)); return { status: 201, body: { cancel: async () => {} } }; };
const RealDTF = Intl.DateTimeFormat;
Intl.DateTimeFormat = function (loc, opt) { const f = new RealDTF(loc, opt); if (opt && opt.hour) return { format: () => String(state.hour).padStart(2, '0') }; return f; };
function q(table) {
  const f = { filters: [], table };
  const res = () => {
    if (table === 'uby_cron_keys') return { data: { chave: 'SEG' } };
    if (table === 'uby_robo_alerta') return { data: state.robo };
    if (table === 'uby_push_subscriptions') return { data: state.subs };
    if (table === 'profiles') return { data: [{ id: 'u1' }] };
    if (table === 'app_audit_log') {
      let rows = state.audit.filter(r => f.filters.every(([op, c, v]) => op === 'eq' ? r[c] === v : r[c] !== v));
      rows.sort((a, b) => b.created_at.localeCompare(a.created_at));
      return { data: rows.slice(0, 1) };
    }
    return { data: null };
  };
  const b = {
    select: () => b, order: () => b, limit: () => b, in: () => b,
    eq: (c, v) => (f.filters.push(['eq', c, v]), b), neq: (c, v) => (f.filters.push(['neq', c, v]), b),
    maybeSingle: async () => res(), then: (ok) => ok(res()),
    upsert: async (row) => { if (table === 'uby_robo_alerta') state.robo = row; return {}; },
    update: () => ({ eq: async () => ({}) }), delete: () => ({ eq: async () => ({}) }),
  };
  return b;
}
globalThis.createClient = () => ({ from: q });
new Function(src)();
const call = async (body) => (await globalThis.__handler(new Request('http://x', { method: 'POST', headers: { 'x-uby-cron': 'SEG' }, body: JSON.stringify(body) }))).json();
const ago = h => new Date(Date.now() - h * H).toISOString();
const log = (e, h, ok = true) => state.audit.push({ acao: 'importacao_automatica', entidade_id: e, created_at: ago(h), resumo: { ok } });
const assert = (c, m) => { if (!c) { console.error('FALHOU:', m); process.exitCode = 1; } else console.log('ok -', m); };

log('spott', 1); log('raio', 1);
let r = await call({ action: 'robo' }); assert(r.motivo === 'tudo em dia' && !state.sent.length, 'em dia: não avisa');
state.audit = []; log('spott', 6); log('raio', 1);
r = await call({ action: 'robo', simular: true }); assert(r.simulado && /Spott: nenhuma rodada há 6 h/.test(r.mensagem.body) && !state.sent.length && !state.robo, 'simular: mostra e não envia nem grava');
state.hour = 3; r = await call({ action: 'robo' }); assert(/fora do horário/.test(r.motivo) && !state.sent.length, 'madrugada: espera');
state.hour = 10; r = await call({ action: 'robo' }); assert(state.sent.length === 1 && state.robo.chave === 'Spott:parado', 'parado: avisa uma vez');
r = await call({ action: 'robo' }); assert(state.sent.length === 1 && r.motivo === 'já avisado', 'continua parado: não repete na hora seguinte');
state.robo.enviado_em = ago(25); r = await call({ action: 'robo' }); assert(state.sent.length === 2, 'parado há 1 dia: repete');
log('raio', 0.1, false); r = await call({ action: 'robo' }); assert(state.sent.length === 3 && state.robo.chave === 'Spott:parado|Raio:erro', 'situação mudou (Raio com erro): avisa');
state.audit = []; log('spott', 0.5); log('raio', 0.5);
r = await call({ action: 'robo' }); assert(state.sent.length === 4 && /voltou/.test(state.sent[3].title) && state.robo.chave === 'ok', 'voltou: avisa e zera');
r = await call({ action: 'robo' }); assert(state.sent.length === 4, 'em dia depois de voltar: silêncio');
state.audit = []; log('spott', 1); r = await call({ action: 'robo' }); assert(r.situacao === 'ok', 'sem Raio registrada: só Spott conta');
r = await call({ action: 'xyz' }); assert(r.error === 'Ação desconhecida.', 'ação desconhecida continua recusada');
})().catch(e => { console.error(e); process.exit(1); });
