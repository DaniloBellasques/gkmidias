import { supabase, SUPABASE_URL, SITE_URL } from "./sb";

/**
 * Gerenciador de fotos do GK Studio.
 *
 * Buckets do Supabase Storage:
 *   media   — público: só fotos PUBLICADAS (o site monta a URL direto);
 *   privado — privado: rascunhos e fotos despublicadas, vistos no Studio por URL assinada de 1 hora.
 *
 * Cada foto vira, no próprio navegador, uma versão web (até 2400 px, JPEG 86%) e versões menores
 * (640, 960, 1280, 1920) em JPEG e, quando o navegador sabe gerar, em WebP. Orientação corrigida pelo EXIF;
 * metadados (GPS, câmera) descartados; nada é ampliado. O arquivo original nunca sai do aparelho.
 * Trocar a foto grava num caminho novo (versionado), para o cache não mostrar a antiga.
 */
export const PRIVATE = "privado";
export const PUBLIC = "media";
export const MAX_SIDE = 2400;
export const WIDTHS = [640, 960, 1280, 1920];
export const MAX_INPUT_MB = 40;
export const LOW_RES = 1600;

export type Section = "home" | "portfolio" | "galeria" | "equipe" | "logo" | "banner" | "servico";
export interface Media {
  id: string; storage_path: string; storage_bucket: "media" | "privado"; width: number | null; height: number | null;
  alt: string; title: string | null; caption: string | null; sport: string | null; section: Section | null;
  is_public: boolean; in_portfolio: boolean; featured: boolean; variants: number[] | null; webp: boolean;
  focal_x: number; focal_y: number; sort: number; published_at: string | null; updated_at: string;
}
export const MEDIA_COLS = "id, storage_path, storage_bucket, width, height, alt, title, caption, sport, section, is_public, in_portfolio, featured, variants, webp, focal_x, focal_y, sort, published_at, updated_at";

export type Status = "rascunho" | "publicado" | "despublicado" | "erro";
/** Estado mostrado no Studio. "erro": arquivo e cadastro em lugares diferentes (uma operação parou no meio). */
export function statusOf(m: Media): Status {
  if (m.storage_path.startsWith("/")) return m.is_public ? "publicado" : "despublicado";
  if (m.is_public && m.storage_bucket === PUBLIC) return "publicado";
  if (!m.is_public && m.storage_bucket === PUBLIC) return "erro";
  return m.published_at ? "despublicado" : "rascunho";
}
export const STATUS_LABEL: Record<Status, string> = { rascunho: "Rascunho", publicado: "Publicado", despublicado: "Despublicado", erro: "Erro de sincronização" };

const local = (m: Pick<Media, "storage_path">) => m.storage_path.startsWith("/");

/** Todos os arquivos de uma foto no Storage. */
export function filesOf(m: Pick<Media, "storage_path" | "variants" | "webp" | "width">): string[] {
  if (local(m)) return [];
  const stem = m.storage_path.replace(/\.jpg$/, "");
  const v = m.variants ?? [];
  return [m.storage_path, ...v.map((w) => `${stem}-${w}.jpg`), ...(m.webp ? [...v, m.width ?? 0].filter(Boolean).map((w) => `${stem}-${w}.webp`) : [])];
}

/** URL para ver a foto no Studio (miniatura de 640 px quando houver). Rascunhos: URL assinada. */
export async function viewUrls(list: Media[], thumb = true): Promise<Record<string, string>> {
  const out: Record<string, string> = {};
  const pick = (m: Media) => {
    const w = thumb ? (m.variants ?? []).find((x) => x >= 640) : undefined;
    return w ? m.storage_path.replace(/\.jpg$/, `-${w}.jpg`) : m.storage_path;
  };
  const priv: Media[] = [];
  for (const m of list) {
    if (local(m)) out[m.id] = `${SITE_URL}${m.storage_path}`;
    else if (m.storage_bucket === PUBLIC) out[m.id] = `${SUPABASE_URL}/storage/v1/object/public/${PUBLIC}/${pick(m)}?v=${encodeURIComponent(m.updated_at)}`;
    else priv.push(m);
  }
  if (priv.length) {
    const { data } = await supabase!.storage.from(PRIVATE).createSignedUrls(priv.map(pick), 3600);
    (data ?? []).forEach((d, i) => { if (d.signedUrl) out[priv[i].id] = d.signedUrl; });
  }
  return out;
}

// ------------------------------------------------------------------ preparo da imagem
let webpOk: boolean | null = null;
function canWebp(): boolean {
  if (webpOk == null) {
    const c = document.createElement("canvas");
    c.width = c.height = 1;
    webpOk = c.toDataURL("image/webp").startsWith("data:image/webp");
  }
  return webpOk;
}

async function encode(bmp: ImageBitmap, width: number, height: number, type: "image/jpeg" | "image/webp" | "image/png", q?: number): Promise<Blob> {
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("Este navegador não consegue preparar fotos. Use o Chrome, Edge, Firefox ou Safari atualizados.");
  ctx.imageSmoothingQuality = "high";
  ctx.drawImage(bmp, 0, 0, width, height);
  const blob = await new Promise<Blob | null>((res) => canvas.toBlob(res, type, q));
  if (!blob) throw new Error("Não foi possível converter a foto.");
  return blob;
}

export interface Prepared { width: number; height: number; srcWidth: number; srcHeight: number; files: { suffix: string; blob: Blob; type: string }[]; variants: number[]; webp: boolean }

/** Valida e converte. O arquivo enviado é sempre re-desenhado: nada do original (nem código escondido) vai para o servidor. */
export async function prepare(file: File): Promise<Prepared> {
  if (!/^image\/(jpeg|png|webp)$/.test(file.type)) throw new Error(`${file.name}: formato não aceito. Use JPG, PNG ou WebP.`);
  if (file.size > MAX_INPUT_MB * 1024 * 1024) throw new Error(`${file.name}: arquivo com mais de ${MAX_INPUT_MB} MB.`);
  let bmp: ImageBitmap;
  try {
    bmp = await createImageBitmap(file, { imageOrientation: "from-image" });
  } catch {
    throw new Error(`${file.name}: o arquivo não é uma imagem válida.`);
  }
  try {
    const scale = Math.min(1, MAX_SIDE / Math.max(bmp.width, bmp.height));
    const width = Math.round(bmp.width * scale);
    const height = Math.round(bmp.height * scale);
    const variants = WIDTHS.filter((w) => w < width);
    const webp = canWebp();
    const files: Prepared["files"] = [{ suffix: ".jpg", blob: await encode(bmp, width, height, "image/jpeg", 0.86), type: "image/jpeg" }];
    for (const w of variants) files.push({ suffix: `-${w}.jpg`, blob: await encode(bmp, w, Math.round((height * w) / width), "image/jpeg", 0.86), type: "image/jpeg" });
    if (webp) for (const w of [...variants, width]) files.push({ suffix: `-${w}.webp`, blob: await encode(bmp, w, Math.round((height * w) / width), "image/webp", 0.84), type: "image/webp" });
    return { width, height, srcWidth: bmp.width, srcHeight: bmp.height, files, variants, webp };
  } finally {
    bmp.close();
  }
}

/** Logo: PNG/WebP com transparência preservada, até 1600 px, sem metadados. */
export async function prepareLogo(file: File): Promise<{ blob: Blob; width: number; height: number }> {
  if (!/^image\/(png|webp)$/.test(file.type)) throw new Error("Envie a logo em PNG (de preferência com fundo transparente) ou WebP.");
  if (file.size > 10 * 1024 * 1024) throw new Error("Logo com mais de 10 MB.");
  let bmp: ImageBitmap;
  try { bmp = await createImageBitmap(file); } catch { throw new Error("O arquivo não é uma imagem válida."); }
  try {
    const scale = Math.min(1, 1600 / Math.max(bmp.width, bmp.height));
    const width = Math.round(bmp.width * scale);
    const height = Math.round(bmp.height * scale);
    return { blob: await encode(bmp, width, height, "image/png"), width, height };
  } finally {
    bmp.close();
  }
}

// ------------------------------------------------------------------ envio com progresso
/** Envia um arquivo ao Storage mostrando o progresso (a biblioteca do Supabase não informa progresso). */
export async function putFile(bucket: string, path: string, blob: Blob, type: string, onProgress?: (loaded: number) => void): Promise<void> {
  const { data } = await supabase!.auth.getSession();
  const token = data.session?.access_token;
  if (!token) throw new Error("Sessão expirada. Entre de novo.");
  const anon = import.meta.env.VITE_SUPABASE_ANON_KEY as string;
  await new Promise<void>((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open("POST", `${SUPABASE_URL}/storage/v1/object/${bucket}/${path}`);
    xhr.setRequestHeader("Authorization", `Bearer ${token}`);
    xhr.setRequestHeader("apikey", anon);
    xhr.setRequestHeader("Content-Type", type);
    xhr.setRequestHeader("x-upsert", "false");
    xhr.setRequestHeader("cache-control", "max-age=31536000");
    xhr.upload.onprogress = (e) => onProgress?.(e.loaded);
    xhr.onload = () => {
      if (xhr.status >= 200 && xhr.status < 300) return resolve();
      let msg = `Falha no envio (${xhr.status})`;
      try { msg = JSON.parse(xhr.responseText).message ?? msg; } catch { /* resposta sem JSON */ }
      reject(new Error(msg));
    };
    xhr.onerror = () => reject(new Error("Sem conexão com o servidor. Tente de novo."));
    xhr.send(blob);
  });
}

async function putAll(bucket: string, stem: string, p: Prepared, onProgress?: (pct: number) => void): Promise<string[]> {
  const total = p.files.reduce((s, f) => s + f.blob.size, 0);
  let base = 0;
  const done: string[] = [];
  try {
    for (const f of p.files) {
      await putFile(bucket, `${stem}${f.suffix}`, f.blob, f.type, (l) => onProgress?.(Math.round(((base + l) / total) * 100)));
      base += f.blob.size;
      done.push(`${stem}${f.suffix}`);
    }
    return done;
  } catch (e) {
    if (done.length) await supabase!.storage.from(bucket).remove(done); // sem arquivo órfão
    throw e;
  }
}

/**
 * Envia uma foto como RASCUNHO (bucket privado) e grava o cadastro.
 * Se o cadastro falhar, os arquivos enviados são apagados.
 */
export async function createDraft(file: File, opts: { section: Section; folder: string; meta?: Partial<Media> & Record<string, unknown>; onProgress?: (pct: number) => void; onStage?: (s: string) => void }): Promise<{ media: Media; lowRes: boolean }> {
  opts.onStage?.("Preparando");
  const p = await prepare(file);
  const stem = `${opts.folder}/${crypto.randomUUID()}`;
  opts.onStage?.("Enviando");
  const paths = await putAll(PRIVATE, stem, p, opts.onProgress);
  // nome do arquivo vira o título provisório (ajuda a achar a foto); o texto alternativo é revisto antes de publicar
  const fromName = file.name.replace(/\.[a-z0-9]+$/i, "").replace(/[-_]+/g, " ").trim().slice(0, 120);
  const row = {
    kind: "photo", storage_path: `${stem}.jpg`, storage_bucket: PRIVATE, is_public: false, section: opts.section,
    width: p.width, height: p.height, variants: p.variants, webp: p.webp,
    title: fromName || null, alt: fromName || "Foto da GK Mídias",
    ...opts.meta,
  };
  const { data, error } = await supabase!.from("media_assets").insert(row).select(MEDIA_COLS).single();
  if (error) {
    await supabase!.storage.from(PRIVATE).remove(paths);
    throw new Error(error.message);
  }
  return { media: data as unknown as Media, lowRes: Math.max(p.srcWidth, p.srcHeight) < LOW_RES };
}

async function moveAll(m: Media, from: string, to: string): Promise<string[]> {
  const moved: string[] = [];
  try {
    for (const f of filesOf(m)) {
      const { error } = await supabase!.storage.from(from).move(f, f, { destinationBucket: to });
      if (error) throw new Error(error.message);
      moved.push(f);
    }
    return moved;
  } catch (e) {
    for (const f of moved) await supabase!.storage.from(to).move(f, f, { destinationBucket: from }); // desfaz o que já foi
    throw e;
  }
}

/** Publica: arquivos para o bucket público e cadastro marcado como público, nessa ordem. */
export async function publish(m: Media, extra: Record<string, unknown> = {}): Promise<Media> {
  if (!local(m) && m.storage_bucket === PRIVATE) await moveAll(m, PRIVATE, PUBLIC);
  const { data, error } = await supabase!.from("media_assets")
    .update({ is_public: true, storage_bucket: PUBLIC, published_at: new Date().toISOString(), ...extra })
    .eq("id", m.id).select(MEDIA_COLS).single();
  if (error) {
    if (!local(m) && m.storage_bucket === PRIVATE) await moveAll({ ...m, storage_bucket: PUBLIC }, PUBLIC, PRIVATE);
    throw new Error(error.message);
  }
  return data as unknown as Media;
}

/** Despublica: primeiro some do site (cadastro), depois os arquivos vão para o bucket privado. */
export async function unpublish(m: Media, extra: Record<string, unknown> = {}): Promise<Media> {
  const a = await supabase!.from("media_assets").update({ is_public: false, ...extra }).eq("id", m.id).select(MEDIA_COLS).single();
  if (a.error) throw new Error(a.error.message);
  if (local(m)) return a.data as unknown as Media;
  await moveAll(m, PUBLIC, PRIVATE); // se falhar, a foto fica com "Erro de sincronização" e pode ser refeita
  const b = await supabase!.from("media_assets").update({ storage_bucket: PRIVATE }).eq("id", m.id).select(MEDIA_COLS).single();
  if (b.error) throw new Error(b.error.message);
  return b.data as unknown as Media;
}

/** Termina uma publicação/despublicação que parou no meio (estado "Erro de sincronização"). */
export async function repair(m: Media): Promise<Media> {
  return unpublish(m);
}

/** Troca o arquivo mantendo cadastro, ligações e textos. Caminho novo = cache novo. */
export async function replace(m: Media, file: File, onProgress?: (pct: number) => void): Promise<{ media: Media; lowRes: boolean }> {
  const p = await prepare(file);
  const folder = local(m) ? (m.section ?? "midia") : m.storage_path.slice(0, m.storage_path.lastIndexOf("/"));
  const bucket = local(m) ? (m.is_public ? PUBLIC : PRIVATE) : m.storage_bucket;
  const stem = `${folder}/${crypto.randomUUID()}`;
  const paths = await putAll(bucket, stem, p, onProgress);
  const { data, error } = await supabase!.from("media_assets")
    .update({ storage_path: `${stem}.jpg`, storage_bucket: bucket, width: p.width, height: p.height, variants: p.variants, webp: p.webp })
    .eq("id", m.id).select(MEDIA_COLS).single();
  if (error) {
    await supabase!.storage.from(bucket).remove(paths);
    throw new Error(error.message);
  }
  if (!local(m)) await supabase!.storage.from(m.storage_bucket).remove(filesOf(m)); // a versão antiga sai do servidor
  return { media: data as unknown as Media, lowRes: Math.max(p.srcWidth, p.srcHeight) < LOW_RES };
}

/** Exclui cadastro e arquivos. Fotos da pasta do site (/fotos) só saem do cadastro. */
export async function removeMedia(m: Media): Promise<void> {
  const { error } = await supabase!.from("media_assets").delete().eq("id", m.id);
  if (error) throw new Error(error.message);
  if (!local(m)) await supabase!.storage.from(m.storage_bucket).remove(filesOf(m));
}

/** Logo nova: arquivo no bucket público (pasta logos) e caminho nas configurações. */
export async function uploadLogo(file: File, onProgress?: (pct: number) => void): Promise<string> {
  const { blob } = await prepareLogo(file);
  const path = `logos/logo-${crypto.randomUUID()}.png`;
  await putFile(PUBLIC, path, blob, "image/png", (l) => onProgress?.(Math.round((l / blob.size) * 100)));
  return path;
}
