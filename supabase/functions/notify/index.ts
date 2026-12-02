// Processa a fila de notificações. Envia pela WhatsApp Business Platform (Meta)
// usando mensagens-modelo APROVADAS. Sem credenciais → marca como "skipped"
// (a equipe continua usando os links wa.me com mensagem pronta no GK Admin).
// Agendar a cada minuto via Supabase Cron, ou chamar após cada ação.
import { adminClient, env, json, serve } from "../_shared/http.ts";

// nome do template aprovado na Meta para cada evento (configurável por variável)
const TEMPLATE_ENV: Record<string, string> = {
  new_request: "WA_TPL_NEW_REQUEST",
  date_approved: "WA_TPL_DATE_APPROVED",
  deposit_link: "WA_TPL_DEPOSIT_LINK",
  balance_link: "WA_TPL_BALANCE_LINK",
  booking_confirmed: "WA_TPL_BOOKING_CONFIRMED",
  payment_confirmed: "WA_TPL_PAYMENT_CONFIRMED",
  production_in_editing: "WA_TPL_PRODUCTION_UPDATE",
  production_ready_for_delivery: "WA_TPL_MATERIAL_READY",
  production_delivered: "WA_TPL_DELIVERED",
};

serve(async (req) => {
  const cronSecret = env("NOTIFY_CRON_SECRET");
  if (!cronSecret || req.headers.get("x-cron-secret") !== cronSecret) return json({ error: "Não autorizado" }, 401);

  const db = adminClient();
  const token = env("WHATSAPP_TOKEN");
  const phoneId = env("WHATSAPP_PHONE_NUMBER_ID");
  const version = env("WHATSAPP_API_VERSION") ?? "v21.0";

  const { data: queue } = await db
    .from("notifications")
    .select("id, audience, template, payload, orders(code, customers(whatsapp))")
    .eq("status", "queued")
    .order("created_at")
    .limit(20);

  const { data: settings } = await db.from("settings").select("whatsapp").single();
  let sent = 0, skipped = 0, failed = 0;

  for (const n of queue ?? []) {
    const tplName = env(TEMPLATE_ENV[n.template] ?? "");
    // deno-lint-ignore no-explicit-any
    const order = (n as any).orders;
    const to = n.audience === "customer" ? order?.customers?.whatsapp : settings?.whatsapp;

    if (!token || !phoneId || !tplName || !to) {
      await db.from("notifications").update({ status: "skipped", error: "WhatsApp API ou template não configurado" }).eq("id", n.id);
      skipped++;
      continue;
    }

    const digits = String(to).replace(/\D/g, "");
    const res = await fetch(`https://graph.facebook.com/${version}/${phoneId}/messages`, {
      method: "POST",
      headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
      body: JSON.stringify({
        messaging_product: "whatsapp",
        to: digits.startsWith("55") ? digits : `55${digits}`,
        type: "template",
        template: {
          name: tplName,
          language: { code: "pt_BR" },
          components: [{ type: "body", parameters: [{ type: "text", text: order?.code ?? "" }] }],
        },
      }),
    });
    if (res.ok) {
      await db.from("notifications").update({ status: "sent", sent_at: new Date().toISOString() }).eq("id", n.id);
      sent++;
    } else {
      await db.from("notifications").update({ status: "failed", error: (await res.text()).slice(0, 500) }).eq("id", n.id);
      failed++;
    }
  }
  return json({ sent, skipped, failed });
});
