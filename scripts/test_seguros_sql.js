// Seguros e garantias (supabase/seguros_garantias_20261221.sql) num Postgres 16 temporario.
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const { startPg, pgDisponivel } = require('./pg_local');

if (!pgDisponivel()) {
  if (process.env.SEGUROS_SKIP_PG === '1') {
    console.warn('AVISO: Postgres 16 nao encontrado em /usr/lib/postgresql/16/bin; teste de SQL pulado (SEGUROS_SKIP_PG=1).');
    process.exit(0);
  }
  console.error('ERRO: Postgres 16 nao encontrado em /usr/lib/postgresql/16/bin (use SEGUROS_SKIP_PG=1 para pular).');
  process.exit(1);
}

const ENG = '00000000-0000-0000-0000-0000000000e1';
const COTISTA = '00000000-0000-0000-0000-0000000000c1';

const STUBS = `
set client_min_messages = warning;
create role anon; create role authenticated;
create schema auth;
create function auth.uid() returns uuid language sql stable as $f$ select nullif(current_setting('test.uid', true), '')::uuid $f$;
grant usage on schema auth to anon, authenticated;
grant execute on function auth.uid() to anon, authenticated;
create table public.profiles (id uuid primary key, perfil text);
insert into public.profiles values ('${ENG}', 'engenharia'), ('${COTISTA}', 'cotista');
create schema storage;
create table storage.buckets (id text primary key, name text, public boolean);
create table storage.objects (bucket_id text, name text, owner uuid);
alter table storage.objects enable row level security;
create schema cron;
create table cron.job (jobname text primary key, schedule text, command text);
create function cron.schedule(n text, s text, c text) returns bigint language plpgsql as $f$
begin
  insert into cron.job values (n, s, c) on conflict (jobname) do update set schedule = excluded.schedule, command = excluded.command;
  return 1;
end $f$;
create function cron.unschedule(n text) returns boolean language plpgsql as $f$
begin delete from cron.job where jobname = n; return true; end $f$;
insert into cron.job values ('uby-push-resumo-diario', '0 11 * * *', 'select net.http_post(url:=''x'', body:=''{"action":"diario"}''::jsonb)');
`;

(async () => {
  const pg = await startPg();
  try {
    const q = t => pg.sql(t);
    const comoUsuario = (uid, t) => q(`set role authenticated; set test.uid = '${uid}'; ${t}`);
    const arquivo = fs.readFileSync(path.join(__dirname, '..', 'supabase', 'seguros_garantias_20261221.sql'), 'utf8');
    q(STUBS);
    q(arquivo);
    q(arquivo); // idempotente

    assert.strictEqual(q(`select relrowsecurity from pg_class where relname = 'uby_seguros'`), 't');
    // engenharia grava e le; cotista nao ve nem grava; anon nao tem acesso
    comoUsuario(ENG, `insert into uby_seguros (tipo, descricao, garante, coberto, inicio, vence) values ('seguro','Seguro Aurora','Seguradora A','UBY','2025-12-10','2026-12-10')`);
    assert.strictEqual(comoUsuario(ENG, `select count(*) from uby_seguros`), '1');
    assert.strictEqual(comoUsuario(COTISTA, `select count(*) from uby_seguros`), '0');
    assert.throws(() => comoUsuario(COTISTA, `insert into uby_seguros (tipo, descricao, garante, coberto, inicio, vence) values ('seguro','x','y','UBY','2026-01-01','2027-01-01')`));
    assert.throws(() => q(`set role anon; select count(*) from uby_seguros`));
    // sem delete: encerrar em vez de apagar
    assert.throws(() => comoUsuario(ENG, `delete from uby_seguros`), /permission denied/);
    assert.strictEqual(q(`select has_table_privilege('authenticated', 'public.uby_seguros', 'delete') or has_table_privilege('authenticated', 'public.uby_seguros', 'truncate')`), 'f');
    assert.strictEqual(q(`select count(*) from pg_indexes where tablename = 'uby_seguros' and indexname in ('uby_seguros_substitui_id_idx', 'uby_seguros_renovado_por_idx')`), '2');
    assert.strictEqual(q(`select count(*) from uby_seguros`), '1');
    // atualizado_em muda no update (sentinela gravada com o gatilho desligado)
    q(`alter table uby_seguros disable trigger uby_seguros_atualizado; update uby_seguros set atualizado_em = '2020-01-01'; alter table uby_seguros enable trigger uby_seguros_atualizado`);
    assert.strictEqual(q(`select atualizado_em < '2021-01-01' from uby_seguros`), 't');
    comoUsuario(ENG, `update uby_seguros set observacao = 'ok'`);
    assert.strictEqual(q(`select atualizado_em > '2021-01-01' from uby_seguros`), 't');
    // regras da tabela
    assert.throws(() => q(`insert into uby_seguros (tipo, descricao, garante, coberto, inicio, vence) values ('seguro','x','y','UBY','2026-02-01','2026-01-01')`));
    assert.throws(() => q(`insert into uby_seguros (tipo, descricao, garante, coberto, inicio, vence) values ('garantia_servico','x','P3','cliente','2026-01-01','2027-01-01')`));
    assert.throws(() => q(`insert into uby_seguros (tipo, descricao, garante, coberto, inicio, vence) values ('outro','x','y','UBY','2026-01-01','2027-01-01')`));
    assert.throws(() => q(`insert into uby_seguros (tipo, descricao, garante, coberto, inicio, vence, locais) values ('seguro','x','y','UBY','2026-01-01','2027-01-01','{}')`));
    // renovar: cria o novo ligado ao antigo, marca o antigo, nao renova duas vezes
    const novo = comoUsuario(ENG, `select uby_seguro_renovar((select id from uby_seguros where descricao='Seguro Aurora'), '{"inicio":"2026-12-10","vence":"2027-12-10","numero":"0045-2026"}')`);
    assert.strictEqual(q(`select renovado_por::text from uby_seguros where descricao='Seguro Aurora' and substitui_id is null`), novo);
    assert.strictEqual(q(`select tipo || '|' || garante || '|' || coberto || '|' || numero from uby_seguros where id = '${novo}'`), 'seguro|Seguradora A|UBY|0045-2026');
    assert.strictEqual(q(`select (substitui_id is not null and renovado_por is null and ultimo_marco is null and encerrado_em is null)::text from uby_seguros where id = '${novo}'`), 'true');
    assert.throws(() => comoUsuario(ENG, `select uby_seguro_renovar((select id from uby_seguros where substitui_id is null and descricao='Seguro Aurora'), '{"inicio":"2026-12-10","vence":"2027-12-10"}')`));
    // cotista nao renova (RLS vale)
    assert.throws(() => comoUsuario(COTISTA, `select uby_seguro_renovar('${novo}', '{"inicio":"2027-12-10","vence":"2028-12-10"}')`));
    // encerrado nao renova
    q(`update uby_seguros set encerrado_em = now() where id = '${novo}'`);
    assert.throws(() => comoUsuario(ENG, `select uby_seguro_renovar('${novo}', '{"inicio":"2027-12-10","vence":"2028-12-10"}')`));
    // anexos e agendamento
    assert.strictEqual(q(`select public::text from storage.buckets where id = 'uby-seguros'`), 'false');
    assert.strictEqual(q(`select count(*) from pg_policies where schemaname = 'storage' and tablename = 'objects' and coalesce(qual, '') || coalesce(with_check, '') like '%uby-seguros%'`), '3');
    assert.strictEqual(q(`select schedule from cron.job where jobname = 'uby-push-seguros'`), '5 11 * * *');
    assert(q(`select command from cron.job where jobname = 'uby-push-seguros'`).includes('{"action":"vencimentos"}'));
    assert.strictEqual(q(`select count(*) from cron.job`), '2');
    assert(!q(`select command from cron.job where jobname = 'uby-push-seguros'`).includes('diario'));
    // comando diario com outra formatacao: nao agenda (senao mandaria o resumo diario duas vezes)
    const cmdOk = q(`select command from cron.job where jobname = 'uby-push-resumo-diario'`);
    q(`delete from cron.job where jobname = 'uby-push-seguros'; update cron.job set command = replace(command, '{"action":"diario"}', '{"action": "diario"}') where jobname = 'uby-push-resumo-diario'`);
    q(arquivo);
    assert.strictEqual(q(`select count(*) from cron.job where jobname = 'uby-push-seguros'`), '0');
    q(`update cron.job set command = '${cmdOk.replace(/'/g, "''")}' where jobname = 'uby-push-resumo-diario'`);
    q(arquivo);
    assert.strictEqual(q(`select count(*) from cron.job where jobname = 'uby-push-seguros'`), '1');
    // helper fechado para anon
    assert.strictEqual(q(`select has_function_privilege('anon', 'private.uby_equipe_interna()', 'execute')`), 'f');
    assert.strictEqual(q(`select has_function_privilege('authenticated', 'private.uby_equipe_interna()', 'execute')`), 't');

    console.log('seguros_sql: ok');
  } finally {
    pg.stop();
  }
})().catch(e => { console.error(e); process.exit(1); });
