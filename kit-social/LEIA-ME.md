# Gerador de arte — Uby Recharge

Gera a arte do post diário (Instagram/Facebook, 1080x1350) sempre no mesmo padrão:
logo oficial no topo, título em caixa alta com uma linha em verde, subtítulo, 2 a 4 blocos de dados
com ícone, fonte da notícia, foto à direita com corte em raio verde e rodapé azul-marinho
("UBY RECHARGE. ENERGIA PARA SEGUIR EM FRENTE." + Instagram/WhatsApp + "Saiba mais pelo link na bio!").

O texto é escrito exatamente como está no JSON — nada é reescrito por IA.

## Como a rotina usa
1. Monta um `<AAAA-MM-DD>-arte.json` igual ao `exemplo-post.json`.
2. Roda `node gerar_arte.js post.json saida.png` (no ambiente da Claude, com Playwright).
3. Salva `<AAAA-MM-DD>-arte.png` ao lado do post do dia em `Posts Diarios/<AAAA-MM>/`.

## Campos do JSON
- `titulo`: 3 ou 4 linhas curtas (até ~14 caracteres cada).
- `destaque`: número da linha que fica verde (0 = primeira).
- `subtitulo`: 1 frase (até ~110 caracteres).
- `dados`: 2 a 4 itens `{icone, numero, rotulo, texto}`. Ícones: grafico, plug, raio, pin, carro, folha, pizza, predio, casa, dinheiro.
- `fonte`: veículo e data.
- `foto`: arquivo dentro de `fotos/`.

## Banco de fotos (`fotos/`) — SÓ FOTOS REAIS
`uby-real-1..7.jpg` são quadros em alta tirados do vídeo real da Sanambi (criativos/2026-10-15-sanambi):
1-2 = conectores DC plugados (close); 3 = caminhão carregando no totem; 5-7 = totem UBY (CHINT) com piso verde.
Não usar fotos de IA (ficaram ruins). Para novas fotos: tirar no celular (vertical) nos pontos UBY e jogar aqui,
ou extrair quadros de vídeos reais com ffmpeg (cortar legendas queimadas).
Campo opcional `foto_pos` no JSON (ex.: "25% 30%") ajusta o enquadramento da foto na arte e no Reels.

## Reels v2 (vídeo 1080x1920, ~13-15s, COM trilha)
`node gerar_reels.js post.json saida.mp4` — mesmo JSON da arte.
Visual igual aos criativos UBY do HyperFrames (criativos/uby-propaganda): fundo #050D0A, grid, brilhos verde/ciano,
"UBY" fantasma, título pesado com linha em verde neon. Cenas: 1) gancho (chamada + título + subtítulo);
2) foto real em card com borda neon + blocos de dados; 3) assinatura (logo, "Energia para seguir em frente", botão CTA).
Trilha: assets/music.mp3 (procedural, gerada por criativos/uby-propaganda/audio/gen_audio.py — sem direitos autorais).
Campos extras: `chamada` (ex.: "PARA CONDOMÍNIOS", "MERCADO EV") e `cta` (padrão "Fale com a UBY · link na bio").

## Peças especiais (manual, HyperFrames)
Para vídeos "hero" (inauguração de ponto, campanha, vídeo com filmagem real), continuar usando os projetos HyperFrames em
Desktop\UBY RECHARGE\criativos (uby-propaganda, anatomy-carregador-ev, 2026-10-15-sanambi). A rotina não roda HyperFrames;
ela usa o mesmo visual e a mesma trilha no gerador automático.

## Linha editorial (decidido em 23/10/2026)
- Foco COMERCIAL. Não divulgar números internos da operação (recargas, kWh, faturamento, clientes).
- Blocos de dados: em posts comerciais, use benefícios curtos no campo `numero` (ex.: "Rápido", "Seguro", "24h" só se for verdade). Números só quando vierem de notícia pública.
- Novos pontos: só nome, cidade e tipo de carregador de pontos JÁ concluídos. Nunca prospecção/negociação.

## Tratamento da foto (desde 23/10)
Os geradores aplicam automaticamente o "filtro Uby" em qualquer foto: menos saturação, mais contraste, tom azul-marinho/verde
por cima, sombra em cima e embaixo e brilho verde no pé. Assim a foto "conversa" com o resto da arte.
Escolha da foto: prefira foto com UM elemento forte (totem com logo, conector plugado) e enquadre com `foto_pos`
para o logo/tela do totem ficar visível. Evite fotos com muita rua, céu branco ou marcas de terceiros em destaque.

## Guia de texto (criatividade) — OBRIGATÓRIO
A estrutura é fixa; o texto NÃO pode ser genérico. Antes de escrever, defina: quem é o leitor (dono de posto, síndico,
gestor de frota, motorista) e qual a dor/desejo dele.
1. Escreva 5 ganchos diferentes e escolha o melhor. Técnicas: pergunta que cutuca ("Ele para aí?"), contraste
   ("Gasolina sobe. Tomada não."), cena do dia a dia ("8% de bateria e nenhum carregador à vista"), fala direta com o
   público ("Síndico, essa é pra você"), virada de expectativa, humor leve.
2. Título da arte: 3-4 linhas curtas, falado como gente, com UMA linha de impacto em verde. Nada de título-manchete
   corporativo ("Soluções em recarga para seu negócio" = proibido).
3. Blocos: o `numero` é uma expressão curta e concreta ("Café + recarga", "Chave na mão", "No mapa"), não adjetivo solto.
   O `texto` mostra o ganho do cliente, não a característica do produto.
4. Legenda: comece com o gancho, conte uma mini-história ou cena, entregue 1 ideia só, feche com CTA específico
   ("Chama no WhatsApp e pergunta como funciona no seu posto").
5. Palavras proibidas/clichês: "soluções", "inovador", "revolucionário", "o futuro chegou", "sustentabilidade" solta,
   "não perca", "confira". Sem exagero de emoji.
6. `chamada` do Reels fala com o público ("DONO DE POSTO, ANOTA ESSA", "SÍNDICO, OLHA ISSO", "NOTÍCIA QUENTE").
7. Em post comercial, deixe `fonte` vazio (não aparece).
Exemplo de referência: exemplo-post.json (postos).

## Regra de 2 versões (decidido pelo dono em 29/10/2026) — OBRIGATÓRIO
Todo post sai em DUAS versões, com o mesmo texto e legendas:
- Versão A: foto REAL do banco (fotos/), só se tiver ligação clara com o assunto (se nenhuma combinar, dizer isso no post.md).
- Versão B: imagem CRIADA para o assunto (Canva generate-image, vertical 3:4, sem texto/logos/marcas/placas). Isto substitui a antiga proibição de imagem de IA.
  Como obter em alta: generate-image -> create-design (Instagram retrato) -> read-design (open_transaction) -> edit-design (apagar elementos de modelo + insert_fill 1080x1440 com o media id) -> commit -> export-design jpg 1080x1440 -> baixar a URL export-download.canva.com com curl.
  Salvar como <data>-arte-ia.png/.jpg, <data>-reels-ia.mp4, <data>-arte-ia.json e <data>-foto-ia.jpg.
- Na aprovação, enviar as duas versões e perguntar qual publicar (A ou B).

## Dois formatos, intercalados (decidido pelo dono em 04/11/2026) — OBRIGATÓRIO
O foco editorial é a UBY COMO REDE DE ELETROPOSTOS (carregar fora de casa, inclusive para quem mora em apartamento/não tem onde carregar). Obras para terceiros ficam em segundo plano.
Intercalar os formatos a cada post (olhar o último post em Posts Diarios para saber o próximo):
- FORMATO A (padrão original): arte única 1080x1350 + Reels. `gerar_arte.js` + `gerar_reels.js`, mesmo JSON do exemplo-post.json.
- FORMATO B (carrossel): 5-6 slides 1080x1350, visual escuro, uma ideia por slide. `node gerar_carrossel.js carrossel.json <data>-carrossel` gera <data>-carrossel-01..06.png. Tipos de slide: capa, texto, dado, lista, cta. Destaque verde com **palavra**. Ver exemplo em Posts Diarios/2026-11/2026-11-04-carrossel.json. Publicar com Windsor `create_carousel_post` (JPEGs no bucket social-posts).
Temas: misturar o que está em alta no mercado EV com a proposta da rede Uby ("carrega na Uby"). Nada de número interno nem ponto em obra/prospecção.

## Reels v3: locução + legenda (decidido pelo dono em 04/11/2026) — OBRIGATÓRIO
Todo Reels sai com LOCUÇÃO em português do Brasil e LEGENDA animada queimada no vídeo (palavra falada em verde, no ritmo da voz).
- Voz: Kokoro offline (`gerar_voz.py`, baixa o modelo do GitHub na 1ª vez, ~350 MB, cache em /tmp/kokoro). Vozes: `pm_alex` (padrão, masculina), `pf_dora`, `pm_santa`. Campo opcional `"voz"` no JSON.
- `gerar_reels.js` chama a voz sozinho: `NODE_PATH=/opt/npm-tools/node_modules node gerar_reels.js post.json saida.mp4` (use `--sem-voz` só para teste). A duração do vídeo segue a fala (~20-25 s).
- Texto falado (automático): chamada + título (gancho) → texto de cada bloco de dados (um cartão por vez) → "Uby Recharge. <cta>". Para controlar: `"locucao": {"gancho":"...","dados":["..."],"fechamento":"..."}`. Pronúncia (Uby→"Úbi") já tratada no script.
- Teste rápido de enquadramento/legenda sem renderizar o vídeo: `QUADROS=2,10,14 node gerar_reels.js post.json saida` grava PNGs.
- Render completo leva ~3 min por vídeo.

## Regra de 2 versões continua valendo (A foto real + B imagem criada no Canva), para arte única E Reels
Versão B: Canva generate-image (3:4, sem texto/logo/marca) → create-design (Instagram retrato) → read-design (open_transaction) → edit-design (apagar elementos de modelo + insert_fill 1080x1440) → commit → export-design jpg 1080x1440 → baixar com curl para fotos/<data>-foto-ia.jpg → mesmo JSON com "foto" apontando para ela.
Exemplo (04/11): 2026-11-arte-A/B e 2026-11-reels-A/B, tema frota.
No carrossel (formato B), a versão com imagem criada vale para a foto da capa.

## Mix de temas PRÉ-APROVADO (decidido pelo dono em 04/11/2026) — OBRIGATÓRIO
O dono NÃO quer escolher tema a cada post: a rotina escolhe sozinha, sempre um assunto DIFERENTE dos últimos 3 semanas, sempre dos temas mais em alta e SEMPRE ligado à proposta da Uby: crescer como REDE de eletropostos (carregar fora de casa, inclusive para quem não pode ter carregador em casa). Obra/instalação para terceiros fica em segundo plano e não é tema principal.
Rodízio de 5 linhas (não repetir a mesma linha duas vezes seguidas):
1. CARRO/LANÇAMENTO DO MOMENTO + ONDE CARREGAR: elétricos mais vendidos e comentados (ex.: BYD Dolphin Mini, Geely EX2, lançamentos, novas marcas) e a ponte "e onde você carrega? Na Uby". Buscar notícia/lançamento atual (WebSearch, últimas 48h-7 dias, confirmar data lendo a matéria). Só fatos e números públicos.
2. MERCADO/NOTÍCIA: vendas, regras, preços de energia/combustível, infraestrutura de recarga (ABVE, Fenabrave etc.). Traduzir para "o que muda pra você" e fechar com a rede Uby.
3. ONDE CARREGAR / MEDOS DE QUEM QUER COMPRAR: "e se acabar a bateria?", "moro em apartamento", "vou viajar", "não tenho garagem". A rede Uby como resposta.
4. MITO x VERDADE / EDUCATIVO: tempo de recarga (AC x DC), custo por km, vida da bateria, recarregar até 100%. Só fatos verificáveis, sem inventar número.
5. DIA A DIA NA UBY: cenas de uso (carregar enquanto toma um café, faz compras, resolve algo), usando fotos reais dos nossos pontos. Sem números internos.
Regras: ganchos novos a cada post (checar posts anteriores); alternar também o formato (arte única + Reels / carrossel) e manter as 2 versões (A foto real, B imagem criada). Em dúvida entre dois temas, escolher o mais em alta. Nunca perguntar ao dono qual tema usar; ele só aprova ou ajusta o resultado final.

## Pronúncia na locução (corrigido em 04/11/2026)
A marca fala-se "Úbi Ritchárdji" (Uby Recharge). O gerar_voz.py já aplica isso ("Recharge" -> "Ritchárdji", "Uby" -> "Úbi"). Se o dono pedir outro ajuste de pronúncia, editar a lista PRON em gerar_voz.py.

## Banco de fotos do Drive (adicionado em 04/11/2026)
O dono liberou a pasta do Google Drive https://drive.google.com/drive/folders/1FVcl6kYvlBFo5t8LJuje52Q3yhb2qmw_ como base de fotos REAIS para usar sempre que precisar.
- 14 fotos selecionadas e tratadas já estão em fotos/: uby-drive-totem-1..3, uby-drive-vaga-1..5, uby-drive-carregando-1..5, uby-drive-obra-1. PREFERIR estas às antigas uby-real-* (que são quadros de vídeo).
- Catálogo completo (90 fotos, com qualidade e riscos): fotos/CATALOGO-DRIVE.md. Para usar outra foto do Drive: buscar pelo nome no Drive (search_files parentId), baixar (download_file_content) e tratar (exif_transpose, lado maior 2000 px).
- Cuidados: placa de carro legível, rosto identificável, outdoor/marca de terceiros em destaque (Red Bull no ponto CHINT, bandeira do posto) -> recortar com foto_pos ou escolher outra. "obra" só em post sobre instalação (segundo plano).
- Arquivos acima de ~6 MB não baixam pelo conector; se precisar de um deles, pedir ao dono para reduzir.

## Personagem do dono nos Reels (04/11/2026)
assets/personagem/boca_fechada.png e boca_aberta.png (personagem 3D criado no Canva a partir da foto do dono). O gerar_reels.js coloca o personagem num círculo com borda verde no canto superior direito e abre/fecha a boca no ritmo da locução. Para desligar num post: "personagem": false no JSON.
Voz própria: se o dono mandar gravações (seg0, seg1, ... uma por frase do roteiro), rodar com VOZ_PROPRIA=<pasta> node gerar_reels.js ... para usar a voz dele no lugar da automática.

## CARROSSEL = MODELO ESCURO (restaurado em 06/11/2026) — NÃO MUDAR
O padrão oficial do carrossel é o visual ESCURO publicado em 04/11 (https://www.instagram.com/p/DfUV0VggkLu/): fundo #050D0A com grade e brilho verde,
logo_dark no topo, contador "02/06", título Poppins 800 branco com palavra em verde, bolinhas de progresso e @uby.recharge no rodapé; capa com foto cheia escurecida
e "ARRASTE →"; slide de lista em cartões com check verde; último slide com botão verde. O gerar_carrossel.js atual já faz isso.
A versão antiga (painel branco + foto em raio) foi movida para _descartar/gerar_carrossel_painel-branco.js. Não voltar para ela.

## REGRAS NOVAS (decididas pelo dono em 05-06/11/2026) — OBRIGATÓRIO, substituem o que conflitar acima
1. FREQUÊNCIA: 3 posts por semana, ALTERNANDO os formatos: um dia CARROSSEL (modelo escuro), no seguinte VÍDEO (Reels com locução). Olhar o último post em Posts Diarios para saber qual é o próximo.
2. FOTO DE CAPA/ARTE: usar SEMPRE imagem CRIADA (Canva generate-image, vertical 3:4, sem texto/logo/marca) e NÃO fotos do banco (fotos/). O dono achou a foto do banco feia na capa. Só voltar a usar foto do banco quando o dono indicar uma foto específica.
   Isso vale para carrossel (capa) e Reels. Não é mais preciso gerar versão A (foto do banco): sai uma versão só, com imagem criada (arquivos com sufixo -ia podem ser o padrão).
3. CARROSSEL: sempre no modelo escuro (seção acima). Não voltar ao painel branco.

## ROTINA SEMANAL (decidida pelo dono em 06/11/2026) — OBRIGATÓRIO
- Posta de SEGUNDA a SEXTA, 1 por dia, alternando carrossel e vídeo (Reels).
- Toda SEGUNDA de manhã a rotina monta o CRONOGRAMA da semana (Posts Diarios/<AAAA-MM>/<data-da-segunda>-cronograma.md: dia, formato, linha do mix, tema, gancho provisório, fonte) e envia ao dono. Os temas ficam PRÉ-APROVADOS.
- Cada post do dia é PUBLICADO AUTOMATICAMENTE (sem novo "aprovado"), com notificação ao dono. Se a QC reprovar ou a publicação falhar, NÃO publica e avisa.
- Rotina agendada: "Uby posts: seg a sex (carrossel/Reels alternados)", 07:47 (Brasília).

## Voz e personagem mais naturais (11/11/2026, pedido do dono)
- VOZ: cada trecho da locução agora passa por um tratamento de estúdio (EQ de voz, compressão, de-esser e ambiência leve) e o ritmo varia por parte (gancho um pouco mais animado). Desligar só para teste: SEM_MASTER=1.
  Mistura de vozes no JSON: "voz": "pm_alex:0.65,pm_santa:0.35" (timbre mais grave). Padrão continua "pm_alex" até o dono escolher no exemplos/comparativo-vozes.mp4 (A a F).
  Limite atual: os serviços de voz neural mais naturais (Microsoft/Azure, ElevenLabs, Google) e os modelos de clonagem de voz (Hugging Face) estão BLOQUEADOS pela rede deste ambiente. Para dar o salto de qualidade: (1) o dono grava a locução no celular (VOZ_PROPRIA, já suportado) ou (2) libera o domínio do serviço escolhido nas configurações de rede da organização e informa a chave da API.
- PERSONAGEM: 4 formas de boca (fechada, meia, aberta e redonda "o/u") escolhidas pelo áudio quadro a quadro, piscadas naturais (a cada 2,5-5,5 s, às vezes dupla) e movimento de cabeça (balanço lento, aceno que acompanha a fala, respiração).
  Arquivos em assets/personagem: boca_fechada, boca_meia, boca_aberta, boca_o e olhos_overlay (as novas formas foram criadas no Canva a partir do personagem e alinhadas pixel a pixel). Versões antigas dos scripts em _versoes-antigas/.
  Exemplo: exemplos/teste-novo-personagem.mp4.

## Cronograma: idioma e horários (pedido do dono em 16/11/2026) — OBRIGATÓRIO
- Tudo o que vai para o dono (cronograma, avisos, resumo final da rotina) sempre em PORTUGUÊS.
- O cronograma da semana sempre traz claramente os HORÁRIOS: tabela de horários fixos (07h47 post do feed; stories da manhã logo depois do post, 12h30 almoço, 18h30 noite; TUDO automático, ver LEIA-ME-stories) e, em cada dia, o que entra em cada horário de stories. Modelo: Posts Diarios/2026-11/2026-11-16-cronograma.md.
