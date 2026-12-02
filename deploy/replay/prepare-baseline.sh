#!/bin/sh
set -eu

marker=$(python -c 'import os,psycopg; c=psycopg.connect(host=os.environ["AMRTRACE_PG_HOST"],port=os.environ["AMRTRACE_PG_PORT"],user=os.environ["AMRTRACE_PG_USER"],password=os.environ["AMRTRACE_PG_PASSWORD"],dbname=os.environ["AMRTRACE_PG_DBNAME"]); print("t" if c.execute("SELECT to_regclass(\x27public.replay_baseline_stamp\x27) IS NOT NULL").fetchone()[0] else "f"); c.close()')
if [ "$marker" = "t" ]; then
  python - <<'PY'
import os, psycopg
with psycopg.connect(host=os.environ["AMRTRACE_PG_HOST"], port=os.environ["AMRTRACE_PG_PORT"],
                     user=os.environ["AMRTRACE_PG_USER"], password=os.environ["AMRTRACE_PG_PASSWORD"],
                     dbname=os.environ["AMRTRACE_PG_DBNAME"]) as conn:
    conn.execute("""DO $$ DECLARE obj record; BEGIN
      FOR obj IN SELECT schemaname,tablename FROM pg_tables WHERE schemaname='public' LOOP
        EXECUTE format('ALTER TABLE %I.%I OWNER TO replay_provision',obj.schemaname,obj.tablename);
      END LOOP;
      FOR obj IN SELECT schemaname,sequencename FROM pg_sequences WHERE schemaname='public' LOOP
        EXECUTE format('ALTER SEQUENCE %I.%I OWNER TO replay_provision',obj.schemaname,obj.sequencename);
      END LOOP;
    END $$""")
    conn.execute("GRANT USAGE ON SCHEMA public TO replay_api")
    conn.execute("GRANT SELECT ON ALL TABLES IN SCHEMA public TO replay_api")
PY
  echo 'REPLAY_BASELINE_REUSED: existing stamped R2 baseline'
  exit 0
fi
old=$(python -c 'import os,psycopg; c=psycopg.connect(host=os.environ["AMRTRACE_PG_HOST"],port=os.environ["AMRTRACE_PG_PORT"],user=os.environ["AMRTRACE_PG_USER"],password=os.environ["AMRTRACE_PG_PASSWORD"],dbname=os.environ["AMRTRACE_PG_DBNAME"]); print(c.execute("SELECT count(*) FROM release").fetchone()[0]); c.close()')
[ "$old" = "0" ] || { echo 'REPLAY_BASELINE_REFUSED: releases exist without a completion stamp' >&2; exit 5; }
[ -f /replay-data/manifest/sha256.txt ] || { echo 'REPLAY_DATA_MISSING: manifest/sha256.txt' >&2; exit 6; }
[ -f /replay-data/raw/analysis_v1/final_case_states_v1.parquet ] || { echo 'REPLAY_DATA_MISSING: raw/analysis_v1/final_case_states_v1.parquet' >&2; exit 6; }

python -m amrtrace.ingest.load_frozen_v1 --data-dir /replay-data/raw --manifest /replay-data/manifest/sha256.txt
python -m amrtrace.ingest.baseline_states --file /replay-data/raw/analysis_v1/final_case_states_v1.parquet --release-id R1
python -m amrtrace.ingest.materialize_baseline --data-dir /replay-data/raw --manifest /replay-data/manifest/sha256.txt --release-id R1
python -m amrtrace.ingest.store_interpretation_release --table /app/data/interpretation/clsi_m100_ed32.yaml --release-id R2 --against R1 --data-dir /replay-data/raw --manifest /replay-data/manifest/sha256.txt

python - <<'PY'
import hashlib
import os
from pathlib import Path
import psycopg

with psycopg.connect(
    host=os.environ["AMRTRACE_PG_HOST"], port=os.environ["AMRTRACE_PG_PORT"],
    user=os.environ["AMRTRACE_PG_USER"], password=os.environ["AMRTRACE_PG_PASSWORD"],
    dbname=os.environ["AMRTRACE_PG_DBNAME"],
) as conn:
    count = conn.execute("SELECT count(*) FROM case_state WHERE release_id='R2'").fetchone()[0]
    if count != 41858:
        raise SystemExit(f"REPLAY_BASELINE_REFUSED: expected 41,858 R2 states, found {count}")
    version = conn.execute("SELECT version_vector->>'interpretation_version' FROM release WHERE release_id='R2'").fetchone()[0]
    if version != "CLSI_M100_ED32":
        raise SystemExit(f"REPLAY_BASELINE_REFUSED: unexpected R2 interpretation version {version!r}")
    manifest_hash = hashlib.sha256(Path("/replay-data/manifest/sha256.txt").read_bytes()).hexdigest()
    conn.execute("CREATE TABLE replay_baseline_stamp (ready_at timestamptz NOT NULL DEFAULT now(), case_count integer NOT NULL, interpretation_version text NOT NULL, manifest_sha256 text NOT NULL)")
    conn.execute("INSERT INTO replay_baseline_stamp(case_count, interpretation_version, manifest_sha256) VALUES (%s, %s, %s)", (count, version, manifest_hash))
    conn.execute("""DO $$ DECLARE obj record; BEGIN
      FOR obj IN SELECT schemaname,tablename FROM pg_tables WHERE schemaname='public' LOOP
        EXECUTE format('ALTER TABLE %I.%I OWNER TO replay_provision',obj.schemaname,obj.tablename);
      END LOOP;
      FOR obj IN SELECT schemaname,sequencename FROM pg_sequences WHERE schemaname='public' LOOP
        EXECUTE format('ALTER SEQUENCE %I.%I OWNER TO replay_provision',obj.schemaname,obj.sequencename);
      END LOOP;
    END $$""")
    conn.execute("GRANT USAGE ON SCHEMA public TO replay_api")
    conn.execute("GRANT SELECT ON ALL TABLES IN SCHEMA public TO replay_api")
print("REPLAY_BASELINE_READY: R1/R2, 41,858 cases, full dependency graph")
PY
