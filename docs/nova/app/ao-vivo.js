/* Ao vivo — quem está carregando agora (Spott e Raio, pela função uby-ao-vivo), dentro do desenho dos carregadores.
   Azul = carregando agora; no DC de 2 plugues acende só o plugue em uso, com o número que a Spott e a Raio informam.
   Só consulta com a tela aberta e a aba visível; sem a função ou sem os segredos, nada aparece. */
(function () {
  "use strict";
  const { esc } = UBY;
  const EVERY_MS = 30000, STALE_MS = 180000;
  const STATE = {
    carregando: "carregando", pausado: "recarga pausada", finalizando: "terminou, ainda no cabo", conectado: "carro conectado", ocupado: "ocupado",
    reservado: "reservado", livre: "livre", offline: "sem sinal", falha: "com falha", indisponivel: "indisponível", desconhecido: "estado não informado"
  };
  const BAD = ["offline", "falha", "indisponivel"];
  const live = { data: null, error: "", busy: false, off: false, tried: 0, readAt: 0 };
  const norm = s => String(s || "").trim().toUpperCase();
  const num1 = v => Number(v).toLocaleString("pt-BR", { maximumFractionDigits: 1 });
  // Em AC o carro não informa a bateria ao carregador: o número da Spott é estimativa.
  const isAc = p => /\bAC$|RIO BEACH/i.test(p.station);
  const ref = (kind, workId, station) => `data-av="${kind}" data-av-work="${esc(workId)}" data-av-station="${esc(station)}"`;

  // Leitura velha não pode passar por "agora".
  const stale = () => Date.now() - live.readAt > STALE_MS;
  const points = el => live.off || !live.data || stale() ? [] : live.data.points.filter(p => p.workId === el.dataset.avWork && norm(p.station) === norm(el.dataset.avStation));
  const charging = list => list.filter(p => p.state === "carregando");
  const power = list => list.reduce((s, p) => s + (Number(p.kw) || 0), 0);

  function elapsed(iso) {
    // Conta pelo relógio do servidor (data.at), não pelo do aparelho.
    const min = Math.floor((new Date(live.data.at) - new Date(iso)) / 60000);
    if (!iso || !Number.isFinite(min) || min < 0) return "";
    return min < 1 ? "começou agora" : min < 60 ? `há ${min} min` : `há ${Math.floor(min / 60)}h${String(min % 60).padStart(2, "0")}`;
  }
  const plugName = (p, list) => p.charger ? `Carregador ${p.charger}` : list.length > 1 ? `Plugue ${p.plug}` : "";

  // Plugues carregando em cada unidade do desenho. Sem saber qual é a unidade, não acende nenhuma: fica só o aviso escrito.
  function byUnit(list, arte) {
    const n = window.UBY_ARTE.unidades(arte.equip), out = Array(n).fill(null);
    charging(list).forEach(p => {
      const named = (arte.units || []).findIndex(u => u.label === `Carregador ${p.charger}`);
      const i = !p.charger ? (n === 1 ? 0 : -1) : named >= 0 ? named : p.charger - 1;
      if (i >= 0 && i < n) (out[i] ||= []).push(p.plug);
    });
    return out;
  }

  function chipHtml(list) {
    const on = charging(list), kw = power(on);
    if (on.length) return `<span class="av-chip on"><i></i>${esc([on.length > 1 ? `${on.length} carregando` : plugName(on[0], list) || "Carregando", kw > 0 ? `${num1(kw)} kW` : ""].filter(Boolean).join(" · "))}</span>`;
    const bad = list.filter(p => BAD.includes(p.state));
    return bad.length ? `<span class="av-chip bad">${bad.length === list.length ? esc(STATE[bad[0].state]) : `${bad.length} de ${list.length} ${esc(STATE[bad[0].state])}`}</span>` : "";
  }

  // Um plugue por linha: o que está carregando primeiro; os livres só contados.
  function linesHtml(list) {
    if (!list.length) return "";
    const free = list.filter(p => p.state === "livre").length;
    const busy = list.filter(p => p.state !== "livre").sort((a, b) => (b.state === "carregando") - (a.state === "carregando"));
    return `<ul class="av-lin">${busy.map(p => {
      const on = p.state === "carregando";
      const facts = [on || p.state === "pausado" ? elapsed(p.since) : "", on && p.kwh > 0 ? `${num1(p.kwh)} kWh` : "", p.battery ? `bateria ${isAc(p) ? "±" : ""}${p.battery}%` : "", on ? p.app : ""].filter(Boolean);
      const name = plugName(p, list);
      return `<li class="${on ? "on" : BAD.includes(p.state) ? "bad" : ""}"><i></i><b>${esc([name, on && p.kw > 0 ? `${num1(p.kw)} kW` : STATE[p.state] || STATE.desconhecido].filter(Boolean).join(" · "))}</b>${facts.length ? `<small>${esc(facts.join(" · "))}</small>` : ""}</li>`;
    }).join("")}${free ? `<li class="free"><i></i><b>${busy.length ? `${free} livre${free > 1 ? "s" : ""}` : "Livre agora"}</b></li>` : ""}</ul>`;
  }

  function stripHtml() {
    if (live.off || !live.data) return "";
    if (stale()) return `<p class="av-faixa"><i></i><b>Ao vivo</b><span>sem leitura nova há mais de 3 minutos; tentando de novo sozinho</span></p>`;
    const on = charging(live.data.points), kw = power(on), time = new Date(live.data.at).toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" });
    // Quem carrega sem ter desenho nesta tela (ponto sem recarga no dia, parceiro filtrado) aparece pelo nome.
    const shown = new Set([...document.querySelectorAll('[data-av="arte"],[data-av="chip"]')].map(el => `${el.dataset.avWork}|${norm(el.dataset.avStation)}`));
    const others = [...new Set(on.filter(p => !shown.has(`${p.workId}|${norm(p.station)}`)).map(p => UBY.shortStation(p.station)))];
    const down = Object.entries(live.data.sources || {}).filter(([, s]) => !s.ok && !s.missing);
    return `<p class="av-faixa ${on.length ? "on" : ""}"><i></i><b>${on.length ? `${on.length} carregando agora${kw > 0 ? ` · ${num1(kw)} kW` : ""}` : "Ninguém carregando agora"}</b><span>${live.error ? `sem atualizar, última leitura às ${time}` : `às ${time}`}</span>${others.length ? `<span>também em ${esc(others.join(", "))}</span>` : ""}
      ${down.map(([n, s]) => `<em>${esc(n)}: ${esc(s.error || "sem resposta agora.")}</em>`).join("")}</p>`;
  }

  const HTML = { faixa: stripHtml, chip: el => chipHtml(points(el)), detalhe: el => linesHtml(points(el)) };
  function paint() {
    document.querySelectorAll("[data-av]").forEach(el => {
      el._av ??= "";
      if (el.dataset.av !== "arte") {
        const next = HTML[el.dataset.av](el);
        if (el._av !== next) { el._av = next; el.innerHTML = next; }
        return;
      }
      if (!el._arte) return;
      const list = points(el), units = byUnit(list, el._arte), key = units.some(Boolean) ? JSON.stringify(units) : "";
      // Só redesenha quando muda quem está carregando: assim a animação não recomeça a cada leitura.
      if (el._av !== key) { el._av = key; el.querySelector("svg").outerHTML = window.UBY_ARTE({ ...el._arte, live: units }); }
      el._rotulo ??= el.getAttribute("aria-label") || "";
      const on = charging(list);
      el.setAttribute("aria-label", on.length ? `${el._rotulo} Carregando agora: ${on.map(p => [plugName(p, list), p.kw > 0 ? `${num1(p.kw)} kW` : ""].filter(Boolean).join(", ") || "sim").join("; ")}.` : el._rotulo);
    });
  }

  async function read() {
    if (live.busy || live.off) return;
    const sb = window.UBY_SUPABASE?.client?.();
    if (!sb) return;
    live.busy = true; live.tried = Date.now();
    try {
      const { data, error } = await sb.functions.invoke("uby-ao-vivo", { body: {} });
      if (error) {
        // Função ainda não publicada ou conta sem acesso: não insiste.
        if ([403, 404].includes(error.context?.status)) { live.off = true; return; }
        throw error;
      }
      if (!data?.ok) throw new Error(data?.error || "sem resposta");
      if (Object.values(data.sources).every(s => s.missing)) { live.off = true; return; }
      live.data = data; live.readAt = Date.now(); live.error = "";
    } catch (e) { live.error = e.message || "sem resposta"; }
    finally { live.busy = false; paint(); }
  }

  // Um relógio só: lê quando há desenho na tela, a aba está visível e já passou o intervalo.
  function tick() {
    if (live.off || document.hidden || !document.querySelector("[data-av]")) return;
    if (Date.now() - live.tried >= EVERY_MS) read();
  }
  setInterval(tick, 2000);
  document.addEventListener("visibilitychange", tick);
  // A tela redesenhada vem sem o ao vivo: preenche na hora com a última leitura.
  new MutationObserver(() => { const fresh = document.querySelectorAll("[data-av]:not([data-av-on])"); if (!fresh.length) return; fresh.forEach(el => el.setAttribute("data-av-on", "")); paint(); tick(); })
    .observe(document.getElementById("view"), { childList: true, subtree: true });

  window.UBY_AO_VIVO = Object.freeze({
    faixa: () => `<div data-av="faixa"></div>`,
    chip: (workId, station) => `<span ${ref("chip", workId, station)}></span>`,
    detalhe: (workId, station) => `<div class="av-det" ${ref("detalhe", workId, station)}></div>`,
    tip: el => linesHtml(points(el))
  });
})();
