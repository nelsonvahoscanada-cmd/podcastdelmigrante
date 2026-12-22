"""
scripts/build-feria-social-image.py — Imagen para compartir de la Gran Feria
Empresarial Latina (1200×630, JPEG) y versiones web del logotipo oficial.

Fuente única: el logotipo oficial aprobado por la dirección
(assets/originals/feria-empresarial/logo-oficial-gran-feria-empresarial-latina.png,
1536×1024; assets/originals no se publica). No se redibuja ni se altera:
  - versiones web: el mismo arte redimensionado (AVIF, WebP y JPEG de respaldo);
  - imagen social: el logotipo completo, centrado sobre negro (su mismo fondo),
    con un fundido de 60 px en los bordes laterales para que no se note el
    corte entre el arte y el relleno.

    python3 scripts/build-feria-social-image.py
"""
from pathlib import Path
from PIL import Image

ROOT = Path(__file__).resolve().parent.parent
SRC = ROOT / "assets/originals/feria-empresarial/logo-oficial-gran-feria-empresarial-latina.png"
OUT = ROOT / "assets/feria-empresarial"


def main():
    logo = Image.open(SRC).convert("RGB")
    assert logo.size == (1536, 1024), logo.size
    OUT.mkdir(parents=True, exist_ok=True)

    for w in (768, 1152, 1536):
        img = logo if w == 1536 else logo.resize((w, w * 2 // 3), Image.LANCZOS)
        img.save(OUT / f"logo-gran-feria-{w}.webp", "WEBP", quality=86, method=6)
        img.save(OUT / f"logo-gran-feria-{w}.avif", "AVIF", quality=70)
    logo.resize((1152, 768), Image.LANCZOS).save(OUT / "logo-gran-feria-1152.jpg", "JPEG", quality=86, optimize=True, progressive=True)

    W, H, FADE = 1200, 630, 60
    art = logo.resize((945, 630), Image.LANCZOS)
    mask = Image.new("L", art.size, 255)
    for x in range(FADE):
        a = round(255 * x / FADE)
        for xx in (x, art.width - 1 - x):
            mask.paste(a, (xx, 0, xx + 1, art.height))
    canvas = Image.new("RGB", (W, H), (1, 2, 1))
    canvas.paste(art, ((W - art.width) // 2, 0), mask)
    canvas.save(OUT / "social-feria-empresarial.jpg", "JPEG", quality=88, optimize=True, progressive=True)
    print("Imágenes generadas en", OUT)


if __name__ == "__main__":
    main()
