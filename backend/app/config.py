"""Configuración del backend.

`DATABASE_URL` sale de la variable de entorno o de `.env`, y de nada más: en la rama de
Zafiro Shop se quitó el respaldo en `.streamlit/secrets.toml` de Marfil. El esquema
`postgresql+psycopg2://` se normaliza a `+psycopg` porque el backend usa psycopg 3.
"""

from __future__ import annotations

import secrets
from functools import lru_cache
from pathlib import Path

from pydantic import Field, field_validator
from pydantic_settings import BaseSettings, SettingsConfigDict

RAIZ_PROYECTO = Path(__file__).resolve().parents[2]
class Settings(BaseSettings):
    model_config = SettingsConfigDict(
        env_file=str(RAIZ_PROYECTO / ".env"),
        env_file_encoding="utf-8",
        extra="ignore",
    )

    entorno: str = Field(default="desarrollo")
    database_url: str = Field(default="")

    #: En desarrollo se genera uno al azar por proceso: sin secreto compartido, los
    #: tokens no sobreviven un reinicio, que en local es lo correcto. En produccion
    #: `validar_produccion()` exige que este definido y sea largo.
    jwt_secret: str = Field(default_factory=lambda: secrets.token_urlsafe(48))
    jwt_algoritmo: str = Field(default="HS256")
    access_token_minutos: int = Field(default=30)
    refresh_token_dias: int = Field(default=30)

    cors_origenes: str = Field(default="http://localhost:3000")
    zona_horaria: str = Field(default="America/Caracas")

    #: Los jobs corren dentro del proceso cuando el hosting mantiene una instancia
    #: viva. En plataformas que duermen, el mismo trabajo se dispara por el endpoint
    #: protegido desde un cron externo.
    jobs_habilitados: bool = Field(default=False)
    #: Que la app ponga al dia las tasas por su cuenta cuando las necesita, sin
    #: depender del cron. Apagado en los tests, que no salen a internet.
    tasas_automaticas: bool = Field(default=True)
    job_secret: str = Field(default="")
    # `tasa_api_url` vivia aca cuando la captura era una sola URL. Ahora son cinco
    # series de dos proveedores y cada una tiene su ruta; las rutas viven en
    # `app/integrations/tasas/`. Un ajuste que ya nadie lee es una trampa: quien lo
    # cambiara esperando mover la fuente no cambiaria nada.
    frontend_dir: str = Field(default="")

    # Interruptor de emergencia del plan (fase 4): deja la API sin escrituras.
    solo_lectura: bool = Field(default=False)

    @field_validator("database_url", mode="after")
    @classmethod
    def _resolver_url(cls, valor: str) -> str:
        # Sin respaldo en .streamlit/secrets.toml: en esta máquina ese archivo apunta a
        # las bases de Marfil, y una migración sin DATABASE_URL caería en la empresa
        # equivocada. Zafiro solo lee la variable de entorno o backend/.env.
        url = valor
        if url.startswith("postgresql+psycopg2://"):
            url = url.replace("postgresql+psycopg2://", "postgresql+psycopg://", 1)
        elif url.startswith("postgresql://"):
            url = url.replace("postgresql://", "postgresql+psycopg://", 1)
        return url

    @property
    def lista_cors(self) -> list[str]:
        return [o.strip() for o in self.cors_origenes.split(",") if o.strip()]

    @property
    def es_produccion(self) -> bool:
        return self.entorno.lower() in {"produccion", "production", "prod"}

    def validar_produccion(self) -> None:
        """Se llama al arrancar la app. Falla temprano y ruidoso, no en el primer login."""
        if not self.es_produccion:
            return
        problemas = []
        if len(self.jwt_secret.encode()) < 32:
            problemas.append(
                "JWT_SECRET tiene menos de 32 bytes: HMAC-SHA256 necesita al menos eso "
                '(RFC 7518 §3.2). Genera uno con `python -c "import secrets;'
                'print(secrets.token_urlsafe(48))"`.'
            )
        if not self.database_url:
            problemas.append("Falta DATABASE_URL.")
        if "localhost" in self.cors_origenes:
            problemas.append(
                f"CORS_ORIGENES apunta a localhost en produccion: {self.cors_origenes!r}"
            )
        if self.jobs_habilitados and len(self.job_secret) < 24:
            problemas.append(
                "JOB_SECRET necesita al menos 24 caracteres cuando JOBS_HABILITADOS=true."
            )
        if problemas:
            raise RuntimeError(
                "Configuracion invalida para produccion:\n  - " + "\n  - ".join(problemas)
            )

    def exigir_database_url(self) -> str:
        if not self.database_url:
            raise RuntimeError(
                "Falta DATABASE_URL. Defínela como variable de entorno o en .env."
            )
        return self.database_url


@lru_cache(maxsize=1)
def obtener_settings() -> Settings:
    return Settings()
