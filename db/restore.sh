#!/usr/bin/env bash
set -e

mode="${1:-}"
backup_file="${2:-}"
POSTGRES_USER="${POSTGRES_USER:-transit}"

if [[ -z "$mode" || -z "$backup_file" ]]; then
  echo "Usage: $0 {compose|k8s} <backup.sql>" >&2
  exit 2
fi

if [[ ! -f "$backup_file" ]]; then
  echo "Backup file not found: $backup_file" >&2
  exit 2
fi

case "$mode" in
  compose)
    docker compose exec -T postgres psql -U "$POSTGRES_USER" transit < "$backup_file"
    ;;
  k8s)
    kubectl -n transit exec -i deploy/postgres -- psql -U "$POSTGRES_USER" transit < "$backup_file"
    ;;
  *)
    echo "Usage: $0 {compose|k8s} <backup.sql>" >&2
    exit 2
    ;;
esac
