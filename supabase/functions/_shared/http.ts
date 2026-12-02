import { createClient, type SupabaseClient } from "npm:@supabase/supabase-js@2";

export const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

/**
 * Deno.serve com CORS restrito: ALLOWED_ORIGIN aceita uma lista separada por vírgula
 * (ex.: "https://gk-midias.netlify.app,https://gk-midias-studio.netlify.app").
 * Origem fora da lista: a resposta sai sem Access-Control-Allow-Origin e o navegador a bloqueia.
 * Sem ALLOWED_ORIGIN: libera qualquer origem (só para desenvolvimento).
 */
export function serve(handler: (req: Request) => Response | Promise<Response>): void {
  Deno.serve(async (req) => {
    const res = await handler(req);
    const allowed = (env("ALLOWED_ORIGIN") ?? "").split(",").map((s) => s.trim().replace(/\/$/, "")).filter(Boolean);
    if (allowed.length) {
      const origin = req.headers.get("Origin");
      if (origin && allowed.includes(origin)) res.headers.set("Access-Control-Allow-Origin", origin);
      else res.headers.delete("Access-Control-Allow-Origin");
      res.headers.append("Vary", "Origin");
    }
    return res;
  });
}

export function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: { ...cors, "Content-Type": "application/json" } });
}

export function env(name: string): string | undefined {
  const v = Deno.env.get(name);
  return v && v.trim() !== "" ? v : undefined;
}

/** Cliente com service role: ignora RLS. Usar SÓ dentro das Edge Functions. */
export function adminClient(): SupabaseClient {
  return createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, {
    auth: { persistSession: false },
  });
}

/** Confirma que quem chama é da equipe (JWT do Supabase Auth). */
export async function requireStaff(req: Request): Promise<{ ok: true } | { ok: false; res: Response }> {
  const auth = req.headers.get("Authorization");
  if (!auth) return { ok: false, res: json({ error: "Não autenticado" }, 401) };
  const userClient = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_ANON_KEY")!, {
    global: { headers: { Authorization: auth } },
    auth: { persistSession: false },
  });
  const { data, error } = await userClient.rpc("is_staff");
  if (error || data !== true) return { ok: false, res: json({ error: "Acesso restrito à equipe" }, 403) };
  return { ok: true };
}
