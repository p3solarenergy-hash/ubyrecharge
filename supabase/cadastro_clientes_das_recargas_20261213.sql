-- Cadastro automatico de clientes a partir das recargas (13/12/2026).
-- Todo motorista que aparece em recharge_sessions (Spott, Move, Raio, Go Grid) e ainda nao esta em
-- recharge_customers entra no cadastro, sem depender do arquivo de clientes da Spott.
-- Identidade: e-mail (ou telefone, quando nao ha e-mail). Nunca altera quem ja existe.
-- Roda todo dia as 18h de Brasilia (21h UTC) pelo pg_cron e registra em app_audit_log.
-- Desfazer: select cron.unschedule('cadastro-clientes-recargas'); drop function public.cadastrar_clientes_das_recargas();

create or replace function public.cadastrar_clientes_das_recargas()
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  n int;
begin
  with s as (
    select lower(trim(coalesce(user_email, ''))) as email,
           regexp_replace(coalesce(user_phone, ''), '\D', '', 'g') as phone,
           trim(coalesce(user_name, '')) as nome,
           coalesce(nullif(source_station, ''), station_name) as est,
           coalesce(energy_kwh, 0) as en, coalesce(revenue, 0) as rev,
           coalesce(duration_seconds, 0) as secs, started_at
    from recharge_sessions
  ), k as (
    select *, case when email like '%_@_%' then 'email:' || email
                   when length(phone) >= 8 then 'phone:' || phone end as chave
    from s
  ), g as (
    select chave,
           max(case when email like '%_@_%' then email else '' end) as email,
           max(case when length(phone) >= 8 then phone else '' end) as phone,
           max(nome) as nome,
           count(*) filter (where en > 0) as tx,
           sum(en) as en, sum(rev) as rev,
           coalesce(sum(secs) filter (where en > 0), 0) as secs,
           array_remove(array_agg(distinct est), null) as locs,
           min(started_at) as f, max(started_at) as l
    from k where chave is not null
    group by chave
  )
  insert into recharge_customers (customer_key, name, email, phone, complement, chargers_count, transactions_count,
    energy_kwh, charge_time_text, total_spent, source, raw_data, first_seen_at, last_seen_at, updated_at)
  select lower(coalesce(nullif(g.email, ''), g.phone)),
         coalesce(nullif(g.nome, ''), split_part(g.email, '@', 1), ''),
         g.email, g.phone, '', coalesce(array_length(g.locs, 1), 0), g.tx, g.en,
         case when g.secs >= 60 then
           case when floor(g.secs / 3600) > 0 then floor(g.secs / 3600)::int || 'h ' || lpad(floor(mod(g.secs, 3600) / 60)::int::text, 2, '0') || 'min'
                else floor(g.secs / 60)::int || 'min' end
         else '—' end,
         g.rev, 'recargas importadas',
         jsonb_build_object('locations', to_jsonb(g.locs), 'phoneDisplay', g.phone, 'origem', 'recharge_sessions'),
         g.f, g.l, now()
  from g
  where not exists (
    select 1 from recharge_customers c
    where (g.email <> '' and (lower(trim(c.email)) = g.email or lower(c.customer_key) in (g.email, 'email:' || g.email)))
       or (g.phone <> '' and (regexp_replace(c.phone, '\D', '', 'g') = g.phone or lower(c.customer_key) in (g.phone, 'phone:' || g.phone)))
  )
  on conflict (customer_key) do nothing;
  get diagnostics n = row_count;

  insert into app_audit_log (modulo, entidade_tipo, entidade_id, acao, resumo)
  values ('recargas', 'recharge_customers', 'todas', 'cadastro_clientes_recargas',
          jsonb_build_object('origem', 'banco', 'em', now(), 'adicionados', n,
                             'resultado', n || ' cliente(s) novo(s) cadastrado(s) a partir das recargas.'));
  return jsonb_build_object('adicionados', n);
end;
$$;

revoke all on function public.cadastrar_clientes_das_recargas() from public, anon, authenticated;

select cron.unschedule('cadastro-clientes-recargas')
where exists (select 1 from cron.job where jobname = 'cadastro-clientes-recargas');
select cron.schedule('cadastro-clientes-recargas', '0 21 * * *', 'select public.cadastrar_clientes_das_recargas()');
