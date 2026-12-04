// DESATIVADA (04/12/2026): a GK não usa mais Mercado Pago (nem outro gateway). O Pix é direto na chave da GK
// (BR Code gerado no banco por prepare_pix_payment) e a confirmação é manual, pelo responsável, no GK Studio.
// O código antigo continua no histórico do Git. Esta função só responde que o caminho foi encerrado.
import { cors, json, serve } from "../_shared/http.ts";

serve((req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  return json({ error: "Pagamentos por gateway foram desativados. O Pix é direto na chave da GK." }, 410);
});
