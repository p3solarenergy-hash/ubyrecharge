const fs = require('fs');
const path = require('path');

// Arquitetura de carregamento das recargas na Nova plataforma (antes: docs/obra-ev/recargas.html,
// recargas_app.js e supabase_bridge.js). Motor: app/core/nucleo-recargas.js; ponte: app/core/dados.js.
const root = path.resolve(__dirname, '..');
const read = rel => fs.readFileSync(path.join(root, rel), 'utf8');
const novaIndex = read('docs/nova/index.html');
const motor = read('docs/nova/app/core/nucleo-recargas.js');
const motorApi = read('docs/nova/app/motor-api.js');
const bridge = read('docs/nova/app/core/dados.js');
const migration = read('supabase/supabase_recargas_fast_save_20260723.sql');

function assert(condition, message) {
  if (!condition) throw new Error(message);
}

// Corpo exato da função (na Nova, fetchOverviewFromCloud — o carregamento completo sob demanda —
// fica entre ela e ensureAllOverviewSessionsLoaded).
function functionBody(source, signature) {
  const start = source.indexOf(signature);
  if (start < 0) return { start, body: '' };
  let depth = 0;
  for (let i = source.indexOf(') {', start) + 2; i < source.length; i += 1) {
    if (source[i] === '{') depth += 1;
    if (source[i] === '}') depth -= 1;
    if (depth === 0) return { start, body: source.slice(start, i + 1) };
  }
  return { start, body: '' };
}
const { start: refreshStart, body: refreshBody } = functionBody(motor, 'async function refreshGeneralRechargeBases(');

assert(refreshStart > 0 && refreshBody.length > 0, 'Fluxo inicial de recargas nao encontrado.');
assert(
  /loadRechargeSessions\(\{[\s\S]*?from:\s*currentMonthStart/.test(refreshBody),
  'A abertura deve limitar sessoes ao mes atual.'
);
assert(
  !/loadRechargeSessions\(\{\s*limit:\s*(?:1000|OVERVIEW_PAGE_SIZE)\s*\}\)/.test(refreshBody),
  'A abertura nao pode baixar o historico completo.'
);
assert(
  motor.includes('async function ensureAllOverviewSessionsLoaded'),
  'O historico completo deve existir como carregamento sob demanda.'
);
assert(
  /<script src="app\/core\/nucleo-recargas\.js\?v=[^"]+"><\/script>/.test(novaIndex) &&
  novaIndex.length < 180000,
  'O motor da pagina deve ficar em arquivo externo cacheavel.'
);
assert(
  functionBody(motorApi, 'function loadFull(').body.includes('await ensureAllOverviewSessionsLoaded();'),
  'A visao acumulada deve hidratar o historico explicitamente.'
);
assert(
  bridge.includes('.rpc("save_recharge_base_atomic"'),
  'A importacao deve usar uma unica transacao RPC.'
);
assert(
  migration.includes('insert into public.obra_recargas_historico') &&
  migration.includes('replace_recharge_sessions') &&
  migration.includes('on conflict (obra_id) do update'),
  'A gravacao atomica deve preservar historico, normalizar e atualizar a base.'
);

console.log('Recargas performance architecture checks passed.');
