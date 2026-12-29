/*
  UBY · Previsão da fila do WhatsApp (Nova Plataforma)
  ------------------------------------------------------------------
  Sem DOM e sem banco. Repete as regras da função wa-disparo: uma mensagem por
  vez, automáticas antes das manuais, limites diários separados, só dentro do
  horário de Brasília. O horário é uma estimativa (o intervalo real é sorteado).
*/
(function (global) {
  const H = 3600000, DIA = 24 * H, BR = 3 * H; // Brasília = UTC-3
  const diaBR = ms => new Date(ms - BR).toISOString().slice(0, 10);
  const inicioDia = ms => Date.parse(`${diaBR(ms)}T00:00:00Z`) + BR;
  const base = c => String(c || "").split("@")[0];

  // d: { config, autoHoje, manualHoje, filaAuto, filaManual, feitos } -> itens na ordem de saída.
  // quando = ms previsto, ou null quando aquela via está desligada.
  function prever(d, agora) {
    const c = d.config || {}, passo = Math.max(60, Number(c.intervalo_min_seg || 0) + Number(c.intervalo_extra_seg || 0) / 2) * 1000;
    const vias = {
      auto: { on: !!c.auto_ativo, fila: (d.filaAuto || []).slice(), hoje: d.autoHoje || 0, lim: Number(c.auto_limite_dia) || 0 },
      manual: { on: !!c.ativo, fila: (d.filaManual || []).slice(), hoje: d.manualHoje || 0, lim: Number(c.limite_dia) || 0 },
    };
    // Outras automáticas desligadas: as boas-vindas saem mesmo assim (interruptor próprio).
    let paradas = [];
    if (!vias.auto.on && c.boasvindas_ativo !== false) {
      paradas = vias.auto.fila.filter(l => base(l.campanha) !== "auto-boasvindas");
      vias.auto.fila = vias.auto.fila.filter(l => base(l.campanha) === "auto-boasvindas");
      vias.auto.on = true;
    }
    const ult = Date.parse((d.feitos || [])[0]?.enviado_em || "");
    let t = Math.max(agora, Number.isFinite(ult) ? ult + passo : 0), dia = diaBR(agora);
    const out = [];
    const amanha = () => { t = inicioDia(t) + DIA + c.hora_inicio * H; };
    const viva = v => v.on && v.lim > 0 && v.fila.length;
    if (c.hora_fim > c.hora_inicio) while (viva(vias.auto) || viva(vias.manual)) {
      const h = (t - inicioDia(t)) / H;
      if (h < c.hora_inicio) t = inicioDia(t) + c.hora_inicio * H;
      else if (h >= c.hora_fim) amanha();
      if (diaBR(t) !== dia) { dia = diaBR(t); vias.auto.hoje = 0; vias.manual.hoje = 0; }
      const via = ["auto", "manual"].find(k => viva(vias[k]) && vias[k].hoje < vias[k].lim);
      if (!via) { amanha(); continue; }
      vias[via].hoje++;
      out.push({ ...vias[via].fila.shift(), via, quando: t });
      t += passo;
    }
    for (const via of ["auto", "manual"]) for (const l of vias[via].fila) out.push({ ...l, via, quando: null });
    for (const l of paradas) out.push({ ...l, via: "auto", quando: null });
    return out;
  }

  global.UBY_WA_FILA = { prever, diaBR, base };
  if (typeof module !== "undefined" && module.exports) module.exports = global.UBY_WA_FILA;
})(typeof window !== "undefined" ? window : globalThis);
