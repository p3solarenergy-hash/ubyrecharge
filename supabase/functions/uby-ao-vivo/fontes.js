// Lê, só para consulta, o estado dos carregadores nos painéis da Spott e da Raio.
// JavaScript puro (fetch), para rodar igual no Supabase e nos testes (scripts/test_ao_vivo.mjs).
// Nenhum dado de cliente (nome, carro, telefone) sai daqui: só estado, potência, bateria e horários.
const SPOTT = "https://cms.spott.eco";
const RAIO = "https://api.raio.mobi";
const TIMEOUT_MS = 15000;

// Locais da conta na Spott. Local novo precisa entrar aqui (é o siteIds que a tela Monitoramento envia).
const SPOTT_SITES = [
  "2d3cffe6-2f35-440e-9708-10b2bcafa953", "b96e42ff-8cd8-48f4-9212-8edab2a48488", "ea0616d3-ffc1-4cf8-a9fc-f98b83eadab9",
  "9d14a8e7-ca1a-4511-83cc-89d856854361", "fb9cddd6-ffe2-4372-97ff-a3dfa1b75863", "6c7d0b55-c133-4d42-a969-1a4f4ec37a27",
];

const AURORA_DC = ["aurora-dc", "UBY RECHARGE - SHOPPING AURORA DC"];
const AURORA_AC = ["shopping-aurora", "UBY RECHARGE - SHOPPING AURORA AC"];
const JK_DC = ["posto-central-jk", "UBY RECHARGE - CENTRAL JK"];
const JK_AC = ["ac-posto-central-jk", "UBY RECHARGE - CENTRAL JK AC"];
const KOCH = ["malassise", "UBY RECHARGE - POSTO ROBERT KOCH"];
const RIO = ["rio", "Rio Beach EV"];
// Código do equipamento na Spott (cpCode) → carregador da plataforma e nº dentro do ponto (Aurora).
const CP_CODE = {
  76762: [...AURORA_DC, 1], 32782: [...AURORA_DC, 2], 42274: [...AURORA_DC, 3], 16496: [...AURORA_DC, 4], 70066: [...AURORA_DC, 5],
  42703: [...AURORA_AC, 1], 26505: [...AURORA_AC, 2],
  34742: [...JK_DC, 0], 49588: [...JK_DC, 0], 64301: [...JK_AC, 0], 78110: [...KOCH, 0], 97026: [...RIO, 0],
};
// Equipamento trocado (código novo): acha pelo nome do local na Spott.
const byName = (site, name) => {
  const s = `${site} ${name}`.toUpperCase();
  const n = Number((String(name).match(/(?:DC|AC)\s*(\d)\s*$/i) || [])[1] || 0);
  if (/AURORA/.test(s)) return [...(/AURORA\s+AC/.test(s) ? AURORA_AC : AURORA_DC), n];
  if (/KOCH/.test(s)) return [...KOCH, 0];
  if (/\bJK\b/.test(s)) return [...(/\bJK AC\b/.test(s) ? JK_AC : JK_DC), 0];
  if (/RIO BEACH/.test(s)) return [...RIO, 0];
  return null;
};

const SPOTT_STATE = {
  available: "livre", preparing: "conectado", charging: "carregando", suspendedev: "pausado", suspendedevse: "pausado",
  finishing: "finalizando", reserved: "reservado", faulted: "falha", unavailable: "indisponivel",
};
const num = (v) => v == null || v === "" || !Number.isFinite(Number(v)) ? null : Number(v);
const pct = (v) => { const n = Math.round(num(v) || 0); return n > 0 && n <= 100 ? n : null; };
const active = (s) => s === "carregando" || s === "pausado" || s === "finalizando";

export function spottPoints(list) {
  return (Array.isArray(list) ? list : []).flatMap((cp) => {
    const site = String(cp?.csName || "").trim(), name = String(cp?.name || "").trim();
    const [workId, station, charger] = CP_CODE[cp?.cpCode] || byName(site, name) || ["", site || name, 0];
    const offline = String(cp?.cpStatus || "").toLowerCase() === "offline";
    return (cp?.connectors || []).map((c) => {
      const state = offline ? "offline" : SPOTT_STATE[String(c?.connectorStatus || "").toLowerCase()] || "desconhecido";
      return {
        workId, station, charger, plug: num(c?.connectorId) || 1, state, app: "Spott",
        kw: state === "carregando" ? num(c?.chargeRateKW) : null, kwh: null,
        battery: active(state) ? pct(c?.soC) : null,
        since: active(state) ? c?.startTime || null : null,
      };
    });
  });
}

export function raioPoints(chargepoints, charges) {
  const running = new Map((charges || []).map((c) => [`${c?.chargepoint?.id}|${c?.connectorId}`, c]));
  return (chargepoints || []).flatMap((cp) => {
    const place = String(cp?.place?.name || "").trim();
    const [workId, station] = byName(place, `${cp?.name || ""} ${cp?.identifier || ""}`) || ["", place];
    return Object.entries(cp?.connectors || {}).map(([plug, c]) => {
      const charge = running.get(`${cp?._id}|${plug}`);
      const state = charge ? "carregando" : cp?.online === false ? "offline" : c?.status === 1 ? "livre" : "ocupado";
      const max = num(cp?.maxPowerW) ? cp.maxPowerW / 1000 : null, rate = num(charge?.kwRate);
      return {
        workId, station, charger: 0, plug: Number(plug) || 1, state, app: "Raio",
        kw: rate != null && (max == null || rate <= max * 1.1) ? rate : null,
        kwh: num(charge?.kwhConsumed), battery: pct(charge?.meterEvPercentageEnd), since: charge?.startedAt || null,
      };
    });
  });
}

// O mesmo conector físico aparece nas duas (a Raio repassa os sinais): vira um só. Recarga aberta na Raio
// vale como Raio; fora isso vale a Spott, que detalha mais estados, a não ser que só ela esteja sem sinal.
export function merge(spott, raio) {
  const key = (p) => `${p.workId || p.station}|${p.charger}|${p.plug}`;
  const out = new Map(spott.map((p) => [key(p), p]));
  for (const r of raio) {
    const s = out.get(key(r));
    if (!s) out.set(key(r), r);
    else if (r.state === "carregando") out.set(key(r), { ...r, kw: s.kw || r.kw, battery: s.battery ?? r.battery });
    else if (s.state === "offline" && r.state !== "offline") out.set(key(r), r);
  }
  return [...out.values()].sort((a, b) => a.station.localeCompare(b.station) || a.charger - b.charger || a.plug - b.plug);
}

class Denied extends Error {}
const call = (url, init = {}) => fetch(url, { ...init, signal: AbortSignal.timeout(TIMEOUT_MS) });
function jar() {
  const all = new Map();
  return {
    keep: (r) => r.headers.getSetCookie().forEach((line) => { const [pair] = line.split(";"), i = pair.indexOf("="); if (i > 0) all.set(pair.slice(0, i), pair.slice(i + 1)); }),
    header: () => [...all].map(([k, v]) => `${k}=${v}`).join("; "),
  };
}

async function spottLogin({ email, password }) {
  const cookies = jar();
  let r = await call(`${SPOTT}/api/auth/csrf`);
  cookies.keep(r);
  const { csrfToken } = await r.json();
  r = await call(`${SPOTT}/api/auth/callback/credentials`, {
    method: "POST", redirect: "manual",
    headers: { "content-type": "application/x-www-form-urlencoded", cookie: cookies.header() },
    body: new URLSearchParams({ email, password, redirect: "false", brandName: "spott", csrfToken, callbackUrl: `${SPOTT}/pt/login`, json: "true" }),
  });
  if (r.status === 401) throw new Denied("A Spott recusou o acesso. Confira SPOTT_EMAIL e SPOTT_PASSWORD.");
  if (r.status >= 400) throw new Error(`O login da Spott respondeu HTTP ${r.status}.`);
  cookies.keep(r);
  const session = await (await call(`${SPOTT}/api/auth/session`, { headers: { cookie: cookies.header() } })).json();
  const token = session?.user?.token;
  if (!token) throw new Denied("A Spott não liberou a sessão. Confira SPOTT_EMAIL e SPOTT_PASSWORD.");
  return { authorization: `Bearer ${token}`, "content-type": "application/json" };
}
async function spottRead(headers) {
  const post = async (path, body) => {
    const r = await call(`${SPOTT}/v1/api/${path}`, { method: "POST", headers, body: JSON.stringify(body) });
    if (r.status === 401 || r.status === 403) return null;
    if (!r.ok) throw new Error(`A Spott respondeu HTTP ${r.status}.`);
    return r.json();
  };
  const list = await post("SiteConnectorsMonitoring", { siteIds: SPOTT_SITES });
  return list && spottPoints(list);
}

async function raioLogin({ email, password }) {
  const r = await call(`${RAIO}/dash/auth/login`, {
    method: "POST", headers: { "content-type": "application/json", origin: "https://dash.raio.mobi", referer: "https://dash.raio.mobi/" },
    body: JSON.stringify({ email, password }),
  });
  if (!r.ok) {
    const body = await r.text();
    if (/0x0021/i.test(body)) throw new Denied("A Raio está pedindo código no login deste usuário.");
    if (r.status === 401 || /0x000D/i.test(body)) throw new Denied("A Raio recusou o acesso. Confira RAIO_EMAIL e RAIO_PASSWORD.");
    throw new Error(`O login da Raio respondeu HTTP ${r.status}.`);
  }
  const cookies = jar();
  cookies.keep(r);
  return { cookie: cookies.header(), origin: "https://dash.raio.mobi", referer: "https://dash.raio.mobi/" };
}
async function raioRead(headers) {
  const get = async (path) => {
    const r = await call(`${RAIO}/dash/v1/${path}`, { headers });
    if (r.status === 401 || r.status === 403) return null;
    if (!r.ok) throw new Error(`A Raio respondeu HTTP ${r.status}.`);
    return r.json();
  };
  const [cps, charges] = await Promise.all([get("chargepoints?limit=5000"), get("charges?page=1&pageSize=50&status=3")]);
  return cps && charges && raioPoints(cps.elems, charges.elems);
}

// Cada fonte guarda o acesso enquanto a função está de pé. Senha recusada só é tentada de novo depois de
// 15 min, para não bloquear a conta que o robô também usa.
export function source(login, read, now = Date.now) {
  let session = null, blocked = null;
  return async (credentials) => {
    if (!credentials.email || !credentials.password) return { ok: false, missing: true, points: [] };
    if (blocked && blocked.until > now()) return { ok: false, error: blocked.message, points: [] };
    try {
      let points = session && await read(session);
      if (!points) {
        session = null;
        session = await login(credentials);
        points = await read(session);
        if (!points) { session = null; throw new Denied("O acesso foi aceito, mas sem permissão para ver os carregadores."); }
      }
      blocked = null;
      return { ok: true, points };
    } catch (e) {
      if (e instanceof Denied) blocked = { until: now() + 15 * 60000, message: e.message };
      const slow = /timed? ?out|abort/i.test(String(e?.name) + String(e?.message));
      return { ok: false, error: slow ? "Demorou demais para responder." : e.message, points: [] };
    }
  };
}
export { Denied };
export const readSpott = source(spottLogin, spottRead);
export const readRaio = source(raioLogin, raioRead);
