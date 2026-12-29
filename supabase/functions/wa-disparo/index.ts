// Envia UMA mensagem da fila wa_disparos pela Z-API a cada chamada.
// O agendamento (pg_cron) chama a cada minuto; as regras de ritmo ficam aqui
// e na tabela wa_config, então chamar a função à toa não acelera o envio.
// v6 (09/11/2026): mensagem e imagem vêm da campanha (wa_campanhas, comandada pela
// tela "Envios WhatsApp" da plataforma); {link} vira o link pessoal do cliente
// (conta o clique); com imagem, envia foto + legenda (send-image).
// v7: via automática (wa_pegar_proximo_auto, campanhas 'auto-*@AAAA-MM-DD') com prioridade
// sobre a campanha manual; as duas dividem o mesmo ritmo e têm limites diários próprios.
// v9 (29/12/2026): boas-vindas têm interruptor próprio (boasvindas_ativo) e saem mesmo com as outras automáticas desligadas.
import { createClient } from "npm:@supabase/supabase-js@2.45.4";
import { boasVindasPodem, campanhaBase, escolherVia, montarTexto, semTexto } from "./regras.ts";

const db = createClient(
  Deno.env.get("SUPABASE_URL")!,
  Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!,
);

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });

function agoraBrasilia() {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "America/Sao_Paulo",
    year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hour12: false,
  }).formatToParts(new Date());
  const get = (t: string) => parts.find((p) => p.type === t)!.value;
  return { dia: `${get("year")}-${get("month")}-${get("day")}`, hora: Number(get("hour")) % 24, minuto: Number(get("minute")) };
}

Deno.serve(async (req) => {
  // Só o agendamento (pg_cron) chama: ele envia a senha interna guardada em uby_cron_keys.
  const { data: senha } = await db.from("uby_cron_keys").select("chave").eq("nome", "wa-disparo").maybeSingle();
  if (!senha?.chave || req.headers.get("x-uby-cron") !== senha.chave) return json({ ok: false, motivo: "não autorizado" }, 403);

  const { data: cfg, error: cfgErr } = await db.from("wa_config").select("*").eq("id", 1).single();
  if (cfgErr || !cfg) return json({ ok: false, motivo: "sem configuração" }, 500);
  if (!cfg.ativo && !cfg.auto_ativo && !cfg.boasvindas_ativo) return json({ ok: true, motivo: "desligado" });

  const { dia, hora, minuto } = agoraBrasilia();
  if (hora < cfg.hora_inicio || hora >= cfg.hora_fim) return json({ ok: true, motivo: "fora do horário" });

  // Limite diário (dia de Brasília). O limite manual soma todas as campanhas manuais do dia:
  // ele protege o número de WhatsApp, então trocar de campanha não zera a contagem.
  const inicioDia = new Date(`${dia}T00:00:00-03:00`).toISOString();
  const { count: manualHoje } = await db.from("wa_disparos")
    .select("id", { count: "exact", head: true })
    .not("campanha", "like", "auto-%").eq("status", "enviado").gte("enviado_em", inicioDia);
  const { count: autoHoje } = await db.from("wa_disparos")
    .select("id", { count: "exact", head: true })
    .like("campanha", "auto-%").eq("status", "enviado").gte("enviado_em", inicioDia);
  const vias = escolherVia({
    autoAtivo: !!cfg.auto_ativo || boasVindasPodem(!!cfg.boasvindas_ativo, cfg.erros_seguidos ?? 0, hora, minuto, cfg.hora_inicio), autoHoje: autoHoje ?? 0, autoLimite: cfg.auto_limite_dia,
    manualAtivo: !!cfg.ativo, manualHoje: manualHoje ?? 0, manualLimite: cfg.limite_dia,
  });
  if (!vias.length) return json({ ok: true, motivo: "nada a enviar agora (limite do dia ou pausa por erros)", manualHoje, autoHoje });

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

  // Tenta as vias na ordem (automática primeiro); usa a primeira que devolver linha.
  let c: Record<string, any> | undefined;
  let via: "auto" | "manual" | undefined;
  let manualVazia = false;
  const errosFila: string[] = [];
  for (const v of vias) {
    const { data: fila, error: filaErr } = v === "auto"
      ? await db.rpc("wa_pegar_proximo_auto")
      : await db.rpc("wa_pegar_proximo", { p_campanha: cfg.campanha });
    if (filaErr) {
      // erro numa via não trava a outra: registra e segue para a próxima
      console.error(`wa-disparo: erro ao pegar fila ${v}: ${filaErr.message}`);
      errosFila.push(`${v}: ${filaErr.message}`);
      continue;
    }
    if (fila?.[0]) { c = fila[0]; via = v; break; }
    if (v === "manual") manualVazia = true;
  }
  if (!c || !via) {
    if (errosFila.length) return json({ ok: false, motivo: errosFila.join("; ") }, 500);
    // Fila manual vazia desliga só a manual; fila automática vazia não desliga nada.
    if (manualVazia) {
      await db.from("wa_config").update({ ativo: false, updated_at: new Date().toISOString() }).eq("id", 1);
      return json({ ok: true, motivo: "fila terminou; envio desligado" });
    }
    return json({ ok: true, motivo: "fila automática vazia" });
  }

  // Mensagem e imagem da campanha da linha (sem cadastro da campanha manual: as de wa_config)
  const { data: camp } = await db.from("wa_campanhas").select("mensagem, imagem_url")
    .eq("campanha", via === "auto" ? campanhaBase(c.campanha) : cfg.campanha).maybeSingle();
  const modelo: string | undefined = camp?.mensagem || (via === "manual" ? cfg.mensagem : undefined);
  const imagem: string | null = camp ? camp.imagem_url : (via === "manual" ? cfg.imagem_url : null);
  if (!modelo) {
    // Falta de texto não é culpa do cliente: devolve a linha à fila e desliga só a via sem texto.
    const nomeBase = campanhaBase(c.campanha ?? cfg.campanha);
    const { campo, motivo } = semTexto(via, nomeBase);
    await db.from("wa_disparos").update({ status: "pendente" }).eq("id", c.id);
    // Boas-vindas sem texto só esperam: não desligam as outras automáticas.
    if (nomeBase !== "auto-boasvindas") await db.from("wa_config").update({ [campo]: false, updated_at: new Date().toISOString() }).eq("id", 1);
    return json({ ok: false, via, motivo }, 500);
  }

  let status = "erro", erro: string | null = null, messageId: string | null = null;
  try {
    const texto = montarTexto(modelo, c.primeiro_nome, c.link_code, c.local ?? null);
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

  // 3 erros seguidos desligam o envio (as boas-vindas passam a uma tentativa por dia) para ninguém insistir num número com problema.
  // Fora disso não regrava os interruptores: o admin pode ter mudado no meio do envio.
  const erros = status === "erro" ? cfg.erros_seguidos + 1 : 0;
  await db.from("wa_config").update({
    erros_seguidos: erros,
    ...(erros >= 3 ? { ativo: false, auto_ativo: false } : {}),
    updated_at: new Date().toISOString(),
  }).eq("id", 1);

  return json({ ok: status === "enviado", via, cliente: c.nome, status, erro });
});
