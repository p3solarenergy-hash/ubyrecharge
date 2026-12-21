import { createClient } from "npm:@supabase/supabase-js@2";

// Widget "Uby Rede Hoje": totais da rede, somente leitura. Nenhuma coluna de cliente é lida.
// Entram todos os carregadores (Rede UBY, parceiros, Rio Beach e os que vierem), menos os Mercados Santarém.
// No Supabase o nome publicado é outro, com um sufixo secreto (o endereço não pede login).
// Não escrever esse nome aqui: o repositório é público.
const H = { "Content-Type": "application/json", "Cache-Control": "no-store" };
const TZ = "America/Sao_Paulo";
const fmt = new Intl.DateTimeFormat("en-CA", { timeZone: TZ, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", hourCycle: "h23" });
const local = (d: Date) => { const p = Object.fromEntries(fmt.formatToParts(d).map((x) => [x.type, x.value])); return { day: `${p.year}-${p.month}-${p.day}`, hour: Number(p.hour) % 24 }; };
const shift = (day: string, n: number) => { const [y, m, d] = day.split("-").map(Number); return new Date(Date.UTC(y, m - 1, d + n)).toISOString().slice(0, 10); };
const r2 = (n: number) => Math.round(n * 100) / 100;
const r1 = (n: number) => Math.round(n * 10) / 10;

Deno.serve(async (req) => {
  if (req.method !== "GET") return new Response("{}", { status: 405, headers: H });
  const db = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
  const now = new Date();
  const today = local(now).day, prev = shift(today, -1);
  const days = Array.from({ length: 7 }, (_, i) => shift(today, i - 6));
  const since = new Date(now.getTime() - 9 * 86400000).toISOString();
  const { data, error } = await db.from("recharge_sessions").select("started_at, station_name, revenue, energy_kwh")
    .gte("started_at", since).not("obra_id", "like", "mercado-santarem%").gt("energy_kwh", 0).limit(10000);
  if (error) return new Response(JSON.stringify({ error: "query_failed" }), { status: 500, headers: H });
  const per = new Map(days.map((d) => [d, { day: d, rev: 0, n: 0, kwh: 0 }]));
  const ha = new Array(24).fill(0), hb = new Array(24).fill(0);
  const st = new Map<string, { name: string; rev: number; n: number; kwh: number }>();
  for (const r of data ?? []) {
    const { day, hour } = local(new Date(r.started_at));
    const rev = Number(r.revenue ?? 0), kwh = Number(r.energy_kwh ?? 0);
    const p = per.get(day);
    if (p) { p.rev += rev; p.n += 1; p.kwh += kwh; if (!st.has(r.station_name)) st.set(r.station_name, { name: r.station_name, rev: 0, n: 0, kwh: 0 }); }
    if (day === today) { ha[hour] += rev; const s = st.get(r.station_name)!; s.rev += rev; s.n += 1; s.kwh += kwh; }
    if (day === prev) hb[hour] += rev;
  }
  const out = {
    at: now.toISOString().slice(0, 19) + "Z", day: today, prev,
    days: [...per.values()].map((x) => ({ day: x.day, rev: r2(x.rev), n: x.n, kwh: r1(x.kwh) })),
    ha: ha.map(r2), hb: hb.map(r2),
    stations: [...st.values()].map((x) => ({ name: x.name, rev: r2(x.rev), n: x.n, kwh: r1(x.kwh) })).sort((a, b) => b.rev - a.rev),
  };
  return new Response(JSON.stringify(out), { headers: H });
});
