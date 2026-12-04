// Ponte de teste: atende o site e o GK Studio como o Supabase atenderia (PostgREST, Storage, Auth e Functions,
// só no que os dois aplicativos usam), contra o Postgres real das migrações.
//
// Conecta como "authenticator" e troca de papel a cada requisição:
//   - sem login (chave anon)          → papel anon;
//   - com login (JWT no Authorization) → papel authenticated, com auth.uid() = "sub" do token.
// RLS, GRANTs, funções, gatilhos, limites de tentativas e as políticas do Storage valem como em produção.
// O Storage grava as linhas em storage.objects (com RLS) e os arquivos numa pasta temporária.
// O JWT NÃO é verificado: é uma ponte de teste local, nunca exposta.
import crypto from "node:crypto";
import fs from "node:fs";
import http from "node:http";
import path from "node:path";
import pg from "pg";

const pool = new pg.Pool({ host: "/tmp", port: 54330, user: "authenticator", database: "gk", max: 6 });
const admin = new pg.Pool({ host: "/tmp", port: 54330, user: "postgres", database: "gk", max: 2 });
const FILES = process.env.GK_STORAGE_DIR ?? "/tmp/gk-storage";
const SECRET = crypto.randomBytes(16);
const ID = /^[a-z_][a-z0-9_]*$/;
const cors = {
  "access-control-allow-origin": "*", "access-control-allow-headers": "*",
  "access-control-allow-methods": "GET,POST,PATCH,PUT,DELETE,OPTIONS", "access-control-expose-headers": "content-range",
};

class HttpError extends Error { constructor(status, message, code) { super(message); this.status = status; this.code = code; } }

// ------------------------------------------------------------------ autenticação
function who(req) {
  const tok = (req.headers.authorization ?? "").replace(/^Bearer\s+/i, "");
  const parts = tok.split(".");
  if (parts.length === 3) {
    try {
      const p = JSON.parse(Buffer.from(parts[1], "base64url").toString());
      if (p.role === "authenticated" && p.sub) return { role: "authenticated", sub: p.sub, email: p.email ?? null, claims: p };
      // chave de serviço das Edge Functions (só elas a têm; o navegador nunca)
      if (p.role === "service_role") return { role: "service_role", sub: "", email: null, claims: p };
    } catch { /* token inválido: segue como visitante */ }
  }
  return { role: "anon", sub: "", email: null, claims: { role: "anon" } };
}

async function as(user, ip, fn) {
  const c = await pool.connect();
  try {
    await c.query("begin");
    await c.query(`set local role ${user.role === "authenticated" || user.role === "service_role" ? user.role : "anon"}`);
    await c.query("select set_config('request.jwt.claim.sub', $1, true), set_config('request.jwt.claims', $2, true), set_config('request.headers', $3, true)",
      [user.sub, JSON.stringify(user.claims), JSON.stringify({ "x-forwarded-for": ip })]);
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

// ------------------------------------------------------------------ PostgREST: select com relações
function splitTop(s) {
  const out = []; let depth = 0, cur = "";
  for (const ch of s) {
    if (ch === "(") depth++;
    if (ch === ")") depth--;
    if (ch === "," && depth === 0) { out.push(cur.trim()); cur = ""; } else cur += ch;
  }
  if (cur.trim()) out.push(cur.trim());
  return out;
}

const fkCache = new Map();
async function fks(table) {
  if (!fkCache.has(table)) {
    const r = await admin.query(
      `select k.conname, c1.relname as src, a1.attname as src_col, c2.relname as dst, a2.attname as dst_col
       from pg_constraint k
       join pg_class c1 on c1.oid = k.conrelid join pg_namespace n1 on n1.oid = c1.relnamespace
       join pg_class c2 on c2.oid = k.confrelid
       join pg_attribute a1 on a1.attrelid = k.conrelid and a1.attnum = k.conkey[1]
       join pg_attribute a2 on a2.attrelid = k.confrelid and a2.attnum = k.confkey[1]
       where k.contype = 'f' and n1.nspname = 'public' and (c1.relname = $1 or c2.relname = $1)`, [table]);
    fkCache.set(table, r.rows);
  }
  return fkCache.get(table);
}

let aliasSeq = 0;
async function selectList(table, alias, sel) {
  const cols = [];
  for (const item of splitTop(sel || "*")) {
    const emb = item.match(/^(?:(\w+):)?(\w+)(?:!(\w+))?\((.*)\)$/s);
    if (!emb) {
      if (item === "*") { cols.push(`${alias}.*`); continue; }
      const m = item.match(/^(?:(\w+):)?(\w+)$/);
      if (!m || !ID.test(m[2])) throw new HttpError(400, `coluna inválida: ${item}`);
      cols.push(m[1] ? `${alias}.${m[2]} as ${m[1]}` : `${alias}.${m[2]}`);
      continue;
    }
    const [, as_, target, hint, inner] = emb;
    if (!ID.test(target)) throw new HttpError(400, "relação inválida");
    const rels = (await fks(table)).filter((r) => (r.src === table && r.dst === target) || (r.dst === table && r.src === target));
    const rel = hint ? rels.find((r) => r.conname === hint) : rels[0];
    if (!rel) throw new HttpError(400, `sem relação entre ${table} e ${target}`, "PGRST200");
    if (!hint && rels.length > 1 && rels.filter((r) => r.src === rel.src).length > 1) throw new HttpError(300, `relação ambígua entre ${table} e ${target}`, "PGRST201");
    const a = `e${++aliasSeq}`;
    const name = as_ ?? target;
    if (inner.trim() === "count") {
      cols.push(`(select json_build_array(json_build_object('count', count(*))) from public.${target} ${a} where ${a}.${rel.src_col} = ${alias}.${rel.dst_col}) as ${name}`);
      continue;
    }
    const innerCols = await selectList(target, a, inner);
    if (rel.src === table && rel.dst === target) {
      // muitos-para-um: objeto (ou null)
      cols.push(`(select row_to_json(z) from (select ${innerCols} from public.${target} ${a} where ${a}.${rel.dst_col} = ${alias}.${rel.src_col}) z) as ${name}`);
    } else {
      // um-para-muitos: lista
      cols.push(`(select coalesce(json_agg(z), '[]') from (select ${innerCols} from public.${target} ${a} where ${a}.${rel.src_col} = ${alias}.${rel.dst_col}) z) as ${name}`);
    }
  }
  return cols.join(", ");
}

const RESERVED = new Set(["select", "order", "limit", "offset", "on_conflict", "columns"]);
function cond(col, expr, vals, alias = "base") {
  if (!ID.test(col)) throw new HttpError(400, `filtro inválido: ${col}`);
  const c = `${alias}.${col}`;
  let neg = false;
  if (expr.startsWith("not.")) { neg = true; expr = expr.slice(4); }
  const i = expr.indexOf(".");
  const op = expr.slice(0, i), v = expr.slice(i + 1);
  const p = (x) => { vals.push(x); return `$${vals.length}`; };
  let sql;
  switch (op) {
    case "eq": sql = `${c}::text = ${p(v)}`; break;
    case "neq": sql = `${c}::text <> ${p(v)}`; break;
    case "gt": case "gte": case "lt": case "lte": {
      const o = { gt: ">", gte: ">=", lt: "<", lte: "<=" }[op];
      sql = `${c} ${o} ${p(v)}`; break;
    }
    case "like": sql = `${c}::text like ${p(v.replace(/\*/g, "%"))}`; break;
    case "ilike": sql = `${c}::text ilike ${p(v.replace(/\*/g, "%"))}`; break;
    case "is": sql = v === "null" ? `${c} is null` : `${c} is ${v === "true" ? "true" : "false"}`; break;
    case "in": {
      const items = v.replace(/^\(|\)$/g, "").split(",").map((x) => x.replace(/^"|"$/g, ""));
      sql = `${c}::text = any(${p(items)}::text[])`; break;
    }
    case "ov": sql = `${c} && ${p(v)}`; break;
    case "cs": sql = `${c} @> ${p(v)}`; break;
    default: throw new HttpError(400, `operador não suportado pela ponte: ${op}`);
  }
  return neg ? `not (${sql})` : sql;
}

function where(params, vals) {
  const w = [];
  for (const [k, v] of params) {
    if (RESERVED.has(k)) continue;
    if (k === "or") {
      const parts = splitTop(v.replace(/^\(|\)$/g, "")).map((x) => { const j = x.indexOf("."); return cond(x.slice(0, j), x.slice(j + 1), vals); });
      w.push(`(${parts.join(" or ")})`);
    } else w.push(cond(k, v, vals));
  }
  return w.length ? ` where ${w.join(" and ")}` : "";
}

function orderBy(params, alias = "base") {
  const o = params.get("order");
  if (!o) return "";
  return " order by " + o.split(",").map((x) => {
    const [col, ...mods] = x.split(".");
    if (!ID.test(col)) throw new HttpError(400, "ordem inválida");
    return `${alias}.${col} ${mods.includes("desc") ? "desc" : "asc"}${mods.includes("nullsfirst") ? " nulls first" : mods.includes("nullslast") ? " nulls last" : ""}`;
  }).join(", ");
}

const pkCache = new Map();
async function pk(table) {
  if (!pkCache.has(table)) {
    const r = await admin.query(`select a.attname from pg_index i join pg_attribute a on a.attrelid = i.indrelid and a.attnum = any(i.indkey)
      where i.indrelid = ('public.' || $1)::regclass and i.indisprimary`, [table]);
    pkCache.set(table, r.rows.map((x) => x.attname));
  }
  return pkCache.get(table);
}

async function rest(req, res, user, ip, table, url, body) {
  const prefer = String(req.headers.prefer ?? "");
  const single = String(req.headers.accept ?? "").includes("vnd.pgrst.object");
  const wantRows = req.method === "GET" || prefer.includes("return=representation");
  const params = url.searchParams;
  const vals = [];
  const sel = await selectList(table, "base", params.get("select") ?? "*");
  let sql;
  if (req.method === "GET" || req.method === "HEAD") {
    const lim = Number(params.get("limit")) ? ` limit ${Number(params.get("limit"))}` : "";
    const off = Number(params.get("offset")) ? ` offset ${Number(params.get("offset"))}` : "";
    sql = `select coalesce(json_agg(t), '[]') as r from (select ${sel} from public.${table} base${where(params, vals)}${orderBy(params)}${lim}${off}) t`;
  } else if (req.method === "POST") {
    const rows = Array.isArray(body) ? body : [body];
    const cols = [...new Set(rows.flatMap((r) => Object.keys(r)))];
    if (cols.some((c) => !ID.test(c))) throw new HttpError(400, "coluna inválida");
    vals.push(JSON.stringify(rows));
    let conflict = "";
    if (prefer.includes("resolution=merge-duplicates") || prefer.includes("resolution=ignore-duplicates")) {
      const keys = params.get("on_conflict")?.split(",") ?? (await pk(table));
      const upd = cols.filter((c) => !keys.includes(c));
      conflict = prefer.includes("ignore") || !upd.length ? ` on conflict (${keys.join(", ")}) do nothing`
        : ` on conflict (${keys.join(", ")}) do update set ${upd.map((c) => `${c} = excluded.${c}`).join(", ")}`;
    }
    sql = `with base as (insert into public.${table} (${cols.join(", ")}) select ${cols.join(", ")} from json_populate_recordset(null::public.${table}, $1)${conflict} returning *)
           select coalesce(json_agg(t), '[]') as r from (select ${sel} from base) t`;
  } else if (req.method === "PATCH") {
    const cols = Object.keys(body);
    if (!cols.length || cols.some((c) => !ID.test(c))) throw new HttpError(400, "coluna inválida");
    vals.push(JSON.stringify(body));
    const w = where(params, vals);
    sql = `with base as (update public.${table} base set (${cols.join(", ")}) = (select ${cols.join(", ")} from json_populate_record(null::public.${table}, $1))${w} returning base.*)
           select coalesce(json_agg(t), '[]') as r from (select ${sel} from base) t`;
    if (cols.length === 1) sql = sql.replace(`set (${cols[0]}) = (select ${cols[0]} from`, `set ${cols[0]} = (select ${cols[0]} from`);
  } else if (req.method === "DELETE") {
    const w = where(params, vals);
    sql = `with base as (delete from public.${table} base${w} returning base.*) select coalesce(json_agg(t), '[]') as r from (select ${sel} from base) t`;
  } else throw new HttpError(405, "método não suportado");

  const r = await as(user, ip, (c) => c.query(sql, vals));
  const rows = r.rows[0].r;
  const headers = { ...cors, "content-type": "application/json" };
  if (prefer.includes("count=exact") || req.method === "GET") headers["content-range"] = rows.length ? `0-${rows.length - 1}/${rows.length}` : "*/0";
  if (single) {
    if (rows.length !== 1) return json(res, 406, { code: "PGRST116", message: "JSON object requested, multiple (or no) rows returned", details: `The result contains ${rows.length} rows`, hint: null }, headers);
    return json(res, 200, rows[0], headers);
  }
  if (!wantRows) { res.writeHead(req.method === "POST" ? 201 : 204, headers); return res.end(); }
  return json(res, req.method === "POST" ? 201 : 200, rows, headers);
}

async function rpc(res, user, ip, fn, args) {
  const names = Object.keys(args).filter((k) => ID.test(k));
  const meta = await admin.query("select proretset from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'public' and p.proname = $1 limit 1", [fn]);
  if (!meta.rows[0]) throw new HttpError(404, `função ${fn} não encontrada`, "PGRST202");
  const call = `public.${fn}(${names.map((k, i) => `${k} => $${i + 1}`).join(", ")})`;
  // listas de valores simples viram array do Postgres (uuid[], text[]); objetos e listas de objetos viram json
  const plain = (v) => Array.isArray(v) && v.every((x) => x === null || typeof x !== "object");
  const vals = names.map((k) => (plain(args[k]) ? args[k] : typeof args[k] === "object" && args[k] !== null ? JSON.stringify(args[k]) : args[k]));
  const sql = meta.rows[0].proretset ? `select coalesce(json_agg(t), '[]') as r from ${call} t` : `select to_json(${call}) as r`;
  const r = await as(user, ip, (c) => c.query(sql, vals));
  return json(res, 200, r.rows[0].r);
}

// ------------------------------------------------------------------ Storage
const fileOf = (bucket, key) => {
  const p = path.join(FILES, bucket, key);
  if (!p.startsWith(path.join(FILES, bucket) + path.sep)) throw new HttpError(400, "caminho inválido");
  return p;
};
const TYPES = { ".jpg": "image/jpeg", ".jpeg": "image/jpeg", ".png": "image/png", ".webp": "image/webp" };
function serveFile(res, bucket, key) {
  const f = fileOf(bucket, key);
  if (!fs.existsSync(f)) return json(res, 400, { statusCode: "404", error: "not_found", message: "Object not found" });
  res.writeHead(200, { ...cors, "content-type": TYPES[path.extname(f)] ?? "application/octet-stream", "cache-control": "max-age=3600" });
  fs.createReadStream(f).pipe(res);
}
const sign = (bucket, key, exp) => {
  const payload = Buffer.from(JSON.stringify({ bucket, key, exp })).toString("base64url");
  return `${payload}.${crypto.createHmac("sha256", SECRET).update(payload).digest("base64url")}`;
};
function verify(token, bucket, key) {
  const [payload, mac] = String(token).split(".");
  if (!payload || crypto.createHmac("sha256", SECRET).update(payload).digest("base64url") !== mac) return false;
  const d = JSON.parse(Buffer.from(payload, "base64url").toString());
  return d.bucket === bucket && d.key === key && d.exp > Date.now() / 1000;
}

async function storage(req, res, user, ip, url, raw) {
  const p = decodeURIComponent(url.pathname.replace(/^\/storage\/v1/, ""));
  let m;
  if ((m = p.match(/^\/object\/public\/([^/]+)\/(.+)$/)) && req.method === "GET") {
    const b = await admin.query("select public from storage.buckets where id = $1", [m[1]]);
    if (!b.rows[0]?.public) return json(res, 400, { statusCode: "404", error: "not_found", message: "Bucket not found" });
    return serveFile(res, m[1], m[2]);
  }
  if ((m = p.match(/^\/object\/sign\/([^/]+)\/(.+)$/)) && req.method === "POST") {
    // createSignedUrl (um arquivo): o RLS de leitura decide se a URL é emitida
    const { expiresIn = 60 } = JSON.parse(raw.toString() || "{}");
    const seen = await as(user, ip, (c) => c.query("select 1 from storage.objects where bucket_id = $1 and name = $2", [m[1], m[2]]));
    if (!seen.rowCount) return json(res, 400, { statusCode: "404", error: "not_found", message: "Object not found" });
    const exp = Math.floor(Date.now() / 1000) + Number(expiresIn);
    return json(res, 200, { signedURL: `/object/sign/${m[1]}/${m[2]}?token=${sign(m[1], m[2], exp)}` });
  }
  if ((m = p.match(/^\/object\/sign\/([^/]+)\/(.+)$/)) && req.method === "GET") {
    if (!verify(url.searchParams.get("token"), m[1], m[2])) return json(res, 400, { statusCode: "400", error: "InvalidJWT", message: "invalid signature" });
    return serveFile(res, m[1], m[2]);
  }
  if ((m = p.match(/^\/object\/sign\/([^/]+)$/)) && req.method === "POST") {
    const { paths = [], expiresIn = 60 } = JSON.parse(raw.toString() || "{}");
    const seen = await as(user, ip, (c) => c.query("select name from storage.objects where bucket_id = $1 and name = any($2::text[])", [m[1], paths]));
    const ok = new Set(seen.rows.map((r) => r.name));
    const exp = Math.floor(Date.now() / 1000) + Number(expiresIn);
    return json(res, 200, paths.map((k) => (ok.has(k) ? { path: k, signedURL: `/object/sign/${m[1]}/${k}?token=${sign(m[1], k, exp)}`, error: null } : { path: k, signedURL: null, error: "Either the object does not exist or you do not have access to it" })));
  }
  if (p === "/object/move" && req.method === "POST") {
    const { bucketId, sourceKey, destinationKey, destinationBucket } = JSON.parse(raw.toString());
    const dest = destinationBucket ?? bucketId;
    const r = await as(user, ip, (c) => c.query("update storage.objects set bucket_id = $3, name = $4 where bucket_id = $1 and name = $2 returning name", [bucketId, sourceKey, dest, destinationKey]));
    if (!r.rowCount) return json(res, 400, { statusCode: "404", error: "not_found", message: "Object not found" });
    const to = fileOf(dest, destinationKey);
    fs.mkdirSync(path.dirname(to), { recursive: true });
    fs.renameSync(fileOf(bucketId, sourceKey), to);
    return json(res, 200, { message: "Successfully moved" });
  }
  if ((m = p.match(/^\/object\/([^/]+)$/)) && req.method === "DELETE") {
    const { prefixes = [] } = JSON.parse(raw.toString() || "{}");
    const r = await as(user, ip, (c) => c.query("delete from storage.objects where bucket_id = $1 and name = any($2::text[]) returning name", [m[1], prefixes]));
    for (const row of r.rows) fs.rmSync(fileOf(m[1], row.name), { force: true });
    return json(res, 200, r.rows.map((x) => ({ name: x.name, bucket_id: m[1] })));
  }
  if ((m = p.match(/^\/object\/([^/]+)\/(.+)$/)) && (req.method === "POST" || req.method === "PUT")) {
    const [bucket, key] = [m[1], m[2]];
    const b = await admin.query("select file_size_limit, allowed_mime_types from storage.buckets where id = $1", [bucket]);
    if (!b.rows[0]) return json(res, 400, { statusCode: "404", error: "Bucket not found", message: "Bucket not found" });
    const type = String(req.headers["content-type"] ?? "").split(";")[0];
    const lim = b.rows[0].file_size_limit, mimes = b.rows[0].allowed_mime_types;
    if (lim && raw.length > lim) return json(res, 400, { statusCode: "413", error: "Payload too large", message: "The object exceeded the maximum allowed size" });
    if (mimes && !mimes.includes(type)) return json(res, 400, { statusCode: "415", error: "invalid_mime_type", message: `mime type ${type} is not supported` });
    try {
      await as(user, ip, (c) => c.query("insert into storage.objects (bucket_id, name, owner) values ($1, $2, nullif($3, '')::uuid)", [bucket, key, user.sub]));
    } catch (e) {
      if (e.code === "23505") return json(res, 400, { statusCode: "409", error: "Duplicate", message: "The resource already exists" });
      if (e.code === "42501") return json(res, 400, { statusCode: "403", error: "Unauthorized", message: "new row violates row-level security policy" });
      throw e;
    }
    const f = fileOf(bucket, key);
    fs.mkdirSync(path.dirname(f), { recursive: true });
    fs.writeFileSync(f, raw);
    return json(res, 200, { Key: `${bucket}/${key}`, Id: crypto.randomUUID() });
  }
  throw new HttpError(404, `rota de Storage não suportada pela ponte: ${req.method} ${p}`);
}

// ------------------------------------------------------------------ servidor
function json(res, status, body, headers = { ...cors, "content-type": "application/json" }) {
  res.writeHead(status, headers);
  res.end(JSON.stringify(body));
}
const statusOf = (code) => ({ 42501: 403, 23505: 409, 23503: 409, 23514: 400, P0001: 400, P0429: 429, "22P02": 400 })[code] ?? 400;

const server = http.createServer(async (req, res) => {
  if (req.method === "OPTIONS") { res.writeHead(200, cors); return res.end(); }
  const url = new URL(req.url, "http://x");
  const ip = req.headers["x-test-ip"] ?? "203.0.113.50";
  const user = who(req);
  const chunks = [];
  for await (const ch of req) chunks.push(ch);
  const raw = Buffer.concat(chunks);
  try {
    if (url.pathname.startsWith("/storage/v1/")) return await storage(req, res, user, ip, url, raw);
    if (url.pathname === "/auth/v1/user") {
      if (user.role !== "authenticated") return json(res, 401, { code: 401, msg: "invalid JWT" });
      return json(res, 200, { id: user.sub, aud: "authenticated", role: "authenticated", email: user.email, app_metadata: {}, user_metadata: {} });
    }
    if (url.pathname === "/auth/v1/otp") return json(res, 200, {});
    if (url.pathname === "/auth/v1/logout") { res.writeHead(204, cors); return res.end(); }
    // Edge Functions reais (Deno): comprovante do Pix e a função antiga do Mercado Pago (desativada), quando o teste as sobe
    const fn = url.pathname.match(/^\/functions\/v1\/(payment-proof|payment-pix)$/);
    if (fn && process.env.FUNCOES) {
      const port = { "payment-proof": Number(process.env.FUNCOES), "payment-pix": Number(process.env.FUNCOES) + 1 }[fn[1]];
      const headers = { ...req.headers, "x-forwarded-for": ip };
      delete headers.host; delete headers["content-length"];
      const r = await fetch(`http://localhost:${port}${url.pathname}${url.search}`, { method: req.method, headers, body: raw.length ? raw : undefined });
      const out = Buffer.from(await r.arrayBuffer());
      res.writeHead(r.status, { ...cors, "content-type": r.headers.get("content-type") ?? "application/json" });
      return res.end(out);
    }
    if (url.pathname.startsWith("/functions/v1/travel-quote")) return json(res, 200, { status: "pending", reason: "Deslocamento ainda não configurado" });
    if (url.pathname.startsWith("/functions/v1/site-rebuild")) {
      const r = await as(user, ip, (c) => c.query("select public.is_staff() as ok"));
      if (!r.rows[0].ok) return json(res, 403, { error: "Acesso restrito à equipe" });
      return json(res, 200, { status: "not_configured", message: "Build Hook do Netlify ainda não configurado." });
    }
    let m = url.pathname.match(/^\/rest\/v1\/rpc\/(\w+)$/);
    if (m && ID.test(m[1])) return await rpc(res, user, ip, m[1], raw.length ? JSON.parse(raw.toString()) : Object.fromEntries(url.searchParams));
    m = url.pathname.match(/^\/rest\/v1\/(\w+)$/);
    if (m && ID.test(m[1])) return await rest(req, res, user, ip, m[1], url, raw.length ? JSON.parse(raw.toString()) : {});
    return json(res, 404, { message: "não suportado pela ponte de teste" });
  } catch (e) {
    const status = e instanceof HttpError ? e.status : statusOf(e.code);
    return json(res, status, { message: e.message, code: e.code ?? null, details: e.detail ?? null, hint: e.hint ?? null });
  }
});
server.on("upgrade", (_req, socket) => socket.destroy()); // Realtime não é emulado: o Studio recarrega ao voltar para a aba
server.listen(54400, () => console.log("ponte em http://localhost:54400"));
