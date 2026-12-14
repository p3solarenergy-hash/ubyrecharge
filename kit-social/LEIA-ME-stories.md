# Stories diários — @uby.recharge

## Padrão visual
Modelo escuro do carrossel de 04/11: fundo quase preto com grade e brilho verde, logo Uby no topo, kicker verde espaçado, título grande em Poppins Bold com palavra-chave em verde, @uby.recharge no rodapé, raio da marca em marca d'água. Formato 1080×1920.
Zonas seguras: conteúdo entre y=250 e y=1600 (fora do topo e da barra de resposta do Instagram).

Gerador: `node gerar_stories.js AAAA-MM-DD-stories.json saida/AAAA-MM-DD-story` (mesmos assets do gerador-arte: assets/logo.png).
Tipos: capa | texto | dado | lista | enquete | pergunta | cta. `"sticker":true` reserva o painel para enquete, pergunta ou link.

## Rotina diária (seg a sex, 4 a 6 stories)
Sempre amarrada ao tema do dia e à rede Uby. Três blocos:

1. **Manhã (08h30) — gancho + interação:** capa com o tema e enquete ou quiz. Enquete é o que mais gera toque e alimenta o algoritmo.
2. **Almoço (12h00) — valor:** dado de mercado com fonte, ou lista "carrega na Uby". Nos dias de post no feed, repostar o post com "Post novo no feed".
3. **Noite (18h30) — conversa:** caixinha de perguntas ou CTA com link do WhatsApp.

Rodízio semanal de blocos extras:
- Segunda: cronograma da semana ("o que vem por aí")
- Terça: mito ou verdade sobre carro elétrico
- Quarta: operação real (ponto, cliente, frota), sem números internos
- Quinta: carro do momento + onde carregar
- Sexta: enquete leve de fim de semana + respostas da caixinha da semana

## Regras
- Não divulgar números internos da operação.
- Toda frase de dado leva fonte.
- Sem fotos do banco até o Eduardo indicar uma foto específica; quando houver foto, usar imagem criada para o tema.
- Stickers (enquete, pergunta, link, música) só podem ser colocados no app do Instagram. A API não publica stickers interativos.
- Registrar no arquivo do dia: horários reais, resultado da enquete, respostas e visualizações do 1º ao último story.


## PUBLICAÇÃO AUTOMÁTICA (pedido do dono em 16/11/2026) — OBRIGATÓRIO, substitui o que conflitar acima
O dono NÃO posta stories: tudo é publicado sozinho (Windsor.ai create_story). A API não aceita sticker, então:
- Não usar os tipos "enquete" e "pergunta" com sticker. A votação vira tipo "texto" com as 2 opções em verde e "Responde aqui embaixo, na mensagem do story"; a caixinha vira "texto" pedindo resposta pela mensagem. Arquivos: <data>-stories-auto.json e <data>-story-auto-NN.png/.jpg.
- Horários: manhã = logo depois do post do feed (rotina das 07h47); almoço = 12h30; noite = 18h30. A rotina da manhã gera tudo, sobe os JPGs no Supabase (social-posts/2f24ab4feca77dcfdedf5f3c/), publica os da manhã e grava o <data>-stories.md com a tabela "Sequência, horários e status" (Status "pendente" nos de almoço e noite). A tarefa agendada "Uby stories: publicar almoço e noite" (12h27 e 18h27) publica os pendentes e troca o status para "publicado <dd/mm> <HHhMM>, media id <id>".
- Lista: no máximo 3 cartões (4 sai da zona segura).
Modelo: Posts Diarios/2026-11/2026-11-16-stories.md e 2026-11-16-stories-auto.json.
