import { createClient, type SupabaseClient } from "npm:@supabase/supabase-js@2";
import webpush from "npm:web-push@3.6.7";

// Notificações no celular (Web Push).
// - Plataforma (sessão do usuário, functions.invoke): config, subscribe, unsubscribe, test
//   e "agenda" (a tela guarda as contas a vencer e os avisos urgentes calculados pelo motor).
// - Agendamento (pg_cron, cabeçalho x-uby-cron = uby_cron_keys 'uby-push'):
//   "diario" manda o resumo do dia (vencidas, hoje, próximos 3 dias e urgentes) aos aparelhos da equipe interna;
//   "robo" avisa quando o robô das recargas (Spott/Raio) parou ou deu erro, e quando voltou;
//   "vencimentos" avisa uma vez por dia os seguros e garantias que vencem (tabela uby_seguros).
// v5 (26/11/2026): agenda + resumo diário. Antes só havia o teste.
// v6 (19/12/2026): aviso do robô parado.
// v7 (20/12/2026): só a equipe interna (perfil admin ou engenharia) se inscreve, grava a agenda
//   e recebe o resumo e o aviso do robô; o perfil é conferido de novo na hora de cada envio.
// v8 (21/12/2026): ação "vencimentos" (seguros e garantias a vencer, 8h05 de Brasília).
const CORS = { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "content-type, authorization, apikey, x-client-info", "Access-Control-Allow-Methods": "POST, OPTIONS" };
const DEFAULT_SUBJECT = "https://ubyrecharge.net.br/nova/";
const TABLE = "uby_push_subscriptions";
const VAPID_TABLE = "uby_push_vapid";
const AGENDA = "uby_push_agenda";
const ROBO = "uby_robo_alerta";
const SEGUROS = "uby_seguros";
const HOME = "./index.html#/avisos";
const SEGUROS_URL = "./index.html#/seguros";
const IMPORTAR = "./index.html#/importar";
// Mesma regra de private.can_access_obra_app(): cotista e área parceira só veem os próprios documentos.
const PERFIS_INTERNOS = ["admin", "engenharia"];
// Ações da sessão que gravam ou mandam avisos: só para a equipe interna.
const SO_INTERNOS = new Set(["subscribe", "agenda", "test"]);
// Nos 14 dias até 19/12/2026 o maior intervalo entre rodadas foi 4,2 h (madrugada). Acima disso é parada.
const ROBO_LIMITE_H = 5;
// Parado continua parado: repete o aviso uma vez por dia, não a cada hora.
const ROBO_REPETE_H = 24;
// Não acorda ninguém: fora deste horário (Brasília) o aviso espera a próxima conferência das 7h.
const ROBO_HORARIO = { de: 7, ate: 22 };

type Subscription = { endpoint: string; p256dh: string; auth: string };
type Vapid = { subject: string; publicKey: string; privateKey: string };
type Bill = { name: string; amount: number; dueDate: string; scheduledDate?: string; station?: string };
type Item = { level: string; title: string };

const text = (value: unknown) => value == null ? "" : String(value);
const reply = (body: Record<string, unknown>, status = 200) => Response.json(body, { status, headers: CORS });
const brl = (v: number) => v.toLocaleString("pt-BR", { style: "currency", currency: "BRL" });

// Chaves dos segredos da função, se existirem; senão, as do banco. Na primeira
// chamada o par é gerado e gravado (se duas chamadas gerarem juntas, vale o que
// gravou primeiro), então a chave privada nunca sai do Supabase.
async function vapid(supabase: SupabaseClient): Promise<Vapid> {
  const subject = text(Deno.env.get("VAPID_SUBJECT")).trim() || DEFAULT_SUBJECT;
  const envPublic = text(Deno.env.get("VAPID_PUBLIC_KEY")).trim();
  const envPrivate = text(Deno.env.get("VAPID_PRIVATE_KEY")).trim();
  if (envPublic && envPrivate) return { subject, publicKey: envPublic, privateKey: envPrivate };

  const load = async () => {
    const { data, error } = await supabase.from(VAPID_TABLE).select("public_key,private_key").eq("id", 1).maybeSingle();
    if (error) throw error;
    return data ? { subject, publicKey: text(data.public_key), privateKey: text(data.private_key) } : null;
  };
  const saved = await load();
  if (saved) return saved;
  const keys = webpush.generateVAPIDKeys();
  const { error } = await supabase.from(VAPID_TABLE).upsert({ id: 1, public_key: keys.publicKey, private_key: keys.privateKey }, { onConflict: "id", ignoreDuplicates: true });
  if (error) throw error;
  const created = await load();
  if (!created) throw new Error("Não foi possível gravar as chaves das notificações.");
  return created;
}

// Perfil atual da pessoa na tabela profiles (sem perfil = de fora).
async function interno(supabase: SupabaseClient, userId: string) {
  const { data, error } = await supabase.from("profiles").select("perfil").eq("id", userId).maybeSingle();
  if (error) throw error;
  return PERFIS_INTERNOS.includes(text(data?.perfil));
}

// Aparelhos que podem receber o resumo e o aviso do robô: o perfil é conferido agora,
// então inscrição antiga de cotista/área ou de quem perdeu o acesso fica de fora.
async function destinatarios(supabase: SupabaseClient) {
  const { data: subs, error } = await supabase.from(TABLE).select("id,user_id,endpoint,p256dh,auth,device_label");
  if (error) throw error;
  const ids = [...new Set((subs || []).map((s: any) => text(s.user_id)).filter(Boolean))];
  if (!ids.length) return [];
  const { data: perfis, error: pErr } = await supabase.from("profiles").select("id").in("id", ids).in("perfil", PERFIS_INTERNOS);
  if (pErr) throw pErr;
  const ok = new Set((perfis || []).map((p: any) => text(p.id)));
  return (subs || []).filter((s: any) => ok.has(text(s.user_id)));
}

// O web-push só monta o pedido criptografado; o envio vai pelo fetch do Deno
// (o envio próprio da biblioteca usa o https do Node).
async function send(sub: Subscription, payload: Record<string, unknown>, keys: Vapid) {
  const req = webpush.generateRequestDetails(
    { endpoint: sub.endpoint, keys: { p256dh: sub.p256dh, auth: sub.auth } },
    JSON.stringify(payload),
    { vapidDetails: keys, TTL: 24 * 3600, urgency: "high" },
  );
  const headers = new Headers();
  for (const [name, value] of Object.entries(req.headers)) if (name.toLowerCase() !== "content-length") headers.set(name, text(value));
  const res = await fetch(req.endpoint, { method: req.method, headers, body: req.body });
  await res.body?.cancel();
  return res.status;
}

// Envia a todos os aparelhos da lista; apaga os que desinstalaram ou revogaram (404/410).
async function sendAll(supabase: SupabaseClient, subs: Array<Subscription & { id: string; device_label?: string }>, payload: Record<string, unknown>, keys: Vapid) {
  let sent = 0, removed = 0, failed = 0;
  const devices: Array<{ device: string; status: number }> = [];
  for (const sub of subs) {
    const status = await send(sub, payload, keys).catch(() => 0);
    devices.push({ device: text(sub.device_label) || "aparelho", status });
    if (status >= 200 && status < 300) {
      sent++;
      await supabase.from(TABLE).update({ last_sent_at: new Date().toISOString() }).eq("id", sub.id);
    } else if (status === 404 || status === 410) {
      removed++;
      await supabase.from(TABLE).delete().eq("id", sub.id);
    } else failed++;
  }
  return { sent, removed, failed, devices };
}

function readSubscription(body: Record<string, unknown>): Subscription | null {
  const sub = (body.subscription || {}) as { endpoint?: unknown; keys?: { p256dh?: unknown; auth?: unknown } };
  const endpoint = text(sub.endpoint).trim();
  const p256dh = text(sub.keys?.p256dh).trim();
  const auth = text(sub.keys?.auth).trim();
  // p256dh = chave pública P-256 (65 bytes) e auth = 16 bytes, ambos em base64url.
  if (!/^https:\/\//.test(endpoint) || endpoint.length > 1000 || !/^[\w-]{86,88}=*$/.test(p256dh) || !/^[\w-]{22,24}=*$/.test(auth)) return null;
  return { endpoint, p256dh, auth };
}

// Dia de hoje em Brasília (AAAA-MM-DD) e diferença em dias até uma data.
const todaySP = () => new Intl.DateTimeFormat("en-CA", { timeZone: "America/Sao_Paulo" }).format(new Date());
const hourSP = () => Number(new Intl.DateTimeFormat("en-GB", { timeZone: "America/Sao_Paulo", hour: "2-digit", hourCycle: "h23" }).format(new Date()));
const daysUntil = (due: string, today: string) => Math.round((Date.parse(`${due}T12:00:00Z`) - Date.parse(`${today}T12:00:00Z`)) / 86400000);

// Só o que a tela calculou, limpo e com tamanho limitado.
function readAgenda(body: Record<string, unknown>) {
  const raw = (body.agenda || {}) as { bills?: unknown[]; items?: unknown[]; generatedAt?: unknown };
  const bills: Bill[] = (Array.isArray(raw.bills) ? raw.bills : []).slice(0, 300).map((b: any) => ({
    name: text(b?.name).slice(0, 160), amount: Math.round(Number(b?.amount || 0) * 100) / 100,
    dueDate: text(b?.dueDate).slice(0, 10), scheduledDate: text(b?.scheduledDate).slice(0, 10), station: text(b?.station).slice(0, 80),
  })).filter(b => /^\d{4}-\d{2}-\d{2}$/.test(b.dueDate) && b.amount > 0);
  const items: Item[] = (Array.isArray(raw.items) ? raw.items : []).slice(0, 50).map((i: any) => ({ level: text(i?.level), title: text(i?.title).slice(0, 200) }))
    .filter(i => i.level === "critico" && i.title);
  return { generatedAt: text(raw.generatedAt) || new Date().toISOString(), bills, items };
}

// Monta o resumo do dia. Contas agendadas no banco não contam; as datas são recalculadas
// para hoje, então o aviso continua certo mesmo se a plataforma não foi aberta hoje.
function digest(payload: { bills?: Bill[]; items?: Item[] }, updatedAt: string, today: string) {
  const bills = (payload.bills || []).filter(b => !b.scheduledDate);
  const pick = (f: (d: number) => boolean) => bills.filter(b => f(daysUntil(b.dueDate, today)));
  const overdue = pick(d => d < 0), dueToday = pick(d => d === 0), soon = pick(d => d >= 1 && d <= 3);
  const ageH = (Date.now() - Date.parse(updatedAt)) / 3600000;
  // Avisos de operação (carregador parado etc.) só valem se a tela foi aberta há pouco.
  const urgent = ageH <= 36 ? (payload.items || []) : [];
  const total = (l: Bill[]) => brl(l.reduce((s, b) => s + b.amount, 0));
  const one = (l: Bill[]) => l.length === 1 ? `${l[0].name} · ${brl(l[0].amount)}` : `${l.length} contas · ${total(l)}`;
  const lines: string[] = [];
  if (dueToday.length) lines.push(`Vence hoje: ${one(dueToday)}`);
  if (overdue.length) lines.push(`Vencidas: ${one(overdue)}`);
  if (soon.length) lines.push(`Próximos 3 dias: ${one(soon)}`);
  urgent.slice(0, 2).forEach(i => lines.push(i.title));
  if (urgent.length > 2) lines.push(`+${urgent.length - 2} aviso(s) urgente(s)`);
  if (!lines.length) return null;
  if (ageH > 72) lines.push(`(contas de ${Math.floor(ageH / 24)} dias atrás: abra a plataforma para atualizar)`);
  const title = dueToday.length ? `UBY · ${dueToday.length === 1 ? "conta vence" : "contas vencem"} hoje` : overdue.length ? "UBY · contas vencidas" : soon.length ? "UBY · contas a vencer" : "UBY · aviso urgente";
  return { title, body: lines.join("\n"), url: HOME, tag: "uby-diario", counts: { vencidas: overdue.length, hoje: dueToday.length, tresDias: soon.length, urgentes: urgent.length } };
}

// Situação do robô pela última rodada de cada plataforma (a mesma que o selo do topo da plataforma lê).
// Plataforma sem nenhuma rodada registrada não entra (a Raio só começou em 01/12/2026).
async function roboSituacao(supabase: SupabaseClient) {
  const last = async (raio: boolean) => {
    let q = supabase.from("app_audit_log").select("created_at,resumo").eq("acao", "importacao_automatica");
    q = raio ? q.eq("entidade_id", "raio") : q.neq("entidade_id", "raio");
    const { data, error } = await q.order("created_at", { ascending: false }).limit(1);
    if (error) throw error;
    return data?.[0] || null;
  };
  const [spott, raio] = await Promise.all([last(false), last(true)]);
  const problemas: Array<{ chave: string; linha: string }> = [];
  for (const [nome, row] of [["Spott", spott], ["Raio", raio]] as const) {
    if (!row) continue;
    const horas = (Date.now() - Date.parse(text(row.created_at))) / 3600000;
    const quando = horas < 48 ? `${Math.floor(horas)} h` : `${Math.floor(horas / 24)} dias`;
    if (horas > ROBO_LIMITE_H) problemas.push({ chave: `${nome}:parado`, linha: `${nome}: nenhuma rodada há ${quando}.` });
    else if ((row.resumo as { ok?: unknown } | null)?.ok === false) problemas.push({ chave: `${nome}:erro`, linha: `${nome}: a última rodada teve problema.` });
  }
  return { chave: problemas.map(p => p.chave).join("|") || "ok", linhas: problemas.map(p => p.linha) };
}

// Decide se avisa: só quando a situação muda (parou, voltou) ou quando continua parado há um dia.
async function roboAviso(supabase: SupabaseClient, body: Record<string, unknown>) {
  const situacao = await roboSituacao(supabase);
  const { data: estado, error } = await supabase.from(ROBO).select("chave,enviado_em").eq("id", 1).maybeSingle();
  if (error) throw error;
  const anterior = text(estado?.chave) || "ok";
  const desdeH = estado?.enviado_em ? (Date.now() - Date.parse(text(estado.enviado_em))) / 3600000 : Infinity;

  let msg: Record<string, unknown> | null = null;
  if (situacao.chave !== "ok" && (situacao.chave !== anterior || desdeH >= ROBO_REPETE_H)) {
    msg = { title: "UBY · robô das recargas parado", body: [...situacao.linhas, "Os números da plataforma podem estar desatualizados."].join("\n"), url: IMPORTAR, tag: "uby-robo" };
  } else if (situacao.chave === "ok" && anterior !== "ok") {
    msg = { title: "UBY · robô das recargas voltou", body: "Spott e Raio voltaram a importar normalmente.", url: IMPORTAR, tag: "uby-robo" };
  }
  if (!msg) return { ok: true, situacao: situacao.chave, motivo: situacao.chave === "ok" ? "tudo em dia" : "já avisado" };
  if (body.simular) return { ok: true, simulado: true, situacao: situacao.chave, mensagem: msg };
  const hora = hourSP();
  if (!body.force && (hora < ROBO_HORARIO.de || hora >= ROBO_HORARIO.ate)) return { ok: true, situacao: situacao.chave, motivo: `fora do horário (${hora}h): avisa a partir das ${ROBO_HORARIO.de}h` };

  const subs = await destinatarios(supabase);
  if (!subs.length) return { ok: true, situacao: situacao.chave, motivo: "nenhum aparelho inscrito" };
  const r = await sendAll(supabase, subs as any, msg, await vapid(supabase));
  if (r.sent) {
    const { error: upErr } = await supabase.from(ROBO).upsert({ id: 1, chave: situacao.chave, enviado_em: new Date().toISOString() }, { onConflict: "id" });
    if (upErr) throw upErr;
  }
  return { ok: r.sent > 0, situacao: situacao.chave, ...r };
}

type Seguro = { id: string; tipo: string; descricao: string; garante: string; coberto: string; vence: string; renovado_por?: string | null; encerrado_em?: string | null; ultimo_marco?: string | null; ultimo_aviso_dia?: string | null };

// Marco do item hoje. Seguro: 30, 7, 0 dias e vencido; garantia: só o último mês. Renovado, encerrado ou
// garantia dada a cliente (coberto diferente de UBY/P3) nunca avisa. Cadastrado já dentro de um marco recebe só o dele.
function marcoSeguro(s: Seguro, today: string): "30" | "7" | "0" | "vencido" | null {
  if (s.renovado_por || s.encerrado_em || !["UBY", "P3"].includes(text(s.coberto))) return null;
  const d = daysUntil(s.vence, today);
  if (s.tipo === "seguro") return d < 0 ? "vencido" : d === 0 ? "0" : d <= 7 ? "7" : d <= 30 ? "30" : null;
  return d >= 0 && d <= 30 ? "30" : null;
}

// Vencido repete toda segunda-feira (uma vez por dia); os demais marcos avisam uma única vez.
// Se o item nunca recebeu o aviso do dia 0 nem o de vencido (servidor parado, ou cadastrado já vencido),
// o aviso de vencido sai no próximo dia em que a função rodar, não só na segunda.
function deveAvisar(s: Seguro, marco: string | null, today: string): boolean {
  if (!marco) return false;
  if (marco === "vencido") {
    if (s.ultimo_marco !== "0" && s.ultimo_marco !== "vencido") return true;
    return new Date(`${today}T12:00:00Z`).getUTCDay() === 1 && s.ultimo_aviso_dia !== today;
  }
  return marco !== s.ultimo_marco;
}

const diasTxt = (n: number) => (n === 1 ? "1 dia" : `${n} dias`);
const dataBR = (iso: string) => iso.slice(0, 10).split("-").reverse().join("/");

function mensagemSeguros(lista: Array<{ s: Seguro; marco: string }>, today: string) {
  const linha = ({ s, marco }: { s: Seguro; marco: string }) => {
    const nome = `${s.descricao}${s.coberto === "P3" ? " (P3)" : ""}`;
    const d = daysUntil(s.vence, today);
    if (s.tipo !== "seguro") return `${nome}: ${d === 0 ? "último dia" : "último mês"} para acionar ${s.garante} (vence ${dataBR(s.vence)})`;
    if (marco === "vencido") return `${nome} venceu há ${diasTxt(-d)}, sem renovação`;
    if (marco === "0") return `${nome} vence hoje`;
    return `${nome} vence em ${diasTxt(d)} (${dataBR(s.vence)})`;
  };
  let title = `UBY · ${lista.length} vencimentos`;
  if (lista.length === 1) {
    const { s, marco } = lista[0];
    const d = daysUntil(s.vence, today);
    title = s.tipo !== "seguro" ? (d === 0 ? "UBY · garantia acaba hoje" : `UBY · garantia acaba em ${diasTxt(d)}`) : marco === "vencido" ? "UBY · seguro vencido" : marco === "0" ? "UBY · seguro vence hoje" : `UBY · seguro vence em ${diasTxt(d)}`;
  }
  return { title, body: lista.map(linha).join("\n"), url: SEGUROS_URL, tag: "uby-seguros" };
}

// Aviso diário de seguros e garantias. As marcas (ultimo_marco / ultimo_aviso_dia) só são gravadas depois de um envio de verdade.
async function segurosAviso(supabase: SupabaseClient, body: Record<string, unknown>): Promise<Record<string, unknown>> {
  const today = todaySP();
  const { data, error } = await supabase.from(SEGUROS)
    .select("id,tipo,descricao,garante,coberto,vence,renovado_por,encerrado_em,ultimo_marco,ultimo_aviso_dia")
    .is("renovado_por", null).is("encerrado_em", null).in("coberto", ["UBY", "P3"]);
  if (error) throw error;
  const lista: Array<{ s: Seguro; marco: string }> = [];
  for (const s of (data || []) as Seguro[]) {
    const marco = marcoSeguro(s, today);
    if (marco && deveAvisar(s, marco, today)) lista.push({ s, marco });
  }
  if (!lista.length) return { ok: true, motivo: "nada a avisar hoje" };
  lista.sort((a, b) => a.s.vence.localeCompare(b.s.vence));
  const msg = mensagemSeguros(lista, today);
  if (body.simular) return { ok: true, simulado: true, mensagem: msg, itens: lista.length };
  const subs = await destinatarios(supabase);
  if (!subs.length) return { ok: true, motivo: "nenhum aparelho inscrito" };
  const r = await sendAll(supabase, subs as any, msg, await vapid(supabase));
  if (r.sent) {
    for (const { s, marco } of lista) {
      const { error: upErr } = await supabase.from(SEGUROS).update({ ultimo_marco: marco, ultimo_aviso_dia: today }).eq("id", s.id);
      if (upErr) throw upErr;
    }
  }
  return { ok: r.sent > 0, ...r, itens: lista.length };
}

Deno.serve(async (request) => {
  if (request.method === "OPTIONS") return new Response("ok", { headers: CORS });
  if (request.method !== "POST") return reply({ ok: false, error: "Use POST." }, 405);

  try {
    const supabase = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, { auth: { persistSession: false } });
    const body = await request.json().catch(() => ({})) as Record<string, unknown>;
    const action = text(body.action);

    // Agendamento: só com a senha interna de uby_cron_keys.
    const cronHeader = request.headers.get("x-uby-cron");
    if (cronHeader) {
      const { data: senha } = await supabase.from("uby_cron_keys").select("chave").eq("nome", "uby-push").maybeSingle();
      if (!senha?.chave || cronHeader !== senha.chave) return reply({ ok: false, error: "não autorizado" }, 403);
      if (action === "robo") return reply(await roboAviso(supabase, body));
      if (action === "vencimentos") return reply(await segurosAviso(supabase, body));
      if (action !== "diario") return reply({ ok: false, error: "Ação desconhecida." }, 400);
      const today = todaySP();
      const { data: ag, error: agErr } = await supabase.from(AGENDA).select("payload,updated_at,last_digest_day").eq("id", 1).maybeSingle();
      if (agErr) throw agErr;
      if (!ag) return reply({ ok: true, motivo: "sem agenda: abra a plataforma uma vez" });
      if (ag.last_digest_day === today && !body.force) return reply({ ok: true, motivo: "resumo de hoje já enviado" });
      const msg = digest(ag.payload || {}, text(ag.updated_at), today);
      if (!msg) return reply({ ok: true, motivo: "nada a avisar hoje" });
      const subs = await destinatarios(supabase);
      if (!subs.length) return reply({ ok: true, motivo: "nenhum aparelho inscrito" });
      const keys = await vapid(supabase);
      const r = await sendAll(supabase, subs as any, msg, keys);
      if (r.sent) await supabase.from(AGENDA).update({ last_digest_day: today, last_digest_at: new Date().toISOString() }).eq("id", 1);
      return reply({ ok: r.sent > 0, ...r, counts: msg.counts });
    }

    const token = text(request.headers.get("authorization")).replace(/^Bearer\s+/i, "");
    const { data: auth } = token ? await supabase.auth.getUser(token) : { data: { user: null } };
    const user = auth?.user;
    if (!user) return reply({ ok: false, error: "Entre na plataforma para usar as notificações." }, 401);
    if (SO_INTERNOS.has(action) && !(await interno(supabase, user.id))) return reply({ ok: false, error: "As notificações são só para a equipe interna." }, 403);

    const keys = await vapid(supabase);

    if (action === "config") return reply({ ok: true, publicKey: keys.publicKey });

    if (action === "subscribe") {
      const sub = readSubscription(body);
      if (!sub) return reply({ ok: false, error: "Inscrição do aparelho inválida." }, 400);
      const { error } = await supabase.from(TABLE).upsert({
        user_id: user.id,
        ...sub,
        device_label: text(body.label).slice(0, 60) || null,
        updated_at: new Date().toISOString(),
      }, { onConflict: "endpoint" });
      if (error) throw error;
      return reply({ ok: true });
    }

    if (action === "unsubscribe") {
      const { error } = await supabase.from(TABLE).delete().eq("user_id", user.id).eq("endpoint", text(body.endpoint));
      if (error) throw error;
      return reply({ ok: true });
    }

    if (action === "agenda") {
      const agenda = readAgenda(body);
      const { error } = await supabase.from(AGENDA).upsert({ id: 1, payload: agenda, updated_at: new Date().toISOString(), updated_by: user.id }, { onConflict: "id" });
      if (error) throw error;
      return reply({ ok: true, bills: agenda.bills.length, items: agenda.items.length });
    }

    if (action === "test") {
      const { data: subs, error } = await supabase.from(TABLE).select("id,endpoint,p256dh,auth,device_label").eq("user_id", user.id);
      if (error) throw error;
      if (!subs?.length) return reply({ ok: false, error: "Nenhum aparelho com notificações ativas nesta conta." }, 404);
      const payload = { title: "UBY Recharge", body: "Teste: as notificações estão funcionando neste aparelho.", url: HOME, tag: "uby-teste" };
      const r = await sendAll(supabase, subs as any, payload, keys);
      return reply({ ok: r.sent > 0, ...r, ...(r.sent ? {} : { error: "Nenhum aparelho recebeu o teste." }) });
    }

    return reply({ ok: false, error: "Ação desconhecida." }, 400);
  } catch (error) {
    console.error(error);
    return reply({ ok: false, error: error instanceof Error ? error.message : "Erro inesperado." }, 500);
  }
});
