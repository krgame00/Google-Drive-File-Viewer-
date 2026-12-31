#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
สแกนขนาดและข้อมูลวิดีโอของแต่ละรายการในคลัง แล้วเขียน reports/media_meta.json

รัน:
  set GDRIVE_API_KEY=AIza...
  python scripts/checks/scan_media_metadata.py
  python scripts/checks/scan_media_metadata.py --limit 5 --dry

ค่า key อ่านจาก --api-key ก่อน แล้วจึงจาก GDRIVE_API_KEY / GOOGLE_DRIVE_API_KEY
ไม่เขียน key ลงไฟล์ใด ๆ

ผลลัพธ์ต่อรายการ (id):
  bytes, file_count, video_count, photo_count, other_count,
  max_width, max_height, total_video_secs, vertical_videos,
  videos[] (name,width,height,secs,bytes), errors[]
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
DEFAULT_OUT = ROOT / "reports" / "media_meta.json"

ORIGIN = "https://krgame00.github.io"
USER_AGENT = "GDV-maintenance/1.0"

FOLDER_MIME = "application/vnd.google-apps.folder"
FIELDS = ("files(id,name,mimeType,size,videoMediaMetadata(width,height,durationMillis)),"
          "nextPageToken")
PAGE_SIZE = 1000


def load_items() -> list[dict]:
    """อ่านรายการคลังจาก collections_merged.json ก่อน ถ้าไม่มีค่อยอ่านจาก JS"""
    if COLLECTIONS.is_file():
        return json.loads(COLLECTIONS.read_text(encoding="utf-8-sig"))
    raw = DATA_JS.read_text(encoding="utf-8-sig")
    start = raw.index("[", raw.index("XBEP_COLLECTION"))
    return json.loads(raw[start:].rstrip()[:-1])


def api_get(url: str) -> dict:
    req = urllib.request.Request(url, headers={"Origin": ORIGIN, "User-Agent": USER_AGENT})
    with urllib.request.urlopen(req, timeout=30) as r:
        return json.loads(r.read().decode())


def list_children(api_key: str, folder_id: str, delay: float) -> tuple[list[dict] | None, str | None]:
    files: list[dict] = []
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
        except Exception as e:  # network/timeout
            return None, f"{type(e).__name__}: {e}"
        files.extend(j.get("files", []))
        page = j.get("nextPageToken")
        if not page:
            break
        time.sleep(delay)
    return files, None


def scan(api_key: str, item_id: str, is_file: bool, delay: float,
         max_depth: int, res: dict, depth: int = 0) -> None:
    if depth == 0 and is_file:
        url = (f"https://www.googleapis.com/drive/v3/files/{urllib.parse.quote(item_id)}"
               f"?fields=id,name,mimeType,size,videoMediaMetadata(width,height,durationMillis)"
               f"&key={urllib.parse.quote(api_key)}")
        try:
            collect([api_get(url)], res)
        except urllib.error.HTTPError as e:
            res["errors"].append(f"http {e.code}")
        except Exception as e:
            res["errors"].append(f"{type(e).__name__}: {e}")
        return

    if depth > max_depth:
        res["truncated"] = True
        return

    children, err = list_children(api_key, item_id, delay)
    if children is None:
        res["errors"].append(f"depth{depth}: {err}")
        return

    subfolders = []
    for f in children:
        if f.get("mimeType") == FOLDER_MIME:
            subfolders.append(f)
        else:
            collect([f], res)

    for f in subfolders:
        scan(api_key, f["id"], False, delay, max_depth, res, depth + 1)


def collect(files: list[dict], res: dict) -> None:
    for f in files:
        mime = f.get("mimeType") or ""
        size = f.get("size")
        if size:
            try:
                res["bytes"] += int(size)
            except ValueError:
                pass
        if mime.startswith("video/"):
            res["video_count"] += 1
            meta = f.get("videoMediaMetadata") or {}
            w = int(meta.get("width") or 0)
            h = int(meta.get("height") or 0)
            ms = int(meta.get("durationMillis") or 0)
            secs = round(ms / 1000.0, 2)
            res["total_video_secs"] = round(res["total_video_secs"] + secs, 2)
            if w and h:
                if h > w:
                    res["vertical_videos"] += 1
                if h > res["max_height"] or (h == res["max_height"] and w > res["max_width"]):
                    res["max_width"], res["max_height"] = w, h
            res["videos"].append({"name": f.get("name"), "w": w, "h": h,
                                  "secs": secs, "bytes": int(size) if size else 0})
        elif mime.startswith("image/"):
            res["photo_count"] += 1
        else:
            res["other_count"] += 1
        res["file_count"] += 1


def empty_result() -> dict:
    return {
        "bytes": 0, "file_count": 0, "video_count": 0, "photo_count": 0,
        "other_count": 0, "max_width": 0, "max_height": 0,
        "total_video_secs": 0.0, "vertical_videos": 0, "videos": [],
        "errors": [], "truncated": False,
    }


def main() -> int:
    ap = argparse.ArgumentParser(description="สแกนขนาด/ความละเอียดวิดีโอในคลัง Drive")
    ap.add_argument("--api-key", default=None, help="Google Drive API key (AIza...)")
    ap.add_argument("--limit", type=int, default=0, help="สแกนแค่ N รายการแรก (0=ทั้งหมด)")
    ap.add_argument("--delay", type=float, default=0.12, help="ดีเลย์ระหว่างรีเควส (วินาที)")
    ap.add_argument("--max-depth", type=int, default=4, help="ความลึกโฟลเดอร์สูงสุด")
    ap.add_argument("--alive-only", action="store_true", default=True,
                    help="ข้ามรายการที่ dead แล้ว (ค่าเริ่มต้น)")
    ap.add_argument("--include-dead", dest="alive_only", action="store_false")
    ap.add_argument("--out", default=str(DEFAULT_OUT))
    ap.add_argument("--resume", action="store_true", help="ใช้ผลเดิมที่มีอยู่ ข้าม id ที่สแกนแล้ว")
    ap.add_argument("--dry", action="store_true", help="สแกนและสรุป แต่ไม่เขียนไฟล์")
    args = ap.parse_args()

    api_key = (args.api_key or os.environ.get("GDRIVE_API_KEY")
               or os.environ.get("GOOGLE_DRIVE_API_KEY"))
    if not api_key:
        api_key = app.default_api_key()
    if not api_key:
        print("ยังไม่มี API key")
        print("  ใส่แบบนี้: python scripts/checks/scan_media_metadata.py --api-key AIza... ")
        print("  หรือ: set GDRIVE_API_KEY=AIzaSyXXXX && python scripts/checks/scan_media_metadata.py")
        return 2

    out_path = pathlib.Path(args.out)
    existing: dict = {}
    if args.resume and out_path.is_file():
        try:
            existing = json.loads(out_path.read_text(encoding="utf-8")).get("items", {})
        except Exception:
            existing = {}

    items = load_items()
    if args.alive_only:
        items = [i for i in items if not i.get("dead")]
    if args.limit:
        items = items[:args.limit]

    print(f"สแกน {len(items)} รายการ (alive_only={args.alive_only}) -> {out_path}")

    result: dict[str, dict] = {}
    for n, it in enumerate(items, 1):
        iid = it["id"]
        if iid in existing and existing[iid].get("file_count") is not None \
                and not existing[iid].get("errors"):
            result[iid] = existing[iid]
            continue
        res = empty_result()
        scan(api_key, iid, it.get("kind") == "file", args.delay, args.max_depth, res)
        res["title"] = it.get("title")
        res["date"] = it.get("date")
        result[iid] = res
        flag = "OK " if not res["errors"] else "ERR"
        print(f"[{n}/{len(items)}] {flag} {iid} files={res['file_count']:4d} "
              f"videos={res['video_count']:3d} {res['max_width']}x{res['max_height']} "
              f"{res['bytes']/1024**2:9.1f} MB | {str(it.get('title'))[:44]}", flush=True)

    ok = sum(1 for r in result.values() if not r["errors"])
    print(f"\nสรุป: {ok}/{len(result)} รายการไม่มี error")
    tot_videos = sum(r["video_count"] for r in result.values())
    tot_bytes = sum(r["bytes"] for r in result.values())
    print(f"รวม {tot_videos} วิดีโอ, {tot_bytes/1024**3:.2f} GiB")

    if args.dry:
        print("DRY RUN — no files written")
        return 0

    out_path.parent.mkdir(parents=True, exist_ok=True)
    payload = {
        "generated_by": "scripts/checks/scan_media_metadata.py",
        "alive_only": args.alive_only,
        "max_depth": args.max_depth,
        "item_count": len(result),
        "items": result,
    }
    sys.path.insert(0, str(ROOT / "scripts" / "shared"))
    from collection_io import atomic_write_text
    atomic_write_text(out_path, json.dumps(payload, ensure_ascii=False, indent=1), encoding="utf-8", validate_json=True)
    print(f"เขียน {out_path}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
