# Relacionamento ativo com clientes — plano de implementação

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Objetivo:** enviar boas-vindas e lembretes de "esfriando" automaticamente por WhatsApp e transformar
"risco" e "perdido" num relatório que o dono aprova em lote.

**Arquitetura:**
- Uma rotina SQL diária (pg_cron) calcula o status de cada cliente pela mesma régua do painel e registra
  as mudanças de etapa em `cliente_relacionamento`. Ela também enfileira em `wa_disparos`.
- O `wa-disparo` (Z-API) ganha uma via automática, que tem prioridade sobre a campanha manual e divide o
  mesmo ritmo com ela.
- O `wa-painel` ganha ações para uma nova tela "Relacionamento" (aprovar, descartar, ligar e desligar).

**Tecnologias:** Postgres 17 (Supabase) com PL/pgSQL e pg_cron; Edge Functions em Deno/TypeScript;
site estático em JS puro (`docs/nova`); testes em Node 22 (`node scripts/test_*.js`) e Postgres 16 local.

**Desenho:** `docs/superpowers/specs/2026-12-14-relacionamento-ativo-clientes-design.md`

**Desvio deliberado do desenho:** o desenho cria `auto_ativo` com padrão `true`; este plano cria como
`false`, e é o usuário quem liga o interruptor depois de ver o primeiro relatório. O motivo é a segurança
no lançamento.

## Restrições globais

- Projeto Supabase: `csxafzuaqbbsbdatuhrd`. Nada é aplicado em produção antes da Tarefa 7, que exige o "pode subir" explícito do usuário.
- Régua de status (cópia fiel de `statusLimits` em `docs/nova/app/analytics-core.js:463`):
  - Fixo: ativo ≤30, esfriando ≤60, risco ≤90, acima disso perdido.
  - Com 3 ou mais dias com recarga e intervalo (mediana entre dias distintos) > 0, cada limite vira
    `min(fixo, max(mínimo, ceil(fator × intervalo)))`, com ativo [2, 7], esfriando [3, 10], risco [8, 30].
- Recarga válida (aproximação SQL de `isExecutedCharge` + `revenue > 0`): `energy_kwh > 0.2`, `revenue > 0`
  e não (`duration_seconds` entre 1 e 287 com `energy_kwh < 1`).
- Chave do cliente: `email:<email minúsculo>` se o e-mail tiver `@`; senão `phone:<só dígitos>`. É a mesma do
  `cadastrar_clientes_das_recargas`.
- Chave de telefone: `wa_chave_tel()` (DDD + 8 últimos dígitos). Telefone de envio = `55` + DDD + número.
  Se a sessão não tiver telefone, ele vem de `recharge_customers` pelo e-mail.
- Dias sem recarga contam a partir de `p_hoje`, que por padrão é a data de Brasília.
- Limites:
  - 1 mensagem automática a cada **14 dias** por telefone, contando `wa_disparos.enviado_em` e
    `wa_respostas` com `de_nos`;
  - boas-vindas expira depois de **7 dias** pendente;
  - limite automático de **20 por dia**;
  - a rotina não envia nada se a recarga mais recente da base tiver mais de **2 dias**.
- Campanhas automáticas:
  - o texto fica em `wa_campanhas` com os nomes `auto-boasvindas`, `auto-esfriando`, `auto-risco` e
    `auto-perdido`;
  - a fila usa `campanha = '<base>@AAAA-MM-DD'`, um por dia. Isso é necessário porque `wa_disparos` tem
    `unique (campanha, telefone)` e o mesmo cliente pode voltar a esfriar;
  - a base é `split_part(campanha, '@', 1)`.
- Os textos são exatamente os da seção 4 do desenho, e todos contêm "SAIR".
- Lançamento:
  - `wa_config.auto_ativo` é criado como `false`;
  - a primeira rodada só grava a linha de base, sem enfileirar;
  - o usuário liga o interruptor na tela depois de ver o primeiro relatório.

## Foco da revisão

1. **Cliente antigo com outra identidade** (e-mail novo e telefone antigo) não pode receber boas-vindas.
   A trava por telefone e e-mail é testada na Tarefa 2.
2. **Rodar a rotina duas vezes no mesmo dia** não pode duplicar registros nem envios (Tarefa 2,
   `idempotente`).
3. **Campanha manual ativa e fila automática cheia ao mesmo tempo:** a automática sai primeiro, mas a
   manual não para e a soma respeita o intervalo (Tarefa 4).
4. **Cliente que pediu SAIR depois de entrar na fila automática** não recebe. Isso fica garantido em
   `wa_pegar_proximo_auto` (Tarefa 3).
5. **Aprovar um lote em que alguém voltou a carregar ou recebeu mensagem há menos de 14 dias:** essa
   pessoa é pulada com motivo, não enviada (Tarefa 3).

---

### Tarefa 1: trazer `wa-disparo` e `wa-painel` publicados para o repositório

**Arquivos:**
- Criar: `supabase/functions/wa-disparo/index.ts` (v6 publicada, sem mudanças)
- Criar: `supabase/functions/wa-painel/index.ts` (v3 publicada, sem mudanças)

- [ ] **Passo 1:** baixar o código com `mcp__Supabase__get_edge_function` (project `csxafzuaqbbsbdatuhrd`, slugs `wa-disparo` e `wa-painel`) e gravar como está.
- [ ] **Passo 2:** commit `"Supabase: wa-disparo v6 e wa-painel v3 publicados entram no repo (sem mudanças)"`.

### Tarefa 2: rotina diária SQL (status, etapas, fila)

**Arquivos:**
- Criar: `supabase/relacionamento_ativo_20261215.sql`
- Criar: `scripts/pg_local.js` (sobe um Postgres 16 temporário para testes)
- Teste: `scripts/test_relacionamento_sql.js`

**Interfaces que esta tarefa cria:**
- `public.relacionamento_status(p_dias int, p_intervalo numeric, p_ndias int) returns text` devolve `'ativo'|'esfriando'|'risco'|'perdido'`.
- `public.relacionamento_perfis(p_hoje date) returns table(customer_key text, nome text, primeiro_nome text, telefone text, chave_tel text, email text, ndias int, intervalo numeric, dias_sem int, primeira date, ultima date, local text, status text)`.
- `public.relacionamento_rodar_dia(p_hoje date default (now() at time zone 'America/Sao_Paulo')::date) returns jsonb`. O retorno é `{linha_base:bool, dados_atrasados:bool, boas_vindas:int, esfriando:int, risco:int, perdido:int, voltou:int, barrados:int, expirados:int}`.
- Tabela `public.cliente_relacionamento`:
  - colunas: `id bigserial pk, customer_key text not null, chave_tel text, etapa text not null check (etapa in ('linha_base','boas_vindas','esfriando','risco','perdido','voltou')), estado text not null default 'registrado' check (estado in ('registrado','aguardando','aprovado','descartado','barrado')), motivo text, disparo_id bigint references wa_disparos(id), dias_sem int, intervalo numeric, local text, criado_em timestamptz default now(), decidido_em timestamptz, decidido_por text`;
  - índice em `(customer_key, criado_em desc)`;
  - RLS ligado, sem nenhuma policy. Só a service role lê e escreve.
- Colunas novas:
  - `wa_config.auto_ativo boolean not null default false`;
  - `wa_config.auto_limite_dia int not null default 20`;
  - `wa_disparos.local text`.
- Linhas novas em `wa_campanhas`: `auto-boasvindas`, `auto-esfriando`, `auto-risco` e `auto-perdido`, com
  `titulo` e `mensagem` iguais aos textos do desenho e `on conflict (campanha) do nothing`.
- pg_cron `relacionamento-diario`, `'0 11 * * *'`, chamando `select public.relacionamento_rodar_dia()`.
  Fica dentro de um bloco `do $$ … $$` que só roda se o schema `cron` existir, para o teste local funcionar.

**Regras de `relacionamento_rodar_dia`, nesta ordem:**
1. Se `max(started_at)::date < p_hoje - 2`, grava no `app_audit_log` e retorna `dados_atrasados:true` sem fazer mais nada.
2. Se não existe nenhuma linha `linha_base`, grava uma `linha_base` por cliente e retorna `linha_base:true`.
   - Cada linha guarda o status atual em `motivo`.
   - Isso funciona como o "episódio aberto" de quem já está esfriando, em risco ou perdido, então essas
     pessoas não disparam no lançamento.
3. Marca como `expirado` os `wa_disparos` pendentes de `auto-boasvindas@%` criados há mais de 7 dias.
4. Etapa atual de cada cliente = a linha mais recente dele (`linha_base` conta pelo status gravado em `motivo`).
5. Cliente `ativo` com episódio aberto (etapa esfriando, risco ou perdido) recebe uma linha `voltou`.
6. Cliente que piorou de status em relação à etapa atual recebe uma linha com a nova etapa:
   - **esfriando:** se passa nas regras, enfileira em `auto-esfriando@<p_hoje>` e grava `disparo_id`;
     se não passa, grava `estado='barrado'` com o motivo `'sem celular'`, `'contato < 14 dias'` ou `'pediu SAIR'`;
   - **risco/perdido:** `estado='aguardando'`, sem enfileirar.
7. Boas-vindas vai para quem cumpre tudo isto:
   - `primeira >= p_hoje - 7`;
   - a primeira recarga é posterior à `linha_base`;
   - não tem nenhuma linha `boas_vindas`;
   - nenhuma sessão anterior com o mesmo `chave_tel` ou e-mail antes de `primeira`;
   - nenhum `wa_disparos`/`wa_respostas` anterior para essa `chave_tel`.

   Quem passa é enfileirado em `auto-boasvindas@<p_hoje>` (com `local` preenchido). Os barrados ficam
   registrados com o motivo.
8. Grava o resumo no `app_audit_log`, com `modulo 'clientes'` e `acao 'relacionamento_diario'`.

- [ ] **Passo 1: escrever `scripts/pg_local.js`.** Exporta `async startPg() -> {sql(text): string, stop()}`.
  - `initdb` vai num diretório temporário; `pg_ctl` sobe na porta 54329 com `-c listen_addresses=''` e
    socket no diretório temporário.
  - `sql()` roda `psql -X -A -t -v ON_ERROR_STOP=1` e devolve o stdout.
  - Os binários ficam em `/usr/lib/postgresql/16/bin`.
  - O teste é pulado com aviso se eles não existirem.
- [ ] **Passo 2: escrever o teste com falha** `scripts/test_relacionamento_sql.js`.
  - Monta stubs mínimos de `recharge_sessions`, `recharge_customers`, `wa_disparos` (com `unique (campanha, telefone)`), `wa_config` (com a linha id 1), `wa_campanhas`, `wa_optout`, `wa_respostas`, `app_audit_log` e `wa_chave_tel`, com as colunas do desenho.
  - Carrega o `.sql`.
  - Asserções:
    - **paridade:** para uma grade `dias ∈ {0,5,7,8,10,11,30,31,60,61,90,91}`, `intervalo ∈ {null,0,1,2,4,10,40}` e `ndias ∈ {1,2,3,8}`, `relacionamento_status` é igual a `UBY_ANALYTICS_CORE`'s `statusFor`. `statusFor` já é exportado por `UBY_ANALYTICS_CORE`.
    - **linha_base:** a 1ª rodada retorna `linha_base:true` e não deixa nenhuma linha em `wa_disparos`.
    - **boas-vindas:** um cliente novo, com a 1ª recarga em `p_hoje-1`, gera 1 linha em `auto-boasvindas@<p_hoje>` com `local` e `primeiro_nome` capitalizado.
    - **trava de identidade:** um cliente com e-mail novo, mas telefone que já tinha sessão antes, não recebe boas-vindas.
    - **esfriando:** um cliente com intervalo de 4 dias e 9 dias sem recarga gera 1 envio. Se houver uma linha `wa_respostas de_nos` de 5 dias atrás, a linha fica `barrado` com motivo `'contato < 14 dias'`.
    - **risco:** gera `estado='aguardando'` e nenhum envio.
    - **voltou:** um cliente em esfriando que recarregou gera uma linha `voltou`, e na próxima piora gera envio de novo (em outra campanha diária).
    - **idempotente:** rodar duas vezes com o mesmo `p_hoje` não muda contagem nenhuma.
    - **dados_atrasados:** com a sessão mais recente em `p_hoje-3`, retorna `dados_atrasados:true` e não mexe em nada.
    - **expiração:** uma boas-vindas pendente criada há 8 dias vira `expirado`.
- [ ] **Passo 3:** `node scripts/test_relacionamento_sql.js`. O resultado esperado é FALHA, porque o arquivo `.sql` ainda não existe.
- [ ] **Passo 4:** escrever `supabase/relacionamento_ativo_20261215.sql` com as interfaces e regras acima.
  - Cabeçalho no padrão do cadastro diário: o que faz, horário e como desfazer
    (`cron.unschedule('relacionamento-diario')` e `drop` das funções, da tabela e das colunas).
  - Todas as funções `security definer set search_path = public`, com
    `revoke all … from public, anon, authenticated`.
- [ ] **Passo 5:** `node scripts/test_relacionamento_sql.js`. O resultado esperado é PASSAR, e `node scripts/test_client_trends.js` também deve continuar passando.
- [ ] **Passo 6:** commit dos três arquivos.

### Tarefa 3: aprovação em lote e fila automática (SQL)

**Arquivos:**
- Modificar: `supabase/relacionamento_ativo_20261215.sql`
- Teste: `scripts/test_relacionamento_sql.js` (casos novos)

**Interfaces que esta tarefa cria:**
- `public.relacionamento_aprovar(p_ids bigint[], p_por text) returns jsonb` devolve `{enviados:int, pulados:int}`.
  - Só aceita linhas `estado='aguardando'` de etapa risco ou perdido.
  - Enfileira em `auto-<etapa>@<hoje>` e grava `estado='aprovado'`, `disparo_id`, `decidido_em` e `decidido_por`.
  - Pula a linha (`estado='barrado'` com motivo) quando o cliente já voltou, recebeu contato há menos de 14 dias, pediu SAIR ou não tem celular.
- `public.relacionamento_descartar(p_ids bigint[], p_por text) returns int` marca `estado='descartado'`.
- `public.wa_pegar_proximo_auto() returns setof wa_disparos`.
  - Faz o mesmo que `wa_pegar_proximo`, mas para `campanha like 'auto-%'`, ordenando por `created_at, id`.
  - Pula `wa_optout` e marca a linha como `processando`.

- [ ] **Passo 1:** acrescentar os testes:
  - aprovar 2 linhas de risco, sendo que uma voltou entre a rodada e a aprovação, resulta em `{enviados:1, pulados:1}`;
  - descartar muda o estado;
  - `wa_pegar_proximo_auto` ignora uma linha cujo telefone está em `wa_optout` e devolve a mais antiga;
  - a campanha manual não é tocada.
- [ ] **Passo 2:** rodar o teste. O resultado esperado é FALHA.
- [ ] **Passo 3:** implementar as três funções.
- [ ] **Passo 4:** rodar o teste. O resultado esperado é PASSAR.
- [ ] **Passo 5:** commit.

### Tarefa 4: `wa-disparo` com via automática

**Arquivos:**
- Criar: `supabase/functions/wa-disparo/regras.ts` (puro, sem imports)
- Modificar: `supabase/functions/wa-disparo/index.ts`
- Teste: `scripts/test_wa_disparo_regras.mjs`

**Interfaces que esta tarefa cria (`regras.ts`):**
- `campanhaBase(campanha: string): string` usa `split_part` por `@`.
- `montarTexto(modelo: string, primeiroNome: string | null, linkCode: string | null, local: string | null): string`.
  - Mantém o comportamento atual para `{nome}` e `{link}`.
  - `{local}` vira o local. Se o local vier vazio, remove a frase inteira "Obrigado por carregar com a gente em {local}!" (a linha que contém `{local}`).
- `escolherVia(c: {autoAtivo: boolean, autoHoje: number, autoLimite: number, manualAtivo: boolean, manualHoje: number, manualLimite: number}): ("auto" | "manual")[]` devolve a ordem de tentativa:
  - `["auto","manual"]` quando as duas podem;
  - só uma das duas quando só ela pode;
  - `[]` quando nenhuma pode.

- [ ] **Passo 1:** escrever o teste `scripts/test_wa_disparo_regras.mjs`, importando `../supabase/functions/wa-disparo/regras.ts` (o Node 22 remove os tipos):
  - `campanhaBase('auto-esfriando@2026-12-15') === 'auto-esfriando'`;
  - `montarTexto` com local vazio remove a linha do `{local}`;
  - `escolherVia` com auto no limite (20/20) devolve `['manual']`;
  - com os dois desligados devolve `[]`.
- [ ] **Passo 2:** `node scripts/test_wa_disparo_regras.mjs`. O resultado esperado é FALHA.
- [ ] **Passo 3:** implementar `regras.ts` e mudar `index.ts`.
  - O `index.ts` só para por inteiro quando `!cfg.ativo && !cfg.auto_ativo`. A checagem de horário, de intervalo e da Z-API continua igual.
  - Contar `autoHoje` (`campanha like 'auto-%'`, enviados hoje) e `manualHoje` (como hoje).
  - Para cada via em `escolherVia`, chamar `wa_pegar_proximo_auto` ou `wa_pegar_proximo(cfg.campanha)` e usar a primeira que devolver linha.
  - O texto e a imagem vêm de `wa_campanhas` pela `campanhaBase` da linha.
  - Fila automática vazia não desliga nada. Fila manual vazia desliga só `ativo`, como hoje.
  - 3 erros seguidos desligam `ativo` e `auto_ativo`.
- [ ] **Passo 4:** rodar o teste. O resultado esperado é PASSAR.
- [ ] **Passo 5:** commit.

### Tarefa 5: `wa-painel` com as ações de relacionamento

**Arquivos:**
- Modificar: `supabase/functions/wa-painel/index.ts`

**Interfaces que esta tarefa cria (ações do `wa-painel`, só administrador):**
- `relac_estado` devolve `{ok, auto:{ativo, limite, hoje, naFila}, ultimaRodada:{em, resumo}, aguardando:[{id, etapa, nome, telefoneFmt, diasSem, intervalo, local, contatoRecente:bool}], resultado30d:{porEtapa:{[etapa]:{enviados, lidos, clicaram, voltaram}}}}`.
  - `voltaram` = cliente com linha `voltou` até 14 dias depois do envio.
- `relac_aprovar {ids:number[]}` chama `relacionamento_aprovar(ids, user.email)`.
- `relac_descartar {ids:number[]}` chama `relacionamento_descartar`.
- `relac_auto {ativo:boolean}` atualiza `wa_config.auto_ativo`.
- A ação `publico` existente passa a devolver também `autoRecente` (quantos do público receberam mensagem automática nos últimos 14 dias), e a tela Envios mostra esse número ao lado do total (`docs/nova/app/views/envios.js`, só onde o total é exibido).
- A ação `ativar` existente passa a recusar `campanha like 'auto-%'`, com a mensagem "Campanhas automáticas não são ativadas aqui; use a tela Relacionamento."

- [ ] **Passo 1:** implementar as ações seguindo o padrão `must(...)` do arquivo.
- [ ] **Passo 2:** verificar a sintaxe com `node --experimental-strip-types --check supabase/functions/wa-painel/index.ts`. Se o import `npm:` atrapalhar, usar `npx -y esbuild supabase/functions/wa-painel/index.ts --loader:.ts=ts --format=esm --outfile=/dev/null --external:npm:*`. O resultado esperado é não ter erro de sintaxe.
- [ ] **Passo 3:** commit.

### Tarefa 6: tela "Relacionamento" no painel

**Arquivos:**
- Criar: `docs/nova/app/views/relacionamento.js`, com `UBY.register("relacionamento", { render })`
- Modificar: `docs/nova/index.html` (script depois de `envios.js`)
- Modificar: `docs/nova/app/views/clientes.js`: um botão "Relacionamento" no `cliTabs`, levando para `#/relacionamento`. Mexer só no `TABS`/toolbar, lendo por trecho.
- Teste: `scripts/test_relacionamento_view.js`

**Interfaces que esta tarefa cria:**
- `window.UBY_RELAC.agrupar(aguardando) -> {risco: Item[], perdido: Item[]}`, onde cada `Item` já traz um `rotulo` com o texto "N dias sem recarga (costumava X)", ou "N dias sem recarga" quando não há intervalo.

**O que a tela mostra:**
- O interruptor "Mensagens automáticas: ligado/desligado".
- Contadores: fila de hoje, enviados hoje e a última rodada (com o aviso "dados atrasados" quando for o caso).
- O relatório de aprovação, com as seções Risco e Perdido:
  - um checkbox por cliente, todos marcados;
  - quem tem `contatoRecente` aparece desmarcado e com o selo "recebeu mensagem há pouco";
  - os botões "Aprovar e enviar (N)" e "Descartar selecionados".
- A tabela Resultado de 30 dias por etapa.
- Fora de administrador, mostra a nota "Só administradores".
- Reaproveita o `api()` no mesmo padrão do `contato.js`: `functions.invoke("wa-painel")`.

- [ ] **Passo 1:** escrever o teste com falha (carrega a view com um `UBY` stub, como em `scripts/test_whatsapp_background_navigation.js`). Asserções:
  - `agrupar` separa risco de perdido;
  - o rótulo para `diasSem 24, intervalo 5` é "24 dias sem recarga (costumava 5)";
  - para `intervalo null` é "24 dias sem recarga".
- [ ] **Passo 2:** rodar o teste. O resultado esperado é FALHA.
- [ ] **Passo 3:** implementar a view, a inclusão no `index.html` e o botão em Clientes.
- [ ] **Passo 4:** rodar `node scripts/test_relacionamento_view.js` e `node scripts/test_whatsapp_background_navigation.js`. O resultado esperado é PASSAR.
- [ ] **Passo 5:** commit.

### Tarefa 7: subir para produção (com o "pode subir" do usuário)

- [ ] **Passo 1:** pedir confirmação ao usuário, listando o que muda em produção.
- [ ] **Passo 2:** `mcp__Supabase__apply_migration` com o conteúdo de `supabase/relacionamento_ativo_20261215.sql` (nome `relacionamento_ativo_20261215`).
- [ ] **Passo 3:** `mcp__Supabase__deploy_edge_function` para `wa-disparo` (`index.ts` + `regras.ts`, `verify_jwt:false`) e `wa-painel` (`verify_jwt:true`).
- [ ] **Passo 4:** `select public.relacionamento_rodar_dia();`. O resultado esperado é `linha_base:true` e nenhuma linha `auto-%` em `wa_disparos`. Confirmar que `auto_ativo = false`.
- [ ] **Passo 5:** conferir que a campanha manual atual (`cashback-dez-2026`) continua saindo: depois de 20 minutos há um novo `enviado_em` nela, ou o motivo é horário/limite.
- [ ] **Passo 6:** avisar o usuário que, a partir do dia seguinte, a tela Relacionamento mostra a fila, e que é ele quem liga o interruptor.
