# Stripe (somente leitura) — conferência dos repasses da Raio

A função `uby-stripe` lê os **repasses (payouts)** da Stripe e as cobranças que compõem cada um (bruto, taxa e líquido). Serve para conferir a linha "STRIPE BRASIL SOLUCOES DE PAGAMENTO" do extrato do Inter, que hoje aparece como diferença no fim do mês.

Ações (POST, com a sessão do usuário; mesma permissão de quem vê o financeiro):

- `status`: diz se o segredo está preenchido (não mostra valor);
- `payouts` com `month: "AAAA-MM"`: repasses que chegaram no mês, cada um com `items` (cobranças, taxas, estornos).

## Segredo

Crie uma **chave restrita** no painel da Stripe (Developers → API keys → Create restricted key), só leitura em **Balance**, **Payouts** e **Charges** (e Balance transactions). No Supabase: **Edge Functions → Secrets → Add new secret**, nome `STRIPE_RESTRICTED_KEY`. A chave nunca vai para o site nem para o GitHub.

## Publicar

```bash
npx supabase functions deploy uby-stripe --project-ref csxafzuaqbbsbdatuhrd
```
