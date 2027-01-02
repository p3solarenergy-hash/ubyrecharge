/* DADOS DE EXEMPLO — nada aqui vem do banco. Substitui a biblioteca do Supabase só no protótipo. */
(function () {
  "use strict";
  // Relógio do exemplo: quarta, 20/01/2027, 18h40 (dia cheio para ver os gráficos). Continua andando.
  var Real = Date, off = new Real(2027, 0, 20, 18, 40, 0).getTime() - Real.now();
  function D() { var a = arguments; if (!(this instanceof D)) return new Real(Real.now() + off).toString(); return a.length ? Reflect.construct(Real, a, new.target) : Reflect.construct(Real, [Real.now() + off], new.target); }
  D.prototype = Real.prototype; D.now = function () { return Real.now() + off; }; D.parse = Real.parse; D.UTC = Real.UTC; Object.setPrototypeOf(D, Real);
  window.Date = D; Real.prototype.constructor = D;
  var session = { id: "admin", email: "exemplo@exemplo.com", label: "Eduardo", role: "admin", modules: [], authenticated: true, loginAt: new Date().toISOString() };
  // Visualizador sem armazenamento: guarda só na memória da página.
  var okLs = false; try { localStorage.setItem("x", "1"); localStorage.removeItem("x"); okLs = true; } catch (e) {}
  if (!okLs) { var mem = {}; var fake = { getItem: function (k) { return k in mem ? mem[k] : null; }, setItem: function (k, v) { mem[k] = String(v); }, removeItem: function (k) { delete mem[k]; }, clear: function () { mem = {}; }, key: function (i) { return Object.keys(mem)[i] || null; }, get length() { return Object.keys(mem).length; } };
    try { Object.defineProperty(window, "localStorage", { configurable: true, value: fake }); Object.defineProperty(window, "sessionStorage", { configurable: true, value: fake }); } catch (e) {} }
  try { localStorage.setItem("uby-auth-session-v1", JSON.stringify(session)); localStorage.setItem("uby-install-dismissed-v1", "1"); if (!localStorage.getItem("uby-theme-v1")) localStorage.setItem("uby-theme-v1", "night"); } catch (e) {}
  var s = 42; function rnd() { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296; }
  var works = [
    { id: "malassise", nome: "Posto Robert Koch R.K.", st: "ROBERT KOCH", kw: 60, n: 15, price: 1.79, plug: "DC 60kW" },
    { id: "posto-central-jk", nome: "Posto Central JK", st: "UBY RECHARGE - CENTRAL JK", kw: 80, n: 12, price: 1.84, plug: "JK DC 80kW" },
    { id: "aurora", nome: "Aurora DC", st: "UBY RECHARGE - SHOPPING AURORA DC", kw: 150, n: 19, price: 1.94, plug: "AURORA DC" },
    { id: "aurora", ac: 1, nome: "Aurora DC", st: "UBY RECHARGE - SHOPPING AURORA AC", kw: 7, n: 2, price: 1.2, plug: "AC" },
    { id: "rio", nome: "Rio Beach EV", st: "RIO BEACH AC", kw: 7, n: 2, price: 1.2, plug: "AC" },
    { id: "mercado-santarem-centro", nome: "Mercado Santarém Centro", st: "SANTAREM EV JARDINS", kw: 7, n: 1, price: 1.2, plug: "Type 2" },
    { id: "mercado-santarem-centro", ac: 1, nome: "Mercado Santarém Centro", st: "SANTAREM EV JARDINS 2", kw: 7, n: 1, price: 1.2, plug: "Type 2" }
  ];
  // Cadastro de carregadores e conectores de cada ponto: é dele que sai o desenho.
  function lay(ac, acp, dc, dcp) { return { acChargers: ac, acPlugs: acp, dcChargers: dc, dcPlugs: dcp }; }
  var layouts = { malassise: { "uby recharge posto robert koch": lay(0, 0, 1, 2) }, "posto-central-jk": { "uby recharge central jk": lay(0, 0, 1, 2) }, rio: { "rio beach ev": lay(1, 1, 0, 0) },
    aurora: { "uby recharge shopping aurora ac": lay(2, 2, 0, 0), "uby recharge shopping aurora dc": lay(0, 0, 5, 5) }, "mercado-santarem-centro": { "santarem ev jardins": lay(1, 1, 0, 0) } };
  var cars = [["BYD", "Dolphin"], ["BYD", "Dolphin Mini"], ["BYD", "Song Plus"], ["GWM", "Ora 03"], ["Volvo", "EX30"], ["GWM", "Haval H6"]];
  var hoursW = [1, 1, .6, .4, .5, 1.4, 3, 5, 5.5, 5, 5, 6.5, 8, 7, 6, 6, 7, 9, 10, 8, 6, 4.5, 3, 1.8], tot = hoursW.reduce(function (a, b) { return a + b; }, 0);
  function pickHour() { var r = rnd() * tot, i = 0; while ((r -= hoursW[i]) > 0) i++; return Math.min(i, 23); }
  var rows = [], now = new Date(), key = 0;
  for (var d = new Date(2026, 9, 1); d <= now; d = new Date(d.getFullYear(), d.getMonth(), d.getDate() + 1)) {
    works.forEach(function (w) {
      var grow = .74 + .26 * (d - new Date(2026, 9, 1)) / (now - new Date(2026, 9, 1));
      var n = Math.round(w.n * grow * (.8 + rnd() * .45) * (d.getDay() === 0 ? .7 : 1));
      for (var i = 0; i < n; i++) {
        var st = new Date(d.getFullYear(), d.getMonth(), d.getDate(), pickHour(), Math.floor(rnd() * 60));
        if (st > now) continue;
        var fail = rnd() < .05, kwh = fail ? 0 : w.kw < 20 ? 8 + rnd() * 16 : 12 + rnd() * 34, dur = fail ? 40 : Math.round(kwh / (w.kw * (w.kw < 20 ? .9 : .52)) * 3600);
        var en = new Date(+st + dur * 1000); if (en > now) { kwh *= (now - st) / (en - st); dur = Math.round((now - st) / 1000); en = now; }
        var c = Math.floor(Math.pow(rnd(), 1.7) * 130) + 1, car = cars[c % cars.length], orig = c % 3 ? "Spott" : "Raio", p = String(c).padStart(3, "0");
        var iso = st.toISOString(), mk = st.getFullYear() + "-" + String(st.getMonth() + 1).padStart(2, "0");
        rows.push({ session_key: "ex" + (++key), obra_id: w.id, source_session_id: "ex" + key, station_name: w.st, source_station: w.st, connector_type: w.plug === "Type 2" ? w.plug : w.plug === "AURORA DC" && st >= new Date(2026, 10, 1) ? (st < new Date(2026, 11, 1) ? ["76762", "32782", "42274", "16496", "70066"] : ["325120000954", "325120000957", "32512000956", "325120000955", "325120000953"])[key % 5] + " - 1" : w.plug + (w.id === "aurora" ? " " + (1 + key % (w.ac ? 2 : 5)) + " - 1" : " - " + (1 + key % 2)),
          started_at: iso, ended_at: en.toISOString(), month_key: mk + "-01", duration_seconds: dur, idle_seconds: 0, energy_kwh: +kwh.toFixed(2), revenue: +(kwh * w.price).toFixed(2), idle_value: 0,
          payment_type: orig, payment_status: fail ? "Falha" : "Pago", raw_status: fail ? "Falha" : "Concluída", failure_reason: fail ? "Falha de comunicação" : "", user_name: "Cliente Exemplo " + p, user_email: "cliente" + p + "@exemplo.com", user_phone: "4390000" + String(c).padStart(4, "0"),
          vehicle_brand: car[0], vehicle_model: car[1], source_file: "exemplo.xlsx", source_file_key: "exemplo", raw_data: { sourcePlatform: orig } });
      }
    });
  }
  rows.sort(function (a, b) { return a.started_at < b.started_at ? 1 : -1; });
  var T = {
    profiles: [{ id: "u1", nome: "Eduardo", perfil: "admin" }],
    obras: works.filter(function (w) { return !w.ac; }).map(function (w) { return { id: w.id, nome: w.nome, cliente: w.nome, local: "Londrina - PR", status_exec: "Concluida", progresso: 100, potencia_kw: w.kw, carregadores: "1 x " + w.kw + " kW", criticas: 0, raw_data: {}, updated_at: now.toISOString() }; }),
    recharge_sessions: rows,
    obra_recargas_base: works.filter(function (w) { return !w.ac; }).map(function (w) { var n = rows.filter(function (r) { return r.obra_id === w.id; }).length; return { obra_id: w.id, arquivos: [], recargas: [], resumo: { workName: w.nome, charges: n, stationAvailability: layouts[w.id] || {} }, updated_at: now.toISOString() }; })
  };
  function q(t) {
    var data = (T[t] || []).slice(), single = 0, range = null, head = false, blocked = false;
    var api = {
      select: function (_, o) { head = o && o.head; return api; }, order: function () { return api; },
      eq: function (k, v) { data = data.filter(function (r) { return String(r[k]) === String(v); }); return api; },
      neq: function (k, v) { data = data.filter(function (r) { return String(r[k]) !== String(v); }); return api; },
      gte: function (k, v) { data = data.filter(function (r) { return r[k] >= v; }); return api; }, lte: function (k, v) { data = data.filter(function (r) { return r[k] <= v; }); return api; },
      in: function (k, v) { data = data.filter(function (r) { return v.map(String).indexOf(String(r[k])) >= 0; }); return api; },
      range: function (a, b) { range = [a, b]; return api; }, limit: function (n) { range = [0, n - 1]; return api; },
      maybeSingle: function () { single = 1; return api; }, single: function () { single = 1; return api; },
      then: function (ok, no) { var count = data.length, out = range ? data.slice(range[0], range[1] + 1) : data;
        return Promise.resolve(blocked ? { data: null, error: { message: "Protótipo com dados de exemplo: nada é gravado." } } : { data: head ? null : single ? out[0] || null : out, error: null, count: count }).then(ok, no); }
    };
    ["insert", "upsert", "update", "delete"].forEach(function (m) { api[m] = function () { blocked = true; return api; }; });
    ["is", "not", "or", "gt", "lt", "ilike", "like", "filter", "match", "contains"].forEach(function (m) { api[m] = function () { return api; }; });
    return api;
  }
  var user = { id: "u1", email: session.email };
  window.supabase = { createClient: function () { return { from: q, rpc: function () { return Promise.resolve({ data: null, error: null }); }, storage: { from: function () { return {}; } },
    channel: function () { var c = { on: function () { return c; }, subscribe: function () { return c; } }; return c; }, removeChannel: function () {}, functions: { invoke: function () { return Promise.resolve({ data: null, error: null }); } },
    auth: { getUser: function () { return Promise.resolve({ data: { user: user }, error: null }); }, getSession: function () { return Promise.resolve({ data: { session: { user: user, access_token: "exemplo" } }, error: null }); }, signOut: function () { return Promise.resolve({}); }, onAuthStateChange: function () { return { data: { subscription: { unsubscribe: function () {} } } }; } } }; } };
})();
