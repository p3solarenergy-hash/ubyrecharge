/*
  Importar planilhas — tela nova da plataforma.
  Migração (14/11/2026): sem a página antiga escondida. A importação roda no núcleo
  (app/core/importacao.js, window.UBY_IMPORTACAO) com as mesmas regras: leitura
  Spott/Move/Raio/Go Grid, duplicadas, conferência do Local, histórico, backup e
  gravação atômica. Gravação liberada só nesta tela (escopo "importacao").
*/
(function () {
  "use strict";
  const { fmt, esc } = UBY;
  const ui = { work: "", month: new Date().toISOString().slice(0, 7), mode: "merge", log: [] };
  let frame = null, readyPromise = null;

  // "w" é uma fachada sobre o núcleo (antes: a página antiga escondida). Leituras do estado da
  // obra aberta vêm do módulo de importação; regras de leitura de planilha vêm do núcleo.
  const I = () => window.UBY_IMPORTACAO;
  let loadedWork = "", lastClients = "";
  function ler(name) {
    const N = window.UBY_NUCLEO;
    if (name === "loadedFiles") return I().arquivos();
    if (name === "allCharges") return I().recargas();
    if (name === "allRechargeRecords") return N.state.allRechargeRecords;
    if (name === "rechargeImportQueue") return Promise.resolve();
    if (name === "queuedRechargeImports") return 0;
    if (name in N) return N[name];
    return N.state[name];
  }
  const W = new Proxy({}, { get(_, k) {
    if (k === "eval") return ler;
    if (k === "UBY_SUPABASE_CLIENT") return window.UBY_SUPABASE?.client?.() || null;
    if (k === "UBY_WRITE_SCOPE") return /^#\/importar/.test(location.hash) ? "importacao" : "";
    if (k === "XLSX") return window.XLSX;
    const N = window.UBY_NUCLEO;
    if (N && k in N) return N[k];
    if (N && N.state && k in N.state) return N.state[k];
    return undefined;
  } });
  function engine() {
    if (readyPromise) return readyPromise;
    readyPromise = (async () => {
      for (let i = 0; i < 240 && !(window.UBY_IMPORTACAO && UBY.state.api); i++) await new Promise(r => setTimeout(r, 500));
      if (!window.UBY_IMPORTACAO) throw new Error("O módulo de importação não carregou. Recarregue a página.");
      await UBY.state.api.waitForReady();
      frame = true;
      return W;
    })();
    readyPromise.catch(() => { readyPromise = null; });
    return readyPromise;
  }

  // Ao sair da rota de importação, a obra aberta é relida na próxima visita.
  window.addEventListener("hashchange", () => {
    if (!location.hash.startsWith("#/importar")) loadedWork = "";
  });

  // Avisos que a página antiga mostrava nos seus elementos: agora vêm do núcleo.
  const text = (w, id) => {
    if (id === "customerRegistryStatus") return lastClients;
    const e = I().estado();
    return String((id === "uploadFeedback" ? e.feedback : id === "storageState" ? e.storage : "") || "").replace(/<[^>]*>/g, "").trim();
  };
  // Uma obra pedida pela rota precisa ser carregada de novo.
  function w_loaded_reset() { loadedWork = ""; }

  async function selectWork(w, id) {
    if (I().atual() !== id || loadedWork !== id) { await I().abrir(id); loadedWork = id; }
  }

  function files(w) {
    let list = [];
    try { list = w.eval("loadedFiles") || []; } catch (_) {}
    // Recargas que cada planilha deixou na base (mesma ligação que o motor usa: chave do arquivo ou, nas antigas, o nome).
    const count = new Map();
    try { (w.eval("allCharges") || []).forEach(c => { const k = c._fileKey ? `k:${c._fileKey}` : `n:${c._file || ""}`; count.set(k, (count.get(k) || 0) + 1); }); } catch (_) {}
    return list.map(f => ({ name: f.name, month: f.month || "", mode: f.importMode || "merge", platform: f.sourcePlatform || "", station: f.station || "", rows: count.get(f.fileKey ? `k:${f.fileKey}` : `n:${f.name}`) || 0, importedAt: f.importedAt || "" }))
      .sort((a, b) => String(b.importedAt).localeCompare(String(a.importedAt)));
  }

  function log(msg, cls = "neutral") { ui.log.unshift({ at: new Date().toISOString(), msg, cls }); ui.log = ui.log.slice(0, 20); }

  // ---- Importação em segundo plano (19/11/2026) ---------------------------------
  // "Quando eu saio da página, parece que ela não continua": a importação começada aqui segue
  // gravando em qualquer tela (licença da própria tela em UBY_SUPABASE.segundoPlano) e o
  // andamento aparece num aviso flutuante (toast) no canto da tela, com barra de progresso.
  const onRoute = () => location.hash.startsWith("#/importar");
  const job = { running: false, title: "", step: "", total: 0, done: 0, release: null, hideTimer: null };
  function toastEl() {
    let el = document.getElementById("impToast");
    if (!el) {
      el = document.createElement("div");
      el.id = "impToast"; el.className = "imp-toast"; el.setAttribute("role", "status"); el.setAttribute("aria-live", "polite");
      document.body.appendChild(el);
      el.addEventListener("click", e => {
        if (e.target.closest("[data-toast-close]")) { el.classList.remove("show"); return; }
        if (e.target.closest("[data-toast-go]")) { el.classList.remove("show"); if (!onRoute()) location.hash = "#/importar"; }
      });
    }
    return el;
  }
  function paintToast(final = null) {
    const el = toastEl();
    clearTimeout(job.hideTimer);
    const pct = job.total > 0 ? Math.min(100, Math.round(job.done / job.total * 100)) : null;
    const state = final ? (final.bad ? "bad" : "ok") : "run";
    el.className = `imp-toast show ${state}`;
    el.innerHTML = `<div class="imp-toast-head">
        <span class="imp-toast-icon" aria-hidden="true">${state === "run" ? `<span class="spinner"></span>` : state === "ok" ? "✓" : "!"}</span>
        <div class="imp-toast-text"><strong>${esc(final ? final.title : job.title)}</strong><small>${esc(final ? final.detail : job.step)}</small></div>
        ${final ? `<button class="imp-toast-x" type="button" data-toast-close aria-label="Fechar aviso">×</button>` : ""}
      </div>
      ${final ? "" : `<div class="imp-toast-bar${pct === null ? " indet" : ""}"><i style="width:${pct === null ? 35 : Math.max(pct, 4)}%"></i></div>
      <small class="imp-toast-foot">${job.total > 0 ? `${job.done} de ${job.total} · ` : ""}pode usar outras telas enquanto importa</small>`}
      ${onRoute() ? "" : `<button class="imp-toast-go" type="button" data-toast-go>Ver importação</button>`}`;
    if (final && !final.bad) job.hideTimer = setTimeout(() => el.classList.remove("show"), 9000);
  }
  function jobStart(title, total = 0) {
    job.running = true; job.title = title; job.total = total; job.done = 0; job.step = "Preparando…";
    try { job.release = window.UBY_SUPABASE?.segundoPlano?.("importacao") || null; } catch (_) { job.release = null; }
    paintToast();
  }
  function jobStep(step, done = job.done) { job.step = step; job.done = done; if (job.running) paintToast(); }
  function jobEnd(title, detail, bad = false) {
    job.running = false;
    try { job.release?.(); } catch (_) {}
    job.release = null;
    paintToast({ title, detail, bad });
  }
  // Fechar a aba no meio da gravação perderia a importação: o navegador pergunta antes.
  window.addEventListener("beforeunload", e => { if (job.running) { e.preventDefault(); e.returnValue = ""; } });
  // O ↻ recarrega o motor inteiro — no meio de uma gravação isso perderia o que está sendo importado.
  document.addEventListener("click", e => {
    if (!job.running || !e.target.closest?.("#refreshButton")) return;
    e.preventDefault(); e.stopPropagation();
    job.step = "Aguarde terminar para atualizar os painéis (eles atualizam sozinhos no fim)."; paintToast();
  }, true);
  // Trocar de tela: o toast ganha/perde o botão "Ver importação".
  window.addEventListener("hashchange", () => { if (job.running) paintToast(); });

  function paintStatus(target, w) {
    const box = target.querySelector("#impStatus");
    if (!box || !w) return;
    const fb = text(w, "uploadFeedback"), st = text(w, "storageState");
    box.innerHTML = `${fb ? `<div class="list-row" style="display:block;white-space:normal"><strong style="color:var(--uby-ink)">Importação</strong><br>${esc(fb)}</div>` : ""}
      ${st ? `<div class="list-row" style="display:block;white-space:normal"><strong style="color:var(--uby-ink)">Base desta obra</strong><br>${esc(st)}</div>` : ""}`;
  }

  // handleFiles() da plataforma original só enfileira a planilha e retorna na hora;
  // a leitura e a gravação no Supabase acontecem em rechargeImportQueue. Espera a
  // fila de verdade (inclui saveRechargeBase) antes de considerar a importação concluída.
  async function waitQueue(w, ms = 300000) { return true; } // a importação do núcleo só termina gravada

  // Avisos sobre a qualidade das recargas (sessões curtas, possível falha) não são
  // problema de importação: ficam na Análise operacional, não aqui.
  const rechargeNotes = t => String(t || "").split(/(?<=\.)\s+/).filter(x => !/(poss[ií]vel falha|an[aá]lise operacional)/i.test(x)).join(" ").trim();
  function importOutcome(w) {
    const fb = rechargeNotes(text(w, "uploadFeedback")), st = rechargeNotes(text(w, "storageState"));
    const msg = [fb, st].filter(Boolean).join(" · ") || "Planilha importada e salva na base.";
    return { msg, bad: /(❌|bloquead|erro|falha ao|nao foi possivel|não foi possível|reconhecid)/i.test(`${fb} ${st}`) };
  }
  // Recarrega o motor da nova (mesmo efeito do F5 nos painéis) sem sair da tela.
  function refreshPanels() { document.getElementById("refreshButton")?.click(); }

  // Mensagem final do núcleo depois de desfazer/excluir mês.
  async function waitIdle(w, target) {
    paintStatus(target, w);
    return text(w, "uploadFeedback") || text(w, "storageState") || "concluído";
  }

  // ---- Importação automática Spott ----------------------------------------
  // Lê cada exportação da Spott com o MESMO leitor do motor (rechargeRowsFromFileBuffer,
  // detectRechargeLayout, parseDate/monthKey). Arquivo com um só Local e um só mês vai
  // inteiro; se misturar locais ou meses, é dividido em partes que o motor aceita.
  // Destino de cada Local: só é automático quando é CERTO — mapa oficial do motor
  // (SPOTT_REQUIRED_LOCAL_BY_WORK) e/ou histórico real (o Local já foi gravado em uma
  // única obra). Se as fontes discordarem, ou o Local for novo, a linha fica bloqueada
  // até alguém escolher. A gravação continua sendo handleFiles() em "Consolidar", que
  // elimina duplicadas e revalida o Local; depois conferimos que cada recarga chegou.
  ui.auto = { groups: [], errors: [], running: false };

  // Planilha pela extensão, pelo tipo, ou nome sem extensão (alguns celulares entregam assim).
  const isSheetFile = f => /\.(xlsx|xls|csv)$/i.test(f.name) || /sheet|excel|csv/i.test(f.type || "") || !/\.[a-z0-9]{2,5}$/i.test(f.name);

  function localKey(w, v) { return w.normalizeStationForCompare(v || ""); }

  // Obras em que cada Local (nome bruto da planilha) já tem recargas gravadas.
  function localHistory(w) {
    const hist = new Map();
    let recs = {};
    try { recs = w.eval("allRechargeRecords") || {}; } catch (_) {}
    Object.entries(recs).forEach(([id, r]) => (r.charges || []).forEach(c => {
      const k = localKey(w, c.rawStation || c._sourceStation || "");
      if (!k) return;
      if (!hist.has(k)) hist.set(k, new Map());
      hist.get(k).set(id, (hist.get(k).get(id) || 0) + 1);
    }));
    return hist;
  }

  function routeLocal(w, local, hist, works) {
    let req = {};
    try { req = w.eval("SPOTT_REQUIRED_LOCAL_BY_WORK") || {}; } catch (_) {}
    const key = localKey(w, local);
    const official = Object.keys(req).find(id => localKey(w, req[id]) === key) || "";
    const seen = [...(hist.get(key)?.keys() || [])];
    const exists = id => works.some(x => x.id === id);
    if (!key) return { workId: "", how: "Planilha sem Local — escolha a obra." };
    if (official && seen.length && (seen.length > 1 || seen[0] !== official))
      return { workId: "", how: `Conflito: o mapa oficial indica ${official}, mas o histórico tem este Local em ${seen.join(", ")}. Confira antes de escolher.` };
    if (!official && seen.length > 1) return { workId: "", how: `Este Local já aparece em ${seen.length} obras (${seen.join(", ")}). Escolha a obra.` };
    const id = official || seen[0] || "";
    if (!id) return { workId: "", how: "Local novo, sem histórico. Escolha a obra." };
    if (!exists(id)) return { workId: "", how: `A obra ${id} não está disponível para importação. Escolha a obra.` };
    const n = hist.get(key)?.get(id) || 0;
    return { workId: id, auto: true, how: official && n ? "Mapa oficial do motor + histórico confirmam esta obra" : official ? "Mapa oficial do motor" : "Histórico: este Local só foi gravado nesta obra" };
  }

  // Raio: Local de destino pelo que vem na aba Transações. "UBY RECHARGE - CENTRAL JK 80 KW" é o
  // Local da Spott "UBY RECHARGE - CENTRAL JK" com a potência no fim; sem a potência, o mapa oficial
  // do motor acha a obra. Relatório sem transações (só antes de dez/2026) segue a regra antiga:
  // Robert Koch, único com Raio até nov/2026.
  function raioRoute(w, rows, end, c, headerRow) {
    const locals = new Set();
    if (end >= 0) {
      const head = rows[end + 1] || [], li = w.findColumnIndex(head, ["Local"]);
      if (li >= 0) for (let i = end + 2; i < rows.length; i++) { const v = w.rowCellText(rows[i] || [], li).trim(); if (v && v !== "-") locals.add(v); }
    }
    // Raio hoje (dez/2026) só nos dois DC da Spott: Central JK (80 kW, posto-central-jk) e Robert Koch
    // (60 kW, malassise). Pelo nome, qualquer variação cai no Local oficial da Spott; o resto, pela regra geral.
    const base = v => {
      const n = v.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
      if (/robert\s*koch/.test(n)) return "UBY RECHARGE - ROBERT KOCH";
      if (/central\s*jk/.test(n) && !/\bac\b/.test(n)) return "UBY RECHARGE - CENTRAL JK";
      return v.replace(/\s*[-–]?\s*\d+(?:[.,]\d+)?\s*kw\s*$/i, "").trim();
    };
    if (locals.size === 1) { const v = [...locals][0]; return { local: `RAIO | ${v}`, routeAs: base(v) }; }
    if (locals.size > 1) return { local: `RAIO | ${[...locals].join(" + ")}`, routeAs: "",
      error: `Relatório da Raio com ${locals.size} locais (${[...locals].join(", ")}). Exporte um relatório por local na Raio (filtro "Selecione um local") ou escolha a obra.` };
    let from = null; try { from = w.eval("RAIO_COUNTS_FROM"); } catch (_) {}
    const dec = from ? new Date(from.getFullYear(), from.getMonth() + 1, 1) : new Date(2026, 11, 1);
    const dates = rows.slice((headerRow || 0) + 1, end >= 0 ? end : rows.length)
      .map(r => w.rowCellText(r || [], c.date)).filter(v => /^\d{2}\/\d{2}\/\d{4}$/.test(v))
      .map(v => { const [d, m, y] = v.split("/").map(Number); return new Date(y, m - 1, d); });
    if (dates.length && dates.every(d => d < dec)) return { local: "RAIO | UBY RECHARGE - ROBERT KOCH", routeAs: "UBY RECHARGE - ROBERT KOCH" };
    return { local: "RAIO | (sem Local)", routeAs: "",
      error: "Relatório da Raio sem a aba Transações: não dá para saber a estação (a Raio está no Robert Koch e no Central JK). Exporte por local ou escolha a obra." };
  }

  // Leitores por plataforma. Spott: layout "spott" do motor. Move: é o layout padrão
  // (Recarga(ID), Estação na coluna B, "Início - Fim" na M), um arquivo com todas as
  // estações; lida pelas MESMAS colunas que parseRechargeRow usa para o padrão UBY.
  function autoReader(w, rows) {
    const layout = w.detectRechargeLayout(rows || []);
    if (layout.type === "spott") {
      const c = layout.cols;
      return { platform: "Spott", headerRow: layout.headerRow,
        local: r => w.rowCellText(r, c.station),
        date: r => w.parseDate(w.rowCellText(r, c.startLocal)),
        // Mesma regra do motor (markDistinctRepeatedRows): só é a mesma recarga se a linha
        // for idêntica em motorista, início, fim, carregador, energia, valor, status e duração.
        id: r => [c.email, c.driver, c.startLocal, c.endLocal, c.endCharge, c.charger, c.energy, c.totalValue, c.status, c.duration].map(i => w.rowCellText(r, i)).join("|"),
        kwh: r => Number(w.parseNumber(w.readCell(r, c.energy))) || 0,
        brl: r => Number(w.parseNumber(w.readCell(r, c.totalValue))) || 0 };
    }
    // Raio: relatório de fechamento (linhas por dia + aba Transações anexada pelo motor). As linhas
    // do dia não têm Local: a estação sai da coluna Local da aba Transações (dez/2026: a Raio entrou
    // também no Central JK, então não dá mais para supor Robert Koch). O robô baixa um relatório por
    // local; arquivo com mais de um local não tem destino certo e fica para escolha manual.
    // O arquivo vai inteiro em cada mês (o motor separa por data e não duplica).
    if (layout.type === "raio") {
      const c = layout.cols, end = (rows || []).findIndex(r => r && r[0] === "__ABA__");
      const route = raioRoute(w, rows, end, c, layout.headerRow);
      return { platform: "Raio", headerRow: layout.headerRow, whole: true, stopAt: end >= 0 ? end : (rows || []).length,
        routeAs: route.routeAs, routeError: route.error,
        local: () => route.local,
        // Mesma regra do motor: recarga da Raio antes de nov/2026 conta em 01/11 (outubro já fechou).
        date: r => { const d = w.parseDate(w.rowCellText(r, c.date) + " 12:00"); let from = null; try { from = w.eval("RAIO_COUNTS_FROM"); } catch (_) {} return d && from && d < from ? new Date(from) : d; },
        id: r => w.rowCellText(r, c.date),
        count: r => Math.max(1, Math.round(Number(w.parseNumber(w.readCell(r, c.count))) || 0)),
        kwh: r => Number(w.parseNumber(w.readCell(r, c.energy))) || 0,
        brl: r => Number(w.parseNumber(w.readCell(r, c.gross))) || 0 };
    }
    const h = rows?.[0] || [], col = names => w.findColumnIndex(h, names);
    if (layout.type === "uby" && col(["Recarga(ID)"]) === 0 && col(["Estação", "Estacao"]) === 1 && col(["Início - Fim", "Inicio - Fim"]) === 12
      && col(["Energia(kWh)"]) === 14 && col(["Receita(R$)"]) === 18) {
      return { platform: "Move", headerRow: 0,
        local: r => String(r[1] || "").trim(),
        date: r => w.parseDate(w.splitDateRange(r[12], r[13])[0]),
        id: r => String(r[0] ?? "").trim() || JSON.stringify(r),
        kwh: r => Number(w.parseNumber(r[14])) || 0,
        brl: r => Number(w.parseNumber(r[18])) || 0 };
    }
    return null;
  }

  // Raio com vários locais num arquivo só (relatório baixado sem o filtro "Selecione um local", no
  // celular ou no PC). A aba Transações traz o Local de cada pagamento; a aba do dia (Cargas, kWh,
  // minutos, R$) soma todos os locais. Cada local vira um relatório próprio: pagamentos do local e
  // linhas do dia divididas pelo valor pago em cada local naquele dia (maior resto: a soma dos locais
  // fecha exatamente o dia). O kWh sai exato quando os locais têm o mesmo preço por kWh (dez/2026: R$ 1,69
  // no JK e no Robert Koch). Dia com energia e sem nenhum pagamento aprovado não tem como ser atribuído.
  function raioTxDayKey(text) {
    const m = String(text || "").trim().match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})(?:,?\s+\d{1,2}:\d{2}(?::\d{2})?\s*([AP]M)?)?/i);
    if (!m) return "";
    const [d, mo] = m[4] ? [+m[2], +m[1]] : [+m[1], +m[2]]; // "11/9/2026, 3:14:12 PM" é mês/dia
    return `${String(d).padStart(2, "0")}/${String(mo).padStart(2, "0")}/${m[3]}`;
  }
  async function raioSplitByLocal(w, file, rows) {
    const end = (rows || []).findIndex(r => r && r[0] === "__ABA__");
    if (end < 0) return null;
    const txHead = rows[end + 1] || [], col = n => w.findColumnIndex(txHead, n);
    const ci = { date: col(["Data"]), local: col(["Local"]), status: col(["Status"]), value: col(["Valor (R$)", "Valor"]) };
    if (ci.local < 0) return null;
    const tx = rows.slice(end + 2).filter(r => r && w.rowHasData(r));
    const localOf = r => { const v = w.rowCellText(r, ci.local).trim(); return v && v !== "-" ? v : ""; };
    const locals = [...new Set(tx.map(localOf).filter(Boolean))];
    if (locals.length < 2) return null;
    const layout = w.detectRechargeLayout(rows), hr = layout.headerRow, c = layout.cols || {};
    const num = v => Number(w.parseNumber(v)) || 0;
    // Peso de cada local em cada dia: soma dos pagamentos aprovados.
    const weight = new Map(), count = new Map();
    tx.forEach(r => {
      const v = num(w.readCell(r, ci.value)), L = localOf(r), day = raioTxDayKey(w.rowCellText(r, ci.date));
      if (!L || !day || !(v > 0) || !/aprovad/i.test(w.rowCellText(r, ci.status))) return;
      const k = day + "\u0000" + L;
      weight.set(k, (weight.get(k) || 0) + v); count.set(k, (count.get(k) || 0) + 1);
    });
    const allocate = (total, ws, scale) => {
      const units = Math.round(total * scale), sum = ws.reduce((a, b) => a + b, 0);
      const raw = ws.map(x => sum ? units * x / sum : 0), fl = raw.map(Math.floor);
      let rest = units - fl.reduce((a, b) => a + b, 0);
      raw.map((x, i) => ({ i, f: x - fl[i] })).sort((a, b) => b.f - a.f || a.i - b.i).forEach(({ i }) => { if (rest > 0) { fl[i]++; rest--; } });
      return fl.map(x => x / scale);
    };
    const header = rows[hr] || [], scales = new Map([[c.energy, 1000], [c.minutes, 1], [c.idleMinutes, 1]]);
    const parts = new Map(locals.map(L => [L, []])), skipped = [];
    for (let i = hr + 1; i < end; i++) {
      const r = rows[i];
      const day = w.rowCellText(r || [], c.date).trim();
      if (!/^\d{2}\/\d{2}\/\d{4}$/.test(day)) continue; // "Total" e linhas vazias
      const ws = locals.map(L => weight.get(day + "\u0000" + L) || 0);
      if (!ws.some(Boolean)) { if (num(w.readCell(r, c.energy)) || num(w.readCell(r, c.gross))) skipped.push(day); continue; }
      const cols = header.map((_, j) => j).filter(j => j !== c.date && j !== c.count);
      const split = new Map(cols.map(j => [j, allocate(num(w.readCell(r, j)), ws, scales.get(j) || 100)]));
      locals.forEach((L, li) => {
        if (!ws[li]) return;
        const out = header.map((_, j) => j === c.date ? day : j === c.count ? (count.get(day + "\u0000" + L) || 1) : split.get(j)[li]);
        parts.get(L).push(out);
      });
    }
    await w.ensureSpreadsheetLibrary();
    const X = w.XLSX, base = file.name.replace(/\.(xlsx|xls|csv)$/i, "");
    const files = locals.map(L => {
      const wb = X.utils.book_new();
      X.utils.book_append_sheet(wb, X.utils.aoa_to_sheet([["Relatório de fechamento"], [`${rows[1]?.[0] || ""} · ${L} (separado do relatório de ${locals.length} locais)`], [], header, ...parts.get(L)]), "Fechamento");
      X.utils.book_append_sheet(wb, X.utils.aoa_to_sheet([txHead, ...tx.filter(r => localOf(r) === L)]), "Transações");
      const tag = L.replace(/[\\/:*?"<>|]+/g, "-");
      return new File([X.write(wb, { type: "array", bookType: "xlsx" })], `${base} (${tag}).xlsx`, { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" });
    });
    return { files, locals, skipped };
  }

  async function analyzeSpott(w, file, works, hist, opts = {}) {
    const rows = await w.rechargeRowsFromFileBuffer(await file.arrayBuffer(), /\.csv$/i.test(file.name));
    const rd = autoReader(w, rows);
    if (!rd) return { file: file.name, error: "não reconheci como relatório da Spott, da Move nem da Raio. Planilhas da Go Grid continuam na área \"Planilha de recargas\" abaixo." };
    if (rd.platform === "Raio" && !opts.splitPart) {
      const split = await raioSplitByLocal(w, file, rows);
      if (split) {
        const groups = [], errors = [];
        for (const part of split.files) {
          const r = await analyzeSpott(w, part, works, hist, { splitPart: true });
          if (r.error) errors.push(`${part.name}: ${r.error}`);
          (r.groups || []).forEach(g => { g.source = file.name; g.how = `${g.how || ""} · separado do relatório de ${split.locals.length} locais (kWh do dia dividido pelo valor pago em cada local)`.replace(/^ · /, ""); groups.push(g); });
        }
        if (split.skipped.length) errors.push(`${file.name}: ${split.skipped.length} dia(s) com energia e sem pagamento aprovado (${split.skipped.join(", ")}) não têm como ser atribuídos a um local e ficaram de fora. Baixe esses dias por local na Raio.`);
        return { file: file.name, groups, errors };
      }
    }
    const head = rows.slice(0, rd.headerRow + 1), byKey = new Map();
    for (let i = rd.headerRow + 1; i < (rd.stopAt ?? rows.length); i++) {
      const r = rows[i];
      if (!r || !w.rowHasData(r) || rd.skip?.(r)) continue;
      const local = rd.local(r);
      const mk = w.monthKey(rd.date(r));
      const k = local + "\u0000" + mk;
      if (!byKey.has(k)) byKey.set(k, { local, month: mk, rows: [], ids: new Set(), starts: new Map(), charges: 0, energy: 0, revenue: 0, uEnergy: 0, uRevenue: 0 });
      const g = byKey.get(k);
      const n = rd.count ? rd.count(r) : 1;
      g.rows.push(r); g.charges += n; g.sessions = (g.sessions || 0) + n;
      const rowId = rd.id(r), kwh = rd.kwh(r), brl = rd.brl(r);
      // Move: início de cada Recarga(ID), para a conferência de fuso da busca pela API.
      if (rd.platform === "Move") g.starts.set(rowId, rd.date(r)?.getTime() || 0);
      g.energy += kwh; g.revenue += brl;
      if (!g.ids.has(rowId)) { g.ids.add(rowId); g.uEnergy += kwh; g.uRevenue += brl; }
    }
    // Linhas sem data seguem o único mês do mesmo Local (é o que o motor faz ao importar).
    let groups = [...byKey.values()];
    groups.filter(g => g.month === "unknown").forEach(u => {
      const same = groups.filter(g => g.local === u.local && g.month !== "unknown");
      if (same.length === 1) { const t = same[0]; t.rows.push(...u.rows); u.ids.forEach(x => t.ids.add(x)); u.starts.forEach((v, x) => t.starts.set(x, v)); t.charges += u.charges; t.energy += u.energy; t.revenue += u.revenue; t.uEnergy += u.uEnergy; t.uRevenue += u.uRevenue; u.merged = true; }
    });
    groups = groups.filter(g => !g.merged);
    if (!groups.length) return { file: file.name, error: "planilha sem recargas." };
    // Raio: "Cargas" conta sessões (inclui tentativas e retomadas no mesmo pagamento: 26/11 = 9 cargas,
    // 3 pagamentos). O motor grava uma recarga por pagamento aprovado. A conferência usa o mesmo leitor
    // do motor: quantidade, kWh, R$ e ids exatamente como vão para a base.
    if (rd.platform === "Raio" && typeof w.raioDailyCharges === "function") {
      try {
        const gen = w.raioDailyCharges(rows, w.detectRechargeLayout(rows), { name: file.name });
        groups.forEach(g => {
          const mine = gen.filter(c => w.monthKey(c.startDate) === g.month);
          g.sessions = mine.length; g.raioIds = new Set(mine.map(c => c.id));
          g.uEnergy = mine.reduce((s, c) => s + (Number(c.energyKWh) || 0), 0);
          g.uRevenue = mine.reduce((s, c) => s + (Number(c.revenue) || 0), 0);
        });
      } catch (_) {}
    }
    const whole = groups.length === 1 || !!rd.whole;
    await w.ensureSpreadsheetLibrary();
    const X = w.XLSX, base = file.name.replace(/\.(xlsx|xls|csv)$/i, "");
    return {
      file: file.name,
      groups: groups.map(g => {
        let part = file;
        if (!whole) {
          const wb = X.utils.book_new();
          X.utils.book_append_sheet(wb, X.utils.aoa_to_sheet([...head, ...g.rows]), "Recargas");
          const tag = `${g.local || "sem-local"} ${g.month}`.replace(/[\\/:*?"<>|]+/g, "-");
          part = new File([X.write(wb, { type: "array", bookType: "xlsx" })], `${base} (${tag}).xlsx`,
            { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" });
        }
        return { source: file.name, platform: rd.platform, local: g.local, month: g.month === "unknown" ? "" : g.month, charges: g.charges, unique: rd.count ? g.sessions : g.ids.size, raioIds: g.raioIds, uEnergy: g.uEnergy, uRevenue: g.uRevenue,
          energy: g.energy, revenue: g.revenue, starts: g.starts, ...(rd.routeError ? { workId: "", how: rd.routeError } : routeLocal(w, rd.routeAs || g.local, hist, works)), part, status: "pronto", msg: "" };
      })
    };
  }

  const monthName = mk => { const [y, m] = mk.split("-").map(Number); return new Date(y, m - 1, 1).toLocaleDateString("pt-BR", { month: "short", year: "numeric" }).replace(". de ", "/").replace(" de ", "/"); };

  // ---- Move pela API -------------------------------------------------------
  // A função uby-move do Supabase baixa da Move o relatório de recargas do mês (o mesmo
  // .xlsx do painel da Move) e ele entra na importação automática como se fosse arrastado.
  const spMonth = () => new Intl.DateTimeFormat("en-CA", { timeZone: "America/Sao_Paulo", year: "numeric", month: "2-digit" }).format(new Date()).slice(0, 7);
  ui.move = { month: spMonth(), busy: false, status: null };

  async function moveCall(w, action, extra) {
    const sb = w.UBY_SUPABASE_CLIENT;
    if (!sb) throw new Error("O banco ainda não conectou. Espere a tela carregar e tente de novo.");
    const { data, error } = await sb.functions.invoke("uby-move", { body: { action, ...extra } });
    if (error) {
      let msg = "";
      try { const b = await error.context.json(); msg = (b && b.error) || ""; } catch (_) {}
      if (!msg && (error.context?.status === 404 || /failed to send/i.test(error.message))) msg = "a função uby-move ainda não foi publicada no Supabase.";
      throw new Error(msg || error.message);
    }
    if (data && data.ok === false) throw new Error(data.error || "Não deu certo.");
    return data || {};
  }

  // Recarga(ID) que já está na base com outro horário de início = a API veio em outro fuso.
  // O motor reconhece recarga repetida pelo horário de início: gravar assim duplicaria tudo.
  function moveTimeClash(w, g) {
    const base = new Map();
    (w.eval("allCharges") || []).forEach(c => { const id = String(c.id ?? "").trim(); if (id) base.set(id, c); });
    let n = 0, hours = 0;
    (g.starts || new Map()).forEach((ms, id) => {
      const c = base.get(String(id).trim());
      if (!c || !ms) return;
      const d = typeof c.startDate?.getTime === "function" ? c.startDate : c.startIso ? new Date(c.startIso) : w.parseDate(c.startStr);
      const t = d ? d.getTime() : NaN;
      if (Number.isFinite(t) && Math.abs(ms - t) >= 60000) { n++; hours = hours || (ms - t) / 3600000; }
    });
    return n ? `A API da Move trouxe ${n} recarga(s) que já estão na base com outro horário de início (${hours > 0 ? "+" : ""}${fmt.n1(hours)} h). Nada foi gravado, para não duplicar: o fuso da busca precisa de ajuste.` : "";
  }

  function moveStateText() {
    const s = ui.move.status;
    if (!s) return "conferindo a conexão…";
    if (s.error) return `indisponível: ${s.error}`;
    return s.configured ? `conectada (${s.host})` : `falta configurar no Supabase: ${(s.missing || []).join(", ") || "MOVE_API_BASE_URL"}`;
  }

  // Estado legível pelo robô (sem os arquivos): window.UBY_SPOTT_STATE.
  // Registra a rodada no histórico de auditoria (app_audit_log, liberado na importação),
  // para a barra do topo mostrar quando foi a última importação automática e se deu certo.
  async function logRun(w, robot) {
    try {
      await I().gravar(async () => {
      const sb = window.UBY_SUPABASE.client();
      if (!sb) return;
      const { data } = await sb.auth.getUser();
      const g = ui.auto.groups, bad = g.filter(x => !["ok", "igual"].includes(x.status)).length + ui.auto.errors.length;
      await sb.from("app_audit_log").insert({
        modulo: "recargas", entidade_tipo: "importacao_automatica", entidade_id: g.length && g.every(x => x.platform === "Raio") ? "raio" : "spott", acao: "importacao_automatica",
        resumo: { origem: robot ? "robo" : "manual", em: new Date().toISOString(), ok: !bad, problemas: bad,
          locais: g.map(x => ({ local: x.local, mes: x.month, obra: x.workId, status: x.status, recargas: x.unique })) },
        usuario_id: data?.user?.id || null, usuario_email: data?.user?.email || null
      });
      });
    } catch (err) { console.warn("Registro da importação automática não gravado:", err?.message || err); }
  }

  // Cadastro diário de clientes (sem clique): no fim do dia (a partir das 18 h de Brasília), a primeira
  // importação automática que rodar (robô ou manual) percorre todas as obras e cadastra em
  // recharge_customers quem aparece nas recargas e ainda não está no cadastro. Uma vez por dia,
  // controlado pelo app_audit_log (o navegador do robô não guarda nada entre rodadas).
  // Se nenhuma rodada acontecer depois das 18 h, a primeira do dia seguinte faz a varredura.
  const CADASTRO_ACAO = "cadastro_clientes_recargas";
  async function cadastroDiario(robot) {
    try {
      const sb = window.UBY_SUPABASE.client();
      if (!sb) return;
      const { data: ult } = await sb.from("app_audit_log").select("created_at").eq("acao", CADASTRO_ACAO).order("created_at", { ascending: false }).limit(1);
      const desde = ult?.[0]?.created_at ? (Date.now() - new Date(ult[0].created_at)) / 3600000 : Infinity;
      const horaSP = Number(new Intl.DateTimeFormat("en-US", { timeZone: "America/Sao_Paulo", hour: "numeric", hourCycle: "h23" }).format(new Date()));
      if (!(desde > 20 && (horaSP >= 18 || desde > 30))) return;
      const msg = await I().clientesDeTodasAsObras();
      log(`Clientes (cadastro diário): ${msg}`, /pendente/i.test(msg) ? "bad" : "ok");
      await I().gravar(async () => {
        const { data } = await sb.auth.getUser();
        await sb.from("app_audit_log").insert({ modulo: "recargas", entidade_tipo: "recharge_customers", entidade_id: "todas", acao: CADASTRO_ACAO,
          resumo: { origem: robot ? "robo" : "manual", em: new Date().toISOString(), resultado: msg }, usuario_id: data?.user?.id || null, usuario_email: data?.user?.email || null });
      });
    } catch (err) { console.warn("Cadastro diário de clientes:", err?.message || err); }
  }

  function publishState() {
    const a = ui.auto;
    window.UBY_SPOTT_STATE = {
      running: a.running, errors: [...a.errors], at: new Date().toISOString(),
      groups: a.groups.map(g => ({ source: g.source, platform: g.platform, local: g.local, month: g.month, workId: g.workId, auto: !!g.auto, how: g.how,
        charges: g.charges, unique: g.unique, energy: g.uEnergy, revenue: g.uRevenue, status: g.status, msg: g.msg }))
    };
  }

  // ---- Situação da base por carregador + atalhos para ver o resultado -----------
  let netCache = null;
  function network() {
    try { netCache = UBY.data("networkConfig") || netCache || []; } catch (_) { netCache = netCache || []; }
    return netCache;
  }
  // Carregador (página de detalhe) de uma obra; com vários na mesma obra, casa pelo nome do Local da planilha.
  function unitOf(w, workId, local) {
    const rows = network().filter(r => String(r.workId) === String(workId));
    if (rows.length < 2) return rows[0] || null;
    const k = local ? localKey(w, local) : "";
    return rows.find(r => k && localKey(w, r.station) === k) || null;
  }
  const seeUnit = (w, workId, local) => {
    const u = unitOf(w, workId, local);
    return u ? UBY.jump(UBY.unitHref(u.workId, u.station), "ver o carregador →", `Abrir ${u.station}`) : UBY.jump("#/unidades", "ver os carregadores →");
  };
  // Dias de calendário (não blocos de 24 h): recarga de ontem à noite é "ontem", não "hoje".
  const daysAgo = d => { const t = new Date(d); if (!Number.isFinite(t.getTime())) return null; const a = new Date(); a.setHours(0, 0, 0, 0); t.setHours(0, 0, 0, 0); return Math.max(0, Math.round((a - t) / 86400000)); };
  const agoText = n => n === null ? "" : n === 0 ? "hoje" : n === 1 ? "ontem" : `há ${n} dias`;
  // Um cartão por carregador: quando foi a última recarga que está na base e a última planilha da obra.
  // Clicar no cartão escolhe a obra para importar; o nome abre a página do carregador.
  function freshSection(w, works) {
    const rows = network();
    if (!rows.length) return "";
    let recs = {};
    try { recs = w.eval("allRechargeRecords") || {}; } catch (_) {}
    const lastFile = id => (recs[id]?.files || []).reduce((m, f) => (f.importedAt && f.importedAt > m ? f.importedAt : m), "");
    const list = rows.map(r => ({ r, days: r.lastDate ? daysAgo(r.lastDate) : null, file: lastFile(r.workId) }))
      .sort((a, b) => Number(!!b.r.included) - Number(!!a.r.included) || (b.days ?? 9999) - (a.days ?? 9999));
    const late = list.filter(x => x.r.included && (x.days === null || x.days > 2)).length;
    const cards = list.map(({ r, days, file }) => {
      const cls = days === null ? "neutral" : days <= 2 ? "ok" : days <= 7 ? "warn" : "bad";
      const label = days === null ? "sem recargas" : days <= 2 ? "em dia" : `${days} dias sem recarga nova`;
      const can = works.some(x => x.id === String(r.workId));
      return `<article class="imp-fresh ${cls}${String(r.workId) === ui.work ? " sel" : ""}"${can ? UBY.goAttr(`#/importar/${encodeURIComponent(r.workId)}`, "Escolher esta obra para importar") : ""}>
        <div class="imp-fresh-top">${UBY.unitLink(r.workId, r.station, `<strong>${esc(UBY.shortStation(r.station))}</strong>`)}<span class="badge ${cls}">${label}</span></div>
        <small>Última recarga na base: ${r.lastDate ? `<b>${fmt.dt(r.lastDate)}</b> · ${agoText(days)}` : "<b>nenhuma</b>"}</small>
        <small>Última planilha da obra: ${file ? `<b>${fmt.dt(file)}</b> · ${agoText(daysAgo(file))}` : "<b>—</b>"}</small>
        ${r.included ? "" : `<small class="imp-fresh-out">fora da operação UBY</small>`}
      </article>`;
    }).join("");
    return `<section class="section" style="margin-bottom:18px">
      <div class="section-head"><div><p class="kicker">Situação da base</p><h2>${late ? `${late} ${late === 1 ? "carregador da operação UBY está" : "carregadores da operação UBY estão"} há mais de 2 dias sem recarga nova` : "Todos os carregadores da operação UBY estão em dia"}</h2>
        <p>Sem recarga nova pode ser planilha que falta importar ou carregador parado: confira o carregador. Clique no cartão para escolher a obra e importar.</p></div></div>
      <div class="imp-fresh-grid">${cards}</div>
    </section>`;
  }

  function autoSection(works) {
    const a = ui.auto, label = id => works.find(x => x.id === id)?.label || "";
    const badge = g => g.status === "ok" ? `<span class="badge ok">importado</span>`
      : g.status === "erro" ? `<span class="badge bad">atenção</span>`
      : g.status === "importando" ? `<span class="badge neutral">importando…</span>`
      : g.status === "ignorado" ? `<span class="badge neutral">ignorado</span>`
      : g.status === "igual" ? `<span class="badge ok">sem novidade</span>`
      : (!g.workId || !g.month) ? `<span class="badge bad">escolha</span>` : `<span class="badge neutral">pronto</span>`;
    const ready = a.groups.filter(g => g.status === "pronto" && g.workId && g.month).length;
    const rows = a.groups.map((g, i) => `<tr>
        <td><strong>${esc(g.local || "Local ausente")}</strong><br><small style="color:var(--uby-muted)">${esc(g.platform || "")} · ${esc(g.source)}</small></td>
        <td>${g.status === "pronto" ? `<select class="select" data-auto-work="${i}" style="min-width:180px"><option value="">— escolher obra —</option>${works.map(x => `<option value="${esc(x.id)}" ${x.id === g.workId ? "selected" : ""}>${esc(x.label)}</option>`).join("")}</select>` : esc(label(g.workId) || "—")}${g.how ? `<br><small style="white-space:normal;color:${g.workId ? "var(--uby-muted)" : "var(--uby-red)"}">${g.auto ? "✓ " : ""}${esc(g.how)}</small>` : ""}</td>
        <td>${g.status === "pronto" && !g.month ? `<input class="select" type="month" data-auto-month="${i}">` : esc(g.month ? monthName(g.month) : "—")}</td>
        <td class="num">${g.charges}</td><td class="num">${fmt.kwh(g.energy)}</td><td class="num">${fmt.brl(g.revenue)}</td>
        <td>${badge(g)}${g.msg ? `<br><small style="white-space:normal">${esc(g.msg)}</small>` : ""}${["ok", "igual"].includes(g.status) ? `<br><small>${seeUnit(W, g.workId, g.local)}</small>` : ""}</td>
        <td>${g.status === "pronto" ? `<button class="btn" data-auto-skip="${i}" title="Não importar esta linha">✕</button>` : ""}</td></tr>`).join("");
    return `<section class="section" style="margin-bottom:18px">
      <div class="section-head"><div><p class="kicker">Automático · Spott, Move e Raio</p><h2>Importação automática</h2>
        <p>Arraste de uma vez as listas de transações da Spott (um arquivo por local ou um com todos), o relatório de recargas da Move (um arquivo com todas as estações) e o relatório de fechamento da Raio. Ou busque o mês da Move direto, sem baixar arquivo. A plataforma separa por carregador e mês, identifica a obra de cada um, mostra o resumo e só grava quando você confirmar, sem duplicar recargas.</p></div></div>
      <label id="autoDrop" class="imp-drop main" style="${a.running ? "opacity:.5;pointer-events:none" : ""}">
        <span style="font-size:24px">⇪</span><strong>Arraste aqui os arquivos da Spott, da Move e da Raio</strong><small>.xlsx, .xls ou .csv · pode soltar vários de uma vez</small>
        <input type="file" id="autoFile" accept=".xlsx,.xls,.csv" multiple hidden>
      </label>
      <div class="toolbar" style="margin-top:10px;gap:8px;flex-wrap:wrap;align-items:center">
        <strong style="font-size:12px">Ou direto da Move, sem baixar arquivo:</strong>
        <input class="select" type="month" id="moveMonth" value="${esc(ui.move.month)}" max="${esc(spMonth())}" ${a.running || ui.move.busy ? "disabled" : ""}>
        <button class="btn" id="moveFetch" ${a.running || ui.move.busy || ui.move.status?.configured === false ? "disabled" : ""}>${ui.move.busy ? "Buscando na Move…" : "Buscar recargas da Move"}</button>
        <small id="moveState" style="color:var(--uby-muted)">Conexão com a Move: ${esc(moveStateText())}</small>
      </div>
      ${a.errors.map(e => `<div class="note" style="margin-top:10px">${esc(e)}</div>`).join("")}
      ${a.groups.length ? `<div class="table-wrap" style="margin-top:12px"><table><thead><tr><th>Local / Estação</th><th>Obra</th><th>Mês</th><th class="num">Recargas</th><th class="num">Energia</th><th class="num">Valor</th><th>Situação</th><th></th></tr></thead><tbody>${rows}</tbody></table></div>
        <div style="display:flex;gap:8px;flex-wrap:wrap;margin-top:12px">
          <button class="btn primary" id="autoRun" ${ready && !a.running ? "" : "disabled"}>${a.running ? "Importando…" : `Importar ${ready} ${ready === 1 ? "planilha" : "planilhas"}`}</button>
          <button class="btn" id="autoClear" ${a.running ? "disabled" : ""}>Limpar lista</button>
        </div>` : ""}
    </section>`;
  }

  // Rota: #/importar/<obra>/<AAAA-MM>/<volta> (vinda do botão da página do carregador).
  async function render(target, params = []) {
    if (params[0]) { ui.work = params[0]; w_loaded_reset(); }
    if (/^\d{4}-\d{2}$/.test(params[1] || "")) ui.month = params[1];
    ui.returnTo = /^#\//.test(params[2] || "") ? params[2] : "";
    ui.returnLabel = params[3] || "";
    target.innerHTML = `<div class="loading"><div class="spinner"></div><h2>Preparando a importação</h2><p>Carregando o motor de importação e as obras.</p></div>`;
    let w;
    try { w = await engine(); }
    catch (err) { target.innerHTML = `<div class="loading"><h2>Não foi possível preparar a importação</h2><p>${esc(err.message)}</p><button class="btn" onclick="location.reload()">Tentar de novo</button></div>`; return; }
    if (!location.hash.startsWith("#/importar")) return;
    const works = I().obras();
    ui.workNotFound = !!ui.work && !works.some(x => x.id === ui.work);
    if (!ui.work || ui.workNotFound) ui.work = I().atual() || works[0]?.id || "";
    // Carrega a base completa da obra (mesmo passo de trocar a obra no original).
    if (loadedWork !== ui.work || I().atual() !== ui.work) {
      target.innerHTML = `<div class="loading"><div class="spinner"></div><h2>Carregando a base da obra</h2></div>`;
      try { await I().abrir(ui.work); loadedWork = ui.work; } catch (_) {}
    }
    if (!location.hash.startsWith("#/importar")) return;
    draw(target, w, works);
  }

  function draw(target, w, works) {
    // Em segundo plano a tela de importação não está aberta: não desenha por cima de outra tela.
    if (!onRoute()) return;
    const list = files(w);
    const est = I().estado();
    const undoVisible = est.undo, monthVisible = est.hasData;
    target.innerHTML = `
      <div class="hero"><div><p class="eyebrow">Entrada de dados</p><h1>Importar planilhas</h1>
        <p class="lead">Planilhas de recargas (Spott, Move, Raio e Go Grid) e o cadastro de clientes. A importação elimina recargas repetidas, guarda uma versão da base antes de gravar e permite desfazer.</p></div>
        <div class="callout imp-real"><strong>Grava na base real</strong><small>${ui.returnTo ? `Depois de importar, você volta para <a href="${esc(ui.returnTo)}">${esc(ui.returnLabel || "a página do carregador")}</a> com os números atualizados.` : `Depois de importar, os painéis se atualizam sozinhos. Confira o resultado em ${UBY.jump("#/comando", "Comando da rede")}, ${UBY.jump("#/unidades", "Carregadores")} ou ${UBY.jump("#/financeiro", "Resultado")}.`}</small></div></div>
      ${ui.returnTo ? `<p style="margin:-6px 0 14px"><a href="${esc(ui.returnTo)}" style="font-weight:800;font-size:12px">← Voltar para ${esc(ui.returnLabel || "a estação")}</a></p>` : ""}
      ${ui.workNotFound ? `<div class="note" style="margin-bottom:14px">A obra desta estação não aparece na lista de importação. Escolha a obra correta abaixo.</div>` : ""}

      ${freshSection(w, works)}

      ${autoSection(works)}

      <div class="split" style="margin-bottom:18px">
        <section class="section" style="margin:0">
          <div class="section-head"><div><p class="kicker">Manual · uma obra por vez</p><h2>Planilha de recargas</h2><p>Para Go Grid, ou para substituir um mês inteiro. Escolha a obra, o mês e o modo; depois arraste ou selecione o arquivo.</p></div></div>
          <div class="imp-fields">
            <label class="mini imp-field"><span class="k">Obra / estação</span><select class="select" id="impWork" title="${esc(works.find(x => x.id === ui.work)?.label || "")}">${works.map(x => `<option value="${esc(x.id)}" ${x.id === ui.work ? "selected" : ""}>${esc(x.label)}</option>`).join("")}</select></label>
            <label class="mini imp-field"><span class="k">Mês da planilha</span><input class="select" type="month" id="impMonth" value="${esc(ui.month)}"></label>
            <label class="mini imp-field"><span class="k">Modo</span><select class="select" id="impMode"><option value="merge" ${ui.mode === "merge" ? "selected" : ""}>Consolidar no mês</option><option value="replace" ${ui.mode === "replace" ? "selected" : ""}>Substituir mês completo</option></select></label>
          </div>
          <label id="impDrop" class="imp-drop" style="padding:34px 16px">
            <span style="font-size:26px">⇪</span>
            <strong>Arraste a planilha aqui ou clique para selecionar</strong>
            <small>.xlsx, .xls ou .csv exportado da plataforma de recarga. Consolidar soma vários carregadores no mês; substituir é para o fechamento completo.</small>
            <input type="file" id="impFile" accept=".xlsx,.xls,.csv" multiple hidden>
          </label>
          <div class="list" id="impStatus" style="margin-top:12px"></div>
          <div style="display:flex;gap:8px;flex-wrap:wrap;margin-top:12px">
            ${undoVisible ? `<button class="btn" id="impUndo">Desfazer última planilha</button>` : ""}
            ${monthVisible ? `<button class="btn" id="impClearMonth">Excluir mês selecionado</button>` : ""}
            <a class="btn link-btn" href="#/backups/recargas/${encodeURIComponent(ui.work)}" title="Versões guardadas desta obra, para restaurar">Versões guardadas desta obra</a>
            <button class="btn primary" id="impRefresh">Atualizar painéis</button>
          </div>
        </section>
        <section class="section" style="margin:0">
          <div class="section-head"><div><p class="kicker">Clientes</p><h2>Cadastro de clientes</h2><p>Automático: todo motorista que aparece nas recargas importadas (Spott, Move, Raio) já entra no cadastro, e no fim do dia a importação automática confere todas as obras. O botão abaixo é só para forçar agora. A planilha de clientes da Spott (Motoristas › Baixar dados) traz telefone e CPF: completa o que falta em quem já está no cadastro, sem trocar o que já existe.</p></div></div>
          <div style="display:flex;gap:8px;flex-wrap:wrap;align-items:center;margin-bottom:10px">
            <button class="btn" id="cliFromCharges">Cadastrar clientes de todas as recargas já importadas</button>
            <small id="cliFromChargesState" style="color:var(--uby-muted)"></small>
          </div>
          <label id="cliDrop" class="imp-drop">
            <span style="font-size:22px">⇪</span><strong>Arraste ou selecione a planilha de clientes</strong><small>.csv, .xlsx ou .xls</small>
            <input type="file" id="cliFile" accept=".csv,.xlsx,.xls" multiple hidden>
          </label>
          <p style="margin:10px 0 0;font-size:11.5px">${UBY.jump("#/clientes/cadastro", "Ver o cadastro oficial de clientes →")}</p>
          <h3 style="margin:16px 0 8px">Registro desta sessão</h3>
          ${ui.log.some(l => l.cls === "ok") ? `<p class="imp-see">Ver o resultado: ${UBY.jump("#/comando", "Comando da rede")} · ${seeUnit(w, ui.work, "")} · ${UBY.jump("#/clientes/todos", "Clientes")} · ${UBY.jump("#/financeiro", "Resultado")}</p>` : ""}
          <div class="list">${ui.log.map(l => `<div class="list-row" style="display:block;white-space:normal"><small style="color:var(--uby-muted)">${fmt.dt(l.at)}</small><div><span class="badge ${l.cls}">${l.cls === "ok" ? "ok" : l.cls === "bad" ? "atenção" : "info"}</span> ${esc(l.msg)}</div></div>`).join("") || `<div class="note">Nenhuma importação feita desde que você abriu a plataforma. O que for importado agora aparece aqui, com o resultado de cada arquivo.</div>`}</div>
        </section>
      </div>

      <section class="section"><div class="section-head"><div><p class="kicker">Histórico · ${esc(works.find(x => x.id === ui.work)?.label || "obra escolhida")}</p><h2>Planilhas já importadas nesta obra (${list.length})</h2>
          <p>Da mais recente para a mais antiga. Para ver outra obra, troque em “Obra / estação” acima ou clique num cartão da situação da base.</p></div>
          <div class="meta">${seeUnit(w, ui.work, "")}</div></div>
        <div class="table-wrap imp-files" style="max-height:420px"><table><thead><tr><th>Importado em</th><th>Arquivo</th><th>Mês</th><th>Carregador na planilha</th><th class="num" title="Recargas desta planilha que estão hoje na base (repetidas de outra planilha não contam duas vezes)">Recargas na base</th><th>Modo</th></tr></thead>
          <tbody>${list.map(f => `<tr><td>${f.importedAt ? `<strong>${fmt.dt(f.importedAt)}</strong><small>${agoText(daysAgo(f.importedAt))}</small>` : "—"}</td><td class="imp-fname">${esc(f.name)}</td><td>${/^\d{4}-\d{2}$/.test(f.month) ? esc(monthName(f.month)) : esc(f.month || "—")}</td><td>${esc(f.station || "—")}</td><td class="num">${f.rows ? fmt.int(f.rows) : "—"}</td><td>${f.mode === "replace" ? `<span class="badge warn">substituiu o mês</span>` : "Consolidar"}</td></tr>`).join("") || `<tr><td colspan="6" class="empty">Nenhuma planilha registrada para esta obra. Arraste a primeira na importação automática, no topo desta tela.</td></tr>`}</tbody></table></div>
      </section>`;
    paintStatus(target, w);

    const $ = s => target.querySelector(s);
    // Celular: o seletor do Android apaga arquivos cujo tipo não bate com o "accept"
    // (download da Spott/Move costuma vir como tipo genérico). No toque, libera todos;
    // a leitura abaixo continua aceitando só planilhas.
    if (matchMedia("(pointer: coarse)").matches) target.querySelectorAll('input[type="file"]').forEach(el => el.removeAttribute("accept"));
    $("#impWork").onchange = async e => { ui.work = e.target.value; $("#impStatus").innerHTML = `<div class="note">Carregando a base completa da obra…</div>`; await selectWork(w, ui.work); draw(target, w, works); };
    $("#impMonth").onchange = e => { ui.month = e.target.value; };
    $("#impMode").onchange = e => { ui.mode = e.target.value; };

    const runRecharge = async fileList => {
      const arr = [...fileList].filter(isSheetFile);
      if (!arr.length) { $("#impStatus").innerHTML = `<div class="note">Arquivo não reconhecido. Envie .xlsx, .xls ou .csv.</div>`; return; }
      if (!ui.month) { $("#impStatus").innerHTML = `<div class="note">Escolha o mês da planilha.</div>`; return; }
      if (ui.mode === "replace" && !await UBY.confirm({ title: `Substituir ${monthName(ui.month)} inteiro?`, text: `O mês desta obra passa a ser o da planilha "${arr[0].name}".\n\nO mês atual fica salvo no histórico de backups.`, ok: "Substituir", danger: true })) return;
      if (job.running) { $("#impStatus").innerHTML = `<div class="note">Já há uma importação em andamento (veja o aviso no canto da tela). Espere terminar.</div>`; return; }
      $("#impDrop").style.opacity = ".5";
      $("#impStatus").innerHTML = `<div class="note">Importando ${esc(arr.map(f => f.name).join(", "))}… Pode ir para outras telas: a importação continua e o aviso no canto mostra quando terminar.</div>`;
      const workLabel = works.find(x => x.id === ui.work)?.label || ui.work, jobMonth = ui.month;
      jobStart(`Importando ${arr.length === 1 ? "planilha" : `${arr.length} planilhas`}`);
      jobStep(`${workLabel} · ${jobMonth}`);
      let jobMsg = "", jobBad = true;
      try {
        I().limparAviso();
        await I().importar(arr, { month: ui.month, mode: ui.mode });
        const finished = true;
        const { msg, bad } = finished ? importOutcome(w) : { msg: "A gravação ainda não terminou após 5 minutos. Confira a base antes de importar de novo.", bad: true };
        log(`${arr.map(f => f.name).join(", ")} → ${msg}`, bad ? "bad" : "ok");
        jobMsg = msg; jobBad = bad;
        if (!bad) {
          jobEnd("Importação concluída", `${workLabel} · ${jobMonth}. Painéis atualizados.`);
          // Gravação concluída no Supabase: atualiza os painéis já, sem precisar de F5.
          refreshPanels();
          if (ui.returnTo && onRoute()) {
            $("#impStatus").innerHTML = `<div class="note">Importação concluída: ${esc(msg)}<br>Painéis atualizando · voltando para ${esc(ui.returnLabel || "a estação")}…</div>`;
            UBY.go(ui.returnTo);
            return;
          }
          log("Painéis atualizados com a planilha nova (Comando, Unidades, Financeiro…).", "ok");
        }
      } catch (err) { jobMsg = err.message; log(`${arr.map(f => f.name).join(", ")} → ${err.message}`, "bad"); }
      finally { if (job.running) jobEnd(jobBad ? "Importação com problema" : "Importação concluída", jobBad ? `${workLabel} · ${jobMsg}`.slice(0, 220) : `${workLabel} · ${jobMonth}.`, jobBad); }
      draw(target, w, works);
    };
    const drop = $("#impDrop");
    $("#impFile").onchange = e => runRecharge(e.target.files);
    drop.ondragover = e => { e.preventDefault(); drop.style.borderColor = "var(--uby-green)"; };
    drop.ondragleave = () => { drop.style.borderColor = ""; };
    drop.ondrop = e => { e.preventDefault(); drop.style.borderColor = ""; runRecharge(e.dataTransfer.files); };

    const runClients = async fileList => {
      const arr = [...fileList].filter(isSheetFile);
      if (!arr.length) return;
      $("#cliDrop").style.opacity = ".5";
      try {
        lastClients = await I().clientes(arr);
        const st = lastClients || "Importação de clientes concluída.";
        const badCli = /(pendente|nao executada|não executada|erro)/i.test(st);
        log(`Clientes: ${st}`, badCli ? "bad" : "ok");
        if (!badCli) refreshPanels();
      } catch (err) { log(`Clientes: ${err.message}`, "bad"); }
      draw(target, w, works);
    };
    $("#cliFromCharges").onclick = async e => {
      const btn = e.currentTarget, st = $("#cliFromChargesState");
      btn.disabled = true;
      try {
        const msg = await I().clientesDeTodasAsObras(t => { st.textContent = t; });
        const bad = /pendente/i.test(msg);
        log(`Clientes (recargas): ${msg}`, bad ? "bad" : "ok");
        if (!bad) refreshPanels();
      } catch (err) { log(`Clientes (recargas): ${err.message}`, "bad"); }
      draw(target, w, works);
    };
    const cdrop = $("#cliDrop");
    $("#cliFile").onchange = e => runClients(e.target.files);
    cdrop.ondragover = e => { e.preventDefault(); cdrop.style.borderColor = "var(--uby-green)"; };
    cdrop.ondragleave = () => { cdrop.style.borderColor = ""; };
    cdrop.ondrop = e => { e.preventDefault(); cdrop.style.borderColor = ""; runClients(e.dataTransfer.files); };

    const undo = $("#impUndo");
    if (undo) undo.onclick = async () => {
      const info = I().infoDesfazer();
      if (!info) { UBY.toast("Não há importação recente para desfazer nesta obra.", "warn"); return; }
      const when = info.createdAt ? new Date(info.createdAt).toLocaleString("pt-BR") : "agora";
      if (!await UBY.confirm({ title: "Desfazer a última importação?", text: `${info.workName} volta ao estado de antes de ${when}.`, ok: "Desfazer", danger: true })) return;
      try { await I().desfazer(); const r = await waitIdle(w, target); log(`Desfazer última planilha → ${r}`); refreshPanels(); }
      catch (err) { log(`Desfazer última planilha → ${err.message}`, "bad"); }
      draw(target, w, works);
    };
    const clr = $("#impClearMonth");
    if (clr) clr.onclick = async () => {
      const mk = ui.month, n = I().recargasDoMes(mk), nome = works.find(x => x.id === ui.work)?.label || ui.work;
      if (!mk) { UBY.toast("Escolha o mês que deseja excluir.", "warn"); return; }
      if (!n) { UBY.toast(`Não há recargas salvas em ${monthName(mk)} para esta obra.`, "warn"); return; }
      if (!await UBY.confirm({ title: `Excluir ${monthName(mk)}?`, text: `${n} ${n === 1 ? "recarga" : "recargas"} de ${nome} ${n === 1 ? "sai" : "saem"} da base. Os outros meses continuam.`, ok: "Excluir", danger: true })) return;
      try { await I().excluirMes(mk); const r = await waitIdle(w, target); log(`Excluir mês ${mk} → ${r}`); refreshPanels(); }
      catch (err) { log(`Excluir mês ${mk} → ${err.message}`, "bad"); }
      draw(target, w, works);
    };
    $("#impRefresh").onclick = () => document.getElementById("refreshButton").click();

    // Importação automática Spott
    const a = ui.auto, adrop = $("#autoDrop"), label = id => works.find(x => x.id === id)?.label || id;
    // opts.month: só as recargas desse mês (a busca da Move pela API pega um dia a mais de cada lado).
    const addSpott = async (fileList, opts = {}) => {
      const arr = [...fileList].filter(isSheetFile);
      if (!arr.length) { a.errors = [`Arquivo não reconhecido (${[...fileList].map(f => f.name).join(", ")}). Envie a planilha .xlsx, .xls ou .csv exportada da Spott, da Raio ou da Move.`]; draw(target, w, works); return; }
      a.errors = [];
      adrop.innerHTML = `<div class="spinner"></div><strong>Lendo ${arr.length} ${arr.length === 1 ? "arquivo" : "arquivos"}…</strong>`;
      // O destino de cada Local sai do histórico de recargas, e a abertura da plataforma traz só
      // o mês atual. No começo do mês (01/12/2026: Shopping Aurora AC) um Local fora do mapa oficial
      // ainda sem recarga no mês virava "Local novo" e o robô nunca importava. Espera o histórico
      // completo (até 90 s); se não vier, segue com o que tem (sem destino certo, nada é importado).
      try {
        const full = window.UBY_MOTOR_API?.loadFull?.();
        if (full) await Promise.race([full, new Promise(r => setTimeout(r, 90000))]);
      } catch (_) {}
      const hist = localHistory(w);
      for (const f of arr) {
        try {
          const r = await analyzeSpott(w, f, works, hist);
          if (r.error) { a.errors.push(`${f.name}: ${r.error}`); continue; }
          (r.errors || []).forEach(e => a.errors.push(e));
          const groups = opts.month ? r.groups.filter(g => g.month === opts.month) : r.groups;
          if (!groups.length) a.errors.push(`${f.name}: nenhuma recarga em ${monthName(opts.month)}.`);
          groups.forEach(g => { g.api = !!opts.api; });
          a.groups.push(...groups);
        } catch (err) { a.errors.push(`${f.name}: ${err.message}`); }
      }
      a.groups.sort((x, y) => String(x.workId).localeCompare(String(y.workId)) || String(x.month).localeCompare(String(y.month)));
      publishState();
      draw(target, w, works);
    };
    $("#autoFile").onchange = e => addSpott(e.target.files);
    $("#moveMonth").onchange = e => { ui.move.month = e.target.value; };
    $("#moveFetch").onclick = async e => {
      const mk = ui.move.month, btn = e.currentTarget;
      if (!/^\d{4}-\d{2}$/.test(mk)) { a.errors = ["Escolha o mês para buscar na Move."]; draw(target, w, works); return; }
      if (a.groups.some(g => g.api && g.month === mk && g.status === "pronto")) { a.errors = [`As recargas da Move de ${monthName(mk)} já estão na lista abaixo.`]; draw(target, w, works); return; }
      ui.move.busy = true; a.errors = [];
      btn.disabled = true; btn.textContent = "Buscando na Move…";
      try {
        const r = await moveCall(w, "report", { month: mk });
        const bin = Uint8Array.from(atob(r.file || ""), ch => ch.charCodeAt(0));
        const file = new File([bin], r.filename || `relatorio-recargas-move-api-${mk}.xlsx`, { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" });
        ui.move.busy = false;
        await addSpott([file], { month: mk, api: true });
        return;
      } catch (err) { a.errors = [`API da Move: ${err.message}`]; }
      ui.move.busy = false;
      if (location.hash.startsWith("#/importar")) draw(target, w, works);
    };
    // Conexão com a Move: consulta uma vez por sessão e só atualiza a linha da Move (sem redesenhar a tela).
    if (!ui.move.status && !ui.move.checking) {
      ui.move.checking = true;
      moveCall(w, "status").then(s => { ui.move.status = s; }).catch(err => { ui.move.status = { error: err.message }; })
        .finally(() => {
          ui.move.checking = false;
          const st = document.getElementById("moveState"), btn = document.getElementById("moveFetch");
          if (st) st.textContent = `Conexão com a Move: ${moveStateText()}`;
          if (btn && ui.move.status?.configured === false) btn.disabled = true;
        });
    }
    adrop.ondragover = e => { e.preventDefault(); adrop.style.background = "var(--uby-green-soft)"; };
    adrop.ondragleave = () => { adrop.style.background = ""; };
    adrop.ondrop = e => { e.preventDefault(); adrop.style.background = ""; addSpott(e.dataTransfer.files); };
    target.querySelectorAll("[data-auto-work]").forEach(el => el.onchange = async () => {
      const g = a.groups[+el.dataset.autoWork];
      if (el.value && !await UBY.confirm({ title: `Mandar para ${label(el.value)}?`, text: `${g.charges} recargas do Local "${g.local || "sem Local"}".\n\nO motor ainda confere o Local oficial de cada obra antes de gravar.`, ok: "Mandar" })) { el.value = g.workId; return; }
      g.workId = el.value; g.auto = false; g.how = el.value ? "Escolhido manualmente" : g.how; draw(target, w, works);
    });
    target.querySelectorAll("[data-auto-month]").forEach(el => el.onchange = () => { a.groups[+el.dataset.autoMonth].month = el.value; draw(target, w, works); });
    target.querySelectorAll("[data-auto-skip]").forEach(el => el.onclick = () => { a.groups[+el.dataset.autoSkip].status = "ignorado"; draw(target, w, works); });
    const aclear = $("#autoClear");
    if (aclear) aclear.onclick = () => { a.groups = []; a.errors = []; draw(target, w, works); };
    const arun = $("#autoRun");
    if (arun) arun.onclick = async () => {
      const robot = window.UBY_SPOTT_ROBOT === true;
      // Robô: o que não tem destino certo nunca é importado; fica para conferência manual.
      if (robot) a.groups.filter(g => g.status === "pronto" && (!g.auto || !g.workId || !g.month))
        .forEach(g => { g.status = "ignorado"; g.msg = "Sem destino certo: o robô não importa. Confira e importe manualmente."; });
      const todo = a.groups.filter(g => g.status === "pronto" && g.workId && g.month);
      if (!todo.length) {
        a.running = true; publishState();
        await cadastroDiario(robot);
        a.running = false;
        if (a.groups.length) await logRun(w, robot);
        publishState(); return;
      }
      const obras = new Set(todo.map(g => g.workId)).size;
      if (!robot && !await UBY.confirm({ title: `Importar ${todo.length} ${todo.length === 1 ? "planilha" : "planilhas"}?`, text: `${[...new Set(todo.map(g => g.platform))].join(" e ")} · ${obras} ${obras === 1 ? "obra" : "obras"} · consolidar no mês.\n\nRecarga que já está na base não duplica. Dá para desfazer no histórico de backups.`, ok: "Importar" })) return;
      if (job.running) { a.errors = ["Já há uma importação em andamento (veja o aviso no canto da tela). Espere terminar."]; draw(target, w, works); return; }
      a.running = true;
      let okCount = 0, idx = 0;
      jobStart(`Importando ${todo.length} ${todo.length === 1 ? "planilha" : "planilhas"}`, todo.length);
      for (const g of todo) {
        // Segue mesmo fora da tela de importação (segundo plano); o toast mostra o andamento.
        g.status = "importando"; draw(target, w, works);
        jobStep(`${g.platform} · ${g.local} · ${g.month}`, idx++);
        try {
          await selectWork(w, g.workId);
          ui.work = g.workId;
          const clash = g.api ? moveTimeClash(w, g) : "";
          if (clash) { g.status = "erro"; g.msg = clash; log(`${g.platform} ${g.local} ${g.month} → ${clash}`, "bad"); continue; }
          // Sem novidade: a obra já tem exatamente estas recargas (quantidade, kWh e R$)
          // deste Local no mês. Não grava de novo (cada gravação guarda um backup da base).
          // Raio: confere pela operadora (o motor grava o Local com o nome da obra, ex. "POSTO ROBERT KOCH").
          const k0 = localKey(w, g.local);
          // Com os ids do leitor, só as recargas desta planilha (os testes de 27/10 que contam em 01/11 vêm de outro arquivo).
          const inGroup = c => g.platform === "Raio"
            ? /^raio$/i.test(String(c.paymentType || "").trim()) && (!g.raioIds?.size || g.raioIds.has(c.id))
            : localKey(w, c.rawStation || c._sourceStation) === k0;
          const have = (w.eval("allCharges") || []).filter(c => inGroup(c) && w.chargeMonthKey(c) === g.month);
          const hk = have.reduce((t, c) => t + (Number(c.energyKWh) || 0), 0), hr = have.reduce((t, c) => t + (Number(c.revenue) || 0), 0);
          if (have.length === g.unique && Math.abs(hk - g.uEnergy) < 0.01 && Math.abs(hr - g.uRevenue) < 0.01) {
            g.status = "igual"; g.msg = `A obra já tem estas ${have.length} recargas (${fmt.kwh(hk)}, ${fmt.brl(hr)}). Nada a gravar.`;
            continue;
          }
          I().limparAviso();
          await I().importar([g.part], { month: g.month, mode: "merge" });
          const finished = true;
          let { msg, bad } = finished ? importOutcome(w) : { msg: "A gravação não terminou em 5 minutos. Confira a base antes de repetir.", bad: true };
          // Conferência: as recargas deste Local e mês precisam estar na obra de destino.
          if (!bad) {
            let found = 0;
            try { found = (w.eval("allCharges") || []).filter(c => inGroup(c) && w.chargeMonthKey(c) === g.month).length; } catch (_) {}
            const dup = g.charges - g.unique, dupNote = dup ? ` A planilha repete ${dup} linha(s) idêntica(s) (mesmo horário, energia e valor); cada uma conta como uma recarga só.` : "";
            if (found < g.unique) { bad = true; msg = `Importação incompleta: a planilha tem ${g.unique} recargas distintas e a obra ficou com ${found} deste Local no mês. Recarregue a página (F5) e importe de novo; se continuar, me avise.${dupNote}`; }
            else msg = `✓ ${found} recargas de ${g.local} conferidas em ${label(g.workId)} (${g.month}).${dupNote} ${msg}`;
          }
          g.status = bad ? "erro" : "ok"; g.msg = msg;
          if (!bad) okCount++;
          log(`${g.platform} ${g.local} ${g.month} → ${msg}`, bad ? "bad" : "ok");
        } catch (err) { g.status = "erro"; g.msg = err.message; log(`${g.platform} ${g.local} ${g.month} → ${err.message}`, "bad"); }
      }
      // Antes de encerrar o trabalho: o robô fecha a página quando a rodada termina.
      jobStep("Conferindo o cadastro de clientes", todo.length);
      await cadastroDiario(robot);
      a.running = false;
      const problems = todo.filter(g => g.status === "erro").length, same = todo.filter(g => g.status === "igual").length;
      job.done = todo.length;
      jobEnd(problems ? `Importação terminou com ${problems} problema(s)` : "Importação concluída",
        `${okCount} gravada(s)${same ? `, ${same} já estava(m) na base` : ""}${problems ? `, ${problems} com problema — veja em Importar` : ""}.`, problems > 0);
      await logRun(w, robot);
      publishState();
      if (okCount) { refreshPanels(); log(`Importação automática: ${okCount} de ${todo.length} planilha(s) gravadas. Painéis atualizados.`, "ok"); }
      draw(target, w, works);
    };
  }

  UBY.register("importar", { render });

  // ---- Selo "Plataformas ✓ há X min" na barra do topo (todas as telas, celular incluso) ----
  // Lê a última rodada registrada por logRun. Amarelo se passou de 2 h sem rodada
  // (o agendamento do GitHub pode atrasar/pular); vermelho se a última teve problema.
  async function paintRobotPill() {
    const anchor = document.getElementById("dataStatus");
    let sb = null;
    try { sb = window.UBY_SUPABASE?.client?.(); } catch (_) {}
    if (!anchor || !sb) return false;
    // Spott e Raio sobem sozinhas (robô): o selo mostra a mais atrasada das duas e fica vermelho se qualquer
    // rodada teve problema. Sem rodada da Raio registrada, vale só a da Spott.
    const last = ent => { let q = sb.from("app_audit_log").select("created_at,resumo").eq("acao", "importacao_automatica"); q = ent === "raio" ? q.eq("entidade_id", "raio") : q.neq("entidade_id", "raio"); return q.order("created_at", { ascending: false }).limit(1); };
    const [sp, ra] = await Promise.all([last("spott"), last("raio")]);
    let pill = document.getElementById("robotStatus");
    const runs = [["Spott", sp], ["Raio", ra]].filter(([, res]) => !res.error && res.data?.length)
      .map(([name, res]) => { const at = new Date(res.data[0].created_at); return { name, r: res.data[0].resumo || {}, at, min: Math.max(0, Math.round((Date.now() - at) / 60000)) }; });
    if (!runs.length) { if (pill) pill.remove(); return true; }
    const agoOf = m => m < 60 ? `há ${m} min` : m < 48 * 60 ? `há ${Math.floor(m / 60)} h` : `há ${Math.floor(m / 1440)} dias`;
    const min = Math.max(...runs.map(x => x.min));
    const ago = agoOf(min);
    const bad = runs.some(x => x.r.ok === false);
    const cls = bad ? "err" : min > 120 ? "warn" : "";
    const icon = bad ? "✗" : min > 120 ? "⚠" : "✓";
    const locais = runs.flatMap(x => (x.r.locais || []).map(l => `${x.name} · ${l.local}: ${l.status === "igual" ? "sem novidade" : l.status}`)).join("\n");
    if (!pill) {
      pill = document.createElement("a");
      pill.id = "robotStatus";
      pill.href = "#/importar";
      anchor.insertAdjacentElement("afterend", pill);
    }
    // Aparece também no celular (só o ícone e o tempo; o nome fica para a tela larga).
    pill.className = `pill robot-pill ${cls}`;
    pill.style.textDecoration = "none";
    pill.title = "Última importação automática das plataformas:\n" + runs.map(x => `${x.name} (${x.r.origem === "robo" ? "robô" : "manual"}): ${x.at.toLocaleString("pt-BR")} · ${agoOf(x.min)}` +
      (x.r.ok === false ? ` — ${x.r.problemas} ponto(s) para conferir` : " — tudo conferido")).join("\n") + (locais ? `\n\n${locais}` : "");
    pill.setAttribute("aria-label", `Recargas das plataformas atualizadas ${ago}`);
    pill.innerHTML = `<i class="dot"></i><span><span class="rp-name">Plataformas </span>${icon} <span class="rp-ha">há </span>${esc(ago.replace(/^há /, ""))}</span>`;
    return true;
  }
  (function watchRobot() {
    let tries = 0;
    const first = setInterval(() => {
      paintRobotPill().then(done => { if (done || ++tries > 60) clearInterval(first); }).catch(() => { if (++tries > 60) clearInterval(first); });
    }, 5000);
    setInterval(() => { paintRobotPill().catch(() => {}); }, 5 * 60000);
  })();
})();
