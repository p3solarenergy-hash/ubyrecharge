-- Aviso no celular quando o robô das recargas (Spott/Raio) para ou dá erro.
-- Peças: esta tabela (última situação avisada), a ação "robo" da função uby-push (v6)
-- e o agendamento abaixo (de hora em hora, no minuto 37, depois da rodada do minuto 7).
-- A função lê a última rodada de cada plataforma em app_audit_log (acao = importacao_automatica),
-- a mesma que o selo "Plataformas ✓ há X min" do topo da plataforma.
-- Teste sem enviar nada: chame a função com {"action":"robo","simular":true}.

create table if not exists public.uby_robo_alerta (
  id int primary key default 1 check (id = 1),
  chave text not null default 'ok',   -- 'ok' ou ex.: 'Spott:parado|Raio:erro'
  enviado_em timestamptz
);
-- Só a função (service role) lê e grava.
alter table public.uby_robo_alerta enable row level security;
revoke all on public.uby_robo_alerta from anon, authenticated;

-- Mesmo cabeçalho do resumo diário (uby-push-resumo-diario); só muda a ação.
select cron.unschedule('uby-push-robo') where exists (select 1 from cron.job where jobname = 'uby-push-robo');
select cron.schedule('uby-push-robo', '37 * * * *',
  (select replace(command, '{"action":"diario"}', '{"action":"robo"}') from cron.job where jobname = 'uby-push-resumo-diario'));
