"""Verify a clinic JSON and its external attachment archive on the owner's PC only."""
import argparse
import json
from pathlib import Path
import sys
from attachment_clinic_backup_candidate import verify_stream
from backup_clinic_external import validate_pair_metadata
from clinic_inventory import validate
from verify_recovery_pair import decrypt_verify


def main():
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--identity",required=True,type=Path)
    parser.add_argument("--database",required=True,type=Path)
    parser.add_argument("--attachments",required=True,type=Path)
    args=parser.parse_args()
    try:
        payload=decrypt_verify(args.identity,args.database,json.load)
        validate(payload)
        refs=validate_pair_metadata(payload)
        if not refs or args.attachments.name!=payload["external_attachment_archive"]["file"]:
            raise ValueError("unexpected companion")
        count=decrypt_verify(args.identity,args.attachments,
                             lambda stream:verify_stream(stream,payload["clinic_id"],refs))
        if count!=len(refs):
            raise ValueError("incomplete companion")
    except Exception:
        print("FALHA: o par individual não foi verificado. Confira a identidade age e os dois arquivos da mesma execução.",file=sys.stderr)
        return 1
    print(f"APROVADO: JSON individual e {count} anexos externos íntegros; nenhuma gravação efetuada.")
    return 0


if __name__=="__main__":
    sys.exit(main())
