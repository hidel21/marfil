"""Cómo se compara un código leído con los que ya están guardados.

Una lectora no siempre entrega lo mismo para la misma etiqueta: un UPC-A de 12 dígitos
sale como EAN-13 con un `0` delante según el equipo, las lectoras USB agregan un salto
de línea o un tabulador, y algunas cámaras leen el UPC-E comprimido de 8 dígitos. Si se
comparara el texto tal cual, la misma lata sería dos productos.

La regla, sin magia:

- **EAN-8, UPC-A, EAN-13 y GTIN-14 con dígito de control válido** se guardan como
  GTIN-14: ceros a la izquierda hasta 14 dígitos. Es la forma que define GS1 para que
  los cuatro formatos sean comparables. Solo se rellena: nunca se quitan ceros, porque
  `00012345` y `12345` pueden ser códigos internos distintos.
- **UPC-E** (8 dígitos que la lectora declara `upc_e`) se expande a su UPC-A antes.
- **Todo lo demás** (QR, Code 128, códigos internos, numéricos sin dígito válido) se
  guarda tal cual, solo sin caracteres de control ni espacios en los bordes. Mayúsculas
  y espacios internos se respetan: en un QR pueden ser parte del dato.
"""

from __future__ import annotations

import re
from dataclasses import dataclass

LARGO_MAXIMO = 256
_CONTROL = re.compile(r"[\x00-\x1f\x7f]")
_LARGOS_GTIN = {8, 12, 13, 14}


@dataclass(frozen=True)
class Codigo:
    #: Lo que se guarda como `codigo_leido`: lo leído, limpio de bordes.
    leido: str
    #: La clave de comparación (`codigo_canonico`).
    canonico: str
    #: Si es un GTIN (EAN/UPC) válido: la interfaz lo muestra distinto.
    es_gtin: bool


def digito_control_valido(digitos: str) -> bool:
    """Módulo 10 de GS1: pesos 3 y 1 alternados desde la derecha, sin contar el dígito."""
    if not digitos.isdigit() or len(digitos) < 2:
        return False
    cuerpo, control = digitos[:-1], int(digitos[-1])
    suma = sum(int(d) * (3 if i % 2 == 0 else 1) for i, d in enumerate(reversed(cuerpo)))
    return (10 - suma % 10) % 10 == control


def expandir_upc_e(codigo: str) -> str | None:
    """UPC-E de 8 dígitos (sistema 0 o 1) a su UPC-A de 12. None si no es válido."""
    if len(codigo) != 8 or not codigo.isdigit() or codigo[0] not in "01":
        return None
    sistema, d, control = codigo[0], codigo[1:7], codigo[7]
    ultimo = d[5]
    if ultimo in "012":
        fabricante, producto = d[0:2] + ultimo + "00", "00" + d[2:5]
    elif ultimo == "3":
        fabricante, producto = d[0:3] + "00", "000" + d[3:5]
    elif ultimo == "4":
        fabricante, producto = d[0:4] + "0", "0000" + d[4]
    else:
        fabricante, producto = d[0:5], "0000" + ultimo
    upc_a = sistema + fabricante + producto + control
    return upc_a if digito_control_valido(upc_a) else None


def canonizar(texto: str, simbologia: str | None = None) -> Codigo:
    """Normaliza un código leído. Lanza ValueError si queda vacío o es demasiado largo."""
    leido = _CONTROL.sub("", texto or "").strip()
    if not leido:
        raise ValueError("El código está vacío.")
    if len(leido) > LARGO_MAXIMO:
        raise ValueError(f"El código tiene más de {LARGO_MAXIMO} caracteres.")

    numero = leido
    if (simbologia or "").lower() == "upc_e":
        numero = expandir_upc_e(leido) or leido
    if numero.isdigit() and len(numero) in _LARGOS_GTIN and digito_control_valido(numero):
        return Codigo(leido=leido, canonico=numero.zfill(14), es_gtin=True)
    return Codigo(leido=leido, canonico=leido, es_gtin=False)
