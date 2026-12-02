// Atualiza as páginas pré-renderizadas do site (prévias de compartilhamento, sitemap).
// Só a equipe pode chamar. A URL do Build Hook do Netlify fica no segredo SITE_BUILD_HOOK_URL
// e nunca vai para o navegador (quem tem a URL consegue disparar builds).
// Aceita também um Deploy Hook da Vercel (VERCEL_DEPLOY_HOOK_URL), caso a hospedagem mude.
import { cors, env, json, requireStaff, serve } from "../_shared/http.ts";

const ALLOWED = ["https://api.netlify.com/build_hooks/", "https://api.vercel.com/"];

serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return json({ error: "Método não permitido" }, 405);

  const auth = await requireStaff(req);
  if (!auth.ok) return auth.res;

  const hook = env("SITE_BUILD_HOOK_URL") ?? env("VERCEL_DEPLOY_HOOK_URL");
  if (!hook) return json({ status: "not_configured", message: "Build Hook do Netlify ainda não configurado." });
  if (!ALLOWED.some((p) => hook.startsWith(p))) return json({ error: "URL do Build Hook inválida" }, 500);

  const r = await fetch(hook, { method: "POST" });
  if (!r.ok) return json({ error: `A hospedagem respondeu ${r.status}` }, 502);
  return json({ status: "started", message: "Atualização iniciada. As páginas ficam prontas em cerca de 2 minutos." });
});
