// Testa as regras puras do wa-disparo (regras.ts, sem imports; Node 22 remove os tipos).
import assert from "node:assert/strict";
import { boasVindasPodem, campanhaBase, montarTexto, escolherVia, semTexto } from "../supabase/functions/wa-disparo/regras.ts";

const base = { autoAtivo: true, autoHoje: 0, autoLimite: 20, manualAtivo: true, manualHoje: 0, manualLimite: 50 };
const LINK = "https://ubyrecharge.net.br/nova/beneficio.html";
const BV = "Oi {nome}, bem-vindo!\n\nObrigado por carregar com a gente em {local}!\n\nAcesse {link}\nResponda SAIR para parar.";

let n = 0;
const t = (nome, fn) => { fn(); n++; };

t("campanhaBase tira o sufixo de data", () => {
  assert.equal(campanhaBase("auto-esfriando@2026-12-15"), "auto-esfriando");
  assert.equal(campanhaBase("promo-natal"), "promo-natal");
});
t("montarTexto mantém {nome} e {link}", () => {
  assert.equal(montarTexto("Oi {nome}! {link}", "Ana", "abc", null), `Oi Ana! ${LINK}?c=abc`);
  assert.equal(montarTexto("Oi, {nome}! {link}", null, null, null), `Oi! ${LINK}`);
});
t("montarTexto com local preenche", () => {
  assert.equal(montarTexto(BV, "Ana", "x", "Posto Uby"),
    `Oi Ana, bem-vindo!\n\nObrigado por carregar com a gente em Posto Uby!\n\nAcesse ${LINK}?c=x\nResponda SAIR para parar.`);
});
for (const vazio of [null, "", "   "]) {
  t(`montarTexto com local ${JSON.stringify(vazio)} remove a linha sem deixar linha em branco dobrada`, () => {
    const r = montarTexto(BV, "Ana", "x", vazio);
    assert.equal(r, `Oi Ana, bem-vindo!\n\nAcesse ${LINK}?c=x\nResponda SAIR para parar.`);
    assert.ok(!r.includes("{local}") && !r.includes("Obrigado") && !/\n\n\n/.test(r));
  });
}
t("montarTexto sem {local} no modelo não altera nada", () => {
  assert.equal(montarTexto("A\n\n\nB", null, null, null), "A\n\n\nB");
});
t("escolherVia: as duas podem, auto primeiro", () => {
  assert.deepEqual(escolherVia(base), ["auto", "manual"]);
});
t("escolherVia: auto no limite devolve só manual", () => {
  assert.deepEqual(escolherVia({ ...base, autoHoje: 20 }), ["manual"]);
});
t("escolherVia: manual no limite ou desligada devolve só auto", () => {
  assert.deepEqual(escolherVia({ ...base, manualHoje: 50 }), ["auto"]);
  assert.deepEqual(escolherVia({ ...base, manualAtivo: false }), ["auto"]);
});
t("escolherVia: auto desligada devolve só manual", () => {
  assert.deepEqual(escolherVia({ ...base, autoAtivo: false }), ["manual"]);
});
t("escolherVia: nenhuma pode", () => {
  assert.deepEqual(escolherVia({ ...base, autoAtivo: false, manualAtivo: false }), []);
  assert.deepEqual(escolherVia({ ...base, autoHoje: 20, manualHoje: 50 }), []);
});
t("semTexto desliga só a via sem texto", () => {
  assert.deepEqual(semTexto("auto", "auto-risco"), { campo: "auto_ativo", motivo: "campanha auto-risco sem texto cadastrado; via auto desligada" });
  assert.deepEqual(semTexto("manual", "promo"), { campo: "ativo", motivo: "campanha promo sem texto cadastrado; via manual desligada" });
});
t("boasVindasPodem: com 3 erros, uma tentativa por dia", () => {
  assert.equal(boasVindasPodem(true, 0, 15, 30, 8), true);
  assert.equal(boasVindasPodem(true, 3, 15, 5, 8), false);
  assert.equal(boasVindasPodem(true, 3, 8, 4, 8), false);
  assert.equal(boasVindasPodem(true, 4, 8, 5, 8), true);
  assert.equal(boasVindasPodem(false, 0, 8, 5, 8), false);
});
console.log(`ok: ${n} testes`);
