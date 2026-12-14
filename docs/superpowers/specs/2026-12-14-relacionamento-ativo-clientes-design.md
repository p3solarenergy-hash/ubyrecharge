# Relacionamento ativo com clientes — desenho

Data: 14/12/2026 · Status: aprovado pelo usuário em 14/12

## Por quê

Hoje a Uby só fala com o cliente quando alguém abre o painel e clica: é reativa. Queremos ser ativos:
receber bem quem chega (benefícios, vantagens e onde está a rede) e perceber cedo quem está
diminuindo as recargas, pelo ritmo de cada um, para agir antes de perder o cliente.

Sucesso = (1) todo cliente novo recebe boas-vindas sem ninguém clicar; (2) quem esfria recebe um
lembrete sozinho; (3) quem entra em risco aparece numa fila diária para contato pessoal; (4) dá para
ver quantos voltaram a carregar depois do contato.

## Objetivos / não-objetivos / anti-objetivos

- **Objetivos:** boas-vindas automáticas; régua de recuperação por etapa; fila diária "Ações do dia";
  medir retorno após contato.
- **Não-objetivos (v1):** oferta/cupom automático; e-mail; push; mudar a régua de status do painel;
  campanha automática para "perdido" (v1 só lista; disparo continua pela tela Envios).
- **Anti-objetivos (falha mesmo funcionando):** cliente receber mensagem repetida ou em excesso;
  mandar para quem pediu SAIR; bloquear o número do WhatsApp por ritmo alto; uma campanha manual
  parar as mensagens automáticas (ou o contrário); mandar boas-vindas para os ~870 clientes antigos.

## O que já existe (e será reaproveitado)

- **Status por ritmo** (`docs/nova/app/analytics-core.js`, `statusLimits`/`statusFor`, ~linha 463):
  quem tem 3+ dias com recarga usa a mediana do intervalo: ativo ≤ max(7, 2×), esfriando ≤ max(10, 3×),
  risco ≤ max(30, 8×), sempre limitado ao teto fixo 30/60/90 dias; quem tem 1–2 dias usa só o teto fixo.
  "Passou de 2× o normal" = **esfriando**. É a mesma régua da aba Clientes.
- **Envio WhatsApp via Z-API**: função `wa-disparo` (só publicada no Supabase, não está no repo),
  chamada pelo pg_cron a cada minuto; envia 1 mensagem por chamada da fila `wa_disparos`, respeitando
  `wa_config` (horário 8–20h, limite/dia 40, intervalo 15 min + até 5 min aleatórios), `wa_optout`
  (SAIR), link pessoal rastreado (`{link}`), entregue/lido/clicou (via `wa-webhook`).
  Limitação: trabalha só com **uma campanha** (`wa_config.campanha`) e se **desliga** quando a fila acaba.
- **Cadastro diário** de clientes (`supabase/cadastro_clientes_das_recargas_20261213.sql`, pg_cron 21h UTC).
- Dados: `recharge_sessions` (4.501 sessões, todas com telefone), `recharge_customers` (926).
  Volume: ~45–55 clientes novos/semana (~7/dia).
- Site público `ubyrecharge.net.br` com seções `#pontos` (mapa da rede), `#cashback`, `#clube`, `#app`.

## Abordagens consideradas

- **A. Via de relacionamento dentro do `wa-disparo` (escolhida).** Rotina diária no banco põe
  boas-vindas e lembretes na mesma fila; o `wa-disparo` ganha uma via automática sempre ligada além
  da campanha manual. Reaproveita número, ritmo, SAIR, link rastreado e status de entrega.
  Custo: alterar o `wa-disparo` (trazer o código para o repo primeiro).
- B. Função de envio separada. Não mexe no existente, mas dois robôs no mesmo número sem ritmo
  combinado (risco de bloqueio) e regras duplicadas. Descartada.
- C. Só fila diária para aprovação humana. Mais seguro, mas volta a depender de alguém lembrar —
  contradiz o objetivo. Descartada.

O usuário escolheu **A**.

## Desenho

### 1. Etapas e o que acontece

| Etapa | Quando | Ação | Automático? |
|---|---|---|---|
| Boas-vindas | 1ª recarga da história do cliente, a partir da data de lançamento | WhatsApp de boas-vindas no dia seguinte (janela 8–20h) | sim |
| Esfriando | cliente entra em "esfriando" | lembrete leve | sim |
| Risco | cliente entra em "risco" | entra no **relatório de aprovação**; o dono aprova o lote e a via automática envia a mensagem "risco" | aprovação em lote |
| Perdido | cliente entra em "perdido" | mesmo relatório de aprovação, com a mensagem "perdido" | aprovação em lote |

**Decisão do usuário (14/12):** ninguém fará contato pessoal. Risco e perdido viram um relatório que o
dono revisa e aprova em lote (pode desmarcar clientes); aprovados vão para `wa_disparos` nas campanhas
`auto-risco`/`auto-perdido`, saindo pela via automática com o mesmo ritmo e limite. Sem oferta na v1:
boas-vindas é só apresentação.

Regras gerais:
- **Uma vez por episódio:** cada etapa dispara no máximo uma vez enquanto o cliente não voltar a
  carregar. Ao recarregar, o episódio fecha e ele pode entrar de novo em esfriando no futuro.
- **Boas-vindas só uma vez na vida** do cliente.
- **Intervalo mínimo de 14 dias** entre mensagens automáticas para o mesmo cliente (qualquer via,
  inclusive campanhas manuais registradas em `wa_disparos`).
- **SAIR**: nunca envia (já garantido por `wa_pegar_proximo` + `wa_optout`).
- **Sem retroativo:** no lançamento, ninguém recebe boas-vindas por recarga antiga; esfriando só
  dispara para quem *entrou* em esfriando a partir do lançamento (marca-se o estado atual de todos
  como "já visto" na primeira rodada).

### 2. Rotina diária (banco)

Nova função SQL `public.relacionamento_rodar_dia()`, agendada no pg_cron às 11h UTC (8h Brasília),
depois do cadastro diário e antes da janela de envio:
1. Calcula por cliente (chave = e-mail, senão telefone só dígitos — mesma regra de
   `clientKeyFromCharge`): dias com recarga, mediana do intervalo entre dias, dias desde a última,
   1ª recarga, local principal, telefone e primeiro nome. Considera só sessões válidas
   (mesmo critério de `valid` do painel; o construtor confirma o critério exato em `motor-api.js`).
2. Classifica com a **mesma régua** de `statusLimits` (porta fiel para SQL).
3. Registra mudanças de etapa em nova tabela **`cliente_relacionamento`** (histórico):
   `id, customer_key, etapa (boas_vindas|esfriando|risco|perdido|voltou), criado_em,
   disparo_id (fk wa_disparos, nulo se não enviou), motivo_nao_enviou, dias_sem_recarga,
   intervalo_tipico`.
4. Para boas-vindas e esfriando que passam nas regras, insere em `wa_disparos` com
   `campanha = 'auto-boasvindas'` ou `'auto-esfriando'`, `status = 'pendente'`, `link_code` novo.
5. Grava resumo em `app_audit_log` (mesmo padrão do cadastro diário).

Também detecta **"voltou"**: cliente com episódio aberto (esfriando/risco/perdido) que recarregou →
fecha o episódio e registra `voltou` (base da medição de retorno).

### 3. `wa-disparo` com duas vias

- Trazer o código publicado (v6) para `supabase/functions/wa-disparo/index.ts` sem mudanças (commit
  próprio), depois alterar:
- A cada chamada, se `wa_config.auto_ativo` (nova coluna, padrão true), tenta primeiro a fila
  automática (`campanha like 'auto-%'`, mais antiga primeiro); se vazia, segue para a campanha manual
  como hoje.
- Ritmo (horário, intervalo entre envios) **compartilhado** entre as vias — o intervalo já é medido
  contra o último envio de qualquer campanha.
- Limite diário próprio da via automática: `wa_config.auto_limite_dia` (padrão 20). O limite da
  campanha manual continua contando só a campanha manual.
- Fila automática vazia **não desliga** nada; só a campanha manual mantém o comportamento atual.
- Texto e imagem de cada via vêm de `wa_campanhas` (linhas `auto-boasvindas`, `auto-esfriando`),
  editáveis na tela Envios. Novo placeholder `{local}` (local principal do cliente), guardado em nova
  coluna `wa_disparos.local`. `{link}` mantém o destino atual (`nova/beneficio.html`, rastreado); ver seção 4.
- 3 erros seguidos continuam desligando **tudo** (problema é do número, não do cliente).

### 4. Textos aprovados pelo usuário em 14/12 (editáveis depois na tela Envios)

`{link}` é o link pessoal rastreado do `wa-disparo`. O destino padrão `nova/beneficio.html` (parceiros
do Clube) serve para todos os textos. O mapa vai como texto fixo `ubyrecharge.net.br/#pontos`. Assim
**não é preciso** criar a coluna `wa_campanhas.link_url`.

Regras do usuário para os textos:
- não citar horários nem nomes de pontos, porque a rede muda e vai ter pontos de rua;
- não citar a SPOTT, porque vão entrar outras formas de recarregar;
- no Clube UBY falar só dos descontos em parceiros (os pontos ainda não valem nada);
- não falar de cafés;
- o cashback é campanha do mês e fica fora.

**auto-boasvindas**
> Oi, {nome}! Seja bem-vindo(a) à UBY Recharge ⚡
> Obrigado por carregar com a gente em {local}!
>
> Na UBY você encontra recarga rápida DC e recarga AC em vários pontos de Londrina, e a rede não para de crescer.
> 🎁 E quem carrega na UBY faz parte do Clube UBY, com descontos exclusivos em lojas e serviços parceiros. Veja a lista de parceiros: {link}
>
> Nossos pontos no mapa: ubyrecharge.net.br/#pontos
> Qualquer coisa nos carregadores, é só chamar aqui.
> Para não receber mais mensagens, responda SAIR.

**auto-esfriando**
> Oi, {nome}! Aqui é da UBY Recharge ⚡
> Faz uns dias que você não carrega com a gente. Está tudo certo? Se algo não funcionou bem no carregador, me conta aqui que eu resolvo.
> Nossos pontos: ubyrecharge.net.br/#pontos
> Para não receber mais mensagens, responda SAIR.

**auto-risco** (só depois de aprovação)
> Oi, {nome}! Aqui é da UBY Recharge ⚡
> Sentimos sua falta nos nossos carregadores! Aconteceu alguma coisa? Sua opinião ajuda muito a gente a melhorar.
> Lembrando que no Clube UBY você tem descontos em parceiros: {link}
> Para não receber mais mensagens, responda SAIR.

**auto-perdido** (só depois de aprovação)
> Oi, {nome}! Aqui é da UBY Recharge ⚡
> Faz tempo que você não carrega com a gente e sentimos sua falta! Temos um cupom de boas-vindas de volta à UBY esperando por você. É só responder esta mensagem que a gente te passa.
> Confira nossos pontos: ubyrecharge.net.br/#pontos
> Para não receber mais mensagens, responda SAIR.

**Em aberto, mas não bloqueia a implementação:** quem entrega o cupom e quais são as regras dele.
Decidir antes de aprovar o primeiro lote de "perdido". As respostas chegam em Envios › Respostas.

### 5. Painel — aba "Ações do dia" (em Clientes)

Nova aba na view `docs/nova/app/views/clientes.js` (ou view própria registrada com `UBY.register`,
a critério do construtor para não inchar o arquivo gigante), lendo `cliente_relacionamento` +
`wa_disparos`:

```
Ações do dia — 14/12
[ Boas-vindas: 6 na fila · 5 enviadas ontem ]  [ Esfriando: 3 na fila ]  [ Risco: 8 p/ contato ]
Risco — falar hoje
  Maria S.   · 24 dias sem recarga (costumava 5) · Shopping X   [WhatsApp ▸]
  ...
Perdidos do mês: 12  [ver lista]
Resultado (últimos 30 dias): 41 contatos automáticos → 13 voltaram a carregar em até 14 dias (32%)
```

- O botão WhatsApp reaproveita o fluxo manual de `contato.js` (modelos sumiu/caiu/obrigado).
  Contato manual registrado conta para o intervalo de 14 dias.
- Interruptor "Mensagens automáticas: ligado/desligado" (`wa_config.auto_ativo`), só administrador.

### 6. Medição

"Voltou" = recarga em até 14 dias depois de um contato (automático ou manual). Mostrar por etapa:
enviados, entregues/lidos (já vêm do `wa-webhook`), clicaram, voltaram.

## Restrições

- Site estático (`docs/nova`, views registradas com `UBY.register`, rota por hash); dados via Supabase.
- Não ler arquivos gigantes inteiros (CLAUDE.md); `clientes.js`, `motor-api.js` só por trecho.
- Mudanças de banco em arquivo `.sql` versionado em `supabase/` com instruções de desfazer
  (padrão do cadastro diário).
- Mesmo número de WhatsApp; ritmo atual (15–20 min) comporta ~36–48 envios/dia no total, somando
  automático e campanha.

## Decisões de desenho

- A régua de status fica **duplicada em SQL e JS**. O teste deve comparar as duas com os mesmos casos.
- O horário de 8h Brasília e a janela de envio usam a configuração atual do `wa-disparo`.
- O limite automático de 20 por dia cabe com folga nos ~7 novos por dia mais os esfriando.
- "Perdido" na v1 só é listado.

## Respostas à revisão do construtor (fatos do Supabase de produção, 14/12)

- **Acesso:** temos acesso ao projeto `csxafzuaqbbsbdatuhrd` (Supabase MCP). Código publicado de
  `wa-disparo` (v6) e `wa-painel` (v3) lido; os dois entram no repo em `supabase/functions/` antes
  de qualquer mudança. `wa_pegar_proximo(p_campanha)` (SQL) escolhe o próximo `pendente` por `ordem`,
  pula `wa_optout` pela chave `wa_chave_tel` (DDD + 8 últimos dígitos) e marca `processando`.
  A via automática ganha uma função irmã `wa_pegar_proximo_auto()` (`campanha like 'auto-%'`,
  `order by created_at`) — a original não muda. Os 3 erros seguidos e a contagem do limite
  diário vivem no `wa-disparo`.
- **Contato manual fica em `wa_respostas` com `de_nos = true`**, gravado pelo `wa-painel`
  (`enviar_cliente`/`responder`). As campanhas ficam em `wa_disparos.enviado_em`. A regra dos 14 dias
  considera as duas, sempre pela chave de telefone.
- **Telefone:** sessões Spott trazem só e-mail, então o telefone vem de `recharge_customers` (mesma
  regra do `resolver` do `wa-painel`). Cliente sem telefone válido não entra na fila e fica
  registrado com `motivo_nao_enviou = 'sem celular'`.
- **Mensagens precisam conter "SAIR"**, regra que o `wa-painel` já exige ao salvar campanha. Os
  textos automáticos seguem a mesma regra.

### Decisões minhas para as outras dúvidas da revisão

- **Identidade, para não dar boas-vindas a cliente antigo:** chave igual à do cadastro diário, mais
  uma trava. Só recebe boas-vindas quem não tem nenhuma sessão anterior com o mesmo telefone (chave
  DDD+8) nem com o mesmo e-mail, e nunca recebeu nada em `wa_disparos`/`wa_respostas`. Não portamos
  o `unifyClientIdentity` na v1.
- **Dias sem recarga contam a partir de hoje.** Proteção contra dados atrasados: se a sessão mais
  recente de toda a base tiver mais de 2 dias, a rotina não enfileira nada e registra "dados
  atrasados" no `app_audit_log`. O teste SQL×JS usa a mesma data de referência nas duas.
- **Mensagem bloqueada ou atrasada:**
  - Limite do dia ou fora do horário: fica `pendente` e sai no próximo dia útil da janela.
  - Boas-vindas pendente há mais de 7 dias é cancelada (`status = 'expirado'`).
  - Esfriando barrado pela regra dos 14 dias não é enviado naquele episódio, porque o cliente já
    recebeu algo recente. Fica registrado com motivo.
- **O relatório de aprovação (risco/perdido) persiste** até o cliente ser aprovado (vira envio),
  desmarcado ("não enviar", registrado), contatado manualmente (`wa_respostas`) ou voltar a carregar.
  Estado `aguardando/aprovado/descartado` em `cliente_relacionamento`. Aprovação só por administrador.
- **Campanhas manuais não respeitam os envios automáticos** na v1 (não-objetivo). A tela Envios só
  mostra quantos clientes do público receberam mensagem automática nos últimos 14 dias.

## Fica a cargo do construtor

- O critério exato de sessão válida e a extração do primeiro nome (seguir o painel).
- Como contar o clique do `{link}` com destino por campanha.
- Se a aba vai dentro de `clientes.js` ou numa view própria.
- Os índices e a política RLS das tabelas novas (leitura só para administrador).
