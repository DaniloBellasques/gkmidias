// DESATIVADA (04/12/2026): o Pix do sinal deixou de passar pelo Mercado Pago.
// Agora o BR Code é gerado no banco (prepare_pix_payment) com a chave Pix da GK, e o dinheiro cai direto na conta
// dona da chave. Esta função só responde que o caminho antigo acabou, para nenhuma página antiga criar cobrança.
import { cors, json, serve } from "../_shared/http.ts";

serve((req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  return json({ error: "O Pix agora é direto na chave da GK. Atualize a página do pedido." }, 410);
});
