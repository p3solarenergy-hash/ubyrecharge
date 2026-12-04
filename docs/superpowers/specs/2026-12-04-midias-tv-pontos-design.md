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
- Premissa a confirmar: QR do WhatsApp = sem app, QR da Spott = com app.

**3. Onde recarregar**
- Lista animada dos pontos: Shopping Aurora (AC e DC), Central JK (AC e DC), Posto Robert Koch, Rio Beach EV.
- Santarém fora, a pedido. Só o Robert Koch tem endereço confirmado (Robert Koch, 10, Londrina). Os demais entram só com o nome até o cliente passar os endereços.
- Fechamento: "Sua recarga rende mais" e @uby.recharge.

## Fica para quem produzir
Estilo visual (usar paleta da marca: verde #00E676 sobre fundo escuro #050D0A, fonte Inter, como no linktree), música (opcional, TV pode estar sem som), exportação em MP4 1920x1080.

## Pendências do cliente
- Confirmar a premissa do vídeo 2.
- Endereços dos pontos do vídeo 3.
