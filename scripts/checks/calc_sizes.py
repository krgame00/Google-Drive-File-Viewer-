#!/usr/bin/env python3
"""Calculate Google Drive folder sizes across alive items in collections_merged.json.

Reads the Drive API key from --api-key, GDRIVE_API_KEY, or GOOGLE_DRIVE_API_KEY.
Never stores API keys in source files.
"""
import argparse
import json
import os
import pathlib
import sys
import time
import urllib.parse
import urllib.request
from collections import defaultdict

ROOT = pathlib.Path(__file__).resolve().parents[2]


def month_key(d):
    if d == "ไม่ระบุ":
        return "ไม่ระบุ"
    p = d.split(".")
    return f"{p[1]}.{p[2]}"


def list_children(api_key, fid):
    files = []
    page = None
    encoded_key = urllib.parse.quote(api_key)
    for _ in range(30):
        q = urllib.parse.quote(f"'{fid}' in parents and trashed=false")
        url = (
            f"https://www.googleapis.com/drive/v3/files?q={q}"
            f"&fields=files(id,name,mimeType,size),nextPageToken&pageSize=1000&key={encoded_key}"
        )
        if page:
            url += "&pageToken=" + urllib.parse.quote(page)
        try:
            with urllib.request.urlopen(url, timeout=25) as r:
                j = json.loads(r.read().decode())
        except Exception as e:
            return None, str(e)
        files.extend(j.get("files", []))
        page = j.get("nextPageToken")
        if not page:
            break
        time.sleep(0.08)
    return files, None


def folder_size_recursive(api_key, fid, depth=0, max_depth=4):
    if depth > max_depth:
        return 0, 0
    children, err = list_children(api_key, fid)
    if children is None:
        return None, err
    total = 0
    cnt = 0
    for f in children:
        if f.get("mimeType") == "application/vnd.google-apps.folder":
            sub_total, sub_cnt = folder_size_recursive(api_key, f["id"], depth + 1, max_depth)
            if sub_total is None:
                return None, sub_cnt
            total += sub_total
            cnt += sub_cnt
        else:
            try:
                total += int(f.get("size") or 0)
            except Exception:
                pass
            cnt += 1
    return total, cnt


def main(argv=None):
    ap = argparse.ArgumentParser(description="Calculate Google Drive folder sizes for alive collection items.")
    ap.add_argument("--api-key", default=None, help="Google Drive API key (or set GDRIVE_API_KEY / GOOGLE_DRIVE_API_KEY)")
    args = ap.parse_args(argv)

    api_key = (
        args.api_key
        or os.environ.get("GDRIVE_API_KEY")
        or os.environ.get("GOOGLE_DRIVE_API_KEY")
    )
    if not api_key:
        print("ยังไม่มี API key", file=sys.stderr)
        print("  ใส่แบบนี้: python scripts/checks/calc_sizes.py --api-key YOUR_KEY", file=sys.stderr)
        print("  หรือ: set GDRIVE_API_KEY=YOUR_KEY && python scripts/checks/calc_sizes.py", file=sys.stderr)
        return 2

    merged = json.loads((ROOT / "collections_merged.json").read_text(encoding="utf-8"))
    alive = [x for x in merged if not x.get("dead")]

    groups = defaultdict(list)
    for it in alive:
        groups[month_key(it["date"])].append(it)

    report = {}
    out_txt = []
    for mkey in sorted(groups, key=lambda x: (99, 99) if x == "ไม่ระบุ" else (int(x.split(".")[1]), int(x.split(".")[0]))):
        items = groups[mkey]
        out_txt.append(f"\n== {mkey} — {len(items)} โฟลเดอร์ ==")
        m_total = 0
        m_cnt = 0
        m_err = 0
        for i, it in enumerate(items, 1):
            fid = it["id"]
            print(f"[{mkey} {i}/{len(items)}] {fid} {it['date']}", flush=True)
            sz, cnt = folder_size_recursive(api_key, fid)
            if sz is None:
                print(f"  ERR {cnt}", flush=True)
                m_err += 1
                report[fid] = {"error": cnt, "date": it["date"]}
            else:
                m_total += sz
                m_cnt += cnt
                report[fid] = {"size": sz, "count": cnt, "date": it["date"]}
                print(f"  -> {cnt} files {sz/1024/1024:.1f} MB", flush=True)
            time.sleep(0.18)
            if i % 10 == 0:
                (ROOT / "reports/sizes_progress.json").write_text(
                    json.dumps(report, ensure_ascii=False, indent=2), encoding="utf-8"
                )
        out_txt.append(f"รวม {mkey}: {m_cnt} ไฟล์  {m_total/1024/1024/1024:.2f} GB  ({m_total} bytes)  err {m_err}")
        print(out_txt[-1], flush=True)

    grand_total = sum(v.get("size", 0) for v in report.values())
    grand_cnt = sum(v.get("count", 0) for v in report.values())
    out_txt.append(f"\n=== รวมทั้งหมด {len(alive)} โฟลเดอร์ ===")
    out_txt.append(f"{grand_cnt} ไฟล์  {grand_total/1024/1024/1024:.2f} GB")
    for line in out_txt:
        print(line)

    (ROOT / "reports/sizes_report.json").write_text(
        json.dumps(report, ensure_ascii=False, indent=2), encoding="utf-8"
    )
    (ROOT / "reports/sizes_report.txt").write_text("\n".join(out_txt), encoding="utf-8")

    month_summary = {}
    for mkey, items in groups.items():
        s = sum(report.get(it["id"], {}).get("size", 0) for it in items)
        c = sum(report.get(it["id"], {}).get("count", 0) for it in items)
        month_summary[mkey] = {"folders": len(items), "files": c, "bytes": s, "gb": round(s / 1024 / 1024 / 1024, 2)}
    (ROOT / "reports/sizes_by_month.json").write_text(
        json.dumps(month_summary, ensure_ascii=False, indent=2), encoding="utf-8"
    )
    print("\nSaved sizes_report.json / txt / by_month")
    return 0


if __name__ == "__main__":
    sys.exit(main())
