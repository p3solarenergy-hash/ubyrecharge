-- Controle de vencimento de seguros e garantias (UBY e P3) na Nova.
-- Peças: a tabela public.uby_seguros (RLS só para a equipe interna: perfil admin ou engenharia),
-- a função private.uby_equipe_interna() usada nas políticas, a função uby_seguro_renovar (renovação),
-- o bucket privado uby-seguros (apólices e certificados em PDF/imagem), a ação "vencimentos" da
-- função uby-push (v8) e o agendamento abaixo (uma vez por dia, 11h05 UTC = 8h05 de Brasília).
-- Não há exclusão: item encerrado ou renovado sai dos avisos, mas fica no histórico.
-- Teste sem enviar nada: chame a função com {"action":"vencimentos","simular":true}.
-- Pode rodar de novo sem erro (idempotente).

-- Equipe interna: mesma lista de PERFIS_INTERNOS da função uby-push.
create schema if not exists private;
grant usage on schema private to authenticated;

create or replace function private.uby_equipe_interna() returns boolean
language sql stable security definer set search_path = '' as $f$
  select exists (select 1 from public.profiles where id = auth.uid() and perfil in ('admin', 'engenharia'))
$f$;
revoke execute on function private.uby_equipe_interna() from public, anon;
grant execute on function private.uby_equipe_interna() to authenticated;

create table if not exists public.uby_seguros (
  id uuid primary key default gen_random_uuid(),
  tipo text not null check (tipo in ('seguro', 'garantia_equipamento', 'garantia_servico')),
  descricao text not null,
  garante text not null,                      -- seguradora ou fabricante/prestador
  garante_p3 boolean not null default false,  -- a P3 é quem garante
  coberto text not null check (coberto in ('UBY', 'P3', 'cliente')),
  cliente text,                               -- obrigatório quando coberto = 'cliente'
  toda_rede boolean not null default false,
  locais jsonb not null default '[]' check (jsonb_typeof(locais) = 'array'), -- [{"work_id": "...", "station": "..."}]; station '' = obra inteira
  contato text,
  numero text,
  inicio date not null,
  vence date not null,
  cobertura text,
  documento_path text,
  documento_nome text,
  responsavel text,
  observacao text,
  encerrado_em timestamptz,
  encerrado_motivo text,
  substitui_id uuid references public.uby_seguros(id),
  renovado_por uuid references public.uby_seguros(id),
  ultimo_marco text,                          -- último marco avisado no celular
  ultimo_aviso_dia date,                      -- dia (Brasília) do último aviso
  criado_em timestamptz default now(),
  criado_por uuid default auth.uid(),
  atualizado_em timestamptz default now(),
  check (vence >= inicio),
  check (coberto <> 'cliente' or nullif(btrim(cliente), '') is not null)
);

create or replace function public.uby_seguros_atualizado() returns trigger
language plpgsql set search_path = '' as $f$
begin
  new.atualizado_em := pg_catalog.now();
  return new;
end $f$;
drop trigger if exists uby_seguros_atualizado on public.uby_seguros;
create trigger uby_seguros_atualizado before update on public.uby_seguros
  for each row execute function public.uby_seguros_atualizado();

alter table public.uby_seguros enable row level security;
create index if not exists uby_seguros_substitui_id_idx on public.uby_seguros (substitui_id);
create index if not exists uby_seguros_renovado_por_idx on public.uby_seguros (renovado_por);
revoke all on public.uby_seguros from anon, authenticated;
grant select, insert, update on public.uby_seguros to authenticated;
drop policy if exists uby_seguros_select on public.uby_seguros;
create policy uby_seguros_select on public.uby_seguros for select to authenticated
  using ((select private.uby_equipe_interna()));
drop policy if exists uby_seguros_insert on public.uby_seguros;
create policy uby_seguros_insert on public.uby_seguros for insert to authenticated
  with check ((select private.uby_equipe_interna()));
drop policy if exists uby_seguros_update on public.uby_seguros;
create policy uby_seguros_update on public.uby_seguros for update to authenticated
  using ((select private.uby_equipe_interna())) with check ((select private.uby_equipe_interna()));
-- Sem política de delete: encerrar em vez de apagar.

-- Renovação: cria o item novo ligado ao antigo (substitui_id) e marca o antigo (renovado_por).
-- Campos que p_novo não traz vêm do antigo; o documento anexado não é copiado (é da apólice antiga).
-- Security invoker: a RLS vale para quem chama.
create or replace function public.uby_seguro_renovar(p_antigo uuid, p_novo jsonb) returns uuid
language plpgsql security invoker set search_path = public as $f$
declare
  a public.uby_seguros;
  novo_id uuid;
begin
  select * into a from public.uby_seguros where id = p_antigo for update;
  if not found then raise exception 'seguro/garantia não encontrado'; end if;
  if a.renovado_por is not null then raise exception 'já foi renovado'; end if;
  if a.encerrado_em is not null then raise exception 'já foi encerrado'; end if;

  insert into public.uby_seguros (tipo, descricao, garante, garante_p3, coberto, cliente, toda_rede, locais, contato,
      numero, inicio, vence, cobertura, documento_path, documento_nome, responsavel, observacao, substitui_id)
  values (
    coalesce(p_novo->>'tipo', a.tipo),
    coalesce(p_novo->>'descricao', a.descricao),
    coalesce(p_novo->>'garante', a.garante),
    coalesce((p_novo->>'garante_p3')::boolean, a.garante_p3),
    coalesce(p_novo->>'coberto', a.coberto),
    coalesce(p_novo->>'cliente', a.cliente),
    coalesce((p_novo->>'toda_rede')::boolean, a.toda_rede),
    coalesce(p_novo->'locais', a.locais),
    coalesce(p_novo->>'contato', a.contato),
    coalesce(p_novo->>'numero', a.numero),
    (p_novo->>'inicio')::date,
    (p_novo->>'vence')::date,
    coalesce(p_novo->>'cobertura', a.cobertura),
    p_novo->>'documento_path',
    p_novo->>'documento_nome',
    coalesce(p_novo->>'responsavel', a.responsavel),
    coalesce(p_novo->>'observacao', a.observacao),
    p_antigo
  ) returning id into novo_id;

  update public.uby_seguros set renovado_por = novo_id where id = p_antigo;
  return novo_id;
end $f$;
revoke execute on function public.uby_seguro_renovar(uuid, jsonb) from public, anon;
grant execute on function public.uby_seguro_renovar(uuid, jsonb) to authenticated;

-- Anexos (apólices, certificados): bucket privado, só a equipe interna.
do $$
begin
  if exists (select 1 from pg_namespace where nspname = 'storage') then
    insert into storage.buckets (id, name, public) values ('uby-seguros', 'uby-seguros', false)
      on conflict (id) do nothing;
    drop policy if exists uby_seguros_anexos_select on storage.objects;
    create policy uby_seguros_anexos_select on storage.objects for select to authenticated
      using (bucket_id = 'uby-seguros' and private.uby_equipe_interna());
    drop policy if exists uby_seguros_anexos_insert on storage.objects;
    create policy uby_seguros_anexos_insert on storage.objects for insert to authenticated
      with check (bucket_id = 'uby-seguros' and private.uby_equipe_interna());
    drop policy if exists uby_seguros_anexos_delete on storage.objects;
    create policy uby_seguros_anexos_delete on storage.objects for delete to authenticated
      using (bucket_id = 'uby-seguros' and private.uby_equipe_interna());
  end if;
end $$;

-- Mesmo cabeçalho do resumo diário (uby-push-resumo-diario); só muda a ação.
-- Só agenda se o comando do resumo diário trouxer exatamente {"action":"diario"}: com outra
-- formatação o replace não trocaria nada e o resumo diário sairia duas vezes por dia.
do $$
declare
  cmd text;
begin
  if exists (select 1 from pg_namespace where nspname = 'cron') then
    select command into cmd from cron.job where jobname = 'uby-push-resumo-diario';
    if cmd is null then
      raise notice 'Job uby-push-resumo-diario não existe: crie o resumo diário antes e rode este arquivo de novo para agendar uby-push-seguros.';
    elsif position('{"action":"diario"}' in cmd) = 0 then
      raise notice 'O comando de uby-push-resumo-diario não traz {"action":"diario"} exatamente assim: uby-push-seguros NÃO foi agendado. Agende à mão trocando a ação por vencimentos.';
    else
      perform cron.unschedule('uby-push-seguros') where exists (select 1 from cron.job where jobname = 'uby-push-seguros');
      perform cron.schedule('uby-push-seguros', '5 11 * * *', replace(cmd, '{"action":"diario"}', '{"action":"vencimentos"}'));
    end if;
  end if;
end $$;
