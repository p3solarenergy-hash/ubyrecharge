// Regras puras do wa-disparo (sem imports, para o Node 22 importar nos testes).
export const LINK_BASE = "https://ubyrecharge.net.br/nova/beneficio.html";

// A fila automática usa campanha '<base>@AAAA-MM-DD'; o texto/imagem vêm da base.
export function campanhaBase(campanha: string): string {
  return campanha.split("@")[0];
}

export function montarTexto(
  modelo: string,
  primeiroNome: string | null,
  linkCode: string | null,
  local: string | null,
): string {
  let t = modelo;
  const localLimpo = (local ?? "").trim();
  if (localLimpo) {
    t = t.replaceAll("{local}", localLimpo);
  } else if (t.includes("{local}")) {
    // sem local: tira a linha inteira que contém {local} e evita linha em branco dobrada
    t = t.replace(/^[^\n]*\{local\}[^\n]*(\n|$)/gm, "").replace(/\n{3,}/g, "\n\n").trimEnd();
  }
  t = primeiroNome ? t.replaceAll("{nome}", primeiroNome) : t.replace(/,?\s*\{nome\}/g, "");
  t = t.replaceAll("{link}", linkCode ? `${LINK_BASE}?c=${linkCode}` : LINK_BASE);
  return t;
}

export type EstadoVias = {
  autoAtivo: boolean; autoHoje: number; autoLimite: number;
  manualAtivo: boolean; manualHoje: number; manualLimite: number;
};

// Ordem de tentativa: a automática tem prioridade sobre a manual.
export function escolherVia(c: EstadoVias): ("auto" | "manual")[] {
  const vias: ("auto" | "manual")[] = [];
  if (c.autoAtivo && c.autoHoje < c.autoLimite) vias.push("auto");
  if (c.manualAtivo && c.manualHoje < c.manualLimite) vias.push("manual");
  return vias;
}

// Boas-vindas nunca se desligam sozinhas. Com 3 erros seguidos, tentam só uma vez por dia
// (minuto 5 da primeira hora); um envio certo zera os erros e o ritmo volta ao normal.
export function boasVindasPodem(ativo: boolean, erros: number, hora: number, minuto: number, horaInicio: number): boolean {
  return ativo && (erros < 3 || (hora === horaInicio && minuto === 5));
}

// Campanha sem texto cadastrado: qual interruptor desligar e o motivo a devolver.
export function semTexto(via: "auto" | "manual", base: string): { campo: "auto_ativo" | "ativo"; motivo: string } {
  return { campo: via === "auto" ? "auto_ativo" : "ativo", motivo: `campanha ${base} sem texto cadastrado; via ${via} desligada` };
}
