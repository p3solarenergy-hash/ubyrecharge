# Kit do gerador de posts da Uby (Instagram)

Usado pela rotina semanal na nuvem (Claude). Não é publicado no site (fica fora de docs/).
Origem: PC do Eduardo, REDES SOCIAIS/gerador-arte, copiado em 14/12/2026.

Na nuvem: `bash instalar.sh` e rodar com `NODE_PATH=/opt/npm-tools/node_modules` quando existir.
- Carrossel: `node gerar_carrossel.js carrossel.json <prefixo> <pasta>`
- Stories: `node gerar_stories.js stories.json <prefixo>` (grava na pasta atual)
- Reels: locução ElevenLabs (Eric) -> `python3 dividir_locucao.py locucao.mp3 N pasta` -> `VOZ_PROPRIA=pasta SEM_MASTER=1 node gerar_reels.js post.json saida.mp4`
