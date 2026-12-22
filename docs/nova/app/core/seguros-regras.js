/*
  UBY · Regras puras de seguros e garantias (Nova Plataforma)
  ------------------------------------------------------------------
  Sem DOM, sem Supabase, sem dependência de UBY. Recebe linhas de
  public.uby_seguros em snake_case, exatamente como chegam do banco.
  "Hoje" é sempre a data de Brasília ("AAAA-MM-DD") e vem por parâmetro.
*/
(function (global) {
  const TIPOS = ["seguro", "garantia_equipamento", "garantia_servico"];
  const COBERTOS = ["UBY", "P3", "cliente"];
  const ISO = /^\d{4}-\d{2}-\d{2}$/;

  const ehData = s => {
    if (typeof s !== "string" || !ISO.test(s)) return false;
    const d = new Date(`${s}T12:00:00Z`);
    return !isNaN(d) && d.toISOString().slice(0, 10) === s;
  };
  const ehSeguro = item => item.tipo === "seguro";

  function hojeSP(agora) {
    return new Intl.DateTimeFormat("en-CA", { timeZone: "America/Sao_Paulo", year: "numeric", month: "2-digit", day: "2-digit" }).format(agora || new Date());
  }

  // Mesma conta de daysUntil em supabase/functions/uby-push/index.ts
  function diasAte(vence, hoje) {
    return Math.round((Date.parse(`${vence}T12:00:00Z`) - Date.parse(`${hoje}T12:00:00Z`)) / 86400000);
  }

  function venceComPrazo(inicio, meses) {
    const [a, m, d] = inicio.split("-").map(Number);
    const t = (m - 1) + Number(meses);
    const ano = a + Math.floor(t / 12), mes = ((t % 12) + 12) % 12;
    const ultimo = new Date(Date.UTC(ano, mes + 1, 0)).getUTCDate();
    return `${ano}-${String(mes + 1).padStart(2, "0")}-${String(Math.min(d, ultimo)).padStart(2, "0")}`;
  }

  function situacao(item, hoje) {
    if (item.renovado_por) return "renovado";
    if (item.encerrado_em) return "encerrado";
    const d = diasAte(item.vence, hoje);
    if (d < 0) return ehSeguro(item) ? "vencido" : "expirada";
    if (d <= 7) return "ate7";
    if (d <= 30) return "ate30";
    if (d <= 90) return "ate90";
    return "vigente";
  }

  function empresas(item) {
    const r = [];
    if (item.coberto === "UBY") r.push("UBY");
    if (item.coberto === "P3" || item.garante_p3) r.push("P3");
    return r;
  }

  function grupoCentral(item, hoje) {
    if (item.coberto !== "UBY" && item.coberto !== "P3") return null;
    const s = situacao(item, hoje);
    if (s === "vencido") return "vencido";
    return s === "ate7" || s === "ate30" || s === "ate90" ? s : null;
  }

  const normEstacao = v => String(v || "").toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "")
    .replace(/^uby recharge\s*-\s*/, "").replace(/[^a-z0-9]+/g, " ").trim();

  // Onde vale, sem olhar datas
  function cobreLocal(item, carregador) {
    if (item.toda_rede && carregador.dono === item.coberto) return true;
    const est = normEstacao(carregador.station);
    return (item.locais || []).some(l => String(l.work_id) === String(carregador.workId)
      && (!l.station || normEstacao(l.station) === est));
  }

  function cobreCarregador(item, carregador, hoje) {
    if (item.encerrado_em) return false;
    if (!(item.inicio <= hoje && hoje <= item.vence)) return false;
    return cobreLocal(item, carregador);
  }

  const maiorVence = lista => lista.reduce((m, i) => (!m || i.vence > m.vence ? i : m), null);

  function carimbo(itens, carregador, hoje) {
    const lista = itens || [];
    const vigentes = lista.filter(i => cobreCarregador(i, carregador, hoje));
    const garantia = maiorVence(vigentes.filter(i => !ehSeguro(i)));
    const seguro = maiorVence(vigentes.filter(ehSeguro));
    const seguroVencido = seguro ? null : maiorVence(lista.filter(i => ehSeguro(i) && !i.renovado_por && !i.encerrado_em
      && i.vence < hoje && cobreLocal(i, carregador)));
    let futuro = null;
    if (!garantia && !seguro && !seguroVencido) {
      futuro = lista.filter(i => !i.encerrado_em && !i.renovado_por && i.inicio > hoje && cobreLocal(i, carregador))
        .reduce((m, i) => (!m || i.inicio < m.inicio ? i : m), null);
    }
    return { garantia, seguro, seguroVencido, futuro };
  }

  function validarItem(row) {
    const r = row || {}, erros = [];
    const vazio = v => !String(v == null ? "" : v).trim();
    if (!TIPOS.includes(r.tipo)) erros.push("Escolha o tipo (seguro, garantia de equipamento ou de serviço).");
    if (vazio(r.descricao)) erros.push("Informe a descrição.");
    if (vazio(r.garante)) erros.push("Informe quem garante.");
    if (!COBERTOS.includes(r.coberto)) erros.push("Informe quem é coberto (UBY, P3 ou cliente).");
    else if (r.coberto === "cliente" && vazio(r.cliente)) erros.push("Informe o nome do cliente.");
    const okIni = ehData(r.inicio), okVen = ehData(r.vence);
    if (!okIni) erros.push("Informe a data de início.");
    if (!okVen) erros.push("Informe a data de vencimento.");
    if (okIni && okVen && r.vence < r.inicio) erros.push("O vencimento não pode ser anterior ao início.");
    return erros;
  }

  const ordenar = itens => (itens || []).slice().sort((a, b) => (a.vence < b.vence ? -1 : a.vence > b.vence ? 1 : 0));

  global.UBY_SEGUROS_REGRAS = { hojeSP, diasAte, venceComPrazo, situacao, empresas, grupoCentral, normEstacao, cobreCarregador, carimbo, validarItem, ordenar };
  if (typeof module !== "undefined" && module.exports) module.exports = global.UBY_SEGUROS_REGRAS;
})(typeof window !== "undefined" ? window : globalThis);
