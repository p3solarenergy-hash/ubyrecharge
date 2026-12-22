/* Mapa de implantação — pontos da tela original, situação da obra vinculada e desempenho de quem já opera. */
(function () {
  "use strict";
  const { fmt, esc } = UBY;
  const MAP_KEY = "uby-mapa-implantacao-v1";
  const STATUS_OVERRIDES = { malassise: "Concluida" };
  const ROUNDS = ["1ª Rodada", "1ª e 2ª Rodadas", "2ª Rodada", "Próximas Rodadas", "Frente de expansão"];
  let points = null, leafletReady = null, selectedId = "", error = null, mapOff = "", lastHash = "", liveMap = null;

  // Pontos do mapa (antes lidos de dentro da página antiga; agora dado próprio da plataforma).
  async function loadPoints() {
    const res = await fetch("app/data/mapa-pontos.json?v=1", { cache: "no-store" });
    if (!res.ok) throw new Error("Lista de pontos do mapa não encontrada.");
    return res.json();
  }

  // Vínculo ponto ↔ obra (antes só no mapa original): grava o local do mapa na própria obra
  // (project.mapLocation) pela edição de obras; tirar o vínculo apaga esse local da obra anterior.
  const bind = { busy: false, msg: "", bad: false };
  async function saveBinding(target, point, workId, works) {
    const prev = links(works)[point.id];
    bind.busy = true; bind.msg = "Gravando o vínculo…"; bind.bad = false; draw(target, works);
    try {
      await window.UBY_SUPABASE.comGravacao("obras", async () => {
        const api = window.UBY_OBRAS_API;
        if (prev && String(prev.id) !== String(workId)) await api.editObra(prev.id, [{ set: ["project", "mapLocation"], value: null }], { title: "Vínculo do mapa removido", detail: point.name });
        if (workId) await api.editObra(workId, [{ set: ["project", "mapLocation"], value: { pointId: point.id, name: point.name, lat: point.lat, lon: point.lon, linkedAt: new Date().toISOString() } }], { title: "Vinculada ao ponto do mapa", detail: point.name });
      });
      let local = {}; try { local = JSON.parse(localStorage.getItem(MAP_KEY) || "{}"); } catch (_) {}
      if (workId) local[point.id] = workId; else delete local[point.id];
      try { localStorage.setItem(MAP_KEY, JSON.stringify(local)); } catch (_) {}
      bind.msg = workId ? "Vínculo gravado." : "Vínculo removido.";
      const r = await UBY.obras(true);
      bind.busy = false;
      draw(target, r.data.works);
      return;
    } catch (err) { bind.msg = `Não gravou: ${err.message}`; bind.bad = true; }
    bind.busy = false;
    draw(target, works);
  }

  function loadLeaflet() {
    if (window.L) return Promise.resolve();
    if (leafletReady) return leafletReady;
    leafletReady = new Promise((resolve, reject) => {
      const css = document.createElement("link"); css.rel = "stylesheet"; css.href = "https://unpkg.com/leaflet@1.9.4/dist/leaflet.css"; document.head.appendChild(css);
      const js = document.createElement("script"); js.src = "https://unpkg.com/leaflet@1.9.4/dist/leaflet.js"; js.onload = resolve; js.onerror = () => reject(new Error("Não foi possível carregar o mapa (Leaflet).")); document.head.appendChild(js);
    });
    return leafletReady;
  }

  const workStatus = w => STATUS_OVERRIDES[w?.id] || w?.status || "Prospecção / Estudo";
  const isDone = w => /conclu|operac[aã]o|ativo/i.test(workStatus(w));
  // Cores dos pontos pelas variáveis do tema (claro e night), com a cor antiga de reserva.
  const cssVar = (name, fallback) => getComputedStyle(document.documentElement).getPropertyValue(name).trim() || fallback;
  const palette = () => ({ done: cssVar("--uby-green", "#187457"), doing: cssVar("--uby-blue", "#3d6f8e"), r1: cssVar("--uby-forest", "#173c30"), r12: cssVar("--uby-purple", "#77637d"),
    next: cssVar("--uby-amber", "#b98527"), front: cssVar("--uby-muted", "#8a9690"), ring: cssVar("--uby-surface", "#fff"), sel: cssVar("--uby-citrus", "#c6d449") });
  const colorFor = (p, w, c) => w ? (isDone(w) ? c.done : c.doing) : ({ "1ª e 2ª Rodadas": c.r12, "2ª Rodada": c.r12, "Próximas Rodadas": c.next, "Frente de expansão": c.front, "1ª Rodada": c.r1 }[p.round] || c.doing);
  const etapa = v => String(v || "").replace(/Concluida/g, "Concluída");

  function links(works) {
    let local = {};
    try { local = JSON.parse(localStorage.getItem(MAP_KEY) || "{}"); } catch (_) {}
    const byPoint = {};
    works.forEach(w => { if (w.mapLocation?.pointId) byPoint[w.mapLocation.pointId] = w; });
    Object.entries(local).forEach(([pointId, workId]) => { if (!byPoint[pointId]) { const w = works.find(x => String(x.id) === String(workId)); if (w) byPoint[pointId] = w; } });
    return byPoint;
  }

  // Ponto mais provável de uma obra que ainda não tem vínculo (pelo nome), só como sugestão.
  const suggestWork = (p, works) => UBY.obrasLinks?.workOfName(p.name, works) || null;

  function render(target, params = []) {
    if (!points && !error) {
      target.innerHTML = `<div class="loading"><div class="spinner"></div><h2>Montando o mapa</h2></div>`;
      // Sem a biblioteca do mapa (sem internet para ela) a tela continua: lista, vínculos e atalhos funcionam.
      Promise.all([loadPoints(), loadLeaflet().catch(err => { mapOff = err.message; leafletReady = null; }), UBY.obras()]).then(([p]) => { points = p; }).catch(err => { error = err.message; })
        .finally(() => { if (location.hash.startsWith("#/mapa") && !location.hash.startsWith("#/mapa-")) render(target, params); });
      return;
    }
    if (error) { target.innerHTML = `<div class="loading"><h2>Não foi possível montar o mapa</h2><p>${esc(error)}</p><button class="btn" onclick="location.reload()">Tentar de novo</button></div>`; return; }
    UBY.obras().then(({ data }) => {
      // Atalhos: #/mapa/<ponto> abre o ponto; #/mapa/obra/<obra> abre o ponto vinculado (ou o mais provável) daquela obra.
      if (location.hash !== lastHash) {
        lastHash = location.hash;
        if (params[0] === "obra" && params[1]) {
          const byPoint = links(data.works);
          const hit = points.find(p => String(byPoint[p.id]?.id) === String(params[1])) || points.find(p => !byPoint[p.id] && String(suggestWork(p, data.works)?.id) === String(params[1]));
          if (hit) selectedId = hit.id;
        } else if (params[0] && points.some(p => p.id === params[0])) selectedId = params[0];
      }
      draw(target, data.works);
    });
  }

  function draw(target, works) {
    const byPoint = links(works);
    const month = UBY.state.months.at(-1) || "";
    const stations = UBY.state.api && UBY.state.status ? UBY.data("stations", month) : [];
    const monthName = UBY.state.api && month ? UBY.state.api.monthName(month) : "";
    const perf = w => { const rows = stations.filter(s => String(s.workId) === String(w.id) && s.sessions); return rows.length ? { revenue: rows.reduce((a, s) => a + s.revenue, 0), occupancy: rows[0].occupancy } : null; };
    const linked = points.filter(p => byPoint[p.id]);
    const done = linked.filter(p => isDone(byPoint[p.id]));
    const sel = points.find(p => p.id === selectedId);
    const selWork = sel ? byPoint[sel.id] : null;
    const selPerf = selWork ? perf(selWork) : null;
    const c = palette();
    const stationsOf = w => stations.filter(s => String(s.workId) === String(w.id) && s.sessions);
    const selSuggest = sel && !selWork ? suggestWork(sel, works) : null;
    const selSts = selWork ? stationsOf(selWork) : [];
    const noLink = points.length - linked.length;

    target.innerHTML = `
      <div class="hero"><div><p class="eyebrow">Gestão de obras</p><h1>Mapa de implantação</h1>
        <p class="lead">Rodadas de implantação, próximas áreas e frentes de expansão, com a situação da obra vinculada e o desempenho de quem já opera.</p></div>
        <div class="callout"><strong>${points.length} pontos · ${linked.length} vinculados a obras · ${done.length} em operação</strong><small>Clique num ponto para ver a obra, o carregador e vincular ou trocar o vínculo.${noLink ? ` ${noLink} ponto(s) ainda sem obra vinculada.` : ""}</small></div></div>
      <div class="split" style="grid-template-columns:minmax(0,1.6fr) minmax(280px,.8fr);margin-bottom:18px">
        <section class="section" style="padding:0;overflow:hidden;margin:0"><div id="ubyMap" style="height:620px">${window.L ? "" : `<div class="map-off"><div><strong>O desenho do mapa não carregou</strong><br>${esc(mapOff || "Confira a internet.")} A lista de pontos abaixo funciona normalmente.</div></div>`}</div></section>
        <section class="section" style="margin:0">
          ${sel ? `<p class="kicker">${esc(sel.round)}</p><h2>${esc(sel.name)}</h2><p style="margin:4px 0 10px;font-size:11.5px">${esc(sel.note)}</p>
            ${selWork ? `<div class="list"><div class="list-row ob-row"><span>Obra vinculada</span><strong>${UBY.obraLink(selWork.id, esc(selWork.nome))}</strong></div>
              <div class="list-row ob-row"><span>Situação</span><span class="badge ${isDone(selWork) ? "ok" : "warn"}">${esc(isDone(selWork) ? "Concluída" : etapa(workStatus(selWork)))}</span></div>
              ${!isDone(selWork) ? `<div class="list-row ob-row"><span>Avanço</span><strong>${selWork.pct}%</strong></div><div class="list-row ob-row"><span>Pendências críticas</span><strong>${selWork.crit}</strong></div>` : ""}
              ${selPerf ? `<div class="list-row ob-row"><span>Faturamento ${esc(monthName)}</span><strong>${fmt.brl(selPerf.revenue)}</strong></div><div class="list-row ob-row"><span>Ocupação</span><strong>${fmt.pct1(selPerf.occupancy)}</strong></div>` : ""}</div>
              <div style="display:flex;flex-wrap:wrap;gap:6px;margin:10px 0 0"><a class="btn link-btn" href="${UBY.obraHref(selWork.id)}">Abrir obra →</a>
                ${selSts.map(st => `<a class="btn link-btn" href="${UBY.unitHref(selWork.id, st.station)}" title="Abrir o carregador em operação">⚡ ${esc(UBY.shortStation(st.station))} →</a><a class="btn link-btn" href="${UBY.stationHref(selWork.id, st.station)}" title="Centro de custos deste carregador">Financeiro →</a>`).join("")}
                ${isDone(selWork) ? "" : `<a class="btn link-btn" href="#/engenharia/${encodeURIComponent(selWork.id)}">Concessionária →</a>`}</div>`
            : `<div class="note">Ainda sem obra vinculada.${selSuggest ? ` Pelo nome, parece ser a obra <strong>${UBY.obraLink(selSuggest.id, esc(selSuggest.nome))}</strong>: ela já vem escolhida abaixo; confira e grave o vínculo.` : ""}</div>`}
            <div style="margin-top:12px"><label class="imp-field"><span class="k">${selWork ? "Trocar ou remover o vínculo" : "Vincular a uma obra"}</span>
              <select class="select" id="mapBindWork" ${bind.busy ? "disabled" : ""}><option value="">Sem vínculo por enquanto</option>${works.slice().sort((a, b) => a.nome.localeCompare(b.nome)).map(w => `<option value="${esc(w.id)}" ${String((selWork || selSuggest)?.id) === String(w.id) ? "selected" : ""}>${esc(w.nome)} — ${esc(etapa(workStatus(w)))}</option>`).join("")}</select></label>
              <button class="btn primary" id="mapBindSave" style="margin-top:6px" ${bind.busy ? "disabled" : ""}>Gravar vínculo</button>
              ${bind.msg ? `<small style="display:block;margin-top:6px;color:${bind.bad ? "var(--uby-red)" : "var(--uby-muted)"}">${esc(bind.msg)}</small>` : ""}
              <small style="display:block;margin-top:6px;color:var(--uby-muted)">Obra nova para este ponto: crie em <a href="#/obras">Obras</a> (“Nova obra”) e depois vincule aqui.</small></div>
            <p style="margin:10px 0 0"><a href="#" id="mapClear" style="font-size:11px">ver legenda</a></p>`
          : `<p class="kicker">Legenda</p><h2>Clique num ponto</h2>
            <div class="list" style="margin-top:10px">${[[c.done, "Obra vinculada e em operação", linked.filter(p => isDone(byPoint[p.id])).length], [c.doing, "Obra vinculada em andamento", linked.filter(p => !isDone(byPoint[p.id])).length], ...[["1ª Rodada", c.r1, "1ª Rodada"], ["2ª Rodada", c.r12, "2ª Rodada (e 1ª e 2ª)"], ["Próximas Rodadas", c.next, "Próximas Rodadas"], ["Frente de expansão", c.front, "Frente de expansão (local a definir)"]].map(([r, col, l]) => [col, `${l} · sem obra`, points.filter(p => (p.round === r || (r === "2ª Rodada" && p.round === "1ª e 2ª Rodadas")) && !byPoint[p.id]).length])].map(([col, l, n]) => `<div class="list-row ob-row"><span style="display:flex;align-items:center;gap:8px"><i class="map-dot" style="background:${col}"></i>${l}</span><strong>${n}</strong></div>`).join("")}</div>
            <p class="source-line" style="margin-top:10px">Os pontos são as áreas planejadas; a obra aparece quando o ponto é vinculado a ela.</p>`}
        </section>
      </div>
      <section class="section"><div class="section-head"><div><p class="kicker">Por rodada</p><h2>Pontos e obras</h2></div></div>
        <div class="table-wrap"><table><thead><tr><th>Ponto</th><th>Rodada</th><th>Local</th><th>Obra vinculada</th><th>Situação</th><th class="num">Avanço</th><th class="num">Faturamento ${esc(monthName)}</th></tr></thead>
          <tbody>${ROUNDS.flatMap(r => points.filter(p => p.round === r)).concat(points.filter(p => !ROUNDS.includes(p.round))).map(p => { const w = byPoint[p.id]; const pf = w ? perf(w) : null; return `<tr class="clickable" data-point="${esc(p.id)}">
            <td><strong>${esc(p.name)}</strong></td><td>${esc(p.round)}</td><td style="white-space:normal"><small style="color:var(--uby-muted)">${esc(p.note)}</small></td>
            <td>${w ? UBY.obraLink(w.id, esc(w.nome)) : (sg => sg ? `<small style="color:var(--uby-muted)">provável: ${UBY.obraLink(sg.id, esc(sg.nome))}</small>` : "—")(suggestWork(p, works))}</td><td>${w ? `<span class="badge ${isDone(w) ? "ok" : "warn"}">${esc(isDone(w) ? "Concluída" : etapa(workStatus(w)))}</span>` : '<span class="badge neutral">sem vínculo</span>'}</td>
            <td class="num">${w ? (isDone(w) ? "100%" : `${w.pct}%`) : "—"}</td><td class="num">${pf ? (st => st ? UBY.unitLink(w.id, st.station, fmt.brl(pf.revenue)) : fmt.brl(pf.revenue))(stationsOf(w)[0]) : "—"}</td></tr>`; }).join("")}</tbody></table></div>
      </section>`;

    target.querySelectorAll("tr[data-point]").forEach(tr => tr.onclick = ev => { if (ev.target.closest("a")) return; selectedId = tr.dataset.point; draw(target, works); window.UBY_SCROLL_KEEP?.reset(); window.scrollTo({ top: 0, behavior: "smooth" }); });
    const clr = target.querySelector("#mapClear"); if (clr) clr.onclick = e => { e.preventDefault(); selectedId = ""; bind.msg = ""; draw(target, works); };
    const bs = target.querySelector("#mapBindSave");
    if (bs && sel) bs.onclick = async () => {
      const workId = target.querySelector("#mapBindWork").value;
      const nome = works.find(w => String(w.id) === String(workId))?.nome;
      if (!await UBY.confirm(workId ? { title: "Vincular este ponto?", text: `"${sel.name}" fica ligado à obra "${nome}".`, ok: "Vincular" } : { title: "Remover o vínculo?", text: `O ponto "${sel.name}" fica sem obra.`, ok: "Remover", danger: true })) return;
      saveBinding(target, sel, workId, works);
    };
    if (liveMap) { try { liveMap.remove(); } catch (_) {} liveMap = null; }
    if (!window.L) return;
    const map = liveMap = L.map(target.querySelector("#ubyMap"), { zoomControl: true });
    L.tileLayer("https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png", { maxZoom: 19, attribution: "&copy; OpenStreetMap" }).addTo(map);
    points.forEach(p => {
      const w = byPoint[p.id];
      const isSel = p.id === selectedId;
      const m = L.circleMarker([p.lat, p.lon], { radius: isSel ? 12 : p.round === "Frente de expansão" ? 11 : 8, color: isSel ? c.sel : c.ring, weight: isSel ? 4 : 2,
        fillColor: colorFor(p, w, c), fillOpacity: p.round === "Frente de expansão" && !w ? .45 : 1, dashArray: p.round === "Frente de expansão" && !w ? "5,4" : null }).addTo(map);
      m.bindTooltip(p.name, { direction: "top" });
      m.on("click", () => { selectedId = p.id; draw(target, works); });
    });
    if (sel) map.setView([sel.lat, sel.lon], 12); else map.fitBounds(points.map(p => [p.lat, p.lon]), { padding: [30, 30] });
  }

  UBY.register("mapa", { render });
})();
