#!/usr/bin/env bash
# Local Postgres: through Docker when the daemon answers, otherwise from the installed binaries.
# Usage: scripts/dev-services.sh up|down|status
set -euo pipefail

root="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
compose_file="$root/infra/compose.dev.yml"
data_dir="$root/.data/postgres"
log_file="$root/.data/postgres.log"
mode_file="$root/.data/services-mode"
port="${POSTGRES_PORT:-5432}"
database=kidpassport

usage() {
  echo "usage: $0 up|down|status" >&2
  exit 2
}

pick_mode() {
  if [ -n "${KP_DEV_SERVICES:-}" ]; then
    echo "$KP_DEV_SERVICES"
  elif [ -f "$mode_file" ]; then
    cat "$mode_file"
  elif command -v docker >/dev/null 2>&1 && timeout 10 docker info >/dev/null 2>&1; then
    echo docker
  else
    echo native
  fi
}

compose() {
  POSTGRES_PORT="$port" docker compose -f "$compose_file" "$@"
}

pg_bin() {
  local dir
  dir="$(ls -d /usr/lib/postgresql/*/bin 2>/dev/null | sort -V | tail -n 1)"
  if [ -z "$dir" ]; then
    echo "PostgreSQL binaries not found under /usr/lib/postgresql" >&2
    exit 1
  fi
  echo "$dir/$1"
}

# initdb and pg_ctl refuse to run as root.
as_postgres() {
  if [ "$(id -u)" = 0 ]; then
    runuser -u postgres -- "$@"
  else
    "$@"
  fi
}

native_running() {
  [ -f "$data_dir/PG_VERSION" ] && as_postgres "$(pg_bin pg_ctl)" -D "$data_dir" status >/dev/null 2>&1
}

native_up() {
  mkdir -p "$data_dir"
  if [ "$(id -u)" = 0 ]; then
    touch "$log_file"
    chown postgres "$data_dir" "$log_file"
    if ! as_postgres test -w "$data_dir"; then
      echo "The postgres user cannot reach $data_dir; check the parent directory permissions." >&2
      exit 1
    fi
  fi
  if [ ! -f "$data_dir/PG_VERSION" ]; then
    as_postgres "$(pg_bin initdb)" -D "$data_dir" -U postgres --auth=trust --encoding=UTF8 >/dev/null
  fi
  if ! native_running; then
    # No Unix socket: clients connect over the loopback interface only.
    as_postgres "$(pg_bin pg_ctl)" -D "$data_dir" -l "$log_file" -w \
      -o "-p $port -c listen_addresses=127.0.0.1 -c unix_socket_directories=" start >/dev/null
  fi
  if ! psql -h 127.0.0.1 -p "$port" -U postgres -d postgres -Atc \
    "select 1 from pg_database where datname = '$database'" | grep -q 1; then
    "$(pg_bin createdb)" -h 127.0.0.1 -p "$port" -U postgres "$database"
  fi
}

[ $# -eq 1 ] || usage
mode="$(pick_mode)"
case "$mode" in
  docker | native) ;;
  *)
    echo "KP_DEV_SERVICES must be docker or native" >&2
    exit 2
    ;;
esac

url="postgresql://postgres@127.0.0.1:$port/$database"

case "$1" in
  up)
    mkdir -p "$root/.data"
    if [ "$mode" = docker ]; then
      compose up -d --wait postgres
    else
      native_up
    fi
    echo "$mode" >"$mode_file"
    echo "Postgres ($mode) is ready: DATABASE_URL=$url"
    ;;
  down)
    if [ "$mode" = docker ]; then
      compose down
    elif native_running; then
      as_postgres "$(pg_bin pg_ctl)" -D "$data_dir" -m fast -w stop >/dev/null
    fi
    rm -f "$mode_file"
    echo "Postgres ($mode) is stopped."
    ;;
  status)
    if [ "$mode" = docker ]; then
      running="$(compose ps --status running --services)"
    else
      running="$(native_running && echo postgres || true)"
    fi
    if grep -qx postgres <<<"$running"; then
      echo "Postgres ($mode) is running: $url"
    else
      echo "Postgres ($mode) is not running."
      exit 1
    fi
    ;;
  *) usage ;;
esac
