#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""Refresh reports/drive_deep_scan_cache.json filenames for every alive folder.

tag_content_from_filenames.py derives `content` / `content_primary` from the
filenames stored in the cache, so a stale cache keeps stale tags. This script
re-lists direct children of each alive folder via Drive v3 and replaces only
that folder's entry; dead and unreachable folders keep whatever is cached.

Usage:
  python scripts/checks/refresh_deep_scan_cache.py --dry --limit 3
  python scripts/checks/refresh_deep_scan_cache.py
"""
from __future__ import annotations

import argparse
import json
import os
import pathlib
import sys
import time
import urllib.error
import urllib.parse
import urllib.request

if hasattr(sys.stdout, "reconfigure"):
    sys.stdout.reconfigure(encoding="utf-8", errors="replace")
if hasattr(sys.stderr, "reconfigure"):
    sys.stderr.reconfigure(encoding="utf-8", errors="replace")

ROOT = pathlib.Path(__file__).resolve().parents[2]
sys.path.insert(0, str(pathlib.Path(__file__).resolve().parent))
import _appsources as app

COLLECTIONS = ROOT / "collections_merged.json"
DATA_JS = ROOT / "collections-data.js"
CACHE = ROOT / "reports" / "drive_deep_scan_cache.json"

# The embedded Drive key is Origin-restricted: without this header the API
# answers 403 ACCESS_DENIED even though the key itself is valid.
ORIGIN = "https://krgame00.github.io"
USER_AGENT = "GDV-maintenance/1.0"

FIELDS = "files(id,name,mimeType,size),nextPageToken"
PAGE_SIZE = 1000


def load_items() -> list[dict]:
    if COLLECTIONS.is_file():
        return json.loads(COLLECTIONS.read_text(encoding="utf-8-sig"))
    raw = DATA_JS.read_text(encoding="utf-8-sig")
    start = raw.index("[", raw.index("XBEP_COLLECTION"))
    return json.loads(raw[start:].rstrip()[:-1])


def api_get(url: str) -> dict:
    req = urllib.request.Request(url, headers={"Origin": ORIGIN, "User-Agent": USER_AGENT})
    with urllib.request.urlopen(req, timeout=30) as r:
        return json.loads(r.read().decode("utf-8"))


def list_children(api_key: str, folder_id: str) -> tuple[list[str] | None, str | None]:
    names: list[str] = []
    page = None
    for _ in range(200):
        q = urllib.parse.quote(f"'{folder_id}' in parents and trashed=false")
        url = (f"https://www.googleapis.com/drive/v3/files?q={q}&fields={FIELDS}"
               f"&pageSize={PAGE_SIZE}&key={urllib.parse.quote(api_key)}")
        if page:
            url += "&pageToken=" + urllib.parse.quote(page)
        try:
            j = api_get(url)
        except urllib.error.HTTPError as e:
            return None, f"http {e.code}"
        except Exception as e:
            return None, f"{type(e).__name__}: {e}"
        names.extend(f.get("name") or "" for f in j.get("files", []))
        page = j.get("nextPageToken")
        if not page:
            break
    return names, None


def main() -> int:
    ap = argparse.ArgumentParser(description="รีเฟรชรายชื่อไฟล์ในแคช deep scan")
    ap.add_argument("--api-key", default=None, help="Google Drive API key (AIza...)")
    ap.add_argument("--limit", type=int, default=0, help="ทำแค่ N โฟลเดอร์แรก (0=ทั้งหมด)")
    ap.add_argument("--delay", type=float, default=0.12, help="ดีเลย์ระหว่างรีเควส (วินาที)")
    ap.add_argument("--dry", action="store_true", help="ดึงและสรุป แต่ไม่เขียนไฟล์")
    args = ap.parse_args()

    api_key = (args.api_key or os.environ.get("GDRIVE_API_KEY")
               or os.environ.get("GOOGLE_DRIVE_API_KEY") or app.default_api_key())
    if not api_key:
        print("ยังไม่มี API key")
        print("  ใส่แบบนี้: python scripts/checks/refresh_deep_scan_cache.py --api-key AIza...")
        print("  หรือ: set GDRIVE_API_KEY=AIzaSyXXXX && python scripts/checks/refresh_deep_scan_cache.py")
        return 2

    items = load_items()
    folders = [i for i in items if i.get("kind") == "folder" and not i.get("dead")]
    if args.limit:
        folders = folders[:args.limit]

    cache: dict = {}
    if CACHE.is_file():
        cache = json.loads(CACHE.read_text(encoding="utf-8"))

    print(f"รีเฟรช {len(folders)} โฟลเดอร์ (alive folders) -> {CACHE}")
    ok = failed = 0
    for n, it in enumerate(folders, 1):
        iid = it["id"]
        names, err = list_children(api_key, iid)
        if names is None:
            failed += 1
            print(f"[{n}/{len(folders)}] ERR {iid} {err} | {str(it.get('title'))[:44]}", flush=True)
        else:
            ok += 1
            cache[iid] = {
                "date": it.get("date"),
                "title": it.get("title"),
                "fileCount": len(names),
                "files": names,
            }
            print(f"[{n}/{len(folders)}] OK  {iid} files={len(names):4d} | {str(it.get('title'))[:44]}", flush=True)
        if n < len(folders):
            time.sleep(args.delay)

    print(f"\nสรุป: ok {ok}/{len(folders)}, error {failed}, cache total {len(cache)} entries")

    if args.dry:
        print("DRY RUN — no files written")
        return 0

    sys.path.insert(0, str(ROOT / "scripts" / "shared"))
    from collection_io import atomic_write_text
    atomic_write_text(CACHE, json.dumps(cache, ensure_ascii=False), encoding="utf-8", validate_json=True)
    print(f"เขียน {CACHE}")
    return 0 if failed == 0 else 1


if __name__ == "__main__":
    raise SystemExit(main())
