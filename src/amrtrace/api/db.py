"""Database connection dependency for the HTTP API.

The API reads the same PostgreSQL database as the rest of AMRTrace Studio.
Connection settings come only from environment variables; no credentials are
stored in source code.

Each request gets its own connection. Read dependencies always roll back.
Write dependencies commit only after a successful request and roll back on error.
"""

from __future__ import annotations

import os
import re
from collections.abc import Iterator

import psycopg
from fastapi import Depends
from psycopg.conninfo import make_conninfo


# a replay session database is named amrtrace_rp_ plus 32 hex characters
_REPLAY_DB = re.compile(r"^amrtrace_rp_[a-f0-9]{32}$")


def database_conninfo(dbname: str | None = None) -> str:
    """Build the PostgreSQL connection string from the established env contract."""
    return make_conninfo(
        host=os.environ.get("AMRTRACE_PG_HOST", "localhost"),
        port=os.environ.get("AMRTRACE_PG_PORT", "5432"),
        user=os.environ.get("AMRTRACE_PG_USER", "postgres"),
        password=os.environ.get("AMRTRACE_PG_PASSWORD", "dev"),
        dbname=dbname or os.environ.get("AMRTRACE_PG_DBNAME", "amrtrace"),
        connect_timeout=5,
    )


def results_database() -> str | None:
    """Name the database a read-only results deployment should show, or None for the normal database.

    Only active when AMRTRACE_RESULTS_FOLLOW_REPLAY is true. It follows the most recent completed
    live replay session, and falls back to the prepared baseline when there is none yet.
    """
    if os.environ.get("AMRTRACE_RESULTS_FOLLOW_REPLAY", "false").lower() != "true":
        return None
    baseline = os.environ.get("AMRTRACE_REPLAY_BASE_DB", "amrtrace_replay_baseline")
    try:
        with psycopg.connect(database_conninfo()) as control:
            row = control.execute(
                "SELECT domain_db FROM replay_demo_session WHERE status = 'COMPLETE' "
                "ORDER BY updated_at DESC LIMIT 1"
            ).fetchone()
    except psycopg.Error:
        # no control table yet, or the control database is unreachable
        return baseline
    name = row[0] if row else baseline
    return name if _REPLAY_DB.fullmatch(name) else baseline


def get_connection() -> Iterator[psycopg.Connection]:
    """Yield one request-scoped PostgreSQL connection."""
    conn = psycopg.connect(database_conninfo(results_database()))
    try:
        yield conn
    finally:
        if not conn.closed:
            conn.rollback()
            conn.close()


def get_control_connection(default: psycopg.Connection = Depends(get_connection)) -> Iterator[psycopg.Connection]:
    """Yield a read connection to the control database, where replay sessions and accounts live."""
    if results_database() is None:
        yield default
        return
    conn = psycopg.connect(database_conninfo())
    try:
        yield conn
    finally:
        if not conn.closed:
            conn.rollback()
            conn.close()


def get_auth_connection(default: psycopg.Connection = Depends(get_connection)) -> Iterator[psycopg.Connection]:
    """Yield the connection that holds accounts and sessions.

    Normally that is the request's own connection. When the results deployment follows a replay
    session, the data connection points at a replay database that has no accounts, so sign-in state
    is read from the control database instead.
    """
    if results_database() is None:
        yield default
        return
    conn = psycopg.connect(database_conninfo())
    try:
        yield conn
    finally:
        if not conn.closed:
            conn.rollback()
            conn.close()


def get_write_connection() -> Iterator[psycopg.Connection]:
    """Yield a request-scoped connection that commits only on success.

    It follows the same database as get_connection, so a write made while looking at a replay run
    lands next to the data it refers to.
    """
    conn = psycopg.connect(database_conninfo(results_database()))
    try:
        yield conn
        conn.commit()
    except Exception:
        if not conn.closed:
            conn.rollback()
        raise
    finally:
        if not conn.closed:
            conn.close()


def get_control_write_connection(default: psycopg.Connection = Depends(get_write_connection)) -> Iterator[psycopg.Connection]:
    """Yield a write connection to the database that holds accounts and sessions (sign in, sign out)."""
    if results_database() is None:
        yield default
        return
    conn = psycopg.connect(database_conninfo())
    try:
        yield conn
        conn.commit()
    except Exception:
        if not conn.closed:
            conn.rollback()
        raise
    finally:
        if not conn.closed:
            conn.close()
