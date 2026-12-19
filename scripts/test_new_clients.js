// Clientes novos por carregador (docs/nova/app/analytics-core.js · newClients).
const assert = require('assert');
require('../docs/nova/app/analytics-core.js');
const core = globalThis.UBY_ANALYTICS_CORE;

const s = (key, day, site, kwh, revenue, valid = true) => ({ key, name: key.toUpperCase(), phone: key === 'ana' ? '11999990000' : '', site, t: Date.parse(`${day}T12:00:00Z`), day, kwh, revenue, valid });
const sessions = [
  s('ana', '2026-10-05', 'JK', 20, 40),                                  // antiga no JK
  s('ana', '2026-12-03', 'Aurora', 10, 20),                              // chegou no Aurora vinda do JK
  s('ana', '2026-12-08', 'Aurora', 10, 20),
  s('bia', '2026-11-20', 'RK', 30, 60),                                  // antiga no RK
  s('bia', '2026-12-10', 'JK', 30, 60),                                  // chegou no JK vinda do RK
  s('caio', '2026-12-01', 'JK', 10, 20), s('caio', '2026-12-01', 'JK', 5, 10), // novo na rede, 2 sessões no 1º dia
  s('caio', '2026-12-09', 'JK', 10, 20),                                 // voltou em 8 dias
  s('duda', '2026-12-02', 'Aurora', 40, 80),                             // novo, não voltou há 17 dias: chamar
  s('eva', '2026-12-15', 'RK', 15, 30),                                  // novo há 4 dias
  s('eva', '2026-12-17', 'JK', 5, 10),                                   // e já passou em outro carregador
  s('fabi', '2026-08-01', 'RK', 15, 30),                                 // novo em agosto, nunca voltou
  s('gil', '2026-12-04', 'JK', 9, 0, false),                             // inválida: não conta
  s('hugo', '2026-12-19', 'JK', 12, 24)                                  // última recarga importada (asOf)
];

// prazo padrão para todos (o prazo longo do Aurora é testado no fim)
const r = core.newClients(sessions, { from: '2026-12-01', to: '2026-12-31', slowSites: [] });
assert.strictEqual(r.range.from, '2026-12-01');
assert.deepStrictEqual(r.sitesAll, ['Aurora', 'JK', 'RK']);
assert.deepStrictEqual(r.network.map(n => n.key), ['hugo', 'eva', 'duda', 'caio'], 'mais recente primeiro; gil inválido fica fora');
const by = k => r.network.find(n => n.key === k);
assert.strictEqual(by('caio').firstKwh, 15, 'soma o 1º dia no 1º carregador');
assert.strictEqual(by('caio').firstRevenue, 30);
assert.deepStrictEqual([by('caio').stage, by('caio').daysToReturn, by('caio').visits], ['voltou', 8, 2]);
assert.deepStrictEqual([by('duda').stage, by('duda').ageDays], ['chamar', 17]);
assert.strictEqual(by('eva').stage, 'voltou', 'voltou em outro carregador também conta');
assert.strictEqual(by('hugo').stage, 'aguardando');

// chegadas: quem já usava a rede e estreou outro carregador, com a origem
const arr = r.arrivals.map(a => [a.key, a.site, a.from.join('+'), a.newNetworkToo]);
assert.deepStrictEqual(arr, [['eva', 'JK', 'RK', true], ['bia', 'JK', 'RK', false], ['ana', 'Aurora', 'JK', false]]);
assert.strictEqual(r.arrivals.find(a => a.key === 'ana').n, 2);
assert.strictEqual(r.totals.arrivals, 3);
assert.strictEqual(r.totals.arrivalsOld, 2, 'só ana e bia já eram clientes antes do período');

// totais
assert.deepStrictEqual([r.totals.network, r.totals.returned, r.totals.aguardando, r.totals.chamar, r.totals.esfriou], [4, 2, 1, 1, 0]);
assert.deepStrictEqual([r.totals.mature, Math.round(r.totals.returnPct)], [2, 50], 'caio voltou, duda não (eva e hugo ainda no prazo)');

// por carregador: cada um conta à parte
const site = k => r.bySite.find(x => x.site === k);
assert.deepStrictEqual([site('JK').network, site('JK').arrivals, site('JK').total], [2, 2, 4]);
assert.deepStrictEqual(site('JK').origins, [{ site: 'RK', n: 2 }]);
assert.deepStrictEqual([site('Aurora').network, site('Aurora').arrivals, site('Aurora').chamar], [1, 1, 1]);
assert.deepStrictEqual([site('RK').network, site('RK').arrivals], [1, 0]);

// filtro de carregador: listas filtradas, comparação por carregador mantida
const jk = core.newClients(sessions, { from: '2026-12-01', site: 'JK', slowSites: [] });
assert.deepStrictEqual(jk.network.map(n => n.key), ['hugo', 'caio']);
assert.deepStrictEqual(jk.arrivals.map(a => a.key), ['eva', 'bia']);
assert.strictEqual(jk.bySite.length, 3);

// período antigo: a volta é medida até hoje; quem não voltou em 45+ dias esfriou
const ago = core.newClients(sessions, { from: '2026-08-01', to: '2026-08-31' });
assert.deepStrictEqual(ago.network.map(n => [n.key, n.stage]), [['fabi', 'esfriou']]);
assert.strictEqual(ago.arrivals.length, 0);

// últimos N dias e histórico inteiro
assert.strictEqual(core.newClients(sessions, { lastDays: 7 }).range.from, '2026-12-13');
const tudo = core.newClients(sessions);
assert.strictEqual(tudo.totals.network, 7);
assert.strictEqual(tudo.totals.arrivals, 3);
assert.deepStrictEqual(core.newClients([]).network, []);

// Aurora: quem só usa carregadores do Aurora tem prazo maior (público variado, não é de aplicativo)
const aur = core.newClients([...sessions,
  s('lia', '2026-11-25', 'SHOPPING AURORA DC 1', 20, 40), s('lia', '2026-11-25', 'AURORA AC', 5, 10), // só Aurora, 24 dias sem voltar
  s('mel', '2026-11-25', 'AURORA AC', 20, 40), s('mel', '2026-11-25', 'JK', 5, 10)                    // Aurora e JK: prazo padrão
], { from: '2026-11-01' });
const ab = k => aur.network.find(n => n.key === k);
assert.deepStrictEqual([ab('lia').stage, ab('lia').pace, ab('lia').coolDays], ['aguardando', 'Aurora', 90]);
assert.deepStrictEqual([ab('mel').stage, ab('mel').pace, ab('mel').waitDays], ['chamar', '', 14]);
assert.deepStrictEqual([ab('duda').stage, ab('duda').pace], ['aguardando', 'Aurora'], 'duda: 17 dias, ainda no prazo do Aurora');
assert.strictEqual(aur.totals.slow, 2, 'lia e duda');
console.log('ok - clientes novos por carregador');
