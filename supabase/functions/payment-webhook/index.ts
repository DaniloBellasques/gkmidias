// Webhook do Mercado Pago. Valida a assinatura (x-signature), consulta o pagamento
// na API do provedor e só então confirma no banco (função idempotente).
// Manifesto da assinatura conforme documentação oficial: id:[data.id];request-id:[x-request-id];ts:[ts];
import { adminClient, env, json, serve } from "../_shared/http.ts";

const MP = env("MERCADOPAGO_API_URL") ?? "https://api.mercadopago.com";

async function hmacHex(secret: string, message: string): Promise<string> {
  const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const sig = await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(message));
  return [...new Uint8Array(sig)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

function safeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let r = 0;
  for (let i = 0; i < a.length; i++) r |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return r === 0;
}

serve(async (req) => {
  if (req.method !== "POST") return json({ error: "Método não permitido" }, 405);
  const secret = env("MERCADOPAGO_WEBHOOK_SECRET");
  const token = env("MERCADOPAGO_ACCESS_TOKEN");
  if (!secret || !token) return json({ error: "Webhook não configurado" }, 503);

  const url = new URL(req.url);
  const body = await req.json().catch(() => ({}));
  const dataId = url.searchParams.get("data.id") ?? String(body?.data?.id ?? "");
  const requestId = req.headers.get("x-request-id") ?? "";
  const signature = req.headers.get("x-signature") ?? "";

  const parts = Object.fromEntries(signature.split(",").map((p) => p.trim().split("=", 2) as [string, string]));
  if (!parts.ts || !parts.v1 || !dataId) return json({ error: "Assinatura ausente" }, 401);
  // ids de pagamento são numéricos; toLowerCase só afeta ids alfanuméricos de outros tópicos
  const manifest = `id:${dataId.toLowerCase()};request-id:${requestId};ts:${parts.ts};`;
  if (!safeEqual(await hmacHex(secret, manifest), parts.v1)) return json({ error: "Assinatura inválida" }, 401);

  const type = body?.type ?? url.searchParams.get("type");
  if (type !== "payment") return json({ ignored: type ?? "sem tipo" });

  // nunca confiar no corpo do webhook: consultar o pagamento na API
  const res = await fetch(`${MP}/v1/payments/${encodeURIComponent(dataId)}`, {
    headers: { Authorization: `Bearer ${token}` },
  });
  if (!res.ok) return json({ error: "Falha ao consultar pagamento" }, 502); // MP reenviará
  const pay = await res.json();

  const db = adminClient();
  if (pay.status !== "approved") {
    // Pix vencido ou cancelado no Mercado Pago: marca a cobrança pendente (o horário é liberado pela limpeza do banco)
    const ended = ["cancelled", "expired", "rejected"].includes(pay.status);
    await db.from("payments").update({ provider_status: pay.status, ...(ended ? { status: "expired" } : {}) })
      .eq("provider", "mercadopago").eq("provider_payment_id", String(pay.id)).eq("status", "pending");
    return json({ status: pay.status });
  }

  const eventId = String(body?.id ?? `${dataId}:${requestId}`);
  const { data, error } = await db.rpc("confirm_provider_payment", {
    p_provider: "mercadopago",
    p_event_id: eventId,
    p_provider_payment_id: String(pay.id),
    p_amount_cents: Math.round(Number(pay.transaction_amount) * 100),
    p_payload: { id: pay.id, status: pay.status, status_detail: pay.status_detail, date_approved: pay.date_approved, external_reference: pay.external_reference },
  });
  if (error) return json({ error: error.message }, 500);
  return json({ result: data });
});
