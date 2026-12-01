"""Genera los PNG de la marca Zafiro Shop a partir de la geometría de la gema.

    python scripts/generar_marca.py

La fuente de verdad es la gema en SVG (frontend/src/components/marca.tsx). Los PNG
existen solo donde un SVG no sirve: el ícono de iPhone y los PDF (recibos y manual),
que fpdf2 no sabe dibujar desde un SVG con máscara.
"""

from __future__ import annotations

from pathlib import Path

from PIL import Image, ImageDraw

RAIZ = Path(__file__).resolve().parent.parent
DESTINO = RAIZ / "frontend" / "public" / "brand"
ICONO_APP = RAIZ / "frontend" / "src" / "app" / "apple-icon.png"

ESMERALDA_NOCHE = (7, 61, 50, 255)
CHAMPAN = {
    "corona": (220, 198, 160, 255),
    "corona_lado": (208, 184, 139, 255),
    "pabellon": (184, 155, 106, 255),
    "pabellon_centro": (166, 135, 86, 255),
}
CARAS = (
    ("corona_lado", ((27, 6), (6, 30), (38, 30))),
    ("corona", ((27, 6), (73, 6), (62, 30), (38, 30))),
    ("corona_lado", ((73, 6), (94, 30), (62, 30))),
    ("pabellon", ((6, 30), (38, 30), (50, 76))),
    ("pabellon_centro", ((38, 30), (62, 30), (50, 76))),
    ("pabellon", ((62, 30), (94, 30), (50, 76))),
)
FILETES = (((6, 30), (94, 30)), ((27, 6), (38, 30), (50, 76)), ((73, 6), (62, 30), (50, 76)))
SUPERMUESTREO = 4


def gema(ancho: int, fondo: tuple[int, int, int, int] | None) -> Image.Image:
    """La gema en un lienzo de `ancho` px, centrada, sobre `fondo` o transparente."""
    lado = ancho * SUPERMUESTREO
    escala = lado * 0.62 / 100
    dx, dy = (lado - 100 * escala) / 2, (lado - 80 * escala) / 2 + lado * 0.02
    caras = Image.new("RGBA", (lado, lado), (0, 0, 0, 0))
    dibujo = ImageDraw.Draw(caras)
    for color, puntos in CARAS:
        dibujo.polygon([(dx + x * escala, dy + y * escala) for x, y in puntos], fill=CHAMPAN[color])
    # Los filetes se recortan del alfa, igual que la máscara del SVG.
    mascara = Image.new("L", (lado, lado), 255)
    trazo = ImageDraw.Draw(mascara)
    for linea in FILETES:
        trazo.line([(dx + x * escala, dy + y * escala) for x, y in linea], fill=0,
                   width=max(1, round(2.4 * escala)), joint="curve")
    alfa = Image.composite(caras.getchannel("A"), Image.new("L", (lado, lado), 0), mascara)
    caras.putalpha(alfa)
    base = Image.new("RGBA", (lado, lado), fondo or (0, 0, 0, 0))
    base.alpha_composite(caras)
    return base.resize((ancho, ancho), Image.LANCZOS)


def main() -> None:
    DESTINO.mkdir(parents=True, exist_ok=True)
    gema(512, None).save(DESTINO / "zafiro-gema.png")
    gema(512, ESMERALDA_NOCHE).save(DESTINO / "zafiro-icono.png")
    gema(180, ESMERALDA_NOCHE).convert("RGB").save(ICONO_APP)
    for ruta in (DESTINO / "zafiro-gema.png", DESTINO / "zafiro-icono.png", ICONO_APP):
        print(f"  generado: {ruta.relative_to(RAIZ)}")


if __name__ == "__main__":
    main()
