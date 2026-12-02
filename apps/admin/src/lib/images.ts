import { BUCKET, supabase } from "./sb";

/**
 * Gera no próprio navegador a versão web de uma foto (no máximo 2400 px, JPEG 85%) e versões
 * menores de 640 e 1280 px para o srcset do site. Orientação corrigida pelo EXIF; metadados
 * (GPS, câmera) descartados. O original nunca é enviado e nada é ampliado.
 */
export const MAX_SIDE = 2400;
export const VARIANT_WIDTHS = [640, 1280];

async function encode(bmp: ImageBitmap, width: number, height: number): Promise<Blob> {
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("Navegador sem suporte a canvas");
  ctx.imageSmoothingQuality = "high";
  ctx.drawImage(bmp, 0, 0, width, height);
  const blob = await new Promise<Blob | null>((res) => canvas.toBlob(res, "image/jpeg", 0.85));
  if (!blob) throw new Error("Não foi possível converter a foto");
  return blob;
}

export async function toWebJpeg(file: File): Promise<{ blob: Blob; width: number; height: number; variants: { width: number; blob: Blob }[] }> {
  if (!/^image\/(jpeg|png|webp)$/.test(file.type)) throw new Error(`${file.name}: formato não aceito (use JPG, PNG ou WebP)`);
  const bmp = await createImageBitmap(file, { imageOrientation: "from-image" });
  try {
    const scale = Math.min(1, MAX_SIDE / Math.max(bmp.width, bmp.height));
    const width = Math.round(bmp.width * scale);
    const height = Math.round(bmp.height * scale);
    const blob = await encode(bmp, width, height);
    const variants = [];
    for (const w of VARIANT_WIDTHS.filter((w) => w < width)) variants.push({ width: w, blob: await encode(bmp, w, Math.round((height * w) / width)) });
    return { blob, width, height, variants };
  } finally {
    bmp.close();
  }
}

/** Envia a foto e as versões menores (<caminho>-<largura>.jpg) e cadastra em media_assets. */
export async function uploadPhoto(file: File, folder: string, meta: Record<string, unknown>): Promise<{ id: string; path: string }> {
  const { blob, width, height, variants } = await toWebJpeg(file);
  const base = `${folder}/${crypto.randomUUID()}`;
  const paths = [`${base}.jpg`, ...variants.map((v) => `${base}-${v.width}.jpg`)];
  const files = [blob, ...variants.map((v) => v.blob)];
  const done: string[] = [];
  try {
    for (const [i, p] of paths.entries()) {
      const up = await supabase!.storage.from(BUCKET).upload(p, files[i], { contentType: "image/jpeg", cacheControl: "31536000" });
      if (up.error) throw new Error(up.error.message);
      done.push(p);
    }
    const m = await supabase!.from("media_assets").insert({ kind: "photo", storage_path: paths[0], width, height, variants: variants.map((v) => v.width), ...meta }).select("id").single();
    if (m.error) throw new Error(m.error.message);
    return { id: (m.data as { id: string }).id, path: paths[0] };
  } catch (e) {
    if (done.length) await supabase!.storage.from(BUCKET).remove(done);
    throw e;
  }
}

/** Caminhos de todas as versões de uma foto (para apagar do Storage). */
export const allPaths = (path: string, variants: number[] = []) => [path, ...variants.map((w) => path.replace(/\.jpg$/, `-${w}.jpg`))];
