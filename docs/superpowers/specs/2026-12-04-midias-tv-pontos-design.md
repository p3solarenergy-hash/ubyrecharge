# Mídias de publicidade para as TVs dos pontos Uby

## Intenção
Parceria colocou TVs nos pontos de recarga. Quem está carregando espera 20 a 30 minutos olhando a tela, provavelmente sem som. Objetivo: usar esse tempo para (1) divulgar o cashback ativo, (2) ensinar as duas formas de iniciar a recarga e (3) divulgar os pontos da rede.

## Metas / não-metas
- Metas: 3 vídeos de até 20 s, 16:9, legíveis sem som, com texto grande e uma ideia por vídeo.
- Não-metas: vídeos longos, narração, QR code dentro do vídeo (cada ponto tem os seus), preços de kWh.
- Anti-meta: número, regra ou endereço errado na tela. Todo texto vem de fonte confirmada.

## Abordagem escolhida (decisão do cliente: IA, sem Canva)
- A IA (Higgsfield) gera só imagens e clipes de fundo: carro elétrico, carregador, celular, cenas de recarga.
- Texto e valores entram por cima com o sistema de vídeo do repositório (`video/render.js`, `video/scenes.html`), para saírem sempre corretos. Decisão minha: IA erra texto e números.
- Descartado: Canva (assinatura desativada), vídeo 100% IA (texto e números imprecisos).

## Vídeos
**1. Cashback (campanha `cashback-dez-2026`)**
- 0-3 s: "Quanto mais você carrega, mais volta pra você"
- 3-15 s: faixas entram uma a uma: 350-500 kWh = 10% · 500-650 = 11,5% · 650-800 = 13% · 800+ = 14%
- 15-20 s: "Cashback máximo de R$ 200 por cliente · Válido para o consumo de dezembro/2026"
- O mês fica como campo trocável. Os valores "a partir de R$" ficam como detalhe pequeno ou fora, decisão minha por legibilidade.

**2. Como carregar (dois QR codes)**
- 0-4 s: "Viu 2 QR codes no carregador?"
- 4-11 s: um QR = carregar sem baixar app (WhatsApp)
- 11-17 s: o outro QR = carregar pelo app Spott
- 17-20 s: "Aponte a câmera para o QR do carregador. Escolha o seu."
- Confirmado pelo cliente: QR do WhatsApp = sem app, QR da Spott = com app.

**3. Onde recarregar (endereços conferidos pelo cliente em 2026-12-04)**
- 0-2 s: "Onde carregar com a Uby em Londrina"
- 2-6 s: Posto Robert Koch · Av. Robert Koch, 10 · 60 kW DC
- 6-10 s: Posto Central JK · Av. Juscelino Kubitschek, 1395 · 80 kW DC e 22 kW AC
- 10-15 s: Shopping Aurora · Av. Ayrton Senna da Silva, 400 · 1º subsolo · 5 DC de 30 kW e 2 AC de 22 kW
- 15-18 s: "Em breve": Posto Araguaia (Rua Araguaia, 345) e Posto Rodoviária (Av. Dez de Dezembro, 1897). Rótulo "Em breve" bem visível, porque ainda não operam. Decisão minha, o cliente pode tirar.
- 18-20 s: "Sua recarga rende mais" e @uby.recharge
- Fora da série: Santarém (a pedido) e Rio Beach EV (não está na lista conferida).

## Fica para quem produzir
Estilo visual (usar paleta da marca: verde #00E676 sobre fundo escuro #050D0A, fonte Inter, como no linktree), música (opcional, TV pode estar sem som), exportação em MP4 1920x1080.

## Custo de geração (cotação Higgsfield, 2026-12-04)
Saldo: 6,78 créditos (plano grátis).
- Clipe de vídeo IA de 5 s, 720p, sem áudio: 35 créditos. Rascunho 480p de 4 s: 12 créditos.
- Imagem IA 16:9, 2k, qualidade média: 1,75 crédito.
- Conclusão: o saldo não paga nenhum clipe de vídeo. Paga até 3 imagens.

## Pendências do cliente
- Escolher a opção de produção (ver conversa): imagens IA animadas, fotos reais ou comprar créditos.
