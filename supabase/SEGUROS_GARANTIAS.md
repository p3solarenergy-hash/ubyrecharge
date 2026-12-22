# Seguros e garantias — como publicar

Controle de vencimento de seguros e garantias (UBY e P3) na Nova. Só a equipe interna (perfil `admin` ou `engenharia`) lê e grava.

## Passo a passo

1. **Banco:** no SQL Editor do Supabase, rode `supabase/seguros_garantias_20261221.sql`. Cria a tabela `uby_seguros`, a função de renovação `uby_seguro_renovar`, o bucket privado `uby-seguros` e o agendamento `uby-push-seguros` (todo dia, 8h05 de Brasília). Pode rodar de novo sem erro.
   - O agendamento copia o comando do job `uby-push-resumo-diario`; se ele não existir, ou se o comando dele não trouxer exatamente `{"action":"diario"}`, o SQL só avisa e não agenda (para não duplicar o resumo diário). Nesse caso crie o resumo diário ou agende à mão trocando a ação por `vencimentos`, e rode o arquivo de novo.
2. **Função:** publique a `uby-push` v8 (traz a ação `vencimentos`).
3. **Site:** faça o push do site (tela `#/seguros`, Central de avisos, bloco na tela P3 e carimbo nas páginas do carregador).

## Testar sem enviar notificação

Chame a função `uby-push` com o cabeçalho `x-uby-cron` (senha `uby-push` em `uby_cron_keys`, a mesma da chamada de teste do robô, ver `supabase/NOTIFICACOES_CELULAR.md`) e o corpo:

```json
{"action":"vencimentos","simular":true}
```

A resposta é `{ ok, simulado, mensagem: { title, body, url, tag }, itens }`: a notificação que sairia hoje e quantos itens ela traz. Não envia nada nem grava `ultimo_marco`.

## Regras da notificação

- Seguro: avisa faltando 30, 7 e 0 dias; vencido e não renovado, avisa toda segunda-feira. Se o aviso do dia 0 foi perdido (servidor parado naquele dia), o seguro vencido é avisado na rodada seguinte e, daí em diante, toda segunda-feira.
- Garantia UBY/P3 coberta: avisa só faltando até 30 dias. Garantia dada a cliente: nunca.
- No máximo uma notificação por dia; destinatários = equipe interna.
- Item renovado ou encerrado sai dos avisos. Não existe exclusão: encerre ou renove.
