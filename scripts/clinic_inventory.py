"""Check the scope and row counts of a decrypted clinic export without logging its contents."""
import argparse
import json
from pathlib import Path
from uuid import UUID


def inventory(payload):
    if not isinstance(payload, dict) or payload.get('format') != 'nexodent-clinic-backup' or payload.get('format_version') != 1:
        raise ValueError('Formato de backup inválido.')
    clinic = payload.get('clinic')
    cid = payload.get('clinic_id')
    if not isinstance(cid, str) or not isinstance(clinic, dict) or clinic.get('id') != cid or str(UUID(cid)) != cid:
        raise ValueError('Identificação da clínica inválida.')
    tables = payload.get('tables')
    if not isinstance(tables, dict) or 'public.patients' not in tables:
        raise ValueError('Inventário incompleto. Verifique as tabelas e permissões da exportação.')
    counts = {}
    for name, rows in tables.items():
        schema, _, relation = name.partition('.')
        if (schema not in ('public', 'private') or not relation or '.' in relation
                or name in ('public.clinics', 'private.main_clinic') or not isinstance(rows, list)):
            raise ValueError('Tabela inválida ou fora do escopo.')
        if any(not isinstance(row, dict) or row.get('clinic_id') != cid for row in rows):
            raise ValueError('Linha fora do escopo da clínica.')
        counts[name] = len(rows)
    return counts


def validate(payload, require_counts=True):
    counts = inventory(payload)
    if require_counts or 'row_counts' in payload:
        if payload.get('row_counts') != counts:
            raise ValueError('Contagens ausentes ou divergentes.')
    return counts


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('file', type=Path)
    parser.add_argument('--usage', action='store_true', help='Resumo local sem identificadores da clínica')
    args = parser.parse_args()
    try:
        counts = validate(json.loads(args.file.read_text(encoding='utf-8-sig')))
    except (OSError, ValueError, TypeError):
        parser.error('Verificação reprovada. Confira arquivo, versão, escopo e contagens.')
    if args.usage:
        print(f'JSON sem criptografia: {args.file.stat().st_size} bytes')
        print(f"Pacientes: {counts['public.patients']}")
        print(f'Registros exportados, incluindo a clínica: {1 + sum(counts.values())}')
    print(f'Escopo e contagens conferidos em {len(counts)} tabelas. Auth e Storage ficam fora deste teste.')
