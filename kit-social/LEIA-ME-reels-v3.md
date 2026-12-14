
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

## Capa do Reels (adicionado em 23/11/2026) — OBRIGATÓRIO
Todo Reels sai com CAPA própria (o primeiro quadro do vídeo fica vazio: o título anima depois). Gerar com o mesmo JSON do post:
`python3 gerar_capa.py post.json capa.png` (1080x1920; foto tingida, chamada em pill verde, título grande com a linha de destaque em verde, logo no topo). Texto dentro da zona segura do grid 3:4 do Instagram (y 240–1680).
Ao publicar: Reels > Editar capa > Adicionar da galeria > escolher a capa. Capas dos Reels de 09 a 19/11 em Posts Diarios/2026-11/capas/.
Desde 23/11/2026 o `gerar_reels.js` chama o `gerar_capa.py` sozinho e usa a capa nos 2 primeiros quadros do vídeo (~66 ms), então a miniatura automática do Instagram já sai com título. A capa em PNG continua valendo para trocar a capa de Reels já publicados.
