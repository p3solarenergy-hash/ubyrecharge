// Função uby-push: só a equipe interna (perfil admin ou engenharia) se inscreve, grava a agenda
// e recebe o resumo diário e o aviso do robô. Roda a função de verdade com Supabase e push simulados.
// Requer Node 22.13+ (tira os tipos do TypeScript sozinho).
(async () => {
const { readFileSync } = require('fs');
const { stripTypeScriptTypes } = require('module');
let src = readFileSync(require('path').join(__dirname, '../supabase/functions/uby-push/index.ts'), 'utf8');
src = src.replace(/^import .*$/mg, '');
src = stripTypeScriptTypes(src, { mode: 'strip' });
src = src.replace('Deno.serve(', 'globalThis.__handler = (');

// ---- banco simulado ----
const H = 3600000;
const agendaInicial = () => ({ id: 1, payload: { bills: [{ name: 'Copel JK', amount: 812.4, dueDate: hoje() }], items: [] }, updated_at: new Date().toISOString(), updated_by: 'u-admin', last_digest_day: null });
const db = {
  profiles: [
    { id: 'u-admin', perfil: 'admin' }, { id: 'u-eng', perfil: 'engenharia' },
    { id: 'u-cot', perfil: 'cotista' }, { id: 'u-area', perfil: 'area' }, { id: 'u-rev', perfil: 'admin' },
  ],
  uby_push_subscriptions: [],
  uby_push_agenda: [],
  uby_robo_alerta: [],
  app_audit_log: [],
};
const tokens = { 'T-admin': 'u-admin', 'T-eng': 'u-eng', 'T-cot': 'u-cot', 'T-area': 'u-area', 'T-rev': 'u-rev', 'T-semperfil': 'u-nada' };
const enviados = [];
globalThis.Deno = { env: { get: k => ({ SUPABASE_URL: 'u', SUPABASE_SERVICE_ROLE_KEY: 'k', VAPID_PUBLIC_KEY: 'pub', VAPID_PRIVATE_KEY: 'priv' })[k] } };
globalThis.webpush = { generateRequestDetails: (s, body) => ({ endpoint: s.endpoint, method: 'POST', headers: {}, body }) };
globalThis.fetch = async (url, o) => { enviados.push({ endpoint: url, msg: JSON.parse(o.body) }); return { status: 201, body: { cancel: async () => {} } }; };

function from(table) {
  if (table === 'uby_cron_keys') return { select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: { chave: 'SEG' } }) }) }) };
  const rows = db[table];
  if (!rows) throw new Error('tabela inesperada: ' + table);
  const filtros = [];
  const match = r => filtros.every(f => f(r));
  const result = () => ({ data: rows.filter(match).map(r => ({ ...r })), error: null });
  const b = {
    select: () => b, order: () => b, limit: () => b, neq: (c, v) => (filtros.push(r => r[c] !== v), b),
    eq: (c, v) => (filtros.push(r => r[c] === v), b),
    in: (c, vs) => (filtros.push(r => vs.includes(r[c])), b),
    maybeSingle: async () => ({ data: rows.filter(match).map(r => ({ ...r }))[0] || null, error: null }),
    then: (ok, ko) => Promise.resolve(result()).then(ok, ko),
    upsert: async (row, opt) => {
      const key = (opt && opt.onConflict) || 'id';
      const i = rows.findIndex(r => r[key] === row[key]);
      if (i >= 0) rows[i] = { ...rows[i], ...row }; else rows.push({ id: row.id ?? 's' + (rows.length + 1), ...row });
      return { error: null };
    },
    update: (patch) => ({ eq: async (c, v) => { rows.forEach(r => { if (r[c] === v) Object.assign(r, patch); }); return { error: null }; } }),
    delete: () => {
      const d = { eq: (c, v) => (filtros.push(r => r[c] === v), d), then: (ok) => { for (let i = rows.length - 1; i >= 0; i--) if (match(rows[i])) rows.splice(i, 1); return Promise.resolve({ error: null }).then(ok); } };
      return d;
    },
  };
  return b;
}
globalThis.createClient = () => ({ from, auth: { getUser: async t => ({ data: { user: tokens[t] ? { id: tokens[t] } : null } }) } });
new Function(src)();

function hoje() { return new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo' }).format(new Date()); }
const chave = (n) => ({ endpoint: `https://push.example/${n}`, keys: { p256dh: 'B'.repeat(87), auth: 'A'.repeat(22) } });
const sessao = async (token, body) => { const r = await globalThis.__handler(new Request('http://x', { method: 'POST', headers: { authorization: 'Bearer ' + token }, body: JSON.stringify(body) })); return { status: r.status, ...(await r.json()) }; };
const cron = async (body) => (await globalThis.__handler(new Request('http://x', { method: 'POST', headers: { 'x-uby-cron': 'SEG' }, body: JSON.stringify(body) }))).json();
const assert = (c, m) => { if (!c) { console.error('FALHOU:', m); process.exitCode = 1; } else console.log('ok -', m); };
const inscritos = () => db.uby_push_subscriptions.map(s => s.user_id).sort().join(',');

// 1) Inscrição
let r = await sessao('T-admin', { action: 'subscribe', subscription: chave('admin'), label: 'Celular' });
assert(r.status === 200 && r.ok && inscritos() === 'u-admin', 'admin se inscreve');
r = await sessao('T-eng', { action: 'subscribe', subscription: chave('eng') });
assert(r.status === 200 && r.ok && inscritos() === 'u-admin,u-eng', 'engenharia se inscreve');
for (const [t, nome] of [['T-cot', 'cotista'], ['T-area', 'área parceira'], ['T-semperfil', 'conta sem perfil']]) {
  r = await sessao(t, { action: 'subscribe', subscription: chave(t) });
  assert(r.status === 403 && !r.ok && inscritos() === 'u-admin,u-eng', `${nome} é recusada na inscrição (403) e nada é gravado`);
}
r = await sessao('T-nenhum', { action: 'subscribe', subscription: chave('x') });
assert(r.status === 401, 'sem sessão continua 401');

// 2) Agenda compartilhada
db.uby_push_agenda.push(agendaInicial());
const antes = JSON.stringify(db.uby_push_agenda[0]);
for (const [t, nome] of [['T-cot', 'cotista'], ['T-area', 'área parceira']]) {
  r = await sessao(t, { action: 'agenda', agenda: { bills: [], items: [] } });
  assert(r.status === 403 && JSON.stringify(db.uby_push_agenda[0]) === antes, `${nome} não altera a agenda (payload, updated_at e updated_by iguais)`);
}
r = await sessao('T-eng', { action: 'agenda', agenda: { bills: [{ name: 'Copel JK', amount: 812.4, dueDate: hoje() }], items: [{ level: 'critico', title: 'Carregador JK parado' }] } });
assert(r.status === 200 && r.bills === 1 && db.uby_push_agenda[0].updated_by === 'u-eng', 'engenharia grava a agenda');

// 3) Teste só para a equipe interna
r = await sessao('T-cot', { action: 'test' });
assert(r.status === 403 && !enviados.length, 'cotista não usa o teste');

// 4) Envios do agendamento: inscrições antigas de cotista/área e perfil revogado ficam de fora
db.uby_push_subscriptions.push(
  { id: 'old-cot', user_id: 'u-cot', endpoint: 'https://push.example/old-cot', p256dh: 'p', auth: 'a' },
  { id: 'old-area', user_id: 'u-area', endpoint: 'https://push.example/old-area', p256dh: 'p', auth: 'a' },
  { id: 'sem-dono', user_id: null, endpoint: 'https://push.example/sem-dono', p256dh: 'p', auth: 'a' },
);
r = await sessao('T-rev', { action: 'subscribe', subscription: chave('rev') });
assert(r.ok, 'admin que depois perde o acesso se inscreve enquanto é admin');
db.profiles.find(p => p.id === 'u-rev').perfil = 'cotista';

r = await cron({ action: 'diario' });
let alvos = enviados.map(e => e.endpoint).sort().join(' ');
assert(r.ok && r.sent === 2 && alvos === 'https://push.example/admin https://push.example/eng', 'resumo diário vai só para admin e engenharia');
assert(!/old-cot|old-area|sem-dono|\/rev/.test(alvos), 'resumo não vai para cotista, área, inscrição sem dono nem perfil revogado');
assert(/Copel JK/.test(enviados[0].msg.body), 'conteúdo do resumo não mudou');

enviados.length = 0;
db.app_audit_log.push({ acao: 'importacao_automatica', entidade_id: 'spott', created_at: new Date(Date.now() - 7 * H).toISOString(), resumo: { ok: true } });
r = await cron({ action: 'robo', force: true });
alvos = enviados.map(e => e.endpoint).sort().join(' ');
assert(r.sent === 2 && alvos === 'https://push.example/admin https://push.example/eng', 'aviso do robô vai só para admin e engenharia');

// 5) Fluxo normal do Eduardo (admin): config, teste e sair
enviados.length = 0;
r = await sessao('T-admin', { action: 'config' });
assert(r.ok && r.publicKey === 'pub', 'admin pega a chave pública');
r = await sessao('T-admin', { action: 'test' });
assert(r.ok && r.sent === 1 && enviados[0].endpoint === 'https://push.example/admin', 'admin recebe o teste no próprio aparelho');
r = await sessao('T-cot', { action: 'unsubscribe', endpoint: 'https://push.example/old-cot' });
assert(r.ok && !db.uby_push_subscriptions.some(s => s.id === 'old-cot'), 'cotista ainda consegue apagar a própria inscrição antiga');
r = await sessao('T-admin', { action: 'unsubscribe', endpoint: 'https://push.example/admin' });
assert(r.ok && !db.uby_push_subscriptions.some(s => s.user_id === 'u-admin'), 'admin desliga as notificações');
})().catch(e => { console.error(e); process.exit(1); });
