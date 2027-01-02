/* Carregando agora — estado ao vivo dos carregadores (Spott e Raio) pela função uby-ao-vivo.
   Só consulta com a tela aberta e a aba visível; sem a função ou sem os segredos, o quadro não aparece. */
(function () {
  "use strict";
  const { fmt, esc } = UBY;
  const EVERY_MS = 30000, STALE_MS = 180000;
  const STATE = {
    carregando: ["on", "Carregando"], pausado: ["wait", "Recarga pausada"], finalizando: ["wait", "Terminou, ainda no cabo"],
    conectado: ["wait", "Carro conectado"], ocupado: ["wait", "Ocupado"], reservado: ["wait", "Reservado"], livre: ["free", "Livre"],
    offline: ["bad", "Sem sinal"], falha: ["bad", "Com falha"], indisponivel: ["bad", "Indisponível"], desconhecido: ["free", "Estado não informado"]
  };
  const live = { data: null, error: "", busy: false, off: false, tried: 0 };
  const norm = s => String(s || "").trim().toUpperCase();
  // Em AC o carro não informa a bateria ao carregador: o número da Spott é estimativa.
  const isAc = p => /\bAC$|RIO BEACH/i.test(p.station);

  const slot = (workId = "", station = "") => `<div class="av" data-av-work="${esc(workId)}" data-av-station="${esc(station)}" hidden></div>`;

  function elapsed(iso) {
    // Conta pelo relógio do servidor (data.at), não pelo do aparelho.
    const min = Math.floor((new Date(live.data.at) - new Date(iso)) / 60000);
    if (!iso || !Number.isFinite(min) || min < 0) return "";
    return min < 1 ? "começou agora" : min < 60 ? `há ${min} min` : `há ${Math.floor(min / 60)}h${String(min % 60).padStart(2, "0")}`;
  }
  const num1 = v => Number(v).toLocaleString("pt-BR", { maximumFractionDigits: 1 });

  function plugName(p, siblings) {
    if (p.charger) return `Carregador ${p.charger}`;
    return siblings > 1 ? `Conector ${p.plug}` : "Conector único";
  }
  function plugHtml(p, siblings) {
    const [cls, label] = STATE[p.state] || STATE.desconhecido;
    const charging = p.state === "carregando";
    const facts = [charging && p.kwh > 0 ? `${num1(p.kwh)} kWh` : "", charging || p.state === "pausado" ? elapsed(p.since) : "", charging ? p.app : ""].filter(Boolean);
    return `<li class="av-plug ${cls}">
      <span class="av-name">${esc(plugName(p, siblings))}</span>
      <strong>${charging && p.kw > 0 ? `${num1(p.kw)} kW` : esc(label)}</strong>
      ${facts.length ? `<small>${esc(facts.join(" · "))}</small>` : ""}
      ${p.battery ? `<span class="av-bat" title="${isAc(p) ? "Estimativa da Spott" : "Informado pelo carro"}"><i><b style="width:${p.battery}%"></b></i>bateria ${isAc(p) ? "±" : ""}${p.battery}%</span>` : ""}
    </li>`;
  }

  function html(points, one) {
    const d = live.data;
    // Leitura velha não pode passar por "agora".
    if (Date.now() - live.readAt > STALE_MS) return `<section class="section av-sec"><p class="kicker"><i class="av-dot"></i>Ao vivo</p><div class="note">Sem leitura nova há mais de 3 minutos. Tentando de novo sozinho.</div></section>`;
    const on = points.filter(p => p.state === "carregando");
    const kw = on.reduce((s, p) => s + (Number(p.kw) || 0), 0);
    const noSignal = points.filter(p => p.state === "offline").length;
    const groups = new Map();
    points.forEach(p => { const k = `${p.workId}|${norm(p.station)}`; (groups.get(k) || groups.set(k, []).get(k)).push(p); });
    // Quem está carregando vem primeiro.
    const list = [...groups.values()].sort((a, b) => b.some(p => p.state === "carregando") - a.some(p => p.state === "carregando"));
    const title = on.length ? `${on.length} de ${points.length} conectores carregando` : "Ninguém carregando agora";
    const down = Object.entries(d.sources || {}).filter(([, s]) => !s.ok && !s.missing);
    const time = new Date(d.at).toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit", second: "2-digit" });
    return `<section class="section av-sec">
      <div class="section-head"><div><p class="kicker"><i class="av-dot ${on.length ? "on" : ""}"></i>Ao vivo</p><h2>${title}</h2>
        <p>${[kw > 0 ? `${num1(kw)} kW entregues agora` : "", noSignal ? `${noSignal} sem sinal` : ""].filter(Boolean).join(" · ") || "Todos os conectores com sinal"}</p></div>
        <div class="meta">${live.error ? `<strong>Sem atualizar</strong><br>última leitura às ${time}` : `atualizado às ${time}`}</div></div>
      ${down.length ? `<div class="note av-note">${down.map(([n, s]) => `<strong>${esc(n)}:</strong> ${esc(s.error || "sem resposta agora.")}`).join("<br>")}</div>` : ""}
      <div class="av-grid ${one ? "one" : ""}">${list.map(g => `<article class="av-st ${g.some(p => p.state === "carregando") ? "on" : ""}">
        ${one ? "" : `<h3>${g[0].workId ? UBY.unitLink(g[0].workId, g[0].station, esc(UBY.shortStation(g[0].station))) : esc(g[0].station)}</h3>`}
        <ul>${g.map(p => plugHtml(p, g.length)).join("")}</ul></article>`).join("")}</div>
    </section>`;
  }

  function paint() {
    document.querySelectorAll(".av").forEach(el => {
      const { avWork, avStation } = el.dataset;
      const points = (live.data?.points || []).filter(p => !avStation || (p.workId === avWork && norm(p.station) === norm(avStation)));
      const sources = Object.values(live.data?.sources || {});
      const down = sources.some(s => !s.ok && !s.missing);
      const show = !live.off && live.data && (points.length || (!avStation && down));
      el.hidden = !show;
      const next = show ? html(points, !!avStation) : "";
      if (el._av !== next) { el._av = next; el.innerHTML = next; }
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

  // Um relógio só: lê quando há quadro na tela, a aba está visível e já passou o intervalo.
  function tick() {
    if (live.off || document.hidden || !document.querySelector(".av")) return;
    if (Date.now() - live.tried >= EVERY_MS) read();
  }
  setInterval(tick, 2000);
  document.addEventListener("visibilitychange", tick);
  // A tela redesenhada traz o quadro vazio: preenche na hora com a última leitura.
  new MutationObserver(() => { const el = document.querySelector(".av:not([data-av-on])"); if (!el) return; document.querySelectorAll(".av").forEach(x => x.setAttribute("data-av-on", "")); paint(); tick(); })
    .observe(document.getElementById("view"), { childList: true, subtree: true });

  window.UBY_AO_VIVO = Object.freeze({ slot });
})();
