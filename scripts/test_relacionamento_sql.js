// Rotina diaria de relacionamento (supabase/relacionamento_ativo_20261215.sql) num Postgres 16 temporario.
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const { startPg, pgDisponivel } = require('./pg_local');
require('../docs/nova/app/analytics-core.js');
const core = globalThis.UBY_ANALYTICS_CORE;

if (!pgDisponivel()) {
  if (process.env.RELAC_SKIP_PG === '1') {
    console.warn('AVISO: Postgres 16 nao encontrado em /usr/lib/postgresql/16/bin; teste de SQL pulado (RELAC_SKIP_PG=1).');
    process.exit(0);
  }
  console.error('ERRO: Postgres 16 nao encontrado em /usr/lib/postgresql/16/bin (use RELAC_SKIP_PG=1 para pular).');
  process.exit(1);
}

const STUBS = `
create role anon; create role authenticated;
create table recharge_sessions (session_key text, station_name text, source_station text, started_at timestamptz, energy_kwh numeric,
  revenue numeric, duration_seconds numeric, user_email text, user_phone text, user_name text);
create table recharge_customers (customer_key text primary key, name text, email text, phone text);
create table app_audit_log (id bigserial primary key, modulo text, entidade_tipo text, entidade_id text, acao text, resumo jsonb, created_at timestamptz default now());
create table wa_disparos (id bigserial primary key, campanha text, ordem int, nome text, primeiro_nome text, telefone text, status text default 'pendente' check (status = any (array['pendente','processando','enviado','erro','pulado'])),
  zapi_message_id text, erro text, enviado_em timestamptz, created_at timestamptz default now(), entregue_em timestamptz, lido_em timestamptz,
  clicou_em timestamptz, link_code text, unique (campanha, telefone));
create table wa_config (id int primary key, campanha text, ativo bool, limite_dia int, hora_inicio int, hora_fim int, intervalo_min_seg int,
  intervalo_extra_seg int, erros_seguidos int, mensagem text, updated_at timestamptz, webhook_key text, imagem_url text);
insert into wa_config (id, ativo) values (1, false);
create table wa_campanhas (campanha text primary key, titulo text, mensagem text, imagem_url text, publico jsonb, criada_em timestamptz default now(), criada_por text);
create table wa_optout (chave text primary key, telefone text, criado_em timestamptz);
create table wa_respostas (id bigserial primary key, telefone text, nome text, texto text, pediu_sair bool, recebido_em timestamptz default now(), de_nos bool);
create function wa_chave_tel(t text) returns text language sql immutable as $f$
  select substring(regexp_replace(t, '\\D', '', 'g') from 3 for 2) || right(regexp_replace(t, '\\D', '', 'g'), 8) $f$;
create function wa_pegar_proximo(p_campanha text) returns setof wa_disparos language sql security definer set search_path = public as $f$
  update public.wa_disparos d set status = 'processando' where d.id = (select w.id from public.wa_disparos w where w.campanha = p_campanha and w.status = 'pendente' and not exists (select 1 from public.wa_optout o where o.chave = public.wa_chave_tel(w.telefone)) order by w.ordem limit 1 for update skip locked) returning d.* $f$;
`;

(async () => {
  const pg = await startPg();
  try {
    pg.sql(STUBS);
    pg.sql(fs.readFileSync(path.join(__dirname, '..', 'supabase', 'relacionamento_ativo_20261215.sql'), 'utf8'));
    // O arquivo precisa poder rodar de novo sem erro (migracao idempotente).
    pg.sql(fs.readFileSync(path.join(__dirname, '..', 'supabase', 'relacionamento_ativo_20261215.sql'), 'utf8'));
    // Boas-vindas com interruptor proprio (tambem idempotente).
    pg.sql(fs.readFileSync(path.join(__dirname, '..', 'supabase', 'boasvindas_sempre_ativas_20261229.sql'), 'utf8'));
    pg.sql(fs.readFileSync(path.join(__dirname, '..', 'supabase', 'boasvindas_sempre_ativas_20261229.sql'), 'utf8'));
    pg.sql(fs.readFileSync(path.join(__dirname, '..', 'supabase', 'relacionamento_local_sem_raio_20261229.sql'), 'utf8'));

    const P = '2026-12-15';
    const q = t => pg.sql(t);
    const num = t => Number(q(t));
    const run = d => JSON.parse(q(`select public.relacionamento_rodar_dia('${d}')`));
    const reset = () => q(`truncate recharge_sessions, recharge_customers, app_audit_log, wa_disparos, wa_optout, wa_respostas, cliente_relacionamento restart identity`);
    const esc = s => String(s).replace(/'/g, "''");
    const dia = (base, n) => `(date '${base}' - ${n})`;
    // sessao valida, n dias antes de base (12h de Brasilia)
    const sess = (o, ago, base = P) => q(`insert into recharge_sessions (session_key, station_name, source_station, started_at, energy_kwh, revenue, duration_seconds, user_email, user_phone, user_name)
      values ('${Math.random()}', '${esc(o.est || 'Posto A')}', ${o.src ? `'${esc(o.src)}'` : 'null'}, (${dia(base, ago)} + time '12:00') at time zone 'America/Sao_Paulo',
        ${o.kwh ?? 10}, ${o.rev ?? 20}, ${o.dur ?? 1800}, ${o.email ? `'${esc(o.email)}'` : 'null'}, ${o.phone ? `'${esc(o.phone)}'` : 'null'}, ${o.nome ? `'${esc(o.nome)}'` : 'null'})`);
    const ancora = base => { sess({ email: 'ancora@x.com', nome: 'Ancora' }, 6, base); sess({ email: 'ancora@x.com', nome: 'Ancora' }, 1, base); };
    const contagem = sql => num(`select count(*) from ${sql}`);

    // 0) esquema: tabela, colunas, RLS sem policy, textos aprovados.
    assert.strictEqual(q(`select relrowsecurity from pg_class where relname = 'cliente_relacionamento'`), 't');
    assert.strictEqual(contagem(`pg_policies where tablename = 'cliente_relacionamento'`), 0);
    assert.strictEqual(q(`select auto_ativo::text || '/' || auto_limite_dia from wa_config where id = 1`), 'false/20');
    assert.strictEqual(contagem(`information_schema.columns where table_name = 'wa_disparos' and column_name = 'local'`), 1);
    const spec = fs.readFileSync(path.join(__dirname, '..', 'docs', 'superpowers', 'specs', '2026-12-14-relacionamento-ativo-clientes-design.md'), 'utf8');
    const sec4 = spec.slice(spec.indexOf('### 4.'), spec.indexOf('### 5.'));
    for (const nome of ['auto-boasvindas', 'auto-esfriando', 'auto-risco', 'auto-perdido']) {
      const i = sec4.indexOf(`**${nome}**`);
      assert(i >= 0, nome);
      const bloco = [];
      for (const l of sec4.slice(i).split('\n').slice(1)) {
        if (l.startsWith('>')) bloco.push(l.replace(/^> ?/, '')); else if (bloco.length) break;
      }
      const esperado = bloco.join('\n');
      const real = q(`select mensagem from wa_campanhas where campanha = '${nome}'`);
      assert.strictEqual(real, esperado, `texto de ${nome}`);
      assert(real.includes('SAIR'), `${nome} contem SAIR`);
    }
    assert.strictEqual(contagem(`wa_campanhas where campanha like 'auto-%'`), 4);
    // Os cenarios abaixo esperam a fila automatica ligada; o 10 testa o interruptor desligado.
    const auto = on => q(`update wa_config set auto_ativo = ${on} where id = 1`);
    auto(true);

    // 1) paridade com statusFor (UBY_ANALYTICS_CORE).
    const casos = [];
    for (const d of [0, 5, 7, 8, 10, 11, 30, 31, 60, 61, 90, 91]) for (const g of [null, 0, 1, 2, 4, 10, 40]) for (const n of [1, 2, 3, 8]) casos.push([d, g, n]);
    const valores = casos.map(([d, g, n]) => `(${d}, ${g === null ? 'null::numeric' : g}, ${n})`).join(',');
    const sqlStatus = q(`select d || ',' || coalesce(g::text, 'null') || ',' || n || ',' || public.relacionamento_status(d, g, n) from (values ${valores}) v(d, g, n)`).split('\n');
    assert.strictEqual(sqlStatus.length, casos.length);
    sqlStatus.forEach((linha, i) => {
      const [d, g, n] = casos[i];
      assert.strictEqual(linha.split(',')[3], core.statusFor(d, g, n), `status dias=${d} intervalo=${g} ndias=${n}`);
    });

    // 2) linha de base: nada na fila; segunda rodada nao repete.
    reset();
    sess({ email: 'ana@x.com', nome: 'Ana' }, 20); sess({ email: 'ana@x.com', nome: 'Ana' }, 10);
    sess({ email: 'esf@x.com', nome: 'Esf' }, 50);
    sess({ email: 'ancora@x.com', nome: 'Ancora' }, 1);
    let r = run(P);
    assert.strictEqual(r.linha_base, true);
    assert.strictEqual(r.dados_atrasados, false);
    assert.strictEqual(contagem('wa_disparos'), 0);
    assert.strictEqual(contagem(`cliente_relacionamento where etapa = 'linha_base'`), 3);
    assert.strictEqual(q(`select motivo from cliente_relacionamento where customer_key = 'email:esf@x.com'`), 'esfriando');
    r = run(P);
    assert.strictEqual(r.linha_base, false);
    assert.strictEqual(contagem('wa_disparos'), 0);
    assert.strictEqual(contagem('cliente_relacionamento'), 3, 'quem ja esfriava na base nao dispara depois');

    // 3) boas-vindas, trava de identidade, expiracao, idempotencia.
    const B = '2026-12-10'; // data da linha de base; ha dados novos depois dela
    reset();
    sess({ email: 'velho@x.com', phone: '(43) 99999-0001', nome: 'Velho' }, 30, B); sess({ email: 'velho@x.com', phone: '(43) 99999-0001', nome: 'Velho' }, 20, B);
    ancora(B);
    q(`insert into recharge_customers values ('maria@x.com', 'MARIA souza', 'maria@x.com', '43988887777')`);
    assert.strictEqual(run(B).linha_base, true);
    sess({ email: 'maria@x.com', nome: 'MARIA souza', est: 'Posto Velho', src: 'Posto Novo' }, 1);
    sess({ email: 'maria@x.com', nome: 'MARIA souza', est: 'Outro' }, 1);
    sess({ email: 'maria@x.com', nome: 'MARIA souza', est: 'Posto Velho', src: 'Posto Novo' }, 1);
    sess({ email: 'novoemail@x.com', phone: '43 99999-0001', nome: 'Pedro' }, 1);          // telefone do cliente antigo
    sess({ email: 'sem@x.com', nome: 'Sem Celular' }, 2);                                   // sem telefone nenhum
    sess({ email: 'sair@x.com', phone: '43977776666', nome: 'Quer Sair' }, 1);
    q(`insert into wa_optout values (wa_chave_tel('5543977776666'), '5543977776666', now())`);
    q(`insert into wa_disparos (campanha, ordem, nome, telefone, status, created_at) values ('auto-boasvindas@2026-12-07', 1, 'Velho2', '5543900000000', 'pendente', (${dia(P, 8)} + time '12:00') at time zone 'America/Sao_Paulo')`);
    q(`insert into wa_disparos (campanha, ordem, nome, telefone, status, created_at) values ('auto-boasvindas@2026-12-09', 1, 'Novo2', '5543900000001', 'pendente', (${dia(P, 6)} + time '12:00') at time zone 'America/Sao_Paulo')`);
    r = run(P);
    assert.strictEqual(r.linha_base, false);
    assert.strictEqual(r.boas_vindas, 1);
    assert.strictEqual(r.barrados, 2);
    assert.strictEqual(r.expirados, 1);
    assert.strictEqual(q(`select status || '/' || erro from wa_disparos where campanha = 'auto-boasvindas@2026-12-07'`), 'pulado/boas-vindas expirada (7 dias)');
    assert.strictEqual(q(`select status from wa_disparos where campanha = 'auto-boasvindas@2026-12-09'`), 'pendente');
    assert.strictEqual(q(`select count(*) || '|' || max(primeiro_nome) || '|' || max(local) || '|' || max(telefone) from wa_disparos where campanha = 'auto-boasvindas@${P}'`), '1|Maria|Posto Novo|5543988887777');
    assert.strictEqual(num(`select length(link_code) from wa_disparos where campanha = 'auto-boasvindas@${P}'`), 8);
    assert.strictEqual(q(`select estado from cliente_relacionamento where etapa = 'boas_vindas' and customer_key = 'email:maria@x.com'`), 'registrado');
    assert.strictEqual(q(`select disparo_id is not null from cliente_relacionamento where etapa = 'boas_vindas' and customer_key = 'email:maria@x.com'`), 't');
    assert.strictEqual(q(`select estado || '/' || motivo from cliente_relacionamento where etapa = 'boas_vindas' and customer_key = 'email:novoemail@x.com'`), 'barrado/cliente antigo');
    assert.strictEqual(contagem(`cliente_relacionamento where customer_key = 'email:sem@x.com'`), 0, 'sem celular: espera o cadastro, sem gravar');
    assert.strictEqual(q(`select estado || '/' || motivo from cliente_relacionamento where etapa = 'boas_vindas' and customer_key = 'email:sair@x.com'`), 'barrado/pediu SAIR');
    assert.strictEqual(contagem(`wa_disparos where campanha like 'auto-boasvindas@2026-12-15' and telefone <> '5543988887777'`), 0, 'so a Maria entra na fila');
    // idempotente
    const antes = [contagem('wa_disparos'), contagem('cliente_relacionamento')];
    run(P); run(P);
    assert.deepStrictEqual([contagem('wa_disparos'), contagem('cliente_relacionamento')], antes);
    assert.strictEqual(run(P).boas_vindas, 0);
    // o celular entrou no cadastro: recebe na rodada seguinte.
    q(`insert into recharge_customers values ('sem@x.com', 'Sem Celular', 'sem@x.com', '43988886666')`);
    assert.strictEqual(run('2026-12-16').boas_vindas, 1);
    assert.strictEqual(q(`select campanha from wa_disparos where telefone = '5543988886666'`), 'auto-boasvindas@2026-12-16');

    // 4) esfriando (envio e barrado por contato recente), risco/perdido (aguardando).
    reset();
    sess({ email: 'ancora@x.com', nome: 'Ancora' }, 30); sess({ email: 'ancora@x.com', nome: 'Ancora' }, 1);   // ativa na base e hoje
    const quatro = (email, phone) => [21, 17, 13, 9].forEach(a => sess({ email, phone, nome: email.split('@')[0] }, a, P));
    quatro('c1@x.com', '43955550001'); quatro('c2@x.com', '43955550002');
    sess({ email: 'ri@x.com', nome: 'Ri', phone: '43955550003' }, 62);
    sess({ email: 'pe@x.com', nome: 'Pe', phone: '43955550004' }, 92);
    q(`insert into wa_respostas (telefone, nome, texto, de_nos, recebido_em) values ('5543955550002', 'c2', 'oi', true, (${dia(P, 5)} + time '12:00') at time zone 'America/Sao_Paulo')`);
    assert.strictEqual(run(P.replace('15', '05')).linha_base, true);   // base em 05/12: c1 e c2 ainda ativos
    r = run(P);
    assert.strictEqual(r.linha_base, false);
    assert.strictEqual(r.esfriando, 1);
    assert.strictEqual(r.barrados, 1);
    assert.strictEqual(contagem(`wa_disparos where campanha = 'auto-esfriando@${P}'`), 1);
    assert.strictEqual(q(`select telefone from wa_disparos where campanha = 'auto-esfriando@${P}'`), '5543955550001');
    assert.strictEqual(q(`select estado || '/' || motivo from cliente_relacionamento where etapa = 'esfriando' and customer_key = 'email:c2@x.com'`), 'barrado/contato < 14 dias');
    assert.strictEqual(q(`select disparo_id is not null from cliente_relacionamento where etapa = 'esfriando' and customer_key = 'email:c1@x.com'`), 't');
    assert.strictEqual(q(`select dias_sem || '/' || intervalo from cliente_relacionamento where etapa = 'esfriando' and customer_key = 'email:c1@x.com'`), '9/4');
    assert.strictEqual(q(`select estado from cliente_relacionamento where etapa = 'risco' and customer_key = 'email:ri@x.com'`), 'aguardando');
    assert.strictEqual(q(`select estado from cliente_relacionamento where etapa = 'perdido' and customer_key = 'email:pe@x.com'`), 'aguardando');
    assert.strictEqual(contagem(`wa_disparos where campanha not like 'auto-esfriando%'`), 0, 'risco e perdido nao enfileiram');
    const a2 = [contagem('wa_disparos'), contagem('cliente_relacionamento')];
    run(P); assert.deepStrictEqual([contagem('wa_disparos'), contagem('cliente_relacionamento')], a2);
    // c1 recarrega: o esfriando pendente e cancelado na proxima rodada
    sess({ email: 'c1@x.com', phone: '43955550001', nome: 'c1' }, 0);
    r = run('2026-12-16');
    assert.strictEqual(r.voltou, 1);
    assert.strictEqual(q(`select status || '/' || erro from wa_disparos where telefone = '5543955550001'`), 'pulado/cliente voltou a carregar');

    // 5) voltou e nova piora: novo envio em outra campanha diaria.
    reset();
    const BV = '2026-12-10', PV = '2026-12-15', PV2 = '2027-01-25';
    ancora(BV);
    sess({ email: 'v@x.com', nome: 'Vera', phone: '43955550009' }, 36, PV);        // 31 dias sem recarga em BV: esfriando na base
    assert.strictEqual(run(BV).linha_base, true);
    assert.strictEqual(q(`select motivo from cliente_relacionamento where customer_key = 'email:v@x.com'`), 'esfriando');
    sess({ email: 'v@x.com', nome: 'Vera', phone: '43955550009' }, 2, PV);        // voltou a carregar
    r = run(PV);
    assert.strictEqual(r.voltou, 1);
    assert.strictEqual(r.esfriando, 0);
    assert.strictEqual(contagem('wa_disparos'), 0);
    assert.strictEqual(contagem(`cliente_relacionamento where etapa = 'voltou' and customer_key = 'email:v@x.com'`), 1);
    assert.strictEqual(run(PV).voltou, 0);
    ancora(PV2);                                                                    // base atualizada perto de PV2
    r = run(PV2);
    assert.strictEqual(r.esfriando, 1, 'cliente que voltou e piorou de novo recebe de novo');
    assert.strictEqual(q(`select campanha from wa_disparos where telefone = '5543955550009'`), `auto-esfriando@${PV2}`);

    // 6) dados atrasados: a recarga mais recente tem mais de 2 dias.
    reset();
    sess({ email: 'ancora@x.com', nome: 'Ancora' }, 3); sess({ email: 'ana@x.com', nome: 'Ana' }, 40);
    r = run(P);
    assert.strictEqual(r.dados_atrasados, true);
    assert.strictEqual(r.linha_base, false);
    assert.strictEqual(contagem('cliente_relacionamento'), 0);
    assert.strictEqual(contagem('wa_disparos'), 0);
    assert.strictEqual(contagem(`app_audit_log where acao = 'relacionamento_diario' and modulo = 'clientes'`), 1);

    // 7) aprovar / descartar (risco e perdido), com quem voltou entre a rodada e a aprovacao.
    reset();
    const HJ = q(`select (now() at time zone 'America/Sao_Paulo')::date`);
    ancora(HJ);
    const risco = (email, phone, nome) => { sess({ email, phone, nome }, 62, HJ); };
    risco('r1@x.com', '43955551001', 'Rita um'); risco('r2@x.com', '43955551002', 'Rui dois');
    risco('r3@x.com', '43955551003', 'Rosa tres'); risco('r4@x.com', '43955551004', 'Rex quatro');
    sess({ email: 'p1@x.com', phone: '43955551005', nome: 'Paulo' }, 92, HJ);
    const seed = (d, ids) => ids.forEach(e => q(`insert into cliente_relacionamento (customer_key, chave_tel, etapa, estado, dias_sem, intervalo)
      select customer_key, chave_tel, '${d[e]}', 'aguardando', dias_sem, intervalo from relacionamento_perfis('${HJ}') where customer_key = 'email:${e}@x.com'`));
    // cria as linhas 'aguardando' como a rotina criaria
    seed({ r1: 'risco', r2: 'risco', r3: 'risco', r4: 'risco', p1: 'perdido' }, ['r1', 'r2', 'r3', 'r4', 'p1']);
    const idDe = e => q(`select id from cliente_relacionamento where customer_key = 'email:${e}@x.com' and estado = 'aguardando'`);
    q(`insert into cliente_relacionamento (customer_key, etapa, estado) values ('email:r2@x.com', 'voltou', 'registrado')`);   // r2 voltou depois da rodada
    q(`insert into wa_respostas (telefone, nome, texto, de_nos, recebido_em) values ('5543955551003', 'r3', 'oi', true, now() - interval '3 days')`);   // r3 contato < 14 dias
    const lista = ids => `array[${ids.map(idDe).join(',')}]::bigint[]`;
    let ap = JSON.parse(q(`select public.relacionamento_aprovar(${lista(['r1', 'r2'])}, 'dono')`));
    assert.deepStrictEqual(ap, { enviados: 1, pulados: 1 });
    assert.strictEqual(q(`select estado || '/' || decidido_por || '/' || (disparo_id is not null) from cliente_relacionamento where customer_key = 'email:r1@x.com' and etapa = 'risco'`), 'aprovado/dono/true');
    assert.strictEqual(q(`select estado || '/' || motivo from cliente_relacionamento where customer_key = 'email:r2@x.com' and etapa = 'risco'`), 'barrado/voltou a carregar');
    assert.strictEqual(q(`select campanha || '/' || telefone from wa_disparos where telefone = '5543955551001'`), `auto-risco@${HJ}/5543955551001`);
    // outros motivos e perdido; reaprovar linha ja decidida nao faz nada
    ap = JSON.parse(q(`select public.relacionamento_aprovar(${lista(['r3', 'p1'])} || array[(select id from cliente_relacionamento where customer_key = 'email:r1@x.com' and etapa = 'risco')], 'dono')`));
    assert.deepStrictEqual(ap, { enviados: 1, pulados: 1 });
    assert.strictEqual(q(`select motivo from cliente_relacionamento where customer_key = 'email:r3@x.com' and etapa = 'risco'`), 'contato < 14 dias');
    assert.strictEqual(q(`select campanha from wa_disparos where telefone = '5543955551005'`), `auto-perdido@${HJ}`);
    assert.strictEqual(contagem(`wa_disparos where campanha like 'auto-%'`), 2);
    // descartar
    assert.strictEqual(num(`select public.relacionamento_descartar(${lista(['r4'])}, 'dono')`), 1);
    assert.strictEqual(q(`select estado || '/' || decidido_por from cliente_relacionamento where customer_key = 'email:r4@x.com' and etapa = 'risco'`), 'descartado/dono');
    assert.strictEqual(num(`select public.relacionamento_descartar(array[${idDe('r4') || 0}]::bigint[], 'dono')`), 0);

    // voltou a carregar de verdade: sessao nova de hoje, ainda sem linha 'voltou' (rotina diaria nao rodou)
    risco('r5@x.com', '43955551006', 'Rafa cinco'); seed({ r5: 'risco' }, ['r5']);
    sess({ email: 'r5@x.com', phone: '43955551006', nome: 'Rafa cinco' }, 0, HJ);
    assert.strictEqual(contagem(`cliente_relacionamento where customer_key = 'email:r5@x.com' and etapa = 'voltou'`), 0);
    const antesAp = contagem(`wa_disparos`);
    assert.deepStrictEqual(JSON.parse(q(`select public.relacionamento_aprovar(${lista(['r5'])}, 'dono')`)), { enviados: 0, pulados: 1 });
    assert.strictEqual(q(`select estado || '/' || motivo || '/' || (disparo_id is null) from cliente_relacionamento where customer_key = 'email:r5@x.com' and etapa = 'risco'`), 'barrado/voltou a carregar/true');
    assert.strictEqual(contagem(`wa_disparos`), antesAp);
    // cliente sem perfil/telefone: barrado 'sem celular', nada enfileirado
    q(`insert into cliente_relacionamento (customer_key, chave_tel, etapa, estado) values ('email:fantasma@x.com', '4355551007', 'risco', 'aguardando')`);
    assert.deepStrictEqual(JSON.parse(q(`select public.relacionamento_aprovar(array[(select id from cliente_relacionamento where customer_key = 'email:fantasma@x.com')], 'dono')`)), { enviados: 0, pulados: 1 });
    assert.strictEqual(q(`select estado || '/' || motivo from cliente_relacionamento where customer_key = 'email:fantasma@x.com'`), 'barrado/sem celular');
    assert.strictEqual(contagem(`wa_disparos`), antesAp);

    // 8) wa_pegar_proximo_auto: mais antiga primeiro, ignora opt-out, nao toca a campanha manual.
    q(`truncate wa_disparos, wa_optout restart identity cascade`);
    const dsp = (c, o, tel, ago) => q(`insert into wa_disparos (campanha, ordem, nome, telefone, created_at) values ('${c}', ${o}, 'x', '${tel}', now() - interval '${ago} hours')`);
    dsp('manual', 1, '5543911110001', 9);
    dsp('auto-esfriando@2026-12-15', 1, '5543911110002', 5);   // opt-out
    dsp('auto-risco@2026-12-15', 1, '5543911110003', 3);
    dsp('auto-boasvindas@2026-12-15', 1, '5543911110004', 4);  // a mais antiga valida
    q(`insert into wa_optout values (wa_chave_tel('5543911110002'), '5543911110002', now())`);
    assert.strictEqual(q(`select telefone || '/' || status from wa_pegar_proximo_auto()`), '5543911110004/processando');
    assert.strictEqual(q(`select telefone from wa_pegar_proximo_auto()`), '5543911110003');
    assert.strictEqual(q(`select count(*) from wa_pegar_proximo_auto()`), '0');
    assert.strictEqual(q(`select status from wa_disparos where campanha = 'manual'`), 'pendente');
    assert.strictEqual(q(`select status from wa_disparos where telefone = '5543911110002'`), 'pendente');
    assert.strictEqual(q(`select telefone from wa_pegar_proximo('manual')`), '5543911110001');

    // 10) interruptor desligado: esfriando fica barrado e so as boas-vindas saem.
    reset(); auto(false);
    sess({ email: 'ancora@x.com', nome: 'Ancora' }, 30); sess({ email: 'ancora@x.com', nome: 'Ancora' }, 1);
    [21, 17, 13, 9].forEach(a => sess({ email: 'd1@x.com', phone: '43955560001', nome: 'Dani' }, a));
    assert.strictEqual(run('2026-12-05').linha_base, true);
    sess({ email: 'nv@x.com', phone: '43955560002', nome: 'Nina' }, 1);          // 1a recarga em 14/12
    sess({ email: 'n9@x.com', phone: '43955560003', nome: 'Nove' }, 9);          // 1a recarga em 06/12
    r = run(P);
    assert.strictEqual(r.esfriando, 0);
    assert.strictEqual(r.boas_vindas, 1);
    assert.strictEqual(r.barrados, 1);
    assert.strictEqual(q(`select campanha || '/' || telefone from wa_disparos`), `auto-boasvindas@${P}/5543955560002`, 'desligado: so boas-vindas na fila');
    assert.strictEqual(q(`select estado || '/' || motivo || '/' || (disparo_id is null) from cliente_relacionamento where etapa = 'esfriando' and customer_key = 'email:d1@x.com'`), 'barrado/automático desligado/true');
    assert.strictEqual(contagem(`cliente_relacionamento where customer_key = 'email:n9@x.com'`), 0, 'estreou ha mais de 7 dias');
    dsp('auto-risco@2026-12-01', 1, '5543955569999', 99);                          // mais antiga, mas parada
    assert.strictEqual(q(`select telefone from wa_pegar_proximo_auto()`), '5543955560002');
    assert.strictEqual(q(`select count(*) from wa_pegar_proximo_auto()`), '0');
    auto(true);
    assert.strictEqual(q(`select telefone from wa_pegar_proximo_auto()`), '5543955569999');
    // boas-vindas desligadas a pedido: nada grava, e o cliente segue elegivel.
    q(`update wa_config set boasvindas_ativo = false where id = 1`);
    sess({ email: 'nb@x.com', phone: '43955560004', nome: 'Bia' }, 1);
    assert.strictEqual(run('2026-12-16').boas_vindas, 0);
    q(`update wa_config set boasvindas_ativo = true where id = 1`);
    assert.strictEqual(run('2026-12-16').boas_vindas, 1);

    // 11) lembrete de esfriando pendente ha mais de 3 dias expira.
    reset();
    ancora(P);
    assert.strictEqual(run(P).linha_base, true);
    const esp = (d, ago) => q(`insert into wa_disparos (campanha, ordem, nome, telefone, status, created_at) values ('auto-esfriando@${d}', 1, 'x', '55439000000${ago}', 'pendente', (${dia(P, ago)} + time '12:00') at time zone 'America/Sao_Paulo')`);
    esp('2026-12-11', 4); esp('2026-12-12', 3);
    r = run(P);
    assert.strictEqual(r.expirados, 1);
    assert.strictEqual(q(`select status || '/' || erro from wa_disparos where campanha = 'auto-esfriando@2026-12-11'`), 'pulado/lembrete expirado (3 dias)');
    assert.strictEqual(q(`select status from wa_disparos where campanha = 'auto-esfriando@2026-12-12'`), 'pendente');

    // 12) esfriando ainda na fila e cliente passa para risco: lembrete cancelado.
    reset();
    sess({ email: 'ancora@x.com', nome: 'Ancora' }, 30); sess({ email: 'ancora@x.com', nome: 'Ancora' }, 1);
    [21, 17, 13, 9].forEach(a => sess({ email: 'e1@x.com', phone: '43955560011', nome: 'Edu' }, a));
    assert.strictEqual(run('2026-12-05').linha_base, true);
    assert.strictEqual(run(P).esfriando, 1);
    q(`update wa_disparos set created_at = (date '2026-12-18' + time '12:00') at time zone 'America/Sao_Paulo' where telefone = '5543955560011'`);
    sess({ email: 'ancora@x.com', nome: 'Ancora' }, 1, '2026-12-19');
    r = run('2026-12-19');                                                          // 13 dias sem recarga, intervalo 4: risco
    assert.strictEqual(r.risco, 1);
    assert.strictEqual(q(`select status || '/' || erro from wa_disparos where telefone = '5543955560011'`), 'pulado/cliente passou para risco/perdido');

    // 13) relatorio de aprovacao: linha 'aguardando' antiga fecha quando chega etapa nova ou o cliente volta.
    reset();
    sess({ email: 'ancora@x.com', nome: 'Ancora' }, 46); ancora(P);
    sess({ email: 'pr@x.com', phone: '43955570001', nome: 'Pri' }, 85);
    sess({ email: 'vr@x.com', phone: '43955570002', nome: 'Vivi' }, 85);
    assert.strictEqual(run('2026-11-01').linha_base, true);                        // 41 dias: esfriando na base
    r = run(P);                                                                     // 85 dias: risco
    assert.strictEqual(r.risco, 2);
    sess({ email: 'ancora@x.com', nome: 'Ancora' }, 1, '2026-12-21');
    sess({ email: 'vr@x.com', phone: '43955570002', nome: 'Vivi' }, 1, '2026-12-21');
    r = run('2026-12-21');                                                          // pr: 91 dias, perdido; vr voltou
    assert.strictEqual(r.perdido, 1);
    assert.strictEqual(r.voltou, 1);
    assert.strictEqual(q(`select estado || '/' || motivo || '/' || decidido_por || '/' || (decidido_em is not null) from cliente_relacionamento where customer_key = 'email:pr@x.com' and etapa = 'risco'`), 'descartado/substituído por perdido/rotina/true');
    assert.strictEqual(q(`select estado from cliente_relacionamento where customer_key = 'email:pr@x.com' and etapa = 'perdido'`), 'aguardando');
    assert.strictEqual(q(`select estado || '/' || motivo || '/' || decidido_por || '/' || (decidido_em is not null) from cliente_relacionamento where customer_key = 'email:vr@x.com' and etapa = 'risco'`), 'descartado/voltou a carregar/rotina/true');
    assert.strictEqual(contagem(`cliente_relacionamento where estado = 'aguardando'`), 1);
    // aprovar e a rotina diaria usam a mesma trava
    assert.strictEqual(contagem(`pg_proc where proname = 'relacionamento_aprovar' and prosrc like '%hashtext(''relacionamento_rodar_dia'')%'`), 1);

    // local importado do Raio: o prefixo "RAIO | " nao pode chegar ao texto do cliente.
    reset();
    sess({ email: 'raio@x.com', nome: 'Rai' }, 1);
    q(`update recharge_sessions set source_station = 'RAIO | UBY RECHARGE - CENTRAL JK'`);
    assert.strictEqual(q(`select local from public.relacionamento_perfis('${P}')`), 'UBY RECHARGE - CENTRAL JK');
    q(`update recharge_sessions set source_station = 'RAIO | (sem Local)'`);
    assert.strictEqual(q(`select local is null from public.relacionamento_perfis('${P}')`), 't');

    // 9) acesso: funcoes e tabela fechadas para anon/authenticated.
    assert.strictEqual(q(`select has_function_privilege('anon', 'public.relacionamento_rodar_dia(date)', 'execute')`), 'f');
    assert.strictEqual(q(`select has_function_privilege('authenticated', 'public.relacionamento_perfis(date)', 'execute')`), 'f');
    for (const f of ['relacionamento_aprovar(bigint[], text)', 'relacionamento_descartar(bigint[], text)', 'wa_pegar_proximo_auto()'])
      for (const role of ['anon', 'authenticated']) assert.strictEqual(q(`select has_function_privilege('${role}', 'public.${f}', 'execute')`), 'f', f);

    console.log('relacionamento_sql: ok');
  } finally {
    pg.stop();
  }
})().catch(e => { console.error(e); process.exit(1); });
