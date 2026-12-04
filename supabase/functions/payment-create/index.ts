// Gera cobrança Pix (sinal ou saldo) no Mercado Pago. Chamada pelo GK Admin (equipe).
// O pagamento só vira "confirmado" pelo webhook — nunca aqui.
import { adminClient, cors, env, json, requireStaff, serve } from "../_shared/http.ts";

const MP = Deno.env.get("MERCADOPAGO_API_URL") || "https://api.mercadopago.com";

function mpDate(d: Date): string {
  // formato aceito pelo MP: 2026-12-03T20:00:00.000-03:00 (horário de Brasília)
  const local = new Date(d.getTime() - 3 * 3600_000);
  return local.toISOString().replace("Z", "-03:00");
}

serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  const staff = await requireStaff(req);
  if (!staff.ok) return staff.res;

  const token = env("MERCADOPAGO_ACCESS_TOKEN");
  const webhookUrl = env("MERCADOPAGO_WEBHOOK_URL");
  if (!token || !webhookUrl) return json({ error: "Provedor de pagamento não configurado (MERCADOPAGO_ACCESS_TOKEN / MERCADOPAGO_WEBHOOK_URL)" }, 503);

  const { orderId, kind } = await req.json().catch(() => ({}));
  if (!orderId || !["deposit", "balance"].includes(kind)) return json({ error: "Informe orderId e kind (deposit|balance)" }, 400);

  const db = adminClient();
  const { data: order } = await db
    .from("orders")
    .select("id, code, status, total_cents, deposit_cents, balance_cents, customers(name, email)")
    .eq("id", orderId)
    .single();
  if (!order) return json({ error: "Pedido não encontrado" }, 404);

  if (kind === "deposit" && order.status !== "awaiting_deposit") return json({ error: "Aprove a data antes de gerar o sinal" }, 409);
  if (kind === "balance" && order.status !== "confirmed") return json({ error: "Saldo só pode ser cobrado de pedido confirmado" }, 409);

  const { data: pays } = await db.from("payments").select("kind, amount_cents, status").eq("order_id", order.id);
  if (pays?.some((p) => p.kind === kind && p.status === "pending")) return json({ error: "Já existe cobrança pendente deste tipo" }, 409);
  const received = (pays ?? []).filter((p) => p.status === "confirmed").reduce((s, p) => s + p.amount_cents, 0);
  const amount = kind === "deposit" ? order.deposit_cents : order.total_cents - received;
  if (amount <= 0) return json({ error: "Nada a cobrar" }, 409);

  // deno-lint-ignore no-explicit-any
  const customer = (order as any).customers;
  if (!customer?.email) return json({ error: "O Pix do Mercado Pago exige o e-mail do pagador. Cadastre o e-mail do cliente." }, 422);

  const { data: cfg } = await db.from("settings").select("deposit_link_hours").single();
  const expires = new Date(Date.now() + (cfg?.deposit_link_hours ?? 48) * 3600_000);

  const res = await fetch(`${MP}/v1/payments`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${token}`,
      "Content-Type": "application/json",
      "X-Idempotency-Key": `${order.id}-${kind}-${received}`,
    },
    body: JSON.stringify({
      transaction_amount: amount / 100,
      payment_method_id: "pix",
      description: `GK Mídias ${order.code} — ${kind === "deposit" ? "sinal 30%" : "saldo"}`,
      external_reference: `${order.code}:${kind}`,
      notification_url: webhookUrl,
      date_of_expiration: mpDate(expires),
      payer: { email: customer.email, first_name: String(customer.name).split(" ")[0] },
    }),
  });
  const mp = await res.json();
  if (!res.ok) return json({ error: "Mercado Pago recusou a cobrança", detail: mp?.message }, 502);

  const tx = mp?.point_of_interaction?.transaction_data ?? {};
  const { data: pay, error } = await db
    .from("payments")
    .insert({
      order_id: order.id,
      kind,
      amount_cents: amount,
      provider: "mercadopago",
      provider_payment_id: String(mp.id),
      pix_copy_paste: tx.qr_code ?? null,
      pix_qr_base64: tx.qr_code_base64 ?? null,
      checkout_url: tx.ticket_url ?? null,
      expires_at: expires.toISOString(),
    })
    .select("id")
    .single();
  if (error) return json({ error: "Cobrança criada no provedor mas não registrada", providerPaymentId: mp.id }, 500);

  await db.from("notifications").insert({
    order_id: order.id,
    audience: "customer",
    template: kind === "deposit" ? "deposit_link" : "balance_link",
    payload: { code: order.code, amount },
  });

  return json({ paymentId: pay.id, amount, pixCopyPaste: tx.qr_code, expiresAt: expires.toISOString() });
});
