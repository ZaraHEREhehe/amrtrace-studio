"""FastAPI application for AMRTrace Studio."""

from __future__ import annotations

from fastapi import FastAPI

from .alerts import router as alerts_router
from .auth import router as auth_router
from .cases import router as cases_router
from .changes import router as changes_router
from .copilot import router as copilot_router
from .dossier import router as dossier_router
from .drafts import router as drafts_router
from .releases import router as releases_router
from .review_queue import router as review_queue_router
from .runs import router as runs_router
from .replay import recover_interrupted_jobs, router as replay_router
from .summary import router as summary_router
from .transitions import router as transitions_router
from .errors import register_error_handlers


def create_app() -> FastAPI:
    app = FastAPI(
        title="AMRTrace Studio API",
        version="0.1.0",
    )

    register_error_handlers(app)
    app.include_router(alerts_router)
    app.include_router(auth_router)
    app.include_router(cases_router)
    app.include_router(changes_router)
    app.include_router(copilot_router)
    app.include_router(dossier_router)
    app.include_router(drafts_router)
    app.include_router(releases_router)
    app.include_router(transitions_router)
    app.include_router(review_queue_router)
    app.include_router(runs_router)
    app.include_router(replay_router)
    app.include_router(summary_router)

    @app.get("/health")
    def health() -> dict[str, str]:
        # PROJECT_PLAN.md defines this endpoint as liveness, not DB readiness.
        return {"service": "api", "status": "ok"}

    return app


app = create_app()


@app.on_event("startup")
def _recover_replay_jobs() -> None:
    recover_interrupted_jobs()
