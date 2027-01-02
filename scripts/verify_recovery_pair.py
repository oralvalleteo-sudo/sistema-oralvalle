"""Verify a downloaded backup pair on the owner's PC, without a production connection.

The key remains local; decrypted database bytes are held only in an isolated
Docker tmpfs. Storage bytes are verified as a stream. This is archive
verification, not a full restore of the Supabase service or its permissions.
"""
import argparse
from pathlib import Path
import subprocess
import sys

from backup_storage import inspect_archive
from recovery_storage_pair import parse_copy, require_match

DB_CHECK = r'''
umask 077
cat > /tmp/input.dump
test -s /tmp/input.dump
pg_restore --list /tmp/input.dump > /tmp/inventory
for entry in 'public clinics' 'public patients' 'public patient_files' 'public clinic_members' 'auth users'; do
    grep -Fq " TABLE DATA $entry " /tmp/inventory
done
pg_restore --exit-on-error --file=/dev/null /tmp/input.dump
pg_restore --exit-on-error --data-only --schema=storage --table=buckets --table=objects --file=- /tmp/input.dump
'''

DOCKER = ["docker", "run", "--rm", "--pull=never", "--network", "none",
          "--read-only", "--tmpfs", "/tmp:rw,noexec,nosuid,nodev,size=2g",
          "--cap-drop=ALL", "--security-opt", "no-new-privileges", "-i",
          "postgres:17", "sh", "-ec", DB_CHECK]


def decrypt_verify(identity, archive, consumer):
    """Require both the consumer and the final age authentication to succeed."""
    with subprocess.Popen(["age", "-d", "-i", str(identity), str(archive)],
                          stdout=subprocess.PIPE, stderr=subprocess.DEVNULL) as proc:
        try:
            result = consumer(proc.stdout)
            proc.stdout.close()
            if proc.wait() != 0:
                raise ValueError("decryption failed")
            return result
        finally:
            if proc.poll() is None:
                proc.kill()
                proc.wait()


def database(stream):
    # Docker only sees the stream, not the age identity or production credentials.
    result = subprocess.run(DOCKER, stdin=stream, stdout=subprocess.PIPE,
                            stderr=subprocess.DEVNULL)
    if result.returncode:
        raise ValueError("database archive validation failed")
    return parse_copy(result.stdout)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--identity", required=True, type=Path)
    parser.add_argument("--database", required=True, type=Path)
    parser.add_argument("--storage", required=True, type=Path)
    args = parser.parse_args()
    try:
        for path in (args.identity, args.database, args.storage):
            if not path.is_file() or not path.stat().st_size:
                raise ValueError("missing or empty input")
        dump_inventory = decrypt_verify(args.identity, args.database, database)
        count, size = decrypt_verify(args.identity, args.storage, lambda stream: inspect_archive(
            stream, inventory_validator=lambda inventory: require_match(dump_inventory, inventory)))
    except Exception:
        print("FALHA: verificação incompleta. Confira a identidade age, os dois arquivos, Docker Linux e a imagem postgres:17. Nenhum resultado foi aprovado.", file=sys.stderr)
        return 1
    print("APROVADO: autenticação age, inventário obrigatório e leitura integral do dump.")
    print(f"APROVADO: integridade do Storage ({count} objetos, {size} bytes).")
    print("APROVADO: identidades, versões, visibilidade e metadados dos objetos coincidem nos dois arquivos.")
    print("Não equivale à restauração integral do Supabase nem verifica todas as políticas e configurações do bucket.")
    return 0


if __name__ == "__main__":
    sys.exit(main())
