// Envia UMA mensagem da fila wa_disparos pela Z-API a cada chamada.
// O agendamento (pg_cron) chama a cada minuto; as regras de ritmo ficam aqui
// e na tabela wa_config, então chamar a função à toa não acelera o envio.
// v6 (09/11/2026): mensagem e imagem vêm da campanha (wa_campanhas, comandada pela
// tela "Envios WhatsApp" da plataforma); {link} vira o link pessoal do cliente
// (conta o clique); com imagem, envia foto + legenda (send-image).
import { createClient } from "npm:@supabase/supabase-js@2.45.4";

const db = createClient(
  Deno.env.get("SUPABASE_URL")!,
  Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!,
);
const LINK_BASE = "https://ubyrecharge.net.br/nova/beneficio.html";

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });

function agoraBrasilia() {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "America/Sao_Paulo",
    year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", hour12: false,
  }).formatToParts(new Date());
  const get = (t: string) => parts.find((p) => p.type === t)!.value;
  return { dia: `${get("year")}-${get("month")}-${get("day")}`, hora: Number(get("hour")) % 24 };
}

function montarTexto(modelo: string, primeiroNome: string | null, linkCode: string | null) {
  let t = primeiroNome ? modelo.replaceAll("{nome}", primeiroNome) : modelo.replace(/,?\s*\{nome\}/g, "");
  t = t.replaceAll("{link}", linkCode ? `${LINK_BASE}?c=${linkCode}` : LINK_BASE);
  return t;
}

Deno.serve(async (req) => {
  // Só o agendamento (pg_cron) chama: ele envia a senha interna guardada em uby_cron_keys.
  const { data: senha } = await db.from("uby_cron_keys").select("chave").eq("nome", "wa-disparo").maybeSingle();
  if (!senha?.chave || req.headers.get("x-uby-cron") !== senha.chave) return json({ ok: false, motivo: "não autorizado" }, 403);

  const { data: cfg, error: cfgErr } = await db.from("wa_config").select("*").eq("id", 1).single();
  if (cfgErr || !cfg) return json({ ok: false, motivo: "sem configuração" }, 500);
  if (!cfg.ativo) return json({ ok: true, motivo: "desligado" });

  const { dia, hora } = agoraBrasilia();
  if (hora < cfg.hora_inicio || hora >= cfg.hora_fim) return json({ ok: true, motivo: "fora do horário" });

  // Limite diário (dia de Brasília)
  const inicioDia = new Date(`${dia}T00:00:00-03:00`).toISOString();
  const { count: hoje } = await db.from("wa_disparos")
    .select("id", { count: "exact", head: true })
    .eq("campanha", cfg.campanha).eq("status", "enviado").gte("enviado_em", inicioDia);
  if ((hoje ?? 0) >= cfg.limite_dia) return json({ ok: true, motivo: "limite do dia atingido", hoje });

  // Intervalo mínimo + um extra aleatório desde o último envio (de qualquer campanha)
  const { data: ultimo } = await db.from("wa_disparos")
    .select("enviado_em").not("enviado_em", "is", null)
    .order("enviado_em", { ascending: false }).limit(1).maybeSingle();
  if (ultimo?.enviado_em) {
    const espera = (cfg.intervalo_min_seg + Math.random() * cfg.intervalo_extra_seg) * 1000;
    if (Date.now() - new Date(ultimo.enviado_em).getTime() < espera) {
      return json({ ok: true, motivo: "aguardando intervalo" });
    }
  }

  const instancia = Deno.env.get("ZAPI_INSTANCE_ID");
  const token = Deno.env.get("ZAPI_TOKEN");
  const clientToken = Deno.env.get("ZAPI_CLIENT_TOKEN");
  if (!instancia || !token || !clientToken) return json({ ok: false, motivo: "faltam secrets da Z-API" }, 500);
  const base = `https://api.z-api.io/instances/${instancia}/token/${token}`;
  const headers = { "Content-Type": "application/json", "Client-Token": clientToken };

  // Só envia com o WhatsApp conectado. Desconectado (bloqueio, celular sem internet)
  // não conta como erro do cliente: espera e tenta de novo no próximo minuto.
  try {
    const st = await (await fetch(`${base}/status`, { headers })).json();
    if (!st?.connected) return json({ ok: true, motivo: "whatsapp desconectado", status: st });
  } catch (e) {
    return json({ ok: true, motivo: "não consegui ler o status da Z-API", erro: String(e).slice(0, 200) });
  }

  // Mensagem e imagem da campanha ativa (sem cadastro da campanha: as de wa_config)
  const { data: camp } = await db.from("wa_campanhas").select("mensagem, imagem_url").eq("campanha", cfg.campanha).maybeSingle();
  const modelo: string = camp?.mensagem || cfg.mensagem;
  const imagem: string | null = camp ? camp.imagem_url : cfg.imagem_url;

  const { data: fila, error: filaErr } = await db.rpc("wa_pegar_proximo", { p_campanha: cfg.campanha });
  if (filaErr) return json({ ok: false, motivo: filaErr.message }, 500);
  const c = fila?.[0];
  if (!c) {
    await db.from("wa_config").update({ ativo: false, updated_at: new Date().toISOString() }).eq("id", 1);
    return json({ ok: true, motivo: "fila terminou; envio desligado" });
  }

  let status = "erro", erro: string | null = null, messageId: string | null = null;
  try {
    const texto = montarTexto(modelo, c.primeiro_nome, c.link_code);
    const r = imagem
      ? await fetch(`${base}/send-image`, { method: "POST", headers, body: JSON.stringify({ phone: c.telefone, image: imagem, caption: texto }) })
      : await fetch(`${base}/send-text`, { method: "POST", headers, body: JSON.stringify({ phone: c.telefone, message: texto, delayTyping: 3 }) });
    const txt = await r.text();
    let body: Record<string, unknown> = {};
    try { body = JSON.parse(txt); } catch { /* resposta não-JSON */ }
    messageId = (body.messageId ?? body.zaapId ?? body.id ?? null) as string | null;
    if (r.ok && messageId) status = "enviado";
    else erro = `HTTP ${r.status}: ${txt.slice(0, 300)}`;
  } catch (e) {
    erro = String(e).slice(0, 300);
  }

  await db.from("wa_disparos").update({
    status, erro, zapi_message_id: messageId,
    enviado_em: status === "enviado" ? new Date().toISOString() : null,
  }).eq("id", c.id);

  // 3 erros seguidos desligam o envio para ninguém insistir num número com problema
  const erros = status === "erro" ? cfg.erros_seguidos + 1 : 0;
  await db.from("wa_config").update({
    erros_seguidos: erros,
    ativo: erros >= 3 ? false : cfg.ativo,
    updated_at: new Date().toISOString(),
  }).eq("id", 1);

  return json({ ok: status === "enviado", cliente: c.nome, status, erro });
});
