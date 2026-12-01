"""Quién es la tienda: lo que la semilla crea y el arranque completa.

Vive en un solo lugar porque lo usan dos momentos distintos que tienen que coincidir:
la migración `0002` siembra la cuenta de la administradora con un correo provisional,
y `python -m app.cli inicializar-admin` la encuentra por ese correo en el primer
arranque y le pone el real (`ADMIN_EMAIL`). Si los dos leyeran constantes distintas,
la administradora no se activaría nunca.

El correo provisional usa `.example`, un dominio reservado (RFC 2606): no puede ser la
casilla de nadie, y aun así pasa la validación de correos de la API.
"""

from __future__ import annotations

NOMBRE_NEGOCIO = "Zafiro Shop"

#: La dueña. Es la única socia, y su cuenta es la única que crea la semilla.
SOCIA_FUNDADORA = "Ariana Valbuena"

#: Correo con el que nace la cuenta, bloqueada, hasta el primer arranque.
ADMIN_PROVISIONAL_EMAIL = "administradora@zafiro-shop.example"
