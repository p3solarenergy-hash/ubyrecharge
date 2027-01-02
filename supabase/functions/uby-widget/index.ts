import { createClient } from "npm:@supabase/supabase-js@2";
import { buildSummary, type Row } from "./summary.ts";

const JSON_HEADERS = { "Content-Type": "application/json", "Cache-Control": "no-store" };

function sameToken(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

Deno.serve(async (req) => {
  const expected = Deno.env.get("WIDGET_TOKEN") ?? "";
  const given = new URL(req.url).searchParams.get("token") ?? "";
  if (!expected || !sameToken(given, expected)) {
    return new Response(JSON.stringify({ error: "unauthorized" }), { status: 401, headers: JSON_HEADERS });
  }

  const db = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
  const since = new Date(Date.now() - 10 * 24 * 3600 * 1000).toISOString();

  // Somente colunas agregáveis: nenhuma coluna de cliente é lida.
  // Quais carregadores entram na conta: ver countsInWidget (summary.ts).
  const [sessions, imported] = await Promise.all([
    db.from("recharge_sessions")
      .select("started_at, obra_id, revenue, energy_kwh")
      .gte("started_at", since)
      .limit(5000),
    db.from("recharge_sessions").select("imported_at").order("imported_at", { ascending: false }).limit(1),
  ]);

  if (sessions.error) {
    return new Response(JSON.stringify({ error: "query_failed" }), { status: 500, headers: JSON_HEADERS });
  }

  const summary = buildSummary(
    (sessions.data ?? []).map((r) => ({
      started_at: r.started_at,
      obra_id: r.obra_id,
      revenue: r.revenue === null ? null : Number(r.revenue),
      energy_kwh: r.energy_kwh === null ? null : Number(r.energy_kwh),
    })) as Row[],
    new Date(),
    imported.data?.[0]?.imported_at ?? null,
  );
  return new Response(JSON.stringify(summary), { headers: JSON_HEADERS });
});
