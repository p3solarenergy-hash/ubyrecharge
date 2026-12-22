/* Seguros e garantias — lista, cadastro, detalhe, renovação e encerramento (UBY e P3).
   Regras (situação, empresas, validação, prazo) vêm de UBY_SEGUROS_REGRAS; leitura de UBY_SEGUROS;
   gravação só por UBY_SUPABASE.comGravacao("seguros", …), liberada na rota #/seguros…. */
(function () {
  "use strict";
  const R = () => window.UBY_SEGUROS_REGRAS;
  const S = () => window.UBY_SEGUROS;
  const SB = () => window.UBY_SUPABASE;
  const FECHADAS = ["renovado", "encerrado", "expirada"];
  const TIPOS = [["seguro", "Seguro"], ["garantia_equipamento", "Garantia de equipamento"], ["garantia_servico", "Garantia de serviço"]];
  const TIPO_NOME = Object.fromEntries(TIPOS);
  const SIT = { vencido: ["bad", "Vencido"], ate7: ["bad", "Até 7 dias"], ate30: ["warn", "Até 30 dias"], ate90: ["info", "Até 90 dias"],
    vigente: ["ok", "Vigente"], expirada: ["neutral", "Expirada"], renovado: ["neutral", "Renovado"], encerrado: ["neutral", "Encerrado"] };
  const ui = { tipo: "", fechados: false };
  const esc = s => window.UBY.esc(s);
  const enc = s => encodeURIComponent(String(s == null ? "" : s));
  const dia = iso => (/^\d{4}-\d{2}-\d{2}/.test(iso || "") ? `${iso.slice(8, 10)}/${iso.slice(5, 7)}/${iso.slice(0, 4)}` : "—");

  // ---------- regras da tela (testáveis em Node) ----------
  function filtrar(itens, empresa, opc, hoje) {
    const r = R(), o = opc || {}, emp = String(empresa || "todas").toUpperCase();
    return r.ordenar((itens || []).filter(i => (emp === "TODAS" || r.empresas(i).includes(emp))
      && (!o.tipo || i.tipo === o.tipo)
      && (o.mostrarFechados || !FECHADAS.includes(r.situacao(i, hoje)))));
  }
  function kpis(itens, hoje) {
    const k = { vencido: 0, ate7: 0, ate30: 0, ate90: 0, vigente: 0 };
    (itens || []).forEach(i => { const s = R().situacao(i, hoje); if (s in k) k[s]++; });
    return k;
  }
  // Só o cadastro novo não depende da lista: nele nunca se re-renderiza (apagaria o que está sendo digitado).
  const esperaLista = acao => acao !== "novo";
  // Rerender global do shell (nuvem, histórico, tema) não pode apagar formulário aberto: na mesma rota, mantém.
  const ACOES_FORM = ["novo", "editar", "renovar"];
  const manterForm = (acao, hashAtual, rotaNoDom) => ACOES_FORM.includes(acao) && !!rotaNoDom && rotaNoDom === hashAtual;
  window.UBY_SEGUROS_VIEW = { filtrar, kpis, esperaLista, manterForm, aviso: (tipo, coberto) => aviso(tipo, coberto) };

  // ---------- apoio ----------
  function estacoes() {
    let l = [];
    try { l = window.UBY.data("financeStations") || []; } catch (_) {}
    const obras = new Map();
    l.forEach(s => {
      const w = String(s.workId);
      if (!obras.has(w)) obras.set(w, { workId: w, nome: s.workName || `Obra ${w}`, estacoes: [] });
      if (s.station && !obras.get(w).estacoes.includes(s.station)) obras.get(w).estacoes.push(s.station);
    });
    return obras;
  }
  const prazo = (item, h) => { const d = R().diasAte(item.vence, h); return d < 0 ? `venceu há ${-d} dia${d === -1 ? "" : "s"}` : d === 0 ? "vence hoje" : `em ${d} dia${d === 1 ? "" : "s"}`; };
  const badge = s => `<span class="badge ${SIT[s][0]}">${SIT[s][1]}</span>`;
  const garanteTxt = i => `${esc(i.garante)}${i.garante_p3 && String(i.garante).trim() !== "P3" ? " (P3)" : ""}`;
  const quem = i => `${garanteTxt(i)} → ${esc(i.coberto === "cliente" ? `cliente ${i.cliente || ""}`.trim() : i.coberto)}`;
  function onde(i, obras) {
    const p = [];
    if (i.toda_rede) p.push(`toda a rede ${i.coberto === "cliente" ? "" : i.coberto}`.trim());
    (i.locais || []).forEach(l => {
      const o = obras.get(String(l.work_id)), nome = o ? o.nome : `Obra ${l.work_id}`;
      p.push(l.station ? `${nome} · ${l.station}` : `${nome} · obra inteira`);
    });
    return p.length ? p.map(esc).join("<br>") : "—";
  }
  const aviso = (tipo, coberto) => coberto === "cliente"
    ? `${tipo === "seguro" ? "Seguro de cliente" : "Garantia dada a cliente"}: não gera aviso no celular nem na Central de avisos.`
    : tipo === "seguro"
    ? "Avisa a equipe no celular quando faltarem 30 e 7 dias, no dia do vencimento e toda segunda-feira enquanto estiver vencido sem renovar."
    : "Avisa a equipe no celular quando faltarem 30 dias. Depois de vencida, a garantia expira sozinha.";
  const voltar = `<p style="margin:0 0 10px"><a href="#/seguros">← Seguros e garantias</a></p>`;
  const msgErro = e => (e && e.message) || String(e);
  const avisoLeitura = () => `<div class="note">${esc(S().erro ? S().erro() : "")}</div>`;
  const novoDe = id => (S().lista() || []).find(i => String(i.id) === String(id));
  const campo = (rot, html) => `<label style="display:flex;flex-direction:column;gap:5px;font-size:12px;font-weight:700;color:var(--uby-muted)">${rot}${html}</label>`;
  const GRID = `display:grid;grid-template-columns:repeat(auto-fit,minmax(230px,1fr));gap:12px`;
  const IN = `class="select" style="width:100%;height:auto;min-height:34px;padding:6px 10px;font-weight:400"`;

  // ---------- lista ----------
  function lista(target, empresa) {
    const itens = S().lista(), h = R().hojeSP(), r = R();
    const base = filtrar(itens, empresa, { tipo: ui.tipo, mostrarFechados: ui.fechados }, h);
    const k = kpis(base, h), obras = estacoes();
    const abas = [["todas", "Todas", "#/seguros"], ["uby", "UBY", "#/seguros/uby"], ["p3", "P3", "#/seguros/p3"]];
    const acao = i => { const s = r.situacao(i, h); return i.tipo === "seguro" && ["vencido", "ate7", "ate30"].includes(s) ? ["Renovar", "renovar"] : ["Abrir", "item"]; };
    target.innerHTML = `
      <div class="hero"><div><p class="eyebrow">UBY e P3 · vencimentos</p><h1>Seguros e garantias</h1>
        <p class="lead">Seguros e garantias da UBY, da P3 e as que a P3 dá a clientes, pelo vencimento mais próximo. A equipe é avisada no celular antes de vencer.</p></div>
        <div class="callout"><a class="btn" href="#/seguros/novo">+ Novo</a></div></div>
      <section class="section">
        ${itens === null ? `<div class="note">Carregando seguros e garantias…</div>` : S().erro && S().erro() ? avisoLeitura() : `
        <div class="grid g5">
          ${UBY.kpi("Vencidos", String(k.vencido), "seguro sem renovar", "", k.vencido ? "bad" : "")}
          ${UBY.kpi("Até 7 dias", String(k.ate7), "", "", k.ate7 ? "bad" : "")}
          ${UBY.kpi("Até 30 dias", String(k.ate30), "", "", k.ate30 ? "warn" : "")}
          ${UBY.kpi("Até 90 dias", String(k.ate90))}
          ${UBY.kpi("Vigentes", String(k.vigente), "mais de 90 dias")}
        </div>
        <div class="toolbar" style="margin-top:12px"><span>Empresa:</span>
          ${abas.map(([id, nome, href]) => `<a class="btn ${id === empresa ? "lead" : ""}" href="${href}" ${id === empresa ? 'aria-current="true"' : ""}>${nome}</a>`).join("")}
          <select class="select" id="sgFTipo"><option value="">Todos os tipos</option>${TIPOS.map(([v, n]) => `<option value="${v}" ${ui.tipo === v ? "selected" : ""}>${n}</option>`).join("")}</select>
          <label><input type="checkbox" id="sgFFech" ${ui.fechados ? "checked" : ""}> mostrar renovados, encerrados e expirados</label></div>
        ${base.length ? `<div class="table-wrap"><table><thead><tr><th>Situação</th><th>Item</th><th>Quem garante → coberto</th><th>Onde vale</th><th>Vence</th><th></th></tr></thead><tbody>
          ${base.map(i => { const [txt, rota] = acao(i), s = r.situacao(i, h); return `<tr>
            <td>${badge(s)}</td>
            <td><a href="#/seguros/item/${enc(i.id)}"><strong>${esc(i.descricao)}</strong></a><small style="display:block">${esc(TIPO_NOME[i.tipo] || i.tipo)}</small></td>
            <td>${quem(i)}</td><td>${onde(i, obras)}</td>
            <td><strong>${dia(i.vence)}</strong><small style="display:block">${esc(prazo(i, h))}</small></td>
            <td><a class="btn" href="#/seguros/${rota}/${enc(i.id)}">${txt}</a></td></tr>`; }).join("")}</tbody></table></div>`
          : `<div class="note">Nada para mostrar com estes filtros. <a href="#/seguros/novo">Cadastrar o primeiro →</a></div>`}`}
      </section>`;
    const t = target.querySelector("#sgFTipo"), f = target.querySelector("#sgFFech");
    if (t) t.onchange = () => { ui.tipo = t.value; lista(target, empresa); };
    if (f) f.onchange = () => { ui.fechados = f.checked; lista(target, empresa); };
  }

  // ---------- formulário (cadastro e edição) ----------
  function localCheckboxes(item) {
    const obras = estacoes(), marcado = new Set((item.locais || []).map(l => `${l.work_id}|${l.station || ""}`));
    (item.locais || []).forEach(l => { // local salvo que não está mais na lista continua aparecendo
      const w = String(l.work_id);
      if (!obras.has(w)) obras.set(w, { workId: w, nome: `Obra ${w}`, estacoes: [] });
      if (l.station && !obras.get(w).estacoes.includes(l.station)) obras.get(w).estacoes.push(l.station);
    });
    const cb = (w, st, rot, bold) => `<label style="display:flex;gap:7px;align-items:center;font-weight:${bold ? 700 : 400};font-size:13px;color:var(--uby-forest)"><input type="checkbox" data-loc data-w="${esc(w)}" data-s="${esc(st)}" ${marcado.has(`${w}|${st}`) ? "checked" : ""}> ${esc(rot)}</label>`;
    return [...obras.values()].map(o => `<div style="margin:4px 0 8px">${cb(o.workId, "", `${o.nome} · obra inteira`, true)}
      <div style="margin-left:22px">${o.estacoes.map(e => cb(o.workId, e, e, false)).join("")}</div></div>`).join("")
      || `<small>Sem carregadores carregados agora; marque "toda a rede" ou volte quando a lista chegar.</small>`;
  }
  function formItem(target, item, titulo) {
    const novo = !item.id;
    target.innerHTML = `${voltar}
      <div class="hero"><div><p class="eyebrow">Seguros e garantias</p><h1>${esc(titulo)}</h1></div></div>
      <section class="section" data-rota="${esc(location.hash)}"><form id="sgForm" novalidate>
        <div style="${GRID}">
          ${campo("Tipo", `<select ${IN} id="sgTipo">${TIPOS.map(([v, n]) => `<option value="${v}" ${item.tipo === v ? "selected" : ""}>${n}</option>`).join("")}</select>`)}
          ${campo("Descrição", `<input ${IN} id="sgDesc" value="${esc(item.descricao)}">`)}
          ${campo("Quem garante", `<input ${IN} id="sgGarante" value="${esc(item.garante)}" placeholder="seguradora, fabricante ou prestador">`)}
          ${campo("&nbsp;", `<label style="display:flex;gap:7px;align-items:center;min-height:34px;font-weight:400"><input type="checkbox" id="sgP3" ${item.garante_p3 ? "checked" : ""}> quem garante é a P3</label>`)}
          ${campo("Quem está coberto", `<select ${IN} id="sgCob">${[["UBY", "UBY"], ["P3", "P3"], ["cliente", "Cliente"]].map(([v, n]) => `<option value="${v}" ${item.coberto === v ? "selected" : ""}>${n}</option>`).join("")}</select>`)}
          <div id="sgClienteBox">${campo("Nome do cliente", `<input ${IN} id="sgCliente" value="${esc(item.cliente)}">`)}</div>
        </div>
        <fieldset style="margin:14px 0;border:1px solid var(--uby-line);border-radius:10px;padding:10px 12px"><legend style="font-size:12px;font-weight:700;color:var(--uby-muted)">Onde vale</legend>
          <label style="display:flex;gap:7px;align-items:center;font-weight:700;font-size:13px"><input type="checkbox" id="sgRede" ${item.toda_rede ? "checked" : ""}> toda a rede de quem está coberto</label>
          <div id="sgLocais" style="max-height:260px;overflow:auto;margin-top:8px">${localCheckboxes(item)}</div></fieldset>
        <div style="${GRID}">
          ${campo("Início", `<input ${IN} type="date" id="sgIni" value="${esc(item.inicio)}">`)}
          ${campo("Prazo em meses", `<input ${IN} type="number" min="1" max="240" id="sgMeses" placeholder="ex.: 12">`)}
          ${campo("Vencimento", `<input ${IN} type="date" id="sgVence" value="${esc(item.vence)}">`)}
          ${campo("Nº da apólice ou termo", `<input ${IN} id="sgNum" value="${esc(item.numero)}">`)}
          ${campo("Cobertura", `<input ${IN} id="sgCobertura" value="${esc(item.cobertura)}">`)}
          ${campo("Responsável na UBY/P3", `<input ${IN} id="sgResp" value="${esc(item.responsavel)}">`)}
          ${campo("Contato para acionar", `<input ${IN} id="sgContato" value="${esc(item.contato)}" placeholder="telefone, e-mail ou corretor">`)}
          ${campo(`Documento (PDF, JPG ou PNG, até 10 MB)${item.documento_nome ? ` · atual: ${esc(item.documento_nome)}` : ""}`, `<input ${IN} type="file" id="sgDoc" accept=".pdf,.jpg,.jpeg,.png,application/pdf,image/jpeg,image/png">`)}
        </div>
        <div style="margin-top:12px">${campo("Observação", `<textarea ${IN} id="sgObs" rows="3">${esc(item.observacao)}</textarea>`)}</div>
        <div class="note" id="sgAviso" style="margin-top:12px"></div>
        <div id="sgErros" class="note" role="alert" style="margin-top:12px;display:none"></div>
        <p style="margin-top:14px"><button class="btn lead" type="submit" id="sgSalvar">${novo ? "Cadastrar" : "Salvar"}</button> <a class="btn" href="${novo ? "#/seguros" : `#/seguros/item/${enc(item.id)}`}">Cancelar</a></p>
      </form></section>`;
    const q = id => target.querySelector(id);
    const atualizar = () => {
      q("#sgClienteBox").style.display = q("#sgCob").value === "cliente" ? "" : "none";
      q("#sgAviso").innerHTML = `<strong>Avisos deste item:</strong> ${esc(aviso(q("#sgTipo").value, q("#sgCob").value))}`;
    };
    const prazoMeses = () => { const i = q("#sgIni").value, m = Number(q("#sgMeses").value); if (i && m > 0) q("#sgVence").value = R().venceComPrazo(i, m); };
    q("#sgTipo").onchange = atualizar; q("#sgCob").onchange = atualizar;
    q("#sgMeses").oninput = prazoMeses; q("#sgIni").onchange = prazoMeses;
    atualizar();
    q("#sgForm").onsubmit = ev => { ev.preventDefault(); salvar(target, item, q); };
  }
  function lerForm(q, id) {
    const v = s => q(s).value.trim(), opt = s => v(s) || null;
    const cob = q("#sgCob").value;
    const p3 = q("#sgP3").checked;
    const row = {
      tipo: q("#sgTipo").value, descricao: v("#sgDesc"), garante: v("#sgGarante") || (p3 ? "P3" : ""), garante_p3: q("#sgP3").checked,
      coberto: cob, cliente: cob === "cliente" ? v("#sgCliente") : null, toda_rede: q("#sgRede").checked,
      locais: [...document.querySelectorAll("#sgLocais [data-loc]:checked")].map(c => ({ work_id: String(c.dataset.w), station: c.dataset.s || "" })),
      contato: opt("#sgContato"), numero: opt("#sgNum"), inicio: q("#sgIni").value, vence: q("#sgVence").value,
      cobertura: opt("#sgCobertura"), responsavel: opt("#sgResp"), observacao: opt("#sgObs")
    };
    if (id) row.id = id;
    return row;
  }
  const mostrarErros = (el, lista) => { el.style.display = lista.length ? "" : "none"; el.innerHTML = lista.map(m => `<div>${esc(m)}</div>`).join(""); if (lista.length) el.scrollIntoView?.({ block: "nearest" }); };
  async function salvar(target, item, q) {
    const btn = q("#sgSalvar"), box = q("#sgErros");
    if (btn.disabled) return;
    const row = lerForm(q, item.id), erros = R().validarItem(row);
    mostrarErros(box, erros);
    if (erros.length) return;
    const arquivo = q("#sgDoc").files && q("#sgDoc").files[0];
    btn.disabled = true; btn.textContent = "Salvando…";
    try {
      const salvo = await SB().comGravacao("seguros", async () => {
        if (arquivo) { const d = await SB().enviarDocumentoSeguro(arquivo); row.documento_path = d.path; row.documento_nome = d.nome; }
        return SB().salvarSeguro(row);
      });
      S().invalidar();
      window.UBY.go(`#/seguros/item/${enc(salvo.id)}`);
    } catch (e) {
      mostrarErros(box, [msgErro(e)]);
      btn.disabled = false; btn.textContent = item.id ? "Salvar" : "Cadastrar";
    }
  }

  // ---------- renovar ----------
  function formRenovar(target, velho) {
    const ini = velho.vence;
    target.innerHTML = `${voltar}
      <div class="hero"><div><p class="eyebrow">Renovar</p><h1>${esc(velho.descricao)}</h1>
        <p class="lead">A vigência anterior (até ${dia(velho.vence)}) fica no histórico. O que não for preenchido aqui é copiado dela (tipo, quem garante, onde vale, contato…).</p></div></div>
      <section class="section" data-rota="${esc(location.hash)}"><form id="sgRen" novalidate><div style="${GRID}">
        ${campo("Novo início", `<input ${IN} type="date" id="rIni" value="${esc(ini)}">`)}
        ${campo("Prazo em meses", `<input ${IN} type="number" min="1" max="240" id="rMeses" value="12">`)}
        ${campo("Novo vencimento", `<input ${IN} type="date" id="rVence" value="${esc(R().venceComPrazo(ini, 12))}">`)}
        ${campo("Nova apólice ou termo (em branco mantém o número anterior)", `<input ${IN} id="rNum">`)}
        ${campo("Cobertura (em branco mantém a anterior)", `<input ${IN} id="rCob" value="${esc(velho.cobertura)}">`)}
        ${campo("Documento novo (PDF, JPG ou PNG, até 10 MB)", `<input ${IN} type="file" id="rDoc" accept=".pdf,.jpg,.jpeg,.png,application/pdf,image/jpeg,image/png">`)}
      </div>
      <div id="sgErros" class="note" role="alert" style="margin-top:12px;display:none"></div>
      <p style="margin-top:14px"><button class="btn lead" type="submit" id="sgSalvar">Renovar</button> <a class="btn" href="#/seguros/item/${enc(velho.id)}">Cancelar</a></p></form></section>`;
    const q = id => target.querySelector(id), box = q("#sgErros");
    const meses = () => { const i = q("#rIni").value, m = Number(q("#rMeses").value); if (i && m > 0) q("#rVence").value = R().venceComPrazo(i, m); };
    q("#rMeses").oninput = meses; q("#rIni").onchange = meses;
    q("#sgRen").onsubmit = async ev => {
      ev.preventDefault();
      const btn = q("#sgSalvar");
      if (btn.disabled) return;
      const novo = { inicio: q("#rIni").value, vence: q("#rVence").value };
      if (q("#rNum").value.trim()) novo.numero = q("#rNum").value.trim();
      if (q("#rCob").value.trim()) novo.cobertura = q("#rCob").value.trim();
      const erros = R().validarItem({ ...velho, ...novo });
      mostrarErros(box, erros);
      if (erros.length) return;
      const arquivo = q("#rDoc").files && q("#rDoc").files[0];
      btn.disabled = true; btn.textContent = "Renovando…";
      try {
        const id = await SB().comGravacao("seguros", async () => {
          if (arquivo) { const d = await SB().enviarDocumentoSeguro(arquivo); novo.documento_path = d.path; novo.documento_nome = d.nome; }
          return SB().renovarSeguro(velho.id, novo);
        });
        S().invalidar();
        window.UBY.go(`#/seguros/item/${enc(id)}`);
      } catch (e) { mostrarErros(box, [msgErro(e)]); btn.disabled = false; btn.textContent = "Renovar"; }
    };
  }

  // ---------- detalhe ----------
  function historico(item, todos) {
    const por = new Map(todos.map(i => [String(i.id), i]));
    const cadeia = [item], vistos = new Set([String(item.id)]);
    for (let c = item; c.substitui_id && por.has(String(c.substitui_id)) && !vistos.has(String(c.substitui_id));) { c = por.get(String(c.substitui_id)); vistos.add(String(c.id)); cadeia.unshift(c); }
    for (let c = item; c.renovado_por && por.has(String(c.renovado_por)) && !vistos.has(String(c.renovado_por));) { c = por.get(String(c.renovado_por)); vistos.add(String(c.id)); cadeia.push(c); }
    return cadeia;
  }
  function detalhe(target, item) {
    const h = R().hojeSP(), s = R().situacao(item, h), obras = estacoes(), aberto = !["renovado", "encerrado"].includes(s);
    const cad = historico(item, S().lista() || []);
    const lin = (r, v) => `<div class="list-row"><span>${r}</span><strong style="text-align:right;white-space:normal">${v || "—"}</strong></div>`;
    target.innerHTML = `${voltar}
      <div class="hero"><div><p class="eyebrow">${esc(TIPO_NOME[item.tipo] || item.tipo)} · ${badge(s)}</p><h1>${esc(item.descricao)}</h1>
        <p class="lead">${quem(item)} · vence em ${dia(item.vence)} (${esc(prazo(item, h))})</p></div></div>
      <section class="section"><div id="sgErros" class="note" role="alert" style="margin-bottom:10px;display:none"></div>
        <p>${aberto ? `<a class="btn lead" href="#/seguros/renovar/${enc(item.id)}">Renovar</a> ` : ""}<a class="btn" href="#/seguros/editar/${enc(item.id)}">Editar</a>
          ${aberto ? ` <button class="btn" type="button" id="sgEncerrar">Encerrar: não vai renovar</button>` : ""}</p>
        <div class="list">
          ${lin("Quem garante", garanteTxt(item))}${lin("Quem está coberto", esc(item.coberto === "cliente" ? `Cliente: ${item.cliente || ""}` : item.coberto))}
          ${lin("Onde vale", onde(item, obras))}${lin("Início", dia(item.inicio))}${lin("Vencimento", dia(item.vence))}
          ${lin("Nº da apólice ou termo", esc(item.numero))}${lin("Cobertura", esc(item.cobertura))}${lin("Responsável", esc(item.responsavel))}
          ${lin("Contato para acionar", esc(item.contato))}${lin("Observação", esc(item.observacao))}
          ${lin("Documento", item.documento_path ? `<button class="btn" type="button" id="sgDoc">${esc(item.documento_nome || "Abrir documento")}</button>` : "")}
          ${item.encerrado_em ? lin("Encerrado", `${esc(dia(R().hojeSP(new Date(item.encerrado_em))))}${item.encerrado_motivo ? ` · ${esc(item.encerrado_motivo)}` : ""}`) : ""}
        </div>
        <div class="note" style="margin-top:12px"><strong>Avisos deste item:</strong> ${esc(aviso(item.tipo, item.coberto))}</div>
      </section>
      ${cad.length > 1 ? `<section class="section"><div class="section-head"><div><p class="kicker">Histórico</p><h2>Vigências deste item</h2></div></div>
        <div class="table-wrap"><table><thead><tr><th>Situação</th><th>Início</th><th>Vencimento</th><th>Nº</th></tr></thead><tbody>
        ${cad.map(c => `<tr><td>${badge(R().situacao(c, h))}</td><td>${dia(c.inicio)}</td><td>${c.id === item.id ? `<strong>${dia(c.vence)}</strong>` : `<a href="#/seguros/item/${enc(c.id)}">${dia(c.vence)}</a>`}</td><td>${esc(c.numero || "—")}</td></tr>`).join("")}
        </tbody></table></div></section>` : ""}`;
    const box = target.querySelector("#sgErros");
    const doc = target.querySelector("#sgDoc");
    if (doc) doc.onclick = async () => {
      const w = window.open("", "_blank");
      try { const url = await SB().linkDocumentoSeguro(item.documento_path); if (w) w.location = url; else window.location.href = url; }
      catch (e) { if (w) w.close(); mostrarErros(box, [msgErro(e)]); }
    };
    const enc2 = target.querySelector("#sgEncerrar");
    if (enc2) enc2.onclick = async () => {
      const motivo = await UBY.prompt({ title: "Não renovar este seguro?", text: "Por quê? (opcional)", ok: "Encerrar" });
      if (motivo === null) return;
      enc2.disabled = true;
      try {
        await SB().comGravacao("seguros", () => SB().encerrarSeguro(item.id, motivo.trim()));
        S().invalidar();
        S().carregar().then(() => { if (location.hash.startsWith("#/seguros")) window.UBY.rerender(); });
      } catch (e) { enc2.disabled = false; mostrarErros(box, [msgErro(e)]); }
    };
  }

  // ---------- rota ----------
  function render(target, params) {
    const p = params || window.UBY.state.params || [], [acao, id] = p;
    const atual = target.querySelector && target.querySelector("[data-rota]");
    if (manterForm(acao, location.hash, atual && atual.dataset.rota)) return;
    if (S().lista() === null && esperaLista(acao)) {
      S().carregar().then(() => { if (location.hash.startsWith("#/seguros")) window.UBY.rerender(); });
    }
    const pronto = S().lista() !== null, erroLeitura = S().erro && S().erro();
    if (acao === "novo") return formItem(target, { tipo: "seguro", coberto: "UBY", locais: [] }, "Novo seguro ou garantia");
    if (acao === "item" || acao === "editar" || acao === "renovar") {
      if (!pronto) { target.innerHTML = `${voltar}<div class="note">Carregando seguros e garantias…</div>`; return; }
      if (erroLeitura) { target.innerHTML = `${voltar}${avisoLeitura()}`; return; }
      const item = novoDe(id);
      if (!item) { target.innerHTML = `${voltar}<div class="note">Item não encontrado. Ele pode ter sido substituído; veja a <a href="#/seguros">lista</a>.</div>`; return; }
      if (acao === "item") return detalhe(target, item);
      if (acao === "editar") return formItem(target, item, "Editar seguro ou garantia");
      if (["renovado", "encerrado"].includes(R().situacao(item, R().hojeSP()))) { target.innerHTML = `${voltar}<div class="note">Este item já foi renovado ou encerrado.</div>`; return; }
      return formRenovar(target, item);
    }
    lista(target, acao === "uby" || acao === "p3" ? acao : "todas");
  }

  window.UBY.register("seguros", { render });
})();
