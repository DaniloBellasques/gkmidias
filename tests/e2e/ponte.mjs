// Ponte de teste: atende o site como o Supabase atenderia (só o que o site usa), contra o Postgres real
// das migrações. Conecta como "authenticator" e troca para o papel "anon" a cada requisição, com o
// X-Forwarded-For repassado: RLS, GRANTs, funções e limites de tentativas valem como em produção.
import http from "node:http";
import pg from "pg";

const pool = new pg.Pool({ host: "/tmp", port: 54330, user: "authenticator", database: "gk", max: 4 });
const ID = /^[a-z_][a-z0-9_]*$/;
const cors = { "access-control-allow-origin": "*", "access-control-allow-headers": "*", "access-control-allow-methods": "GET,POST,OPTIONS" };

async function asAnon(fn, ip) {
  const c = await pool.connect();
  try {
    await c.query("begin");
    await c.query("set local role anon");
    await c.query("select set_config('request.jwt.claim.sub', '', true), set_config('request.headers', $1, true)", [JSON.stringify({ "x-forwarded-for": ip })]);
    const r = await fn(c);
    await c.query("commit");
    return r;
  } catch (e) {
    await c.query("rollback").catch(() => {});
    throw e;
  } finally {
    c.release();
  }
}

http.createServer(async (req, res) => {
  const send = (status, body) => { res.writeHead(status, { ...cors, "content-type": "application/json" }); res.end(JSON.stringify(body)); };
  if (req.method === "OPTIONS") return send(200, {});
  const url = new URL(req.url, "http://x");
  const ip = req.headers["x-test-ip"] ?? "203.0.113.50";
  let body = "";
  for await (const ch of req) body += ch;
  try {
    if (url.pathname.startsWith("/functions/v1/travel-quote")) return send(200, { status: "pending", reason: "Deslocamento ainda não configurado" });
    let m = url.pathname.match(/^\/rest\/v1\/rpc\/(\w+)$/);
    if (m && ID.test(m[1])) {
      const args = body ? JSON.parse(body) : {};
      const names = Object.keys(args).filter((k) => ID.test(k));
      const sql = `select public.${m[1]}(${names.map((k, i) => `${k} => $${i + 1}`).join(", ")}) as r`;
      const vals = names.map((k) => (typeof args[k] === "object" && args[k] !== null ? JSON.stringify(args[k]) : args[k]));
      const r = await asAnon((c) => c.query(sql, vals), ip);
      return send(200, r.rows[0].r);
    }
    m = url.pathname.match(/^\/rest\/v1\/(\w+)$/);
    if (m && ID.test(m[1]) && req.method === "GET") {
      const sel = url.searchParams.get("select") ?? "*";
      // relações embutidas de um nível, como o PostgREST: "media:media_assets(*)" vira subconsulta pela chave estrangeira
      const parts = sel.match(/[^,(]+(\([^)]*\))?/g)?.map((s) => s.trim()).filter(Boolean) ?? ["*"];
      const cols = [];
      for (const p of parts) {
        const emb = p.match(/^(?:(\w+):)?(\w+)\(([^)]*)\)$/);
        if (!emb) { if (p === "*" || ID.test(p)) cols.push(p === "*" ? "base.*" : `base.${p}`); continue; }
        const [, alias, target, inner] = emb;
        const fk = await pool.query(
          `select a.attname from pg_constraint k join pg_attribute a on a.attrelid = k.conrelid and a.attnum = k.conkey[1]
           where k.contype = 'f' and k.conrelid = ('public.' || $1)::regclass and k.confrelid = ('public.' || $2)::regclass limit 1`, [m[1], target]);
        if (!fk.rows[0] || !ID.test(target)) continue;
        const innerCols = inner.trim() === "*" ? "x.*" : inner.split(",").map((s) => s.trim()).filter((s) => ID.test(s)).map((s) => `x.${s}`).join(", ");
        cols.push(`(select row_to_json(y) from (select ${innerCols} from public.${target} x where x.id = base.${fk.rows[0].attname}) y) as ${alias ?? target}`);
      }
      const where = [], vals = [];
      for (const [k, v] of url.searchParams) {
        if (["select", "order", "limit", "offset"].includes(k) || !ID.test(k)) continue;
        const e = v.match(/^eq\.(.*)$/);
        if (e) { vals.push(e[1]); where.push(`base.${k}::text = $${vals.length}`); }
      }
      const ord = (url.searchParams.get("order") ?? "").split(".");
      const order = ord[0] && ID.test(ord[0]) ? ` order by base.${ord[0]} ${ord[1] === "desc" ? "desc" : "asc"}` : "";
      const lim = Number(url.searchParams.get("limit")) ? ` limit ${Number(url.searchParams.get("limit"))}` : "";
      const sql = `select coalesce(json_agg(t), '[]') as r from (select ${cols.join(", ") || "base.*"} from public.${m[1]} base${where.length ? " where " + where.join(" and ") : ""}${order}${lim}) t`;
      const r = await asAnon((c) => c.query(sql, vals), ip);
      return send(200, r.rows[0].r);
    }
    return send(404, { message: "não suportado pela ponte de teste" });
  } catch (e) {
    return send(400, { message: e.message, code: e.code });
  }
}).listen(54400, () => console.log("ponte em http://localhost:54400"));
