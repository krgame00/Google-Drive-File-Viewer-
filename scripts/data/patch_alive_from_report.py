import pathlib, re, json
ROOT = pathlib.Path(__file__).resolve().parents[2]
DATA_FILE = (ROOT / "collections-data.js")
REPORT = (ROOT / "reports/drive_alive_report.json")
if not REPORT.exists():
    print("no report"); raise SystemExit(1)
rep = json.loads(REPORT.read_text(encoding="utf-8"))
s = DATA_FILE.read_text(encoding="utf-8")
m = re.search(r"const XBEP_COLLECTION = (\[.*?\]);", s, flags=re.DOTALL)
coll = json.loads(m.group(1))
changed=0
skipped_uncertain=0
for c in coll:
    did=c.get("id")
    r=rep.get(did)
    if not r: continue

    # Only mark a link dead on a successful response that says it is trashed,
    # or a definitive not-found/gone response. Quota, permission and network
    # errors are inconclusive; preserve the previous record instead of
    # turning a transient check failure into a false dead link.
    if r.get("ok") and not r.get("trashed"):
        alive = True
    elif r.get("trashed") is True or (not r.get("ok") and r.get("code") in (404, 410)):
        alive = False
    else:
        skipped_uncertain += 1
        continue

    was_dead = bool(c.get("dead"))
    now_dead = not alive
    if was_dead != now_dead:
        changed+=1
    c["dead"]=now_dead
    if now_dead:
        c["dead_status"]=r.get("code",404)
        c["drive_name"]=None
    else:
        c["dead_status"]=None
        # keep drive_name from report if we have it
        if r.get("name"):
            c["drive_name"]=r["name"]
            # try extract date
            import re as re2
            dm=re2.search(r"\d{1,2}\.\d{1,2}\.\d{2}", r["name"] or "")
            c["drive_date_in_name"]=dm.group(0) if dm else None
# write back
new_full = "const XBEP_COLLECTION = " + json.dumps(coll, ensure_ascii=False) + ";"
s2 = s[:m.start()] + new_full + s[m.end():]
# อัปเดตป้ายวันตรวจสถานะที่การ์ดคลังแสดง (COLL_CHECKED_AT ใน collections-data.js)
import datetime
tz_bkk = datetime.timezone(datetime.timedelta(hours=7))
now = datetime.datetime.now(tz_bkk)
THAI_MONTHS = ["ม.ค.","ก.พ.","มี.ค.","เม.ย.","พ.ค.","มิ.ย.","ก.ค.","ส.ค.","ก.ย.","ต.ค.","พ.ย.","ธ.ค."]
stamp = f'{now.day} {THAI_MONTHS[now.month-1]} {str(now.year+543)[-2:]} ({now.hour:02d}:{now.minute:02d} น.)'
s2, nsub = re.subn(r'const COLL_CHECKED_AT = ".*?";', f'const COLL_CHECKED_AT = "{stamp}";', s2)
if nsub == 1:
    print(f"check time -> {stamp}")
else:
    print(f"WARN: COLL_CHECKED_AT not updated (found {nsub})")

import os, sys as _sys
_SHARED_DIR = ROOT / "scripts" / "shared"
if _SHARED_DIR.is_dir():
    _sys.path.insert(0, str(_SHARED_DIR))
try:
    from collection_io import atomic_write_text as _atomic_write_text
except ImportError:
    def _atomic_write_text(target, content, encoding="utf-8", validate_json=False):
        dest = pathlib.Path(target)
        tmp = dest.with_name(f"{dest.name}.tmp.{os.getpid()}")
        try:
            tmp.write_text(content, encoding=encoding)
            if validate_json:
                json.loads(tmp.read_text(encoding=encoding))
            tmp.replace(dest)
        except Exception:
            try:
                tmp.unlink(missing_ok=True)
            except OSError:
                pass
            raise
        return dest

_atomic_write_text(DATA_FILE, s2, encoding="utf-8")

# Keep the standalone JSON dataset in sync immediately; do not depend on the
# daily wrapper to run `node tools/collection_data.js extract` afterward.
# Write to a sibling temporary file and replace atomically so a failed write
# cannot leave a truncated JSON file behind.
JSON_FILE = ROOT / "collections_merged.json"
_atomic_write_text(JSON_FILE, json.dumps(coll, ensure_ascii=False, indent=2) + "\n", encoding="utf-8", validate_json=True)

print(f"synced {len(coll)} records -> {JSON_FILE.name}")
print(f"uncertain results skipped {skipped_uncertain}")
print(f"patched {changed} changed, total {len(coll)} dead {sum(1 for c in coll if c.get('dead'))} alive {sum(1 for c in coll if not c.get('dead'))}")
# also save summary
alive=sum(1 for c in coll if not c.get("dead"))
dead=len(coll)-alive
print(f"alive {alive} dead {dead}")
