"""Programación interna de trabajos; se activa solo por configuración."""

from __future__ import annotations

from apscheduler.schedulers.background import BackgroundScheduler

from app.config import obtener_settings
from app.jobs.operativos import conciliacion, limpiar_sesiones, snapshot_tasa

_scheduler: BackgroundScheduler | None = None


def iniciar() -> BackgroundScheduler | None:
    global _scheduler
    settings = obtener_settings()
    from app.demo import _demo_activada

    demo = _demo_activada()
    if not (settings.jobs_habilitados or demo) or _scheduler is not None:
        return _scheduler
    scheduler = BackgroundScheduler(timezone=settings.zona_horaria)
    if demo:
        # La demo se reconstruye cada madrugada si la app está despierta. Si está
        # dormida (plan gratis), lo hace `preparar-demo` en el próximo arranque.
        from app.demo import reiniciar_si_toca

        scheduler.add_job(
            reiniciar_si_toca,
            "cron",
            hour=4,
            minute=0,
            id="reiniciar_demo",
            replace_existing=True,
            max_instances=1,
            coalesce=True,
            misfire_grace_time=3600,
        )
    if settings.jobs_habilitados:
        _programar_operativos(scheduler)
    scheduler.start()
    _scheduler = scheduler
    return scheduler


def _programar_operativos(scheduler: BackgroundScheduler) -> None:
    scheduler.add_job(
        snapshot_tasa,
        "cron",
        hour=9,
        minute=10,
        id="snapshot_tasa",
        replace_existing=True,
        max_instances=1,
        coalesce=True,
    )
    scheduler.add_job(
        conciliacion,
        "cron",
        hour=2,
        minute=15,
        id="conciliacion",
        replace_existing=True,
        max_instances=1,
        coalesce=True,
    )
    scheduler.add_job(
        limpiar_sesiones,
        "cron",
        day_of_week="sun",
        hour=3,
        minute=0,
        id="limpiar_sesiones",
        replace_existing=True,
        max_instances=1,
        coalesce=True,
    )


def detener() -> None:
    global _scheduler
    if _scheduler is not None:
        _scheduler.shutdown(wait=False)
        _scheduler = None
