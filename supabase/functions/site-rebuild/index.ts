// Atualiza as páginas pré-renderizadas do site (prévias de compartilhamento, sitemap).
// Só a equipe pode chamar. A URL do Deploy Hook da Vercel fica no segredo VERCEL_DEPLOY_HOOK_URL
// e nunca vai para o navegador (quem tem a URL consegue disparar builds).
import { cors, env, json, requireStaff } from "../_shared/http.ts";

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return json({ error: "Método não permitido" }, 405);

  const auth = await requireStaff(req);
  if (!auth.ok) return auth.res;

  const hook = env("VERCEL_DEPLOY_HOOK_URL");
  if (!hook) return json({ status: "not_configured", message: "Deploy Hook da Vercel ainda não configurado." });
  if (!hook.startsWith("https://api.vercel.com/")) return json({ error: "VERCEL_DEPLOY_HOOK_URL inválida" }, 500);

  const r = await fetch(hook, { method: "POST" });
  if (!r.ok) return json({ error: `A Vercel respondeu ${r.status}` }, 502);
  return json({ status: "started", message: "Atualização iniciada. As páginas ficam prontas em cerca de 1 minuto." });
});
