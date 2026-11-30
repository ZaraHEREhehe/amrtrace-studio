"""List published releases for the Exports page, and rank what a release changed for review (A-14)."""

from fastapi import APIRouter, Depends, Query
from psycopg.rows import dict_row
from pydantic import BaseModel
import psycopg

from amrtrace.ledger.errors import ReleaseNotFound
from amrtrace.ledger.publication import verification_label
from amrtrace.ledger.releases import get_release, list_releases
from amrtrace.triage import rank_release

from .db import get_connection
from .errors import ApiError
from .release_identity import (
    ComparisonIdentityMismatch,
    validate_persisted_comparison,
)
from .schemas import ReleaseTriageView, TriagedStateView
from .summary import STATE_CHANGED

router = APIRouter(tags=["releases"])


class PublishedRelease(BaseModel):
    release_id: str
    release_seq: int
    # I-27: SELECTIVE or EXHAUSTIVE for a change release published at a recorded level, else None
    verification_level: str | None = None
    verification_label: str = ""
    # the change that made the release, and how many states it wrote and changed (None for a release with no states)
    change_id: str | None = None
    states_written: int | None = None
    states_changed: int | None = None


# how many states each release wrote, and how many of those changed, in one pass over the states
def release_state_counts(conn: psycopg.Connection) -> dict[str, tuple[int, int]]:
    with conn.cursor(row_factory=dict_row) as cur:
        cur.execute(
            """
            SELECT release_id,
                   count(*) AS written,
                   count(*) FILTER (WHERE verification_status = %s) AS changed
            FROM case_state
            GROUP BY release_id
            """,
            (STATE_CHANGED,),
        )
        return {row["release_id"]: (row["written"], row["changed"]) for row in cur.fetchall()}


@router.get("/releases", response_model=list[PublishedRelease])
def published_releases(
    conn: psycopg.Connection = Depends(get_connection),
) -> list[PublishedRelease]:
    counts = release_state_counts(conn)
    return [
        PublishedRelease(
            release_id=release.release_id,
            release_seq=release.release_seq,
            change_id=getattr(release, "triggered_by_change_id", None),
            states_written=counts.get(release.release_id, (None, None))[0],
            states_changed=counts.get(release.release_id, (None, None))[1],
            verification_level=getattr(release, "verification_level", None),
            verification_label=verification_label(
                getattr(release, "triggered_by_change_id", None), release.status,
                getattr(release, "verification_level", None),
            ),
        )
        for release in list_releases(conn)
        if release.status == "PUBLISHED"
    ]


# every state the release wrote, most important first, so a reviewer can work down the list
@router.get("/releases/{release_id}/triage", response_model=ReleaseTriageView)
def release_triage(
    release_id: str,
    limit: int = Query(default=100, ge=1, le=500),
    offset: int = Query(default=0, ge=0),
    conn: psycopg.Connection = Depends(get_connection),
) -> ReleaseTriageView:
    try:
        page = rank_release(conn, release_id, limit=limit, offset=offset)
    except LookupError as exc:
        raise ApiError(404, "release_not_found", str(exc), {"release_id": release_id}) from exc
    return ReleaseTriageView(
        release_id=page.release_id,
        total=page.total,
        limit=limit,
        offset=offset,
        tier_counts=page.tier_counts,
        items=[
            TriagedStateView(
                case_id=s.case_id,
                state_id=s.state_id,
                release_id=s.release_id,
                state_code=s.state_code,
                previous_state_code=s.previous_state_code,
                labels_changed=s.labels_changed,
                triage_tier=s.triage.tier,
                triage_rank=s.triage.rank,
                triage_reason=s.triage.reason,
            )
            for s in page.items
        ],
    )


class ReleaseIdentityView(BaseModel):
    release_id: str
    release_seq: int
    status: str
    change_id: str | None = None
    report_id: int | None = None
    selective_run_id: str | None = None
    exhaustive_run_id: str | None = None
    comparison_passed: bool | None = None
    # I-27: how the release was verified when it was published, and its latest Admin audit
    verification_level: str | None = None
    verification_label: str = ""
    comparison_kind: str | None = None          # GATE (compared before publishing) or AUDIT (after), None if none
    audit_report_id: int | None = None
    audit_passed: bool | None = None


@router.get("/releases/{release_id}/identity", response_model=ReleaseIdentityView)
def published_release_identity(
    release_id: str,
    conn: psycopg.Connection = Depends(get_connection),
) -> ReleaseIdentityView:
    """Read-only comparison-to-release binding; never gates publication."""
    try:
        release = get_release(conn, release_id)
    except ReleaseNotFound as exc:
        raise ApiError(
            404, "release_not_found", str(exc), {"release_id": release_id},
        ) from exc
    if release.status != "PUBLISHED":
        raise ApiError(
            409,
            "release_not_published",
            "Only a published release has an export identity",
            {"release_id": release_id, "status": release.status},
        )

    with conn.cursor(row_factory=dict_row) as cur:
        cur.execute(
            """
            SELECT er.report_id, er.change_id, er.selective_run_id,
                   er.exhaustive_run_id, er.release_id, er.passed, er.report,
                   s.release_id AS selective_release_id,
                   s.change_id AS selective_change_id,
                   s.mode AS selective_mode,
                   s.status AS selective_status,
                   e.release_id AS exhaustive_release_id,
                   e.change_id AS exhaustive_change_id,
                   e.mode AS exhaustive_mode,
                   e.status AS exhaustive_status
            FROM equivalence_report er
            LEFT JOIN reeval_run s ON s.run_id = er.selective_run_id
            LEFT JOIN reeval_run e ON e.run_id = er.exhaustive_run_id
            WHERE er.release_id = %s
               OR (er.change_id = %s AND %s::text IS NOT NULL)
            -- Prefer this exact release if a legacy or malformed report with
            -- the same change ID also exists. We still consider a foreign report
            -- when no exact match exists, so it is reported as a mismatch.
            -- Migration 0007 allows only one completed exhaustive run per
            -- change; this ordering also protects against bad imported rows.
            ORDER BY CASE WHEN er.release_id = %s THEN 0 ELSE 1 END,
                     er.report_id DESC
            LIMIT 1
            """,
            (
                release_id,
                release.triggered_by_change_id,
                release.triggered_by_change_id,
                release_id,
            ),
        )
        stored = cur.fetchone()

    try:
        identity = validate_persisted_comparison(
            release_id, release.triggered_by_change_id, stored,
        )
    except ComparisonIdentityMismatch as exc:
        raise ApiError(
            409,
            "comparison_identity_mismatch",
            "Stored comparison does not match this release and its completed runs",
            {"release_id": release_id},
        ) from exc
    # I-27: the newest stored comparison of a published release is its audit when it was made after publishing
    level = getattr(release, "verification_level", None)
    kind = None
    if identity:
        kind = "AUDIT" if (stored.get("report") or {}).get("audit") is True else "GATE"
    return ReleaseIdentityView(
        release_id=release.release_id,
        release_seq=release.release_seq,
        status=release.status,
        change_id=release.triggered_by_change_id,
        verification_level=level,
        verification_label=verification_label(release.triggered_by_change_id, release.status, level),
        comparison_kind=kind,
        audit_report_id=identity["report_id"] if kind == "AUDIT" else None,
        audit_passed=identity["comparison_passed"] if kind == "AUDIT" else None,
        **(identity or {}),
    )

