/*
  Extrato bancário: leitura (planilha/CSV em linhas, ou OFX) e conferência com as contas.
  Puro (sem DOM, sem gravação) — usado pela aba Parâmetros · Pagamentos e pelos testes.

  Transação: { id, date "AAAA-MM-DD", type, description, amount (negativo = saída) }.
  Conta: { key, name, supplier, category, amount, due, paidAt, paid, station }.
  links: { [transação]: { bill: key } | { ignore: true, note } } — vínculos feitos à mão.
*/
(function (global) {
  "use strict";
  const r2 = v => Math.round((Number(v) || 0) * 100) / 100;
  const norm = s => String(s || "").normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/�/g, "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
  const DAY = 86400000;
  const toDate = iso => new Date(`${iso}T12:00:00`);
  const days = (a, b) => Math.round((toDate(a) - toDate(b)) / DAY);

  // "1.234,56", "-R$ 1.234,56", 1234.56 → número
  function num(v) {
    if (typeof v === "number") return v;
    let s = String(v ?? "").replace(/\s|R\$| /g, "");
    if (!s) return NaN;
    const neg = /^-|^\(.*\)$|-$/.test(s);
    s = s.replace(/[()\-+]/g, "");
    if (/,\d{1,2}$/.test(s)) s = s.replace(/\./g, "").replace(",", ".");
    else s = s.replace(/,/g, "");
    const n = Number(s);
    return Number.isFinite(n) ? (neg ? -n : n) : NaN;
  }
  // "16/06/2026", "2026-06-16", serial do Excel → "AAAA-MM-DD"
  function isoDate(v) {
    if (v instanceof Date && !Number.isNaN(v.getTime())) return `${v.getFullYear()}-${String(v.getMonth() + 1).padStart(2, "0")}-${String(v.getDate()).padStart(2, "0")}`;
    if (typeof v === "number" && v > 20000 && v < 80000) { const d = new Date(Math.round((v - 25569) * DAY)); return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}-${String(d.getUTCDate()).padStart(2, "0")}`; }
    const s = String(v ?? "").trim();
    // dd/mm/aaaa (Inter, Itaú…) ou dd-mm-aaaa (Mercado Pago)
    let m = s.match(/^(\d{1,2})[\/-](\d{1,2})[\/-](\d{4}|\d{2})(?!\d)/);
    if (m) { const y = m[3].length === 2 ? `20${m[3]}` : m[3]; return `${y}-${m[2].padStart(2, "0")}-${m[1].padStart(2, "0")}`; }
    m = s.match(/^(\d{4})-(\d{2})-(\d{2})/) || s.match(/^(\d{4})(\d{2})(\d{2})/);
    return m ? `${m[1]}-${m[2]}-${m[3]}` : "";
  }

  // Ids estáveis: data|valor|descrição|ordem entre iguais no mesmo arquivo (reimportar não duplica).
  function withIds(list) {
    const seen = new Map();
    return list.map(t => {
      const base = `${t.date}|${t.amount.toFixed(2)}|${norm(t.description).slice(0, 40)}`;
      const n = (seen.get(base) || 0) + 1;
      seen.set(base, n);
      return { ...t, id: `${base}|${n}` };
    });
  }

  // Stripe (Saldo → Exportar, "balance_history.csv"): id, Type, Source, Amount, Fee, Net, Currency, Created (UTC),
  // Available On (UTC). Cada lançamento entra pela data em que fica disponível (= dia em que a Raio considera o
  // repasse pago); valor líquido (Net). "payment" é o cartão da Raio repassado; "payout" é o saque para o banco.
  // O tipo começa com "Stripe " (é assim que returnedPairs reconhece os saques).
  const STRIPE_TYPES = { payment: "repasse Raio (cartão)", payout: "saque para o banco", payout_failure: "saque devolvido",
    payout_cancel: "saque cancelado", refund: "estorno", payment_refund: "estorno", adjustment: "ajuste", stripe_fee: "tarifa" };
  function parseStripe(rows, head) {
    const h = rows[head].map(c => norm(c)), at = re => h.findIndex(c => re.test(c));
    const col = { id: at(/^id$/), type: at(/^type$/), src: at(/^source$/), net: at(/^net$/), amt: at(/^amount$/), cur: at(/^currency$/), avail: at(/^available on/), created: at(/^created/) };
    const out = [];
    for (let i = head + 1; i < rows.length; i++) {
      const r = rows[i] || [];
      const date = isoDate(r[col.avail >= 0 ? col.avail : col.created]);
      const kind = String(r[col.type] ?? "").trim().toLowerCase();
      const amount = Number(String(r[col.net >= 0 ? col.net : col.amt] ?? "").replace(/,/g, ""));
      if (!date || !kind || !Number.isFinite(amount) || amount === 0) continue;
      const src = String(r[col.src] ?? r[col.id] ?? "").trim();
      out.push({ date, type: `Stripe ${kind}`, description: `Stripe ${STRIPE_TYPES[kind] || kind} ${src}`.trim(), amount: r2(amount), ...(src ? { ref: src } : {}) });
    }
    if (!out.length) throw new Error("O extrato da Stripe não tem lançamentos.");
    const dates = out.map(t => t.date).sort();
    const cur = col.cur >= 0 ? String((rows[head + 1] || [])[col.cur] || "").toUpperCase() : "";
    return { meta: { bank: "Stripe", account: cur && cur !== "BRL" ? cur : "", from: dates[0], to: dates.at(-1) }, transactions: withIds(out) };
  }
  const isStripeHead = cells => ["id", "type", "net", "available on utc"].every(k => cells.includes(k));

  // Planilha/CSV em linhas (array de arrays). Acha o cabeçalho (Data + Entradas/Saídas ou Valor).
  function parseRows(rows) {
    for (let i = 0; i < Math.min(rows.length, 10); i++) if (isStripeHead((rows[i] || []).map(c => norm(c)))) return parseStripe(rows, i);
    const meta = {};
    let head = -1, col = {};
    const cellText = (row, re) => String((row || []).find(c => re.test(String(c || ""))) || "");
    for (let i = 0; i < Math.min(rows.length, 60); i++) {
      const cells = (rows[i] || []).map(c => norm(c));
      const line = cells.join(" | ");
      if (!meta.bank && /\bbanco\b/.test(line)) meta.bank = cellText(rows[i], /banco/i).replace(/^.*?:\s*/, "");
      if (!meta.account && /\bconta\s*\d/.test(line)) meta.account = cellText(rows[i], /conta/i).replace(/^conta\s*:?\s*/i, "");
      if (!meta.holder && /titular/.test(line)) meta.holder = cellText(rows[i], /titular/i).replace(/^.*?:\s*/, "");
      const idx = re => cells.findIndex(c => re.test(c));
      // Cabeçalhos em português ou o do Mercado Pago (RELEASE_DATE, TRANSACTION_TYPE, TRANSACTION_NET_AMOUNT).
      const d = idx(/^data( do lancamento| lancamento| movimento)?$|^release date$/);
      if (d < 0) continue;
      const ent = idx(/^(entradas?|creditos?|valor credito)$/), sai = idx(/^(saidas?|debitos?|valor debito)$/), val = idx(/^valor( r)?$|^montante$|^transaction net amount$/);
      if (ent < 0 && sai < 0 && val < 0) continue;
      head = i;
      // Descrição: a primeira coluna Descrição/Histórico/Lançamento (como sempre foi, para os ids dos extratos já
      // anexados não mudarem). Se essa for a própria coluna da data ("Data Lançamento" do Inter), usa a Descrição
      // e o Histórico vira o tipo ("Pix recebido", "Transferência recebida").
      const other = re => cells.findIndex((c, j) => j !== d && re.test(c));
      let desc = idx(/descri|histori|lancamento|detalhe|memo/), type = idx(/^tipo/);
      if (desc === d) { desc = other(/descri/); if (desc < 0) desc = other(/histori|lancamento|detalhe|memo/); else if (type < 0) type = other(/histori/); }
      if (desc < 0) desc = other(/^transaction type$/);
      col = { date: d, type, desc, ent, sai, val };
      break;
    }
    if (head < 0) throw new Error("Não achei o cabeçalho do extrato (coluna Data e Entradas/Saídas ou Valor).");
    const out = [];
    for (let i = head + 1; i < rows.length; i++) {
      const r = rows[i] || [];
      const date = isoDate(r[col.date]);
      if (!date) continue;
      const type = col.type >= 0 ? String(r[col.type] ?? "").trim() : "";
      const rawDesc = col.desc >= 0 ? String(r[col.desc] ?? "") : "";
      if (/saldo/i.test(type) || /^saldo/i.test(rawDesc)) continue;
      let amount = NaN;
      if (col.val >= 0) amount = num(r[col.val]);
      else {
        const e = col.ent >= 0 ? num(r[col.ent]) : NaN, s = col.sai >= 0 ? num(r[col.sai]) : NaN;
        if (Number.isFinite(e) && e !== 0) amount = Math.abs(e);
        else if (Number.isFinite(s) && s !== 0) amount = -Math.abs(s);
      }
      if (!Number.isFinite(amount) || amount === 0) continue;
      const description = rawDesc.replace(/�/g, "").trim() || type;
      out.push({ date, type, description, amount: r2(amount) });
    }
    if (!out.length) throw new Error("O extrato não tem lançamentos reconhecíveis.");
    const dates = out.map(t => t.date).sort();
    return { meta: { ...meta, from: dates[0], to: dates.at(-1) }, transactions: withIds(out) };
  }

  // CSV lido aqui mesmo (o leitor de planilhas tratava "115,10" como 11510 e trocava dia/mês).
  // Separador ";" ou "," (o que aparecer mais no cabeçalho), aspas respeitadas; tudo vira texto.
  function parseCSV(text) {
    const src = String(text || "").replace(/^﻿/, "");
    const firstLines = src.split(/\r?\n/).slice(0, 15).join("\n");
    const count = c => firstLines.split(c).length - 1;
    const sep = [";", "\t", ","].sort((a, b) => count(b) - count(a))[0];
    const rows = [];
    let row = [], cell = "", q = false;
    for (let i = 0; i < src.length; i++) {
      const ch = src[i];
      if (q) { if (ch === '"') { if (src[i + 1] === '"') { cell += '"'; i++; } else q = false; } else cell += ch; continue; }
      if (ch === '"') q = true;
      else if (ch === sep) { row.push(cell); cell = ""; }
      else if (ch === "\n") { row.push(cell.replace(/\r$/, "")); rows.push(row); row = []; cell = ""; }
      else cell += ch;
    }
    if (cell || row.length) { row.push(cell.replace(/\r$/, "")); rows.push(row); }
    return parseRows(rows.map(r => r.map(c => c.trim() === "" ? null : c.trim())));
  }

  function parseOFX(text) {
    const tag = (blk, t) => ((blk.match(new RegExp(`<${t}>([^<\\r\\n]*)`, "i")) || [])[1] || "").trim();
    const out = [...String(text).matchAll(/<STMTTRN>([\s\S]*?)(?=<\/STMTTRN>|<STMTTRN>|<\/BANKTRANLIST>)/gi)].map(m => {
      const b = m[1];
      return { date: isoDate(tag(b, "DTPOSTED").slice(0, 8)), type: tag(b, "TRNTYPE"), description: tag(b, "MEMO") || tag(b, "NAME"), amount: r2(num(tag(b, "TRNAMT").replace(",", "."))) };
    }).filter(t => t.date && Number.isFinite(t.amount) && t.amount !== 0);
    if (!out.length) throw new Error("O arquivo OFX não tem lançamentos.");
    const dates = out.map(t => t.date).sort();
    return { meta: { bank: tag(text, "ORG") || tag(text, "BANKID"), account: tag(text, "ACCTID"), from: dates[0], to: dates.at(-1) }, transactions: withIds(out) };
  }

  // Junta um extrato novo aos já guardados (sem duplicar lançamentos de períodos sobrepostos).
  function merge(payload, parsed, fileName) {
    const p = { statements: [], transactions: [], links: {}, ...(payload || {}) };
    const id = `st-${Date.now().toString(36)}`;
    const have = new Set(p.transactions.map(t => t.id));
    const fresh = parsed.transactions.filter(t => !have.has(t.id)).map(t => ({ ...t, statementId: id }));
    p.transactions = p.transactions.concat(fresh).sort((a, b) => a.date.localeCompare(b.date));
    p.statements = p.statements.concat({ id, fileName: fileName || "", bank: parsed.meta.bank || "", account: parsed.meta.account || "", from: parsed.meta.from, to: parsed.meta.to, importedAt: new Date().toISOString(), count: parsed.transactions.length, added: fresh.length });
    return { payload: p, added: fresh.length, total: parsed.transactions.length };
  }

  // Origem das entradas (para o resumo de recebimentos e a emissão das NFs por fornecedor).
  // Fornecedores de recebimento (operadoras/plataformas que repassam o faturamento das recargas):
  // para entrar um novo, basta uma linha aqui (nome + padrão da descrição no extrato, já normalizada).
  //  - Raio (RK, desde nov/2026). Extratos de nov/2026: Inter "Pix recebido: Cp :10573521-RAIO CHARGE LTDA" e
  //    Mercado Pago "Pix recebido RAIO CHARGE" (Pix D+1, 3%); desde 19/11 os pagamentos com cartão da Raio
  //    chegam por operação como "Transferencia recebida ... STRIPE BRASIL SOLUCOES DE PAGAMENTO".
  // payer: tomador da NF (razão social como aparece no extrato).
  const PROVIDERS = Object.freeze([
    { name: "Move", re: /move solu/, payer: "Move Soluções em Eletromobilidade" },
    { name: "Spott", re: /spott/, payer: "Spott Tecnologia Ltda" },
    { name: "Raio", re: /\braio\b|stripe/, payer: "Raio Charge Ltda", note: "Pix da Raio e cartão repassado pela Stripe" } // Pix da Raio Charge e cartão da Raio (Stripe)
  ]);
  // Ordem das colunas/opções: fornecedores, cartão, depois o que não é faturamento.
  const INFLOW_SOURCES = Object.freeze(["Spott", "Move", "Raio", "Cartão (vendas)", "Rendimentos", "Outras entradas", "Não é da UBY (devolver)"]);
  // O que é faturamento da UBY (base dos impostos e das NFs).
  const REVENUE_SOURCES = Object.freeze(["Spott", "Move", "Raio", "Cartão (vendas)"]);
  function inflowSource(t) {
    const d = norm(`${t.type} ${t.description}`);
    const p = PROVIDERS.find(x => x.re.test(d));
    if (p) return p.name;
    if (/credito (visa|master|elo|amex|hiper)|debito (visa|master|elo)|vendas/.test(d)) return "Cartão (vendas)";
    if (/rendimento/.test(d)) return "Rendimentos";
    return "Outras entradas";
  }

  // Base estável de uma conta (sem o mês), para lembrar "esta descrição do banco paga esta conta".
  const billBase = b => String(b.billId || b.costId || String(b.key || "").split("|")[0]);

  // Saída que o banco devolveu (conta de destino com erro): o dinheiro voltou como entrada, mesmo favorecido e
  // mesmo valor, no mesmo dia ou até 10 dias depois. As duas pontas se anulam: nem a saída pede conta, nem a
  // entrada conta como recebimento. Vínculo manual numa saída vale mais que a detecção (ela fica como está).
  // Devolve { out: Set de ids de saídas devolvidas, inn: Set de ids das entradas de devolução }.
  function returnedPairs(transactions, links = {}) {
    const out = new Set(), inn = new Set();
    const list = transactions || [];
    const back = t => /enviad|estorn|devol/.test(norm(t.type));
    list.filter(t => t.amount > 0 && back(t)).forEach(c => {
      const who = norm(c.description);
      const o = list.find(t => t.amount < 0 && !out.has(t.id) && !links[t.id] && norm(t.description) === who
        && r2(-t.amount) === r2(c.amount) && days(c.date, t.date) >= 0 && days(c.date, t.date) <= 10);
      if (o) { out.add(o.id); inn.add(c.id); }
    });
    // Saque da Stripe para o banco: transferência entre contas da própria UBY (a venda já entrou como "payment" no
    // extrato da Stripe). O saque não pede conta e o crédito "STRIPE" no banco (mesmo valor, de 3 dias antes a 5
    // depois da data do saque) não conta de novo como recebimento. Saque devolvido/cancelado também não é receita.
    const stripe = t => /^stripe /.test(norm(t.type));
    list.filter(t => stripe(t) && /payout/.test(norm(t.type)) && !links[t.id]).forEach(po => {
      if (po.amount > 0) { inn.add(po.id); return; }
      out.add(po.id);
      const c = list.find(t => t.amount > 0 && !stripe(t) && !inn.has(t.id) && !links[t.id]?.source && /stripe/.test(norm(`${t.type} ${t.description}`))
        && r2(t.amount) === r2(-po.amount) && days(t.date, po.date) >= -3 && days(t.date, po.date) <= 5);
      if (c) inn.add(c.id);
    });
    return { out, inn };
  }

  // Conferência. Casa cada saída (ou grupo de saídas ao mesmo favorecido em até 3 dias) com
  // uma conta (ou com contas do mesmo fornecedor que somam o mesmo valor), por valor e data.
  // rules: { [descrição normalizada]: [base da conta…] } — aprendido com as confirmações.
  // Cada saída sai com state: "conciliado" (confirmada/paga), "confirmar" (sugestão), "sem-conta" ou "ignorado".
  function reconcile(transactions, bills, links = {}, rules = {}) {
    const ret = returnedPairs(transactions, links);
    const outs = transactions.filter(t => t.amount < 0 && !ret.out.has(t.id)).map(t => ({ ...t, value: r2(-t.amount), who: norm(t.description) }));
    const byKey = new Map(bills.map(b => [b.key, b]));
    const billTx = new Map(), txBill = new Map(), ignored = new Map();
    const link = (txs, keys, how) => {
      keys.forEach(k => billTx.set(k, (billTx.get(k) || []).concat(txs.map(t => t.id))));
      txs.forEach(t => txBill.set(t.id, { keys, how }));
    };
    // 1) vínculos manuais
    outs.forEach(t => {
      const l = links[t.id];
      if (!l) return;
      if (l.ignore) ignored.set(t.id, l.note || "");
      else if (l.bill && byKey.has(l.bill)) link([t], [l.bill], "manual");
    });
    const freeTx = () => outs.filter(t => !txBill.has(t.id) && !ignored.has(t.id));
    const freeBills = () => bills.filter(b => !billTx.has(b.key) && b.amount > 0);
    const ref = b => b.paidAt || b.due;
    const near = (t, b) => { const d = days(t.date, ref(b)); return b.paidAt ? Math.abs(d) <= 10 : d >= -20 && d <= 45; };
    const learned = (t, b) => (rules[t.who] || []).includes(billBase(b));
    const similar = (t, b) => learned(t, b) || norm(`${b.supplier} ${b.name}`).split(" ").filter(x => x.length >= 4).some(x => t.who.includes(x));
    const score = (t, b) => Math.abs(days(t.date, ref(b))) - (similar(t, b) ? 30 : 0);
    // 2) uma saída = uma conta (valor exato, até 2 centavos)
    freeBills().slice().sort((a, b) => b.amount - a.amount).forEach(b => {
      const c = freeTx().filter(t => Math.abs(t.value - b.amount) <= 0.02 && near(t, b)).sort((x, y) => score(x, b) - score(y, b))[0];
      if (c) link([c], [b.key], "auto");
    });
    // 2b) valor próximo (até 2% ou R$ 5) com nome parecido (ex.: pagou 482,03 de 483,04 ao "Posto Central")
    freeBills().slice().sort((a, b) => b.amount - a.amount).forEach(b => {
      const tol = Math.max(Math.min(b.amount * 0.02, 5), 0.02);
      const c = freeTx().filter(t => Math.abs(t.value - b.amount) <= tol && near(t, b) && similar(t, b)).sort((x, y) => Math.abs(x.value - b.amount) - Math.abs(y.value - b.amount))[0];
      if (c) link([c], [b.key], "aproximado");
    });
    // 2c) sugestão: mesmo favorecido (nome parecido ou já confirmado antes) e valor até 10% diferente
    // (desconto, juros, mês proporcional — ex.: internet de 120,00 paga com 115,10). Sempre pede confirmação.
    freeBills().slice().sort((a, b) => b.amount - a.amount).forEach(b => {
      const tol = Math.min(Math.max(b.amount * 0.10, 3), 300);
      const c = freeTx().filter(t => Math.abs(t.value - b.amount) <= tol && near(t, b) && similar(t, b))
        .sort((x, y) => Math.abs(x.value - b.amount) - Math.abs(y.value - b.amount) || Math.abs(days(x.date, ref(b))) - Math.abs(days(y.date, ref(b))))[0];
      if (c) link([c], [b.key], "sugerido");
    });
    // 3) grupos de saídas ao mesmo favorecido (até 3 dias) = uma conta ou contas do mesmo fornecedor
    const groups = [];
    freeTx().sort((a, b) => a.date.localeCompare(b.date)).forEach(t => {
      const g = groups.find(x => x.who === t.who && days(t.date, x.list[0].date) <= 3);
      if (g) g.list.push(t); else groups.push({ who: t.who, list: [t] });
    });
    groups.filter(g => g.list.length > 1).forEach(g => {
      const total = r2(g.list.reduce((s, t) => s + t.value, 0));
      const first = g.list[0];
      const cands = freeBills().filter(b => near(first, b) || near(g.list.at(-1), b) || (b.due && days(first.date, b.due) >= 0 && days(first.date, b.due) <= 75));
      const one = cands.filter(b => Math.abs(b.amount - total) <= 0.02).sort((x, y) => score(first, x) - score(first, y))[0];
      if (one) { link(g.list, [one.key], "grupo"); return; }
      const bySupplier = new Map();
      cands.forEach(b => { const k = norm(b.supplier || b.name); bySupplier.set(k, (bySupplier.get(k) || []).concat(b)); });
      for (const list of bySupplier.values()) {
        const L = list.slice(0, 8);
        for (let mask = 3; mask < (1 << L.length); mask++) {
          if ((mask & (mask - 1)) === 0) continue;
          const pick = L.filter((_, i) => mask & (1 << i));
          if (pick.length > 3) continue;
          if (Math.abs(r2(pick.reduce((s, b) => s + b.amount, 0)) - total) <= 0.02) { link(g.list, pick.map(b => b.key), "grupo"); return; }
        }
      }
    });
    // Resultado por conta
    const txById = new Map(outs.map(t => [t.id, t]));
    const billRows = bills.map(b => {
      const tx = (billTx.get(b.key) || []).map(id => txById.get(id));
      const sharedWith = tx.length ? (txBill.get(tx[0].id)?.keys || []).filter(k => k !== b.key) : [];
      const paidTotal = r2(tx.reduce((s, t) => s + t.value, 0));
      const expected = r2([b.key, ...sharedWith].map(k => byKey.get(k)).filter(Boolean).reduce((s, x) => s + x.amount, 0));
      const diff = tx.length ? r2(paidTotal - expected) : 0;
      const status = !tx.length ? (b.paid ? "sem-extrato" : "aberto") : Math.abs(diff) > 0.009 ? "diferenca" : b.paid ? "conferido" : "pago-nao-marcado";
      return { ...b, status, tx, paidTotal, diff, sharedWith, bankDate: tx.map(t => t.date).sort().at(-1) || "", how: tx.length ? txBill.get(tx[0].id).how : "" };
    });
    // Pista para saída sem conta: conta parecida pelo nome (ou já confirmada antes), mesmo se o valor
    // não bate — serve para lançar a conta nova já preenchida (ex.: internet do Aurora, mês proporcional).
    const hintFor = t => {
      const c = bills.filter(b => similar(t, b)).sort((a, b) => (learned(t, a) ? 0 : 1) - (learned(t, b) ? 0 : 1) || Math.abs(a.amount - t.value) - Math.abs(b.amount - t.value))[0];
      return c ? { key: c.key, name: c.name, supplier: c.supplier || "", category: c.category || "", station: c.station || "", workId: c.workId || "", amount: c.amount } : null;
    };
    const txRows = outs.map(t => {
      const keys = txBill.get(t.id)?.keys || [], how = txBill.get(t.id)?.how || "";
      const allPaid = keys.length && keys.every(k => byKey.get(k)?.paid);
      const state = ignored.has(t.id) ? "ignorado" : !keys.length ? "sem-conta" : how === "manual" || allPaid ? "conciliado" : "confirmar";
      const expected = r2(keys.reduce((s, k) => s + (byKey.get(k)?.amount || 0), 0));
      // Conta paga em partes (vários lançamentos para a mesma conta): compara a soma das partes.
      const group = keys.length === 1 ? (billTx.get(keys[0]) || [t.id]) : [t.id];
      const groupTotal = r2(group.reduce((s, id) => s + (txById.get(id)?.value || 0), 0));
      return { ...t, bills: keys, how, state, expected, parts: group.length, groupTotal, diff: keys.length ? r2(groupTotal - expected) : 0, ignored: ignored.has(t.id), note: ignored.get(t.id) || "",
        hint: state === "sem-conta" ? hintFor(t) : null };
    });
    return { bills: billRows, outflows: txRows, unmatched: txRows.filter(t => !t.bills.length && !t.ignored), returned: transactions.filter(t => ret.out.has(t.id) || ret.inn.has(t.id)) };
  }

  // Entradas por mês e origem. links[id].source corrige a origem à mão (ex.: repasse da Spott que
  // chegou por outra conta).
  function inflowList(transactions, links = {}) {
    const ret = returnedPairs(transactions, links);
    return (transactions || []).filter(t => t.amount > 0 && !ret.inn.has(t.id))
      .map(t => ({ ...t, source: links[t.id]?.source || inflowSource(t) }))
      .sort((a, b) => a.date.localeCompare(b.date));
  }
  function inflows(transactions, links = {}) {
    const out = {};
    inflowList(transactions, links).forEach(t => {
      const mk = t.date.slice(0, 7), src = t.source;
      out[mk] = out[mk] || {};
      out[mk][src] = r2((out[mk][src] || 0) + t.amount);
    });
    return out;
  }
  // Recebido por fornecedor num mês (para as NFs): quantos lançamentos, total e as datas.
  // Texto pronto para mandar ao contador: uma NF por fornecedor no mês (valor recebido na conta).
  function nfText(groups, monthLabel) {
    const brl2 = v => `R$ ${Number(v).toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
    const label = g => { const p = PROVIDERS.find(x => x.name === g.source); return p ? `${p.payer} (${p.name})` : g.source === "Cartão (vendas)" ? "Vendas no cartão (consumidor final)" : g.source; };
    const lines = groups.map(g => { const p = PROVIDERS.find(x => x.name === g.source);
      return `• ${label(g)}: ${brl2(g.total)} (${g.count} recebimento${g.count > 1 ? "s" : ""}${p?.note ? `: ${p.note}` : ""})`; });
    const total = groups.reduce((a, g) => a + g.total, 0);
    return [`NFs a emitir · ${monthLabel} (valores recebidos na conta)`, ...lines, `Total: ${brl2(total)}`].join("\n");
  }
  function inflowsByProvider(transactions, links = {}, month) {
    const by = {};
    inflowList(transactions, links).filter(t => t.date.slice(0, 7) === month && REVENUE_SOURCES.includes(t.source)).forEach(t => {
      const g = by[t.source] = by[t.source] || { source: t.source, count: 0, total: 0, entries: [] };
      g.count++; g.total = r2(g.total + t.amount); g.entries.push(t);
    });
    return REVENUE_SOURCES.filter(s => by[s]).map(s => by[s]).concat(Object.values(by).filter(g => !REVENUE_SOURCES.includes(g.source)));
  }

  // Remove um extrato anexado (ex.: lido errado) e os lançamentos que ele trouxe, com os vínculos deles.
  function removeStatement(payload, statementId) {
    const p = { statements: [], transactions: [], links: {}, ...(payload || {}) };
    const gone = new Set(p.transactions.filter(t => t.statementId === statementId).map(t => t.id));
    const links = Object.fromEntries(Object.entries(p.links || {}).filter(([id]) => !gone.has(id)));
    return { payload: { ...p, statements: p.statements.filter(s => s.id !== statementId), transactions: p.transactions.filter(t => !gone.has(t.id)), links }, removed: gone.size };
  }

  // ---------- Impostos projetados sobre o recebido (Lucro Presumido, serviços) ----------
  // Uma linha de conta por guia, calculada sobre o que entrou na conta (Spott, Move, cartão):
  //   PIS/COFINS: mensal, 0,65% + 3% do recebido no mês, vence dia 25 do mês seguinte (ou no dia útil anterior);
  //   IRPJ/CSLL: trimestral, base presumida de 32% (15% + 9%; + adicional de 10% do que passar de R$ 60 mil
  //   por trimestre), vence no último dia útil do mês seguinte ao trimestre.
  // Só a partir de TAX.from: antes disso valem as guias reais já emitidas.
  const TAX = Object.freeze({ from: "2026-10", pis: 0.0065, cofins: 0.03, presumption: 0.32, irpj: 0.15, csll: 0.09,
    adicionalAbove: 60000, adicional: 0.10, sources: REVENUE_SOURCES });
  const MES = ["jan", "fev", "mar", "abr", "mai", "jun", "jul", "ago", "set", "out", "nov", "dez"];
  const brl = v => Number(v).toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  // Feriados nacionais em que o banco não abre (fixos + Carnaval, Sexta-feira Santa e Corpus Christi).
  const FIXED_HOLIDAYS = ["01-01", "04-21", "05-01", "09-07", "10-12", "11-02", "11-15", "11-20", "12-25"];
  function easter(y) {
    const a = y % 19, b = Math.floor(y / 100), c = y % 100, h = (19 * a + b - Math.floor(b / 4) - Math.floor((b - Math.floor((b + 8) / 25) + 1) / 3) + 15) % 30;
    const l = (32 + 2 * (b % 4) + 2 * Math.floor(c / 4) - h - c % 4) % 7, m = Math.floor((a + 11 * h + 22 * l) / 451), n = h + l - 7 * m + 114;
    return Date.UTC(y, Math.floor(n / 31) - 1, n % 31 + 1);
  }
  function isBankHoliday(dt) {
    if (FIXED_HOLIDAYS.includes(dt.toISOString().slice(5, 10))) return true;
    return [-48, -47, -2, 60].includes(Math.round((dt.getTime() - easter(dt.getUTCFullYear())) / 86400000));
  }
  function backToBusinessDay(y, m, d) {
    const dt = new Date(Date.UTC(y, m - 1, d));
    while (dt.getUTCDay() === 0 || dt.getUTCDay() === 6 || isBankHoliday(dt)) dt.setUTCDate(dt.getUTCDate() - 1);
    return dt.toISOString().slice(0, 10);
  }
  const nextMonth = (y, m) => m === 12 ? [y + 1, 1] : [y, m + 1];

  function taxPlan(transactions, links = {}, cfg = {}) {
    const t = { ...TAX, ...cfg };
    const byMonth = {};
    const ret = returnedPairs(transactions, links);
    (transactions || []).filter(x => x.amount > 0 && !ret.inn.has(x.id)).forEach(x => {
      const mk = String(x.date).slice(0, 7);
      if (mk < t.from) return;
      const src = links[x.id]?.source || inflowSource(x);
      if (!t.sources.includes(src)) return;
      byMonth[mk] = r2((byMonth[mk] || 0) + x.amount);
    });
    const lines = [];
    const quarters = {};
    Object.keys(byMonth).sort().forEach(mk => {
      const [y, m] = mk.split("-").map(Number), base = byMonth[mk];
      const [ny, nm] = nextMonth(y, m);
      lines.push({ id: `ptaxauto-pc-${mk}`, kind: "pc", period: mk, base, amount: r2(r2(base * t.pis) + r2(base * t.cofins)),
        name: `PIS/COFINS · ${MES[m - 1]}/${y} (${brl((t.pis + t.cofins) * 100)}% do recebido)`,
        supplier: `Receita Federal · sobre R$ ${brl(base)} recebidos em ${MES[m - 1]}/${y}`, category: "Impostos", dueDate: backToBusinessDay(ny, nm, 25) });
      const q = Math.ceil(m / 3), qk = `${y}-Q${q}`;
      quarters[qk] = quarters[qk] || { y, q, base: 0 };
      quarters[qk].base = r2(quarters[qk].base + base);
    });
    const warnings = [];
    Object.entries(quarters).sort().forEach(([qk, { y, q, base }]) => {
      const presumed = base * t.presumption;
      const adicional = presumed > t.adicionalAbove ? r2((presumed - t.adicionalAbove) * t.adicional) : 0;
      if (adicional) warnings.push(`${q}º tri/${y}: base presumida acima de R$ 60 mil, com adicional de IRPJ de R$ ${brl(adicional)}.`);
      const [ny, nm] = nextMonth(y, q * 3);
      const lastDay = new Date(Date.UTC(ny, nm, 0)).getUTCDate();
      lines.push({ id: `ptaxauto-ic-${qk}`, kind: "ic", period: qk, base, amount: r2(r2(presumed * t.irpj) + adicional + r2(presumed * t.csll)),
        name: `IRPJ/CSLL · ${q}º tri/${y} (${brl(t.presumption * (t.irpj + t.csll) * 100)}% do recebido)`,
        supplier: `Receita Federal · sobre R$ ${brl(base)} recebidos no trimestre${adicional ? ` · inclui adicional de IRPJ R$ ${brl(adicional)}` : ""}`, category: "Impostos",
        dueDate: backToBusinessDay(ny, nm, lastDay) });
    });
    return { lines, warnings, byMonth };
  }

  // Aplica a projeção sobre a lista de custos da matriz (sem gravar). Regras:
  //  - conta já paga no mês do vencimento não muda;
  //  - valor editado à mão (guia real) fica travado até pedir "voltar à projeção" (force);
  //  - conta automática sem base (recebido sumiu) e sem pagamento nem edição é removida.
  // normalize = matrizNormalizeCost da plataforma.
  const TAX_MARK = /^auto-imposto\|(-?[\d.]+)/;
  const TAX_LEGACY = Object.freeze({ ptaxspott2609: "ptaxauto-pc-2026-10", ptaxirpj2701: "ptaxauto-ic-2026-Q4" });
  const taxMarkOf = c => { const m = TAX_MARK.exec(c.notes || ""); return m ? Number(m[1]) : null; };
  const taxEdited = c => { const k = taxMarkOf(c); return k !== null && Math.abs(Number(c.amount) - k) > 0.004; };
  function applyTaxPlan(costs, lines, normalize, now = new Date().toISOString(), force = []) {
    let list = (costs || []).slice();
    const report = { added: [], updated: [], locked: [], paid: [], removed: [], same: [] };
    const idx = id => list.findIndex(c => c.id === id);
    lines.forEach(L => {
      const mk = L.dueDate.slice(0, 7), day = Number(L.dueDate.slice(8, 10));
      let i = idx(L.id);
      if (i < 0) { const old = Object.keys(TAX_LEGACY).find(k => TAX_LEGACY[k] === L.id && idx(k) >= 0); if (old) i = idx(old); }
      const body = { name: L.name, supplier: L.supplier, category: "Impostos", costKind: "recurring", amount: L.amount, installments: 1, coverageMonths: 1,
        startMonth: mk, endMonth: mk, dueDay: day, allocation: "equal", targets: [], notes: `auto-imposto|${L.amount}`, scheduledPayment: true, enabled: true };
      if (i < 0) { list.push(normalize({ id: L.id, ...body, createdAt: now, updatedAt: now })); report.added.push(L.id); return; }
      const cur = list[i];
      if (cur.paymentLedger?.[mk]?.status === "paid") { report.paid.push(L.id); return; }
      if (taxEdited(cur) && !force.includes(L.id)) { report.locked.push(L.id); return; }
      const same = cur.id === L.id && taxMarkOf(cur) !== null && Math.abs(Number(cur.amount) - L.amount) < 0.005 && cur.dueDay === day && cur.startMonth === mk && cur.name === L.name && cur.supplier === L.supplier;
      if (same) { report.same.push(L.id); return; }
      list[i] = normalize({ ...cur, id: L.id, ...body, createdAt: cur.createdAt, paymentLedger: cur.paymentLedger, updatedAt: now });
      report.updated.push(L.id);
    });
    const wanted = new Set(lines.map(l => l.id));
    list = list.filter(c => {
      if (!String(c.id).startsWith("ptaxauto-") || wanted.has(c.id)) return true;
      if (taxEdited(c) || Object.values(c.paymentLedger || {}).some(e => e?.status === "paid")) return true;
      report.removed.push(c.id); return false;
    });
    return { costs: list, report, changed: report.added.length + report.updated.length + report.removed.length > 0 };
  }

  global.UBY_BANK = Object.freeze({ parseRows, parseCSV, parseStripe, parseOFX, merge, removeStatement, reconcile, returnedPairs, inflows, inflowList, inflowsByProvider, nfText, inflowSource, INFLOW_SOURCES, REVENUE_SOURCES, PROVIDERS, isoDate, num, norm, billBase, taxPlan, applyTaxPlan, TAX });
})(typeof window !== "undefined" ? window : globalThis);
