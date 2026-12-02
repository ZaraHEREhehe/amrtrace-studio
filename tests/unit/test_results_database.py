"""The read-only results deployment follows the latest completed replay session."""
from __future__ import annotations

import psycopg
import pytest

from amrtrace.api import db

SESSION_DB = "amrtrace_rp_" + "a" * 32


class FakeControl:
    def __init__(self, row=None, error=None):
        self.row, self.error = row, error

    def __enter__(self):
        return self

    def __exit__(self, *args):
        return False

    def execute(self, sql):
        if self.error:
            raise self.error
        return self

    def fetchone(self):
        return self.row


def follow(monkeypatch, control):
    monkeypatch.setenv("AMRTRACE_RESULTS_FOLLOW_REPLAY", "true")
    monkeypatch.setenv("AMRTRACE_REPLAY_BASE_DB", "amrtrace_replay_baseline")
    monkeypatch.setattr(db.psycopg, "connect", lambda *args, **kwargs: control)


def test_the_normal_deployment_never_switches_database(monkeypatch):
    monkeypatch.delenv("AMRTRACE_RESULTS_FOLLOW_REPLAY", raising=False)
    assert db.results_database() is None


def test_the_results_deployment_shows_the_latest_completed_session(monkeypatch):
    follow(monkeypatch, FakeControl(row=(SESSION_DB,)))
    assert db.results_database() == SESSION_DB


def test_it_shows_the_prepared_baseline_before_any_run_has_finished(monkeypatch):
    follow(monkeypatch, FakeControl(row=None))
    assert db.results_database() == "amrtrace_replay_baseline"


def test_it_falls_back_to_the_baseline_when_the_control_table_is_missing(monkeypatch):
    follow(monkeypatch, FakeControl(error=psycopg.errors.UndefinedTable("no table")))
    assert db.results_database() == "amrtrace_replay_baseline"


def test_it_refuses_a_database_name_that_is_not_a_replay_session(monkeypatch):
    follow(monkeypatch, FakeControl(row=("postgres; DROP DATABASE x",)))
    assert db.results_database() == "amrtrace_replay_baseline"


def test_the_connection_string_can_name_another_database(monkeypatch):
    monkeypatch.setenv("AMRTRACE_PG_DBNAME", "control")
    assert "dbname=control" in db.database_conninfo()
    assert f"dbname={SESSION_DB}" in db.database_conninfo(SESSION_DB)


def test_sign_in_state_is_read_from_the_control_database_when_following_replay(monkeypatch):
    opened = []

    class Conn:
        closed = False

        def rollback(self):
            pass

        def close(self):
            self.closed = True

    monkeypatch.setenv("AMRTRACE_RESULTS_FOLLOW_REPLAY", "true")
    monkeypatch.setattr(db.psycopg, "connect", lambda info: opened.append(info) or Conn())
    monkeypatch.setattr(db, "results_database", lambda: SESSION_DB)
    generator = db.get_auth_connection(default="the data connection")
    next(generator)
    generator.close()
    assert opened == [db.database_conninfo()]


def test_sign_in_state_uses_the_request_connection_otherwise(monkeypatch):
    monkeypatch.setattr(db, "results_database", lambda: None)
    generator = db.get_auth_connection(default="the data connection")
    assert next(generator) == "the data connection"


def test_writes_follow_the_data_but_sign_in_writes_stay_on_the_control_database(monkeypatch):
    opened = []

    class Conn:
        closed = False

        def commit(self):
            pass

        def rollback(self):
            pass

        def close(self):
            self.closed = True

    monkeypatch.setattr(db.psycopg, "connect", lambda info: opened.append(info) or Conn())
    monkeypatch.setattr(db, "results_database", lambda: SESSION_DB)
    data = db.get_write_connection()
    next(data)
    data.close()
    control = db.get_control_write_connection(default="unused")
    next(control)
    control.close()
    assert opened == [db.database_conninfo(SESSION_DB), db.database_conninfo()]


def test_replay_sessions_are_always_managed_on_the_control_database(monkeypatch):
    opened = []

    class Conn:
        closed = False

        def rollback(self):
            pass

        def close(self):
            self.closed = True

    monkeypatch.setattr(db.psycopg, "connect", lambda info: opened.append(info) or Conn())
    monkeypatch.setattr(db, "results_database", lambda: SESSION_DB)
    generator = db.get_control_connection(default="unused")
    next(generator)
    generator.close()
    assert opened == [db.database_conninfo()]
