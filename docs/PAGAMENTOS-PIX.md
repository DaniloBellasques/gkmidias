# Pagamentos — Pix direto na chave da GK

Desde 04/12/2026 o sinal (30%) e o saldo são pagos por **Pix direto na chave Pix da GK**. O dinheiro cai na conta dona da chave, sem Mercado Pago, sem outro gateway, sem API de banco e sem serviço pago. A confirmação é **manual**: o responsável confere no aplicativo do banco e confirma no GK Studio.

## Como funciona

1. O cliente monta o pedido no site. O banco recalcula tudo (serviços, partidas, adicionais, deslocamento pelo CEP, total, sinal de 30% sobre o total com o deslocamento, restante). O site nunca define valores.
   Exemplo: serviços R$ 400 + deslocamento R$ 50 = total R$ 450; sinal R$ 135; restante R$ 315. O Pix é de R$ 135.
2. Com o "Pix na hora" ligado, o horário fica guardado pelo prazo configurado (30 min por padrão) e a página do pedido mostra:
   QR Code, código copia e cola, botão de copiar, valor, nome do beneficiário, resumo, prazo com contagem regressiva, botão **Já realizei o pagamento**, envio do comprovante e o status.
3. O BR Code segue o padrão EMV do Banco Central (campos 00, 26 com `br.gov.bcb.pix` + chave, 52, 53 = 986, 54 valor, 58 BR, 59 nome, 60 cidade, 62/05 identificador, 63 CRC16-CCITT). Ele é gerado **no banco** (`pix_brcode`) e o mesmo algoritmo existe no site (`packages/core/src/pix.ts`); os dois dão o mesmo código, conferido com o exemplo oficial do Banco Central.
4. O cliente paga no app do banco, toca em **Já realizei o pagamento** e envia o comprovante (JPG, PNG, WebP ou PDF, até 5 MB). O pagamento passa para **Aguardando conferência** e o horário continua guardado.
5. O Studio mostra o aviso "comprovantes para conferir" na lista de pedidos e no Financeiro. O responsável abre o comprovante (link temporário de 5 minutos), confere no banco e:
   - **Confirma**, informando o identificador da transação (E2E ID do Pix, que aparece no comprovante e no extrato). O pedido vira "sinal pago" e a data entra na agenda.
   - **Recusa**, escrevendo o motivo. O cliente vê o motivo e o mesmo Pix de novo, com novo prazo.

**Enviar comprovante nunca confirma nada.** Só o responsável (owner) confirma ou recusa; o operador vê, mas não decide.

## Status do pagamento

| No banco | Na tela |
|---|---|
| `pending` | Aguardando pagamento |
| `under_review` | Aguardando conferência |
| `confirmed` | Pagamento confirmado |
| `rejected` | Pagamento recusado |
| `expired` / `cancelled` | Prazo vencido / Cancelado |

## Proteções

- **Valores**: calculados só no banco; o Pix gravado em `payments` guarda valor, chave, nome, cidade e identificador.
- **Mesma transferência em dois pedidos**: o identificador da transação é único entre os pagamentos Pix direto; o mesmo comprovante (hash SHA-256 do arquivo) não pode ser enviado de novo.
- **Pagamento duplicado**: um único pagamento aberto (`pending` ou `under_review`) por pedido e tipo.
- **Horário**: reserva temporária com prazo; vencida, é liberada a cada 5 minutos (`expire_holds`), exceto quando há comprovante em conferência. Pagamento confirmado depois do prazo, com o horário já ocupado por outro pedido, vira "conflito" no Studio em vez de confirmar duas datas.
- **Comprovantes**: bucket privado `comprovantes`; só a equipe lê, por link temporário. O envio passa pela função `payment-proof`, que confere o conteúdo real do arquivo (não só a extensão), o tamanho e o limite de 10 envios por hora por IP.
- **Chave Pix**: só o responsável altera (`settings` com RLS + gatilho que valida e normaliza CPF, CNPJ, celular, e-mail ou chave aleatória). Toda alteração fica no histórico (`audit_log`). Trocar a chave não muda Pix já gerados.

## Configurar (GK Studio → Configurações → Configurações de pagamento)

1. Tipo da chave e chave Pix **da conta da GK** (a mesma que já existe; não é preciso criar outra).
2. Nome do beneficiário e cidade como aparecem no banco.
3. Ligar "Mostrar o Pix do sinal logo depois do pedido" e escolher o tempo para pagar (30 a 1440 minutos).

Enquanto não houver chave cadastrada, o site não mostra Pix e diz que a GK envia os dados pelo WhatsApp.

## Peças antigas desativadas

`payment-pix`, `payment-create` e `payment-webhook` (Mercado Pago) respondem 410. O código antigo fica no histórico do Git. Os segredos `MERCADOPAGO_*` não são mais necessários.
