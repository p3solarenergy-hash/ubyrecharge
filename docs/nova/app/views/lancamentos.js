/* Central de lançamentos — o mapa de "onde cada informação entra".
   Cada cartão leva, com um clique, direto para a tela onde aquele dado é lançado
   (Importar, Contas a pagar, Parâmetros e custos, Fechamento, Obras, Tarefas, Clube…).
   Esta tela não grava nada: só organiza os atalhos por assunto e por ritmo (dia a dia, mês, quando mudar). */
(function () {
  "use strict";
  const { esc } = UBY;
  const P = (tab, focus) => `#/parametros/${tab}${focus ? `/-/${encodeURIComponent(focus)}` : ""}`;
  const WHEN = { dia: "Dia a dia", mes: "Todo mês", evento: "Quando mudar" };
  const ui = { when: "", q: "" };

  // when: ritmo do lançamento · route: tela onde lança · more: atalhos de consulta (onde ver o resultado).
  const GROUPS = [
    { id: "recargas", title: "Rede de recargas", sub: "O que os carregadores venderam e como cada ponto funciona.", items: [
      { icon: "⇪", t: "Planilhas de recargas", d: "Spott, Move, Raio e Go Grid: arraste os arquivos (ou busque a Move direto, sem baixar). A plataforma separa por carregador e mês, não duplica e guarda versão para desfazer.", freq: "diário ou semanal", when: "dia", route: "#/importar", where: "Importar planilhas", more: [["Ver no Comando da rede", "#/comando"], ["Carregadores", "#/unidades"]] },
      { icon: "◎", t: "Cadastro de clientes", d: "Planilha de clientes exportada da plataforma de recarga. Só os clientes novos entram; os que já existem ficam preservados.", freq: "mensal", when: "mes", route: "#/importar", where: "Importar planilhas · Cadastro de clientes", more: [["Ver o cadastro oficial", "#/clientes/cadastro"]] },
      { icon: "✓", t: "Carregadores na operação UBY", d: "Marca quais carregadores entram na operação UBY (resultado, rateio dos custos centrais e cotistas).", freq: "quando um ponto entra ou sai", when: "evento", route: P("carregador", "sec:operacao"), where: "Parâmetros e custos · Por carregador · Operação", more: [["Ver a configuração da rede", "#/configuracao"]] },
      { icon: "◔", t: "Horário, potência e cortesias", d: "Dias e horas de funcionamento, início da operação, conectores, potência do local e quem absorve as cortesias. É a base da ocupação e do rateio por potência.", freq: "quando mudar o funcionamento", when: "evento", route: P("carregador", "sec:operacao"), where: "Parâmetros e custos · Por carregador · Operação", more: [["Ver a ocupação", "#/uso"]] }
    ] },
    { id: "clientes", title: "Clientes e Clube", sub: "Relacionamento com quem recarrega.", items: [
      { icon: "✦", t: "Clube UBY", d: "Participantes, parceiros, cupons e benefícios. Sincroniza o formulário de cadastro do clube.", freq: "mensal", when: "mes", route: "#/clube", where: "Clientes e Clube · Clube UBY" },
      { icon: "✉", t: "Envios por WhatsApp", d: "Mensagens para clientes (campanhas, recuperação de quem parou de carregar) e o histórico do que foi enviado.", freq: "quando houver campanha", when: "evento", route: "#/envios", where: "Clientes e Clube · Envios WhatsApp", more: [["Quem recuperar", "#/clientes/ausentes"]] }
    ] },
    { id: "pagar", title: "Contas a pagar e banco", sub: "O que sai do caixa e a conferência com o extrato.", items: [
      { icon: "⇣", t: "Boleto ou conta a pagar", d: "Envie o PDF ou a foto do boleto: a plataforma lê valor, vencimento e fornecedor, e você escolhe o carregador ou a matriz.", freq: "a cada boleto", when: "dia", route: P("boleto"), where: "Contas a pagar · Lançar boleto", more: [["Ver as contas a pagar", P("contas")]] },
      { icon: "✔", t: "Marcar pago, agendar ou reabrir", d: "Lista de tudo que vence, com a baixa de cada conta.", freq: "a cada pagamento", when: "dia", route: P("contas"), where: "Contas a pagar", more: [["Avisos e contas a vencer", "#/avisos"]] },
      { icon: "🏦", t: "Extrato bancário", d: "Carregue o extrato do banco para conciliar entradas e saídas com as contas lançadas e os repasses recebidos.", freq: "semanal", when: "dia", route: P("pagamentos"), where: "Contas a pagar · Conciliação bancária" }
    ] },
    { id: "custos", title: "Custos, contratos e documentos", sub: "O que pesa no resultado de cada carregador e da matriz.", items: [
      { icon: "⚡", t: "Fatura de energia", d: "Fatura da Copel (leitura do PDF) e arrendamento, por carregador e competência.", freq: "mensal", when: "mes", route: P("carregador", "sec:energia"), where: "Parâmetros e custos · Por carregador · Energia" },
      { icon: "＋", t: "Custo de um carregador", d: "Internet, aluguel, seguro, manutenção, câmera… Uma linha por custo: se entra no resultado e se gera conta a pagar.", freq: "quando surgir um custo", when: "evento", route: P("carregador", "nc"), where: "Parâmetros e custos · Por carregador · Custos e contas" },
      { icon: "◇", t: "Contrato e divisão de cada carregador", d: "Modelo (UBY, parceiro, P3), % de gestão, plataforma, área, royalty, investimento e metas, por competência. Escolha o carregador:", freq: "quando o contrato mudar", when: "evento", stations: true, where: "Parâmetros e custos · Por carregador" },
      { icon: "⌂", t: "Repasse à área (dono do local)", d: "% do faturamento ao dono do local e reembolso de energia, com vencimento.", freq: "mensal", when: "mes", route: P("carregador", "sec:area"), where: "Parâmetros e custos · Por carregador · Área" },
      { icon: "▦", t: "Custos centrais da matriz", d: "Aluguel, contador, sistemas, tributos corporativos: recorrente, parcelado ou pontual, com a regra de rateio entre os carregadores.", freq: "quando surgir um custo", when: "evento", route: P("matriz"), where: "Parâmetros e custos · Custos centrais", more: [["Ver o rateio no resultado", "#/financeiro/matriz"]] },
      { icon: "🗎", t: "Notas, boletos e contratos (arquivos)", d: "Anexe nota fiscal, fatura, comprovante ou contrato à competência. Arquivo privado, só para quem está logado.", freq: "a cada documento", when: "dia", route: P("documentos"), where: "Parâmetros e custos · Documentos" },
      { icon: "%", t: "Cotas, cotistas e impostos", d: "Valor da cota por rodada, cotistas, fundo de reserva e a alíquota (ou o valor exato da guia) do imposto de cada mês.", freq: "mensal ou a cada mudança", when: "mes", route: P("cotas"), where: "Parâmetros e custos · Cotas e impostos", more: [["Destinos do resultado", "#/financeiro/destinos"]] }
    ] },
    { id: "fechamento", title: "Fechamento do mês", sub: "Conferir, aprovar e publicar.", items: [
      { icon: "☑", t: "Conferir o que falta no mês", d: "Lista do que ainda falta lançar na competência: recargas, energia, custos, impostos, pagamentos e recebidos.", freq: "mensal", when: "mes", route: P("fechamento", "sec:falta"), where: "Resultado e fechamento · Fechamento do mês" },
      { icon: "⇄", t: "Conferência dos recebidos", d: "O que a plataforma calcula que a UBY e a P3 deveriam receber × o que caiu na conta.", freq: "mensal", when: "mes", route: P("fechamento", "sec:recebidos"), where: "Resultado e fechamento · Fechamento do mês · Recebidos" },
      { icon: "✓", t: "Aprovar e publicar o fechamento", d: "Aprovar congela os números do mês; publicar gera os documentos de cotistas e áreas.", freq: "mensal", when: "mes", route: P("fechamento", "sec:aprovar"), where: "Resultado e fechamento · Fechamento do mês · Aprovar", more: [["Documentos publicados", "#/arquivo"], ["Gerar relatórios", "#/relatorios"]] }
    ] },
    { id: "obras", title: "Obras e implantação", sub: "Do ponto prospectado ao carregador ligado.", items: [
      { icon: "⌑", t: "Obras, fases e pendências", d: "Nova obra, avanço das fases, protocolos, responsáveis, prazos e documentos da obra.", freq: "contínuo", when: "dia", route: "#/obras", where: "Obras e implantação · Obras e pendências", more: [["Prazos e pendências", "#/obras/prazos"]] },
      { icon: "☰", t: "Tarefas da equipe", d: "Central compartilhada de tarefas, com responsável e prazo.", freq: "contínuo", when: "dia", route: "#/tarefas", where: "Obras e implantação · Tarefas" },
      { icon: "⌖", t: "Pontos do mapa", d: "Ligar um ponto do mapa de implantação a uma obra.", freq: "quando surgir um ponto", when: "evento", route: "#/mapa", where: "Obras e implantação · Mapa de implantação" },
      { icon: "⚡", t: "Concessionária e orçamentos", d: "Protocolos, pareceres de acesso, projetos e orçamentos de engenharia.", freq: "contínuo", when: "evento", route: "#/engenharia", where: "Obras e implantação · Engenharia e concessionária" },
      { icon: "∿", t: "Medições dos analisadores", d: "Arquivos dos analisadores de energia instalados nos locais.", freq: "a cada medição", when: "evento", route: "#/analisadores", where: "Obras e implantação · Analisadores de energia" }
    ] }
  ];
  const norm = s => String(s ?? "").toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "");

  function card(it, stations) {
    const chips = it.stations ? `<div class="lan-chips">${stations.map(s => `<a class="lan-chip" href="#/parametros/carregador/${encodeURIComponent(`${s.workId}|${s.station}`)}" title="Abrir os parâmetros de ${esc(s.station)}">${esc(UBY.shortStation ? UBY.shortStation(s.station) : s.station)}</a>`).join("") || "<small>Nenhum carregador carregado ainda.</small>"}</div>` : "";
    const route = it.route || "#/parametros/carregador";
    return `<article class="lan-card"${UBY.goAttr(route, `Abrir: ${it.where}`)} data-when="${it.when}" data-hay="${esc(norm(`${it.t} ${it.d} ${it.where} ${it.freq}`))}">
      <div class="lan-top"><i class="lan-ico" aria-hidden="true">${it.icon}</i><div><h3>${esc(it.t)}</h3><span class="badge ${it.when === "dia" ? "ok" : it.when === "mes" ? "warn" : "neutral"}">${esc(it.freq)}</span></div></div>
      <p>${esc(it.d)}</p>${chips}
      <div class="lan-foot"><small title="Caminho pelo menu">${esc(it.where)}</small>
        <span class="lan-actions">${(it.more || []).map(([l, h]) => UBY.jump(h, esc(l))).join("")}<a class="btn primary link-btn" href="${esc(route)}">${it.stations ? "Abrir" : "Lançar"} →</a></span></div>
    </article>`;
  }

  function applyFilter(target) {
    const q = norm(ui.q).trim();
    let shown = 0;
    target.querySelectorAll(".lan-card").forEach(el => {
      const ok = (!ui.when || el.dataset.when === ui.when) && (!q || el.dataset.hay.includes(q));
      el.hidden = !ok;
      if (ok) shown++;
    });
    target.querySelectorAll(".lan-group").forEach(sec => { sec.hidden = !sec.querySelector(".lan-card:not([hidden])"); });
    const empty = target.querySelector("#lanEmpty");
    if (empty) empty.hidden = shown > 0;
    target.querySelectorAll("#lanWhen button").forEach(b => b.classList.toggle("on", (b.dataset.when || "") === ui.when));
  }

  function render(target) {
    let stations = [];
    try { stations = UBY.data("financeStations") || []; } catch (_) {}
    // UBY primeiro; carregadores só com gestão por último.
    stations = [...stations].sort((a, b) => Number(!!b.included) - Number(!!a.included));
    const total = GROUPS.reduce((t, g) => t + g.items.length, 0);
    target.innerHTML = `
      <div class="hero"><div><p class="eyebrow">Entrada de dados</p><h1>Central de lançamentos</h1>
        <p class="lead">O mapa de onde cada informação entra na plataforma. Escolha o que quer lançar e vá direto para a tela certa.</p></div>
        <div class="callout"><strong>Tudo grava na base da UBY</strong><small>Cada lançamento fica com histórico e registro de quem fez. Depois de lançar, os painéis se atualizam sozinhos; se não, use ↻ no topo. Errou? Veja ${UBY.jump("#/backups", "Backups e restauração")}.</small></div></div>
      <div class="toolbar lan-bar">
        <div class="seg" id="lanWhen"><button type="button" data-when="">Tudo (${total})</button>${Object.entries(WHEN).map(([k, l]) => `<button type="button" data-when="${k}">${l}</button>`).join("")}</div>
        <input class="search" id="lanSearch" type="search" placeholder="Procurar: boleto, energia, extrato, obra…" value="${esc(ui.q)}" aria-label="Procurar um tipo de lançamento">
      </div>
      ${GROUPS.map(g => `
        <section class="section lan-group"><div class="section-head"><div><p class="kicker">${esc(g.title)}</p><h2>${esc(g.sub)}</h2></div></div>
          <div class="lan-grid">${g.items.map(it => card(it, stations)).join("")}</div>
        </section>`).join("")}
      <div class="note" id="lanEmpty" hidden>Nenhum lançamento com esse filtro. Limpe a busca ou escolha “Tudo”.</div>`;
    target.querySelectorAll("#lanWhen button").forEach(b => b.onclick = () => { ui.when = b.dataset.when || ""; applyFilter(target); });
    const s = target.querySelector("#lanSearch");
    s.oninput = () => { ui.q = s.value; applyFilter(target); };
    applyFilter(target);
  }

  UBY.register("lancamentos", { render });
})();
