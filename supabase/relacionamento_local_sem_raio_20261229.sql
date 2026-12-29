-- "RAIO | " na frente do local e so a marca de origem da planilha do Raio (importar.js); saia no texto do WhatsApp ao cliente.
-- Aqui o local perde esse prefixo na leitura das recargas; recharge_sessions fica como esta. Rodar depois de relacionamento_ativo_20261215.sql.
-- Desfazer: rodar de novo a definicao de relacionamento_sessoes que esta em relacionamento_ativo_20261215.sql.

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
           nullif(regexp_replace(coalesce(nullif(source_station, ''), station_name), '^\s*RAIO\s*\|\s*(\(sem Local\))?', '', 'i'), '') as local,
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

-- O que ja estava gravado e ainda pode virar mensagem.
update public.wa_disparos set local = regexp_replace(local, '^\s*RAIO\s*\|\s*', '', 'i')
where status = 'pendente' and local ~* '^\s*RAIO\s*\|';
update public.cliente_relacionamento set local = regexp_replace(local, '^\s*RAIO\s*\|\s*', '', 'i')
where estado = 'aguardando' and local ~* '^\s*RAIO\s*\|';
