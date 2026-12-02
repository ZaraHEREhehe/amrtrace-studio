#!/bin/sh
set -eu

if [ "$(psql -Atq -d "$PGDATABASE" -c "SELECT 1 FROM pg_roles WHERE rolname='replay_api'")" != "1" ]; then
  psql -v ON_ERROR_STOP=1 -d "$PGDATABASE" -c 'CREATE ROLE replay_api LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE'
fi
psql -v ON_ERROR_STOP=1 -d "$PGDATABASE" -c "ALTER ROLE replay_api PASSWORD '$REPLAY_API_PASSWORD'"
if [ "$(psql -Atq -d "$PGDATABASE" -c "SELECT 1 FROM pg_roles WHERE rolname='replay_provision'")" != "1" ]; then
  psql -v ON_ERROR_STOP=1 -d "$PGDATABASE" -c 'CREATE ROLE replay_provision LOGIN CREATEDB NOSUPERUSER NOCREATEROLE'
fi
psql -v ON_ERROR_STOP=1 -d "$PGDATABASE" -c "ALTER ROLE replay_provision PASSWORD '$REPLAY_PROVISION_PASSWORD'"

migrate_database() {
  database="$1"
  export PGDATABASE="$database"
  digest=$(sha256sum /migrations/[0-9]*.sql | sha256sum | awk '{print $1}')
  stamped=$(psql -Atq -c "SELECT to_regclass('public.replay_schema_stamp') IS NOT NULL")
  if [ "$stamped" = "t" ]; then
    saved=$(psql -Atq -c "SELECT digest FROM replay_schema_stamp LIMIT 1")
    [ "$digest" = "$saved" ] || { echo "REPLAY_SCHEMA_MISMATCH: $database" >&2; exit 4; }
    echo "REPLAY_SCHEMA_REUSED: $database"
    return
  fi
  old=$(psql -Atq -c "SELECT to_regclass('public.release') IS NOT NULL OR to_regclass('public.\"case\"') IS NOT NULL")
  [ "$old" = "f" ] || { echo "REPLAY_SCHEMA_REFUSED: $database already has app tables without a matching stamp" >&2; exit 5; }
  for migration in /migrations/[0-9]*.sql; do
    echo "Applying $(basename "$migration") to $database"
    psql -v ON_ERROR_STOP=1 -1 -f "$migration" >/dev/null
  done
  psql -v ON_ERROR_STOP=1 -c 'CREATE TABLE replay_schema_stamp (digest text PRIMARY KEY, created_at timestamptz NOT NULL DEFAULT now())' >/dev/null
  psql -v ON_ERROR_STOP=1 -c "INSERT INTO replay_schema_stamp(digest) VALUES ('$digest')" >/dev/null
}

export PGDATABASE=amrtrace_replay_control
migrate_database amrtrace_replay_control

exists=$(psql -Atq -d postgres -c "SELECT 1 FROM pg_database WHERE datname='amrtrace_replay_baseline'")
if [ -z "$exists" ]; then
  psql -v ON_ERROR_STOP=1 -d postgres -c 'CREATE DATABASE amrtrace_replay_baseline OWNER replay_provision' >/dev/null
fi
migrate_database amrtrace_replay_baseline

# the application database: restored from a dump of the real data by restore-real-data.ps1
real=$(psql -Atq -d postgres -c "SELECT 1 FROM pg_database WHERE datname='amrtrace'")
if [ -z "$real" ]; then
  psql -v ON_ERROR_STOP=1 -d postgres -c 'CREATE DATABASE amrtrace' >/dev/null
fi
# a fresh install has no application tables yet, so give it the schema; a restored dump already has it and is left alone
export PGDATABASE=amrtrace
has_app=$(psql -Atq -c "SELECT to_regclass('public.release') IS NOT NULL OR to_regclass('public.\"case\"') IS NOT NULL")
if [ "$has_app" = "f" ]; then
  for migration in /migrations/[0-9]*.sql; do
    echo "Applying $(basename "$migration") to amrtrace"
    psql -v ON_ERROR_STOP=1 -1 -f "$migration" >/dev/null
  done
fi

for database in amrtrace_replay_control amrtrace_replay_baseline; do
  psql -v ON_ERROR_STOP=1 -d "$database" -c 'GRANT amrtrace_app TO replay_api' >/dev/null
  psql -v ON_ERROR_STOP=1 -d "$database" -c 'GRANT CONNECT ON DATABASE '"$database"' TO replay_api' >/dev/null
done
psql -v ON_ERROR_STOP=1 -d amrtrace_replay_control -c 'GRANT CREATE ON SCHEMA public TO replay_api' >/dev/null
psql -v ON_ERROR_STOP=1 -d postgres -c 'GRANT CONNECT ON DATABASE amrtrace_replay_baseline TO replay_provision' >/dev/null
echo 'REPLAY_SCHEMA_READY'
