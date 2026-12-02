/**
 * Gera a versão web de uma foto no próprio navegador: no máximo 2400 px no lado maior, JPEG 85%,
 * orientação corrigida pelo EXIF e metadados (GPS, câmera) descartados. O original nunca é enviado.
 */
export const MAX_SIDE = 2400;

export async function toWebJpeg(file: File): Promise<{ blob: Blob; width: number; height: number }> {
  if (!/^image\/(jpeg|png|webp)$/.test(file.type)) throw new Error(`${file.name}: formato não aceito (use JPG, PNG ou WebP)`);
  const bmp = await createImageBitmap(file, { imageOrientation: "from-image" });
  const scale = Math.min(1, MAX_SIDE / Math.max(bmp.width, bmp.height));
  const width = Math.round(bmp.width * scale);
  const height = Math.round(bmp.height * scale);
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("Navegador sem suporte a canvas");
  ctx.imageSmoothingQuality = "high";
  ctx.drawImage(bmp, 0, 0, width, height);
  bmp.close();
  const blob = await new Promise<Blob | null>((res) => canvas.toBlob(res, "image/jpeg", 0.85));
  if (!blob) throw new Error(`${file.name}: não foi possível converter`);
  return { blob, width, height };
}
