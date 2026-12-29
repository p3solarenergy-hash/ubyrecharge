// Previsão da fila do WhatsApp (linha do tempo da tela Envios).
const assert = require('assert');
const { prever, diaBR, base } = require('../docs/nova/app/core/wa-fila.js');
const cfg = { ativo: false, auto_ativo: true, limite_dia: 40, auto_limite_dia: 20, hora_inicio: 8, hora_fim: 20, intervalo_min_seg: 900, intervalo_extra_seg: 300 };
const fila = (n, campanha) => Array.from({ length: n }, (_, i) => ({ id: i + 1, campanha }));
const agora = Date.parse('2026-12-22T13:30:00Z'); // 10h30 em Brasília
const hora = ms => new Date(ms - 3 * 3600000).getUTCHours();
assert.equal(base('auto-risco@2026-12-22'), 'auto-risco');

// 56 na fila, 9 já saíram hoje, limite 20: hoje 11, depois 20, 20 e 5.
let r = prever({ config: cfg, autoHoje: 9, filaAuto: fila(56, 'auto-risco@2026-12-22'), filaManual: [], feitos: [] }, agora);
const dias = {}; r.forEach(x => { dias[diaBR(x.quando)] = (dias[diaBR(x.quando)] || 0) + 1; });
assert.deepEqual(dias, { '2026-12-22': 11, '2026-12-23': 20, '2026-12-24': 20, '2026-12-25': 5 });
assert(r.every(x => hora(x.quando) >= 8 && hora(x.quando) < 20));
assert(r.every((x, i) => !i || x.quando > r[i - 1].quando));
assert.deepEqual(r.map(x => x.id), fila(56).map(x => x.id));

// Automática primeiro; a manual entra quando a automática acaba.
r = prever({ config: { ...cfg, ativo: true }, filaAuto: fila(2, 'auto-x@2026-12-22'), filaManual: fila(2, 'clube'), feitos: [] }, agora);
assert.deepEqual(r.map(x => x.via), ['auto', 'auto', 'manual', 'manual']);
// Via desligada: fica no fim, sem previsão.
r = prever({ config: cfg, filaAuto: fila(1, 'auto-x@d'), filaManual: fila(1, 'clube'), feitos: [] }, agora);
assert.deepEqual(r.map(x => x.quando === null), [false, true]);
// Respeita o intervalo desde o último envio, e de noite vai para as 8h do dia seguinte.
r = prever({ config: cfg, filaAuto: fila(1, 'auto-x@d'), feitos: [{ enviado_em: '2026-12-22T13:28:00Z' }] }, agora);
assert.equal(r[0].quando, Date.parse('2026-12-22T13:45:30Z'));
r = prever({ config: cfg, autoHoje: 20, filaAuto: fila(1, 'auto-x@d'), feitos: [] }, Date.parse('2026-12-23T00:30:00Z'));
assert.equal(r[0].quando, Date.parse('2026-12-23T11:00:00Z'));
// Outras automáticas desligadas: só as boas-vindas têm previsão.
r = prever({ config: { ...cfg, auto_ativo: false }, filaAuto: [{ id: 1, campanha: 'auto-risco@d' }, { id: 2, campanha: 'auto-boasvindas@d' }], feitos: [] }, agora);
assert.deepEqual(r.map(x => [x.id, x.quando === null]), [[2, false], [1, true]]);
// Limite zero ou horário inválido não trava.
assert.equal(prever({ config: { ...cfg, auto_limite_dia: 0 }, filaAuto: fila(3, 'a') }, agora).length, 3);
assert.equal(prever({ config: { ...cfg, hora_fim: 8 }, filaAuto: fila(3, 'a') }, agora)[0].quando, null);
console.log('wa_fila: ok');
