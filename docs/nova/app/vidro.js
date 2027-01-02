/* UBY RECHARGE — comportamento do visual Liquid Glass (estilos em estilos/vidro.css).
   Números que correm, pílula do menu em cápsula e blocos da inicial na ordem de cada pessoa.
   Não faz conta nem grava no banco: a ordem dos blocos fica só neste aparelho. */
(function () {
  "use strict";
  const still = () => window.UBY_FX?.reduced?.();

  // ---------- números correm até o valor ----------
  // Mexe só no texto do nó (nodeValue), sem recriar elementos, e termina exatamente no texto que o motor escreveu.
  const SHAPE = /^(R\$\s?)?(-?[\d.]+)(,\d+)?(\s?(?:%|kWh|\/kW))?$/;
  function count(root) {
    if (still() || document.hidden) return;
    const jobs = [];
    root.querySelectorAll(".kpi .v, .mini .v, [data-count]").forEach(el => {
      const node = el.childNodes.length === 1 && el.firstChild.nodeType === 3 ? el.firstChild : null;
      if (!node || jobs.length > 40) return;
      const box = el.getBoundingClientRect();
      if (box.top > innerHeight || box.bottom < 0) return;
      const text = node.nodeValue, m = text.trim().match(SHAPE);
      if (!m) return;
      const dec = m[3] ? m[3].length - 1 : 0, end = Number(`${m[2].replace(/\./g, "")}${m[3] ? `.${m[3].slice(1)}` : ""}`);
      if (!Number.isFinite(end) || !end) return;
      const nf = new Intl.NumberFormat("pt-BR", { minimumFractionDigits: dec, maximumFractionDigits: dec });
      jobs.push({ node, text, write: k => `${m[1] || ""}${nf.format(end * k)}${m[4] || ""}` });
    });
    if (!jobs.length) return;
    const t0 = performance.now(), ms = 850;
    const step = t => {
      const k = Math.min(1, Math.max(0, (t - t0) / ms)), e = 1 - Math.pow(1 - k, 4);
      jobs.forEach(j => { j.node.nodeValue = k < 1 ? j.write(e) : j.text; });
      if (k < 1) requestAnimationFrame(step);
    };
    requestAnimationFrame(step);
    // Aba em segundo plano pausa a animação: garante o valor final mesmo assim.
    setTimeout(() => jobs.forEach(j => { j.node.nodeValue = j.text; }), ms + 400);
  }

  // Cada tela nova: gráficos e barras nascem uma vez (classe vd-nasce) e os números correm.
  const view = document.getElementById("view");
  let shown = "", timer = 0;
  function born() {
    const key = location.hash || "#/comando";
    if (key === shown || !view.firstElementChild || view.querySelector(":scope > .sk-wrap, :scope > .loading")) return;
    shown = key;
    if (still()) return;
    view.classList.add("vd-nasce");
    clearTimeout(timer); timer = setTimeout(() => view.classList.remove("vd-nasce"), 2200);
    count(view);
  }
  if (view) new MutationObserver(born).observe(view, { childList: true });

  // ---------- menu em cápsula: a pílula desliza até a aba atual ----------
  const bar = document.querySelector(".tabbar");
  if (bar) {
    const pill = document.createElement("span");
    pill.className = "tab-pill"; pill.setAttribute("aria-hidden", "true");
    bar.prepend(pill);
    const place = () => {
      const on = bar.querySelector(".on");
      if (!on || !on.offsetWidth) return;
      pill.style.width = `${on.offsetWidth}px`; pill.style.transform = `translateX(${on.offsetLeft}px)`;
    };
    new MutationObserver(place).observe(bar, { attributes: true, subtree: true, attributeFilter: ["class"] });
    window.addEventListener("resize", place);
    document.fonts?.ready?.then(place); place();
  }

  // ---------- blocos da inicial: ordem e visibilidade de cada pessoa ----------
  const KEY = "uby-inicial-blocos-v1";
  const read = () => { try { const v = JSON.parse(localStorage.getItem(KEY) || "{}"); return { order: Array.isArray(v.order) ? v.order : [], off: Array.isArray(v.off) ? v.off : [] }; } catch (_) { return { order: [], off: [] }; } };
  const save = v => { try { localStorage.setItem(KEY, JSON.stringify(v)); } catch (_) { UBY.toast("Não deu para guardar a ordem neste aparelho.", "warn"); } };
  const mods = root => [...root.querySelectorAll(":scope > [data-mod]")];
  function arrange(root) {
    const { order, off } = read(), all = mods(root);
    const rank = id => { const i = order.indexOf(id); return i < 0 ? 999 : i; };
    if (order.length) all.slice().sort((a, b) => rank(a.dataset.mod) - rank(b.dataset.mod)).forEach(el => root.appendChild(el));
    all.forEach(el => { el.hidden = off.includes(el.dataset.mod); });
  }
  function organize(root) {
    const back = document.activeElement, wrap = document.createElement("div");
    wrap.className = "uby-confirm";
    wrap.innerHTML = `<div class="uby-confirm-box vd-org" role="dialog" aria-modal="true" aria-labelledby="vdOrgT"><h2 id="vdOrgT">Organizar a inicial</h2><p>A ordem vale só neste aparelho. Nenhum dado é apagado.</p><ul></ul>
      <div class="uby-confirm-act"><button type="button" class="btn" data-reset>Voltar ao padrão</button><button type="button" class="btn primary" data-ok>Concluir</button></div></div>`;
    const list = wrap.querySelector("ul");
    const draw = focus => {
      const all = mods(root), { off } = read();
      list.innerHTML = all.map((el, i) => `<li><label><input type="checkbox" data-id="${el.dataset.mod}" ${off.includes(el.dataset.mod) ? "" : "checked"}><span>${UBY.esc(el.dataset.modNome)}</span></label>
        <button type="button" class="btn" data-up="${i}" ${i ? "" : "disabled"} aria-label="Subir ${UBY.esc(el.dataset.modNome)}">↑</button><button type="button" class="btn" data-down="${i}" ${i < all.length - 1 ? "" : "disabled"} aria-label="Descer ${UBY.esc(el.dataset.modNome)}">↓</button></li>`).join("");
      if (focus) list.querySelector(focus)?.focus();
    };
    const move = (i, d) => { const ids = mods(root).map(el => el.dataset.mod); [ids[i], ids[i + d]] = [ids[i + d], ids[i]]; save({ ...read(), order: ids }); arrange(root); draw(`[data-${d < 0 ? "up" : "down"}="${i + d}"]`); };
    list.onclick = e => { const b = e.target.closest("button"); if (!b) return; if (b.dataset.up) move(+b.dataset.up, -1); else if (b.dataset.down) move(+b.dataset.down, 1); };
    list.onchange = e => { const id = e.target.dataset.id, v = read(); save({ ...v, off: e.target.checked ? v.off.filter(x => x !== id) : [...v.off, id] }); arrange(root); };
    const close = () => { document.removeEventListener("keydown", key, true); window.removeEventListener("hashchange", close); wrap.remove(); back?.focus?.({ preventScroll: true }); };
    const key = e => {
      if (e.key === "Escape") { e.preventDefault(); close(); return; }
      if (e.key !== "Tab") return;
      const f = [...wrap.querySelectorAll("button:not(:disabled), input")], a = f[0], z = f.at(-1);
      if (e.shiftKey && document.activeElement === a) { e.preventDefault(); z.focus(); } else if (!e.shiftKey && document.activeElement === z) { e.preventDefault(); a.focus(); }
    };
    wrap.querySelector("[data-ok]").onclick = close;
    wrap.querySelector("[data-reset]").onclick = () => { try { localStorage.removeItem(KEY); } catch (_) {} close(); UBY.rerender?.(); };
    wrap.onclick = e => { if (e.target === wrap) close(); };
    document.addEventListener("keydown", key, true); window.addEventListener("hashchange", close);
    document.body.appendChild(wrap); draw(); wrap.querySelector("[data-ok]").focus();
  }
  window.UBY_VIDRO = Object.freeze({ count, arrange, organize });
})();
