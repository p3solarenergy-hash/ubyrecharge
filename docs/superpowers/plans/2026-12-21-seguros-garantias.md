# Seguros e garantias — plano de implementação

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Controle de vencimento de seguros e garantias (UBY e P3) na Nova: cadastro, tela, seção na Central de avisos, bloco na tela P3, carimbo nas páginas do carregador e notificação diária no celular.

**Architecture:** Tabela nova `public.uby_seguros` no Supabase (RLS só para a equipe interna), regras puras num módulo testável em Node (`core/seguros-regras.js`), acesso ao banco em `core/dados.js` com escopo de gravação próprio, um módulo de interface compartilhado (`app/seguros.js`) usado pela tela nova e pelas telas existentes, e uma ação `vencimentos` na função `uby-push` disparada por `pg_cron` uma vez por dia.

**Tech Stack:** JavaScript puro no navegador (IIFE + `window.UBY_*`), Supabase (Postgres 16, RLS, Storage, pg_cron, Edge Function Deno/TypeScript), testes em `scripts/test_*.js` com Node 22 (`assert`, `vm`, `scripts/pg_local.js`).

**Spec:** `docs/superpowers/specs/2026-12-21-seguros-garantias-design.md` (prévia aprovada: https://claude.ai/artifact/FsipVbPbrZX5yjLpzdMZzs)

## Global Constraints

- Textos da interface em pt-BR; datas na tela em `dd/mm/aaaa`.
- "Hoje" é sempre a data de Brasília (`America/Sao_Paulo`), no navegador e na função.
- Equipe interna = `public.profiles.perfil in ('admin', 'engenharia')` (mesma lista de `PERFIS_INTERNOS` em `uby-push`). Só ela lê e grava; cotista e área parceira não veem nada.
- Grupos da Central de avisos: *Vencidos* (só seguro), *até 7 dias*, *até 30 dias*, *até 90 dias*.
- Marcos da notificação: **seguro** quando faltam ≤ 30, ≤ 7 e 0 dias, e vencido sem renovar toda **segunda-feira**; **garantia** com UBY/P3 coberta só quando faltam ≤ 30 dias (e ≥ 0); **garantia dada a cliente** nunca. No máximo uma notificação por dia, destinatários = equipe interna.
- Item renovado ou encerrado sai dos avisos e da notificação; garantia vencida vira *expirada* sozinha.
- Seguros e garantias não entram em "Outros avisos" do motor nem no resumo diário (`diario`) da `uby-push`.
- Carimbo do carregador lido **pelas datas** (`inicio ≤ hoje ≤ vence`), não pela situação.
- Gravação só por `UBY_SUPABASE.comGravacao("seguros", …)`, liberada na rota `#/seguros…`.
- Testes novos são `scripts/test_*.js` (o CI roda `node --no-warnings scripts/test_*.js`); nenhuma dependência nova.
- Todo arquivo de `docs/nova/app/` alterado ganha `?v=` novo em `docs/nova/index.html`.
- `CLAUDE.md`: `parametros.js`, `motor-api.js`, `nucleo-recargas.js` e `clientes.js` nunca são lidos inteiros (Grep + Read com offset/limit).

## Review Focus

- **Nome do carregador com variações** ("UBY Recharge - Aurora DC" × "Aurora DC", acento, caixa): o carimbo tem que achar o item. Teste na Task 2 (`cobreCarregador`).
- **Renovação antecipada** (a nova vigência começa no futuro): o carimbo continua mostrando a apólice que vale hoje, e a Central não mostra a renovada. Teste na Task 2.
- **Aviso repetido ou acumulado no celular**: item cadastrado faltando 5 dias recebe só o aviso de 7 (não também o de 30), e o agendamento rodando duas vezes no mesmo dia não repete nada. Testes na Task 7.
- **Página de Parâmetros com formulário aberto**: a leitura dos seguros chega depois e não pode recarregar a tela (apagaria o que está sendo digitado). O carimbo entra por marcador, sem `UBY.rerender()`. Assertiva na Task 4.
- **Garantia que a P3 dá a cliente**: aparece no filtro P3 e no bloco da tela P3, mas nunca na Central nem no celular. Testes nas Tasks 2 e 7.

---

### Task 1: Banco — tabela, permissões, renovação, anexos e agendamento

**Files:**
- Create: `supabase/seguros_garantias_20261221.sql`
- Create: `supabase/SEGUROS_GARANTIAS.md` (como publicar: rodar o SQL no SQL Editor, publicar `uby-push` v8, push do site; teste sem enviar com `{"action":"vencimentos","simular":true}`)
- Test: `scripts/test_seguros_sql.js`

**Interfaces:**
- Produces: tabela `public.uby_seguros` com as colunas `id uuid pk default gen_random_uuid()`, `tipo text` (`'seguro' | 'garantia_equipamento' | 'garantia_servico'`), `descricao text not null`, `garante text not null`, `garante_p3 boolean not null default false`, `coberto text not null` (`'UBY' | 'P3' | 'cliente'`), `cliente text`, `toda_rede boolean not null default false`, `locais jsonb not null default '[]'` (lista de `{ "work_id": text, "station": text }`, `station = ''` = obra inteira), `contato text`, `numero text`, `inicio date not null`, `vence date not null`, `cobertura text`, `documento_path text`, `documento_nome text`, `responsavel text`, `observacao text`, `encerrado_em timestamptz`, `encerrado_motivo text`, `substitui_id uuid references public.uby_seguros(id)`, `renovado_por uuid references public.uby_seguros(id)`, `ultimo_marco text`, `ultimo_aviso_dia date`, `criado_em timestamptz default now()`, `criado_por uuid default auth.uid()`, `atualizado_em timestamptz default now()`.
- Produces: `private.uby_equipe_interna() returns boolean` (security definer, `search_path = ''`).
- Produces: `public.uby_seguro_renovar(p_antigo uuid, p_novo jsonb) returns uuid` (security invoker: RLS vale).
- Produces: bucket privado `uby-seguros`; job `uby-push-seguros` às `5 11 * * *` (8h05 de Brasília).

- [ ] **Step 1: Write the failing test** `scripts/test_seguros_sql.js`, no molde de `scripts/test_relacionamento_sql.js` (`startPg`, `pgDisponivel`, saída 0 com aviso se `SEGUROS_SKIP_PG=1`). Stubs antes do SQL: papéis `anon` e `authenticated`; `schema auth` com `auth.uid()` lendo `current_setting('test.uid', true)::uuid`; `public.profiles(id uuid primary key, perfil text)`; `schema storage` com `storage.buckets(id text primary key, name text, public boolean)` e `storage.objects(bucket_id text, name text, owner uuid)` com RLS ligado; `schema cron` com `cron.job(jobname text primary key, schedule text, command text)`, `cron.schedule(text, text, text) returns bigint` (insere ou troca a linha) e `cron.unschedule(text) returns boolean`; linha `uby-push-resumo-diario` com command `select net.http_post(url:='x', body:='{"action":"diario"}'::jsonb)`. Rodar o arquivo **duas vezes** (idempotente). Assertivas:

```js
assert.strictEqual(q(`select relrowsecurity from pg_class where relname = 'uby_seguros'`), 't');
// engenharia grava e lê; cotista não vê nem grava; anon não tem acesso
comoUsuario(ENG, `insert into uby_seguros (tipo, descricao, garante, coberto, inicio, vence) values ('seguro','Seguro Aurora','Seguradora A','UBY','2025-12-10','2026-12-10')`);
assert.strictEqual(comoUsuario(ENG, `select count(*) from uby_seguros`), '1');
assert.strictEqual(comoUsuario(COTISTA, `select count(*) from uby_seguros`), '0');
assert.throws(() => comoUsuario(COTISTA, `insert into uby_seguros (tipo, descricao, garante, coberto, inicio, vence) values ('seguro','x','y','UBY','2026-01-01','2027-01-01')`));
// regras da tabela
assert.throws(() => q(`insert into uby_seguros (tipo, descricao, garante, coberto, inicio, vence) values ('seguro','x','y','UBY','2026-02-01','2026-01-01')`)); // vence < inicio
assert.throws(() => q(`insert into uby_seguros (tipo, descricao, garante, coberto, inicio, vence) values ('garantia_servico','x','P3','cliente','2026-01-01','2027-01-01')`)); // cliente sem nome
assert.throws(() => q(`insert into uby_seguros (tipo, descricao, garante, coberto, inicio, vence) values ('outro','x','y','UBY','2026-01-01','2027-01-01')`));
// renovar: cria o novo ligado ao antigo, marca o antigo, não renova duas vezes
const novo = comoUsuario(ENG, `select uby_seguro_renovar((select id from uby_seguros where descricao='Seguro Aurora'), '{"inicio":"2026-12-10","vence":"2027-12-10","numero":"0045-2026"}')`);
assert.strictEqual(q(`select renovado_por::text from uby_seguros where descricao='Seguro Aurora' and substitui_id is null`), novo);
assert.strictEqual(q(`select tipo || '|' || garante || '|' || coberto || '|' || numero from uby_seguros where id = '${novo}'`), 'seguro|Seguradora A|UBY|0045-2026');
assert.throws(() => comoUsuario(ENG, `select uby_seguro_renovar((select id from uby_seguros where substitui_id is null and descricao='Seguro Aurora'), '{"inicio":"2026-12-10","vence":"2027-12-10"}')`));
// anexos e agendamento
assert.strictEqual(q(`select public::text from storage.buckets where id = 'uby-seguros'`), 'false');
assert.strictEqual(q(`select schedule from cron.job where jobname = 'uby-push-seguros'`), '5 11 * * *');
assert(q(`select command from cron.job where jobname = 'uby-push-seguros'`).includes('{"action":"vencimentos"}'));
```

(`comoUsuario(uid, sql)` roda `set role authenticated; select set_config('test.uid', '<uid>', false); <sql>` numa chamada só; `ENG` tem perfil `engenharia`, `COTISTA` perfil `cotista`.)

- [ ] **Step 2: Run test to verify it fails**

Run: `node --no-warnings scripts/test_seguros_sql.js`
Expected: FAIL (arquivo SQL não existe).

- [ ] **Step 3: Write `supabase/seguros_garantias_20261221.sql`**

Cabeçalho comentado como em `supabase/robo_alerta_20261219.sql` (peças e como testar). Tudo idempotente (`if not exists`, `create or replace`, `drop policy if exists`). Checks da tabela: `tipo in (...)`, `coberto in ('UBY','P3','cliente')`, `coberto <> 'cliente' or nullif(btrim(cliente), '') is not null`, `vence >= inicio`, `jsonb_typeof(locais) = 'array'`. Gatilho que põe `atualizado_em = now()` no update. RLS ligado; políticas `select`, `insert` e `update` `to authenticated` com `private.uby_equipe_interna()`; sem política de `delete` (encerrar em vez de apagar); `revoke all on public.uby_seguros from anon`. A RPC lê o antigo `for update`, recusa se `renovado_por` ou `encerrado_em` não forem nulos, insere o novo copiando do antigo os campos que `p_novo` não traz (sempre zerando `ultimo_marco`, `ultimo_aviso_dia`, `encerrado_*`, `renovado_por`) com `substitui_id = p_antigo`, e marca `renovado_por` no antigo; `grant execute ... to authenticated`, `revoke ... from public, anon`. Bucket e políticas de `storage.objects` (`select`, `insert`, `delete` com `bucket_id = 'uby-seguros' and private.uby_equipe_interna()`) só dentro de `if exists (select 1 from pg_namespace where nspname = 'storage')`. Agendamento dentro de `if exists (... 'cron')`, no molde do robô: `unschedule` do job antigo e `cron.schedule('uby-push-seguros', '5 11 * * *', (select replace(command, '{"action":"diario"}', '{"action":"vencimentos"}') from cron.job where jobname = 'uby-push-resumo-diario'))`, com `raise notice` se o job diário não existir.

- [ ] **Step 4: Run test to verify it passes**

Run: `node --no-warnings scripts/test_seguros_sql.js`
Expected: termina sem `AssertionError`, código de saída 0.

- [ ] **Step 5: Write `supabase/SEGUROS_GARANTIAS.md` and commit**

```bash
git add supabase/seguros_garantias_20261221.sql supabase/SEGUROS_GARANTIAS.md scripts/test_seguros_sql.js
git commit -m "Seguros e garantias: tabela, permissões, renovação, anexos e agendamento"
```

---

### Task 2: Regras puras (situação, Central, carimbo, validação)

**Files:**
- Create: `docs/nova/app/core/seguros-regras.js`
- Test: `scripts/test_seguros_regras.js`

**Interfaces:**
- Consumes: formato da linha de `uby_seguros` (Task 1), em snake_case, sem conversão.
- Produces `window.UBY_SEGUROS_REGRAS` (e `module.exports` quando existir) com:
  - `hojeSP(agora?: Date) → "YYYY-MM-DD"` (Intl `en-CA`, `America/Sao_Paulo`)
  - `diasAte(vence: string, hoje: string) → number` (mesma conta de `daysUntil` da `uby-push`: meio-dia UTC, `Math.round`)
  - `venceComPrazo(inicio: string, meses: number) → string` (mesmo dia N meses depois; dia que não existe vira o último do mês)
  - `situacao(item, hoje) → "renovado" | "encerrado" | "vencido" | "expirada" | "ate7" | "ate30" | "ate90" | "vigente"` (ordem: renovado_por, encerrado_em; depois `d < 0` → vencido (seguro) ou expirada (garantia); `d ≤ 7`, `≤ 30`, `≤ 90`)
  - `empresas(item) → Array<"UBY" | "P3">` (UBY se `coberto === "UBY"`; P3 se `coberto === "P3"` ou `garante_p3`)
  - `grupoCentral(item, hoje) → "vencido" | "ate7" | "ate30" | "ate90" | null` (null se `coberto` não é UBY/P3 ou situação fora desses quatro)
  - `normEstacao(nome) → string` (mesma regra de `normSt` em `views/parametros.js`: minúsculas, sem acento, sem prefixo `uby recharge -`, não alfanumérico vira espaço, `trim`)
  - `cobreCarregador(item, carregador: { workId, station, dono: "UBY" | "P3" | "" }, hoje) → boolean` (não encerrado; `inicio ≤ hoje ≤ vence`; e `toda_rede && dono === coberto`, ou algum `locais` com `work_id` igual e `station` vazio ou igual por `normEstacao`)
  - `carimbo(itens, carregador, hoje) → { garantia: item | null, seguro: item | null, seguroVencido: item | null }` (garantia e seguro: os que cobrem hoje, maior `vence`; `seguroVencido` só sem seguro vigente: o seguro daquele carregador já vencido, sem `renovado_por` nem `encerrado_em`, maior `vence`)
  - `validarItem(row) → string[]` (mensagens em pt-BR; vazio = válido). Exige: tipo válido, descrição, quem garante, `coberto` válido, nome do cliente quando `coberto = 'cliente'`, início e vencimento como datas, vencimento ≥ início. "Onde vale" é opcional (garantia dada a cliente pode não ter carregador na Nova).
  - `ordenar(itens) → item[]` (por `vence` crescente, sem mexer no original)

- [ ] **Step 1: Write the failing test** `scripts/test_seguros_regras.js` (carrega com `require('../docs/nova/app/core/seguros-regras.js')` e usa `globalThis.UBY_SEGUROS_REGRAS`):

```js
const H = '2026-12-21';
const base = { tipo: 'seguro', descricao: 'S', garante: 'Seg A', garante_p3: false, coberto: 'UBY', toda_rede: false, locais: [], inicio: '2025-12-10', vence: '2026-12-10' };
const it = o => ({ ...base, ...o });
assert.strictEqual(R.diasAte('2027-01-15', H), 25);
assert.strictEqual(R.venceComPrazo('2026-01-31', 1), '2026-02-28');
assert.strictEqual(R.venceComPrazo('2026-12-10', 12), '2027-12-10');
assert.deepStrictEqual(['2026-12-10','2026-12-27','2027-01-15','2027-03-02','2027-06-30'].map(v => R.situacao(it({ vence: v }), H)), ['vencido','ate7','ate30','ate90','vigente']);
assert.strictEqual(R.situacao(it({ tipo: 'garantia_equipamento', vence: '2026-12-20' }), H), 'expirada');
assert.strictEqual(R.situacao(it({ renovado_por: 'x' }), H), 'renovado');
assert.strictEqual(R.situacao(it({ encerrado_em: '2026-12-01T00:00:00Z' }), H), 'encerrado');
// empresas: instalação da P3 para a UBY é das duas; garantia dada a cliente é só da P3
assert.deepStrictEqual(R.empresas(it({ garante: 'P3', garante_p3: true, coberto: 'UBY' })), ['UBY', 'P3']);
assert.deepStrictEqual(R.empresas(it({ garante: 'P3', garante_p3: true, coberto: 'cliente', cliente: 'Cond. Jardins' })), ['P3']);
// Central: dada a cliente nunca; expirada e vigente fora; vencido só seguro
assert.strictEqual(R.grupoCentral(it({ tipo: 'garantia_servico', garante_p3: true, coberto: 'cliente', cliente: 'J', vence: '2026-12-27' }), H), null);
assert.strictEqual(R.grupoCentral(it({ vence: '2026-12-10' }), H), 'vencido');
assert.strictEqual(R.grupoCentral(it({ tipo: 'garantia_equipamento', vence: '2026-12-10' }), H), null);
assert.strictEqual(R.grupoCentral(it({ vence: '2027-03-02' }), H), 'ate90');
assert.strictEqual(R.grupoCentral(it({ vence: '2027-06-30' }), H), null);
// carimbo: nome com variação, obra inteira, toda a rede do dono certo
const dc = { workId: '12', station: 'UBY Recharge - Aurora DC', dono: 'UBY' };
const gar = it({ tipo: 'garantia_equipamento', locais: [{ work_id: '12', station: 'Aurora DC' }], inicio: '2025-01-15', vence: '2027-01-15' });
assert.strictEqual(R.cobreCarregador(gar, dc, H), true);
assert.strictEqual(R.cobreCarregador(it({ locais: [{ work_id: '12', station: '' }], vence: '2027-12-10' }), dc, H), true);
assert.strictEqual(R.cobreCarregador(it({ toda_rede: true, coberto: 'P3', vence: '2027-12-10' }), dc, H), false);
assert.strictEqual(R.cobreCarregador(it({ toda_rede: true, coberto: 'UBY', vence: '2027-12-10' }), dc, H), true);
// renovação antecipada: vale a apólice de hoje, mesmo marcada como renovada
const velho = it({ id: 'a', locais: [{ work_id: '12', station: '' }], inicio: '2025-12-30', vence: '2026-12-30', renovado_por: 'b' });
const novo = it({ id: 'b', locais: [{ work_id: '12', station: '' }], inicio: '2026-12-30', vence: '2027-12-30', substitui_id: 'a' });
assert.strictEqual(R.carimbo([velho, novo, gar], dc, H).seguro.id, 'a');
assert.strictEqual(R.grupoCentral(velho, H), null);
// seguro vencido sem renovação aparece como vencido no carimbo
const venc = it({ id: 'v', locais: [{ work_id: '12', station: '' }] });
assert.deepStrictEqual([R.carimbo([venc], dc, H).seguro, R.carimbo([venc], dc, H).seguroVencido.id], [null, 'v']);
// validação
assert.deepStrictEqual(R.validarItem(it({})), []);
assert(R.validarItem(it({ vence: '2025-01-01' })).some(m => /vencimento/i.test(m)));
assert(R.validarItem(it({ coberto: 'cliente', cliente: ' ' })).some(m => /cliente/i.test(m)));
assert(R.validarItem(it({ descricao: '' })).some(m => /descri/i.test(m)));
```

- [ ] **Step 2: Run test to verify it fails**

Run: `node --no-warnings scripts/test_seguros_regras.js`
Expected: FAIL com `Cannot find module`.

- [ ] **Step 3: Implement `docs/nova/app/core/seguros-regras.js`**

IIFE no estilo de `docs/nova/app/analytics-core.js` (expõe em `globalThis` e em `module.exports`), sem dependência de `UBY`.

- [ ] **Step 4: Run test to verify it passes**

Run: `node --no-warnings scripts/test_seguros_regras.js`
Expected: PASS (saída 0).

- [ ] **Step 5: Commit**

```bash
git add docs/nova/app/core/seguros-regras.js scripts/test_seguros_regras.js
git commit -m "Seguros e garantias: regras de situação, Central de avisos e carimbo"
```

---

### Task 3: Acesso ao banco e escopo de gravação

**Files:**
- Modify: `docs/nova/app/core/dados.js` (escopos perto da linha 94–116; `SCOPES_BY_NAME` perto da linha 1569; `window.UBY_SUPABASE` perto da linha 1609)
- Modify: `docs/nova/index.html` (`core/dados.js?v=6`)
- Test: `scripts/test_seguros_dados.js`

**Interfaces:**
- Consumes: tabela, RPC e bucket da Task 1.
- Produces em `window.UBY_SUPABASE`:
  - `listSeguros() → Promise<Row[]>` (todas as linhas, `order("vence")`; exige login como `loadClubPartnerUses`)
  - `salvarSeguro(row) → Promise<Row>` (sem `id` faz `insert`, com `id` faz `update().eq("id", id)`; nunca envia `id`, `criado_em`, `criado_por`, `atualizado_em`, `renovado_por`, `substitui_id`, `ultimo_marco`, `ultimo_aviso_dia`; devolve a linha com `.select().single()`)
  - `renovarSeguro(antigoId: string, novo: object) → Promise<string>` (RPC `uby_seguro_renovar`)
  - `encerrarSeguro(id: string, motivo: string) → Promise<void>` (`encerrado_em = now`, `encerrado_motivo`)
  - `enviarDocumentoSeguro(file: File) → Promise<{ path: string, nome: string }>` (caminho `AAAA/<uuid>-<nome sem caracteres especiais>`, `upsert: false`; só PDF, JPG ou PNG até 10 MB, senão `Error` com a mensagem em pt-BR)
  - `linkDocumentoSeguro(path: string) → Promise<string>` (URL assinada de 60 s)
- Produces: escopo `SEGUROS_SCOPE = { name: "seguros", tables: { uby_seguros: ["insert", "update"], app_audit_log: ["insert"] }, rpcs: ["uby_seguro_renovar"], storage: { "uby-seguros": ["upload"] } }`, ligado a `/^#\/seguros(\/|$)/` em `SCOPE_BY_ROUTE` e a `seguros` em `SCOPES_BY_NAME`. As funções de gravação não chamam `comGravacao` sozinhas: quem chama é a tela (Task 5), como no Clube. `salvarSeguro`, `renovarSeguro` e `encerrarSeguro` registram com o `insertAuditLog(sb, user, item)` que já existe (`modulo: "seguros"`, `entidadeTipo: "uby_seguros"`, `entidadeId`, `acao: "insert" | "update" | "renovar" | "encerrar"`, `resumo: { descricao, vence }`).

- [ ] **Step 1: Write the failing test** `scripts/test_seguros_dados.js` (lê o fonte como texto):

```js
const src = fs.readFileSync(path.join(__dirname, '../docs/nova/app/core/dados.js'), 'utf8');
assert(/\[\/\^#\\\/seguros\(\\\/\|\$\)\/, SEGUROS_SCOPE\]/.test(src), 'rota #/seguros grava com o escopo seguros');
assert(/seguros: SEGUROS_SCOPE/.test(src), 'escopo nomeado para comGravacao');
assert(/uby_seguros: \["insert", "update"\]/.test(src) && !/uby_seguros: \[[^\]]*delete/.test(src), 'sem apagar');
for (const fn of ['listSeguros', 'salvarSeguro', 'renovarSeguro', 'encerrarSeguro', 'enviarDocumentoSeguro', 'linkDocumentoSeguro'])
  assert(new RegExp(`\\b${fn},`).test(src.slice(src.indexOf('window.UBY_SUPABASE = {'))), `${fn} exportada`);
assert(/<script src="app\/core\/dados\.js\?v=6"><\/script>/.test(fs.readFileSync(path.join(__dirname, '../docs/nova/index.html'), 'utf8')));
```

- [ ] **Step 2: Run test to verify it fails**

Run: `node --no-warnings scripts/test_seguros_dados.js`
Expected: FAIL na primeira assertiva.

- [ ] **Step 3: Implement the scope and the six functions in `docs/nova/app/core/dados.js`, and bump `dados.js?v=6` in `docs/nova/index.html`**

- [ ] **Step 4: Run tests to verify they pass**

Run: `node --no-warnings scripts/test_seguros_dados.js && node --no-warnings scripts/test_finance_navigation_shell.js`
Expected: os dois saem com código 0.

- [ ] **Step 5: Commit**

```bash
git add docs/nova/app/core/dados.js docs/nova/index.html scripts/test_seguros_dados.js
git commit -m "Seguros e garantias: leitura e gravação no banco, com escopo próprio"
```

---

### Task 4: Módulo de interface compartilhado (carimbo, Central, bloco P3)

**Files:**
- Create: `docs/nova/app/seguros.js`
- Modify: `docs/nova/index.html` (`app/app.css?v=41`)
- Modify: `docs/nova/app/app.css` (classes `.seg-card`, `.seg-card.ok`, `.seg-card.bad`, `.seg-card.neutral`, `.seg-row`, `.seg-row.bad|warn|info`; cores das variáveis `--uby-green-soft`, `--uby-red-soft`, `--uby-amber-soft` e texto com contraste ≥ 4,5:1, como na prévia)
- Test: `scripts/test_seguros_ui.js`

**Interfaces:**
- Consumes: `UBY_SEGUROS_REGRAS` (Task 2; chamar `UBY_SEGUROS_REGRAS.hojeSP()` na hora de montar cada HTML, sem guardar a data), `UBY_SUPABASE.listSeguros` (Task 3), `UBY.esc`.
- Produces `window.UBY_SEGUROS`:
  - `carregar(forcar?: boolean) → Promise<Row[]>` (uma leitura por sessão, guardada em memória; erro de leitura deixa a lista vazia e guarda `erro`). Ao terminar, troca o conteúdo de cada marcador `[data-seg]` que estiver na página. **Não chama `UBY.rerender()`**: em Parâmetros isso apagaria o que está sendo digitado (ver `shell.js:342`).
  - `lista() → Row[] | null` (null enquanto não carregou; chama `carregar()` na primeira vez)
  - `invalidar() → void` (depois de gravar: a próxima `lista()` lê de novo)
  - `donoDoModelo(model: string) → "UBY" | "P3" | ""` (`uby`/`hybrid` → UBY; `management_only`/`p3_society` → P3; outro → "")
  - `carimboHtml({ workId, station, model }) → string` (enquanto não carregou, devolve só o marcador `<div data-seg="carimbo" data-work="…" data-station="…" data-model="…"></div>`, que `carregar` preenche depois; o mesmo vale para `centralHtml` com `data-seg="central"` e `p3BlocoHtml` com `data-seg="p3"`; cartões: "Em garantia até dd/mm/aaaa · <garante> · <contato>", "Seguro: <garante> até dd/mm/aaaa", "Seguro vencido em dd/mm/aaaa · <garante> · renovar", "Sem garantia nem seguro cadastrados" com link `#/seguros/novo`; cada cartão leva a `#/seguros/item/<id>`)
  - `centralHtml() → string` (seção "Seguros e garantias" com os grupos de `grupoCentral`, link "Ver todos → #/seguros"; sem itens: nota "Nada vence nos próximos 90 dias.")
  - `p3BlocoHtml() → string` (itens com P3 em `empresas()` e `diasAte ≤ 90` e situação fora de renovado/encerrado/expirada, garantia dada a cliente incluída; link "Ver todos da P3 → #/seguros/p3"; quando houver, linha "Mais 1 item da P3 vigente por mais de 90 dias" ou "Mais N itens da P3 vigentes por mais de 90 dias")
  - `_definir(rows: Row[]) → void` (só para teste: carrega sem banco)

- [ ] **Step 1: Write the failing test** `scripts/test_seguros_ui.js` (no molde de `scripts/test_relacionamento_view.js`: `vm.runInThisContext` com `globalThis.UBY = { esc, rerender() { rerenders++ } }` e `globalThis.UBY_SUPABASE = { listSeguros: () => new Promise(() => {}) }` (leitura que nunca termina), carregando `core/seguros-regras.js` e depois `seguros.js`; hoje fixado em `2026-12-21` por `UBY_SEGUROS_REGRAS.hojeSP = () => '2026-12-21'` antes de carregar o módulo):

```js
let rerenders = 0;
assert(S.carimboHtml({ workId: '12', station: 'Aurora DC', model: 'uby' }).includes('data-seg="carimbo"'), 'marcador enquanto a leitura não chega');
S._definir([
  { id: 'v', tipo: 'seguro', descricao: 'Seguro Aurora', garante: 'Seguradora A', coberto: 'UBY', locais: [{ work_id: '12', station: '' }], inicio: '2025-12-10', vence: '2026-12-10' },
  { id: 'g', tipo: 'garantia_equipamento', descricao: 'DC 60 kW', garante: 'Fabricante B', contato: '0800 111 2222', coberto: 'UBY', locais: [{ work_id: '12', station: 'Aurora DC' }], inicio: '2025-01-15', vence: '2027-01-15' },
  { id: 'j', tipo: 'garantia_servico', descricao: 'Instalação Jardins', garante: 'P3', garante_p3: true, coberto: 'cliente', cliente: 'Cond. Jardins', locais: [], inicio: '2025-12-27', vence: '2026-12-27' },
  { id: 'e', tipo: 'seguro', descricao: 'Equipamentos P3', garante: 'Seguradora C', coberto: 'P3', toda_rede: true, locais: [], inicio: '2026-09-03', vence: '2027-09-03' }
]);
const c = S.carimboHtml({ workId: '12', station: 'UBY Recharge - Aurora DC', model: 'uby' });
assert(c.includes('Em garantia até 15/01/2027') && c.includes('Fabricante B') && c.includes('0800 111 2222'));
assert(c.includes('Seguro vencido em 10/12/2026') && c.includes('#/seguros/item/v'));
assert(S.carimboHtml({ workId: '99', station: 'Outro', model: 'uby' }).includes('Sem garantia nem seguro cadastrados'));
const central = S.centralHtml();
assert(central.includes('Seguro Aurora') && central.includes('DC 60 kW') && !central.includes('Instalação Jardins'));
const p3 = S.p3BlocoHtml();
assert(p3.includes('Instalação Jardins') && !p3.includes('Seguro Aurora') && p3.includes('Mais 1 item'));
assert.deepStrictEqual(['uby', 'hybrid', 'management_only', 'p3_society', 'third_party_management'].map(S.donoDoModelo), ['UBY', 'UBY', 'P3', 'P3', '']);
assert.strictEqual(rerenders, 0, 'nunca recarrega a tela inteira');
```

- [ ] **Step 2: Run test to verify it fails**

Run: `node --no-warnings scripts/test_seguros_ui.js`
Expected: FAIL (arquivo `seguros.js` não existe).

- [ ] **Step 3: Implement `docs/nova/app/seguros.js` and the `.seg-*` classes in `docs/nova/app/app.css`**

- [ ] **Step 4: Run test to verify it passes**

Run: `node --no-warnings scripts/test_seguros_ui.js`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add docs/nova/app/seguros.js docs/nova/app/app.css docs/nova/index.html scripts/test_seguros_ui.js
git commit -m "Seguros e garantias: carimbo do carregador, seção da Central e bloco da P3"
```

---

### Task 5: Tela "Seguros e garantias" (lista, cadastro, detalhe, renovar, encerrar)

**Files:**
- Create: `docs/nova/app/views/seguros.js`
- Modify: `docs/nova/app/shell.js` (`GROUPS` "VISÃO E ESTRUTURA": `{ id: "seguros", label: "Seguros e garantias", type: "view" }` depois de `avisos`; `NAV` painel "Comando da rede": aba `["seguros", "Seguros e garantias"]` depois de avisos; painel "P3 Solar · gestão": aba `["#/seguros/p3", "Seguros e garantias"]`)
- Modify: `docs/nova/index.html` (`core/seguros-regras.js?v=1` antes de `motor-api.js`; `app/seguros.js?v=1` depois de `app/search.js`; `app/views/seguros.js?v=1` depois de `app/views/avisos.js`; `shell.js?v=48`)
- Test: `scripts/test_seguros_view.js`

**Interfaces:**
- Consumes: `UBY_SEGUROS_REGRAS` (situacao, empresas, ordenar, validarItem, venceComPrazo, hojeSP, diasAte), `UBY_SEGUROS` (lista, carregar, invalidar), `UBY_SUPABASE` (salvarSeguro, renovarSeguro, encerrarSeguro, enviarDocumentoSeguro, linkDocumentoSeguro, comGravacao), `UBY.data("financeStations")` para escolher carregador/obra em "Onde vale".
- Produces: rotas `#/seguros`, `#/seguros/uby`, `#/seguros/p3`, `#/seguros/novo`, `#/seguros/item/<id>`, `#/seguros/editar/<id>`, `#/seguros/renovar/<id>`; e, para teste, `window.UBY_SEGUROS_VIEW = { filtrar(itens, empresa: "todas" | "uby" | "p3", { tipo?: string, mostrarFechados?: boolean }, hoje) → Row[], kpis(itens, hoje) → { vencido, ate7, ate30, ate90, vigente } }` (conta só essas cinco situações; as outras não entram).

Comportamento (como na prévia aprovada): lista ordenada pelo vencimento; filtros Todas/UBY/P3 (por `empresas()`), Tipo e "mostrar renovados, encerrados e expirados" (desligado: esconde os três); KPIs de `kpis()`; colunas Situação, Item, Quem garante → coberto, Onde vale, Vence (data + "em N dias"/"venceu há N dias"), Ação (Renovar para seguro vencido ou ≤ 30 dias, senão Abrir). Formulário: Tipo, Descrição, Quem garante (+ caixa "é a P3"), Quem está coberto (UBY/P3/Cliente + nome), Onde vale (carregadores e obras de `financeStations` + "toda a rede de quem está coberto"), Início, Prazo em meses (preenche Vencimento com `venceComPrazo`), Vencimento, Nº, Cobertura, Responsável, Contato, Documento, Observação, e o quadro "Avisos deste item" com o texto do tipo. Salvar: `validarItem` → erros na tela; sem erro, `comGravacao("seguros", …)` com upload (se houver arquivo) e `salvarSeguro`, depois `UBY_SEGUROS.invalidar()` e volta para `#/seguros/item/<id>`. Detalhe: campos, link do documento (`linkDocumentoSeguro` ao clicar), histórico seguindo `substitui_id`/`renovado_por`, botões Renovar, Editar e "Encerrar: não vai renovar" (pede o motivo com `prompt`). Renovar: formulário curto já preenchido (novo início = vencimento anterior, prazo 12 meses, vencimento, nova apólice, cobertura, documento) → `renovarSeguro`.

- [ ] **Step 1: Write the failing test** `scripts/test_seguros_view.js` (vm com `UBY = { register() {}, esc, fmt: {}, data: () => [] }` e as regras carregadas):

```js
const H = '2026-12-21';
const itens = [
  { id: 'a', tipo: 'seguro', coberto: 'UBY', garante: 'Seg', inicio: '2025-12-10', vence: '2026-12-10' },
  { id: 'b', tipo: 'garantia_servico', coberto: 'cliente', cliente: 'J', garante: 'P3', garante_p3: true, inicio: '2025-12-27', vence: '2026-12-27' },
  { id: 'c', tipo: 'garantia_servico', coberto: 'UBY', garante: 'P3', garante_p3: true, inicio: '2026-03-02', vence: '2027-03-02' },
  { id: 'd', tipo: 'garantia_equipamento', coberto: 'UBY', garante: 'Fab', inicio: '2024-01-01', vence: '2026-01-01' },
  { id: 'r', tipo: 'seguro', coberto: 'UBY', garante: 'Seg', inicio: '2024-12-10', vence: '2025-12-10', renovado_por: 'a' }
];
const ids = l => l.map(i => i.id);
assert.deepStrictEqual(ids(V.filtrar(itens, 'todas', {}, H)), ['a', 'b', 'c']);
assert.deepStrictEqual(ids(V.filtrar(itens, 'p3', {}, H)), ['b', 'c']);
assert.deepStrictEqual(ids(V.filtrar(itens, 'uby', {}, H)), ['a', 'c']);
assert.deepStrictEqual(ids(V.filtrar(itens, 'todas', { mostrarFechados: true }, H)), ['r', 'd', 'a', 'b', 'c']);
assert.deepStrictEqual(ids(V.filtrar(itens, 'todas', { tipo: 'seguro' }, H)), ['a']);
assert.deepStrictEqual(V.kpis(V.filtrar(itens, 'todas', {}, H), H), { vencido: 1, ate7: 1, ate30: 0, ate90: 1, vigente: 0 });
const shell = fs.readFileSync(path.join(__dirname, '../docs/nova/app/shell.js'), 'utf8');
assert(shell.includes('{ id: "seguros", label: "Seguros e garantias", type: "view" }') && shell.includes('["#/seguros/p3", "Seguros e garantias"]'));
```

- [ ] **Step 2: Run test to verify it fails**

Run: `node --no-warnings scripts/test_seguros_view.js`
Expected: FAIL (arquivo da tela não existe).

- [ ] **Step 3: Implement `docs/nova/app/views/seguros.js`, the shell entries and the `index.html` script tags**

Ao abrir qualquer rota `#/seguros…`, `UBY_SEGUROS.carregar().then(() => UBY.rerender())` se a lista ainda não veio (aqui pode recarregar: é a própria tela). Visual nas classes que a Nova já usa (`hero`, `section`, `section-head`, `kpi`, `badge`, `table-wrap`, `btn`), como `views/p3.js` e `views/avisos.js`; `UBY.register("seguros", { render })`.

- [ ] **Step 4: Run tests to verify they pass**

Run: `node --no-warnings scripts/test_seguros_view.js && node --no-warnings scripts/test_finance_navigation_shell.js`
Expected: os dois saem com código 0.

- [ ] **Step 5: Look at the screen in the browser**

Sirva `docs/nova` localmente (`python3 -m http.server` na pasta) e abra `#/seguros` com o Playwright já instalado. Sem login no Supabase a lista não carrega: confira só que a tela abre sem erro no console e mostra o aviso de login ou a lista vazia. Anote no PR o que ficou sem conferir com dados reais.

- [ ] **Step 6: Commit**

```bash
git add docs/nova/app/views/seguros.js docs/nova/app/shell.js docs/nova/index.html scripts/test_seguros_view.js
git commit -m "Seguros e garantias: tela com lista, cadastro, detalhe, renovação e encerramento"
```

---

### Task 6: Encaixe nas telas existentes (Central de avisos, P3 e páginas do carregador)

**Files:**
- Modify: `docs/nova/app/views/avisos.js` (em `render`, logo depois da seção "Contas a pagar · Por prazo" e antes de `receivablesSection(...)`: `${window.UBY_SEGUROS ? UBY_SEGUROS.centralHtml() : ""}`)
- Modify: `docs/nova/app/views/p3.js` (depois do primeiro `<section class="section">` dos KPIs: `UBY_SEGUROS.p3BlocoHtml()`)
- Modify: `docs/nova/app/views/unidades.js` (`renderDetail(target, workId, station)`, linha ~188: carimbo logo abaixo do cabeçalho; o modelo sai de `UBY.data("financeStations")`, pela obra, como em `financeiro.js:218`)
- Modify: `docs/nova/app/views/financeiro.js` (`estacao(mk)`, linha ~15: carimbo no topo do HTML devolvido, com `s.workId`, `s.station` e `s.model` da estação escolhida)
- Modify: `docs/nova/app/views/parametros.js` (`chargerPage(w, data)`, linha ~439: carimbo no topo com `c.workId`, `c.station` e `c.model` do carregador `c`; ler só esse trecho com offset/limit)
- Modify: `docs/nova/index.html` (`avisos.js?v=9`, `p3.js?v=3`, `unidades.js?v=16`, `financeiro.js?v=28`, `parametros.js?v=105`)
- Test: `scripts/test_seguros_integracao.js`

**Interfaces:**
- Consumes: `UBY_SEGUROS.centralHtml()`, `p3BlocoHtml()`, `carimboHtml({ workId, station, model })` (Task 4). Cada chamada protegida por `window.UBY_SEGUROS ?` para a tela não quebrar se o módulo faltar.

- [ ] **Step 1: Write the failing test** `scripts/test_seguros_integracao.js` (texto dos arquivos):

```js
const ler = f => fs.readFileSync(path.join(__dirname, '../docs/nova', f), 'utf8');
const av = ler('app/views/avisos.js');
assert(av.indexOf('UBY_SEGUROS.centralHtml()') > -1 && av.indexOf('UBY_SEGUROS.centralHtml()') < av.indexOf('receivablesSection(a.receivables'));
assert(ler('app/views/p3.js').includes('UBY_SEGUROS.p3BlocoHtml()'));
for (const f of ['app/views/unidades.js', 'app/views/financeiro.js', 'app/views/parametros.js']) assert(ler(f).includes('UBY_SEGUROS.carimboHtml('), f);
const idx = ler('index.html');
const pos = s => idx.indexOf(s);
assert(pos('app/core/seguros-regras.js') > -1 && pos('app/core/seguros-regras.js') < pos('app/seguros.js') && pos('app/seguros.js') < pos('app/views/seguros.js'));
for (const s of ['avisos.js?v=9', 'p3.js?v=3', 'unidades.js?v=16', 'financeiro.js?v=28', 'parametros.js?v=105']) assert(idx.includes(s), s);
```

- [ ] **Step 2: Run test to verify it fails**

Run: `node --no-warnings scripts/test_seguros_integracao.js`
Expected: FAIL na primeira assertiva.

- [ ] **Step 3: Insert the four calls and bump the versions**

- [ ] **Step 4: Run tests to verify they pass**

Run: `node --no-warnings scripts/test_seguros_integracao.js && node --no-warnings scripts/test_finance_navigation_shell.js && node --no-warnings scripts/test_finance_engine.js`
Expected: os três saem com código 0.

- [ ] **Step 5: Commit**

```bash
git add docs/nova/app/views/avisos.js docs/nova/app/views/p3.js docs/nova/app/views/unidades.js docs/nova/app/views/financeiro.js docs/nova/app/views/parametros.js docs/nova/index.html scripts/test_seguros_integracao.js
git commit -m "Seguros e garantias: Central de avisos, tela P3 e carimbo nas páginas do carregador"
```

---

### Task 7: Notificação diária no celular (ação `vencimentos` da `uby-push`)

**Files:**
- Modify: `supabase/functions/uby-push/index.ts` (cabeçalho: linha da ação `vencimentos` e "v8 (21/12/2026)"; constantes `SEGUROS = "uby_seguros"` e `SEGUROS_URL = "./index.html#/seguros"`; funções novas; no ramo do agendamento, `if (action === "vencimentos") return reply(await segurosAviso(supabase, body));` antes do teste de `diario`)
- Modify: `supabase/NOTIFICACOES_CELULAR.md` (linha da ação `vencimentos`, job `uby-push-seguros`, 8h05)
- Test: `scripts/test_push_seguros.js`

**Interfaces:**
- Consumes: tabela `uby_seguros` (Task 1); `daysUntil`, `todaySP`, `destinatarios`, `vapid`, `sendAll`, `text` já existentes na função.
- Produces:
  - `type Seguro = { id: string; tipo: string; descricao: string; garante: string; coberto: string; vence: string; renovado_por?: string | null; encerrado_em?: string | null; ultimo_marco?: string | null; ultimo_aviso_dia?: string | null }`
  - `marcoSeguro(s: Seguro, today: string): "30" | "7" | "0" | "vencido" | null` — null se renovado, encerrado ou `coberto` não é UBY/P3. Seguro: `d < 0` → vencido, `d === 0` → "0", `d ≤ 7` → "7", `d ≤ 30` → "30". Garantia: `0 ≤ d ≤ 30` → "30".
  - `deveAvisar(s: Seguro, marco: string | null, today: string): boolean` — vencido: só se `today` é segunda-feira (`new Date(today + "T12:00:00Z").getUTCDay() === 1`) e `ultimo_aviso_dia !== today`; outro marco: `marco !== ultimo_marco`.
  - `mensagemSeguros(lista: Array<{ s: Seguro; marco: string }>, today: string): { title: string; body: string; url: string; tag: string }` — `tag: "uby-seguros"`, `url: SEGUROS_URL`, `body` = uma linha por item. Texto exato (`D` = dias que faltam, `DATA` = vencimento em dd/mm/aaaa, ` (P3)` depois da descrição quando `coberto === "P3"`):
    - seguro "30"/"7": linha `<descrição> vence em D dias (DATA)`, título `UBY · seguro vence em D dias`
    - seguro "0": linha `<descrição> vence hoje`, título `UBY · seguro vence hoje`
    - vencido: linha `<descrição> venceu há N dias, sem renovação`, título `UBY · seguro vencido`
    - garantia "30": linha `<descrição>: último mês para acionar <garante> (vence DATA)`, título `UBY · garantia acaba em D dias`
    - mais de um item: título `UBY · N vencimentos`
  - `segurosAviso(supabase, body): Promise<Record<string, unknown>>` — lê `id,tipo,descricao,garante,coberto,vence,renovado_por,encerrado_em,ultimo_marco,ultimo_aviso_dia` com `.is("renovado_por", null).is("encerrado_em", null).in("coberto", ["UBY", "P3"])`; nada a avisar → `{ ok: true, motivo: "nada a avisar hoje" }`; `simular` → `{ ok: true, simulado: true, mensagem, itens: n }` sem enviar nem gravar; sem aparelho → `{ ok: true, motivo: "nenhum aparelho inscrito" }`; enviou → `update({ ultimo_marco, ultimo_aviso_dia: today }).eq("id", id)` em cada item avisado e devolve `{ ok: r.sent > 0, ...r, itens: n }`.

- [ ] **Step 1: Write the failing test** `scripts/test_push_seguros.js`, no molde de `scripts/test_push_robo_alerta.js` (mesmo carregamento do `index.ts`; o mock do cliente ganha `.is()` e `.in()` que filtram de verdade, e `update(row).eq("id", id)` que grava na lista; `Intl.DateTimeFormat` com `timeZone` e sem `hour` devolve `state.today`):

```js
const seg = o => ({ id: o.id, tipo: 'seguro', descricao: 'Seguro Aurora', garante: 'Seguradora A', coberto: 'UBY', vence: '2027-01-20', renovado_por: null, encerrado_em: null, ultimo_marco: null, ultimo_aviso_dia: null, ...o });
const call = b => /* POST com x-uby-cron: 'SEG' */;
state.today = '2026-12-21'; // segunda-feira
state.seguros = [seg({ id: '1', vence: '2027-01-20' })]; // faltam 30
let r = await call({ action: 'vencimentos' });
assert.strictEqual(state.sent.at(-1).title, 'UBY · seguro vence em 30 dias');
assert.strictEqual(state.sent.at(-1).body, 'Seguro Aurora vence em 30 dias (20/01/2027)');
r = await call({ action: 'vencimentos' });
assert(state.sent.length === 1 && r.motivo === 'nada a avisar hoje', 'segunda rodada no mesmo dia não repete');
state.seguros = [seg({ id: '2', vence: '2026-12-26' })]; // cadastrado faltando 5 dias
await call({ action: 'vencimentos' });
assert(state.sent.length === 2 && state.sent[1].title === 'UBY · seguro vence em 5 dias', 'só o marco de 7, não o de 30');
state.seguros = [seg({ id: '3', vence: '2026-12-21', ultimo_marco: '7' })];
await call({ action: 'vencimentos' }); assert.strictEqual(state.sent.at(-1).title, 'UBY · seguro vence hoje');
state.seguros = [seg({ id: '4', vence: '2026-12-10', ultimo_marco: '0' })];
state.today = '2026-12-22'; await call({ action: 'vencimentos' }); assert.strictEqual(state.sent.length, 3, 'vencido: terça não avisa');
state.today = '2026-12-28'; await call({ action: 'vencimentos' });
assert(state.sent.length === 4 && state.sent[3].body === 'Seguro Aurora venceu há 18 dias, sem renovação');
await call({ action: 'vencimentos' }); assert.strictEqual(state.sent.length, 4, 'vencido: uma vez por segunda');
state.today = '2026-12-21';
state.seguros = [seg({ id: '5', tipo: 'garantia_equipamento', descricao: 'DC 60 kW', garante: 'Fabricante B', vence: '2027-01-15' }),
                 seg({ id: '6', tipo: 'garantia_servico', descricao: 'Instalação Jardins', garante: 'P3', coberto: 'cliente', vence: '2026-12-27' }),
                 seg({ id: '7', tipo: 'garantia_equipamento', vence: '2026-12-20' }),
                 seg({ id: '8', vence: '2027-01-01', renovado_por: '9' })];
await call({ action: 'vencimentos' });
assert.strictEqual(state.sent.at(-1).title, 'UBY · garantia acaba em 25 dias');
assert.strictEqual(state.sent.at(-1).body, 'DC 60 kW: último mês para acionar Fabricante B (vence 15/01/2027)');
state.seguros = [seg({ id: '10', vence: '2027-01-10' }), seg({ id: '11', descricao: 'Equipamentos', coberto: 'P3', vence: '2026-12-25' })];
r = await call({ action: 'vencimentos', simular: true });
assert(r.simulado && r.mensagem.title === 'UBY · 2 vencimentos' && /Equipamentos \(P3\) vence em 4 dias/.test(r.mensagem.body) && state.seguros.every(s => !s.ultimo_marco), 'simular não envia nem grava');
await call({ action: 'vencimentos' });
assert(state.seguros.every(s => s.ultimo_aviso_dia === '2026-12-21'), 'os dois marcados');
```

- [ ] **Step 2: Run test to verify it fails**

Run: `node --no-warnings scripts/test_push_seguros.js`
Expected: FAIL (`Ação desconhecida.`).

- [ ] **Step 3: Implement `marcoSeguro`, `deveAvisar`, `mensagemSeguros` and `segurosAviso` in `supabase/functions/uby-push/index.ts`, route the action, and update `supabase/NOTIFICACOES_CELULAR.md`**

- [ ] **Step 4: Run tests to verify they pass**

Run: `node --no-warnings scripts/test_push_seguros.js && node --no-warnings scripts/test_push_robo_alerta.js && node --no-warnings scripts/test_push_permissoes.js`
Expected: os três saem com código 0 (o robô e as permissões não mudaram).

- [ ] **Step 5: Commit**

```bash
git add supabase/functions/uby-push/index.ts supabase/NOTIFICACOES_CELULAR.md scripts/test_push_seguros.js
git commit -m "uby-push v8: aviso diário de seguros e garantias no celular"
```

---

## Depois das tasks

- Rodar todos os testes novos e os vizinhos: `for t in scripts/test_seguros_*.js scripts/test_push_*.js scripts/test_finance_navigation_shell.js; do node --no-warnings "$t" || echo "FALHOU $t"; done`.
- Push na branch `claude/dreamy-ptolemy-ubzujb` (PR p3solarenergy-hash/ubyrecharge#97) e conferir o CI "testes".
- Publicar (o usuário, ou com a autorização dele): SQL no Supabase, `uby-push` v8 e merge do PR para o site, como em `supabase/SEGUROS_GARANTIAS.md`.
