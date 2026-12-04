# Pix automático do sinal (Mercado Pago)

O cliente paga o sinal de 30% por um Pix gerado na hora, com QR Code e código copia e cola, e o pedido é confirmado sozinho quando o Mercado Pago avisa que o dinheiro caiu. Nenhum clique do cliente confirma pagamento.

O Pix automático vem **desligado**. Desligado, tudo funciona como antes: a equipe aprova a data e confere o Pix pelo extrato. Ligue no Studio só depois de cadastrar as credenciais.

## Por que o Mercado Pago

- O projeto já tinha a integração com a API de pagamentos do Mercado Pago (`payment-create` e `payment-webhook`), com conferência de assinatura do aviso e proteção contra aviso repetido. Ela foi aproveitada em vez de trocada.
- Conta de pessoa física ou jurídica, sem mensalidade e sem certificado digital.
- Pix dinâmico por pedido, com validade (mínimo de 30 minutos) e aviso por webhook assinado.

## Como funciona

1. O cliente monta o pedido no site. O servidor calcula tudo de novo: serviços, deslocamento, total, sinal (30%) e saldo (70%).
2. Com o Pix automático ligado e o valor fechado, o horário fica **segurado** pelo prazo configurado (30 minutos por padrão) e o cliente vai direto para a página do pedido.
3. A página chama a função `payment-pix`. O banco confere o link do pedido, reserva a linha do pagamento e só então a função pede o Pix ao Mercado Pago. Dois cliques ou recarregar a página não geram dois Pix.
4. A página mostra o valor exato, o QR Code, o copia e cola e a contagem regressiva, e se atualiza sozinha a cada 5 segundos.
5. O Mercado Pago avisa a função `payment-webhook`. Ela confere a assinatura, **consulta o pagamento na API do Mercado Pago** (não confia no aviso) e o banco confirma pedido e agenda, conferindo o valor.
6. Se o prazo vencer, o horário é liberado (limpeza a cada 5 minutos e, além disso, reserva vencida já não conta na agenda). O cliente pode gerar outro Pix se o horário ainda estiver livre.
7. Se um Pix vencido for pago mesmo assim: com o horário livre, o pedido é confirmado; com o horário ocupado ou o pedido cancelado, o pagamento fica registrado e a equipe recebe o aviso para devolver.

Pedidos com deslocamento "a calcular" (por km, sem cotação) passam pela equipe antes do Pix, como hoje.

## O que fica registrado

Em `orders`: valor total, deslocamento, sinal e saldo, com os valores da época do pedido.
Em `payments`: valor, situação (pendente, pago, vencido, falhou, devolvido), validade, data e hora do pagamento (`confirmed_at`), identificador da transação no Mercado Pago (`provider_payment_id`) e o último status informado pelo provedor.
Em `payment_events`: cada aviso recebido, com o resultado.

No Studio: **Financeiro** lista os pagamentos com filtro (pagos, pendentes, vencidos, devolvidos, pedido cancelado) e o identificador da transação. O detalhe do pedido mostra a via, a data e a transação.

## Credenciais (você precisa fornecer)

Todas ficam em **Supabase → Edge Functions → Secrets**. Nenhuma vai para o Netlify nem para o código do site.

| Segredo | Onde pegar |
| --- | --- |
| `MERCADOPAGO_ACCESS_TOKEN` | Mercado Pago Developers → Suas integrações → sua aplicação → Credenciais de produção → Access Token (começa com `APP_USR-`). Para testar, use o das Credenciais de teste (começa com `TEST-`). |
| `MERCADOPAGO_WEBHOOK_SECRET` | Suas integrações → sua aplicação → Webhooks → Configurar notificações → assinatura secreta (aparece depois de salvar a URL). |
| `MERCADOPAGO_WEBHOOK_URL` (opcional) | Só se quiser outro endereço. Padrão: `https://dqortshtztaikzrwrlel.supabase.co/functions/v1/payment-webhook`. |

No Mercado Pago, em **Webhooks → Configurar notificações**, cadastre a URL `https://dqortshtztaikzrwrlel.supabase.co/functions/v1/payment-webhook` e marque o evento **Pagamentos**.

Confira se a conta do Mercado Pago tem uma **chave Pix cadastrada**: sem ela, a cobrança Pix pode ser recusada.

## Ligar

1. Cadastre os segredos acima.
2. Studio → Gerenciar Site → **Configurações comerciais** → marque "Gerar o Pix do sinal na hora…" e ajuste o tempo para pagar (mínimo de 30 minutos). Salve.

Para desligar, desmarque. Os pedidos e pagamentos já feitos não mudam.

## Como testar

**Com as credenciais de teste do Mercado Pago (sem dinheiro):**

1. Cadastre `MERCADOPAGO_ACCESS_TOKEN` com o token `TEST-…` e ligue o Pix automático.
2. Faça um pedido no site com um e-mail de teste. A página do pedido deve mostrar o QR Code, o copia e cola, o valor de 30% e o prazo.
3. No Studio → Financeiro, o pagamento aparece como **Pendente**, com o número da transação.
4. Com o token de teste, o Pix normalmente fica pendente (o Mercado Pago não liquida Pix de teste pela API de pagamentos). Isso confirma a geração da cobrança, mas não a confirmação.
5. Para não deixar o horário preso, cancele o pedido de teste no Studio.

**Confirmação de ponta a ponta:** só acontece com o token de produção e um Pix pago de verdade. Faça isso apenas com a sua autorização e com um valor que vocês decidirem (por exemplo, um serviço de teste com preço baixo, desativado depois). Depois do teste, devolva o valor pelo painel do Mercado Pago e cancele o pedido no Studio.

**Testes automáticos do projeto:** `bash tests/e2e/rodar.sh pix` roda as funções `payment-pix` e `payment-webhook` de verdade (Deno) contra um dublê do Mercado Pago que responde como a API e manda o aviso assinado. Cobre geração, reaproveitamento, assinatura errada, confirmação, aviso repetido, prazo vencido, novo Pix e as telas do site e do Studio.

## Arquivos

- `supabase/migrations/20261203000015_pix_automatico_deslocamento.sql` — regras no banco.
- `supabase/functions/payment-pix/` — gera o Pix do sinal para o cliente.
- `supabase/functions/payment-webhook/` — recebe o aviso do Mercado Pago (publicar com verificação de JWT desligada: quem chama é o Mercado Pago).
- `supabase/functions/payment-create/` — cobrança gerada pela equipe (saldo), mantida.
- `apps/site/src/pages/Pedido.tsx`, `apps/site/src/pages/Agendar.tsx` — telas do cliente.
- `apps/admin/src/panel/Settings.tsx`, `apps/admin/src/panel/Business.tsx`, `apps/admin/src/panel/OrderDetail.tsx` — Studio.
