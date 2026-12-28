/*
  NOVA PLATAFORMA — dados (Supabase): leitura, gravação com travas e login.
  Transportado em 13/11/2026 da ponte antiga (legado/obra-ev/supabase_bridge.js) para a
  janela principal: as regras de gravação (merge de 3 vias, trava de base encolhida,
  histórico, auditoria) são as mesmas; a permissão de gravar passa a valer pela tela aberta.
*/
(function () {
  const config = window.UBY_SUPABASE_CONFIG || {};
  // Confirmação do login no servidor: vale 5 min e é compartilhada entre leituras simultâneas (antes, cada
  // leitura fazia a sua, em série). As regras do banco (RLS) continuam conferindo a permissão em toda leitura.
  const USER_CACHE_TTL_MS = 5 * 60000;
  let verifiedUserPending = null;
  let verifiedUserCache = null;
  let verifiedUserCachedAt = 0;
  const managedPrefixes = [
    "uby-obra-detalhe-",
    "uby-obras-dashboard",
    "uby-tarefas",
    "uby-auth-",
    "uby-engineering-",
    "uby-material-",
    "uby-activity",
    "uby-messages",
    "uby-recargas-",
    "uby-club-",
    "uby-calendar-",
    "p3_obras_theme",
    "uby-sidebar"
  ];

  function configured() {
    return Boolean(config.enabled && config.url && config.anonKey && window.supabase);
  }

  // Cliente cru criado uma vez. O escopo de gravação depende da TELA aberta na
  // janela principal (#/importar, #/parametros, ...), então é recalculado a cada uso.
  let rawClient = null;
  const scopedClients = new Map();
  function client() {
    if (!configured()) return null;
    if (!rawClient) rawClient = window.supabase.createClient(config.url, config.anonKey);
    const scope = writeScope();
    const key = scope ? scope.name : "";
    window.UBY_READ_ONLY = !scope;
    window.UBY_WRITE_SCOPE = key;
    if (!scopedClients.has(key)) scopedClients.set(key, readOnlyClient(rawClient, scope));
    return scopedClients.get(key);
  }

  // NOVA PLATAFORMA (aprovado pelo usuário em 26/09/2026): a gravação só é
  // liberada na tela "Importar planilhas", e só para as operações de
  // importação de recargas e do cadastro de clientes (importar, desfazer,
  // corrigir mês, remover arquivo, restaurar backup). Configurações, obras,
  // financeiro, tarefas, documentos e os motores seguem bloqueados.
  const IMPORT_SCOPE = {
    name: "importacao",
    tables: { obra_recargas_base: ["upsert"], obra_recargas_historico: ["insert"], app_audit_log: ["insert"], recharge_customers: ["upsert"] },
    rpcs: ["save_recharge_base_atomic", "replace_recharge_sessions", "restore_recharge_snapshot_atomic"]
  };
  // NOVA PLATAFORMA (aprovado pelo usuário: "monte isso na nova, é muito
  // importante" e "pode gravar"): a tela "Parâmetros e custos" grava os
  // parâmetros financeiros por carregador (resumo.financialSettings, só UPDATE
  // de registro existente via saveRechargeMetadata) e a matriz de custos,
  // pagamentos e cotas (uby_financial_matrix). Nada de sessões, obras, RPCs ou arquivos.
  const PARAMS_SCOPE = {
    name: "parametros",
    tables: { obra_recargas_base: ["update"], uby_financial_matrix: ["upsert"], app_audit_log: ["insert"], uby_finance_documents: ["insert", "delete"], uby_documentos: ["insert", "update"] },
    storage: { "finance-documents": ["upload", "remove"] },
    rpcs: []
  };
  // NOVA PLATAFORMA (aprovado pelo usuário: "eu quero que tudo seja editavel
  // diretamente na nova" e "pode gravar"): as telas de obras (cadastro, detalhe,
  // mapa e tarefas) gravam registro a registro, como na plataforma atual.
  // Sem exclusão de obras (só arquivar) e sem a sincronização em massa
  // (migrateLocalToCloud: obra_snapshots/obra_fases/obra_tarefas seguem bloqueadas).
  const OBRAS_SCOPE = {
    name: "obras",
    tables: {
      obras: ["upsert"],
      operational_tasks: ["upsert", "delete"],
      obra_atividade: ["upsert"],
      obra_mensagens: ["upsert"],
      obra_documentos: ["upsert"],
      app_audit_log: ["insert"]
    },
    storage: { "obra-documentos": ["upload"] },
    rpcs: []
  };
  // NOVA PLATAFORMA (usuário: "o resto siga" — Clube UBY editável na nova):
  // parceiros, usos de cupons e participantes importados ficam na linha
  // própria "club-uby" de uby_financial_matrix (a plataforma atual só lê/grava
  // "shared-costs"). Gravação só pela página mínima clube-gravacao.html.
  // Usos pelo QR dos parceiros (club_partner_uses): a equipe só cancela um uso errado.
  const CLUB_SCOPE = {
    name: "clube",
    tables: { uby_financial_matrix: ["upsert"], app_audit_log: ["insert"], club_partner_uses: ["update"] },
    rpcs: []
  };
  // NOVA PLATAFORMA (usuário: "15. arrume" — backups sem depender da antiga):
  // restaurar uma versão da base de recargas (RPC atômica, que guarda a versão
  // atual antes) ou uma versão da matriz financeira (o gatilho do banco guarda a
  // atual no histórico). Só no quadro oculto da tela Backups (#/backups).
  const BACKUPS_SCOPE = {
    name: "backups",
    tables: { uby_financial_matrix: ["upsert"], app_audit_log: ["insert"] },
    rpcs: ["restore_recharge_snapshot_atomic"]
  };
  // Seguros e garantias (UBY e P3): tabela própria, sem apagar; renovação pela RPC atômica;
  // documento (apólice/termo) no bucket privado uby-seguros. Gravação só pela tela #/seguros.
  const SEGUROS_SCOPE = {
    name: "seguros",
    tables: { uby_seguros: ["insert", "update"], app_audit_log: ["insert"] },
    rpcs: ["uby_seguro_renovar"],
    storage: { "uby-seguros": ["upload"] }
  };
  // Escopo de gravação pela tela aberta na janela principal (antes: por moldura escondida).
  // Mesmas tabelas/operações permitidas em cada tela; fora delas, somente leitura.
  const SCOPE_BY_ROUTE = [
    [/^#\/importar(\/|$)/, IMPORT_SCOPE],
    [/^#\/parametros(\/|$)/, PARAMS_SCOPE],
    [/^#\/(obras|tarefas|mapa|engenharia)(\/|$)/, OBRAS_SCOPE],
    [/^#\/backups(\/|$)/, BACKUPS_SCOPE],
    [/^#\/clube(\/|$)/, CLUB_SCOPE],
    [/^#\/seguros(\/|$)/, SEGUROS_SCOPE]
  ];
  // FASE 3 (13/11/2026): na janela principal roda o motor, que tem sincronizações automáticas
  // (relatórios, cadastro de clientes). Na moldura antiga ele era SOMENTE LEITURA; aqui também,
  // até cada tela de gravação ser trazida (fases 4 a 7) e conferida. Então nenhuma rota grava ainda.
  const GRAVACAO_PELA_ROTA = false;
  // FASE 4: gravação EXPLÍCITA. Uma tela nova pede para gravar (comGravacao) e só durante essa
  // gravação valem as tabelas do escopo dela — e só se a tela aberta for a dona do escopo.
  // Sincronizações automáticas do motor continuam somente leitura.
  let explicitScope = null;
  function writeScope() {
    if (explicitScope) {
      const hash = String(location.hash || "");
      const hit = SCOPE_BY_ROUTE.find(([re, sc]) => sc === explicitScope && re.test(hash));
      // Importação em segundo plano: a licença da própria tela vale fora da rota (ver segundoPlano).
      return hit || licencas.get(explicitScope.name) ? explicitScope : null;
    }
    if (!GRAVACAO_PELA_ROTA) return null;
    try {
      const hash = String(location.hash || "");
      const hit = SCOPE_BY_ROUTE.find(([re]) => re.test(hash));
      return hit ? hit[1] : null;
    } catch (_) { return null; }
  }

  // NOVA PLATAFORMA: enquanto a validacao local nao terminar, nenhuma escrita
  // chega ao Supabase de producao. Leituras e login continuam normais.
  function readOnlyError(action) {
    const error = new Error(`Modo somente leitura: "${action}" bloqueado nesta cópia local. Gravação liberada só na tela própria (importar, parâmetros, obras, clube ou backups).`);
    error.code = "UBY_READ_ONLY";
    console.warn("[UBY somente leitura]", action);
    return error;
  }

  function blockedChain(action) {
    const result = Promise.resolve({ data: null, error: readOnlyError(action), count: null });
    const chain = new Proxy(function () {}, {
      get(_, prop) {
        if (prop === "then") return result.then.bind(result);
        if (prop === "catch") return result.catch.bind(result);
        if (prop === "finally") return result.finally.bind(result);
        return () => chain;
      },
      apply() { return chain; }
    });
    return chain;
  }

  function readOnlyClient(raw, scope = null) {
    const writeMethods = new Set(["insert", "upsert", "update", "delete"]);
    const storageWrites = new Set(["upload", "update", "remove", "move", "copy"]);
    const allowed = (table, method) => !!scope && (scope.tables[table] || []).includes(method);
    return new Proxy(raw, {
      get(target, prop) {
        if (prop === "from") {
          return table => {
            const builder = target.from(table);
            return new Proxy(builder, {
              get(b, method) {
                if (writeMethods.has(method) && !allowed(table, method)) return () => blockedChain(`${method} em ${table}`);
                const value = b[method];
                return typeof value === "function" ? value.bind(b) : value;
              }
            });
          };
        }
        if (prop === "rpc") return (name, ...args) => scope && scope.rpcs.includes(name) ? target.rpc(name, ...args) : blockedChain(`rpc ${name}`);
        if (prop === "storage") {
          const storage = target.storage;
          return new Proxy(storage, {
            get(s, method) {
              if (method !== "from") { const v = s[method]; return typeof v === "function" ? v.bind(s) : v; }
              return bucket => {
                const api = s.from(bucket);
                return new Proxy(api, {
                  get(a, m) {
                    if (storageWrites.has(m) && !(scope && (scope.storage?.[bucket] || []).includes(m))) return () => Promise.resolve({ data: null, error: readOnlyError(`storage ${m} em ${bucket}`) });
                    const v = a[m];
                    return typeof v === "function" ? v.bind(a) : v;
                  }
                });
              };
            }
          });
        }
        const value = target[prop];
        return typeof value === "function" ? value.bind(target) : value;
      }
    });
  }

  function collectLocalState() {
    const data = {};
    for (let i = 0; i < localStorage.length; i += 1) {
      const key = localStorage.key(i);
      if (key && managedPrefixes.some(prefix => key.startsWith(prefix))) {
        data[key] = localStorage.getItem(key);
      }
    }
    return data;
  }

  function readJson(key, fallback) {
    try {
      return JSON.parse(localStorage.getItem(key) || "null") || fallback;
    } catch (err) {
      return fallback;
    }
  }

  function collectWorks() {
    const works = [];
    const dashboard = readJson("uby-obras-dashboard-v1", []);
    dashboard.forEach(item => {
      if (item && item.id) works.push({ ...item, source: "dashboard" });
    });
    for (let i = 0; i < localStorage.length; i += 1) {
      const key = localStorage.key(i);
      if (!key || !key.startsWith("uby-obra-detalhe-")) continue;
      const id = key.replace("uby-obra-detalhe-", "");
      const detail = readJson(key, null);
      if (!detail || !detail.project) continue;
      const project = detail.project;
      const qtd = parseInt(project.qtdCarregadores, 10) || 1;
      const kw = parseInt(project.potenciaCarregador, 10) || 60;
      const tasks = (detail.phases || []).flatMap(phase => (phase.tasks || []).map(task => ({ ...task, phase: phase.name })));
      const done = tasks.filter(task => task.status === "done" || task.status === "na").length;
      const pct = tasks.length ? Math.round(done / tasks.length * 100) : 0;
      works.push({
        id,
        nome: project.obraNome || id,
        cliente: project.cliente || project.obraNome || "Cliente",
        local: project.local || "",
        status: project.statusExec || "Projeto",
        pct,
        kw: qtd * kw,
        carregadores: `${qtd} x ${kw} kW`,
        crit: tasks.filter(task => ["Concessionaria", "Orcamentos e contratacoes", "Materiais e equipamentos", "Obra eletrica"].includes(task.phase) && ["pending", "doing"].includes(task.status)).length,
        source: "detail",
        detail
      });
    }
    const byId = new Map();
    works.forEach(work => byId.set(work.id, { ...(byId.get(work.id) || {}), ...work }));
    return [...byId.values()];
  }

  async function migrateLocalToCloud() {
    const sb = client();
    if (!sb) throw new Error("Supabase ainda nao configurado. Preencha supabase_config.js com URL e anonKey.");
    const { data: sessionData } = await sb.auth.getSession();
    if (!sessionData.session) throw new Error("Entre com seu usuario Supabase antes de migrar.");
    const state = collectLocalState();
    const works = collectWorks();
    const snapshot = {
      origin: location.href,
      created_at_client: new Date().toISOString(),
      keys_count: Object.keys(state).length,
      payload: state
    };
    const { error: snapshotError } = await sb.from("obra_snapshots").insert(snapshot);
    if (snapshotError) throw snapshotError;
    for (const work of works) {
      const payload = {
        id: work.id,
        nome: work.nome,
        cliente: work.cliente,
        local: work.local,
        status_exec: work.status,
        progresso: work.pct || 0,
        potencia_kw: work.kw || 0,
        carregadores: work.carregadores || "",
        criticas: work.crit || 0,
        origem: work.source || "local",
        raw_data: work.detail || work,
        updated_at: new Date().toISOString()
      };
      const { error } = await sb.from("obras").upsert(payload, { onConflict: "id" });
      if (error) throw error;
      const detail = work.detail;
      if (detail && Array.isArray(detail.phases)) {
        for (const phase of detail.phases) {
          const phasePayload = {
            obra_id: work.id,
            nome: phase.name,
            responsavel: phase.owner || "",
            raw_data: phase,
            updated_at: new Date().toISOString()
          };
          const { error: phaseError } = await sb.from("obra_fases").upsert(phasePayload, { onConflict: "obra_id,nome" });
          if (phaseError) throw phaseError;
          for (const task of phase.tasks || []) {
            const taskPayload = {
              obra_id: work.id,
              fase: phase.name,
              titulo: task.title,
              status: task.status || "pending",
              protocolo: task.protocol || "",
              data_pedido: task.requestDate || null,
              data_prevista: task.forecastDate || null,
              observacao: task.note || "",
              raw_data: task,
              updated_at: new Date().toISOString()
            };
            const { error: taskError } = await sb.from("obra_tarefas").upsert(taskPayload, { onConflict: "obra_id,fase,titulo" });
            if (taskError) throw taskError;
          }
        }
      }
      for (const doc of work.detail?.documents || []) {
        const { error: docError } = await sb.from("obra_documentos").upsert({
          obra_id: work.id,
          documento_id: doc.id,
          nome: doc.name,
          fase: doc.phase || "",
          status: doc.status || "pending",
          responsavel: doc.owner || "",
          prazo: doc.due || null,
          link: doc.link || "",
          raw_data: doc,
          updated_at: new Date().toISOString()
        }, { onConflict: "obra_id,documento_id" });
        if (docError) throw docError;
      }
    }
    return { works: works.length, keys: Object.keys(state).length };
  }

  async function cloudStatus() {
    const sb = client();
    if (!sb) return { configured: false, obras: 0 };
    const { count, error } = await sb.from("obras").select("id", { count: "exact", head: true });
    if (error) throw error;
    return { configured: true, obras: count || 0 };
  }

  async function signIn(email, password) {
    const sb = client();
    if (!sb) throw new Error("Supabase ainda nao configurado.");
    const { data, error } = await sb.auth.signInWithPassword({ email, password });
    if (error) throw error;
    verifiedUserCache = data?.user || null;
    verifiedUserCachedAt = Date.now();
    return data;
  }

  async function signOut() {
    const sb = client();
    if (!sb) return;
    const { error } = await sb.auth.signOut();
    if (error) throw error;
    verifiedUserCache = null;
    verifiedUserCachedAt = 0;
  }

  async function currentUser() {
    const sb = client();
    if (!sb) return null;
    if (verifiedUserCache && Date.now() - verifiedUserCachedAt < USER_CACHE_TTL_MS) {
      return verifiedUserCache;
    }
    if (verifiedUserPending) return verifiedUserPending;
    verifiedUserPending = (async () => {
      const { data, error } = await sb.auth.getUser();
      if (error) {
        verifiedUserCache = null;
        verifiedUserCachedAt = 0;
        return null;
      }
      verifiedUserCache = data.user || null;
      verifiedUserCachedAt = Date.now();
      return verifiedUserCache;
    })().finally(() => { verifiedUserPending = null; });
    return verifiedUserPending;
  }

  async function currentProfile() {
    const sb = client();
    if (!sb) return null;
    const user = await currentUser();
    if (!user) return null;
    const { data, error } = await sb
      .from("profiles")
      .select("id,nome,perfil")
      .eq("id", user.id)
      .maybeSingle();
    if (error) throw error;
    return data ? { ...data, email: user.email } : null;
  }

  async function upsertProspects(items) {
    const sb = client();
    if (!sb) throw new Error("Supabase ainda nao configurado.");
    const payload = (items || []).map(item => ({
      id: String(item.id),
      ponto: item.ponto,
      cidade: item.cidade || "",
      uf: item.uf || "",
      prioridade: item.prioridade || "",
      tipo: item.tipo || "",
      status: item.status || "",
      etapa: item.etapa || "",
      contato: item.contato || "",
      potencia_kw: Number(item.kw || 0),
      raw_data: item,
      updated_at: new Date().toISOString()
    }));
    if (!payload.length) return { count: 0 };
    const { error } = await sb.from("prospeccao_areas").upsert(payload, { onConflict: "id" });
    if (error) throw error;
    return { count: payload.length };
  }

  async function ensureCoreWorks(items) {
    const sb = client();
    if (!sb) throw new Error("Supabase ainda nao configurado.");
    const user = await currentUser();
    if (!user) throw new Error("Entre com seu usuario Supabase antes de sincronizar a base.");
    const core = (items || []).filter(item => item?.id);
    if (!core.length) return { inserted: 0, existing: 0, total: 0 };
    const { count: existingCount, error: readError } = await sb
      .from("obras")
      .select("id", { count: "exact", head: true });
    if (readError) throw readError;
    if (Number(existingCount || 0) > 0) {
      return { inserted: 0, existing: Number(existingCount || 0), total: core.length, seeded: false };
    }
    const payload = core.map(item => ({
      id: String(item.id),
      nome: item.nome,
      cliente: item.cliente || item.nome || "",
      local: item.local || "",
      status_exec: item.status || "Projeto",
      progresso: Number(item.pct || 0),
      potencia_kw: Number(item.kw || 0),
      carregadores: item.carregadores || "",
      criticas: Number(item.crit || 0),
      origem: "base-oficial-app",
      raw_data: item,
      updated_at: new Date().toISOString()
    }));
    const { error: insertError } = await sb.from("obras").insert(payload);
    if (insertError) throw insertError;
    return { inserted: payload.length, existing: 0, total: core.length, seeded: true };
  }

  async function loadRechargeWorks() {
    const sb = client();
    if (!sb) return [];
    const user = await currentUser();
    if (!user) return [];
    const { data, error } = await sb
      .from("obras")
      .select("id,nome,cliente,local,status_exec,progresso,potencia_kw,carregadores,criticas,raw_data,updated_at")
      .order("nome", { ascending: true });
    if (error) throw error;
    return (data || []).map(row => ({
      ...(row.raw_data || {}),
      id: row.id,
      nome: row.nome || row.id,
      cliente: row.cliente || "",
      local: row.local || "",
      status: row.status_exec || "",
      statusExec: row.status_exec || "",
      pct: Number(row.progresso || 0),
      kw: Number(row.potencia_kw || 0),
      carregadores: row.carregadores || "",
      crit: Number(row.criticas || 0),
      updatedAt: row.updated_at || "",
      source: "supabase"
    }));
  }

  function safePathPart(value) {
    return String(value || "arquivo")
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")
      .replace(/[^a-zA-Z0-9._-]+/g, "-")
      .replace(/^-+|-+$/g, "")
      .slice(0, 90) || "arquivo";
  }

  async function uploadDocumentFile(workId, workName, docId, file) {
    const sb = client();
    if (!sb) throw new Error("Supabase ainda nao configurado.");
    const user = await currentUser();
    if (!user) throw new Error("Entre no Supabase antes de enviar arquivos.");
    const fileName = safePathPart(file.name);
    const path = `${safePathPart(workId)}/${safePathPart(docId)}/${Date.now()}-${fileName}`;
    const { error: uploadError } = await sb.storage
      .from("obra-documentos")
      .upload(path, file, { cacheControl: "3600", upsert: false, contentType: file.type || "application/octet-stream" });
    if (uploadError) throw uploadError;
    const { data: signed, error: signedError } = await sb.storage
      .from("obra-documentos")
      .createSignedUrl(path, 60 * 60 * 24 * 7);
    if (signedError) throw signedError;
    const link = signed?.signedUrl || "";
    const { error: docError } = await sb.from("obra_documentos").upsert({
      obra_id: workId,
      documento_id: docId,
      nome: file.name,
      status: "done",
      link,
      storage_path: path,
      raw_data: { workName, fileName: file.name, mimeType: file.type || "", size: file.size || 0, storagePath: path },
      updated_at: new Date().toISOString()
    }, { onConflict: "obra_id,documento_id" });
    if (docError) throw docError;
    return { link, storagePath: path, fileName: file.name };
  }

  function jsonArrayLength(value) {
    return Array.isArray(value) ? value.length : 0;
  }

  async function insertAuditLog(sb, user, item) {
    const { error } = await sb.from("app_audit_log").insert({
      modulo: item.modulo || "recargas",
      entidade_tipo: item.entidadeTipo || "obra_recargas_base",
      entidade_id: item.entidadeId || null,
      acao: item.acao || "update",
      resumo: item.resumo || {},
      usuario_id: user?.id || null,
      usuario_email: user?.email || null
    });
    if (error) throw error;
  }

  async function archiveExistingRechargeBase(sb, user, workId, action, origin, existingData = null) {
    const id = String(workId || "geral");
    let data = existingData;
    if (!data) {
      const result = await sb
        .from("obra_recargas_base")
        .select("obra_id,arquivos,recargas,resumo,updated_at")
        .eq("obra_id", id)
        .maybeSingle();
      if (result.error) throw result.error;
      data = result.data;
    }
    if (!data) return null;

    const files = data.arquivos || [];
    const charges = data.recargas || [];
    const summary = data.resumo || {};
    const { error: historyError } = await sb.from("obra_recargas_historico").insert({
      obra_id: id,
      acao: action,
      origem: origin,
      arquivos: files,
      recargas: charges,
      resumo: summary,
      recargas_count: jsonArrayLength(charges),
      arquivos_count: jsonArrayLength(files),
      usuario_id: user?.id || null,
      usuario_email: user?.email || null,
      base_updated_at: data.updated_at || null
    });
    if (historyError) throw historyError;
    return { files: jsonArrayLength(files), charges: jsonArrayLength(charges), updatedAt: data.updated_at };
  }

  async function saveRechargeBase(workId, payload) {
    const sb = client();
    if (!sb) throw new Error("Supabase ainda nao configurado.");
    const user = await currentUser();
    if (!user) throw new Error("Entre no Supabase antes de salvar recargas.");
    const files = Array.isArray(payload?.files) ? payload.files : [];
    const charges = Array.isArray(payload?.charges) ? payload.charges : [];
    let summary = {
      ...(payload?.summary || {}),
      monthlyClosings: payload?.monthlyClosings || payload?.summary?.monthlyClosings || {},
      financialSettings: payload?.financialSettings || payload?.summary?.financialSettings || {}
    };
    const id = String(workId || "geral");
    const mutationIntent = String(payload?.mutationIntent || "save");
    // Parâmetros/faturas salvos por outra pessoa enquanto esta tela importava não
    // podem ser apagados pela importação: junta o resumo com o da nuvem.
    if (summaryBases.has(id)) {
      const { data: cur, error: curError } = await sb.from("obra_recargas_base").select("resumo").eq("obra_id", id).maybeSingle();
      if (curError) throw new Error(`Não consegui conferir a base atual na nuvem (${curError.message}). Nada foi gravado.`);
      if (cur) summary = mergeOrThrow(summaryBases.get(id), summary, cur.resumo || {}, "a base de recargas desta obra");
    }
    // O banco (gatilho guard_recharge_base_shrink) só aceita encolher a base
    // quando a operação declara que é remoção/correção/desfazer.
    summary.lastMutationIntent = mutationIntent;
    // NOVA PLATAFORMA — trava contra perda de base: uma gravação comum (importar
    // planilha, salvar, fechar mês) nunca pode tirar planilhas já salvas nem
    // encolher as recargas. Só remover arquivo, corrigir mês e desfazer podem.
    const shrinkAllowed = new Set(["explicit_empty_replace", "month_correction", "undo_import", "remove_file"]);
    if (!shrinkAllowed.has(mutationIntent)) {
      const { data: current, error: currentError } = await sb.from("obra_recargas_base").select("arquivos,resumo").eq("obra_id", id).maybeSingle();
      if (currentError) throw new Error(`Não consegui conferir a base atual na nuvem (${currentError.message}). Nada foi gravado.`);
      // Uma planilha nova do mesmo mês e da mesma estação substitui a anterior (é o
      // uso normal: a exportação diária da Spott). Bloqueia só quando some a
      // cobertura de um mês/estação que já estava salvo.
      const norm = v => String(v || "").trim().toLowerCase();
      const coverKey = f => (f && typeof f === "object") ? `${norm(f.month)}|${norm(f.station)}` : "";
      const nameKey = f => norm(f && typeof f === "object" ? (f.name || f.fileName || f.nome) : f);
      const incomingCover = new Set(files.map(coverKey).filter(k => k !== "|"));
      const incomingNames = new Set(files.map(nameKey));
      const lost = (Array.isArray(current?.arquivos) ? current.arquivos : [])
        .filter(f => { const c = coverKey(f); return c && c !== "|" ? !incomingCover.has(c) : !incomingNames.has(nameKey(f)); })
        .map(f => (f && typeof f === "object") ? `${f.name || "planilha"}${f.month ? ` (${f.month})` : ""}` : String(f));
      if (lost.length) {
        throw new Error(`Gravação bloqueada para proteger a base: ela deixaria sem planilha ${lost.length} mês(es) já salvos (${lost.slice(0, 3).join(", ")}${lost.length > 3 ? "…" : ""}). Recarregue a página (Ctrl+F5) e importe de novo. Nada foi gravado.`);
      }
      const existingCount = Number(current?.resumo?.charges || 0);
      // Folga de 10%: limpeza de linhas repetidas pode reduzir um pouco; base parcial reduz muito.
      if (existingCount > 0 && charges.length < existingCount * 0.9) {
        throw new Error(`Gravação bloqueada para proteger a base: a nuvem tem ${existingCount} recarga(s) e esta gravação deixaria ${charges.length}. Recarregue a página (Ctrl+F5) e importe de novo. Nada foi gravado.`);
      }
    }
    const { data: atomicResult, error: atomicError } = await sb.rpc("save_recharge_base_atomic", {
      p_obra_id: id,
      p_files: files,
      p_charges: charges,
      p_summary: summary,
      p_mutation_intent: mutationIntent
    });
    if (!atomicError) {
      rememberSummary(id, summary);
      return {
        cloud: true,
        files: Number(atomicResult?.files ?? files.length),
        charges: Number(atomicResult?.charges ?? charges.length),
        normalizedCharges: Number(atomicResult?.normalizedCharges ?? charges.length),
        history: Boolean(atomicResult?.history)
      };
    }
    // Keep compatibility while the database migration is being deployed.
    if (!/save_recharge_base_atomic|schema cache|function/i.test(String(atomicError.message || ""))) {
      throw atomicError;
    }
    const { data: existing, error: existingError } = await sb
      .from("obra_recargas_base")
      .select("obra_id,arquivos,recargas,resumo,updated_at")
      .eq("obra_id", id)
      .maybeSingle();
    if (existingError) throw existingError;
    const existingCharges = jsonArrayLength(existing?.recargas);
    const explicitEmptyIntents = new Set(["explicit_empty_replace", "month_correction", "undo_import", "remove_file"]);
    if (!charges.length && existingCharges > 0 && !explicitEmptyIntents.has(mutationIntent)) {
      throw new Error(`Gravacao vazia bloqueada: a base em nuvem possui ${existingCharges} recarga(s).`);
    }
    const previous = await archiveExistingRechargeBase(sb, user, workId, "before_upsert", "saveRechargeBase", existing);
    const normalizedCharges = await replaceRechargeSessions(id, charges);
    const { error } = await sb.from("obra_recargas_base").upsert({
      obra_id: id,
      arquivos: files,
      recargas: charges,
      resumo: summary,
      updated_at: new Date().toISOString()
    }, { onConflict: "obra_id" });
    if (error) throw error;
    rememberSummary(id, summary);
    await insertAuditLog(sb, user, {
      entidadeId: String(workId || "geral"),
      acao: "save_recharge_base",
      resumo: {
        previous,
        next: { files: files.length, charges: charges.length },
        mutationIntent,
        workName: summary.workName || payload?.workName || ""
      }
    });
    return { cloud: true, files: files.length, charges: charges.length, normalizedCharges, history: Boolean(previous) };
  }

  // NOVA PLATAFORMA — duas pessoas (ou duas abas) salvando ao mesmo tempo.
  // Guardamos a versão de cada bloco como foi LIDA da nuvem (base). Na gravação
  // relemos a nuvem e juntamos campo a campo: o que esta tela mudou em relação à
  // base entra; o que só a outra pessoa mudou é mantido. Se as duas mudaram o
  // mesmo campo para valores diferentes, nada é gravado e a tela avisa.
  const summaryBases = new Map();
  let matrixBase = null;
  const jclone = v => (v === undefined ? undefined : JSON.parse(JSON.stringify(v)));
  const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
  const isObj = v => v && typeof v === "object" && !Array.isArray(v);
  const byIdList = v => Array.isArray(v) && v.every(i => isObj(i) && i.id !== undefined && i.id !== null && i.id !== "") && new Set(v.map(i => String(i.id))).size === v.length;
  const VOLATILE = new Set(["updatedAt", "lastMutationIntent"]);
  function merge3(base, local, cloud, path, conflicts) {
    if (same(local, cloud)) return jclone(local);
    if (same(local, base)) return jclone(cloud);   // só a nuvem mudou
    if (same(cloud, base)) return jclone(local);   // só esta tela mudou
    if (isObj(local) && isObj(cloud)) {
      const b = isObj(base) ? base : {};
      const out = {};
      new Set([...Object.keys(cloud), ...Object.keys(local)]).forEach(k => {
        const has = o => Object.prototype.hasOwnProperty.call(o, k);
        if (VOLATILE.has(k)) { out[k] = jclone(has(local) ? local[k] : cloud[k]); return; }
        const v = merge3(b[k], has(local) ? local[k] : undefined, has(cloud) ? cloud[k] : undefined, path ? `${path}.${k}` : k, conflicts);
        if (v !== undefined) out[k] = v;
      });
      return out;
    }
    // Listas com id (custos da matriz, cotistas…): junta item a item pelo id.
    if (byIdList(local) && byIdList(cloud) && (base === undefined || byIdList(base))) {
      const map = list => new Map((Array.isArray(list) ? list : []).map(i => [String(i.id), i]));
      const B = map(base), L = map(local), C = map(cloud);
      const out = [];
      [...new Set([...L.keys(), ...C.keys()])].forEach(key => {
        const v = merge3(B.get(key), L.get(key), C.get(key), `${path}[${key}]`, conflicts);
        if (v !== undefined) out.push(v);
      });
      return out;
    }
    conflicts.push(path || "(registro)");
    return jclone(local);
  }
  function mergeOrThrow(base, local, cloud, label) {
    if (base === undefined || base === null) return local;
    const conflicts = [];
    const merged = merge3(base, local, cloud || {}, "", conflicts);
    if (conflicts.length) {
      const err = new Error(`Outra pessoa (ou outra aba) alterou ${label} ao mesmo tempo, nos mesmos campos (${conflicts.slice(0, 4).join(", ")}${conflicts.length > 4 ? "…" : ""}). Nada foi gravado. Recarregue a página para ver a versão atual e refaça a alteração.`);
      err.code = "UBY_CONFLICT";
      err.conflicts = conflicts;
      throw err;
    }
    return merged;
  }
  function rememberSummary(obraId, resumo) {
    if (obraId === undefined || obraId === null) return;
    summaryBases.set(String(obraId), jclone(resumo || {}));
  }

  async function saveRechargeMetadata(workId, payload = {}) {
    const sb = client();
    if (!sb) throw new Error("Supabase ainda nao configurado.");
    const user = await currentUser();
    if (!user) throw new Error("Entre no Supabase antes de salvar configuracoes de recargas.");
    const id = String(workId || "geral");
    const { data: existing, error: readError } = await sb
      .from("obra_recargas_base")
      .select("resumo,updated_at")
      .eq("obra_id", id)
      .maybeSingle();
    if (readError) throw readError;
    const existingSummary = existing?.resumo || {};
    const incomingSummary = payload?.summary || {};
    const build = from => ({
      ...from,
      workId: from.workId || payload?.workId || id,
      workName: from.workName || payload?.workName || incomingSummary.workName || "",
      monthlyClosings: payload?.monthlyClosings || incomingSummary.monthlyClosings || from.monthlyClosings || {},
      financialSettings: payload?.financialSettings || incomingSummary.financialSettings || from.financialSettings || {},
      matrizCosts: payload?.matrizCosts || incomingSummary.matrizCosts || from.matrizCosts || [],
      stationAvailability: payload?.stationAvailability || incomingSummary.stationAvailability || from.stationAvailability || {},
      operationalPowerKw: Number(payload?.operationalPowerKw || incomingSummary.operationalPowerKw || from.operationalPowerKw || 0),
      operationalPowerHistory: Array.isArray(payload?.operationalPowerHistory) ? payload.operationalPowerHistory
        : Array.isArray(incomingSummary.operationalPowerHistory) ? incomingSummary.operationalPowerHistory : (from.operationalPowerHistory || []),
      ubyOperationOverrides: payload?.ubyOperationOverrides || incomingSummary.ubyOperationOverrides || from.ubyOperationOverrides || {},
      ubyAreaAccounting: payload?.ubyAreaAccounting || incomingSummary.ubyAreaAccounting || from.ubyAreaAccounting || {},
      updatedAt: new Date().toISOString()
    });
    // Versão desta tela = o que ela leu (base) + o que ela enviou; junta com a nuvem atual.
    const base = summaryBases.get(id);
    const summary = base ? mergeOrThrow(base, build(base), existingSummary, "a configuração deste carregador") : build(existingSummary);
    const updatedAt = new Date().toISOString();
    if (existing) {
      const { error: updateError } = await sb
        .from("obra_recargas_base")
        .update({ resumo: summary, updated_at: updatedAt })
        .eq("obra_id", id);
      if (updateError) throw updateError;
    } else {
      // Uma obra concluida pode receber configuracoes (horario, classificacao
      // UBY) antes da primeira importacao. Cria somente a casca vazia, sem
      // sessoes nem arquivos, para que a proxima planilha continue sendo a
      // fonte operacional da base.
      const { error: insertError } = await sb
        .from("obra_recargas_base")
        .upsert({ obra_id: id, arquivos: [], recargas: [], resumo: summary, updated_at: updatedAt }, { onConflict: "obra_id" });
      if (insertError) throw insertError;
    }
    rememberSummary(id, summary);
    await insertAuditLog(sb, user, {
      entidadeId: id,
      acao: "save_recharge_metadata",
      resumo: {
        workName: summary.workName || payload?.workName || "",
        metadataType: String(payload?.metadataType || "settings"),
        chargesPreserved: Number(summary.charges || 0)
      }
    });
    return { cloud: true, charges: Number(summary.charges || 0), metadataOnly: true };
  }

  // Custos compartilhados nao pertencem a uma obra especifica. Manter essa
  // matriz fora de obra_recargas_base evita violar a chave estrangeira de obras.
  async function loadFinancialMatrix() {
    const sb = client();
    if (!sb) return null;
    if (!(await currentUser())) return null;
    const { data, error } = await sb
      .from("uby_financial_matrix")
      .select("id,payload,updated_at")
      .eq("id", "shared-costs")
      .maybeSingle();
    if (error) throw error;
    if (!data) return null;
    matrixBase = jclone(data.payload || {});
    return {
      matrizCosts: Array.isArray(data.payload?.matrizCosts) ? data.payload.matrizCosts : [],
      networkDistribution: data.payload?.networkDistribution && typeof data.payload.networkDistribution === 'object' ? data.payload.networkDistribution : {},
      updatedAt: data.updated_at
    };
  }

  // Clube UBY na nuvem (linha própria, nunca a "shared-costs").
  const CLUB_DOC_ID = "club-uby";
  async function loadClubData() {
    const sb = client();
    if (!sb) throw new Error("Supabase ainda nao configurado.");
    if (!(await currentUser())) throw new Error("Entre na plataforma para ler o Clube UBY.");
    const { data, error } = await sb.from("uby_financial_matrix").select("payload,updated_at").eq("id", CLUB_DOC_ID).maybeSingle();
    if (error) throw error;
    return { payload: data?.payload && typeof data.payload === "object" ? data.payload : null, updatedAt: data?.updated_at || null };
  }
  // Relê a nuvem, aplica a alteração (mutate) e grava — nunca a partir de cópia velha.
  async function saveClubData(mutate, summary = {}) {
    const sb = client();
    if (!sb) throw new Error("Supabase ainda nao configurado.");
    const user = await currentUser();
    if (!user) throw new Error("Entre na plataforma antes de salvar o Clube UBY.");
    const current = await loadClubData();
    const base = JSON.parse(JSON.stringify(current.payload || {}));
    const next = await mutate(base);
    if (!next || typeof next !== "object") throw new Error("Alteração do Clube inválida. Nada foi gravado.");
    next.updatedAt = new Date().toISOString();
    const { data, error } = await sb.from("uby_financial_matrix")
      .upsert({ id: CLUB_DOC_ID, payload: next, updated_by: user.id, updated_at: next.updatedAt }, { onConflict: "id" })
      .select("id,updated_at").single();
    if (error) throw error;
    await insertAuditLog(sb, user, { modulo: "clube", entidadeTipo: "uby_financial_matrix", entidadeId: CLUB_DOC_ID, acao: summary.acao || "save_club", resumo: summary });
    return { payload: next, updatedAt: data?.updated_at || next.updatedAt };
  }

  // Usos dos benefícios pelo QR do balcão (gravados pela função clube-beneficio).
  async function loadClubPartnerUses(fromIso, toIso) {
    const sb = client();
    if (!sb) throw new Error("Supabase ainda nao configurado.");
    if (!(await currentUser())) throw new Error("Entre na plataforma para ler os usos do Clube UBY.");
    const rows = [];
    for (let offset = 0; ; offset += 1000) {
      const { data, error } = await sb.from("club_partner_uses")
        .select("id,created_at,partner_id,benefit_id,description,client_key,client_name,code,status")
        .gte("created_at", fromIso).lt("created_at", toIso)
        .order("created_at", { ascending: false }).range(offset, offset + 999);
      if (error) throw error;
      rows.push(...(data || []));
      if (!data || data.length < 1000) break;
    }
    return rows;
  }
  async function cancelClubPartnerUse(id) {
    const sb = client();
    if (!sb) throw new Error("Supabase ainda nao configurado.");
    const user = await currentUser();
    if (!user) throw new Error("Entre na plataforma antes de cancelar um uso.");
    const { error } = await sb.from("club_partner_uses")
      .update({ status: "CANCELADO", cancelled_at: new Date().toISOString(), cancelled_by: user.id })
      .eq("id", id).eq("status", "CONFIRMADO");
    if (error) throw error;
    await insertAuditLog(sb, user, { modulo: "clube", entidadeTipo: "club_partner_uses", entidadeId: id, acao: "cancel_partner_use", resumo: {} });
  }

  // Seguros e garantias. As funções de gravação não abrem o escopo sozinhas:
  // a tela chama UBY_SUPABASE.comGravacao("seguros", ...).
  const SEGUROS_CAMPOS_PROIBIDOS = ["id", "criado_em", "criado_por", "atualizado_em", "renovado_por", "substitui_id", "ultimo_marco", "ultimo_aviso_dia"];
  const SEGUROS_TIPOS_DOC = ["application/pdf", "image/jpeg", "image/png"];

  async function segurosCliente(msgLogin) {
    const sb = client();
    if (!sb) throw new Error("Supabase ainda nao configurado.");
    const user = await currentUser();
    if (!user) throw new Error(msgLogin);
    return { sb, user };
  }

  async function listSeguros() {
    const { sb } = await segurosCliente("Entre na plataforma para ver os seguros e garantias.");
    const { data, error } = await sb.from("uby_seguros").select("*").order("vence");
    if (error) throw error;
    return data || [];
  }

  async function salvarSeguro(row) {
    const { sb, user } = await segurosCliente("Entre na plataforma antes de salvar o seguro ou garantia.");
    const id = row && row.id;
    const payload = {};
    Object.keys(row || {}).forEach(k => { if (!SEGUROS_CAMPOS_PROIBIDOS.includes(k)) payload[k] = row[k]; });
    const query = id ? sb.from("uby_seguros").update(payload).eq("id", id) : sb.from("uby_seguros").insert(payload);
    const { data, error } = await query.select().single();
    if (error) throw error;
    await insertAuditLog(sb, user, {
      modulo: "seguros", entidadeTipo: "uby_seguros", entidadeId: data.id, acao: id ? "update" : "insert",
      resumo: { descricao: data.descricao, vence: data.vence }
    });
    return data;
  }

  async function renovarSeguro(antigoId, novo) {
    const { sb, user } = await segurosCliente("Entre na plataforma antes de renovar o seguro ou garantia.");
    const { data, error } = await sb.rpc("uby_seguro_renovar", { p_antigo: antigoId, p_novo: novo || {} });
    if (error) throw error;
    await insertAuditLog(sb, user, {
      modulo: "seguros", entidadeTipo: "uby_seguros", entidadeId: data, acao: "renovar",
      resumo: { substitui: antigoId, vence: (novo || {}).vence || "" }
    });
    return data;
  }

  async function encerrarSeguro(id, motivo) {
    const { sb, user } = await segurosCliente("Entre na plataforma antes de encerrar o seguro ou garantia.");
    const { data, error } = await sb.from("uby_seguros")
      .update({ encerrado_em: new Date().toISOString(), encerrado_motivo: motivo || null })
      .eq("id", id).select().single();
    if (error) throw error;
    await insertAuditLog(sb, user, {
      modulo: "seguros", entidadeTipo: "uby_seguros", entidadeId: id, acao: "encerrar",
      resumo: { descricao: data.descricao, vence: data.vence, motivo: motivo || "" }
    });
  }

  async function enviarDocumentoSeguro(file) {
    if (!file) throw new Error("Escolha um arquivo para anexar.");
    if (!SEGUROS_TIPOS_DOC.includes(file.type)) throw new Error("Envie o documento em PDF, JPG ou PNG.");
    if (Number(file.size || 0) > 10 * 1024 * 1024) throw new Error("O arquivo deve ter no máximo 10 MB.");
    const { sb } = await segurosCliente("Entre na plataforma antes de enviar o documento.");
    const uuid = window.crypto?.randomUUID ? window.crypto.randomUUID() : `${Date.now()}-${Math.random().toString(16).slice(2)}`;
    const nome = String(file.name || "documento");
    const caminho = `${new Date().getFullYear()}/${uuid}-${safePathPart(nome)}`;
    const { error } = await sb.storage.from("uby-seguros").upload(caminho, file, { contentType: file.type, upsert: false });
    if (error) throw error;
    return { path: caminho, nome };
  }

  async function linkDocumentoSeguro(caminho) {
    const { sb } = await segurosCliente("Entre na plataforma para abrir o documento.");
    const { data, error } = await sb.storage.from("uby-seguros").createSignedUrl(caminho, 60);
    if (error) throw error;
    return data.signedUrl;
  }

  // Extratos bancários e conferência (linha própria "bank-uby"; gravada só pela tela
  // Parâmetros · Pagamentos, dentro do PARAMS_SCOPE). Mesmo padrão do Clube: relê antes de gravar.
  const BANK_DOC_ID = "bank-uby";
  async function loadBankData() {
    const sb = client();
    if (!sb) throw new Error("Supabase ainda nao configurado.");
    if (!(await currentUser())) throw new Error("Entre na plataforma para ler os extratos.");
    const { data, error } = await sb.from("uby_financial_matrix").select("payload,updated_at").eq("id", BANK_DOC_ID).maybeSingle();
    if (error) throw error;
    return { payload: data?.payload && typeof data.payload === "object" ? data.payload : null, updatedAt: data?.updated_at || null };
  }
  async function saveBankData(mutate, summary = {}) {
    const sb = client();
    if (!sb) throw new Error("Supabase ainda nao configurado.");
    const user = await currentUser();
    if (!user) throw new Error("Entre na plataforma antes de salvar o extrato.");
    const current = await loadBankData();
    const base = JSON.parse(JSON.stringify(current.payload || {}));
    const next = await mutate(base);
    if (!next || typeof next !== "object" || !Array.isArray(next.transactions)) throw new Error("Alteração do extrato inválida. Nada foi gravado.");
    next.updatedAt = new Date().toISOString();
    const { data, error } = await sb.from("uby_financial_matrix")
      .upsert({ id: BANK_DOC_ID, payload: next, updated_by: user.id, updated_at: next.updatedAt }, { onConflict: "id" })
      .select("id,updated_at").single();
    if (error) throw error;
    await insertAuditLog(sb, user, { modulo: "financeiro", entidadeTipo: "uby_financial_matrix", entidadeId: BANK_DOC_ID, acao: summary.acao || "save_bank", resumo: summary });
    return { payload: next, updatedAt: data?.updated_at || next.updatedAt };
  }

  async function saveFinancialMatrix(matrizCosts = [], networkDistribution) {
    const sb = client();
    if (!sb) throw new Error("Supabase ainda nao configurado.");
    const user = await currentUser();
    if (!user) throw new Error("Entre no Supabase antes de salvar a matriz financeira.");
    let resolvedDistribution = networkDistribution && typeof networkDistribution === 'object' ? networkDistribution : null;
    const { data: existing, error: existingError } = await sb
      .from("uby_financial_matrix")
      .select("payload")
      .eq("id", "shared-costs")
      .maybeSingle();
    if (existingError) throw new Error(`Não consegui conferir a matriz na nuvem (${existingError.message}). Nada foi gravado.`);
    // Clientes com a versão anterior só enviam custos. Preserve a política de
    // cotas já salva em vez de sobrescrever o JSON compartilhado com vazio.
    if (!resolvedDistribution) {
      resolvedDistribution = existing?.payload?.networkDistribution && typeof existing.payload.networkDistribution === 'object'
        ? existing.payload.networkDistribution : {};
    }
    let payload = {
      matrizCosts: Array.isArray(matrizCosts) ? matrizCosts : [],
      networkDistribution: resolvedDistribution
    };
    // Junta com o que outra pessoa gravou desde a leitura (custos por id, cotas, fechamentos).
    if (matrixBase && existing?.payload) payload = mergeOrThrow(matrixBase, payload, existing.payload, "a matriz de custos / cotas");
    const { data, error } = await sb
      .from("uby_financial_matrix")
      .upsert({
        id: "shared-costs",
        payload,
        updated_by: user.id,
        updated_at: new Date().toISOString()
      }, { onConflict: "id" })
      .select("id,updated_at")
      .single();
    if (error) throw error;
    matrixBase = jclone(payload);
    await insertAuditLog(sb, user, {
      entidadeTipo: "uby_financial_matrix",
      entidadeId: "shared-costs",
      acao: "save_financial_matrix",
      resumo: { costs: payload.matrizCosts.length, quotas: Number(payload.networkDistribution?.totalQuotas || 0) }
    });
    return { cloud: true, updatedAt: data?.updated_at || null };
  }

  // Documentos financeiros nao sao incluidos no payload da matriz: os metadados
  // ficam em tabela propria e o arquivo privado so e baixado quando solicitado.
  async function loadFinanceDocuments(options = {}) {
    const sb = client();
    if (!sb || !(await currentUser())) return [];
    const scope = String(options.scope || 'matrix');
    let query = sb
      .from('uby_finance_documents')
      .select('id,scope,work_id,matrix_cost_id,competence_key,supplier,category,document_number,document_type,amount,due_date,status,installment_number,installment_total,storage_path,file_name,mime_type,file_size,notes,created_by_email,created_at,updated_at')
      .eq('scope', scope)
      .order('due_date', { ascending: true, nullsFirst: false })
      .order('created_at', { ascending: false })
      .limit(Math.min(200, Math.max(1, Number(options.limit || 100))));
    if (options.competenceKey) query = query.eq('competence_key', String(options.competenceKey));
    if (options.workId) query = query.eq('work_id', String(options.workId));
    const { data, error } = await query;
    if (error) throw error;
    return data || [];
  }

  async function createFinanceDocument(record = {}, file = null) {
    const sb = client();
    if (!sb) throw new Error('Supabase ainda nao configurado.');
    const user = await currentUser();
    if (!user) throw new Error('Entre no Supabase antes de salvar o documento financeiro.');
    const fallbackUuid = () => 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, char => {
      const value = Math.floor(Math.random() * 16);
      return (char === 'x' ? value : ((value & 0x3) | 0x8)).toString(16);
    });
    const id = String(record.id || (window.crypto?.randomUUID ? window.crypto.randomUUID() : fallbackUuid()));
    let storagePath = '';
    try {
      if (file) {
        const permitted = ['application/pdf', 'image/jpeg', 'image/png', 'image/webp'];
        if (!permitted.includes(file.type)) throw new Error('Envie PDF, JPG, PNG ou WEBP.');
        if (Number(file.size || 0) > 15728640) throw new Error('O arquivo deve ter no maximo 15 MB.');
        const sanitized = String(file.name || 'documento').replace(/[^a-zA-Z0-9._-]/g, '_');
        storagePath = `${user.id}/${id}/${sanitized}`;
        const { error: uploadError } = await sb.storage.from('finance-documents').upload(storagePath, file, { contentType: file.type, upsert: false });
        if (uploadError) throw uploadError;
      }
      const payload = {
        id,
        scope: String(record.scope || 'matrix'),
        work_id: record.workId ? String(record.workId) : null,
        matrix_cost_id: record.matrixCostId ? String(record.matrixCostId) : null,
        competence_key: String(record.competenceKey || ''),
        supplier: String(record.supplier || ''),
        category: String(record.category || 'Outros custos'),
        document_number: String(record.documentNumber || ''),
        document_type: String(record.documentType || 'boleto'),
        amount: Math.max(0, Number(record.amount || 0)),
        due_date: record.dueDate || null,
        status: ['pending', 'paid', 'cancelled'].includes(record.status) ? record.status : 'pending',
        installment_number: record.installmentNumber ? Math.max(1, Number(record.installmentNumber)) : null,
        installment_total: record.installmentTotal ? Math.max(1, Number(record.installmentTotal)) : null,
        storage_path: storagePath || null,
        file_name: file?.name || null,
        mime_type: file?.type || null,
        file_size: file?.size || null,
        notes: String(record.notes || ''),
        created_by: user.id,
        created_by_email: user.email || '',
        updated_at: new Date().toISOString()
      };
      const { data, error } = await sb.from('uby_finance_documents').insert(payload).select().single();
      if (error) throw error;
      await insertAuditLog(sb, user, { entidadeTipo: 'uby_finance_documents', entidadeId: id, acao: 'create_finance_document', resumo: { scope: payload.scope, competence: payload.competence_key, amount: payload.amount, attached: !!storagePath } });
      return data;
    } catch (error) {
      if (storagePath) await sb.storage.from('finance-documents').remove([storagePath]).catch(() => {});
      throw error;
    }
  }

  async function openFinanceDocument(id) {
    const sb = client();
    if (!sb || !(await currentUser())) throw new Error('Entre no Supabase para abrir o documento.');
    const { data: row, error } = await sb.from('uby_finance_documents').select('storage_path,file_name').eq('id', String(id)).maybeSingle();
    if (error) throw error;
    if (!row?.storage_path) throw new Error('Este lancamento nao possui arquivo anexado.');
    const { data, error: signedError } = await sb.storage.from('finance-documents').createSignedUrl(row.storage_path, 60);
    if (signedError) throw signedError;
    return { url: data.signedUrl, fileName: row.file_name || 'documento' };
  }

  async function deleteFinanceDocument(id) {
    const sb = client();
    if (!sb) throw new Error('Supabase ainda nao configurado.');
    const user = await currentUser();
    if (!user) throw new Error('Entre no Supabase antes de excluir o documento.');
    const { data: row, error: readError } = await sb.from('uby_finance_documents').select('id,storage_path,scope,competence_key,amount').eq('id', String(id)).maybeSingle();
    if (readError) throw readError;
    if (!row) return { deleted: false };
    if (row.storage_path) {
      const { error: storageError } = await sb.storage.from('finance-documents').remove([row.storage_path]);
      if (storageError) throw storageError;
    }
    const { error } = await sb.from('uby_finance_documents').delete().eq('id', String(id));
    if (error) throw error;
    await insertAuditLog(sb, user, { entidadeTipo: 'uby_finance_documents', entidadeId: String(id), acao: 'delete_finance_document', resumo: { scope: row.scope, competence: row.competence_key, amount: row.amount } });
    return { deleted: true };
  }

  async function clearRechargeBase(workId) {
    const sb = client();
    if (!sb) throw new Error("Supabase ainda nao configurado.");
    const user = await currentUser();
    if (!user) throw new Error("Entre no Supabase antes de excluir recargas.");
    const previous = await archiveExistingRechargeBase(sb, user, workId, "before_clear", "clearRechargeBase");
    await replaceRechargeSessions(String(workId || "geral"), []);
    const { error } = await sb.from("obra_recargas_base").upsert({
      obra_id: String(workId || "geral"),
      arquivos: [],
      recargas: [],
      resumo: {
        workId: String(workId || "geral"),
        charges: 0,
        files: 0,
        clearedAt: new Date().toISOString()
      },
      updated_at: new Date().toISOString()
    }, { onConflict: "obra_id" });
    if (error) throw error;
    await insertAuditLog(sb, user, {
      entidadeId: String(workId || "geral"),
      acao: "clear_recharge_base",
      resumo: { previous, next: { files: 0, charges: 0 } }
    });
    return { cloud: true, files: 0, charges: 0, history: Boolean(previous) };
  }

  async function loadRechargeBase(workId) {
    const sb = client();
    if (!sb) return null;
    const user = await currentUser();
    if (!user) return null;
    const { data, error } = await sb
      .from("obra_recargas_base")
      .select("obra_id,arquivos,recargas,resumo,updated_at")
      .eq("obra_id", String(workId || "geral"))
      .maybeSingle();
    if (error) throw error;
    if (!data) return null;
    rememberSummary(data.obra_id, data.resumo);
    return {
      workId: data.obra_id,
      files: data.arquivos || [],
      charges: data.recargas || [],
      monthlyClosings: data.resumo?.monthlyClosings || {},
      financialSettings: data.resumo?.financialSettings || {},
      summary: data.resumo || {},
      updatedAt: data.updated_at
    };
  }

  async function loadAllRechargeBases() {
    const sb = client();
    if (!sb) return [];
    const user = await currentUser();
    if (!user) return [];
    const { data, error } = await sb
      .from("obra_recargas_base")
      .select("obra_id,arquivos,recargas,resumo,updated_at")
      .neq("obra_id", "__uby_matriz_financeira__")
      .order("updated_at", { ascending: false });
    if (error) throw error;
    (data || []).forEach(row => rememberSummary(row.obra_id, row.resumo));
    return (data || []).map(row => ({
      workId: row.obra_id,
      files: row.arquivos || [],
      charges: row.recargas || [],
      monthlyClosings: row.resumo?.monthlyClosings || {},
      financialSettings: row.resumo?.financialSettings || {},
      summary: row.resumo || {},
      updatedAt: row.updated_at
    }));
  }

  async function loadAllRechargeSummaries() {
    const sb = client();
    if (!sb) return [];
    const user = await currentUser();
    if (!user) return [];
    const { data, error } = await sb
      .from("obra_recargas_base")
      .select("obra_id,arquivos,resumo,updated_at")
      .neq("obra_id", "__uby_matriz_financeira__")
      .order("updated_at", { ascending: false });
    if (error) throw error;
    (data || []).forEach(row => rememberSummary(row.obra_id, row.resumo));
    return (data || []).map(row => ({
      workId: row.obra_id,
      files: row.arquivos || [],
      charges: [],
      summaryOnly: true,
      monthlyClosings: row.resumo?.monthlyClosings || {},
      financialSettings: row.resumo?.financialSettings || {},
      summary: row.resumo || {},
      updatedAt: row.updated_at
    }));
  }

  function normalizedSessionToCharge(row) {
    const raw = row?.raw_data && typeof row.raw_data === "object" ? row.raw_data : {};
    const durationSeconds = Number(row.duration_seconds || 0);
    const idleSeconds = Number(row.idle_seconds || 0);
    const durationText = `${String(Math.floor(durationSeconds / 3600)).padStart(2, "0")}:${String(Math.floor((durationSeconds % 3600) / 60)).padStart(2, "0")}:${String(durationSeconds % 60).padStart(2, "0")}`;
    const idleText = `${String(Math.floor(idleSeconds / 3600)).padStart(2, "0")}:${String(Math.floor((idleSeconds % 3600) / 60)).padStart(2, "0")}:${String(idleSeconds % 60).padStart(2, "0")}`;
    return {
      ...raw,
      id: raw.id || row.source_session_id || row.session_key,
      workId: row.obra_id,
      station: raw.station || row.station_name || "",
      _sourceStation: raw._sourceStation || row.source_station || "",
      connType: raw.connType || row.connector_type || "",
      startIso: raw.startIso || row.started_at || "",
      endIso: raw.endIso || row.ended_at || "",
      startStr: raw.startStr || row.started_at || "",
      endStr: raw.endStr || row.ended_at || "",
      _month: raw._month || String(row.month_key || "").slice(0, 7),
      duration: raw.duration || durationText,
      idleTime: raw.idleTime || idleText,
      energyKWh: Number(row.energy_kwh || 0),
      revenue: Number(row.revenue || 0),
      idleValue: Number(row.idle_value || 0),
      userName: raw.userName || row.user_name || "",
      userEmail: raw.userEmail || row.user_email || "",
      userPhone: raw.userPhone || row.user_phone || "",
      paymentType: raw.paymentType || row.payment_type || "",
      paymentStatus: raw.paymentStatus || row.payment_status || "",
      rawStatus: raw.rawStatus || row.raw_status || "",
      failureReason: raw.failureReason || row.failure_reason || "",
      vehicleBrand: raw.vehicleBrand || row.vehicle_brand || "",
      vehicleModel: raw.vehicleModel || row.vehicle_model || "",
      voucher: raw.voucher || row.voucher || "",
      rating: raw.rating || row.rating || "",
      reviewComment: raw.reviewComment || row.review_comment || "",
      _file: raw._file || row.source_file || "",
      _fileKey: raw._fileKey || row.source_file_key || ""
    };
  }

  async function loadRechargeSessions(filters = {}) {
    const sb = client();
    if (!sb || !(await currentUser())) return { rows: [], count: 0 };
    const limit = Math.min(Math.max(Number(filters.limit || 250), 1), 1000);
    const offset = Math.max(Number(filters.offset || 0), 0);
    let query = sb.from("recharge_sessions")
      .select("session_key,obra_id,source_session_id,station_name,source_station,connector_type,started_at,ended_at,month_key,duration_seconds,idle_seconds,energy_kwh,revenue,idle_value,payment_type,payment_status,raw_status,failure_reason,user_name,user_email,user_phone,vehicle_brand,vehicle_model,voucher,rating,review_comment,source_file,source_file_key", { count: "exact" })
      .order("started_at", { ascending: false, nullsFirst: false })
      .range(offset, offset + limit - 1);
    if (filters.workId) query = query.eq("obra_id", String(filters.workId));
    if (filters.monthKey) query = query.eq("month_key", `${String(filters.monthKey).slice(0, 7)}-01`);
    if (filters.from) query = query.gte("started_at", filters.from);
    if (filters.to) query = query.lte("started_at", filters.to);
    const { data, error, count } = await query;
    if (error) throw error;
    return { rows: (data || []).map(normalizedSessionToCharge), count: Number(count || 0) };
  }

  async function replaceRechargeSessions(workId, charges = []) {
    const sb = client();
    if (!sb) throw new Error("Supabase ainda nao configurado.");
    if (!(await currentUser())) throw new Error("Entre no Supabase antes de salvar recargas.");
    const { data, error } = await sb.rpc("replace_recharge_sessions", {
      p_obra_id: String(workId || ""),
      p_charges: Array.isArray(charges) ? charges : []
    });
    if (error) throw error;
    return Number(data || 0);
  }

  async function loadRechargeMonthlySummaries(workIds = []) {
    const sb = client();
    if (!sb || !(await currentUser())) return [];
    let query = sb.from("recharge_monthly_summary").select("obra_id,month_key,sessions,valid_sessions,customers,energy_kwh,revenue,avg_kwh_valid_session,first_session_at,last_session_at").order("month_key", { ascending: true });
    if (Array.isArray(workIds) && workIds.length) query = query.in("obra_id", workIds.map(String));
    const { data, error } = await query;
    if (error) throw error;
    return data || [];
  }

  async function loadRechargeDailySummaries(filters = {}) {
    const sb = client();
    if (!sb || !(await currentUser())) return [];
    let query = sb.from("recharge_daily_summary").select("obra_id,session_date,sessions,valid_sessions,customers,energy_kwh,revenue,avg_kwh_valid_session,failures").order("session_date", { ascending: true });
    if (Array.isArray(filters.workIds) && filters.workIds.length) query = query.in("obra_id", filters.workIds.map(String));
    if (filters.from) query = query.gte("session_date", filters.from);
    if (filters.to) query = query.lte("session_date", filters.to);
    const { data, error } = await query;
    if (error) throw error;
    return data || [];
  }

  async function loadRechargeCustomers(filters = {}) {
    const sb = client();
    // "Sem conexao" nao e o mesmo que uma tabela sem clientes.  Quem chama
    // esta funcao usa essa distincao para nao apagar o cache local enquanto o
    // usuario ainda nao entrou no Supabase (ou esta trabalhando offline).
    if (!sb || !(await currentUser())) return { rows: [], count: 0, available: false };
    const limit = Math.min(Math.max(Number(filters.limit || 100), 1), 500);
    const offset = Math.max(Number(filters.offset || 0), 0);
    let query = sb.from("recharge_customers")
      .select("customer_key,name,email,phone,complement,chargers_count,transactions_count,energy_kwh,charge_time_text,total_spent,source,raw_data,first_seen_at,last_seen_at,updated_at", { count: "exact" })
      .order("total_spent", { ascending: false })
      .range(offset, offset + limit - 1);
    if (filters.search) query = query.or(`name.ilike.%${filters.search}%,email.ilike.%${filters.search}%,phone.ilike.%${filters.search}%`);
    const { data, error, count } = await query;
    if (error) throw error;
    return { rows: data || [], count: Number(count || 0), available: true };
  }

  async function upsertRechargeCustomers(rows = []) {
    const sb = client();
    if (!sb) throw new Error("Supabase ainda nao configurado.");
    if (!(await currentUser())) throw new Error("Entre no Supabase antes de salvar clientes.");
    const payload = (Array.isArray(rows) ? rows : []).map((row, index) => ({
      customer_key: String(
        row.customerKey || row.customer_key || row.email || row.phone ||
        `name:${String(row.name || '').trim().toLowerCase() || `manual-${index}`}`
      ).toLowerCase(),
      // A coluna phone e obrigatoria no banco. Clientes importados sem
      // telefone continuam validos e devem ser sincronizados com valor vazio,
      // nunca como null (que abortaria todo o lote de clientes).
      name: row.name || "", email: row.email || null, phone: String(row.phone || ""),
      complement: row.complement || "", chargers_count: Number(row.chargers || row.chargers_count || 0),
      transactions_count: Number(row.transactions || row.transactions_count || 0),
      energy_kwh: Number(row.energy || row.energy_kwh || 0), charge_time_text: row.chargeTime || row.charge_time_text || "",
      total_spent: Number(row.spent || row.total_spent || 0), source: row.source || "importacao manual",
      raw_data: row.raw_data || row, updated_at: new Date().toISOString()
    }));
    for (let index = 0; index < payload.length; index += 200) {
      const { error } = await sb.from("recharge_customers").upsert(payload.slice(index, index + 200), { onConflict: "customer_key" });
      if (error) throw error;
    }
    return payload.length;
  }

  // Completa só telefone e CPF de clientes que já existem: a linha leva apenas essas colunas, então
  // nome, acumulados, origem e o resto ficam como estão no banco.
  async function completeRechargeCustomers(patches = []) {
    const sb = client();
    if (!sb) throw new Error("Supabase ainda nao configurado.");
    if (!(await currentUser())) throw new Error("Entre no Supabase antes de salvar clientes.");
    const now = new Date().toISOString();
    const payload = patches.map(p => ({ customer_key: p.customer_key, phone: p.phone, raw_data: p.raw_data, updated_at: now }));
    for (let index = 0; index < payload.length; index += 200) {
      const { error } = await sb.from("recharge_customers").upsert(payload.slice(index, index + 200), { onConflict: "customer_key" });
      if (error) throw error;
    }
    return payload.length;
  }

  function normalizeFinanceReportRow(row) {
    if (!row) return null;
    return {
      id: row.id,
      workId: row.obra_id,
      stationKey: row.station_key || "",
      stationName: row.station_name || "",
      reportType: row.report_type,
      periodKey: row.period_key,
      periodStart: row.period_start,
      periodEnd: row.period_end,
      status: row.status || "partial",
      version: Number(row.version || 1),
      payload: row.payload || {},
      generatedAt: row.generated_at,
      closedAt: row.closed_at,
      updatedAt: row.updated_at,
      generatedByEmail: row.generated_by_email || ""
    };
  }

  async function loadFinanceReports(filters = {}) {
    const sb = client();
    if (!sb) return [];
    const user = await currentUser();
    if (!user) return [];
    let query = sb
      .from("obra_finance_reports")
      .select("id,obra_id,station_key,station_name,report_type,period_key,period_start,period_end,status,version,payload,generated_at,closed_at,updated_at,generated_by_email")
      .is("deleted_at", null)
      .order("period_end", { ascending: false })
      .order("version", { ascending: false });
    if (filters.workId) query = query.eq("obra_id", String(filters.workId));
    if (filters.stationKey !== undefined) query = query.eq("station_key", String(filters.stationKey || ""));
    if (filters.reportType) query = query.eq("report_type", String(filters.reportType));
    if (filters.periodKey) query = query.eq("period_key", String(filters.periodKey));
    if (filters.status) query = query.eq("status", String(filters.status));
    const { data, error } = await query;
    if (error) throw error;
    return (data || []).map(normalizeFinanceReportRow).filter(Boolean);
  }

  function sameFinanceReportPayload(left, right) {
    try {
      return JSON.stringify(left || {}) === JSON.stringify(right || {});
    } catch (err) {
      return false;
    }
  }

  async function saveFinanceReport(report = {}) {
    const sb = client();
    if (!sb) throw new Error("Supabase ainda nao configurado.");
    const user = await currentUser();
    if (!user) throw new Error("Entre no Supabase antes de salvar relatorios financeiros.");
    const workId = String(report.workId || "").trim();
    const reportType = String(report.reportType || "").trim();
    const periodKey = String(report.periodKey || "").trim();
    const stationKey = String(report.stationKey || "").trim();
    const status = report.status === "closed" ? "closed" : "partial";
    if (!workId || !reportType || !periodKey || !report.periodStart || !report.periodEnd) {
      throw new Error("Relatorio incompleto: obra, tipo e periodo sao obrigatorios.");
    }

    const existing = await loadFinanceReports({ workId, stationKey, reportType, periodKey });
    const latest = existing[0] || null;
    if (latest?.status === "closed" && status === "closed" && sameFinanceReportPayload(latest.payload, report.payload)) {
      return { report: latest, unchanged: true };
    }

    const basePayload = {
      obra_id: workId,
      station_key: stationKey,
      station_name: String(report.stationName || ""),
      report_type: reportType,
      period_key: periodKey,
      period_start: report.periodStart,
      period_end: report.periodEnd,
      status,
      payload: report.payload || {},
      generated_by: user.id,
      generated_by_email: user.email || null,
      generated_at: new Date().toISOString(),
      updated_at: new Date().toISOString()
    };

    let data;
    let error;
    if (latest && latest.status !== "closed") {
      ({ data, error } = await sb
        .from("obra_finance_reports")
        .update({ ...basePayload, version: latest.version })
        .eq("id", latest.id)
        .select("id,obra_id,station_key,station_name,report_type,period_key,period_start,period_end,status,version,payload,generated_at,closed_at,updated_at,generated_by_email")
        .single());
    } else {
      ({ data, error } = await sb
        .from("obra_finance_reports")
        .insert({ ...basePayload, version: latest ? latest.version + 1 : 1 })
        .select("id,obra_id,station_key,station_name,report_type,period_key,period_start,period_end,status,version,payload,generated_at,closed_at,updated_at,generated_by_email")
        .single());
    }
    if (error) throw error;
    const saved = normalizeFinanceReportRow(data);
    await insertAuditLog(sb, user, {
      entidadeTipo: "obra_finance_reports",
      entidadeId: saved.id,
      acao: status === "closed" ? "close_finance_report" : "save_partial_finance_report",
      resumo: { workId, stationKey, reportType, periodKey, version: saved.version }
    });
    return { report: saved, unchanged: false };
  }

  // NOVA PLATAFORMA — documentos publicados (fechamentos, extratos de cotista e
  // prestações de contas à área). Imutáveis no banco (banco/02_*.sql); cotista e
  // área só leem os endereçados ao próprio e-mail (regra no banco, não na tela).
  const DOC_COLUMNS = "id,tipo,competencia,titulo,destinatario_email,destinatario_nome,dados,versao,criado_por_email,criado_em,revogado_em";
  async function listDocuments(filters = {}) {
    const sb = client();
    if (!sb || !(await currentUser())) return [];
    let query = sb.from("uby_documentos").select(filters.withHtml ? `${DOC_COLUMNS},html` : DOC_COLUMNS).order("competencia", { ascending: false }).order("criado_em", { ascending: false });
    if (filters.tipo) query = query.eq("tipo", String(filters.tipo));
    if (filters.competencia) query = query.eq("competencia", String(filters.competencia));
    if (filters.id) query = query.eq("id", String(filters.id));
    const { data, error } = await query.limit(Math.min(500, Number(filters.limit || 300)));
    if (error) {
      if (/uby_documentos|relation|schema cache/i.test(error.message || "")) { const e = new Error("O arquivo de documentos ainda não foi ativado no banco (rodar banco/02_documentos_e_perfis_27092026.sql)."); e.code = "UBY_NO_DOCS_TABLE"; throw e; }
      throw error;
    }
    return data || [];
  }
  async function documentHtml(id) {
    const rows = await listDocuments({ id, withHtml: true, limit: 1 });
    if (!rows[0]) throw new Error("Documento não encontrado ou sem acesso.");
    return rows[0];
  }
  async function publishDocument(doc = {}) {
    const sb = client();
    if (!sb) throw new Error("Supabase ainda nao configurado.");
    const user = await currentUser();
    if (!user) throw new Error("Entre na plataforma antes de publicar.");
    if (!["fechamento", "cotista", "area"].includes(doc.tipo) || !/^\d{4}-\d{2}$/.test(String(doc.competencia || "")) || !doc.html) throw new Error("Documento incompleto. Nada foi publicado.");
    const email = doc.destinatarioEmail ? String(doc.destinatarioEmail).trim().toLowerCase() : null;
    let q = sb.from("uby_documentos").select("versao").eq("tipo", doc.tipo).eq("competencia", doc.competencia).order("versao", { ascending: false }).limit(1);
    q = email ? q.eq("destinatario_email", email) : q.is("destinatario_email", null);
    const { data: last, error: lastError } = await q;
    if (lastError) throw lastError;
    const versao = (Number(last?.[0]?.versao) || 0) + 1;
    const { data, error } = await sb.from("uby_documentos").insert({
      tipo: doc.tipo, competencia: doc.competencia, titulo: String(doc.titulo || ""), destinatario_email: email,
      destinatario_nome: String(doc.destinatarioNome || ""), html: String(doc.html), dados: doc.dados || {}, versao
    }).select(DOC_COLUMNS).single();
    if (error) throw error;
    await insertAuditLog(sb, user, { modulo: "financeiro", entidadeTipo: "uby_documentos", entidadeId: data.id, acao: "publish_document", resumo: { tipo: doc.tipo, competencia: doc.competencia, versao, destinatario: email || "" } });
    return data;
  }
  // Versões anteriores da matriz financeira (gatilho do banco, banco/01_*.sql).
  async function listMatrixHistory(matrixId = "shared-costs", limit = 60) {
    const sb = client();
    if (!sb || !(await currentUser())) return [];
    const { data, error } = await sb.from("uby_financial_matrix_historico").select("id,matrix_id,acao,payload,updated_at_anterior,usuario_email,created_at")
      .eq("matrix_id", String(matrixId)).order("created_at", { ascending: false }).limit(Math.min(200, Number(limit) || 60));
    if (error) {
      if (/uby_financial_matrix_historico|relation|schema cache/i.test(error.message || "")) { const e = new Error("O histórico da matriz ainda não foi ativado no banco (rodar banco/01_protecao_27092026.sql)."); e.code = "UBY_NO_MATRIX_HISTORY"; throw e; }
      throw error;
    }
    return data || [];
  }
  async function restoreMatrixVersion(historyId) {
    const sb = client();
    const user = await currentUser();
    if (!sb || !user) throw new Error("Entre na plataforma antes de restaurar.");
    const { data: ver, error } = await sb.from("uby_financial_matrix_historico").select("id,matrix_id,payload,created_at").eq("id", historyId).maybeSingle();
    if (error || !ver) throw new Error("Versão não encontrada. Nada foi restaurado.");
    if (!ver.payload || typeof ver.payload !== "object") throw new Error("Versão vazia. Nada foi restaurado.");
    const { error: upError } = await sb.from("uby_financial_matrix").upsert({ id: ver.matrix_id, payload: ver.payload, updated_by: user.id, updated_at: new Date().toISOString() }, { onConflict: "id" });
    if (upError) throw upError;
    await insertAuditLog(sb, user, { modulo: "financeiro", entidadeTipo: "uby_financial_matrix", entidadeId: ver.matrix_id, acao: "restore_matrix_version", resumo: { historyId, versionFrom: ver.created_at } });
    return { matrixId: ver.matrix_id, restoredFrom: ver.created_at };
  }
  // Backup diário automático (obra_snapshots, origem automatic_daily_database_backup).
  async function listPlatformSnapshots(limit = 30) {
    const sb = client();
    if (!sb || !(await currentUser())) return [];
    const { data, error } = await sb.from("obra_snapshots").select("id,origin,keys_count,created_at").order("created_at", { ascending: false }).limit(Math.min(120, Number(limit) || 30));
    if (error) throw error;
    return data || [];
  }
  async function platformSnapshot(id) {
    const sb = client();
    if (!sb || !(await currentUser())) throw new Error("Entre na plataforma.");
    const { data, error } = await sb.from("obra_snapshots").select("id,origin,created_at,payload").eq("id", String(id)).maybeSingle();
    if (error || !data) throw new Error("Backup não encontrado.");
    return data;
  }

  async function revokeDocument(id) {
    const sb = client();
    const user = await currentUser();
    if (!sb || !user) throw new Error("Entre na plataforma antes de revogar.");
    const { error } = await sb.from("uby_documentos").update({ revogado_em: new Date().toISOString(), revogado_por_email: user.email || "" }).eq("id", String(id));
    if (error) throw error;
    await insertAuditLog(sb, user, { modulo: "financeiro", entidadeTipo: "uby_documentos", entidadeId: String(id), acao: "revoke_document", resumo: {} });
    return true;
  }

  async function loadRechargeHistory(workId, options = {}) {
    const sb = client();
    if (!sb) throw new Error('Supabase ainda nao configurado.');
    if (!(await currentUser())) throw new Error('Entre no Supabase para consultar os backups.');
    const limit = Math.min(100, Math.max(1, Number(options.limit || 30)));
    const { data, error } = await sb
      .from('obra_recargas_historico')
      .select('id,obra_id,acao,origem,arquivos,recargas,resumo,recargas_count,arquivos_count,usuario_email,base_updated_at,created_at')
      .eq('obra_id', String(workId || 'geral'))
      .order('created_at', { ascending: false })
      .limit(limit);
    if (error) throw error;
    return (data || []).map(row => ({
      id: row.id,
      workId: row.obra_id,
      action: row.acao,
      origin: row.origem,
      files: Array.isArray(row.arquivos) ? row.arquivos : [],
      charges: Array.isArray(row.recargas) ? row.recargas : [],
      summary: row.resumo || {},
      filesCount: Number(row.arquivos_count ?? (Array.isArray(row.arquivos) ? row.arquivos.length : 0)),
      chargesCount: Number(row.recargas_count ?? (Array.isArray(row.recargas) ? row.recargas.length : 0)),
      userEmail: row.usuario_email || '',
      baseUpdatedAt: row.base_updated_at || null,
      createdAt: row.created_at || null
    }));
  }

  async function restoreRechargeHistorySnapshot(workId, snapshotId) {
    const sb = client();
    if (!sb) throw new Error('Supabase ainda nao configurado.');
    if (!(await currentUser())) throw new Error('Entre no Supabase antes de restaurar um backup.');
    const { data, error } = await sb.rpc('restore_recharge_snapshot_atomic', {
      p_obra_id: String(workId || 'geral'),
      p_snapshot_id: String(snapshotId || '')
    });
    if (error) throw error;
    return data || {};
  }

  async function deleteFinanceReport(reportId) {
    const sb = client();
    if (!sb) throw new Error("Supabase ainda nao configurado.");
    const user = await currentUser();
    if (!user) throw new Error("Entre no Supabase antes de excluir relatorios financeiros.");
    const id = String(reportId || "").trim();
    if (!id) throw new Error("Relatorio invalido.");

    const { data, error } = await sb
      .from("obra_finance_reports")
      .update({ deleted_at: new Date().toISOString(), deleted_by: user.id, updated_at: new Date().toISOString() })
      .eq("id", id)
      .is("deleted_at", null)
      .select("id,obra_id,station_key,report_type,period_key,version")
      .single();
    if (error) throw error;
    await insertAuditLog(sb, user, {
      entidadeTipo: "obra_finance_reports",
      entidadeId: id,
      acao: "archive_finance_report",
      resumo: { workId: data.obra_id, stationKey: data.station_key || "", reportType: data.report_type, periodKey: data.period_key, version: data.version }
    });
    return data;
  }

  // Grava com o escopo da tela (ex.: "parametros"). Recusa se a tela aberta não for a dona do escopo.
  const SCOPES_BY_NAME = { importacao: IMPORT_SCOPE, parametros: PARAMS_SCOPE, obras: OBRAS_SCOPE, backups: BACKUPS_SCOPE, clube: CLUB_SCOPE, seguros: SEGUROS_SCOPE };
  let gravacaoFila = Promise.resolve();
  // Licença de segundo plano (19/11/2026): a importação começada NA tela de importação continua
  // gravando quando o usuário vai para outra tela. Só a própria tela pode pedir a licença, e ela
  // vale até a importação terminar (fim()).
  const licencas = new Map();
  function segundoPlano(nome) {
    const scope = SCOPES_BY_NAME[nome];
    if (!scope) throw new Error(`Escopo de gravação desconhecido: ${nome}`);
    const hash = String(location.hash || "");
    if (!SCOPE_BY_ROUTE.some(([re, sc]) => sc === scope && re.test(hash))) throw new Error(`Gravação de ${nome} só pela própria tela.`);
    licencas.set(scope.name, (licencas.get(scope.name) || 0) + 1);
    let ativa = true;
    return () => { if (!ativa) return; ativa = false; const n = (licencas.get(scope.name) || 1) - 1; if (n > 0) licencas.set(scope.name, n); else licencas.delete(scope.name); };
  }
  // Fila do motor: o motor é um só; importação e edição trocam a "obra aberta" e esperam o banco no
  // meio. Com a importação em segundo plano, as duas não podem se intercalar (gravaria na obra errada).
  let motorFila = Promise.resolve();
  function exclusivoMotor(fn) {
    const p = motorFila.then(() => fn(), () => fn());
    motorFila = p.catch(() => {});
    return p;
  }
  window.UBY_MOTOR_EXCLUSIVO = exclusivoMotor;
  function comGravacao(nome, fn) {
    const scope = SCOPES_BY_NAME[nome];
    if (!scope) return Promise.reject(new Error(`Escopo de gravação desconhecido: ${nome}`));
    const run = async () => {
      const hash = String(location.hash || "");
      if (!licencas.get(scope.name) && !SCOPE_BY_ROUTE.some(([re, sc]) => sc === scope && re.test(hash))) throw new Error(`Gravação de ${nome} só pela própria tela. Nada foi gravado.`);
      explicitScope = scope;
      // Regras antigas conferem a marca antes de abrir a conexão (ex.: requireWrite das obras).
      window.UBY_WRITE_SCOPE = scope.name; window.UBY_READ_ONLY = false;
      try { return await fn(); } finally { explicitScope = null; window.UBY_WRITE_SCOPE = ""; window.UBY_READ_ONLY = true; }
    };
    // Uma gravação por vez: o escopo explícito não pode valer para duas telas ao mesmo tempo.
    const p = gravacaoFila.then(run, run);
    gravacaoFila = p.catch(() => {});
    return p;
  }

  window.UBY_SUPABASE = {
    comGravacao,
    segundoPlano,
    listDocuments, documentHtml, publishDocument, revokeDocument, listMatrixHistory, restoreMatrixVersion, listPlatformSnapshots, platformSnapshot,
    _merge3: (base, local, cloud) => { const conflicts = []; const merged = merge3(base, local, cloud, "", conflicts); return { merged, conflicts }; },
    configured,
    client,
    collectLocalState,
    collectWorks,
    migrateLocalToCloud,
    cloudStatus,
    signIn,
    signOut,
    currentUser,
    currentProfile,
    ensureCoreWorks,
    loadRechargeWorks,
    upsertProspects,
    uploadDocumentFile,
    loadClubData,
    saveClubData,
    loadClubPartnerUses,
    cancelClubPartnerUse,
    listSeguros,
    salvarSeguro,
    renovarSeguro,
    encerrarSeguro,
    enviarDocumentoSeguro,
    linkDocumentoSeguro,
    loadBankData,
    saveBankData,
    saveRechargeBase,
    saveRechargeMetadata,
    loadFinancialMatrix,
    saveFinancialMatrix,
    loadFinanceDocuments,
    createFinanceDocument,
    openFinanceDocument,
    deleteFinanceDocument,
    clearRechargeBase,
    loadRechargeBase,
    loadRechargeHistory,
    restoreRechargeHistorySnapshot,
    loadAllRechargeBases,
    loadAllRechargeSummaries,
    loadRechargeSessions,
    replaceRechargeSessions,
    loadRechargeMonthlySummaries,
    loadRechargeDailySummaries,
    loadRechargeCustomers,
    upsertRechargeCustomers,
    completeRechargeCustomers,
    loadFinanceReports,
    saveFinanceReport,
    deleteFinanceReport
  };
})();
