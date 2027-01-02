# Carregando agora (Spott e Raio ao vivo)

O quadro **Ao vivo** mostra, no Comando, em Unidades e na página de cada carregador, quem está carregando, a potência, a bateria e o que está livre ou sem sinal. Atualiza a cada 30 s, só com a tela aberta. Não grava nada e não mostra dados de cliente.

## Peças

- `supabase/functions/uby-ao-vivo/index.ts`: confere o login e o acesso às recargas (mesma regra de `obra_recargas_base`) e guarda a última leitura por 15 s.
- `supabase/functions/uby-ao-vivo/fontes.js`: lê a Spott e a Raio e junta o conector que aparece nas duas.
- `docs/nova/app/ao-vivo.js` e `docs/nova/app/estilos/ao-vivo.css`: o quadro. Sem a função publicada ou sem os segredos, ele não aparece.
- `scripts/test_ao_vivo.mjs`: `node --test scripts/test_ao_vivo.mjs`.

## Segredos (Supabase → Edge Functions → Secrets)

`SPOTT_EMAIL`, `SPOTT_PASSWORD`, `RAIO_EMAIL`, `RAIO_PASSWORD`: os mesmos do robô no GitHub.

## Limites

- Usa os mesmos endereços que os painéis da Spott e da Raio usam, não uma API oficial. Se eles mudarem, o quadro avisa ou some até o ajuste; a importação das recargas não depende disso.
- Local novo na Spott: incluir o id em `SPOTT_SITES`. Equipamento trocado: é achado pelo nome, mas vale incluir o código em `CP_CODE`.
- Em AC a bateria é estimativa da Spott (mostrada com ±).
- Senha recusada: a função espera 15 min antes de tentar de novo, para não bloquear a conta do robô.
- A potência da Raio vem do campo `kwRate`, ainda não conferido com uma recarga aberta pela Raio.
