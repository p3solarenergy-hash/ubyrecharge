import { createClient } from "npm:@supabase/supabase-js@2";
import { merge, readRaio, readSpott } from "./fontes.js";

// Quem está carregando agora, na Spott e na Raio. A tela chama com a sessão do usuário e só enquanto está
// aberta. E-mail e senha ficam nos segredos desta função. Não grava nada e não devolve dados de cliente.
const CORS = { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "content-type, authorization, apikey, x-client-info", "Access-Control-Allow-Methods": "POST, OPTIONS" };
const CACHE_MS = 15000; // várias telas abertas fazem uma consulta só
const reply = (body: Record<string, unknown>, status = 200) => Response.json(body, { status, headers: CORS });
const env = (name: string) => (Deno.env.get(name) || "").trim();

let cached: { at: number; body: Promise<Record<string, unknown>> } | null = null;

async function read() {
  const [spott, raio] = await Promise.all([
    readSpott({ email: env("SPOTT_EMAIL"), password: env("SPOTT_PASSWORD") }),
    readRaio({ email: env("RAIO_EMAIL"), password: env("RAIO_PASSWORD") }),
  ]);
  const info = (s: { ok: boolean; missing?: boolean; error?: string }) => ({ ok: s.ok, missing: !!s.missing, error: s.error || "" });
  return { ok: true, at: new Date().toISOString(), sources: { Spott: info(spott), Raio: info(raio) }, points: merge(spott.points, raio.points) };
}

Deno.serve(async (request) => {
  if (request.method === "OPTIONS") return new Response("ok", { headers: CORS });
  if (request.method !== "POST") return reply({ ok: false, error: "Use POST." }, 405);
  try {
    const token = (request.headers.get("authorization") || "").replace(/^Bearer\s+/i, "");
    const supabase = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_ANON_KEY")!, {
      global: { headers: { Authorization: `Bearer ${token}` } },
      auth: { persistSession: false },
    });
    const { data: auth } = token ? await supabase.auth.getUser(token) : { data: null };
    if (!auth?.user) return reply({ ok: false, error: "Entre na plataforma para ver ao vivo." }, 401);
    // Mesma permissão de quem já vê as recargas (regras RLS do próprio usuário).
    const { data: rows, error } = await supabase.from("obra_recargas_base").select("obra_id").limit(1);
    if (error || !rows?.length) return reply({ ok: false, error: "Sua conta não tem acesso às recargas." }, 403);

    if (!cached || Date.now() - cached.at > CACHE_MS) cached = { at: Date.now(), body: read() };
    return reply(await cached.body);
  } catch (error) {
    cached = null;
    console.error(error);
    return reply({ ok: false, error: "Não consegui consultar agora." }, 500);
  }
});
