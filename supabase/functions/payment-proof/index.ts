// Comprovante do Pix direto, enviado pela página do pedido.
// Quem envia prova que é o dono do pedido com o link (código + token). A função confere o arquivo de verdade
// (tipo pelo conteúdo, não pelo nome; até 5 MB), calcula a impressão digital (SHA-256) para impedir que o mesmo
// comprovante sirva para dois pagamentos e guarda no bucket PRIVADO "comprovantes".
// O pagamento fica "aguardando conferência": só o responsável confirma, no Studio, depois de ver o dinheiro no banco.
import { adminClient, cors, json, serve } from "../_shared/http.ts";

const MAX = 5 * 1024 * 1024;

/** Tipo real do arquivo pelos primeiros bytes (assinatura), nunca pelo nome ou pelo que o navegador diz. */
export function sniff(b: Uint8Array): { mime: string; ext: string } | null {
  if (b.length >= 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return { mime: "image/jpeg", ext: "jpg" };
  if (b.length >= 8 && [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a].every((v, i) => b[i] === v)) return { mime: "image/png", ext: "png" };
  if (b.length >= 12 && String.fromCharCode(...b.slice(0, 4)) === "RIFF" && String.fromCharCode(...b.slice(8, 12)) === "WEBP") return { mime: "image/webp", ext: "webp" };
  if (b.length >= 5 && String.fromCharCode(...b.slice(0, 5)) === "%PDF-") return { mime: "application/pdf", ext: "pdf" };
  return null;
}

async function sha256(b: Uint8Array<ArrayBuffer>): Promise<string> {
  const d = await crypto.subtle.digest("SHA-256", b);
  return [...new Uint8Array(d)].map((x) => x.toString(16).padStart(2, "0")).join("");
}

serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return json({ error: "Método não permitido" }, 405);

  const form = await req.formData().catch(() => null);
  if (!form) return json({ error: "Envie o comprovante como arquivo" }, 400);
  const code = String(form.get("code") ?? "").trim().toUpperCase();
  const token = String(form.get("token") ?? "").trim();
  const file = form.get("file");
  if (!/^GK-[A-Z0-9]{6}$/.test(code) || !/^[a-f0-9]{48}$/.test(token)) return json({ error: "Link do pedido inválido" }, 400);
  if (!(file instanceof File)) return json({ error: "Escolha o arquivo do comprovante" }, 400);
  if (file.size === 0 || file.size > MAX) return json({ error: "O comprovante precisa ter até 5 MB" }, 413);

  const bytes = new Uint8Array(await file.arrayBuffer());
  const kind = sniff(bytes);
  if (!kind) return json({ error: "Envie uma foto (JPG, PNG ou WebP) ou um PDF do comprovante" }, 415);
  const hash = await sha256(bytes);

  const db = adminClient();
  const ip = (req.headers.get("x-forwarded-for") ?? "").split(",")[0].trim() || "sem-ip";
  const rl = await db.rpc("hit_rate_limit", { p_bucket: "comprovante-ip", p_key: ip, p_max: 10, p_window_seconds: 3600 });
  if (rl.error) return json({ error: "Muitas tentativas em pouco tempo. Tente de novo mais tarde." }, 429);

  // confere o link, o pagamento aberto e se o comprovante é inédito ANTES de guardar o arquivo
  const target = await db.rpc("proof_target", { order_code: code, token, p_sha256: hash });
  if (target.error) return json({ error: target.error.message }, 409);
  const path = `${target.data.orderId}/${crypto.randomUUID()}.${kind.ext}`;

  const up = await db.storage.from("comprovantes").upload(path, bytes, { contentType: kind.mime, upsert: false });
  if (up.error) return json({ error: "Não foi possível guardar o comprovante agora. Tente de novo." }, 502);

  const reg = await db.rpc("register_payment_proof", { order_code: code, token, p_path: path, p_sha256: hash, p_mime: kind.mime, p_size: bytes.length });
  if (reg.error) {
    await db.storage.from("comprovantes").remove([path]); // não deixa arquivo solto
    return json({ error: reg.error.message }, 409);
  }
  return json({ status: "under_review" }, 201);
});
