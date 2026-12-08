# Uby Recharge — regras de economia de tokens

## Comportamento
- Ler o arquivo antes de editar; nao reler se nao mudou.
- Raciocinio completo, resposta curta. Sem abertura/fecho de cortesia, sem repetir o pedido.
- Nao adivinhar APIs, flags, versoes ou nomes de pacote: verificar no codigo/docs.
- Mostrar so o diff/trecho alterado, nunca o arquivo inteiro.
- Pedir esclarecimento so se a ambiguidade mudar o resultado; senao decidir e avisar.

## Arquivos gigantes (NUNCA ler inteiros; usar Grep + Read com offset/limit)
- docs/obra-ev/recargas_app.js (~800K), docs/obra-ev/recargas.html, mercado.html, financeiro.html
- docs/nova/app/core/nucleo-recargas.js, docs/nova/app/views/parametros.js, clientes.js, motor-api.js
- docs/nova/app/data/frota-ev.json (dado gerado por workflow, nao editar a mao)
- docs/tarefas/index.html tem linhas minificadas enormes: usar `grep -o` com contexto curto, nao `grep` simples.
- Imagens/video (video/, docs/**/assets): nao abrir.

## Fluxo
- Testes: scripts/test_*.js (rodar so o relevante, nao a suite toda).
- Sessoes longas: /compact ao trocar de assunto; /clear ao trocar de tarefa.
- Preferir subagente Explore para varreduras amplas (a saida volumosa fica fora do contexto principal).
- RTK instalado (`rtk gain` mostra a economia); `npx ccusage` mostra onde os tokens foram gastos.
