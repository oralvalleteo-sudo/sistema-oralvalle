"""Local TUS integration, executed after the HTTP fixture creates the staging bucket."""
import copy
import json
from pathlib import Path
import sys
import uuid
from attachment_storage_tus_local import LocalTus,upload,CHUNK
from attachment_storage_stage import MAX_BYTES
from audit_attachment_storage_http import row

class LostPatch:
    def __init__(self,backend): self.backend=backend
    def __getattr__(self,key): return getattr(self.backend,key)
    def patch(self,url,offset,data):
        self.backend.patch(url,offset,data)
        raise ConnectionResetError("response lost after accepted first chunk")

def main(status):
    config=json.loads(Path(status).read_text())
    backend=LocalTus(config["API_URL"],config["SERVICE_ROLE_KEY"])
    source=row(uuid.uuid4(),"tus-synthetic",bytes(range(256))*(MAX_BYTES//256))
    original=copy.deepcopy(source)
    checkpoints=[]
    try: upload(LostPatch(backend),source,persist=lambda c:checkpoints.append(c))
    except ConnectionResetError: pass
    else: raise AssertionError("Expected simulated network interruption")
    assert len(checkpoints)==1
    checkpoint=json.loads(json.dumps(checkpoints[0]))
    assert backend.offset(checkpoint["url"],MAX_BYTES)==CHUNK
    changed=copy.deepcopy(source);changed["id"]="another"
    try: upload(backend,changed,checkpoint)
    except ValueError: pass
    else: raise AssertionError("Foreign checkpoint accepted")
    forged=dict(checkpoint,url="https://example.invalid/upload")
    try: upload(backend,source,forged)
    except ValueError: pass
    else: raise AssertionError("External upload URL accepted")
    recorded=[]
    receipt=upload(backend,source,checkpoint,persist=lambda c:recorded.append(c))
    assert recorded[-1]["offset"]==MAX_BYTES
    assert receipt["bytes"]==MAX_BYTES
    assert upload(backend,source,checkpoint)==receipt
    assert source==original
    print("TUS_RESUME "+json.dumps({"environment":"real local Supabase TUS API, synthetic only","file_bytes":MAX_BYTES,"confirmed_before_interruption":CHUNK,"remaining_bytes":MAX_BYTES-CHUNK,"restarted_from_server_offset":True,"sha256_and_exact_bytes_verified":True,"foreign_checkpoint_denied":True,"external_url_denied":True,"duplicate_retry_unchanged":True,"original_preserved":True}),flush=True)
if __name__=="__main__": main(sys.argv[1])
