#!/usr/bin/env bash
# Validate archive structure and decode all dump data without a target database.
# Do not log archive contents, SQL statements, or pg_restore diagnostics.
set -euo pipefail
umask 077
if [[ $# != 1 || ! -f "$1" || ! -s "$1" ]]; then
  echo 'Backup ausente ou vazio.' >&2
  exit 1
fi
archive=$(realpath -- "$1")
temp=$(mktemp -d)
trap 'rm -rf -- "$temp"' EXIT
restore=(docker run --rm --network none --mount "type=bind,source=$archive,target=/input.dump,readonly" postgres:17 pg_restore)
if ! "${restore[@]}" --list /input.dump > "$temp/inventory" 2>/dev/null; then
  echo 'Inventário do dump inválido.' >&2
  exit 1
fi
for entry in 'public clinics' 'public patients' 'public patient_files' 'public clinic_members' 'auth users'; do
  if ! grep -Fq " TABLE DATA $entry " "$temp/inventory"; then
    echo "Inventário obrigatório ausente: $entry" >&2
    exit 1
  fi
done
if ! "${restore[@]}" --exit-on-error --file=/dev/null /input.dump >/dev/null 2>&1; then
  echo 'Falha de leitura integral do dump. Backup não verificado.' >&2
  exit 1
fi
echo 'Inventário obrigatório e leitura integral do dump verificados (sem restauração).'
