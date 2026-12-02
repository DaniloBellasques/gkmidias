"""Gera as versões responsivas das fotos do site (apps/site/public/fotos).

Uso:  python3 apps/site/scripts/fotos.py            (precisa só do Pillow >= 11, com AVIF)
      python3 apps/site/scripts/fotos.py --importar CAMINHO.jpg nome-da-foto

Para cada foto em public/fotos (jpg/png):
  * remove todos os metadados (EXIF, GPS, câmera) e converte para sRGB;
  * gera public/fotos/r/<nome>-<largura>.avif e .webp nas larguras 640, 960, 1280, 1920 e 2560,
    só até a largura original: nenhuma foto é ampliada;
  * grava src/lib/fotos-variants.json, que o site usa para montar o srcset.
Nada de filtros: só redimensionamento (Lanczos) e compressão.

--importar copia uma foto nova (por exemplo, um JPEG revelado do RAW) para public/fotos com no
máximo 2560 px no lado maior, já sem metadados.
"""
import json
import sys
from pathlib import Path

from PIL import Image, ImageOps

ROOT = Path(__file__).resolve().parent.parent
FOTOS = ROOT / "public" / "fotos"
OUT = FOTOS / "r"
MANIFEST = ROOT / "src" / "lib" / "fotos-variants.json"
WIDTHS = [640, 960, 1280, 1920, 2560]
MAX_MASTER = 2560


def clean(im: Image.Image) -> Image.Image:
    im = ImageOps.exif_transpose(im)  # aplica a rotação do EXIF antes de descartá-lo
    if im.mode not in ("RGB", "L"):
        im = im.convert("RGB")
    out = Image.new(im.mode, im.size)
    out.paste(im)  # cópia sem nenhum metadado
    return out


def importar(src: str, name: str) -> None:
    im = clean(Image.open(src))
    im.thumbnail((MAX_MASTER, MAX_MASTER), Image.Resampling.LANCZOS)
    dest = FOTOS / f"{name}.jpg"
    im.convert("RGB").save(dest, quality=90, optimize=True, progressive=True)
    print(f"importada: {dest.name} {im.size[0]}x{im.size[1]}")


def build() -> None:
    OUT.mkdir(exist_ok=True)
    for old in OUT.iterdir():  # versões de fotos removidas não ficam para trás
        old.unlink()
    manifest: dict[str, dict] = {}
    for f in sorted(FOTOS.iterdir()):
        if f.suffix.lower() not in (".jpg", ".jpeg", ".png"):
            continue
        im = clean(Image.open(f))
        w, h = im.size
        widths = [x for x in WIDTHS if x < w] + [min(w, WIDTHS[-1])]
        widths = sorted(set(widths))
        for x in widths:
            y = round(h * x / w)
            r = im.resize((x, y), Image.Resampling.LANCZOS) if x != w else im
            rgb = r.convert("RGB")
            rgb.save(OUT / f"{f.stem}-{x}.avif", quality=62, speed=4)
            rgb.save(OUT / f"{f.stem}-{x}.webp", quality=82, method=6)
        manifest[f"/fotos/{f.name}"] = {"width": w, "height": h, "widths": widths, "base": f"/fotos/r/{f.stem}"}
        small = " (BAIXA RESOLUÇÃO: substituir pelo original)" if w < 1280 else ""
        print(f"{f.name}: {w}x{h} -> {widths}{small}")
    MANIFEST.write_text(json.dumps(manifest, ensure_ascii=False, indent=1) + "\n", encoding="utf-8")


if __name__ == "__main__":
    if len(sys.argv) == 4 and sys.argv[1] == "--importar":
        importar(sys.argv[2], sys.argv[3])
    else:
        build()
