import { createClient } from "npm:@supabase/supabase-js@2";

// Stripe da Raio/UBY, somente leitura: repasses (payouts) do mês e as cobranças que compõem
// cada repasse, para conferir com a linha "STRIPE BRASIL" do extrato do Inter. Chamada com a
// sessão do usuário (functions.invoke). A chave restrita da Stripe fica só nos segredos desta
// função (STRIPE_RESTRICTED_KEY); nada disso vai para o site.
const CORS = { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "content-type, authorization, apikey, x-client-info", "Access-Control-Allow-Methods": "POST, OPTIONS" };
const API = "https://api.stripe.com/v1";
const TIMEOUT_MS = 30000;
const MAX_PAGES = 30; // 3.000 itens por consulta: trava de segurança

const text = (v: unknown) => v == null ? "" : String(v);
const reply = (body: Record<string, unknown>, status = 200) => Response.json(body, { status, headers: CORS });
const brl = (cents: unknown) => Math.round(Number(cents || 0)) / 100;
const day = (unix: number) => new Date(unix * 1000).toLocaleDateString("en-CA", { timeZone: "America/Sao_Paulo" });

async function stripe(key: string, path: string, params: Record<string, string> = {}) {
  const url = `${API}${path}?${new URLSearchParams(params)}`;
  const res = await fetch(url, { headers: { Authorization: `Bearer ${key}` }, signal: AbortSignal.timeout(TIMEOUT_MS) });
  const data = await res.json().catch(() => ({})) as any;
  if (!res.ok) throw new Error(`A Stripe recusou a consulta (HTTP ${res.status}${data?.error?.message ? `: ${data.error.message}` : ""}). Confira a chave restrita (leitura de Balance, Payouts e Charges).`);
  return data;
}

async function listAll(key: string, path: string, params: Record<string, string>) {
  const out: any[] = [];
  let after = "";
  for (let page = 0; page < MAX_PAGES; page++) {
    const data = await stripe(key, path, { ...params, limit: "100", ...(after ? { starting_after: after } : {}) });
    out.push(...data.data);
    if (!data.has_more || !data.data.length) break;
    after = data.data[data.data.length - 1].id;
  }
  return out;
}

function monthRange(month: string) {
  const [y, m] = month.split("-").map(Number);
  // Meia-noite de Brasília (UTC-3) do dia 1 até o dia 1 do mês seguinte.
  const from = Date.UTC(y, m - 1, 1, 3) / 1000;
  const to = Date.UTC(y, m, 1, 3) / 1000;
  return { from, to };
}

const txRow = (t: any) => ({
  id: t.id, type: t.type, date: day(t.created), description: text(t.description),
  gross: brl(t.amount), fee: brl(t.fee), net: brl(t.net), source: text(typeof t.source === "string" ? t.source : t.source?.id),
});

Deno.serve(async (request) => {
  if (request.method === "OPTIONS") return new Response("ok", { headers: CORS });
  if (request.method !== "POST") return reply({ ok: false, error: "Use POST." }, 405);

  try {
    const token = text(request.headers.get("authorization")).replace(/^Bearer\s+/i, "");
    if (!token) return reply({ ok: false, error: "Entre na plataforma para consultar a Stripe." }, 401);
    const supabase = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_ANON_KEY")!, {
      global: { headers: { Authorization: `Bearer ${token}` } },
      auth: { persistSession: false },
    });
    const { data: auth } = await supabase.auth.getUser(token);
    if (!auth?.user) return reply({ ok: false, error: "Entre na plataforma para consultar a Stripe." }, 401);
    // Mesma permissão de quem já vê o financeiro: a contagem passa pelas regras (RLS) do próprio usuário.
    const { count, error: accessError } = await supabase.from("uby_finance_documents").select("*", { count: "exact", head: true });
    if (accessError || !count) return reply({ ok: false, error: "Sua conta não tem acesso ao financeiro." }, 403);

    const body = await request.json().catch(() => ({})) as Record<string, unknown>;
    const action = text(body.action);
    const key = text(Deno.env.get("STRIPE_RESTRICTED_KEY")).trim();

    if (action === "status") return reply({ ok: true, configured: !!key, missing: key ? [] : ["STRIPE_RESTRICTED_KEY"] });
    if (!key) return reply({ ok: false, error: "Falta configurar o segredo STRIPE_RESTRICTED_KEY na função uby-stripe." }, 400);

    if (action === "payouts") {
      const month = text(body.month);
      if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(month)) return reply({ ok: false, error: "Mês inválido (use AAAA-MM)." }, 400);
      const { from, to } = monthRange(month);
      // Repasse com data de chegada no mês: é o que aparece no extrato do banco.
      const payouts = await listAll(key, "/payouts", { "arrival_date[gte]": String(from), "arrival_date[lt]": String(to) });
      const out = [];
      for (const p of payouts) {
        const items = (await listAll(key, "/balance_transactions", { payout: p.id })).filter((t: any) => t.type !== "payout");
        const rows = items.map(txRow);
        const sum = (k: "gross" | "fee" | "net") => Math.round(rows.reduce((s, r) => s + r[k], 0) * 100) / 100;
        out.push({
          id: p.id, status: p.status, arrival: day(p.arrival_date), created: day(p.created), amount: brl(p.amount),
          gross: sum("gross"), fee: sum("fee"), net: sum("net"), count: rows.length, items: rows,
        });
      }
      const total = Math.round(out.reduce((s, p) => s + p.amount, 0) * 100) / 100;
      return reply({ ok: true, month, currency: "brl", total, payouts: out });
    }

    return reply({ ok: false, error: "Ação desconhecida." }, 400);
  } catch (error) {
    console.error(error);
    const msg = error instanceof Error ? error.message : "Erro inesperado.";
    return reply({ ok: false, error: /timed? ?out|aborted/i.test(msg) ? "A Stripe demorou demais para responder. Tente de novo." : msg }, 500);
  }
});
