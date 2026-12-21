// Leitor do PC (função uby-widget): quais carregadores entram na soma do dia.
// Rodar: node scripts/test_widget_resumo.js
const assert = require("node:assert/strict");
const path = require("node:path");
const { pathToFileURL } = require("node:url");

(async () => {
  const file = path.join(__dirname, "../supabase/functions/uby-widget/summary.ts");
  const { buildSummary } = await import(pathToFileURL(file));
  const row = (obra_id, started_at, revenue) => ({ obra_id, started_at, revenue, energy_kwh: 1 });
  const s = buildSummary([
    row("malassise", "2026-12-21T12:00:00Z", 100),
    row("ac-posto-central-jk", "2026-12-21T12:57:00Z", 13.23),
    row("rio", "2026-12-21T13:00:00Z", 20),
    row("mercado-santarem-centro", "2026-12-21T13:00:00Z", 500),
    row("mercado-santarem-sabara", "2026-12-22T13:00:00Z", 500),
    row("rio", "2026-12-20T13:00:00Z", 50),
  ], new Date("2026-12-21T23:00:00Z"));
  assert.equal(s.date, "2026-12-21", "Santarém não pode puxar o dia do leitor");
  assert.equal(s.revenue, 133.23, "Rio e parceiro entram; Santarém não");
  assert.equal(s.recharges, 3);
  assert.equal(s.hourlyPrev.reduce((a, b) => a + b, 0), 50);
  console.log("ok: leitor do PC soma todos os carregadores, menos Santarém");
})().catch(e => { console.error(e); process.exit(1); });
