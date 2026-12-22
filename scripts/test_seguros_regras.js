const assert = require('assert');
require('../docs/nova/app/core/seguros-regras.js');
const R = globalThis.UBY_SEGUROS_REGRAS;

const H = '2026-12-21';
const base = { tipo: 'seguro', descricao: 'S', garante: 'Seg A', garante_p3: false, coberto: 'UBY', toda_rede: false, locais: [], inicio: '2025-12-10', vence: '2026-12-10' };
const it = o => ({ ...base, ...o });
assert.strictEqual(R.diasAte('2027-01-15', H), 25);
assert.strictEqual(R.venceComPrazo('2026-01-31', 1), '2026-02-28');
assert.strictEqual(R.venceComPrazo('2026-12-10', 12), '2027-12-10');
assert.deepStrictEqual(['2026-12-10','2026-12-27','2027-01-15','2027-03-02','2027-06-30'].map(v => R.situacao(it({ vence: v }), H)), ['vencido','ate7','ate30','ate90','vigente']);
assert.strictEqual(R.situacao(it({ tipo: 'garantia_equipamento', vence: '2026-12-20' }), H), 'expirada');
assert.strictEqual(R.situacao(it({ renovado_por: 'x' }), H), 'renovado');
assert.strictEqual(R.situacao(it({ encerrado_em: '2026-12-01T00:00:00Z' }), H), 'encerrado');
// empresas: instalação da P3 para a UBY é das duas; garantia dada a cliente é só da P3
assert.deepStrictEqual(R.empresas(it({ garante: 'P3', garante_p3: true, coberto: 'UBY' })), ['UBY', 'P3']);
assert.deepStrictEqual(R.empresas(it({ garante: 'P3', garante_p3: true, coberto: 'cliente', cliente: 'Cond. Jardins' })), ['P3']);
// Central: dada a cliente nunca; expirada e vigente fora; vencido só seguro
assert.strictEqual(R.grupoCentral(it({ tipo: 'garantia_servico', garante_p3: true, coberto: 'cliente', cliente: 'J', vence: '2026-12-27' }), H), null);
assert.strictEqual(R.grupoCentral(it({ vence: '2026-12-10' }), H), 'vencido');
assert.strictEqual(R.grupoCentral(it({ tipo: 'garantia_equipamento', vence: '2026-12-10' }), H), null);
assert.strictEqual(R.grupoCentral(it({ vence: '2027-03-02' }), H), 'ate90');
assert.strictEqual(R.grupoCentral(it({ vence: '2027-06-30' }), H), null);
// carimbo: nome com variação, obra inteira, toda a rede do dono certo
const dc = { workId: '12', station: 'UBY Recharge - Aurora DC', dono: 'UBY' };
const gar = it({ tipo: 'garantia_equipamento', locais: [{ work_id: '12', station: 'Aurora DC' }], inicio: '2025-01-15', vence: '2027-01-15' });
assert.strictEqual(R.cobreCarregador(gar, dc, H), true);
assert.strictEqual(R.cobreCarregador(it({ locais: [{ work_id: '12', station: '' }], vence: '2027-12-10' }), dc, H), true);
assert.strictEqual(R.cobreCarregador(it({ toda_rede: true, coberto: 'P3', vence: '2027-12-10' }), dc, H), false);
assert.strictEqual(R.cobreCarregador(it({ toda_rede: true, coberto: 'UBY', vence: '2027-12-10' }), dc, H), true);
// renovação antecipada: vale a apólice de hoje, mesmo marcada como renovada
const velho = it({ id: 'a', locais: [{ work_id: '12', station: '' }], inicio: '2025-12-30', vence: '2026-12-30', renovado_por: 'b' });
const novo = it({ id: 'b', locais: [{ work_id: '12', station: '' }], inicio: '2026-12-30', vence: '2027-12-30', substitui_id: 'a' });
assert.strictEqual(R.carimbo([velho, novo, gar], dc, H).seguro.id, 'a');
assert.strictEqual(R.grupoCentral(velho, H), null);
// seguro vencido sem renovação aparece como vencido no carimbo
const venc = it({ id: 'v', locais: [{ work_id: '12', station: '' }] });
assert.deepStrictEqual([R.carimbo([venc], dc, H).seguro, R.carimbo([venc], dc, H).seguroVencido.id], [null, 'v']);
// item que só começa no futuro vira "futuro" (o mais próximo), sem garantia/seguro atuais
const fa = it({ id: 'fa', tipo: 'garantia_equipamento', locais: [{ work_id: '12', station: '' }], inicio: '2027-03-01', vence: '2028-03-01' });
const fb = it({ id: 'fb', tipo: 'garantia_equipamento', locais: [{ work_id: '12', station: '' }], inicio: '2027-02-01', vence: '2028-02-01' });
const fenc = it({ id: 'fe', locais: [{ work_id: '12', station: '' }], inicio: '2027-01-01', vence: '2028-01-01', encerrado_em: '2026-12-01T00:00:00Z' });
assert.strictEqual(R.carimbo([fa, fb, fenc], dc, H).futuro.id, 'fb');
assert.strictEqual(R.carimbo([fa, venc], dc, H).futuro, null);
assert.strictEqual(R.carimbo([fa, gar], dc, H).futuro, null);
assert.strictEqual(R.carimbo([], dc, H).futuro, null);
// validação
assert.deepStrictEqual(R.validarItem(it({})), []);
assert(R.validarItem(it({ vence: '2025-01-01' })).some(m => /vencimento/i.test(m)));
assert(R.validarItem(it({ coberto: 'cliente', cliente: ' ' })).some(m => /cliente/i.test(m)));
assert(R.validarItem(it({ descricao: '' })).some(m => /descri/i.test(m)));

console.log('seguros_regras: ok');
