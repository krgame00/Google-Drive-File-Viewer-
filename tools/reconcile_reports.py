#!/usr/bin/env python3
"""Read-only reconciliation report for catalog data vs Drive/MEGA report maps.

Exits non-zero only on conflicting non-empty URLs or alive-report drift.
Legacy orphan IDs and unverified drive_mega_map entries are reported as info.
"""
from __future__ import annotations

import json
import pathlib
import sys

if hasattr(sys.stdout, "reconfigure"):
    sys.stdout.reconfigure(encoding="utf-8", errors="replace")

ROOT = pathlib.Path(__file__).resolve().parents[1]
MERGED = ROOT / "collections_merged.json"
ALIVE_REPORT = ROOT / "reports" / "drive_alive_report.json"
MEGA_MAP = ROOT / "reports" / "drive_mega_map.json"


def reconcile(root: pathlib.Path = ROOT) -> dict:
    coll = json.loads((root / "collections_merged.json").read_text(encoding="utf-8"))
    by_id = {c["id"]: c for c in coll if c.get("id")}
    result: dict = {
        "collection_count": len(coll),
        "unique_ids": len(by_id),
        "duplicate_ids": len(coll) - len(by_id),
        "alive_report_total": 0,
        "alive_report_orphans": 0,
        "alive_status_drift": 0,
        "mega_map_total": 0,
        "mega_map_orphans": 0,
        "mega_unmerged_in_collection": 0,
        "mega_conflicting_urls": 0,
    }

    alive_path = root / "reports" / "drive_alive_report.json"
    if alive_path.is_file():
        alive_rep = json.loads(alive_path.read_text(encoding="utf-8"))
        result["alive_report_total"] = len(alive_rep)
        result["alive_report_orphans"] = sum(1 for k in alive_rep if k not in by_id)
        for cid, item in by_id.items():
            rec = alive_rep.get(cid)
            if not rec:
                continue
            if rec.get("ok") and not rec.get("trashed"):
                expected_dead = False
            elif rec.get("trashed") is True or (not rec.get("ok") and rec.get("code") in (404, 410)):
                expected_dead = True
            else:
                continue
            if bool(item.get("dead")) != expected_dead:
                result["alive_status_drift"] += 1

    mega_path = root / "reports" / "drive_mega_map.json"
    if mega_path.is_file():
        mega_map = json.loads(mega_path.read_text(encoding="utf-8"))
        result["mega_map_total"] = len(mega_map)
        for k, v in mega_map.items():
            if k not in by_id:
                result["mega_map_orphans"] += 1
            else:
                cur = by_id[k].get("mega_url")
                if not cur:
                    result["mega_unmerged_in_collection"] += 1
                elif cur != v:
                    result["mega_conflicting_urls"] += 1

    return result


def main() -> int:
    stats = reconcile(ROOT)
    print(json.dumps(stats, ensure_ascii=False, indent=2))
    errors = []
    if stats["duplicate_ids"]:
        errors.append(f"duplicate_ids={stats['duplicate_ids']}")
    if stats["alive_status_drift"]:
        errors.append(f"alive_status_drift={stats['alive_status_drift']}")
    if stats["mega_conflicting_urls"]:
        errors.append(f"mega_conflicting_urls={stats['mega_conflicting_urls']}")
    if errors:
        print("RECONCILE FAIL: " + ", ".join(errors), file=sys.stderr)
        return 1
    print(
        f"RECONCILE OK (info: mega_map_orphans={stats['mega_map_orphans']}, "
        f"mega_unmerged_in_collection={stats['mega_unmerged_in_collection']})"
    )
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
