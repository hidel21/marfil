"""Esquemas de autenticacion."""

from __future__ import annotations

from pydantic import BaseModel, Field

from app.schemas.comun import Esquema


class LoginEntrada(BaseModel):
    """El email es una clave de busqueda, no un dato a validar.

    Deliberadamente `str` y no `EmailStr`: el validador de Pydantic rechaza los TLD
    reservados (.local, .test), y los tres socios se siembran con
    `gregory@marfil.local` porque no conocemos sus direcciones reales. Con `EmailStr`
    aca, **dos de los tres administradores no podrian entrar nunca**.

    Validar el formato al entrar tampoco aporta: un email mal escrito simplemente no
    coincide con ninguno, que es la misma respuesta. La validacion va donde se crea
    un usuario.
    """

    email: str = Field(min_length=3, max_length=254)
    password: str = Field(min_length=1)


class SesionSalida(Esquema):
    access_token: str
    token_tipo: str = "bearer"
    expira_en_segundos: int
    usuario_id: int
    nombre: str
    rol: str
    debe_cambiar_password: bool


class DemoSalida(Esquema):
    disponible: bool
    tipos_negocio: list[str] = []
    paises: list[str] = []


class DemoEntrada(BaseModel):
    """Para entrar a la demo: la ficha de una visita anterior, o el registro.

    `sitio_web` es una trampa para bots: el formulario lo esconde, una persona nunca lo
    llena. Si llega con algo, se responde como si nada y no se abre la demo.
    """

    ficha: str | None = Field(default=None, max_length=100)
    nombre: str | None = Field(default=None, max_length=200)
    correo: str | None = Field(default=None, max_length=254)
    whatsapp: str | None = Field(default=None, max_length=40)
    negocio: str | None = Field(default=None, max_length=200)
    tipo_negocio: str | None = Field(default=None, max_length=60)
    pais: str | None = Field(default=None, max_length=40)
    acepta_contacto: bool = False
    origen: str | None = Field(default=None, max_length=200)
    sitio_web: str | None = Field(default=None, max_length=200)


class DemoSesionSalida(SesionSalida):
    #: Con esto el navegador vuelve a entrar sin el formulario.
    ficha: str | None = None


class YoSalida(Esquema):
    id: int
    nombre: str
    email: str
    rol: str
    cliente_id: int | None
    debe_cambiar_password: bool
    ve_costos: bool
    #: La interfaz oculta lo que la cuenta demo no puede usar (el backend igual lo niega).
    es_demo: bool = False


class CambiarPasswordEntrada(BaseModel):
    password_actual: str = Field(default="")
    password_nueva: str = Field(min_length=8)
