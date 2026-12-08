#!/usr/bin/env bash
set -e

mode="${1:-}"
POSTGRES_USER="${POSTGRES_USER:-transit}"
backup_file="backup_$(date +%Y%m%d_%H%M%S).sql"

case "$mode" in
  compose)
    docker compose exec -T postgres pg_dump -U "$POSTGRES_USER" transit > "$backup_file"
    ;;
  k8s)
    kubectl -n transit exec deploy/postgres -- pg_dump -U "$POSTGRES_USER" transit > "$backup_file"
    ;;
  *)
    echo "Usage: $0 {compose|k8s}" >&2
    exit 2
    ;;
esac

printf 'Backup saved to %s\n' "$backup_file"
