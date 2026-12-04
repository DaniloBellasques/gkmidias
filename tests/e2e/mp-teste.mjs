// Dublê do Mercado Pago para os testes (porta 54403): mesma forma de resposta da API de pagamentos.
// Nada aqui movimenta dinheiro. O teste "paga" um Pix chamando /__pagar/<id>, e o dublê envia o aviso
// assinado (x-signature, HMAC-SHA256 com o segredo do webhook) para a função payment-webhook, como o Mercado Pago faz.
import http from "node:http";
import crypto from "node:crypto";

const SECRET = process.env.MERCADOPAGO_WEBHOOK_SECRET ?? "segredo-de-teste";
const pays = new Map();
let seq = 9100000000;
const send = (res, status, body) => { res.writeHead(status, { "content-type": "application/json" }); res.end(JSON.stringify(body)); };

http.createServer(async (req, res) => {
  const chunks = []; for await (const c of req) chunks.push(c);
  const body = chunks.length ? JSON.parse(Buffer.concat(chunks).toString() || "{}") : {};
  const url = new URL(req.url, "http://x");

  if (req.method === "POST" && url.pathname === "/v1/payments") {
    if (!/^Bearer TEST-/.test(req.headers.authorization ?? "")) return send(res, 401, { message: "invalid access token" });
    if (!req.headers["x-idempotency-key"]) return send(res, 400, { message: "X-Idempotency-Key obrigatório" });
    const again = [...pays.values()].find((p) => p.idem === req.headers["x-idempotency-key"]);
    if (again) return send(res, 201, again.view);
    if (body.payment_method_id !== "pix" || !(body.transaction_amount > 0) || !body.payer?.email) return send(res, 400, { message: "pedido inválido" });
    const id = ++seq;
    const emv = `00020101021226930014br.gov.bcb.pix2571qr.mercadopago.com/teste/${id}5204000053039865406${body.transaction_amount.toFixed(2)}5802BR5909GK MIDIAS6009SAO PAULO62070503***6304ABCD`;
    const view = { id, status: "pending", transaction_amount: body.transaction_amount, external_reference: body.external_reference,
      date_of_expiration: body.date_of_expiration, point_of_interaction: { transaction_data: { qr_code: emv, qr_code_base64: "iVBORw0KGgo=", ticket_url: `https://www.mercadopago.com.br/payments/${id}/ticket` } } };
    pays.set(String(id), { idem: req.headers["x-idempotency-key"], view, notify: body.notification_url, body });
    return send(res, 201, view);
  }
  let m = url.pathname.match(/^\/v1\/payments\/(\d+)$/);
  if (req.method === "GET" && m) {
    const p = pays.get(m[1]);
    if (!p) return send(res, 404, { message: "not found" });
    return send(res, 200, { ...p.view, point_of_interaction: undefined, date_approved: p.view.date_approved ?? null });
  }
  // controle do teste: paga (ou vence) um Pix e dispara o aviso assinado
  m = url.pathname.match(/^\/__(pagar|vencer|assinatura-errada)\/(\d+)$/);
  if (m) {
    const p = pays.get(m[2]);
    if (!p) return send(res, 404, {});
    if (m[1] === "pagar") { p.view.status = "approved"; p.view.date_approved = new Date().toISOString(); }
    if (m[1] === "vencer") p.view.status = "cancelled";
    const requestId = crypto.randomUUID(), ts = String(Date.now());
    const manifest = `id:${m[2]};request-id:${requestId};ts:${ts};`;
    const v1 = crypto.createHmac("sha256", m[1] === "assinatura-errada" ? "outro-segredo" : SECRET).update(manifest).digest("hex");
    const r = await fetch(`${p.notify}?data.id=${m[2]}&type=payment`, { method: "POST",
      headers: { "content-type": "application/json", "x-signature": `ts=${ts},v1=${v1}`, "x-request-id": requestId },
      body: JSON.stringify({ action: "payment.updated", api_version: "v1", type: "payment", id: `ev-${requestId}`, data: { id: m[2] } }) });
    return send(res, 200, { webhook: r.status, resposta: await r.json().catch(() => null) });
  }
  if (url.pathname === "/__lista") return send(res, 200, [...pays.values()].map((p) => ({ ...p.view, enviado: p.body })));
  send(res, 404, { message: "não suportado" });
}).listen(54403, () => console.log("Mercado Pago de teste em http://localhost:54403"));
