/*
  UBY · Interface compartilhada de seguros e garantias (Nova Plataforma)
  ------------------------------------------------------------------
  Carimbo do carregador, seção da Central de avisos e bloco da tela P3.
  As regras vêm de UBY_SEGUROS_REGRAS; aqui só se monta HTML.
  A leitura chega depois da tela: o conteúdo entra pelos marcadores
  [data-seg], sem UBY.rerender() (apagaria formulários abertos).
*/
(function (global) {
  const R = () => global.UBY_SEGUROS_REGRAS;
  const esc = s => global.UBY.esc(s);
  let rows = null, erro = null, pendente = null;

  const dia = iso => (/^\d{4}-\d{2}-\d{2}/.test(iso || "") ? `${iso.slice(8, 10)}/${iso.slice(5, 7)}/${iso.slice(0, 4)}` : "—");
  const hoje = () => R().hojeSP();
  const ligado = () => rows !== null;
  // Sem o módulo de regras (falha de carga) nada é desenhado: as páginas que usam o carimbo seguem funcionando.
  const ativo = () => !!R();

  function preencher() {
    if (typeof document === "undefined" || !ativo()) return;
    document.querySelectorAll("[data-seg]").forEach(el => {
      const k = el.getAttribute("data-seg");
      if (k === "carimbo") el.innerHTML = carimboInner({ workId: el.getAttribute("data-work"), station: el.getAttribute("data-station"), model: el.getAttribute("data-model") });
      else if (k === "central") el.innerHTML = centralInner();
      else if (k === "p3") el.innerHTML = p3Inner();
    });
  }

  function carregar(forcar) {
    if (pendente && !forcar) return pendente;
    const p = Promise.resolve().then(() => global.UBY_SUPABASE.listSeguros()).then(r => { rows = r || []; erro = null; return rows; },
      e => { rows = []; erro = (e && e.message) || String(e); return rows; }).then(r => { preencher(); return r; });
    pendente = p;
    return p;
  }

  function lista() {
    if (!ligado()) carregar();
    return rows;
  }

  function invalidar() { rows = null; erro = null; pendente = null; }

  function _definir(r) { rows = r || []; erro = null; pendente = Promise.resolve(rows); }

  function donoDoModelo(model) {
    if (!model || model === "uby" || model === "hybrid") return "UBY";
    if (model === "management_only" || model === "p3_society") return "P3";
    return "";
  }

  const marcador = (tipo, attrs, inner) => `<div data-seg="${tipo}"${attrs || ""}>${inner}</div>`;
  const link = id => `#/seguros/item/${encodeURIComponent(id)}`;

  function carimboInner({ workId, station, model }) {
    if (!ligado()) { lista(); return ""; }
    if (erro) return `<div class="seg-card neutral">Não foi possível ler seguros e garantias agora.</div>`;
    const c = R().carimbo(rows, { workId, station, dono: donoDoModelo(model) }, hoje());
    const cards = [];
    if (c.garantia) {
      const g = c.garantia;
      cards.push(`<a class="seg-card ok" href="${esc(link(g.id))}">Em garantia até ${dia(g.vence)} · ${esc(g.garante)}${g.contato ? ` · ${esc(g.contato)}` : ""}</a>`);
    }
    if (c.seguro) cards.push(`<a class="seg-card ok" href="${esc(link(c.seguro.id))}">Seguro: ${esc(c.seguro.garante)} até ${dia(c.seguro.vence)}</a>`);
    if (c.seguroVencido) {
      const s = c.seguroVencido;
      cards.push(`<div class="seg-card bad"><a href="${esc(link(s.id))}">Seguro vencido em ${dia(s.vence)} · ${esc(s.garante)}</a> · <a href="#/seguros/renovar/${encodeURIComponent(s.id)}">renovar</a></div>`);
    }
    if (c.futuro) {
      const f = c.futuro;
      cards.push(`<a class="seg-card neutral" href="${esc(link(f.id))}">${f.tipo === "seguro" ? "Seguro" : "Garantia"} a partir de ${dia(f.inicio)} · ${esc(f.garante)}</a>`);
    }
    if (!cards.length) cards.push(`<a class="seg-card neutral" href="#/seguros/novo">Sem garantia nem seguro cadastrados</a>`);
    return cards.join("");
  }

  function carimboHtml({ workId, station, model }) {
    if (!ativo()) return "";
    const attrs = ` data-work="${esc(workId)}" data-station="${esc(station)}" data-model="${esc(model)}"`;
    return marcador("carimbo", attrs, ligado() ? carimboInner({ workId, station, model }) : "");
  }

  function prazo(item, h) {
    const d = R().diasAte(item.vence, h);
    if (d < 0) return `venceu há ${-d} dia${d === -1 ? "" : "s"}`;
    if (d === 0) return "vence hoje";
    return `vence em ${d} dia${d === 1 ? "" : "s"}`;
  }

  function empresaDe(item) {
    const e = R().empresas(item);
    return e.length === 2 ? "P3 → UBY" : e.join(" + ");
  }

  function linha(item, cls, h) {
    const tipo = item.tipo === "seguro" ? "Seguro" : "Garantia";
    return `<a class="seg-row ${cls}" href="${esc(link(item.id))}"><span class="seg-emp">${esc(empresaDe(item))}</span>
      <span class="seg-main"><strong>${esc(item.descricao)}</strong><small>${tipo} · ${esc(item.garante)}</small></span>
      <span class="seg-quando">${dia(item.vence)}<small>${esc(prazo(item, h))}</small></span></a>`;
  }

  const GRUPOS = [["vencido", "Vencidos", "bad"], ["ate7", "até 7 dias", "bad"], ["ate30", "até 30 dias", "warn"], ["ate90", "até 90 dias", "info"]];

  function centralInner() {
    if (!ligado()) { lista(); return ""; }
    if (erro) return `<div class="note">Não foi possível ler seguros e garantias agora.</div>`;
    const h = hoje(), r = R();
    const grupos = GRUPOS.map(([id, nome, cls]) => ({ nome, cls, itens: r.ordenar(rows.filter(i => r.grupoCentral(i, h) === id)) })).filter(g => g.itens.length);
    const corpo = grupos.length
      ? grupos.map(g => `<div class="seg-grupo"><h3>${g.nome}</h3>${g.itens.map(i => linha(i, g.cls, h)).join("")}</div>`).join("")
      : `<div class="note">Nada vence nos próximos 90 dias.</div>`;
    return `<section class="section"><div class="section-head"><div><h2>Seguros e garantias</h2>
      <p>UBY e P3 juntos, com a empresa marcada na linha.</p></div><div class="meta"><a href="#/seguros">Ver todos →</a></div></div>${corpo}</section>`;
  }

  function centralHtml() { if (!ativo()) return ""; return marcador("central", "", ligado() ? centralInner() : ""); }

  function p3Inner() {
    if (!ligado()) { lista(); return ""; }
    if (erro) return `<div class="note">Não foi possível ler seguros e garantias agora.</div>`;
    const h = hoje(), r = R();
    const ativos = rows.filter(i => r.empresas(i).includes("P3")).filter(i => !["renovado", "encerrado", "expirada"].includes(r.situacao(i, h)));
    const perto = r.ordenar(ativos.filter(i => r.diasAte(i.vence, h) <= 90));
    const longe = ativos.length - perto.length;
    const classe = i => { const s = r.situacao(i, h); return s === "vencido" || s === "ate7" ? "bad" : s === "ate30" ? "warn" : "info"; };
    const mais = longe ? `<p class="seg-mais">${longe === 1 ? "Mais 1 item da P3 vigente por mais de 90 dias" : `Mais ${longe} itens da P3 vigentes por mais de 90 dias`}</p>` : "";
    const corpo = perto.length ? perto.map(i => linha(i, classe(i), h)).join("") : `<div class="note">Nada da P3 vence nos próximos 90 dias.</div>`;
    return `<section class="section"><div class="section-head"><div><p class="kicker">P3</p><h2>Seguros e garantias da P3</h2></div>
      <div class="meta"><a href="#/seguros/p3">Ver todos da P3 →</a></div></div>${corpo}${mais}</section>`;
  }

  function p3BlocoHtml() { if (!ativo()) return ""; return marcador("p3", "", ligado() ? p3Inner() : ""); }

  global.UBY_SEGUROS = { carregar, lista, invalidar, donoDoModelo, carimboHtml, centralHtml, p3BlocoHtml, erro: () => erro, _definir };
})(typeof window !== "undefined" ? window : globalThis);
