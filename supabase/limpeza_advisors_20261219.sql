-- Limpeza apontada pelos avisos do Supabase (Advisors) em 19/12/2026. Não muda quem acessa o quê.

-- 1) recharge_customers tinha duas políticas iguais para cada ação (uma em português, outra em inglês).
--    Postgres avalia todas as permissivas em cada consulta. Fica só a versão "recharge customers ...",
--    que usa (select private.can_access_obra_app()) e é calculada uma vez por consulta, não por linha.
drop policy if exists "clientes recarga select por perfil do app" on public.recharge_customers;
drop policy if exists "clientes recarga insert por perfil do app" on public.recharge_customers;
drop policy if exists "clientes recarga update por perfil do app" on public.recharge_customers;

-- 2) Chaves estrangeiras sem índice (apagar/alterar o registro apontado varre a tabela inteira).
create index if not exists cliente_relacionamento_disparo_id_idx on public.cliente_relacionamento (disparo_id);
create index if not exists obra_finance_reports_deleted_by_idx on public.obra_finance_reports (deleted_by);
create index if not exists uby_finance_documents_created_by_idx on public.uby_finance_documents (created_by);
create index if not exists uby_financial_matrix_updated_by_idx on public.uby_financial_matrix (updated_by);

-- Ficam como estão, de propósito:
-- - p3_creditos_uc e p3_obras_execucao (SECURITY DEFINER, chamáveis sem login): são a ponte com a
--   plataforma P3 e só respondem a quem manda a chave cujo sha256 está em ponte_p3.chave. A chave
--   precisa ser longa e aleatória (32+ caracteres); se for curta, troque-a.
-- - Tabelas com RLS ligado e sem política (wa_*, uby_push_*, uby_cron_keys ...): só as funções do
--   servidor (service role) usam; sem política = ninguém de fora lê. É o que se quer.
-- - Índices "nunca usados": o banco é novo e alguns servem a buscas raras (e-mail/telefone do cliente).
--
-- No painel (não dá por SQL): Authentication → Sign In / Providers → Email → ligar
-- "Prevent use of leaked passwords" (checa senhas vazadas no HaveIBeenPwned).
