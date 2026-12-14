// Regras puras da tela Relacionamento (sem imports, para o Node 22 importar nos testes).
export const DIA_MS = 86400000;
export const ETAPAS_ENVIO = ["boas_vindas", "esfriando", "risco", "perdido"] as const;

// (DD) XXXXX-XXXX, igual ao telFmt de docs/nova/app/contato.js.
export function telefoneFmt(t: unknown): string {
  const d = String(t ?? "").replace(/\D/g, "").replace(/^55/, "");
  return d.length >= 10 ? `(${d.slice(0, 2)}) ${d.slice(2, -4)}-${d.slice(-4)}` : String(t ?? "");
}

export type LinhaEnvio = { etapa: string; customer_key: string; enviado_em: string | null; lido_em: string | null; clicou_em: string | null };
export type LinhaVoltou = { customer_key: string; criado_em: string };

// Por etapa, das linhas com envio nos últimos 30 dias: enviados, lidos, clicaram e voltaram
// (cliente com linha 'voltou' criada até 14 dias depois do envio).
export function resultado30d(linhas: LinhaEnvio[], voltou: LinhaVoltou[], agora: number) {
  const porEtapa: Record<string, { enviados: number; lidos: number; clicaram: number; voltaram: number }> = {};
  for (const e of ETAPAS_ENVIO) porEtapa[e] = { enviados: 0, lidos: 0, clicaram: 0, voltaram: 0 };
  const voltasPor = new Map<string, number[]>();
  for (const v of voltou) {
    const t = Date.parse(v.criado_em);
    if (!Number.isFinite(t)) continue;
    (voltasPor.get(v.customer_key) ?? voltasPor.set(v.customer_key, []).get(v.customer_key)!).push(t);
  }
  for (const l of linhas) {
    if (!l.enviado_em) continue;
    const env = Date.parse(l.enviado_em);
    if (!Number.isFinite(env) || env < agora - 30 * DIA_MS || env > agora) continue;
    const x = (porEtapa[l.etapa] ??= { enviados: 0, lidos: 0, clicaram: 0, voltaram: 0 });
    x.enviados++;
    if (l.lido_em) x.lidos++;
    if (l.clicou_em) x.clicaram++;
    if ((voltasPor.get(l.customer_key) ?? []).some(t => t >= env && t <= env + 14 * DIA_MS)) x.voltaram++;
  }
  return { porEtapa };
}

// Dia (AAAA-MM-DD) de Brasília de um instante (UTC-3, sem horário de verão).
export const diaBrasilia = (instante: number | string): string => new Date(new Date(instante).getTime() - 3 * 3600000).toISOString().slice(0, 10);

// Igual a relacionamento_barreira: contato com data de Brasília > hoje - 14 (hoje = AAAA-MM-DD de Brasília).
export function contatoDentroDe14(instante: string | null | undefined, hoje: string): boolean {
  if (!instante || !Number.isFinite(Date.parse(instante))) return false;
  return diaBrasilia(instante) > new Date(Date.parse(`${hoje}T00:00:00Z`) - 14 * DIA_MS).toISOString().slice(0, 10);
}
