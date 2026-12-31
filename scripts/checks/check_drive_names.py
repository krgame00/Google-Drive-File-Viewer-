#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
ตรวจชื่อโฟลเดอร์จริงจาก Google Drive API (stdlib only, no requests dependency).
รัน: python scripts/checks/check_drive_names.py  (หรือตั้ง env GDRIVE_API_KEY)
"""
import argparse
import json
import os
import pathlib
import re
import sys
import time
import urllib.error
import urllib.parse
import urllib.request

ROOT = pathlib.Path(__file__).resolve().parents[2]
COLLECTIONS = ROOT / "collections_merged.json"
sys.path.insert(0, str(ROOT / "scripts" / "shared"))
from collection_io import atomic_write_text, build_drive_url, redact_secret


def load_ids():
    return json.loads(COLLECTIONS.read_text(encoding="utf-8"))


def build_drive_name_url(fid, api_key):
    safe_id = urllib.parse.quote(str(fid), safe="")
    return build_drive_url(
        f"/files/{safe_id}",
        {"fields": "id,name,mimeType,modifiedTime"},
        api_key=api_key,
    )


def build_list_children_url(folder_id, api_key):
    return build_drive_url(
        "/files",
        {
            "q": f"'{folder_id}' in parents and trashed=false",
            "fields": "files(id,name,mimeType)",
            "pageSize": "10",
        },
        api_key=api_key,
    )


def fetch_name(api_key, fid, is_file=False):
    url = build_drive_name_url(fid, api_key)
    try:
        with urllib.request.urlopen(url, timeout=15) as r:
            j = json.loads(r.read().decode("utf-8"))
            return {
                "ok": True,
                "name": j.get("name"),
                "mime": j.get("mimeType"),
                "modified": j.get("modifiedTime"),
            }
    except urllib.error.HTTPError as e:
        raw_err = redact_secret(e.read().decode("utf-8", errors="ignore"), api_key)[:500]
        try:
            err_obj = json.loads(raw_err)
        except json.JSONDecodeError:
            err_obj = {"error": raw_err}
        return {"ok": False, "status": e.code, "error": err_obj, "status_text": raw_err[:300]}
    except Exception as e:
        msg = redact_secret(e, api_key)[:300]
        return {"ok": False, "status": 0, "error": {"error": msg}, "status_text": msg}


def list_children(api_key, folder_id):
    url = build_list_children_url(folder_id, api_key)
    try:
        with urllib.request.urlopen(url, timeout=15) as r:
            return json.loads(r.read().decode("utf-8")).get("files", [])
    except Exception:
        return None


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--api-key", default=None, help="Google Drive API key")
    ap.add_argument("--limit", type=int, default=0, help="ตรวจแค่ N ตัวแรก (0=ทั้งหมด)")
    ap.add_argument("--delay", type=float, default=0.12, help="ดีเลย์ระหว่างรีเควส")
    ap.add_argument("--out", default=str(ROOT / "reports" / "drive_names_report.json"))
    args = ap.parse_args()

    api_key = args.api_key or os.environ.get("GDRIVE_API_KEY") or os.environ.get("GOOGLE_DRIVE_API_KEY")
    if not api_key or api_key.strip().startswith("AIzaSy..."):
        print("ยังไม่มี API key จริง (ตั้ง GDRIVE_API_KEY หรือ --api-key)")
        sys.exit(2)

    key_source = "arg" if args.api_key else "env"
    items = load_ids()
    if args.limit:
        items = items[:args.limit]
    print(f"ตรวจ {len(items)} ids (key source: {key_source})")

    report = []
    empty = []
    no_name_match = []
    ok = 0
    fail = 0
    for i, it in enumerate(items, 1):
        fid = it["id"]
        if i > 1:
            time.sleep(args.delay)
        res = fetch_name(api_key, fid, it["kind"] == "file")
        entry = {
            "idx": i,
            "id": fid,
            "kind": it["kind"],
            "parsed_date": it["date"],
            "parsed_title": it["title"],
            "source": it.get("source"),
            "approx": it.get("approx"),
        }
        if res["ok"]:
            entry["drive_name"] = res["name"]
            entry["mime"] = res["mime"]
            entry["modified"] = res["modified"]
            m = re.search(r"(\d{1,2}\.\d{1,2}\.\d{2})", res["name"] or "")
            entry["name_date"] = m.group(1) if m else None
            if entry["name_date"] and entry["name_date"] != it["date"] and it["date"] != "ไม่ระบุ":
                entry["date_mismatch"] = True
            children = list_children(api_key, fid) if res["mime"] == "application/vnd.google-apps.folder" else None
            if children is not None:
                entry["children_count"] = len(children)
                entry["children_sample"] = [c["name"] for c in children[:3]]
                if len(children) == 0:
                    empty.append(entry)
                    entry["empty"] = True
            ok += 1
            if not m and res["mime"] == "application/vnd.google-apps.folder":
                no_name_match.append(entry)
        else:
            entry["error"] = res["error"]
            entry["status"] = res["status"]
            fail += 1

        report.append(entry)
        if i % 20 == 0 or i == len(items):
            print(f"  {i}/{len(items)} ok={ok} fail={fail} empty={len(empty)} no-date-name={len(no_name_match)}")

        if fail >= 3 and ok == 0:
            print("\nดูเหมือน API key ไม่ถูกต้อง (fail 3 ครั้งติด ไม่สำเร็จเลย) หยุด")
            break

    out = pathlib.Path(args.out)
    atomic_write_text(out, json.dumps(report, ensure_ascii=False, indent=2), encoding="utf-8", validate_json=True)
    print(f"\nเสร็จ: เขียน {out} ({len(report)} รายการ)")
    print(f"   สำเร็จ {ok} / ล้ม {fail} / โฟลเดอร์ว่าง {len(empty)} / ชื่อไม่มีวันที่ {len(no_name_match)}")


if __name__ == "__main__":
    main()
