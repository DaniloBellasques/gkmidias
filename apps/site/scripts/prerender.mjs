// Pré-renderização para SEO e prévias de compartilhamento (Etapa 4).
// Roda depois do `vite build`. Para cada página pública gera dist/<rota>/index.html com
// título, descrição, Open Graph, canonical, dados estruturados e um resumo em texto
// (substituído pelo React quando a página carrega). Gera também sitemap.xml e robots.txt.
//
// Variáveis: VITE_SITE_URL (obrigatória em produção, ex.: https://gkmidias.com.br),
// VITE_SUPABASE_URL e VITE_SUPABASE_ANON_KEY (chave pública) para ler os eventos publicados.
// Sem o Supabase, gera só as páginas fixas — nunca inventa eventos.
import { readFile, writeFile, mkdir } from "node:fs/promises";
import { existsSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const dist = join(root, "dist");

// carrega .env / .env.production locais (a Vercel já injeta as variáveis no ambiente)
for (const f of [".env", ".env.production", ".env.local", ".env.production.local"]) {
  const p = join(root, f);
  if (!existsSync(p)) continue;
  for (const line of readFileSync(p, "utf8").split("\n")) {
    const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/);
    if (m && process.env[m[1]] === undefined) process.env[m[1]] = m[2].replace(/^["']|["']$/g, "");
  }
}

const SITE = (process.env.VITE_SITE_URL ?? "").replace(/\/$/, "");
const SB_URL = process.env.VITE_SUPABASE_URL;
const SB_KEY = process.env.VITE_SUPABASE_ANON_KEY;
const BRAND = "GK Mídias";
const DEFAULT_IMG = "/og-padrao.jpg";

if (!SITE) console.warn("[prerender] VITE_SITE_URL não definido: links de prévia ficam relativos. Defina em produção.");

const esc = (s) => String(s ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const abs = (u) => (!u ? undefined : /^https?:\/\//.test(u) ? u : `${SITE}${u.startsWith("/") ? "" : "/"}${u}`);
const mediaUrl = (path) => (!path ? undefined : path.startsWith("/") || path.startsWith("http") ? path : `${SB_URL}/storage/v1/object/public/media/${path}`);
const fmtDate = (iso) =>
  new Intl.DateTimeFormat("pt-BR", { day: "numeric", month: "long", year: "numeric", timeZone: "America/Sao_Paulo" }).format(new Date(iso));

async function sb(path) {
  const r = await fetch(`${SB_URL}/rest/v1/${path}`, { headers: { apikey: SB_KEY, Authorization: `Bearer ${SB_KEY}` } });
  if (!r.ok) throw new Error(`Supabase ${r.status}: ${await r.text()}`);
  return r.json();
}

async function loadData() {
  if (!SB_URL || !SB_KEY) {
    console.warn("[prerender] Supabase não configurado: só páginas fixas.");
    return { events: [], teams: [], champs: [] };
  }
  const cols =
    "slug,title,sport,category,starts_at,venue_name,city,description,banlek_album_url,updated_at," +
    "championship:championships(slug,name,season),home:teams!public_events_home_team_id_fkey(slug,name),away:teams!public_events_away_team_id_fkey(slug,name),cover:media_assets(storage_path)";
  const [events, teams, champs] = await Promise.all([
    sb(`public_events?select=${encodeURIComponent(cols)}&status=eq.published&order=starts_at.desc`),
    sb("teams?select=slug,name,city,sport,description,updated_at"),
    sb("championships?select=slug,name,season,sport,description,updated_at"),
  ]);
  return { events, teams, champs };
}

// primeira foto da abertura: o navegador começa a baixar junto com o HTML (maior elemento da tela)
const fotos = JSON.parse(readFileSync(join(root, "src", "lib", "fotos.json"), "utf8"));
const variants = JSON.parse(readFileSync(join(root, "src", "lib", "fotos-variants.json"), "utf8"));
async function heroPreload() {
  const local = (src) => {
    const v = variants[src];
    if (!v) return "";
    const set = v.widths.map((w) => `${v.base}-${w}.avif ${w}w`).join(", ");
    return `<link rel="preload" as="image" type="image/avif" imagesrcset="${set}" imagesizes="(max-width: 900px) 100vw, 46vw" fetchpriority="high" />`;
  };
  if (SB_URL && SB_KEY) {
    try {
      // primeira foto da abertura cadastrada no Studio (as que já estavam no site também estão no banco)
      const rows = await sb("hero_slides?select=sort,media:media_assets(storage_path,width,variants)&active=eq.true&order=sort.asc&limit=1");
      const m = rows[0]?.media;
      if (m?.storage_path?.startsWith("/")) return local(m.storage_path);
      if (m?.storage_path && /\.jpe?g$/i.test(m.storage_path) && m.width) {
        const stem = m.storage_path.replace(/\.jpe?g$/i, "");
        const set = [...(m.variants ?? []).filter((w) => w < m.width).map((w) => `${mediaUrl(`${stem}-${w}.jpg`)} ${w}w`), `${mediaUrl(m.storage_path)} ${m.width}w`].join(", ");
        return `<link rel="preload" as="image" imagesrcset="${set}" imagesizes="(max-width: 900px) 100vw, 46vw" fetchpriority="high" />`;
      }
      if (m) return "";
    } catch {
      /* sem banco: usa a pasta */
    }
  }
  return local(fotos.hero?.[0]?.src);
}

function page(template, { path, title, description, image, jsonLd, body, preload }) {
  const full = title === BRAND ? title : `${title} | ${BRAND}`;
  const img = abs(image ?? DEFAULT_IMG);
  const url = abs(path);
  const head = [
    `<title>${esc(full)}</title>`,
    `<meta name="description" content="${esc(description)}" />`,
    url && `<link rel="canonical" href="${esc(url)}" />`,
    `<meta property="og:site_name" content="${BRAND}" />`,
    `<meta property="og:locale" content="pt_BR" />`,
    `<meta property="og:type" content="website" />`,
    `<meta property="og:title" content="${esc(full)}" />`,
    `<meta property="og:description" content="${esc(description)}" />`,
    url && `<meta property="og:url" content="${esc(url)}" />`,
    img && `<meta property="og:image" content="${esc(img)}" />`,
    `<meta name="twitter:card" content="summary_large_image" />`,
    preload,
    jsonLd && `<script type="application/ld+json" id="ld-json">${JSON.stringify(jsonLd).replace(/</g, "\\u003c")}</script>`,
  ]
    .filter(Boolean)
    .join("\n    ");
  return template
    .replace(/<title>[\s\S]*?<\/title>/, "")
    .replace(/<meta name="description"[^>]*>/, "")
    .replace(/<meta property="og:image"[^>]*>/, "")
    .replace("</head>", `    ${head}\n  </head>`)
    .replace('<div id="root"></div>', `<div id="root"><main class="prerender">${body}</main></div>`);
}

const list = (items) => (items.length ? `<ul>${items.join("")}</ul>` : "");
const evLink = (e) => {
  const vs = e.home && e.away ? `${e.home.name} x ${e.away.name}` : e.home?.name ?? "";
  return `<li><a href="/eventos/${e.slug}">${esc(e.title)}</a> — ${esc(fmtDate(e.starts_at))}${vs ? ` — ${esc(vs)}` : ""}</li>`;
};

// /eventos -> dist/eventos.html (o Netlify serve /eventos a partir de eventos.html)
async function write(route, html) {
  const file = route === "/" ? join(dist, "index.html") : join(dist, `${route}.html`);
  await mkdir(dirname(file), { recursive: true });
  await writeFile(file, html);
}

// modelo intacto: guardado na primeira execução após o build, para o script poder rodar de novo
// sem herdar as tags da página inicial. Também serve de página de reserva (netlify.toml) para
// rotas não pré-renderizadas, como /pedido/:codigo (regra "/* /_spa.html 200" do netlify.toml).
const spa = join(dist, "_spa.html");
if (!existsSync(spa)) await writeFile(spa, await readFile(join(dist, "index.html"), "utf8"));
const template = await readFile(spa, "utf8");
const { events, teams, champs } = await loadData();
const routes = [];

const fixed = [
  { path: "/", title: BRAND, description: "Fotografia, vídeo e design esportivo. +200 jogos cobertos. Agende a cobertura do seu jogo, veja as galerias e compre suas fotos.", body: `<h1>${BRAND}</h1><p>Fotografia, vídeo e design esportivo para atletas, famílias, clubes e campeonatos.</p><p><a href="/eventos">Eventos e galerias</a> · <a href="/agendar">Agendar jogo</a> · <a href="/autorizacao">Autorização de imagem</a></p>` },
  { path: "/eventos", title: "Agenda e galerias", description: "Jogos cobertos pela GK Mídias: encontre a galeria do seu jogo, compre suas fotos e veja os próximos eventos.", body: `<h1>Encontre o seu jogo.</h1>${list(events.map(evLink))}` },
  { path: "/agendar", title: "Agendar jogo", description: "Agende a cobertura fotográfica do seu jogo em poucos minutos, com orçamento na hora.", body: "<h1>Agende a cobertura do seu jogo</h1>" },
  { path: "/termos", title: "Termos de serviço", description: "Regras de uso do site e de contratação das coberturas e produções da GK Mídias.", body: "<h1>Termos de serviço</h1><p>Contratação, sinal de 30%, saldo no dia do jogo, entrega e direitos sobre as imagens.</p>" },
  { path: "/pagamentos", title: "Pagamentos e cancelamento", description: "Sinal de 30% por Pix, saldo no dia do jogo e regras de cancelamento e devolução da GK Mídias.", body: "<h1>Pagamentos e cancelamento</h1><p>Sinal de 30% por Pix para garantir a data, saldo no dia do jogo e devolução do sinal em caso de cancelamento até 24 horas antes do jogo.</p>" },
  { path: "/privacidade", title: "Política de privacidade", description: "Como a GK Mídias trata os dados de clientes, responsáveis e atletas, de acordo com a LGPD.", body: "<h1>Política de privacidade</h1><p>Dados tratados, finalidades, bases legais, compartilhamento, prazos de guarda e direitos do titular, conforme a LGPD.</p>" },
  { path: "/cookies", title: "Política de cookies", description: "O site da GK Mídias não usa cookies de rastreamento nem de publicidade.", body: "<h1>Política de cookies</h1><p>Este site não usa cookies de rastreamento, de análise de audiência nem de publicidade.</p>" },
  { path: "/autorizacao", title: "Autorização de imagem", description: "Termo digital de autorização de imagem para responsáveis por atletas, com protocolo.", body: "<h1>Autorização de imagem</h1>" },
];
const preload = await heroPreload();
for (const f of fixed) {
  await write(f.path, page(template, { ...f, preload: f.path === "/" ? preload : undefined, jsonLd: f.path === "/" ? { "@context": "https://schema.org", "@type": "Organization", name: BRAND, url: SITE || undefined, logo: abs("/marca/logo-gk-midias.png") } : undefined }));
  routes.push({ path: f.path });
}

for (const e of events) {
  const vs = e.home && e.away ? `${e.home.name} x ${e.away.name}` : e.home?.name;
  const description = [vs, e.championship?.name, fmtDate(e.starts_at), e.city].filter(Boolean).join(" · ") + (e.banlek_album_url ? ". Fotos à venda." : ".");
  const image = mediaUrl(e.cover?.storage_path);
  await write(`/eventos/${e.slug}`, page(template, {
    path: `/eventos/${e.slug}`,
    title: e.title,
    description,
    image,
    jsonLd: {
      "@context": "https://schema.org",
      "@type": "SportsEvent",
      name: e.title,
      startDate: e.starts_at,
      sport: e.sport ?? undefined,
      location: e.venue_name ? { "@type": "Place", name: e.venue_name, address: e.city ?? undefined } : undefined,
      competitor: [e.home, e.away].filter(Boolean).map((t) => ({ "@type": "SportsTeam", name: t.name })),
      image: abs(image),
      organizer: { "@type": "Organization", name: BRAND },
    },
    body: `<h1>${esc(e.title)}</h1><p>${esc(description)}</p>${e.banlek_album_url ? `<p><a href="${esc(e.banlek_album_url)}">Comprar fotos na Banlek</a></p>` : ""}`,
  }));
  routes.push({ path: `/eventos/${e.slug}`, lastmod: e.updated_at });
}

for (const t of teams) {
  const evs = events.filter((e) => e.home?.slug === t.slug || e.away?.slug === t.slug);
  await write(`/equipes/${t.slug}`, page(template, {
    path: `/equipes/${t.slug}`, title: t.name,
    description: `${evs.length} jogo${evs.length === 1 ? "" : "s"} da equipe cobertos pela GK Mídias, com galerias de fotos.`,
    image: mediaUrl(evs.find((e) => e.cover)?.cover?.storage_path),
    jsonLd: { "@context": "https://schema.org", "@type": "SportsTeam", name: t.name, sport: t.sport ?? undefined },
    body: `<h1>${esc(t.name)}</h1>${list(evs.map(evLink))}`,
  }));
  routes.push({ path: `/equipes/${t.slug}`, lastmod: t.updated_at });
}

for (const c of champs) {
  const evs = events.filter((e) => e.championship?.slug === c.slug);
  const name = [c.name, c.season].filter(Boolean).join(" ");
  await write(`/campeonatos/${c.slug}`, page(template, {
    path: `/campeonatos/${c.slug}`, title: name,
    description: `${evs.length} jogo${evs.length === 1 ? "" : "s"} do campeonato cobertos pela GK Mídias, com galerias de fotos.`,
    image: mediaUrl(evs.find((e) => e.cover)?.cover?.storage_path),
    jsonLd: { "@context": "https://schema.org", "@type": "SportsEvent", name },
    body: `<h1>${esc(name)}</h1>${list(evs.map(evLink))}`,
  }));
  routes.push({ path: `/campeonatos/${c.slug}`, lastmod: c.updated_at });
}

if (SITE) {
  const urls = routes
    .map((r) => `  <url><loc>${esc(SITE + r.path)}</loc>${r.lastmod ? `<lastmod>${r.lastmod.slice(0, 10)}</lastmod>` : ""}</url>`)
    .join("\n");
  await writeFile(join(dist, "sitemap.xml"), `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls}\n</urlset>\n`);
}
// página do pedido é privada (link com código e token): fora dos buscadores
await writeFile(join(dist, "robots.txt"), `User-agent: *\nDisallow: /pedido/\n${SITE ? `Sitemap: ${SITE}/sitemap.xml\n` : ""}`);
console.log(`[prerender] ${routes.length} páginas geradas${SITE ? " + sitemap.xml" : ""} + robots.txt`);
