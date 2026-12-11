"""Genera las imágenes de los dispositivos del módulo «Directorio empresarial»
de la portada a partir de un original (PNG o WebP, idealmente con fondo
transparente) y comprueba que cada archivo pese menos de 100 KB.

Uso:
    python3 scripts/build-directorio-images.py ORIGINAL es|en

    es → assets/directorio/miniweb-dispositivos-{560,878}.webp     (portada /)
    en → assets/directorio/miniweb-dispositivos-en-{560,878}.webp  (portada /en/,
         con «Your Business» en lugar de «Tu Negocio»)

El original debe tener la proporción 878 × 381 (≈ 2,30:1) y al menos 878 px de
ancho; el HTML reserva esas dimensiones. Sin textos comerciales, precios ni
botones dentro de la imagen.
"""
import os
import sys

from PIL import Image

ANCHOS = (560, 878)
PROPORCION = 878 / 381
LIMITE = 100 * 1024


def main():
    if len(sys.argv) != 3 or sys.argv[2] not in ("es", "en"):
        sys.exit(__doc__)
    origen, idioma = sys.argv[1], sys.argv[2]
    im = Image.open(origen).convert("RGBA")
    if im.width < max(ANCHOS):
        sys.exit(f"El original mide {im.width} px de ancho; hacen falta al menos {max(ANCHOS)}.")
    if abs(im.width / im.height - PROPORCION) > 0.02:
        sys.exit(f"Proporción {im.width}×{im.height}: debe ser 878×381 (≈ {PROPORCION:.2f}:1).")
    raiz = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "assets", "directorio")
    sufijo = "-en" if idioma == "en" else ""
    for ancho in ANCHOS:
        alto = round(ancho / PROPORCION)
        destino = os.path.join(raiz, f"miniweb-dispositivos{sufijo}-{ancho}.webp")
        calidad = 82
        while True:
            im.resize((ancho, alto), Image.LANCZOS).save(destino, "WEBP", quality=calidad, method=6)
            peso = os.path.getsize(destino)
            if peso < LIMITE or calidad <= 50:
                break
            calidad -= 6
        if peso >= LIMITE:
            sys.exit(f"{destino}: {peso} bytes; supera 100 KB incluso con calidad {calidad}.")
        print(f"{os.path.relpath(destino)}: {ancho}×{alto}, {peso} bytes (calidad {calidad})")


if __name__ == "__main__":
    main()
