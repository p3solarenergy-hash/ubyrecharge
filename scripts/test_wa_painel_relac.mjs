// Testa as regras puras da tela Relacionamento (relac.ts, sem imports; Node 22 remove os tipos).
import assert from "node:assert/strict";
import { telefoneFmt, resultado30d, diaBrasilia, contatoDentroDe14, campanhaBase, resumoFila } from "../supabase/functions/wa-painel/relac.ts";

const DIA = 86400000, agora = Date.parse("2026-12-20T12:00:00Z");
const ha = d => new Date(agora - d * DIA).toISOString();
let n = 0;
const t = (nome, fn) => { fn(); n++; };

t("telefoneFmt formata 55+DDD+número", () => {
  assert.equal(telefoneFmt("5511987654321"), "(11) 98765-4321");
  assert.equal(telefoneFmt("551133334444"), "(11) 3333-4444");
  assert.equal(telefoneFmt("123"), "123");
  assert.equal(telefoneFmt(null), "");
});
t("resultado30d conta enviados, lidos, clicaram", () => {
  const r = resultado30d([
    { etapa: "esfriando", customer_key: "a", enviado_em: ha(5), lido_em: ha(5), clicou_em: null },
    { etapa: "esfriando", customer_key: "b", enviado_em: ha(3), lido_em: null, clicou_em: null },
    { etapa: "risco", customer_key: "c", enviado_em: ha(2), lido_em: ha(1), clicou_em: ha(1) },
  ], [], agora);
  assert.deepEqual(r.porEtapa.esfriando, { enviados: 2, lidos: 1, clicaram: 0, voltaram: 0 });
  assert.deepEqual(r.porEtapa.risco, { enviados: 1, lidos: 1, clicaram: 1, voltaram: 0 });
  assert.deepEqual(r.porEtapa.boas_vindas, { enviados: 0, lidos: 0, clicaram: 0, voltaram: 0 });
});
t("resultado30d ignora envio fora dos 30 dias ou sem enviado_em", () => {
  const r = resultado30d([
    { etapa: "perdido", customer_key: "a", enviado_em: ha(31), lido_em: null, clicou_em: null },
    { etapa: "perdido", customer_key: "b", enviado_em: null, lido_em: null, clicou_em: null },
    { etapa: "perdido", customer_key: "c", enviado_em: ha(30), lido_em: null, clicou_em: null },
  ], [], agora);
  assert.equal(r.porEtapa.perdido.enviados, 1);
});
t("voltaram: só 'voltou' entre o envio e 14 dias depois", () => {
  const linhas = [
    { etapa: "esfriando", customer_key: "a", enviado_em: ha(20), lido_em: null, clicou_em: null },
    { etapa: "esfriando", customer_key: "b", enviado_em: ha(20), lido_em: null, clicou_em: null },
    { etapa: "esfriando", customer_key: "c", enviado_em: ha(20), lido_em: null, clicou_em: null },
    { etapa: "esfriando", customer_key: "d", enviado_em: ha(20), lido_em: null, clicou_em: null },
  ];
  const r = resultado30d(linhas, [
    { customer_key: "a", criado_em: ha(10) },  // 10 dias depois: conta
    { customer_key: "b", criado_em: ha(5) },   // 15 dias depois: não conta
    { customer_key: "c", criado_em: ha(21) },  // antes do envio: não conta
    { customer_key: "a", criado_em: ha(8) },   // segunda volta do mesmo cliente: conta uma vez só
  ], agora);
  assert.equal(r.porEtapa.esfriando.voltaram, 1);
});
t("voltou de outro cliente não conta", () => {
  const r = resultado30d([{ etapa: "risco", customer_key: "a", enviado_em: ha(10), lido_em: null, clicou_em: null }],
    [{ customer_key: "z", criado_em: ha(9) }], agora);
  assert.equal(r.porEtapa.risco.voltaram, 0);
});
t("boas_vindas: voltou = última recarga depois do dia do envio e até 14 dias", () => {
  // envio em 10/12 (Brasília); janela: 11/12 a 24/12
  const env = "2026-12-10T15:00:00Z";
  const linhas = ["a", "b", "c", "d", "e"].map(k => ({ etapa: "boas_vindas", customer_key: k, enviado_em: env, lido_em: null, clicou_em: null }));
  const ultima = new Map([["a", "2026-12-11"], ["b", "2026-12-10"], ["c", "2026-12-24"], ["d", "2026-12-25"]]);
  // a: dia seguinte conta; b: mesmo dia não; c: 14º dia conta; d: 15º dia não; e: sem perfil não
  const r = resultado30d(linhas, [{ customer_key: "b", criado_em: ha(5) }], Date.parse("2026-12-26T12:00:00Z"), ultima);
  assert.equal(r.porEtapa.boas_vindas.enviados, 5);
  assert.equal(r.porEtapa.boas_vindas.voltaram, 2);
});
t("boas_vindas usa o dia de Brasília do envio", () => {
  // 11/12 01:00 UTC = 10/12 22:00 em Brasília: recarga em 11/12 já conta
  const r = resultado30d([{ etapa: "boas_vindas", customer_key: "a", enviado_em: "2026-12-11T01:00:00Z", lido_em: null, clicou_em: null }],
    [], Date.parse("2026-12-20T12:00:00Z"), new Map([["a", "2026-12-11"]]));
  assert.equal(r.porEtapa.boas_vindas.voltaram, 1);
});
t("outras etapas continuam pela linha 'voltou', não pela última recarga", () => {
  const r = resultado30d([{ etapa: "esfriando", customer_key: "a", enviado_em: ha(10), lido_em: null, clicou_em: null }],
    [], agora, new Map([["a", diaBrasilia(agora - 5 * DIA)]]));
  assert.equal(r.porEtapa.esfriando.voltaram, 0);
});
t("diaBrasilia usa UTC-3", () => {
  assert.equal(diaBrasilia("2026-12-20T02:59:59Z"), "2026-12-19");
  assert.equal(diaBrasilia("2026-12-20T03:00:00Z"), "2026-12-20");
});
t("contatoDentroDe14: data de Brasília > hoje - 14", () => {
  assert.equal(contatoDentroDe14("2026-12-07T03:00:00Z", "2026-12-20"), true);  // 07/12 BR = hoje-13
  assert.equal(contatoDentroDe14("2026-12-07T02:59:00Z", "2026-12-20"), false); // 06/12 BR = hoje-14
  assert.equal(contatoDentroDe14("2026-12-20T10:00:00Z", "2026-12-20"), true);
  assert.equal(contatoDentroDe14(null, "2026-12-20"), false);
});
t("resumoFila soma todos os dias da campanha automática", () => {
  const l = (campanha, status, enviado_em = null, lido_em = null, clicou_em = null) => ({ campanha, status, enviado_em, entregue_em: null, lido_em, clicou_em });
  const linhas = [l("auto-risco@2026-12-21", "enviado", ha(2), ha(2)), l("auto-risco@2026-12-22", "enviado", ha(1), null, ha(1)), l("auto-risco@2026-12-22", "pendente"),
    l("auto-risco@2026-12-22", "processando"), l("auto-risco@2026-12-22", "pulado"), l("auto-perdido@2026-12-22", "pendente")];
  assert.equal(campanhaBase("auto-risco@2026-12-22"), "auto-risco");
  assert.equal(campanhaBase("clube-uby"), "clube-uby");
  const r = resumoFila(linhas, "auto-risco");
  assert.deepEqual([r.total, r.pendentes, r.enviados, r.pulados, r.erros, r.entregues, r.lidos, r.cliques], [5, 2, 2, 1, 0, 1, 1, 1]);
  assert.equal(r.primeiro_envio, ha(2)); assert.equal(r.ultimo_envio, ha(1));
  assert.equal(resumoFila(linhas, "auto-perdido").pendentes, 1);
  assert.equal(resumoFila(linhas, "auto-esfriando").total, 0);
});
console.log(`ok: ${n} testes`);
