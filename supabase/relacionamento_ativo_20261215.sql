-- Relacionamento ativo com clientes: rotina diaria de status, etapas e fila de WhatsApp (15/12/2026).
-- O que faz: todo dia calcula o status de cada cliente pela mesma regua do painel (analytics-core.js · statusLimits),
-- registra as mudancas de etapa em cliente_relacionamento e enfileira em wa_disparos as boas-vindas e o lembrete de
-- "esfriando". Risco e perdido so ficam registrados (estado 'aguardando') para o dono aprovar em lote.
-- A primeira rodada apenas grava a linha de base (ninguem recebe nada por situacao antiga).
-- Interruptor: wa_config.auto_ativo (nasce desligado; quem liga e o usuario depois de ver o primeiro relatorio).
--   Desligado: nada entra na fila; esfriando fica 'barrado' (automático desligado) e boas-vindas espera (cliente segue elegivel nos 7 dias).
-- Horario: 8h de Brasilia (11h UTC), pelo pg_cron, depois do cadastro diario e antes da janela de envio.
-- Desfazer: select cron.unschedule('relacionamento-diario');
--   drop function public.relacionamento_aprovar(bigint[], text), public.relacionamento_descartar(bigint[], text), public.wa_pegar_proximo_auto();
--   drop function public.relacionamento_rodar_dia(date), public.relacionamento_perfis(date), public.relacionamento_sessoes(date),
--     public.relacionamento_barreira(text, date), public.relacionamento_enfileirar(text, date, text, text, text, text),
--     public.relacionamento_status(int, numeric, int), public.relacionamento_tel55(text);
--   drop table public.cliente_relacionamento;
--   alter table wa_config drop column auto_ativo, drop column auto_limite_dia; alter table wa_disparos drop column local;
--   delete from wa_campanhas where campanha in ('auto-boasvindas','auto-esfriando','auto-risco','auto-perdido');

alter table public.wa_config add column if not exists auto_ativo boolean not null default false;
alter table public.wa_config add column if not exists auto_limite_dia int not null default 20;
alter table public.wa_disparos add column if not exists local text;

create table if not exists public.cliente_relacionamento (
  id bigserial primary key,
  customer_key text not null,
  chave_tel text,
  etapa text not null check (etapa in ('linha_base', 'boas_vindas', 'esfriando', 'risco', 'perdido', 'voltou')),
  estado text not null default 'registrado' check (estado in ('registrado', 'aguardando', 'aprovado', 'descartado', 'barrado')),
  motivo text,
  disparo_id bigint references public.wa_disparos (id),
  dias_sem int,
  intervalo numeric,
  local text,
  criado_em timestamptz default now(),
  decidido_em timestamptz,
  decidido_por text
);
create index if not exists cliente_relacionamento_cliente_idx on public.cliente_relacionamento (customer_key, criado_em desc);
alter table public.cliente_relacionamento enable row level security;   -- sem policy: so a service role le e escreve

-- Regua de status: copia fiel de statusFor/statusLimits (docs/nova/app/analytics-core.js).
create or replace function public.relacionamento_status(p_dias int, p_intervalo numeric, p_ndias int)
returns text
language sql
immutable
set search_path = public
as $$
  with l as (
    select case when coalesce(p_intervalo, 0) > 0 and coalesce(p_ndias, 0) >= 3 then
             array[least(30, greatest(7, ceil(2 * p_intervalo))),
                   least(60, greatest(10, ceil(3 * p_intervalo))),
                   least(90, greatest(30, ceil(8 * p_intervalo)))]
           else array[30, 60, 90]::numeric[] end as v
  )
  select case when p_dias <= v[1] then 'ativo' when p_dias <= v[2] then 'esfriando' when p_dias <= v[3] then 'risco' else 'perdido' end from l
$$;

-- Telefone de envio: 55 + DDD + celular, ou nulo quando nao ha celular valido.
create or replace function public.relacionamento_tel55(p_tel text)
returns text
language sql
immutable
set search_path = public
as $$
  with d as (
    select case when length(x) in (12, 13) and left(x, 2) = '55' then x
                when length(x) in (10, 11) then '55' || x end as t
    from (select regexp_replace(coalesce(p_tel, ''), '\D', '', 'g') as x) q
  )
  select case when length(t) = 13 and substr(t, 5, 1) = '9' then t
              when length(t) = 12 and substr(t, 5, 1) in ('6', '7', '8', '9') then t end
  from d
$$;

-- Sessoes validas ate p_hoje (aproximacao SQL de isExecutedCharge + revenue > 0), ja com chave do cliente e telefone.
create or replace function public.relacionamento_sessoes(p_hoje date)
returns table(customer_key text, email text, nome text, telefone text, chave_tel text, dia date, local text)
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  with s as (
    select lower(trim(coalesce(user_email, ''))) as email,
           regexp_replace(coalesce(user_phone, ''), '\D', '', 'g') as phone,
           trim(coalesce(user_name, '')) as nome,
           coalesce(nullif(source_station, ''), station_name) as local,
           (started_at at time zone 'America/Sao_Paulo')::date as dia
    from recharge_sessions
    where started_at is not null
      and coalesce(energy_kwh, 0) > 0.2 and coalesce(revenue, 0) > 0
      and not (coalesce(duration_seconds, 0) between 1 and 287 and coalesce(energy_kwh, 0) < 1)
  ), c as (
    select lower(trim(email)) as email, max(regexp_replace(coalesce(phone, ''), '\D', '', 'g')) as phone, max(nullif(trim(name), '')) as nome
    from recharge_customers where email like '%@%' group by 1
  ), k as (
    select s.email, s.nome, s.local, s.dia,
           case when s.email like '%_@_%' then 'email:' || s.email when length(s.phone) >= 8 then 'phone:' || s.phone end as chave,
           coalesce(nullif(s.nome, ''), c.nome, '') as nome_ok,
           public.relacionamento_tel55(case when length(s.phone) >= 8 then s.phone else c.phone end) as tel
    from s left join c on c.email = s.email
    where s.dia <= p_hoje
  )
  select chave, case when email like '%_@_%' then email else '' end, nome_ok, tel,
         case when tel is not null then public.wa_chave_tel(tel) end, dia, local
  from k where chave is not null
$$;

-- Perfil de cada cliente: dias com recarga, intervalo tipico (mediana entre dias distintos), dias sem recarga e status.
create or replace function public.relacionamento_perfis(p_hoje date)
returns table(customer_key text, nome text, primeiro_nome text, telefone text, chave_tel text, email text, ndias int, intervalo numeric,
              dias_sem int, primeira date, ultima date, local text, status text)
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  with s as (select * from public.relacionamento_sessoes(p_hoje)),
  dias as (select distinct s.customer_key, s.dia from s),
  gaps as (select d.customer_key, d.dia - lag(d.dia) over (partition by d.customer_key order by d.dia) as g from dias d),
  med as (select g.customer_key, (percentile_cont(0.5) within group (order by g.g))::numeric as intervalo from gaps g where g.g is not null group by 1),
  loc as (
    select x.customer_key, x.local from (
      select s.customer_key, s.local, row_number() over (partition by s.customer_key order by count(*) desc, s.local) as rn
      from s where s.local is not null group by s.customer_key, s.local
    ) x where x.rn = 1
  ),
  ag as (
    select s.customer_key,
           max(s.email) as email,
           (array_agg(s.nome order by s.dia desc) filter (where s.nome <> ''))[1] as nome,
           (array_agg(s.telefone order by s.dia desc) filter (where s.telefone is not null))[1] as telefone,
           (array_agg(s.chave_tel order by s.dia desc) filter (where s.chave_tel is not null))[1] as chave_tel,
           count(distinct s.dia)::int as ndias, min(s.dia) as primeira, max(s.dia) as ultima
    from s group by s.customer_key
  ),
  p as (
    select ag.*, coalesce(ag.nome, '') as nome_ok, med.intervalo, loc.local, (p_hoje - ag.ultima)::int as dias_sem
    from ag left join med using (customer_key) left join loc using (customer_key)
  )
  select p.customer_key, p.nome_ok,
         case when btrim(p.nome_ok) = '' or p.nome_ok like '%@%' then ''
              else upper(left((regexp_split_to_array(btrim(p.nome_ok), '\s+'))[1], 1)) || lower(substr((regexp_split_to_array(btrim(p.nome_ok), '\s+'))[1], 2)) end,
         p.telefone, p.chave_tel, p.email, p.ndias, p.intervalo, p.dias_sem, p.primeira, p.ultima, p.local,
         public.relacionamento_status(p.dias_sem, p.intervalo, p.ndias)
  from p
$$;

-- Por que este telefone NAO pode receber mensagem automatica agora (nulo = pode).
create or replace function public.relacionamento_barreira(p_chave text, p_hoje date)
returns text
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $$
begin
  if p_chave is null then return 'sem celular'; end if;
  if exists (select 1 from wa_optout o where o.chave = p_chave or public.wa_chave_tel(o.telefone) = p_chave)
     or exists (select 1 from wa_respostas r where r.pediu_sair and public.wa_chave_tel(r.telefone) = p_chave) then
    return 'pediu SAIR';
  end if;
  if exists (select 1 from wa_disparos d where public.wa_chave_tel(d.telefone) = p_chave
               and ((d.enviado_em is not null and (d.enviado_em at time zone 'America/Sao_Paulo')::date > p_hoje - 14)
                    or (d.campanha like 'auto-%' and d.status in ('pendente', 'processando'))))
     or exists (select 1 from wa_respostas r where r.de_nos and public.wa_chave_tel(r.telefone) = p_chave
               and (r.recebido_em at time zone 'America/Sao_Paulo')::date > p_hoje - 14) then
    return 'contato < 14 dias';
  end if;
  return null;
end;
$$;

-- Entra na fila do dia (campanha '<base>@AAAA-MM-DD'); devolve o id, ou nulo se o telefone ja esta nessa fila.
create or replace function public.relacionamento_enfileirar(p_base text, p_hoje date, p_nome text, p_primeiro text, p_tel text, p_local text)
returns bigint
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_camp text := p_base || '@' || to_char(p_hoje, 'YYYY-MM-DD');
  v_id bigint;
begin
  insert into wa_disparos (campanha, ordem, nome, primeiro_nome, telefone, status, link_code, local)
  values (v_camp, (select coalesce(max(ordem), 0) + 1 from wa_disparos where campanha = v_camp), p_nome, p_primeiro, p_tel, 'pendente',
          substr(md5(random()::text || clock_timestamp()::text || p_tel), 1, 8), p_local)
  on conflict (campanha, telefone) do nothing
  returning id into v_id;
  return v_id;
end;
$$;

create or replace function public.relacionamento_rodar_dia(p_hoje date default (now() at time zone 'America/Sao_Paulo')::date)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_ultima date;
  v_res jsonb;
  r record;
  v_motivo text;
  v_id bigint;
  v_auto boolean;
  n_bv int := 0; n_es int := 0; n_ri int := 0; n_pe int := 0; n_vo int := 0; n_ba int := 0; n_ex int := 0; n_tmp int;
begin
  perform pg_advisory_xact_lock(hashtext('relacionamento_rodar_dia'));
  -- Interruptor desligado: nada entra na fila (esfriando fica 'barrado'; boas-vindas espera o interruptor, dentro dos 7 dias).
  select coalesce(auto_ativo, false) into v_auto from wa_config where id = 1;
  v_auto := coalesce(v_auto, false);
  -- 1) dados atrasados: sem recarga recente na base, dias_sem e todo o resto seriam mentira.
  select max((started_at at time zone 'America/Sao_Paulo')::date) into v_ultima from recharge_sessions;
  if v_ultima is null or v_ultima < p_hoje - 2 then
    v_res := jsonb_build_object('linha_base', false, 'dados_atrasados', true, 'boas_vindas', 0, 'esfriando', 0, 'risco', 0, 'perdido', 0,
                                'voltou', 0, 'barrados', 0, 'expirados', 0);
    insert into app_audit_log (modulo, entidade_tipo, entidade_id, acao, resumo)
    values ('clientes', 'cliente_relacionamento', 'todas', 'relacionamento_diario',
            v_res || jsonb_build_object('em', now(), 'hoje', p_hoje, 'ultima_recarga', v_ultima,
                                        'resultado', 'Dados atrasados (ultima recarga em ' || coalesce(v_ultima::text, 'nunca') || '): nada foi feito.'));
    return v_res;
  end if;

  drop table if exists _rel_p; drop table if exists _rel_s; drop table if exists _rel_c;
  create temp table _rel_p on commit drop as select * from public.relacionamento_perfis(p_hoje);
  create temp table _rel_s on commit drop as select * from public.relacionamento_sessoes(p_hoje);

  -- 2) primeira rodada: so grava a linha de base (status atual de cada um = "episodio ja aberto").
  if not exists (select 1 from cliente_relacionamento where etapa = 'linha_base') then
    insert into cliente_relacionamento (customer_key, chave_tel, etapa, estado, motivo, dias_sem, intervalo, local)
    select customer_key, chave_tel, 'linha_base', 'registrado', status, dias_sem, intervalo, local from _rel_p;
    get diagnostics n_ba = row_count;
    v_res := jsonb_build_object('linha_base', true, 'dados_atrasados', false, 'boas_vindas', 0, 'esfriando', 0, 'risco', 0, 'perdido', 0,
                                'voltou', 0, 'barrados', 0, 'expirados', 0);
    insert into app_audit_log (modulo, entidade_tipo, entidade_id, acao, resumo)
    values ('clientes', 'cliente_relacionamento', 'todas', 'relacionamento_diario',
            v_res || jsonb_build_object('em', now(), 'hoje', p_hoje, 'resultado', 'Linha de base gravada para ' || n_ba || ' cliente(s); nada foi enfileirado.'));
    return v_res;
  end if;

  -- 3) boas-vindas pendente ha mais de 7 dias perde a graca ('pulado': a restricao de wa_disparos nao aceita 'expirado').
  update wa_disparos set status = 'pulado', erro = 'boas-vindas expirada (7 dias)'
  where status = 'pendente' and campanha like 'auto-boasvindas@%'
    and (created_at at time zone 'America/Sao_Paulo')::date < p_hoje - 7;
  get diagnostics n_ex = row_count;
  -- lembrete de esfriando pendente ha mais de 3 dias tambem perde o sentido.
  update wa_disparos set status = 'pulado', erro = 'lembrete expirado (3 dias)'
  where status = 'pendente' and campanha like 'auto-esfriando@%'
    and (created_at at time zone 'America/Sao_Paulo')::date < p_hoje - 3;
  get diagnostics n_tmp = row_count;
  n_ex := n_ex + n_tmp;

  -- 4) etapa atual = linha mais recente do cliente. Quem aparece pela primeira vez ja esfriando/em risco/perdido
  --    (sem linha nenhuma) entra como linha de base silenciosa: nao disparamos por situacao que nao vimos nascer.
  insert into cliente_relacionamento (customer_key, chave_tel, etapa, estado, motivo, dias_sem, intervalo, local)
  select p.customer_key, p.chave_tel, 'linha_base', 'registrado', p.status, p.dias_sem, p.intervalo, p.local
  from _rel_p p
  where p.status <> 'ativo' and not exists (select 1 from cliente_relacionamento x where x.customer_key = p.customer_key);

  create temp table _rel_c on commit drop as
  select p.customer_key,
         case coalesce(case when u.etapa = 'linha_base' then u.motivo else u.etapa end, 'ativo')
              when 'esfriando' then 1 when 'risco' then 2 when 'perdido' then 3 else 0 end as rank_atual
  from _rel_p p
  left join (select distinct on (customer_key) customer_key, etapa, motivo from cliente_relacionamento order by customer_key, id desc) u
    on u.customer_key = p.customer_key;

  -- 5) recarregou com episodio aberto: cancela o que ainda esta pendente na fila e fecha o episodio.
  update wa_disparos d set status = 'pulado', erro = 'cliente voltou a carregar'
  from _rel_p p join _rel_c c using (customer_key)
  where p.status = 'ativo' and c.rank_atual > 0 and p.chave_tel is not null
    and d.status = 'pendente' and public.wa_chave_tel(d.telefone) = p.chave_tel
    and (d.campanha like 'auto-esfriando@%' or d.campanha like 'auto-risco@%' or d.campanha like 'auto-perdido@%');

  -- o pedido de aprovacao (risco/perdido) que ainda esperava o dono deixa de fazer sentido.
  update cliente_relacionamento x set estado = 'descartado', motivo = 'voltou a carregar', decidido_em = now(), decidido_por = 'rotina'
  from _rel_p p join _rel_c c using (customer_key)
  where p.status = 'ativo' and c.rank_atual > 0 and x.customer_key = p.customer_key and x.estado = 'aguardando';

  insert into cliente_relacionamento (customer_key, chave_tel, etapa, estado, dias_sem, intervalo, local)
  select p.customer_key, p.chave_tel, 'voltou', 'registrado', p.dias_sem, p.intervalo, p.local
  from _rel_p p join _rel_c c using (customer_key)
  where p.status = 'ativo' and c.rank_atual > 0;
  get diagnostics n_vo = row_count;

  -- 6) piorou em relacao a etapa atual.
  for r in
    select p.*
    from _rel_p p join _rel_c c using (customer_key)
    where p.status <> 'ativo' and (case p.status when 'esfriando' then 1 when 'risco' then 2 else 3 end) > c.rank_atual
    order by p.customer_key
  loop
    if r.status = 'esfriando' then
      v_motivo := case when v_auto then public.relacionamento_barreira(r.chave_tel, p_hoje) else 'automático desligado' end;
      v_id := null;
      if v_motivo is null then
        v_id := public.relacionamento_enfileirar('auto-esfriando', p_hoje, r.nome, r.primeiro_nome, public.relacionamento_tel55(r.telefone), r.local);
        if v_id is null then v_motivo := 'contato < 14 dias'; end if;
      end if;
      insert into cliente_relacionamento (customer_key, chave_tel, etapa, estado, motivo, disparo_id, dias_sem, intervalo, local)
      values (r.customer_key, r.chave_tel, 'esfriando', case when v_id is null then 'barrado' else 'registrado' end, v_motivo, v_id, r.dias_sem, r.intervalo, r.local);
      if v_id is null then n_ba := n_ba + 1; else n_es := n_es + 1; end if;
    else
      -- pedido antigo (risco) ainda sem decisao: substituido pelo novo.
      update cliente_relacionamento set estado = 'descartado', motivo = 'substituído por ' || r.status, decidido_em = now(), decidido_por = 'rotina'
       where customer_key = r.customer_key and estado = 'aguardando';
      insert into cliente_relacionamento (customer_key, chave_tel, etapa, estado, dias_sem, intervalo, local)
      values (r.customer_key, r.chave_tel, r.status, 'aguardando', r.dias_sem, r.intervalo, r.local);
      if r.status = 'risco' then n_ri := n_ri + 1; else n_pe := n_pe + 1; end if;
    end if;
  end loop;

  -- lembrete de esfriando ainda na fila de quem ja passou para risco/perdido: cancela.
  update wa_disparos d set status = 'pulado', erro = 'cliente passou para risco/perdido'
  from cliente_relacionamento e
  where e.disparo_id = d.id and e.etapa = 'esfriando' and d.status = 'pendente' and d.campanha like 'auto-esfriando@%'
    and exists (select 1 from cliente_relacionamento x where x.customer_key = e.customer_key and x.etapa in ('risco', 'perdido') and x.id > e.id);

  -- 7) boas-vindas: cliente novo (sem linha de base), 1a recarga nos ultimos 7 dias, uma vez na vida.
  --    Interruptor desligado: nao grava nada; o cliente continua elegivel enquanto estiver nos 7 dias.
  for r in
    select p.* from _rel_p p
    where v_auto and p.primeira >= p_hoje - 7
      and not exists (select 1 from cliente_relacionamento x where x.customer_key = p.customer_key and x.etapa in ('linha_base', 'boas_vindas'))
    order by p.primeira, p.customer_key
  loop
    v_id := null;
    if exists (select 1 from _rel_s s where s.dia < r.primeira
                 and ((r.chave_tel is not null and s.chave_tel = r.chave_tel) or (r.email <> '' and s.email = r.email))) then
      v_motivo := 'cliente antigo';
    else
      v_motivo := public.relacionamento_barreira(r.chave_tel, p_hoje);
      if v_motivo is null and (exists (select 1 from wa_disparos d where public.wa_chave_tel(d.telefone) = r.chave_tel)
                               or exists (select 1 from wa_respostas w where public.wa_chave_tel(w.telefone) = r.chave_tel)) then
        v_motivo := 'contato anterior';
      end if;
    end if;
    if v_motivo is null then
      v_id := public.relacionamento_enfileirar('auto-boasvindas', p_hoje, r.nome, r.primeiro_nome, public.relacionamento_tel55(r.telefone), r.local);
      if v_id is null then v_motivo := 'contato < 14 dias'; end if;
    end if;
    insert into cliente_relacionamento (customer_key, chave_tel, etapa, estado, motivo, disparo_id, dias_sem, intervalo, local)
    values (r.customer_key, r.chave_tel, 'boas_vindas', case when v_id is null then 'barrado' else 'registrado' end, v_motivo, v_id, r.dias_sem, r.intervalo, r.local);
    if v_id is null then n_ba := n_ba + 1; else n_bv := n_bv + 1; end if;
  end loop;

  -- 8) resumo.
  v_res := jsonb_build_object('linha_base', false, 'dados_atrasados', false, 'boas_vindas', n_bv, 'esfriando', n_es, 'risco', n_ri, 'perdido', n_pe,
                              'voltou', n_vo, 'barrados', n_ba, 'expirados', n_ex);
  insert into app_audit_log (modulo, entidade_tipo, entidade_id, acao, resumo)
  values ('clientes', 'cliente_relacionamento', 'todas', 'relacionamento_diario',
          v_res || jsonb_build_object('em', now(), 'hoje', p_hoje,
            'resultado', n_bv || ' boas-vindas, ' || n_es || ' esfriando, ' || n_ri || ' em risco, ' || n_pe || ' perdido(s), ' || n_vo || ' voltou, ' || n_ba || ' barrado(s), ' || n_ex || ' expirado(s).'));
  return v_res;
end;
$$;

-- Aprovacao em lote de risco/perdido (relatorio do dono): enfileira em 'auto-<etapa>@<hoje>' quem ainda pode receber.
-- Pula (estado 'barrado' + motivo) quem ja voltou a carregar, recebeu contato ha menos de 14 dias, pediu SAIR ou nao tem celular.
create or replace function public.relacionamento_aprovar(p_ids bigint[], p_por text)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_hoje date := (now() at time zone 'America/Sao_Paulo')::date;
  r record;
  v_motivo text;
  v_id bigint;
  n_env int := 0;
  n_pul int := 0;
begin
  perform pg_advisory_xact_lock(hashtext('relacionamento_rodar_dia'));   -- mesma trava da rotina diaria: nao se intercalam
  for r in
    select c.id, c.customer_key, c.chave_tel, c.etapa, c.dias_sem, c.intervalo, c.local,
           p.nome, p.primeiro_nome, p.telefone, p.chave_tel as chave_atual, p.status
    from cliente_relacionamento c
    left join public.relacionamento_perfis(v_hoje) p on p.customer_key = c.customer_key
    where c.id = any(p_ids) and c.estado = 'aguardando' and c.etapa in ('risco', 'perdido')
    order by c.id
    for update of c
  loop
    v_id := null;
    if exists (select 1 from cliente_relacionamento v where v.customer_key = r.customer_key and v.etapa = 'voltou' and v.id > r.id)
       or r.status = 'ativo' then
      v_motivo := 'voltou a carregar';
    else
      v_motivo := public.relacionamento_barreira(coalesce(r.chave_atual, r.chave_tel), v_hoje);
      if v_motivo is null and public.relacionamento_tel55(r.telefone) is null then v_motivo := 'sem celular'; end if;
      if v_motivo is null then
        v_id := public.relacionamento_enfileirar('auto-' || r.etapa, v_hoje, r.nome, r.primeiro_nome,
                                                 public.relacionamento_tel55(r.telefone), coalesce(r.local, ''));
        if v_id is null then v_motivo := 'contato < 14 dias'; end if;
      end if;
    end if;
    update cliente_relacionamento
       set estado = case when v_id is null then 'barrado' else 'aprovado' end,
           motivo = v_motivo, disparo_id = v_id, decidido_em = now(), decidido_por = p_por
     where id = r.id;
    if v_id is null then n_pul := n_pul + 1; else n_env := n_env + 1; end if;
  end loop;
  return jsonb_build_object('enviados', n_env, 'pulados', n_pul);
end;
$$;

create or replace function public.relacionamento_descartar(p_ids bigint[], p_por text)
returns int
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare n int;
begin
  update cliente_relacionamento set estado = 'descartado', decidido_em = now(), decidido_por = p_por
   where id = any(p_ids) and estado = 'aguardando' and etapa in ('risco', 'perdido');
  get diagnostics n = row_count;
  return n;
end;
$$;

-- Proximo da fila automatica: igual a wa_pegar_proximo (opt-out pulado, skip locked), mas varre todas as campanhas 'auto-%',
-- da mais antiga para a mais nova.
create or replace function public.wa_pegar_proximo_auto()
returns setof public.wa_disparos
language sql
security definer
set search_path = public, pg_temp
as $$
  update public.wa_disparos d set status = 'processando'
  where d.id = (
    select w.id from public.wa_disparos w
    where w.campanha like 'auto-%' and w.status = 'pendente'
      and not exists (select 1 from public.wa_optout o where o.chave = public.wa_chave_tel(w.telefone))
    order by w.created_at, w.id
    limit 1 for update skip locked)
  returning d.*
$$;

revoke all on function public.relacionamento_status(int, numeric, int) from public, anon, authenticated;
revoke all on function public.relacionamento_tel55(text) from public, anon, authenticated;
revoke all on function public.relacionamento_sessoes(date) from public, anon, authenticated;
revoke all on function public.relacionamento_perfis(date) from public, anon, authenticated;
revoke all on function public.relacionamento_barreira(text, date) from public, anon, authenticated;
revoke all on function public.relacionamento_enfileirar(text, date, text, text, text, text) from public, anon, authenticated;
revoke all on function public.relacionamento_rodar_dia(date) from public, anon, authenticated;
revoke all on function public.relacionamento_aprovar(bigint[], text) from public, anon, authenticated;
revoke all on function public.relacionamento_descartar(bigint[], text) from public, anon, authenticated;
revoke all on function public.wa_pegar_proximo_auto() from public, anon, authenticated;

-- Textos aprovados (secao 4 do desenho), editaveis depois na tela Envios. {link} = link pessoal rastreado do wa-disparo.
insert into public.wa_campanhas (campanha, titulo, mensagem, criada_por) values
  ('auto-boasvindas', 'Automatico: boas-vindas', $m$Oi, {nome}! Seja bem-vindo(a) à UBY Recharge ⚡
Obrigado por carregar com a gente em {local}!

Na UBY você encontra recarga rápida DC e recarga AC em vários pontos de Londrina, e a rede não para de crescer.
🎁 E quem carrega na UBY faz parte do Clube UBY, com descontos exclusivos em lojas e serviços parceiros. Veja a lista de parceiros: {link}

Nossos pontos no mapa: ubyrecharge.net.br/#pontos
Qualquer coisa nos carregadores, é só chamar aqui.
Para não receber mais mensagens, responda SAIR.$m$, 'relacionamento'),
  ('auto-esfriando', 'Automatico: esfriando', $m$Oi, {nome}! Aqui é da UBY Recharge ⚡
Faz uns dias que você não carrega com a gente. Está tudo certo? Se algo não funcionou bem no carregador, me conta aqui que eu resolvo.
Nossos pontos: ubyrecharge.net.br/#pontos
Para não receber mais mensagens, responda SAIR.$m$, 'relacionamento'),
  ('auto-risco', 'Automatico: risco (apos aprovacao)', $m$Oi, {nome}! Aqui é da UBY Recharge ⚡
Sentimos sua falta nos nossos carregadores! Aconteceu alguma coisa? Sua opinião ajuda muito a gente a melhorar.
Lembrando que no Clube UBY você tem descontos em parceiros: {link}
Para não receber mais mensagens, responda SAIR.$m$, 'relacionamento'),
  ('auto-perdido', 'Automatico: perdido (apos aprovacao)', $m$Oi, {nome}! Aqui é da UBY Recharge ⚡
Faz tempo que você não carrega com a gente e sentimos sua falta! Temos um cupom de boas-vindas de volta à UBY esperando por você. É só responder esta mensagem que a gente te passa.
Confira nossos pontos: ubyrecharge.net.br/#pontos
Para não receber mais mensagens, responda SAIR.$m$, 'relacionamento')
on conflict (campanha) do nothing;

do $$
begin
  if exists (select 1 from pg_namespace where nspname = 'cron') then
    perform cron.unschedule('relacionamento-diario') where exists (select 1 from cron.job where jobname = 'relacionamento-diario');
    perform cron.schedule('relacionamento-diario', '0 11 * * *', 'select public.relacionamento_rodar_dia()');
  end if;
end
$$;
