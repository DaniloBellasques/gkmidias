// Pix do sinal (30%) gerado na hora pelo Mercado Pago, chamado pela página do pedido.
// Quem chama prova que é o dono do pedido com o link (código + token); o banco confere, segura o horário
// e reserva a linha do pagamento antes de falar com o Mercado Pago (dois cliques não geram dois Pix).
// O pagamento só vira "confirmado" pelo webhook (payment-webhook) — nunca aqui.
import { adminClient, cors, env, json, serve } from "../_shared/http.ts";

const MP = env("MERCADOPAGO_API_URL") ?? "https://api.mercadopago.com";

/** Formato aceito pelo Mercado Pago: 2026-12-03T20:00:00.000-03:00 (horário de Brasília). */
export function mpDate(iso: string): string {
  const local = new Date(new Date(iso).getTime() - 3 * 3600_000);
  return local.toISOString().replace("Z", "-03:00");
}

serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return json({ error: "Método não permitido" }, 405);

  const body = await req.json().catch(() => ({}));
  const code = String(body?.code ?? "").trim().toUpperCase();
  const token = String(body?.token ?? "").trim();
  if (!/^GK-[A-Z0-9]{6}$/.test(code) || !/^[a-f0-9]{48}$/.test(token)) return json({ error: "Link do pedido inválido" }, 400);

  const accessToken = env("MERCADOPAGO_ACCESS_TOKEN");
  if (!accessToken) return json({ error: "O Pix automático ainda não está configurado. Fale com a GK pelo WhatsApp." }, 503);
  const webhookUrl = env("MERCADOPAGO_WEBHOOK_URL") ?? `${Deno.env.get("SUPABASE_URL")}/functions/v1/payment-webhook`;

  const db = adminClient();
  const ip = (req.headers.get("x-forwarded-for") ?? "").split(",")[0].trim() || "sem-ip";
  const rl = await db.rpc("hit_rate_limit", { p_bucket: "pix-ip", p_key: ip, p_max: 20, p_window_seconds: 3600 });
  if (rl.error) return json({ error: "Muitas tentativas em pouco tempo. Tente de novo mais tarde." }, 429);

  const { data: prep, error } = await db.rpc("prepare_deposit_pix", { order_code: code, token });
  if (error) return json({ error: error.message }, 409);
  if (prep.busy) return json({ busy: true }, 202);
  if (prep.reuse) {
    return json({ amount: prep.amount, expiresAt: prep.expiresAt, pixCopyPaste: prep.pixCopyPaste, pixQrBase64: prep.pixQrBase64 });
  }

  const res = await fetch(`${MP}/v1/payments`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${accessToken}`,
      "Content-Type": "application/json",
      "X-Idempotency-Key": `gk-${prep.paymentId}`, // uma linha de pagamento = uma cobrança no Mercado Pago
    },
    body: JSON.stringify({
      transaction_amount: prep.amount / 100,
      payment_method_id: "pix",
      description: `GK Mídias ${prep.code} — sinal 30%`,
      external_reference: `${prep.code}:deposit:${prep.attempt}`,
      notification_url: webhookUrl,
      date_of_expiration: mpDate(prep.expiresAt),
      payer: { email: prep.email, first_name: String(prep.name ?? "").split(" ")[0] || undefined },
    }),
  }).catch(() => null);
  const mp = res ? await res.json().catch(() => ({})) : {};
  const tx = mp?.point_of_interaction?.transaction_data ?? {};

  if (!res?.ok || !mp?.id || !tx.qr_code) {
    // libera a linha reservada: o cliente pode tentar de novo
    await db.from("payments").update({ status: "failed", provider_status: String(mp?.message ?? mp?.status ?? "erro").slice(0, 200) }).eq("id", prep.paymentId);
    return json({ error: "Não foi possível gerar o Pix agora. Tente de novo em instantes." }, 502);
  }

  const { error: upErr } = await db
    .from("payments")
    .update({
      provider_payment_id: String(mp.id),
      provider_status: mp.status ?? "pending",
      pix_copy_paste: tx.qr_code,
      pix_qr_base64: tx.qr_code_base64 ?? null,
      checkout_url: tx.ticket_url ?? null,
    })
    .eq("id", prep.paymentId);
  if (upErr) return json({ error: "Pix gerado mas não registrado. Fale com a GK." , providerPaymentId: mp.id }, 500);

  return json({ amount: prep.amount, expiresAt: prep.expiresAt, pixCopyPaste: tx.qr_code, pixQrBase64: tx.qr_code_base64 ?? null }, 201);
});
