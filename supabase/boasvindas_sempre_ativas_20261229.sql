-- Boas-vindas sempre ativas (pedido do dono, 29/12/2026): deixam de depender de wa_config.auto_ativo.
-- Interruptor proprio: wa_config.boasvindas_ativo (nasce ligado; so desligar quando o dono pedir).
--   auto_ativo continua valendo para esfriando, risco, perdido e avisos de cashback.
-- Cliente ainda sem celular no cadastro nao e mais descartado na 1a rodada: e tentado todo dia ate completar 7 dias.
-- Rodar depois de relacionamento_ativo_20261215.sql. A funcao wa-disparo precisa ser a v9 ou mais nova.
-- Desfazer: rodar de novo relacionamento_ativo_20261215.sql, voltar a funcao wa-disparo v8 e
--   alter table public.wa_config drop column boasvindas_ativo;

alter table public.wa_config add column if not exists boasvindas_ativo boolean not null default true;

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
  v_bv boolean;
  n_bv int := 0; n_es int := 0; n_ri int := 0; n_pe int := 0; n_vo int := 0; n_ba int := 0; n_ex int := 0; n_tmp int;
begin
  perform pg_advisory_xact_lock(hashtext('relacionamento_rodar_dia'));
  -- auto_ativo desligado: esfriando fica 'barrado'. Boas-vindas tem interruptor proprio (boasvindas_ativo).
  select coalesce(auto_ativo, false), boasvindas_ativo into v_auto, v_bv from wa_config where id = 1;
  v_auto := coalesce(v_auto, false); v_bv := coalesce(v_bv, false);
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
    where v_bv and p.primeira >= p_hoje - 7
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
    -- o celular costuma chegar no cadastro depois da 1a recarga: nao grava nada e tenta de novo ate completar 7 dias.
    continue when v_motivo = 'sem celular';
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

-- Proximo da fila automatica: aviso de cashback na frente (vale so no dia), o resto por ordem de chegada.
-- Com auto_ativo desligado, so as boas-vindas saem.
create or replace function public.wa_pegar_proximo_auto()
returns setof public.wa_disparos
language sql
security definer
set search_path = public, pg_temp
as $$
  update public.wa_disparos d set status = 'processando'
  where d.id = (
    select w.id from public.wa_disparos w
    cross join (select auto_ativo, boasvindas_ativo from public.wa_config where id = 1) c
    where w.campanha like 'auto-%' and w.status = 'pendente'
      and case when w.campanha like 'auto-boasvindas@%' then c.boasvindas_ativo else coalesce(c.auto_ativo, false) end
      and not exists (select 1 from public.wa_optout o where o.chave = public.wa_chave_tel(w.telefone))
    order by (w.campanha like 'auto-cashback@%') desc, w.created_at, w.id
    limit 1 for update of w skip locked)
  returning d.*
$$;

revoke all on function public.relacionamento_rodar_dia(date) from public, anon, authenticated;
revoke all on function public.wa_pegar_proximo_auto() from public, anon, authenticated;
