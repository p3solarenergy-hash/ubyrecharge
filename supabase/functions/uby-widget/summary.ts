export type Row = {
  started_at: string;
  obra_id: string;
  revenue: number | null;
  energy_kwh: number | null;
};

export type Summary = {
  date: string;
  prevDate: string | null;
  revenue: number;
  deltaPct: number | null;
  recharges: number;
  kwh: number;
  hourly: number[];
  hourlyPrev: number[];
  lastImportAt: string | null;
  generatedAt: string;
};

const TZ = "America/Sao_Paulo";

// O leitor do PC soma todos os carregadores (Rede UBY, parceiros, Rio Beach e os que
// entrarem depois), menos os dos Mercados Santarém.
const EXCLUDED_WORK_PREFIX = "mercado-santarem";
export const countsInWidget = (obraId: string) => !obraId.startsWith(EXCLUDED_WORK_PREFIX);

const fmt = new Intl.DateTimeFormat("en-CA", {
  timeZone: TZ,
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
  hour: "2-digit",
  hourCycle: "h23",
});

function localParts(d: Date): { day: string; hour: number } {
  const p = Object.fromEntries(fmt.formatToParts(d).map((x) => [x.type, x.value]));
  return { day: `${p.year}-${p.month}-${p.day}`, hour: Number(p.hour) };
}

function previousDay(day: string): string {
  const [y, m, d] = day.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d - 1)).toISOString().slice(0, 10);
}

const round2 = (n: number) => Math.round(n * 100) / 100;

export function buildSummary(rows: Row[], now: Date, lastImportAt: string | null = null): Summary {
  const byDay = new Map<string, { rows: { hour: number; revenue: number; kwh: number }[] }>();
  for (const r of rows) {
    if (!countsInWidget(r.obra_id)) continue;
    const { day, hour } = localParts(new Date(r.started_at));
    const bucket = byDay.get(day) ?? { rows: [] };
    bucket.rows.push({ hour, revenue: r.revenue ?? 0, kwh: r.energy_kwh ?? 0 });
    byDay.set(day, bucket);
  }

  const hourlyOf = (day: string | null): number[] => {
    const h = new Array(24).fill(0);
    for (const r of (day ? byDay.get(day)?.rows : undefined) ?? []) h[r.hour] += r.revenue;
    return h.map(round2);
  };

  const generatedAt = now.toISOString();
  const days = [...byDay.keys()].sort();
  const date = days.at(-1);
  if (!date) {
    return {
      date: localParts(now).day,
      prevDate: null,
      revenue: 0,
      deltaPct: null,
      recharges: 0,
      kwh: 0,
      hourly: hourlyOf(null),
      hourlyPrev: hourlyOf(null),
      lastImportAt,
      generatedAt,
    };
  }

  const prevDate = previousDay(date);
  const today = byDay.get(date)!.rows;
  const revenue = round2(today.reduce((a, r) => a + r.revenue, 0));
  const hourlyPrev = hourlyOf(prevDate);
  const prevRevenue = round2(hourlyPrev.reduce((a, b) => a + b, 0));
  const deltaPct = prevRevenue > 0 ? Math.round(((revenue - prevRevenue) / prevRevenue) * 1000) / 10 : null;

  return {
    date,
    prevDate,
    revenue,
    deltaPct,
    recharges: today.length,
    kwh: round2(today.reduce((a, r) => a + r.kwh, 0)),
    hourly: hourlyOf(date),
    hourlyPrev,
    lastImportAt,
    generatedAt,
  };
}
