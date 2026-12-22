# Seguros e garantias (vencimentos) — desenho

Data: 21/12/2026 · Status: aprovado pelo usuário em 21/12 (depois de ver a prévia das telas)
Prévia das telas (dados de exemplo): https://claude.ai/artifact/FsipVbPbrZX5yjLpzdMZzs

## Por quê

Hoje nenhum lugar da Nova guarda **quando** um seguro ou uma garantia vence. Seguro só aparece como
custo (categoria "Seguro" em Custos da matriz, ex.: seguro do Aurora DC); garantia de equipamento e de
serviço não aparece em lugar nenhum. O risco é duplo: (1) seguro vencer sem renovar e o carregador
ficar descoberto; (2) pagar um conserto que estava na garantia do fabricante ou de quem fez a obra.

Vale para a UBY e para a P3 (prestadora de serviço da UBY, tela "P3 Solar · gestão" na Nova).
Decisão do usuário: **um cadastro só, na Nova**, com o campo empresa UBY/P3 (não o painel Streamlit).

Sucesso = (1) todo seguro e garantia vigente está cadastrado com vencimento e documento;
(2) a equipe é avisada no celular com antecedência, sem precisar abrir o app; (3) quem abre a página
de um carregador vê na hora se ele está na garantia e com quem acionar.

## Objetivos / não-objetivos / anti-objetivos

- **Objetivos:** cadastro de seguros, garantias de equipamento e garantias de serviço (UBY e P3);
  prazos visíveis na Central de avisos; notificação no celular antes de vencer (marcos por tipo, abaixo);
  renovar sem perder o histórico; carimbo "em garantia" na página do carregador; recorte da P3 na tela P3.
- **Não-objetivos (v1):** controlar o pagamento do seguro (o custo continua em Custos da matriz e em
  Contas a pagar); pedir cotação automática a seguradoras; ler a apólice em PDF automaticamente;
  e-mail ou WhatsApp; mostrar esses itens a cotista ou área parceira; importar em lote.
- **Anti-objetivos (falha mesmo funcionando):** notificação repetida todo dia pelo mesmo item (vira
  ruído e a equipe desliga); o mesmo vencimento chegar em duas notificações no mesmo dia (resumo diário
  + esta); item da P3 aparecer para perfil que não é da equipe interna; quebrar o resumo diário ou o
  aviso do robô que já existem na função de notificações.

## O que já existe (e será reaproveitado)

- **Central de avisos** (`docs/nova/app/views/avisos.js`): seções por prazo para contas a pagar
  (vencidas, hoje, 3 dias, 7 dias, mês…), contas a receber e "Outros avisos" do motor. A nova seção
  entra aqui, no mesmo visual (`section`, `section-head`, selos `bad`/`warn`).
- **Função de notificações** (`supabase/functions/uby-push/index.ts`, v7): ações de agendamento
  autenticadas pelo cabeçalho `x-uby-cron` (senha em `uby_cron_keys`, nome `uby-push`): `diario`
  (resumo de contas) e `robo` (robô parado). Envia só para a equipe interna (`PERFIS_INTERNOS` =
  admin, engenharia), conferindo o perfil a cada envio (`destinatarios`).
- **Padrão do alerta do robô** (`supabase/robo_alerta_20261219.sql`): tabela de estado só para a
  função (RLS ligado, `revoke` de anon/authenticated) + `cron.schedule` copiando o cabeçalho do job
  `uby-push-resumo-diario` e trocando só a ação. O novo agendamento segue esse molde.
- **Página do carregador**: rota `#/parametros/carregador/<workId>|<station>` (chave usada em
  `avisos.js`, `financeiro.js`, `lancamentos.js`). O vínculo do item com o carregador usa a mesma
  chave (`work_id` + `station`), como em `financeStations`.
- **Menu** (`docs/nova/app/shell.js`): rotas em `GROUPS` e painéis com abas em `NAV`; o grupo
  "P3 · PRESTADORA" tem hoje só a rota `p3`.
- **Anexos**: a Nova já sobe arquivos para o Storage (bucket `finance-documents`, em `core/dados.js`).
- **Gravação liberada por rota**: `SCOPE_BY_ROUTE` em `docs/nova/app/core/dados.js`; a rota nova
  precisa de uma entrada ali para poder gravar na tabela nova.
- **Testes**: `scripts/test_*.js` (ex.: `test_push_robo_alerta.js`, `test_relacionamento_sql.js`).

## Caminhos considerados

- **A. Tabela própria + aviso diário no celular pelo servidor** — escolhido pelo usuário.
  Tabela nova, tela nova, seção na Central de avisos, carimbo no carregador e uma ação nova na função
  de notificações rodando uma vez por dia. Custo: rodar um SQL e publicar a função de novo (como no
  alerta do robô). É o único que avisa sem ninguém abrir o app, que é o motivo da ideia.
- **B. Igual ao A, sem notificação no celular.** Só o SQL; mas o aviso depende de alguém abrir a
  Central nas semanas certas. Descartado pelo usuário (a notificação pode vir depois, mas é o centro).
- **C. Pendurar a vigência no custo "Seguro" de Custos da matriz.** Sem tabela nova, mas garantia não
  tem custo lançado e os itens da P3 não estão na matriz da UBY. Descartado.

## O desenho

### Cadastro (um item = um seguro ou uma garantia)

| Campo | Obrigatório | Observação |
|---|---|---|
| Tipo | sim | Seguro · Garantia de equipamento · Garantia de serviço |
| Quem garante | sim | seguradora, fabricante, empreiteira (texto) **ou a P3**, quando é a P3 que dá a garantia |
| Quem está coberto | sim | **UBY**, **P3** ou um cliente (texto livre: cliente da P3 pode não existir na Nova) |
| Descrição | sim | ex.: "Seguro dos carregadores do Aurora", "Garantia WEG do DC 60 kW" |
| Abrangência | não | um ou mais carregadores, uma ou mais obras inteiras, ou **toda a rede** de quem está coberto; mesma chave da página do carregador (`work_id` + `station`) |
| Contato para acionar | não | telefone, e-mail ou site do sinistro / assistência |
| Nº da apólice / nº de série / NF | não | |
| Início da vigência | sim | |
| Vencimento | sim | o formulário aceita "início + prazo em meses" e calcula o vencimento |
| Cobertura / valor | não | valor segurado ou o que a garantia cobre, texto curto |
| Documento | não | PDF da apólice, termo de garantia ou nota fiscal |
| Responsável | não | quem cuida da renovação |
| Observação | não | |
| Situação | automática | ver abaixo |

**Empresa (filtro UBY / P3):** o item é da UBY ou da P3 quando ela aparece em qualquer um dos dois
lados. Ex.: instalação de um carregador UBY feita pela P3 = **um item só** (garante P3, coberta UBY);
aparece no filtro UBY e no filtro P3, sem duplicar na tela, nos avisos nem na notificação.

**Situação:**
- **Seguro** (renova-se): *vigente* (mais de 90 dias) · *vence em até 90* · *até 30* · *até 7* ·
  *vencido* (fica assim até alguém renovar ou encerrar).
- **Garantia** (normalmente só acaba): *vigente* · *até 90* · *até 30* · *até 7* · *expirada*
  automaticamente no dia seguinte ao vencimento, sem lembrete depois. Dá para renovar (garantia
  estendida), mas não é esperado.
- Para os dois: *renovado* (substituído por um novo) · *encerrado* (não vai renovar: equipamento
  vendido, apólice cancelada). Renovado, encerrado e expirada saem dos avisos.

**Renovar:** abre o formulário já preenchido com o novo início = vencimento anterior; ao salvar, cria
um item novo ligado ao anterior, e o anterior vira *renovado*. A tela mostra o histórico das vigências.

### Tela "Seguros e garantias" (rota nova)

```
Seguros e garantias                               [ + Novo ]
Empresa: (Todas) UBY  P3     Tipo: Todos ▾    [ ] mostrar renovados/encerrados

 3 vencem em 30 dias · 1 vencido · 14 vigentes

 SITUAÇÃO      ITEM                              ONDE              VENCE        
 ● vencido     Seguro carregadores Aurora (UBY)  Aurora · todos    10/12/2026   [Renovar]
 ● até 7       Instalação Cond. Jardins (P3 → cliente)  Cond. Jardins  27/12/2026   [Abrir]
 ● até 30      Garantia WEG DC 60 kW (UBY)       Aurora · DC       15/01/2027   [Abrir]
 ● até 90      Instalação Aurora AC (P3 → UBY)   Aurora · AC       02/03/2027   [Abrir]
   vigente     Seguro equipamentos (P3)          toda a rede P3    03/09/2027   [Abrir]
```

Ordenada pelo vencimento mais próximo. Clicar abre o detalhe com os campos, o documento, o contato
para acionar e o histórico das vigências.

### Central de avisos

Seção nova "Seguros e garantias", depois das contas a pagar: seguros vencidos (não renovados nem
encerrados) e os itens que vencem em até 90 dias, em grupos *Vencidos · até 7 dias · até 30 dias · até
90 dias*, cada linha com link para o item. Entram só os itens em que **a UBY ou a P3 está coberta**;
garantias que a P3 dá a clientes ficam na tela de seguros e garantias e no bloco da tela P3.
UBY e P3 juntos, com a empresa marcada na linha.
Esses itens **não** entram na lista de "Outros avisos" do motor nem no resumo diário de contas, para
não repetir a notificação.

### Tela P3

Na tela "P3 Solar · gestão", um bloco curto "Seguros e garantias da P3" com o que vence em até 90 dias
e o link para a tela completa já filtrada em P3. No painel "P3 · PRESTADORA" do menu, uma aba
"Seguros e garantias" abrindo a tela filtrada.

### Página do carregador

Linha no topo: "Em garantia até dd/mm/aaaa · <quem garante> · <contato>" e "Seguro: <seguradora> até
dd/mm/aaaa". Vale o item que cobre aquele carregador por qualquer caminho da abrangência (o próprio
carregador, a obra inteira ou toda a rede). A cobertura é lida **pelas datas** (a vigência inclui
hoje), não pela situação: um seguro renovado antes da hora continua mostrando a apólice que está valendo.
Seguro que venceu sem renovar: cartão vermelho "Seguro vencido em dd/mm/aaaa · <seguradora> · renovar" (aprovado na prévia).
Sem nada cadastrado: "Sem garantia nem seguro cadastrados", com link para cadastrar.
Aparece nas duas páginas do carregador: `#/parametros/carregador/…` e `#/financeiro/estacao/…`
(a que `UBY.stationHref` abre).

### Notificação no celular (ação nova `vencimentos` na função de notificações)

- Agendamento diário pela manhã (ex.: 8h de Brasília), no mesmo molde do `uby-push-robo`.
- A função lê a tabela direto no servidor (não depende de a tela ter sido aberta).
- Avisa um item **só nos marcos**, que dependem do tipo:
  - **Seguro:** quando faltam 30 dias, quando faltam 7 dias e no dia do vencimento; vencido que
    continua sem renovar nem encerrar: lembrete **uma vez por semana** (segunda-feira).
  - **Garantia em que a UBY ou a P3 está coberta:** só quando faltam 30 dias ("último mês para
    acionar <quem garante>"). Depois expira sozinha, sem lembrete.
  - **Garantia que a P3 dá a um cliente:** sem notificação.
  - O marco de 90 dias aparece só na Central de avisos.
- Uma notificação por dia no máximo, juntando os itens do dia (ex.: "UBY · 2 vencimentos: Seguro
  Aurora vence em 7 dias; Garantia instalação Jardins (P3) vence hoje"). Toque abre a tela de seguros
  e garantias.
- Cada item guarda o último marco avisado, para não repetir se o agendamento rodar duas vezes.
  Se o servidor ficar um dia sem rodar, o marco perdido é avisado no dia seguinte (o marco é "faltam
  ≤ 30", não "faltam exatamente 30").
- Mesmos destinatários das outras notificações: equipe interna (admin e engenharia).
- Teste sem enviar, como no robô: `{"action":"vencimentos","simular":true}`.

### Quem vê e quem edita

Ver e editar: equipe interna (perfis admin e engenharia), os mesmos que recebem as notificações.
Cotista e área parceira não veem a tela, a seção nem o carimbo. *(Decisão minha: o desenho não exige
mais restrição que isso; dá para separar "edita só admin" depois.)*

### Publicação

Igual ao alerta do robô: rodar um SQL novo no Supabase (tabela, permissões, agendamento) e publicar a
função de notificações de novo (v8). O site atualiza pelo push na `master`, como hoje.

## Decisões minhas, após a revisão (para o usuário conferir)

1. **Seguro e garantia têm ciclos diferentes.** Seguro: avisos aos 30, aos 7 e no dia, e lembrete
   semanal enquanto vencido. Garantia: aviso só aos 30 dias e expira sozinha. Garantia que a P3 dá a
   cliente: sem notificação. Motivo: garantia normalmente não se renova; com o ciclo do seguro, cada
   uma viraria um lembrete semanal eterno.
2. **Um item pode cobrir vários carregadores, obras inteiras ou toda a rede.** Motivo: uma apólice da
   frota inteira é caso real, e com um vínculo só os outros carregadores apareceriam "sem seguro".
3. **"Quem garante / quem está coberto" no lugar de "empresa + sentido".** Motivo: a instalação de
   carregador UBY pela P3 fica num item só, visível para as duas, sem aviso duplicado.

## Decisões deixadas ao construtor

- Nome da tabela e das colunas; onde gravar o último marco avisado (coluna no item ou tabela à parte).
- Onde o documento é guardado no Storage (bucket novo ou pasta no existente), desde que só a equipe
  interna leia.
- Posição exata da tela no menu da UBY (painel e aba) e o id da rota.
- Onde ficam as regras puras (situação, grupos, marcos) para serem testadas em `scripts/test_*.js` sem
  navegador, e reaproveitadas pela tela e pela função.
