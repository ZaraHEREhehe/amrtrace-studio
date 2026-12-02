"""Replay-only orchestration over a server-provisioned baseline database.

The router is inert unless AMRTRACE_REPLAY_ENABLED is explicitly enabled.  A
session's database name is generated here and read back from the control ledger;
the browser never supplies a DSN, path, SQL fragment or database identifier.
"""
from __future__ import annotations

import hashlib
import json
import logging
import os
import re
import uuid
from datetime import datetime, timezone
from pathlib import Path

import psycopg
from fastapi import APIRouter, BackgroundTasks, Depends, Query, status
from psycopg import sql
from psycopg.conninfo import conninfo_to_dict, make_conninfo
from psycopg.rows import dict_row

import amrtrace.policies  # noqa: F401
from amrtrace.api.auth import Actor, bind_actor, require_admin
from amrtrace.api.db import database_conninfo, get_control_connection, get_control_write_connection
from amrtrace.api.errors import ApiError
from amrtrace.api.run_source import run_context
from amrtrace.changes.service import get_impact_set
from amrtrace.evaluator import evaluate
from amrtrace.interpretation.db import list_table_versions, store_table
from amrtrace.interpretation.loader import load_table
from amrtrace.ledger import PublicationRefused
from amrtrace.monitor.drafts import APPLIED, PENDING, apply_draft, get_draft, store_drafts
from amrtrace.monitor.source_check import check_standards
from amrtrace.monitor.sources import load_catalogue
from amrtrace.reeval import compare_with_exhaustive, gate_release, reevaluate

router = APIRouter(prefix="/replay", tags=["live replay"])
logger = logging.getLogger(__name__)
ROOT = Path(__file__).resolve().parents[3]
SCENARIO = {
    "label": "Historical VET01S introduction",
    "baseline_version": "CLSI_M100_ED32",
    "incoming_version": "CLSI_M100_ED32_VET01S_ED7",
    "incoming_sha256": "cc0c0d380e68ab91f20a2c90e136f54ec51adedd23db15055d469155dbc7effa",
    "baseline_release": os.environ.get("AMRTRACE_REPLAY_BASE_RELEASE", "R2"),
    "incoming_table": ROOT / "data" / "interpretation" / "clsi_m100_ed32_vet01s_ed7.yaml",
    "description": "A historical rule-table replay over the frozen NCBI V1 evidence cohort.",
}
_DB_NAME = re.compile(r"^amrtrace_rp_[a-f0-9]{32}$")


def _enabled() -> None:
    if os.environ.get("AMRTRACE_REPLAY_ENABLED", "false").lower() != "true":
        raise ApiError(404, "replay_unavailable", "Live replay is not enabled in this deployment")


def _ensure_control(conn) -> None:
    conn.execute("""
        CREATE TABLE IF NOT EXISTS replay_demo_session (
            session_id text PRIMARY KEY,
            domain_db text NOT NULL UNIQUE,
            created_by text NOT NULL,
            started_at timestamptz NOT NULL DEFAULT clock_timestamp(),
            updated_at timestamptz NOT NULL DEFAULT clock_timestamp(),
            status text NOT NULL DEFAULT 'READY',
            steps jsonb NOT NULL DEFAULT '{}'::jsonb,
            artifacts jsonb NOT NULL DEFAULT '{}'::jsonb,
            latest_operation jsonb
        )
    """)


def _provision_conninfo(dbname: str = "postgres") -> str:
    host = os.environ.get("AMRTRACE_REPLAY_PROVISION_HOST", os.environ.get("AMRTRACE_PG_HOST", "localhost"))
    port = os.environ.get("AMRTRACE_REPLAY_PROVISION_PORT", os.environ.get("AMRTRACE_PG_PORT", "5432"))
    user = os.environ.get("AMRTRACE_REPLAY_PROVISION_USER", "")
    password = os.environ.get("AMRTRACE_REPLAY_PROVISION_PASSWORD", "")
    if not user or not password:
        raise ApiError(503, "replay_provisioner_unavailable", "Replay database provisioning is not configured")
    return make_conninfo(host=host, port=port, user=user, password=password, dbname=dbname, connect_timeout=5)


def _domain_conninfo(dbname: str) -> str:
    base_db = os.environ.get("AMRTRACE_REPLAY_BASE_DB", "amrtrace_replay_baseline")
    if not _DB_NAME.fullmatch(dbname) and dbname != base_db:
        raise ApiError(500, "replay_session_invalid", "Replay session database identity is invalid")
    options = conninfo_to_dict(database_conninfo())
    options["dbname"] = dbname
    return make_conninfo(**options)


def _incoming_digest() -> str:
    try:
        digest = hashlib.sha256(SCENARIO["incoming_table"].read_bytes()).hexdigest()
        if digest != SCENARIO["incoming_sha256"]:
            raise ApiError(409, "replay_input_hash_mismatch", "Pinned incoming table does not match the replay scenario manifest")
        return digest
    except OSError as exc:
        raise ApiError(503, "replay_input_missing", "The pinned incoming interpretation table is unavailable") from exc


def _baseline_ready() -> tuple[bool, int, str | None]:
    base_db = os.environ.get("AMRTRACE_REPLAY_BASE_DB", "amrtrace_replay_baseline")
    try:
        with psycopg.connect(_domain_conninfo(base_db)) as conn:
            release = conn.execute(
                "SELECT status, version_vector FROM release WHERE release_id = %s",
                (SCENARIO["baseline_release"],),
            ).fetchone()
            if not release or release[0] != "PUBLISHED":
                return False, 0, "The prepared baseline release is not published."
            version = dict(release[1] or {}).get("interpretation_version")
            if version != SCENARIO["baseline_version"]:
                return False, 0, "The prepared baseline uses a different interpretation table."
            count = conn.execute(
                "SELECT count(*) FROM case_state WHERE release_id = %s",
                (SCENARIO["baseline_release"],),
            ).fetchone()[0]
            if count < 1:
                return False, 0, "The prepared baseline contains no case states."
            stamp = conn.execute(
                "SELECT case_count,interpretation_version,manifest_sha256 FROM replay_baseline_stamp"
            ).fetchone()
            if not stamp or stamp[0] != count or stamp[1] != version or not re.fullmatch(r"[a-f0-9]{64}", stamp[2] or ""):
                return False, count, "The prepared baseline provenance stamp is missing or inconsistent."
            if SCENARIO["incoming_version"] in list_table_versions(conn):
                return False, count, "The incoming rule table is already present in the baseline."
            return True, int(count), None
    except (psycopg.Error, OSError):
        return False, 0, "The prepared replay baseline database is unavailable."


def _baseline_evidence_preview() -> dict:
    base_db = os.environ.get("AMRTRACE_REPLAY_BASE_DB", "amrtrace_replay_baseline")
    try:
        with psycopg.connect(_domain_conninfo(base_db), row_factory=dict_row) as conn:
            case = conn.execute(
                'SELECT c.case_id,c.target_acc,c.antibiotic,s.state_code FROM "case" c '
                'JOIN case_state s ON s.case_id=c.case_id WHERE s.release_id=%s ORDER BY c.case_id LIMIT 1',
                (SCENARIO["baseline_release"],),
            ).fetchone()
            ast = conn.execute(
                "SELECT ast_evidence_id,phenotype,phenotype_normalized,mic,disk_diffusion,standard "
                "FROM ast_evidence ORDER BY ast_evidence_id LIMIT 1"
            ).fetchone()
            genotype = conn.execute(
                "SELECT genotype_evidence_id,element_symbol_raw,element_name_raw,refgene_db_version "
                "FROM genotype_evidence ORDER BY genotype_evidence_id LIMIT 1"
            ).fetchone()
            rule = conn.execute(
                "SELECT rule_key,standard,organism,antibiotic,method,host,categories FROM interpretation_rule "
                "WHERE interpretation_version=%s ORDER BY rule_key LIMIT 1", (SCENARIO["baseline_version"],)
            ).fetchone()
            counts = conn.execute(
                "SELECT (SELECT count(*) FROM isolate) AS isolates, "
                "(SELECT count(*) FROM ast_evidence) AS ast_evidence, "
                "(SELECT count(*) FROM genotype_evidence) AS genotype_evidence, "
                "(SELECT count(*) FROM mapping_rule) AS mapping_rules, "
                "(SELECT count(*) FROM \"case\") AS cases, "
                "(SELECT count(*) FROM case_state WHERE release_id=%s) AS baseline_states, "
                "(SELECT count(*) FROM dependency WHERE release_id=%s) AS dependencies, "
                "(SELECT count(*) FROM applicability WHERE release_id=%s) AS applicability",
                (SCENARIO["baseline_release"],) * 3,
            ).fetchone()
            stamp = conn.execute("SELECT ready_at,case_count,interpretation_version,manifest_sha256 FROM replay_baseline_stamp").fetchone()
            return {"case": case, "ast": ast, "genotype": genotype, "rule": rule,
                    "storage_counts": counts, "baseline_stamp": stamp}
    except (psycopg.Error, OSError):
        return {}


def _session(conn, session_id: str, *, lock: bool = False) -> dict:
    _ensure_control(conn)
    query = "SELECT session_id, domain_db, status, steps, artifacts, latest_operation, started_at FROM replay_demo_session WHERE session_id=%s"
    if lock:
        query += " FOR UPDATE"
    row = conn.execute(query, (session_id,)).fetchone()
    if row is None:
        raise ApiError(404, "replay_session_not_found", "Replay session was not found")
    return {"session_id": row[0], "domain_db": row[1], "status": row[2], "steps": dict(row[3] or {}),
            "artifacts": dict(row[4] or {}), "latest_operation": row[5], "started_at": row[6]}


def _view(session: dict) -> dict:
    a = session["artifacts"]
    selection = a.get("select", {}).get("selection", {})
    result = a.get("verify", {}).get("run", {})
    baseline_count = a.get("inputs", {}).get("case_count")
    return {
        "session_id": session["session_id"], "status": session["status"],
        "started_at": session["started_at"], "steps": session["steps"],
        "furthest_step": max((i for i, key in enumerate(("inputs", "detect", "select", "verify", "trace", "report"))
                              if session["steps"].get(key, {}).get("status") == "COMPLETE"), default=0),
        "artifacts": a, "latest_operation": session["latest_operation"],
        "summary": {
            "case_count": baseline_count,
            "selected_count": selection.get("selected_count"),
            "changed_count": result.get("changed_count"),
            "verification": result.get("verification", "Not run"),
        },
    }


def _save(conn, session_id: str, *, step: str | None = None, artifact: dict | None = None,
          status: str | None = None, operation: dict | None = None) -> None:
    current = _session(conn, session_id, lock=True)
    steps = current["steps"]
    artifacts = current["artifacts"]
    if step:
        steps[step] = {"status": "COMPLETE", "recorded_at": datetime.now(timezone.utc).isoformat(), "artifact": artifact or {}}
        artifacts[step] = artifact or {}
    conn.execute(
        "UPDATE replay_demo_session SET steps=%s::jsonb, artifacts=%s::jsonb, status=coalesce(%s,status), "
        "latest_operation=%s::jsonb, updated_at=clock_timestamp() WHERE session_id=%s",
        (json.dumps(steps), json.dumps(artifacts, default=str), status,
         json.dumps(operation, default=str) if operation is not None else None, session_id),
    )


def _open_domain(session: dict):
    return psycopg.connect(_domain_conninfo(session["domain_db"]))


def recover_interrupted_jobs() -> None:
    """A background operation cannot survive process restart; mark it interrupted without rerunning it."""
    if os.environ.get("AMRTRACE_REPLAY_ENABLED", "false").lower() != "true":
        return
    with psycopg.connect(database_conninfo()) as conn:
        _ensure_control(conn)
        conn.execute(
            "UPDATE replay_demo_session SET latest_operation=jsonb_set(latest_operation,'{status}','\"INTERRUPTED\"'::jsonb), "
            "updated_at=clock_timestamp() WHERE latest_operation->>'status'='RUNNING'"
        )


def _update_job(session_id: str, operation: dict, *, artifact: dict | None = None) -> None:
    with psycopg.connect(database_conninfo()) as conn:
        session = _session(conn, session_id, lock=True)
        steps, artifacts = session["steps"], session["artifacts"]
        if artifact is not None:
            saved = {"run": artifact}
            steps["verify"] = {"status": "COMPLETE", "recorded_at": datetime.now(timezone.utc).isoformat(), "artifact": saved}
            artifacts["verify"] = saved
        conn.execute(
            "UPDATE replay_demo_session SET steps=%s::jsonb, artifacts=%s::jsonb, latest_operation=%s::jsonb, "
            "status=%s, updated_at=clock_timestamp() WHERE session_id=%s",
            (json.dumps(steps, default=str), json.dumps(artifacts, default=str), json.dumps(operation, default=str),
             operation.get("status", "RUNNING"), session_id),
        )


def _run_replay_background(session_id: str, actor: Actor, release_id: str) -> None:
    operation = {"name": "run", "status": "RUNNING", "phase": "Preparing evaluation inputs",
                 "started_at": datetime.now(timezone.utc).isoformat(), "release_id": release_id}
    domain = None
    try:
        _update_job(session_id, operation)
        with psycopg.connect(database_conninfo()) as control:
            session = _session(control, session_id)
        change_id = session["artifacts"].get("select", {}).get("selection", {}).get("change_id")
        if not change_id:
            raise ValueError("approved change is missing")
        domain = _open_domain(session)
        bind_actor(domain, actor)
        context = run_context(domain, change_id)
        operation["phase"] = "Evaluating selected cases"
        _update_job(session_id, operation)
        selective = reevaluate(domain, change_id, release_id, context.version_vector, context.versions,
                               inputs_for=context.inputs_for, evaluate=evaluate, publish=False)
        domain.commit()  # keep the selective DRAFT if exhaustive verification later fails
        selective_row = domain.execute("SELECT status, reevaluated_count FROM reeval_run WHERE run_id=%s",
                                       (selective.run_id,)).fetchone()
        operation["phase"] = "Recomputing the full cohort"
        _update_job(session_id, operation)
        report = compare_with_exhaustive(domain, change_id, versions=context.versions,
                                         inputs_for=context.inputs_for, evaluate=evaluate, store=True)
        operation["phase"] = "Applying the exhaustive release gate"
        _update_job(session_id, operation)
        gate_release(domain, report)
        domain.commit()
        release = domain.execute("SELECT status FROM release WHERE release_id=%s", (report.release_id,)).fetchone()
        changed_count = domain.execute(
            "SELECT count(*) FROM case_state WHERE release_id=%s AND verification_status='STATE_CHANGED'",
            (report.release_id,),
        ).fetchone()[0]
        body = report.to_json()
        report_view = {"session_id": session_id, "started_at": session["started_at"],
                       "finished_at": datetime.now(timezone.utc).isoformat(),
                       "draft_id": session["artifacts"].get("detect", {}).get("draft", {}).get("draft_id"),
                       "change_id": change_id, "run_id": selective.run_id, "release_id": selective.release_id}
        result = {"run_id": selective.run_id, "release_id": selective.release_id,
                  "run_status": selective_row[0], "evaluated_count": selective_row[1],
                  "release_status": release[0] if release else "UNKNOWN",
                  "verification": "PASS" if report.passed else "FAIL",
                  "mismatches": body.get("axes", []), "missed_cases": body.get("missed", 0),
                  "changed_count": int(changed_count), "report": body, "report_summary": report_view}
        operation = {**operation, "status": "COMPLETE", "phase": "Complete",
                     "finished_at": datetime.now(timezone.utc).isoformat()}
        _update_job(session_id, operation, artifact=result)
    except Exception:
        logger.exception("Live replay evaluation failed for session %s", session_id)
        if domain is not None and not domain.closed:
            try:
                domain.commit()
            except Exception:
                pass
        operation = {**operation, "status": "FAILED", "phase": "Stopped",
                     "message": "Evaluation or exhaustive verification failed. The baseline remains unchanged.",
                     "finished_at": datetime.now(timezone.utc).isoformat()}
        try:
            _update_job(session_id, operation)
        except Exception:
            pass
    finally:
        if domain is not None:
            domain.close()


@router.get("/config")
def replay_config(conn=Depends(get_control_connection)) -> dict:
    _enabled()
    ready, case_count, problem = _baseline_ready()
    digest = _incoming_digest()
    preview = _baseline_evidence_preview() if ready else {}
    return {
        "enabled": True, "ready": ready, "readiness_message": problem,
        "scenario_label": SCENARIO["label"], "baseline_version": SCENARIO["baseline_version"],
        "incoming_version": SCENARIO["incoming_version"], "incoming_sha256": digest,
        "case_count": case_count,
        "inputs": [
            {"kind": "Frozen evidence", "version": "NCBI V1", "verified": True,
             "description": "Curated isolates, AST and genotype evidence; held constant for this replay."},
            {"kind": "Baseline rules", "version": SCENARIO["baseline_version"], "verified": ready,
             "description": "Published interpretation table in the prepared R2 replay baseline."},
            {"kind": "Incoming rules", "version": SCENARIO["incoming_version"], "verified": True,
             "description": f"Pinned local table · SHA-256 {digest[:12]}…"},
        ],
        "evidence_preview": preview,
    }


@router.post("/sessions")
def create_replay_session(conn=Depends(get_control_write_connection), actor: Actor = Depends(require_admin)) -> dict:
    _enabled()
    _ensure_control(conn)
    ready, case_count, problem = _baseline_ready()
    if not ready:
        raise ApiError(409, "replay_baseline_not_ready", problem or "Replay baseline is not ready")
    session_id = str(uuid.uuid4())
    db_name = "amrtrace_rp_" + uuid.uuid4().hex
    base_db = os.environ.get("AMRTRACE_REPLAY_BASE_DB", "amrtrace_replay_baseline")
    try:
        with psycopg.connect(_provision_conninfo(), autocommit=True) as admin:
            template = admin.execute("SELECT 1 FROM pg_database WHERE datname=%s", (base_db,)).fetchone()
            if not template:
                raise ApiError(503, "replay_baseline_not_ready", "The replay baseline database is unavailable")
            admin.execute(sql.SQL("CREATE DATABASE {} TEMPLATE {}").format(sql.Identifier(db_name), sql.Identifier(base_db)))
        with psycopg.connect(_provision_conninfo(db_name), autocommit=True) as admin:
            admin.execute("GRANT USAGE ON SCHEMA public TO replay_api")
            admin.execute("GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO replay_api")
            admin.execute("GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO replay_api")
        replay_actor = conn.execute(
            "SELECT user_id,username,role,password_hash,active FROM app_user WHERE user_id=%s AND active=TRUE",
            (actor.user_id,),
        ).fetchone()
        if replay_actor is None:
            raise ApiError(401, "replay_actor_missing", "The signed-in Admin account is not available in the replay control database")
        with psycopg.connect(_domain_conninfo(db_name)) as domain:
            domain.execute(
                "INSERT INTO app_user (user_id, username, role, password_hash, active) "
                "VALUES (%s,%s,%s,%s,%s) ON CONFLICT (user_id) DO NOTHING", replay_actor,
            )
        inputs = {"case_count": case_count, "baseline_release": SCENARIO["baseline_release"],
                  "baseline_version": SCENARIO["baseline_version"], "incoming_version": SCENARIO["incoming_version"],
                  "incoming_sha256": _incoming_digest()}
        steps = {"inputs": {"status": "COMPLETE", "recorded_at": datetime.now(timezone.utc).isoformat(), "artifact": inputs}}
        conn.execute(
            "INSERT INTO replay_demo_session(session_id,domain_db,created_by,steps,artifacts) "
            "VALUES (%s,%s,%s,%s::jsonb,%s::jsonb)",
            (session_id, db_name, actor.user_id, json.dumps(steps), json.dumps({"inputs": inputs})),
        )
    except ApiError:
        raise
    except Exception as exc:
        # Do not include a DSN, database name or driver message in the HTTP response.
        raise ApiError(503, "replay_session_prepare_failed", "Could not prepare the isolated replay database") from exc
    return _view(_session(conn, session_id))


@router.get("/sessions/{session_id}")
def get_replay_session(session_id: str, conn=Depends(get_control_connection), actor: Actor = Depends(require_admin)) -> dict:
    _enabled()
    return _view(_session(conn, session_id))


@router.post("/sessions/{session_id}/detect")
def detect_replay_change(session_id: str, conn=Depends(get_control_write_connection), actor: Actor = Depends(require_admin)) -> dict:
    _enabled()
    session = _session(conn, session_id, lock=True)
    if session["steps"].get("detect", {}).get("status") == "COMPLETE":
        return _view(session)
    domain = _open_domain(session)
    try:
        digest = _incoming_digest()
        table_path = SCENARIO["incoming_table"]
        table = load_table(table_path)
        if table.interpretation_version != SCENARIO["incoming_version"]:
            raise ApiError(409, "replay_input_mismatch", "Incoming table version did not match the pinned scenario")
        bind_actor(domain, actor)
        with domain.transaction():
            if table.interpretation_version not in list_table_versions(domain):
                store_table(domain, table)
            findings = check_standards(domain, load_catalogue())
            candidates = [item for item in findings.table_drafts
                          if item.old_table == SCENARIO["baseline_version"] and item.new_table == SCENARIO["incoming_version"]]
            if len(candidates) != 1:
                raise ApiError(409, "replay_detector_unexpected", f"The real detector returned {len(candidates)} matching drafts")
            stored = store_drafts(domain, [candidates[0].draft], candidates[0].old_table, candidates[0].new_table)
            draft_id = (stored.created or stored.already_drafted)[0]
            row = domain.execute("SELECT status, summary, changed_entities FROM change_draft WHERE draft_id=%s", (draft_id,)).fetchone()
        # bind_actor opens a session-level transaction before this savepoint. Commit its outer transaction too.
        domain.commit()
        summary = dict(row[1] or {})
        entities = row[2] or []
        draft = {"draft_id": draft_id, "status": row[0], "old_version": SCENARIO["baseline_version"],
                 "new_version": SCENARIO["incoming_version"], "rules_added": summary.get("rules_added", 0),
                 "rules_changed": summary.get("rules_changed", 0), "rules_removed": summary.get("rules_removed", 0),
                 "sample_rules": [str(e.get("node_id", e.get("node_type", "rule"))) for e in entities[:4]],
                 "input_sha256": digest}
        _save(conn, session_id, step="detect", artifact={"draft": draft}, operation={"name": "detect", "status": "COMPLETE"})
    except ApiError:
        raise
    except Exception as exc:
        raise ApiError(500, "replay_detection_failed", "The source detector could not complete this replay") from exc
    finally:
        domain.close()
    return _view(_session(conn, session_id))


@router.post("/sessions/{session_id}/apply")
def apply_replay_change(session_id: str, conn=Depends(get_control_write_connection), actor: Actor = Depends(require_admin)) -> dict:
    _enabled()
    session = _session(conn, session_id, lock=True)
    if session["steps"].get("select", {}).get("status") == "COMPLETE":
        return _view(session)
    draft_id = session["artifacts"].get("detect", {}).get("draft", {}).get("draft_id")
    if not draft_id:
        raise ApiError(409, "replay_prerequisite_missing", "Run source detection before approving a draft")
    domain = _open_domain(session)
    try:
        bind_actor(domain, actor)
        saved_draft = get_draft(domain, draft_id)
        if saved_draft.status == PENDING:
            application = apply_draft(domain, draft_id, decided_by=actor.username, note="Approved in the isolated live replay")
            change_id, release_id = application.change_id, application.release_id
            level1_count, selected_count = application.level1_size, application.level2_size
            impact = get_impact_set(domain, change_id)
        elif saved_draft.status == APPLIED and saved_draft.applied_change_id:
            change_id = saved_draft.applied_change_id
            impact = get_impact_set(domain, change_id)
            if impact is None:
                raise ApiError(409, "replay_selection_missing", "The applied change has no recorded impact set")
            release_id, level1_count, selected_count = impact.release_id, impact.level1_size, impact.level2_size
        else:
            raise ApiError(409, "replay_draft_decided", f"The draft is already {saved_draft.status}")
        case_count = int(session["artifacts"]["inputs"]["case_count"])
        selection = {"draft_status": APPLIED, "change_id": change_id,
                     "release_id": release_id, "level1_count": level1_count,
                     "selected_count": selected_count,
                     "case_count": case_count,
                     "selection_ratio": round(100 * selected_count / case_count, 2) if case_count else None,
                     "sample_reasons": [item.reason for item in impact.items[:5]] if impact else []}
        # apply_draft uses a savepoint; commit the caller-owned transaction before recording its receipt.
        domain.commit()
        _save(conn, session_id, step="select", artifact={"selection": selection}, operation={"name": "apply", "status": "COMPLETE"})
    except ApiError:
        raise
    except Exception as exc:
        logger.exception("Live replay approval failed for session %s", session_id)
        raise ApiError(500, "replay_selection_failed", "Draft approval or impact selection failed") from exc
    finally:
        domain.close()
    return _view(_session(conn, session_id))


@router.get("/sessions/{session_id}/impact")
def replay_impact(session_id: str, limit: int = Query(default=10, ge=1, le=50),
                  offset: int = Query(default=0, ge=0), conn=Depends(get_control_connection),
                  actor: Actor = Depends(require_admin)) -> dict:
    _enabled()
    session = _session(conn, session_id)
    change_id = session["artifacts"].get("select", {}).get("selection", {}).get("change_id")
    if not change_id:
        raise ApiError(409, "replay_prerequisite_missing", "Complete impact selection before browsing selected cases")
    domain = _open_domain(session)
    try:
        total = domain.execute("SELECT count(*) FROM impact_item WHERE change_id=%s", (change_id,)).fetchone()[0]
        rows = domain.execute(
            "SELECT i.case_id,c.target_acc,c.antibiotic,i.mechanism,i.reason FROM impact_item i "
            "JOIN \"case\" c USING(case_id) WHERE i.change_id=%s ORDER BY i.case_id LIMIT %s OFFSET %s",
            (change_id, limit, offset),
        ).fetchall()
        return {"total": total, "offset": offset, "limit": limit,
                "items": [{"case_id": r[0], "target_acc": r[1], "antibiotic": r[2],
                           "mechanism": r[3], "reason": r[4]} for r in rows]}
    finally:
        domain.close()


@router.post("/sessions/{session_id}/run", status_code=status.HTTP_202_ACCEPTED)
def run_replay(session_id: str, background_tasks: BackgroundTasks,
               conn=Depends(get_control_write_connection), actor: Actor = Depends(require_admin)) -> dict:
    _enabled()
    session = _session(conn, session_id, lock=True)
    if session["steps"].get("verify", {}).get("status") == "COMPLETE":
        return _view(session)
    if session["latest_operation"] and session["latest_operation"].get("status") == "RUNNING":
        raise ApiError(409, "replay_operation_running", "An operation is already running for this replay session")
    change_id = session["artifacts"].get("select", {}).get("selection", {}).get("change_id")
    if not change_id:
        raise ApiError(409, "replay_prerequisite_missing", "Approve the draft and select cases before running evaluation")
    release_id = "RPL-" + uuid.uuid4().hex[:16].upper()
    operation = {"name": "run", "status": "RUNNING", "phase": "Starting", "release_id": release_id,
                 "started_at": datetime.now(timezone.utc).isoformat()}
    conn.execute("UPDATE replay_demo_session SET latest_operation=%s::jsonb,status='RUNNING',updated_at=clock_timestamp() WHERE session_id=%s",
                 (json.dumps(operation), session_id))
    # The worker opens a second control connection; publish this state before scheduling it.
    conn.commit()
    background_tasks.add_task(_run_replay_background, session_id, actor, release_id)
    return _view(_session(conn, session_id))


@router.get("/sessions/{session_id}/trace")
def replay_trace(session_id: str, conn=Depends(get_control_connection), actor: Actor = Depends(require_admin)) -> dict:
    _enabled()
    session = _session(conn, session_id)
    if "trace" in session["artifacts"]:
        return session["artifacts"]["trace"]
    run = session["artifacts"].get("verify", {}).get("run", {})
    if not run.get("release_id"):
        raise ApiError(409, "replay_prerequisite_missing", "Complete verification before opening the case trace")
    domain = _open_domain(session)
    try:
        baseline = session["artifacts"]["inputs"]["baseline_release"]
        change_id = session["artifacts"]["select"]["selection"]["change_id"]
        rows = domain.execute(
            "SELECT s.case_id, c.target_acc, c.antibiotic, b.state_code, s.state_code, s.verification_status, "
            "i.mechanism, i.reason, "
            "(SELECT count(*) FROM dependency d WHERE d.case_id=s.case_id AND d.release_id=%s), "
            "(SELECT count(*) FROM dependency d WHERE d.case_id=s.case_id AND d.release_id=s.release_id) "
            "FROM case_state s JOIN impact_item i ON i.case_id=s.case_id AND i.change_id=%s "
            "JOIN case_state b ON b.case_id=s.case_id AND b.release_id=%s "
            "JOIN \"case\" c ON c.case_id=s.case_id WHERE s.release_id=%s "
            "ORDER BY CASE s.verification_status WHEN 'STATE_CHANGED' THEN 0 ELSE 1 END, s.case_id LIMIT 500",
            (baseline, change_id, baseline, run["release_id"]),
        ).fetchall()
        traces = []
        used = set()
        for row in rows:
            kind = "Changed case" if row[5] == "STATE_CHANGED" else "Re-verified unchanged"
            if kind in used:
                continue
            used.add(kind)
            deps = domain.execute(
                "SELECT edge_type,dep_type,node_type,node_id,node_version FROM dependency "
                "WHERE case_id=%s AND release_id=%s "
                "ORDER BY CASE WHEN node_type='interpretation_rule' THEN 0 ELSE 1 END,dep_type,node_type,node_id LIMIT 8",
                (row[0], run["release_id"]),
            ).fetchall()
            traces.append({"case_id": row[0], "case_name": f"{row[1]} · {row[2]}", "kind": kind,
                           "before_state": row[3], "after_state": row[4],
                           "selection_mechanism": row[6], "selected_reason": row[7],
                           "dependency_count_before": row[8], "dependency_count_after": row[9],
                           "dependencies": [{"edge_type": dep[0], "dep_type": dep[1], "node_type": dep[2],
                                             "node_id": dep[3], "node_version": dep[4]} for dep in deps]})
        result = {"traces": traces}
    finally:
        domain.close()
    _save(conn, session_id, step="trace", artifact=result)
    conn.commit()
    return result


@router.get("/sessions/{session_id}/report")
def replay_report(session_id: str, conn=Depends(get_control_connection), actor: Actor = Depends(require_admin)) -> dict:
    _enabled()
    session = _session(conn, session_id)
    artifacts = session["artifacts"]
    if "verify" not in artifacts:
        raise ApiError(409, "replay_prerequisite_missing", "Complete verification before creating the replay report")
    run = artifacts.get("verify", {}).get("run", {})
    return {**run.get("report_summary", {}), "artifacts": artifacts,
            "verification": run.get("verification"), "mismatches": run.get("mismatches"),
            "missed_cases": run.get("missed_cases"), "changed_count": run.get("changed_count")}
