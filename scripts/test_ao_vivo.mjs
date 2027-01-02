// Leitura ao vivo da Spott e da Raio (supabase/functions/uby-ao-vivo/fontes.js), com dados inventados.
import test from "node:test";
import assert from "node:assert/strict";
import { Denied, merge, raioPoints, source, spottPoints } from "../supabase/functions/uby-ao-vivo/fontes.js";

const cp = (cpCode, csName, name, connectors, extra = {}) => ({ cpCode, csName, name, cpStatus: "Online", connectors, ...extra });
const con = (connectorId, connectorStatus, extra = {}) => ({ connectorId, connectorStatus, chargeRateKW: 0, ...extra });
const koch = (over = {}) => ({ _id: "k", online: true, maxPowerW: 80000, place: { name: "Posto Robert Koch" }, connectors: { 1: { status: 1 }, 2: { status: 1 } }, ...over });

test("Spott: carregador certo, potência e bateria, sem dados do cliente", () => {
  const [p] = spottPoints([cp(42703, "UBY RECHARGE - SHOPPING AURORA AC", "AURORA AC 1", [con(1, "Charging", { chargeRateKW: 7.06, soC: 20.3, startTime: "2027-01-02T16:44:24Z", userName: "Fulano", uvName: "Carro" })])]);
  assert.deepEqual(p, { workId: "shopping-aurora", station: "UBY RECHARGE - SHOPPING AURORA AC", charger: 1, plug: 1, state: "carregando", app: "Spott", kw: 7.06, kwh: null, battery: 20, since: "2027-01-02T16:44:24Z" });
});
test("Spott: equipamento com código novo é achado pelo nome; sem sinal vale mais que o último estado", () => {
  const r = spottPoints([
    cp(1, "UBY RECHARGE - SHOPPING AURORA DC", "AURORA DC 3", [con(1, "Available")]),
    cp(2, " UBY RECHARGE - ROBERT KOCH", "ROBERT KOCH DC 60kW", [con(2, "Charging")], { cpStatus: "Offline" }),
    cp(3, "UBY RECHARGE - CENTRAL JK AC", "AC 22kW", [con(1, "Finishing", { soC: 0 })]),
    cp(4, "RIO BEACH SPORTS EV", "AC 7kW", [con(1, "EstadoNovo")]),
  ]);
  assert.deepEqual(r.map((p) => [p.workId, p.charger, p.plug, p.state, p.battery]), [["aurora-dc", 3, 1, "livre", null], ["malassise", 0, 2, "offline", null], ["ac-posto-central-jk", 0, 1, "finalizando", null], ["rio", 0, 1, "desconhecido", null]]);
});
test("mesmo conector nas duas vira um só, e a recarga da Raio vale", () => {
  const s = spottPoints([cp(78110, "UBY RECHARGE - ROBERT KOCH", "DC", [con(1, "Charging", { chargeRateKW: 41 }), con(2, "Available")])]);
  const r = raioPoints([koch()], [{ chargepoint: { id: "k" }, connectorId: 1, startedAt: "2027-01-02T13:40:52Z", kwhConsumed: 12.5, kwRate: 40, meterEvPercentageEnd: 55 }]);
  const m = merge(s, r);
  assert.equal(m.length, 2);
  assert.deepEqual([m[0].state, m[0].app, m[0].kw, m[0].kwh, m[0].battery, m[1].state], ["carregando", "Raio", 41, 12.5, 55, "livre"]);
  // Recarga aberta pela Spott continua como Spott mesmo com a Raio ligada no mesmo carregador.
  assert.equal(merge(s, raioPoints([koch()], []))[0].app, "Spott");
});
test("Raio cobre quando só a Spott perdeu o sinal; potência impossível é descartada", () => {
  const s = spottPoints([cp(78110, "ROBERT KOCH", "DC", [con(1, "Available")], { cpStatus: "Offline" })]);
  assert.equal(merge(s, raioPoints([koch()], []))[0].state, "livre");
  assert.equal(merge(s, raioPoints([koch({ online: false })], []))[0].state, "offline");
  assert.equal(raioPoints([koch()], [{ chargepoint: { id: "k" }, connectorId: 2, kwRate: 900 }])[1].kw, null);
});
test("acesso vencido entra de novo; senha recusada espera 15 min", async () => {
  let logins = 0, reads = 0, t = 0;
  const cred = { email: "a", password: "b" };
  const ok = source(async () => ++logins, async () => (++reads === 2 ? null : ["p"]));
  await ok(cred); assert.deepEqual((await ok(cred)).points, ["p"]); assert.equal(logins, 2);
  let tries = 0;
  const bad = source(async () => { tries++; throw new Denied("recusou"); }, async () => [], () => t);
  await bad(cred); assert.equal((await bad(cred)).error, "recusou"); assert.equal(tries, 1);
  t = 16 * 60000; await bad(cred); assert.equal(tries, 2);
  assert.equal((await ok({})).missing, true);
});
