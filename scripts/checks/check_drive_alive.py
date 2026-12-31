import os, pathlib, re, json, time, sys
import urllib.request, urllib.error, urllib.parse
if hasattr(sys.stdout, "reconfigure"):
    sys.stdout.reconfigure(encoding="utf-8", errors="replace")
if hasattr(sys.stderr, "reconfigure"):
    sys.stderr.reconfigure(encoding="utf-8", errors="replace")
ROOT = pathlib.Path(__file__).resolve().parents[2]
sys.path.insert(0, str(pathlib.Path(__file__).resolve().parent))
import _appsources as app

DATA_FILE = ROOT / "collections-data.js"


def redact_secret(text, api_key=""):
    out = str(text or "")
    if api_key:
        out = out.replace(str(api_key), "REDACTED")
    out = re.sub(r"(?i)(key=)[^&\s'\"]+", r"\1REDACTED", out)
    return out


def build_drive_check_url(did, api_key):
    safe_id = urllib.parse.quote(str(did), safe="")
    safe_key = urllib.parse.quote(str(api_key), safe="")
    return f"https://www.googleapis.com/drive/v3/files/{safe_id}?fields=id,name,mimeType,trashed&key={safe_key}"


def check_drive(ids, api_key):
    import concurrent.futures
    results = {}

    def fetch(did):
        url = build_drive_check_url(did, api_key)
        for attempt in range(2):
            try:
                with urllib.request.urlopen(url, timeout=12) as r:
                    j = json.loads(r.read().decode())
                    return (did, {"ok": True, "name": j.get("name"), "mime": j.get("mimeType"), "trashed": j.get("trashed")})
            except urllib.error.HTTPError as e:
                body = redact_secret(e.read().decode(errors="ignore"), api_key)[:500]
                code = e.code
                if code == 403 and "rateLimit" in body.lower() and attempt == 0:
                    time.sleep(2)
                    continue
                return (did, {"ok": False, "code": code, "body": body[:300]})
            except Exception as e:
                if attempt == 0:
                    time.sleep(1)
                    continue
                return (did, {"ok": False, "code": 0, "body": redact_secret(e, api_key)[:300]})
        return (did, {"ok": False, "code": 0, "body": "unknown"})

    with concurrent.futures.ThreadPoolExecutor(max_workers=12) as ex:
        futs = {ex.submit(fetch, did): did for did in ids}
        done = 0
        for fut in concurrent.futures.as_completed(futs):
            did, res = fut.result()
            results[did] = res
            done += 1
            if done % 30 == 0 or done == len(ids):
                ok = sum(1 for v in results.values() if v.get("ok") and not v.get("trashed"))
                dead = len(results) - ok
                print(f"  {done}/{len(ids)} alive {ok} dead {dead}")
            time.sleep(0.04)  # gentle
    return results


def main():
    api_key = app.default_api_key()
    mega_map_path = ROOT / "reports/drive_mega_map.json"
    mega_map = json.loads(mega_map_path.read_text(encoding="utf-8")) if mega_map_path.exists() else {}

    m = re.search(r"const XBEP_COLLECTION = (\[.*?\]);", DATA_FILE.read_text(encoding="utf-8"), flags=re.DOTALL)
    coll = json.loads(m.group(1))
    ids = [c["id"] for c in coll]
    key_source = "env" if (os.environ.get("GDRIVE_API_KEY", "").strip() or os.environ.get("GOOGLE_DRIVE_API_KEY", "").strip()) else "app-default"
    print(f"Drive check {len(ids)} ids (key source: {key_source})")

    drive_res = check_drive(ids, api_key)
    out = ROOT / "reports/drive_alive_report.json"
    shared_dir = ROOT / "scripts" / "shared"
    if shared_dir.is_dir():
        sys.path.insert(0, str(shared_dir))
    from collection_io import atomic_write_text
    atomic_write_text(out, json.dumps(drive_res, ensure_ascii=False, indent=2), encoding="utf-8", validate_json=True)
    alive = sum(1 for v in drive_res.values() if v.get("ok") and not v.get("trashed"))
    dead = len(drive_res) - alive
    print(f"\nDrive DONE alive {alive} dead {dead} saved {out}")
    from collections import Counter
    codes = Counter((v.get("code") for v in drive_res.values() if not v.get("ok")))
    print("dead codes", dict(codes))
    print(f"MEGA map {len(mega_map)} to check next")


if __name__ == "__main__":
    main()
