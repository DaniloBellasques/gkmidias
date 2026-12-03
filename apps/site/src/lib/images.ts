import variants from "./fotos-variants.json";
import { mediaUrl, type MediaAsset } from "./api";

type Local = { width: number; height: number; widths: number[]; base: string };
const LOCAL = variants as Record<string, Local>;

export interface Sources {
  src: string;
  avif?: string;
  webp?: string;
  jpg?: string;
  width?: number;
  height?: number;
}

/**
 * Versões responsivas de uma foto:
 *  - fotos da pasta /fotos: AVIF e WebP geradas por scripts/fotos.py (640/1280/1920/2560, sem ampliar);
 *  - fotos enviadas pelo GK Studio: JPEG nas larguras gravadas em media.variants (<caminho>-<largura>.jpg)
 *    e, quando media.webp, WebP nas mesmas larguras e na original (<caminho>-<largura>.webp).
 */
export function imageSources(media: MediaAsset): Sources {
  const local = LOCAL[media.storage_path];
  if (local) {
    const set = (ext: string) => local.widths.map((w) => `${local.base}-${w}.${ext} ${w}w`).join(", ");
    return { src: mediaUrl(media.storage_path)!, avif: set("avif"), webp: set("webp"), width: local.width, height: local.height };
  }
  const src = mediaUrl(media.storage_path)!;
  const v = media.variants ?? [];
  if (v.length && media.width && /\.jpe?g$/i.test(media.storage_path)) {
    const stem = media.storage_path.replace(/\.jpe?g$/i, "");
    const sizes = v.filter((w) => w < media.width!);
    const jpg = [...sizes.map((w) => `${mediaUrl(`${stem}-${w}.jpg`)} ${w}w`), `${src} ${media.width}w`].join(", ");
    // WebP gerado pelo Studio quando o navegador de quem enviou sabe criar (mesmas larguras + a original)
    const webp = media.webp ? [...sizes, media.width].map((w) => `${mediaUrl(`${stem}-${w}.webp`)} ${w}w`).join(", ") : undefined;
    return { src, jpg, webp, width: media.width ?? undefined, height: media.height ?? undefined };
  }
  return { src, width: media.width ?? undefined, height: media.height ?? undefined };
}
