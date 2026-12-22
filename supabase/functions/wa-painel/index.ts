// Comando dos envios pelo WhatsApp a partir da plataforma (tela "Envios WhatsApp", #/envios).
// Usuário (09/11/2026): "quero uma página dentro da plataforma para acompanharmos esse processo
// de envio e recebimento das msgs, pra que eu possa comandar por lá".
// Exige login (verify_jwt) E perfil admin em profiles. Tudo o mais roda com service_role aqui dentro:
// nenhuma tabela wa_* fica aberta para o navegador.
import { createClient } from "npm:@supabase/supabase-js@2.45.4";
import { DIA_MS, contatoDentroDe14, diaBrasilia, resultado30d, resumoFila, telefoneFmt } from "./relac.ts";

const URL_SB = Deno.env.get("SUPABASE_URL")!;
const db = createClient(URL_SB, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, { auth: { persistSession: false } });
const LINK_BASE = "https://ubyrecharge.net.br/nova/beneficio.html";
const CORS = { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "content-type, authorization, apikey, x-client-info", "Access-Control-Allow-Methods": "POST, OPTIONS" };
const out = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { ...CORS, "Content-Type": "application/json" } });
const must = <T>(r: { data: T; error: any }): T => { if (r.error) throw new Error(r.error.message); return r.data; };

function zapi() {
  const i = Deno.env.get("ZAPI_INSTANCE_ID"), t = Deno.env.get("ZAPI_TOKEN"), c = Deno.env.get("ZAPI_CLIENT_TOKEN");
  if (!i || !t || !c) throw new Error("Faltam as chaves da Z-API no Supabase.");
  return { base: `https://api.z-api.io/instances/${i}/token/${t}`, headers: { "Content-Type": "application/json", "Client-Token": c } };
}
function telefone(v: unknown): string {
  let d = String(v ?? "").replace(/\D/g, "").replace(/^0+/, "");
  if (d.length === 10 || d.length === 11) d = "55" + d;
  if (!(d.startsWith("55") && (d.length === 12 || d.length === 13))) throw new Error("Celular inválido. Use DDD + número.");
  return d;
}
const chaveTel = (t: string) => { const d = t.replace(/\D/g, ""); return d.slice(2, 4) + d.slice(-8); };
function montar(modelo: string, nome: string | null, link: string | null) {
  const t = nome ? modelo.replaceAll("{nome}", nome) : modelo.replace(/,?\s*\{nome\}/g, "");
  return t.replaceAll("{link}", link ? `${LINK_BASE}?c=${link}` : LINK_BASE);
}
async function enviar(phone: string, texto: string, imagem: string | null) {
  const z = zapi();
  const r = imagem
    ? await fetch(`${z.base}/send-image`, { method: "POST", headers: z.headers, body: JSON.stringify({ phone, image: imagem, caption: texto }) })
    : await fetch(`${z.base}/send-text`, { method: "POST", headers: z.headers, body: JSON.stringify({ phone, message: texto }) });
  const txt = await r.text();
  let b: Record<string, unknown> = {};
  try { b = JSON.parse(txt); } catch { /* não-JSON */ }
  const id = (b.messageId ?? b.zaapId ?? b.id ?? null) as string | null;
  if (!r.ok || !id) throw new Error(`A Z-API recusou o envio (HTTP ${r.status}): ${txt.slice(0, 200)}`);
  return id;
}
const slug = (v: unknown) => String(v ?? "").toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 40);
const int = (v: unknown, min: number, max: number, nome: string) => {
  const n = Math.round(Number(v));
  if (!Number.isFinite(n) || n < min || n > max) throw new Error(`${nome}: use um número entre ${min} e ${max}.`);
  return n;
};
function publicoArgs(p: any) {
  return {
    p_min_recargas: Math.max(1, Math.round(Number(p?.min) || 1)),
    p_dias: Number(p?.dias) > 0 ? Math.round(Number(p.dias)) : null,
    p_excluir: Array.isArray(p?.excluir) ? p.excluir.map(String).filter(Boolean) : [],
  };
}

// ---------- Contato com clientes (20/11/2026) ----------
// Clientes › Alertas e risco e a ficha do cliente chamam estas ações. O cliente chega do navegador com
// e-mail e/ou celular das recargas; o celular, quando a recarga não traz (Spott só manda e-mail), vem do
// cadastro (recharge_customers). Chave = DDD + 8 últimos dígitos, igual a wa_phone_key no banco.
function chavePhone(v: unknown): string | null {
  let d = String(v ?? "").replace(/\D/g, "").replace(/^0+/, "");
  if (d.length >= 12 && d.startsWith("55")) d = d.slice(2).replace(/^0+/, "");
  return d.length === 10 || d.length === 11 ? d.slice(0, 2) + d.slice(-8) : null;
}
const numDe = (v: unknown) => { let d = String(v ?? "").replace(/\D/g, "").replace(/^0+/, ""); if (d.length >= 12 && d.startsWith("55")) d = d.slice(2).replace(/^0+/, ""); return d.length === 10 || d.length === 11 ? "55" + d : null; };
// Lê a tabela inteira em páginas de 1000, sempre na mesma ordem (coluna única): sem ordem, uma
// página pode repetir ou pular linhas e um envio sumiria do histórico do cliente.
async function todas(tabela: string, campos: string, ordem: string, filtro?: (q: any) => any) {
  const linhas: any[] = [];
  for (let off = 0; off < 50000; off += 1000) {
    let q = db.from(tabela).select(campos).order(ordem, { ascending: true });
    if (filtro) q = filtro(q);
    const r = must(await q.range(off, off + 999)) as any[];
    linhas.push(...(r || []));
    if (!r || r.length < 1000) break;
  }
  return linhas;
}
// Tudo o que é pequeno o bastante para ler de uma vez (centenas de linhas) e cruzar aqui.
async function baseContato() {
  const [cad, opt, resp, disp, notas, camps] = await Promise.all([
    todas("recharge_customers", "email, phone, name, updated_at", "customer_key"),
    todas("wa_optout", "chave, criado_em", "chave"),
    todas("wa_respostas", "telefone, nome, texto, pediu_sair, recebido_em, de_nos", "id"),
    todas("wa_disparos", "telefone, campanha, enviado_em, lido_em, clicou_em", "id", q => q.not("enviado_em", "is", null)),
    todas("cli_notas", "id, chave, cliente, texto, autor, criado_em", "id"),
    todas("wa_campanhas", "campanha, titulo", "campanha"),
  ]);
  const telPorMail = new Map<string, { num: string; quando: string }>();
  const mailPorChave = new Map<string, string>();
  for (const c of cad) {
    const m = String(c.email || "").trim().toLowerCase(), n = numDe(c.phone);
    if (!m || !n) continue;
    const old = telPorMail.get(m);
    if (!old || String(c.updated_at || "") > old.quando) telPorMail.set(m, { num: n, quando: String(c.updated_at || "") });
    const k = chavePhone(n)!;
    if (!mailPorChave.has(k)) mailPorChave.set(k, m);
  }
  const titulo = new Map(camps.map((c: any) => [c.campanha, c.titulo || c.campanha]));
  return { telPorMail, mailPorChave, optout: new Map(opt.map((o: any) => [o.chave, o.criado_em])), resp, disp, notas, titulo };
}
type Base = Awaited<ReturnType<typeof baseContato>>;
function resolver(base: Base, email: unknown, phone: unknown) {
  const mail = String(email || "").trim().toLowerCase();
  const num = numDe(phone) || (mail ? base.telPorMail.get(mail)?.num : null) || null;
  const chave = num ? chavePhone(num) : null;
  return { num, chave, nota: chave || (mail ? `mail:${mail}` : null), mail };
}
function resumoContato(base: Base, r: ReturnType<typeof resolver>) {
  const k = r.chave;
  const env = k ? base.disp.filter((d: any) => chavePhone(d.telefone) === k).sort((a: any, b: any) => String(b.enviado_em).localeCompare(String(a.enviado_em))) : [];
  const conv = k ? base.resp.filter((x: any) => chavePhone(x.telefone) === k) : [];
  const nossas = conv.filter((x: any) => x.de_nos).sort((a: any, b: any) => String(b.recebido_em).localeCompare(String(a.recebido_em)));
  const deles = conv.filter((x: any) => !x.de_nos).sort((a: any, b: any) => String(b.recebido_em).localeCompare(String(a.recebido_em)));
  const notas = r.nota ? base.notas.filter((n: any) => n.chave === r.nota || (r.mail && n.chave === `mail:${r.mail}`)).sort((a: any, b: any) => String(b.criado_em).localeCompare(String(a.criado_em))) : [];
  // Último contato nosso: campanha ou mensagem direta, o mais recente dos dois.
  const ultCamp = env[0] ? { quando: env[0].enviado_em, tipo: "campanha", texto: base.titulo.get(env[0].campanha) || env[0].campanha, lido: !!env[0].lido_em } : null;
  const ultDireta = nossas[0] ? { quando: nossas[0].recebido_em, tipo: "mensagem", texto: String(nossas[0].texto || "").slice(0, 120) } : null;
  const ultimoEnvio = [ultCamp, ultDireta].filter(Boolean).sort((a: any, b: any) => String(b.quando).localeCompare(String(a.quando)))[0] || null;
  return {
    tel: r.num, optout: k ? base.optout.has(k) : false, optoutEm: k ? base.optout.get(k) || null : null,
    ultimoEnvio, ultimaResposta: deles[0] ? { quando: deles[0].recebido_em, texto: String(deles[0].texto || "").slice(0, 160) } : null,
    nota: notas[0] ? { quando: notas[0].criado_em, texto: notas[0].texto, autor: notas[0].autor } : null,
    campanhas: env.length,
    _env: env, _conv: conv, _notas: notas,
  };
}
// Campanha automática fica na fila como '<base>@AAAA-MM-DD': pela base, pega todos os dias. Vazio = todas.
const porCampanha = (q: any, campanha: string) => !campanha ? q
  : campanha.startsWith("auto-") && !campanha.includes("@") ? q.like("campanha", `${campanha}@%`) : q.eq("campanha", campanha);
const semInternos = (o: any) => { const { _env, _conv, _notas, ...rest } = o; return rest; };

async function admin(req: Request) {
  const auth = req.headers.get("Authorization") || "";
  const sb = createClient(URL_SB, Deno.env.get("SUPABASE_ANON_KEY")!, { global: { headers: { Authorization: auth } }, auth: { persistSession: false } });
  const { data } = await sb.auth.getUser();
  if (!data?.user) return null;
  const { data: p } = await db.from("profiles").select("perfil").eq("id", data.user.id).maybeSingle();
  return p?.perfil === "admin" ? data.user : null;
}

async function handle(a: string, b: any, user: { id: string; email?: string }) {
  if (a === "estado") {
    const cfg = must(await db.from("wa_config").select("campanha, ativo, auto_ativo, limite_dia, auto_limite_dia, hora_inicio, hora_fim, intervalo_min_seg, intervalo_extra_seg, erros_seguidos, updated_at").eq("id", 1).single());
    const camps = must(await db.from("wa_campanhas").select("campanha, titulo, mensagem, imagem_url, publico, criada_em").order("criada_em", { ascending: false })) || [];
    // As automáticas somam todos os dias da fila ('auto-x@AAAA-MM-DD'); as manuais usam o resumo completo do banco.
    const filaAuto = await todas("wa_disparos", "campanha, status, enviado_em, entregue_em, lido_em, clicou_em", "id", q => q.like("campanha", "auto-%"));
    const resumos = await Promise.all(camps.map(async (c: any) => String(c.campanha).startsWith("auto-") ? resumoFila(filaAuto, c.campanha) : must(await db.rpc("wa_resumo", { p_campanha: c.campanha }))));
    const inicioDia = new Date(`${diaBrasilia(Date.now())}T00:00:00-03:00`).toISOString();
    const auto = { ativo: !!cfg.auto_ativo, limite: cfg.auto_limite_dia, naFila: filaAuto.filter((l: any) => l.status === "pendente" || l.status === "processando").length,
      hoje: filaAuto.filter((l: any) => l.status === "enviado" && l.enviado_em && l.enviado_em >= inicioDia).length };
    let whatsapp: Record<string, unknown> = { conectado: null };
    try {
      const z = zapi();
      const st = await (await fetch(`${z.base}/status`, { headers: z.headers })).json();
      whatsapp = { conectado: !!st?.connected, celular: st?.smartphoneConnected ?? null, erro: st?.error ?? null };
    } catch (e) { whatsapp = { conectado: null, erro: String(e).slice(0, 160) }; }
    const ultimoStatus = must(await db.from("wa_disparos").select("entregue_em").not("entregue_em", "is", null).order("entregue_em", { ascending: false }).limit(1).maybeSingle());
    return { ok: true, config: cfg, campanhas: camps.map((c: any, i: number) => ({ ...c, resumo: resumos[i] })), whatsapp, statusAtivo: !!ultimoStatus, auto };
  }

  if (a === "envios") {
    // campanha vazia com todas=true lista os envios de todas as campanhas, do mais novo para o mais antigo.
    const campanha = String(b.campanha || "");
    if (!campanha && !b.todas) throw new Error("Escolha a campanha.");
    let q = porCampanha(db.from("wa_disparos").select("id, ordem, campanha, nome, primeiro_nome, telefone, status, erro, enviado_em, entregue_em, lido_em, clicou_em", { count: "exact" }), campanha);
    if (b.status === "lidos") q = q.not("lido_em", "is", null);
    else if (b.status === "cliques") q = q.not("clicou_em", "is", null);
    else if (b.status === "nao_lidos") q = q.eq("status", "enviado").is("lido_em", null);
    else if (b.status) q = q.eq("status", String(b.status));
    const busca = String(b.busca || "").trim();
    if (busca) q = /\d{4}/.test(busca) ? q.ilike("telefone", `%${busca.replace(/\D/g, "")}%`) : q.ilike("nome", `%${busca}%`);
    const off = Math.max(0, Number(b.offset) || 0);
    const r = await (campanha && !campanha.startsWith("auto-") ? q.order("ordem", { ascending: true }) : q.order("id", { ascending: !!campanha })).range(off, off + 199);
    if (r.error) throw new Error(r.error.message);
    return { ok: true, linhas: r.data, total: r.count };
  }

  // Linha do tempo: o que sai a seguir (na ordem real do envio) e o que já saiu, somando todas as campanhas.
  // A previsão de horário é calculada na tela a partir destes dados.
  if (a === "linha_tempo") {
    const cfg = must(await db.from("wa_config").select("campanha, ativo, auto_ativo, limite_dia, auto_limite_dia, hora_inicio, hora_fim, intervalo_min_seg, intervalo_extra_seg").eq("id", 1).single());
    const inicioDia = new Date(`${diaBrasilia(Date.now())}T00:00:00-03:00`).toISOString();
    const conta = (q: any) => q.eq("status", "enviado").gte("enviado_em", inicioDia);
    const [rAuto, rManual] = await Promise.all([
      conta(db.from("wa_disparos").select("id", { count: "exact", head: true }).like("campanha", "auto-%")),
      conta(db.from("wa_disparos").select("id", { count: "exact", head: true }).not("campanha", "like", "auto-%")),
    ]);
    if (rAuto.error) throw new Error(rAuto.error.message);
    if (rManual.error) throw new Error(rManual.error.message);
    const cols = "id, campanha, nome, telefone, status";
    const naFila = ["pendente", "processando"];
    // Mesma ordem de wa_pegar_proximo_auto (created_at, id) e da fila manual (ordem).
    const filaAuto = must(await db.from("wa_disparos").select(cols).like("campanha", "auto-%").in("status", naFila).order("created_at", { ascending: true }).order("id", { ascending: true }).limit(300)) || [];
    const filaManual = cfg.campanha ? must(await db.from("wa_disparos").select(cols).eq("campanha", cfg.campanha).in("status", naFila).order("ordem", { ascending: true }).limit(300)) || [] : [];
    const feitos = must(await db.from("wa_disparos").select("id, campanha, nome, telefone, status, enviado_em, entregue_em, lido_em, clicou_em").not("enviado_em", "is", null).order("enviado_em", { ascending: false }).limit(150)) || [];
    return { ok: true, config: cfg, autoHoje: rAuto.count ?? 0, manualHoje: rManual.count ?? 0, filaAuto, filaManual, feitos };
  }

  if (a === "respostas") {
    const rows = must(await db.from("wa_respostas").select("id, telefone, nome, texto, pediu_sair, recebido_em, de_nos").order("recebido_em", { ascending: false }).limit(400)) || [];
    // Nome do cliente e campanha mais recente que esse número recebeu
    const tels = [...new Set(rows.map((r: any) => r.telefone))];
    const env = tels.length ? must(await db.from("wa_disparos").select("telefone, nome, campanha, enviado_em").in("telefone", tels).not("enviado_em", "is", null)) || [] : [];
    const porChave = new Map<string, any>();
    for (const e of env) { const k = chaveTel(e.telefone); const old = porChave.get(k); if (!old || e.enviado_em > old.enviado_em) porChave.set(k, e); }
    // E-mail do cadastro: a tela usa para abrir a ficha do cliente (Clientes › Todos).
    const cad = await todas("recharge_customers", "email, phone, name", "customer_key");
    const doCad = new Map<string, { email: string; nome: string }>();
    for (const c of cad) { const k = chavePhone(c.phone); if (k && c.email && !doCad.has(k)) doCad.set(k, { email: String(c.email).trim().toLowerCase(), nome: c.name || "" }); }
    return { ok: true, linhas: rows.map((r: any) => { const k = chaveTel(r.telefone), e = porChave.get(k), c = doCad.get(k);
      return { ...r, cliente: e?.nome || c?.nome || null, campanha: e?.campanha || null, email: c?.email || null }; }) };
  }

  if (a === "publico") {
    const rows = must(await db.rpc("wa_publico", publicoArgs(b.publico))) || [];
    const soma = (f: (r: any) => boolean) => rows.filter(f).length;
    // Quantos do público já receberam mensagem automática nos últimos 14 dias (mesma chave de telefone).
    const recebeu = new Set((await todas("wa_disparos", "telefone", "id", q => q.like("campanha", "auto-%").gte("enviado_em", new Date(Date.now() - 14 * DIA_MS).toISOString())))
      .map((d: any) => chavePhone(d.telefone)).filter(Boolean));
    const autoRecente = soma((r: any) => { const k = chavePhone(r.telefone); return !!k && recebeu.has(k); });
    return { ok: true, total: rows.length, autoRecente, frequentes: soma((r: any) => r.recargas >= 5), recentes30: soma((r: any) => Date.now() - new Date(r.ultima).getTime() <= 30 * 86400000),
      amostra: rows.slice(0, 12).map((r: any) => ({ nome: r.nome, recargas: r.recargas, gasto: r.gasto, ultima: r.ultima })) };
  }

  if (a === "criar_campanha") {
    const campanha = slug(b.campanha || b.titulo);
    if (!campanha) throw new Error("Dê um nome para a campanha.");
    if (campanha.startsWith("auto-")) throw new Error("Nomes começando com 'auto-' são reservados para as mensagens automáticas.");
    const mensagem = String(b.mensagem || "").trim();
    if (mensagem.length < 20) throw new Error("Escreva a mensagem (pelo menos algumas palavras).");
    if (!/sair/i.test(mensagem)) throw new Error("Mantenha na mensagem a linha 'Responda SAIR para não receber mais avisos.'");
    const existe = must(await db.from("wa_campanhas").select("campanha").eq("campanha", campanha).maybeSingle());
    if (existe) throw new Error(`Já existe uma campanha "${campanha}". Escolha outro nome.`);
    must(await db.from("wa_campanhas").insert({ campanha, titulo: String(b.titulo || campanha).slice(0, 80), mensagem, imagem_url: b.imagem_url || null, publico: b.publico || null, criada_por: user.email || user.id }));
    const n = must(await db.rpc("wa_montar_fila", { p_campanha: campanha, ...publicoArgs(b.publico) }));
    return { ok: true, campanha, naFila: n };
  }

  if (a === "adicionar_publico") {
    const campanha = String(b.campanha || "");
    must(await db.from("wa_campanhas").select("campanha").eq("campanha", campanha).single());
    const n = must(await db.rpc("wa_montar_fila", { p_campanha: campanha, ...publicoArgs(b.publico) }));
    return { ok: true, naFila: n };
  }

  if (a === "salvar_campanha") {
    const mensagem = String(b.mensagem || "").trim();
    if (mensagem.length < 20) throw new Error("A mensagem está vazia.");
    if (!/sair/i.test(mensagem)) throw new Error("Mantenha na mensagem a linha 'Responda SAIR para não receber mais avisos.'");
    must(await db.from("wa_campanhas").update({ titulo: String(b.titulo || "").slice(0, 80) || null, mensagem, imagem_url: b.imagem_url || null }).eq("campanha", String(b.campanha || "")));
    return { ok: true };
  }

  if (a === "ativar") {
    const campanha = String(b.campanha || "");
    if (campanha.startsWith("auto-")) throw new Error("Campanhas automáticas não são ativadas aqui; use a tela Relacionamento.");
    must(await db.from("wa_campanhas").select("campanha").eq("campanha", campanha).single());
    must(await db.from("wa_config").update({ campanha, erros_seguidos: 0, updated_at: new Date().toISOString() }).eq("id", 1));
    return { ok: true };
  }

  if (a === "ligar") {
    must(await db.from("wa_config").update({ ativo: !!b.ativo, erros_seguidos: 0, updated_at: new Date().toISOString() }).eq("id", 1));
    return { ok: true };
  }

  if (a === "config") {
    const ini = int(b.hora_inicio, 6, 21, "Começa às"), fim = int(b.hora_fim, 7, 22, "Termina às");
    if (fim <= ini) throw new Error("O horário de término precisa ser depois do início.");
    must(await db.from("wa_config").update({
      limite_dia: int(b.limite_dia, 1, 200, "Limite por dia"), hora_inicio: ini, hora_fim: fim,
      intervalo_min_seg: int(b.intervalo_min_seg, 30, 3600, "Intervalo mínimo"), intervalo_extra_seg: int(b.intervalo_extra_seg, 0, 3600, "Intervalo extra"),
      updated_at: new Date().toISOString(),
    }).eq("id", 1));
    return { ok: true };
  }

  if (a === "pular" || a === "voltar") {
    const de = a === "pular" ? "pendente" : "pulado", para = a === "pular" ? "pulado" : "pendente";
    must(await db.from("wa_disparos").update({ status: para, erro: a === "pular" ? "pulado pela plataforma" : null }).eq("id", Number(b.id)).eq("status", de));
    return { ok: true };
  }

  if (a === "teste") {
    const phone = telefone(b.telefone);
    const c = must(await db.from("wa_campanhas").select("mensagem, imagem_url").eq("campanha", String(b.campanha || "")).single());
    const id = await enviar(phone, montar(String(b.mensagem || c.mensagem), String(b.nome || "").trim() || null, null), b.imagem_url !== undefined ? (b.imagem_url || null) : c.imagem_url);
    return { ok: true, id };
  }

  if (a === "responder") {
    const phone = telefone(b.telefone), texto = String(b.texto || "").trim();
    if (!texto) throw new Error("Escreva a resposta.");
    // Quem respondeu SAIR não recebe mais nada, nem resposta manual (mesma regra de enviar_cliente).
    const kSair = chavePhone(phone);
    if (kSair && must(await db.from("wa_optout").select("chave").eq("chave", kSair).maybeSingle())) throw new Error("Este cliente pediu para não receber mensagens (respondeu SAIR). Não enviei.");
    await enviar(phone, texto.slice(0, 1500), null);
    must(await db.from("wa_respostas").insert({ telefone: phone, nome: "UBY", texto: texto.slice(0, 1000), pediu_sair: false, de_nos: true }));
    return { ok: true };
  }

  // Situação de contato de vários clientes de uma vez (lista de Alertas e risco).
  if (a === "contatos") {
    const lista = Array.isArray(b.clientes) ? b.clientes.slice(0, 600) : [];
    const base = await baseContato();
    const res: Record<string, unknown> = {};
    for (const c of lista) { const k = String(c?.k || ""); if (k) res[k] = semInternos(resumoContato(base, resolver(base, c.email, c.phone))); }
    return { ok: true, contatos: res };
  }

  // Tudo de um cliente: campanhas recebidas, conversa e anotações, em ordem de tempo (ficha do cliente).
  if (a === "ficha_contato") {
    const base = await baseContato();
    const r = resolver(base, b.email, b.phone);
    const s = resumoContato(base, r);
    const linha = [
      ...s._env.map((d: any) => ({ quando: d.enviado_em, tipo: "campanha", de_nos: true, texto: `Campanha: ${base.titulo.get(d.campanha) || d.campanha}`, lido: d.lido_em, clicou: d.clicou_em })),
      ...s._conv.map((x: any) => ({ quando: x.recebido_em, tipo: x.de_nos ? "mensagem" : (x.pediu_sair ? "sair" : "resposta"), de_nos: !!x.de_nos, texto: x.texto })),
      ...s._notas.map((n: any) => ({ quando: n.criado_em, tipo: "nota", de_nos: true, texto: n.texto, autor: n.autor, id: n.id })),
    ].sort((x, y) => String(x.quando).localeCompare(String(y.quando)));
    return { ok: true, ...semInternos(s), chaveNota: r.nota, historico: linha.slice(-200) };
  }

  // Mensagem pessoal para um cliente. Nunca para quem pediu para sair, e no máximo LIMITE_HORA
  // mensagens individuais por hora (somando as respostas da aba Respostas): mandar muitas mensagens
  // parecidas em sequência é o que faz o WhatsApp bloquear o número.
  if (a === "enviar_cliente") {
    const phone = telefone(b.telefone), texto = String(b.texto || "").trim();
    if (texto.length < 2) throw new Error("Escreva a mensagem.");
    const LIMITE_HORA = 20;
    const { count } = await db.from("wa_respostas").select("id", { count: "exact", head: true }).eq("de_nos", true).gte("recebido_em", new Date(Date.now() - 3600000).toISOString());
    if ((count || 0) >= LIMITE_HORA) throw new Error(`Já saíram ${count} mensagens individuais na última hora (limite ${LIMITE_HORA}, para proteger o número do WhatsApp). Tente de novo daqui a pouco.`);
    const k = chavePhone(phone)!;
    const sair = must(await db.from("wa_optout").select("chave").eq("chave", k).maybeSingle());
    if (sair) throw new Error("Este cliente pediu para não receber mensagens (respondeu SAIR). Não enviei.");
    await enviar(phone, texto.slice(0, 1500), null);
    must(await db.from("wa_respostas").insert({ telefone: phone, nome: "UBY", texto: texto.slice(0, 1000), pediu_sair: false, de_nos: true }));
    return { ok: true };
  }

  if (a === "nota") {
    const chave = String(b.chave || "").trim(), texto = String(b.texto || "").trim();
    if (!chave) throw new Error("Cliente sem celular nem e-mail: não dá para anotar.");
    if (texto.length < 2) throw new Error("Escreva a anotação.");
    must(await db.from("cli_notas").insert({ chave: chave.slice(0, 200), cliente: String(b.cliente || "").slice(0, 120) || null, texto: texto.slice(0, 1000), autor: user.email || user.id }));
    return { ok: true };
  }
  if (a === "apagar_nota") {
    must(await db.from("cli_notas").delete().eq("id", Number(b.id)));
    return { ok: true };
  }

  if (a === "imagem") {
    const tipo = String(b.tipo || "");
    if (!/^image\/(jpeg|png|webp)$/.test(tipo)) throw new Error("Use uma imagem JPG, PNG ou WEBP.");
    const bytes = Uint8Array.from(atob(String(b.base64 || "")), ch => ch.charCodeAt(0));
    if (!bytes.length || bytes.length > 5 * 1024 * 1024) throw new Error("Imagem vazia ou maior que 5 MB.");
    const path = `campanhas/${Date.now()}-${slug(b.nome || "imagem") || "imagem"}.${tipo.split("/")[1].replace("jpeg", "jpg")}`;
    must(await db.storage.from("wa-midia").upload(path, bytes, { contentType: tipo, upsert: false }));
    return { ok: true, url: db.storage.from("wa-midia").getPublicUrl(path).data.publicUrl };
  }

  if (a === "ligar_status") {
    // Liga o aviso de "entregue/lido" da Z-API para a função wa-webhook (mesma senha do webhook de respostas).
    const cfg = must(await db.from("wa_config").select("webhook_key").eq("id", 1).single());
    const z = zapi();
    const r = await fetch(`${z.base}/update-webhook-message-status`, { method: "PUT", headers: z.headers, body: JSON.stringify({ value: `${URL_SB}/functions/v1/wa-webhook?k=${cfg.webhook_key}` }) });
    const txt = await r.text();
    if (!r.ok) throw new Error(`A Z-API não aceitou (HTTP ${r.status}): ${txt.slice(0, 200)}`);
    return { ok: true };
  }

  // ---------- Relacionamento ativo (15/12/2026) ----------
  // Tela "Relacionamento": relatório de risco/perdido para o dono aprovar em lote e interruptor das mensagens automáticas.
  if (a === "relac_estado") {
    const agora = Date.now();
    const hojeBr = diaBrasilia(agora);
    const inicioDia = new Date(`${hojeBr}T00:00:00-03:00`).toISOString();
    const corte30 = new Date(agora - 30 * DIA_MS).toISOString();
    const cfg = must(await db.from("wa_config").select("auto_ativo, auto_limite_dia").eq("id", 1).single());
    const [rHoje, rFila] = await Promise.all([
      db.from("wa_disparos").select("id", { count: "exact", head: true }).like("campanha", "auto-%").eq("status", "enviado").gte("enviado_em", inicioDia),
      db.from("wa_disparos").select("id", { count: "exact", head: true }).like("campanha", "auto-%").eq("status", "pendente"),
    ]);
    if (rHoje.error) throw new Error(rHoje.error.message);
    if (rFila.error) throw new Error(rFila.error.message);
    const hoje = rHoje.count, naFila = rFila.count;
    const rodada = must(await db.from("app_audit_log").select("created_at, resumo").eq("acao", "relacionamento_diario").order("created_at", { ascending: false }).limit(1).maybeSingle());

    const pend = await todas("cliente_relacionamento", "id, customer_key, chave_tel, etapa, dias_sem, intervalo, local", "id", q => q.eq("estado", "aguardando").in("etapa", ["risco", "perdido"]));
    const env = await todas("cliente_relacionamento", "etapa, customer_key, wa_disparos!inner(enviado_em, lido_em, clicou_em)", "id", q => q.not("disparo_id", "is", null).gte("wa_disparos.enviado_em", corte30));
    // relacionamento_perfis agrega todo o histórico: uma chamada só (paginada em 1000), filtrando aqui.
    // Serve aos pedidos de aprovação e ao "voltaram" das boas-vindas (pela última recarga).
    const perfil = new Map<string, any>();
    if (pend.length || env.some((r: any) => r.etapa === "boas_vindas")) for (let off = 0; off < 50000; off += 1000) {
      const ps = must(await db.rpc("relacionamento_perfis", { p_hoje: hojeBr }).order("customer_key", { ascending: true }).range(off, off + 999)) as any[];
      for (const p of ps || []) perfil.set(p.customer_key, p);
      if (!ps || ps.length < 1000) break;
    }
    // Mesma regra de relacionamento_barreira: contato (envio ou nossa mensagem) com data de Brasília > hoje - 14,
    // ou mensagem automática ainda na fila (pendente/processando).
    const contatados = new Set<string>();
    const marca = (tel: unknown) => { const k = chavePhone(tel); if (k) contatados.add(k); };
    const desde = new Date(`${diaBrasilia(agora - 13 * DIA_MS)}T00:00:00-03:00`).toISOString();
    for (const d of await todas("wa_disparos", "telefone, enviado_em", "id", q => q.gte("enviado_em", desde))) if (contatoDentroDe14(d.enviado_em, hojeBr)) marca(d.telefone);
    for (const d of await todas("wa_respostas", "telefone, recebido_em", "id", q => q.eq("de_nos", true).gte("recebido_em", desde))) if (contatoDentroDe14(d.recebido_em, hojeBr)) marca(d.telefone);
    for (const d of await todas("wa_disparos", "telefone", "id", q => q.like("campanha", "auto-%").in("status", ["pendente", "processando"]))) marca(d.telefone);
    // Rede de segurança (a rotina já fecha os pedidos substituídos): só o pedido mais novo de cada cliente,
    // e nenhum de quem já está ativo de novo.
    const maisNovo = new Map<string, any>();
    for (const p of pend) if (!maisNovo.has(p.customer_key) || p.id > maisNovo.get(p.customer_key).id) maisNovo.set(p.customer_key, p);
    const vigentes = [...maisNovo.values()].filter((p: any) => perfil.get(p.customer_key)?.status !== "ativo").sort((x: any, y: any) => x.id - y.id);
    const aguardando = vigentes.map((p: any) => {
      const pf = perfil.get(p.customer_key);
      const k = pf?.chave_tel || p.chave_tel;
      return { id: p.id, etapa: p.etapa, nome: pf?.nome || null, telefoneFmt: pf?.telefone ? telefoneFmt(pf.telefone) : "", diasSem: p.dias_sem, intervalo: p.intervalo, local: p.local || null, contatoRecente: !!k && contatados.has(k) };
    });

    const voltou = await todas("cliente_relacionamento", "customer_key, criado_em", "id", q => q.eq("etapa", "voltou").gte("criado_em", corte30));
    const linhas = env.map((r: any) => { const d = Array.isArray(r.wa_disparos) ? r.wa_disparos[0] : r.wa_disparos; return { etapa: r.etapa, customer_key: r.customer_key, enviado_em: d?.enviado_em ?? null, lido_em: d?.lido_em ?? null, clicou_em: d?.clicou_em ?? null }; });
    return { ok: true, auto: { ativo: !!cfg.auto_ativo, limite: cfg.auto_limite_dia, hoje: hoje ?? 0, naFila: naFila ?? 0 },
      ultimaRodada: rodada ? { em: rodada.created_at, resumo: rodada.resumo } : null, aguardando, resultado30d: resultado30d(linhas, voltou, agora, new Map([...perfil.values()].map((p: any) => [p.customer_key, p.ultima]))) };
  }

  if (a === "relac_aprovar" || a === "relac_descartar") {
    const ids = Array.isArray(b.ids) ? [...new Set(b.ids.map(Number).filter((n: number) => Number.isInteger(n) && n > 0))] : [];
    if (!ids.length) throw new Error("Escolha pelo menos um cliente.");
    if (ids.length > 500) throw new Error("Escolha no máximo 500 clientes por vez.");
    const por = user.email || user.id;
    if (a === "relac_aprovar") return { ok: true, ...must(await db.rpc("relacionamento_aprovar", { p_ids: ids, p_por: por })) };
    return { ok: true, descartados: must(await db.rpc("relacionamento_descartar", { p_ids: ids, p_por: por })) };
  }

  if (a === "relac_auto") {
    must(await db.from("wa_config").update({ auto_ativo: !!b.ativo, updated_at: new Date().toISOString() }).eq("id", 1));
    return { ok: true };
  }

  throw new Error("Ação desconhecida.");
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS });
  try {
    const user = await admin(req);
    if (!user) return out({ ok: false, mensagem: "Só administradores podem comandar os envios." }, 403);
    const body = await req.json().catch(() => ({}));
    return out(await handle(String(body?.acao || ""), body, user));
  } catch (err) {
    return out({ ok: false, mensagem: String((err as Error)?.message || err).slice(0, 300) }, 200);
  }
});
