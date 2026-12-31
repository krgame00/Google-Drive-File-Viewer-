#!/usr/bin/env python3
"""Auto-tag collection items with a normalized `category` array.

Derives categories ONLY from fields already present in collections-data.js, so
the result is deterministic and reviewable. Idempotent: re-running overwrites
`category` rather than appending duplicates.

Category vocabulary (ordered, first match sets `category_primary`):
  squirt        squirting == true      -> 💦 squirt content (hand-set)
  solo          solo_squirt == true    -> solo post marker (NOT squirt)
  event         event not null and != 0 -> numbered event release
  single_file   kind == "file"          -> bare file, not a folder
  dead          dead == true            -> link verified dead
  approx        approx == true          -> event number inferred, unconfirmed
  mega          mega_url present        -> mirrored on MEGA
  mega_unchecked mega_url and mega_dead is None -> MEGA link never probed
  od            od_url present          -> mirrored on OneDrive
  mf            mf_url present          -> mirrored on MediaFire
  merge         dup_posts present       -> one Drive id seen in several source batches
  event0        event == 0              -> event number unknown, not event zero

Media categories (appended last, so `category_primary` and UI sort are unaffected).
They come from `reports/media_meta.json`, produced by
`scripts/checks/scan_media_metadata.py`, and only apply when that id has a
complete scan (no errors). Missing cache -> keep each item's existing media
categories from collections-data.js (the cache is gitignored, so CI has no
copy; dropping them there would erase the last local scan). Only an explicit
--allow-media-reset / --no-media drops them.
  uh4k           max_height >= 2000            -> 4K/UHD video present
  hd1080         1000 <= max_height < 2000     -> 1080p class
  hd720          700 <= max_height < 1000      -> 720p class
  sd            0 < max_height < 700           -> SD class
  vertical      any video taller than wide     -> 9:16 / portrait clips
  long60m       total video >= 60 min          -> long-form
  short5m       total video <= 5 min           -> short clips
  photos_only   no video, has images           -> photo set
  no_media      folder scanned but empty       -> nothing to play

Two naming traps this vocabulary avoids:
- `solo_squirt` does NOT mean squirt. It is the owner's "โพสต์เดี่ยว" marker
  (grey Solo badge). `squirting` is the real 💦 flag. Commits 5b5d3b4 (added)
  and ace00e3 (split the two apart).
- `archive` is NOT a category. It is only a `format` tag meaning "folder holds
  .zip". The `kind == "file"` items are bare .rar/.apk, so they are
  `single_file` instead.

Field semantics were read from the code that writes them, not from the names:
- `dup_posts` is written by scripts/data/merge_new_posts.py:85-86 when one Drive
  id turns up under several source post numbers, so it records a merge
  overlap, not a duplicate living in the library.
- `mega_dead` is null on all 55 MEGA links, i.e. never probed. The UI reads
  `!!c.mega_url && !c.mega_dead`, which is true for every link, so it shows a
  working MEGA button before anything has been verified. `mega_unchecked`
  marks those rows so that gap stays visible.
- `approx` items all carry `desc` ending in "ประมาณจากลำดับ": the event NUMBER
  was guessed from position, not read from the post.

Usage:
  python tools/tag_categories.py            # write collections-data.js
  python tools/tag_categories.py --dry      # report only, no write
  python tools/tag_categories.py --sample   # print one example per category
"""
from __future__ import annotations

import argparse
import collections
import json
import pathlib
import re
import sys

if hasattr(sys.stdout, "reconfigure"):
    sys.stdout.reconfigure(encoding="utf-8", errors="replace")
if hasattr(sys.stderr, "reconfigure"):
    sys.stderr.reconfigure(encoding="utf-8", errors="replace")

ROOT = pathlib.Path(__file__).resolve().parent.parent
DATA = ROOT / "collections-data.js"
MEDIA_META = ROOT / "reports" / "media_meta.json"

# Order matters: `category_primary` is the first category that matched, and it
# decides the sort group in the UI. Most specific / most actionable first.
SQUIRT, SOLO, EVENT, SINGLE_FILE = "squirt", "solo", "event", "single_file"
DEAD, APPROX, MEGA, MEGA_UNCHECKED = "dead", "approx", "mega", "mega_unchecked"
OD, MF, MERGE, EVENT0 = "od", "mf", "merge", "event0"
UH4K, HD1080, HD720, SD = "uh4k", "hd1080", "hd720", "sd"
VERTICAL, LONG60M, SHORT5M = "vertical", "long60m", "short5m"
PHOTOS_ONLY, NO_MEDIA = "photos_only", "no_media"

CATEGORY_ORDER = [SQUIRT, SOLO, EVENT, EVENT0, SINGLE_FILE, DEAD, APPROX,
                  MEGA, MEGA_UNCHECKED, OD, MF, MERGE,
                  UH4K, HD1080, HD720, SD, VERTICAL, LONG60M, SHORT5M,
                  PHOTOS_ONLY, NO_MEDIA]

CATEGORY_LABEL = {
    SQUIRT: "💦 Squirt",
    SOLO: "โพสต์เดี่ยว",
    EVENT: "อีเวนต์",
    EVENT0: "อีเวนต์ (เลขไม่ชัด)",
    SINGLE_FILE: "ไฟล์เดี่ยว",
    DEAD: "ลิงก์ตาย",
    APPROX: "เลขจากลำดับ",
    MEGA: "มีใน MEGA",
    MEGA_UNCHECKED: "MEGA ยังไม่ตรวจ",
    OD: "มีใน OneDrive",
    MF: "มีใน MediaFire",
    MERGE: "merge ทับ batch",
    UH4K: "4K/UHD",
    HD1080: "1080p",
    HD720: "720p",
    SD: "SD",
    VERTICAL: "แนวตั้ง 9:16",
    LONG60M: "ยาว 60 นาที+",
    SHORT5M: "คลิปสั้น ≤5 นาที",
    PHOTOS_ONLY: "ชุดภาพ",
    NO_MEDIA: "ไม่มีไฟล์เล่น",
}


def load_media_meta(path: pathlib.Path = MEDIA_META) -> dict[str, dict]:
    """อ่านผลสแกนขนาด/ความละเอียด; คืน {} ถ้ายังไม่มีไฟล์"""
    if not path.is_file():
        return {}
    try:
        payload = json.loads(path.read_text(encoding="utf-8"))
    except Exception:
        return {}
    return payload.get("items", {}) or {}


RE_4K_NAME = re.compile(r"(2160p|(?<![0-9])4k(?![0-9])|uhd)", re.I)
RE_1080_NAME = re.compile(r"(1080p|1080i|1920x1080|(?<![0-9])fhd(?![0-9]))", re.I)
RE_720_NAME = re.compile(r"(720p|1280x720)", re.I)
RE_HOURS = re.compile(r"(\d+(?:[.,]\d+)?)\s*(?:ชม|ชั่วโมง|hours?|hrs?)", re.I)
RE_MINUTES = re.compile(r"(\d+)\s*(?:นาที|mins?|minutes?)", re.I)
RE_SECONDS = re.compile(r"(\d+)\s*(?:วิ|วินาที|secs?|seconds?)", re.I)


def _num(text: str) -> float:
    return float(text.replace(",", "."))


def resolution_from_names(names: list[str]) -> int:
    """เดาความสูงจากชื่อไฟล์ ตอนที่ Drive ยังไม่สร้าง videoMediaMetadata

    ใช้เมื่อ `max_height == 0` เท่านั้น และคืน 0 ถ้าชื่อไม่ได้บอกอะไร
    """
    best = 0
    for name in names:
        if RE_4K_NAME.search(name):
            best = max(best, 2160)
        elif RE_1080_NAME.search(name):
            best = max(best, 1080)
        elif RE_720_NAME.search(name):
            best = max(best, 720)
    return best


def duration_from_names(names: list[str]) -> float:
    """ประมาณความยาวรวม (วินาที) จากชื่อไฟล์ เช่น `30นาที11วิ`, `1ชม.เต็ม`

    ใช้เมื่อ `total_video_secs == 0`; เป็นผลบวกของค่าที่อ่านได้ต่อไฟล์
    """
    total = 0.0
    for name in names:
        secs = 0.0
        h = RE_HOURS.search(name)
        m = RE_MINUTES.search(name)
        s = RE_SECONDS.search(name)
        if h:
            secs += _num(h.group(1)) * 3600.0
        if m:
            secs += _num(m.group(1)) * 60.0
        if s and (h or m):
            secs += _num(s.group(1))
        total += secs
    return total


def media_categories(item_id: str, meta: dict[str, dict],
                     extra_names: tuple[str, ...] = ()) -> list[str]:
    """หมวดจากข้อมูลจริงของ Drive — ข้ามรายการที่สแกนไม่สมบูรณ์"""
    stat = meta.get(item_id)
    if not stat or stat.get("errors"):
        return []
    cats: list[str] = []
    names = [str(v.get("name") or "") for v in stat.get("videos") or []]
    names.extend(n for n in extra_names if n)

    mh = int(stat.get("max_height") or 0)
    if mh == 0:
        mh = resolution_from_names(names)
    if mh >= 2000:
        cats.append(UH4K)
    elif mh >= 1000:
        cats.append(HD1080)
    elif mh >= 700:
        cats.append(HD720)
    elif mh > 0:
        cats.append(SD)

    if int(stat.get("vertical_videos") or 0) > 0:
        cats.append(VERTICAL)

    secs = float(stat.get("total_video_secs") or 0)
    if secs == 0:
        secs = duration_from_names(names)
    if secs >= 3600:
        cats.append(LONG60M)
    elif 0 < secs <= 300:
        cats.append(SHORT5M)

    videos = int(stat.get("video_count") or 0)
    photos = int(stat.get("photo_count") or 0)
    files = int(stat.get("file_count") or 0)
    if videos == 0 and photos > 0:
        cats.append(PHOTOS_ONLY)
    if files == 0:
        cats.append(NO_MEDIA)
    return cats


def load() -> tuple[str, list[dict]]:
    """Return (prefix, items). prefix is everything up to and including `[`."""
    raw = DATA.read_text(encoding="utf-8-sig")
    key = raw.index("XBEP_COLLECTION")
    start = raw.index("[", key)
    stripped = raw[start:].rstrip()
    assert stripped.endswith(";"), "expected trailing semicolon after the array"
    body = stripped[:-1]
    # keep the original declaration + comments, and the opening bracket, verbatim
    return raw[: start + 1], json.loads(body)


def tag(item: dict, media: dict[str, dict] | None = None) -> list[str]:
    cats: list[str] = []

    if item.get("squirting") is True:
        cats.append(SQUIRT)

    if item.get("solo_squirt") is True:
        cats.append(SOLO)

    ev = item.get("event")
    if ev is not None:
        if str(ev) == "0":
            cats.append(EVENT0)
        else:
            cats.append(EVENT)

    if item.get("kind") == "file":
        cats.append(SINGLE_FILE)
    if item.get("dead") is True:
        cats.append(DEAD)
    if item.get("approx") is True:
        cats.append(APPROX)
    if item.get("mega_url"):
        cats.append(MEGA)
        # mega_dead is None until a probe runs, so `!mega_dead` reads as alive
        # in the UI (collection-viewer.js:236). Flag the unverified rows.
        if item.get("mega_dead") is None:
            cats.append(MEGA_UNCHECKED)
    if item.get("od_url"):
        cats.append(OD)
    if item.get("mf_url"):
        cats.append(MF)
    if item.get("dup_posts"):
        cats.append(MERGE)

    if media is not None:
        cats.extend(media_categories(str(item.get("id") or ""), media,
                                     (str(item.get("title") or ""),
                                      str(item.get("drive_name") or ""))))

    return cats


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--dry", action="store_true", help="report without writing")
    ap.add_argument("--sample", action="store_true", help="show an example per category")
    ap.add_argument("--media-meta", default=str(MEDIA_META),
                    help="path to reports/media_meta.json from scan_media_metadata.py")
    ap.add_argument("--no-media", action="store_true",
                    help="skip media categories (resolution/length) entirely")
    ap.add_argument("--allow-media-reset", action="store_true",
                    help="write even though the media cache is missing (drops quality categories)")
    args = ap.parse_args()

    prefix, items = load()
    media = None if args.no_media else load_media_meta(pathlib.Path(args.media_meta))
    media_keys = {UH4K, HD1080, HD720, SD, VERTICAL, LONG60M, SHORT5M,
                  PHOTOS_ONLY, NO_MEDIA}
    # reports/media_meta.json is gitignored (regenerated by
    # scan_media_metadata.py), so CI checkouts never have it. Re-tagging
    # without the cache must not strip the quality categories the last local
    # scan produced: carry each item's existing media categories over instead.
    # An explicit --allow-media-reset (or --no-media) still drops them.
    preserve_media = media is not None and not media and not args.allow_media_reset
    preserved_media = 0
    if preserve_media:
        preserved_media = sum(
            1 for it in items if media_keys & set(it.get("category") or []))
    if not args.no_media:
        print(f"media_meta: {len(media)} ids from {args.media_meta}")
        if not media:
            if preserved_media:
                print(f"  (ไม่พบ cache — คงหมวดคุณภาพเดิมไว้ {preserved_media} รายการ; "
                      "รัน scripts/checks/scan_media_metadata.py เพื่ออัปเดต)")
            else:
                print("  (ยังไม่มีไฟล์ — รัน scripts/checks/scan_media_metadata.py ก่อน)")
        elif not args.allow_media_reset:
            # The scan only walks alive items, so dead ids are absent from a
            # partial cache. Keep their previously scanned media categories
            # instead of erasing evidence that a fuller scan once produced.
            preserved_absent = sum(
                1 for it in items
                if str(it.get("id") or "") not in media
                and media_keys & set(it.get("category") or []))
            if preserved_absent:
                print(f"  (cache ไม่ครบ — คงหมวดคุณภาพเดิมไว้ {preserved_absent} รายการที่ไม่อยู่ใน cache)")

    counts: collections.Counter = collections.Counter()
    primary: collections.Counter = collections.Counter()
    untagged: list[str] = []
    samples: dict[str, dict] = {}

    for item in items:
        item_id = str(item.get("id") or "")
        if media:
            stat = media.get(item_id)
            if stat and not stat.get("errors") and int(stat.get("bytes") or 0) > 0:
                item["size"] = int(stat["bytes"])
        cats = tag(item, media)
        existing = set(item.get("category") or [])
        if preserve_media or (
                media and not args.allow_media_reset
                and item_id not in media):
            cats.extend(c for c in CATEGORY_ORDER
                        if c in media_keys and c in existing and c not in cats)
        # assign last so the keys land at the end of the object, not mid-dict
        item["category"] = cats
        item["category_primary"] = cats[0] if cats else ""
        for c in cats:
            counts[c] += 1
        if cats:
            primary[cats[0]] += 1
            samples.setdefault(cats[0], item)
        else:
            untagged.append(item.get("title", "?"))

    print(f"items: {len(items)}")
    print("\ncategory counts (item can carry several):")
    for c in CATEGORY_ORDER:
        if counts[c]:
            print(f"  {CATEGORY_LABEL[c]:22} {counts[c]:4}")
    print("\nprimary group (what the UI sorts by):")
    for c, n in primary.most_common():
        print(f"  {CATEGORY_LABEL.get(c, c):22} {n:4}")
    print(f"\nuntagged: {len(untagged)}")
    for t in untagged[:10]:
        print(f"  - {t}")

    if args.sample:
        print("\nsamples:")
        for c, it in samples.items():
            print(f"\n  [{CATEGORY_LABEL.get(c, c)}] {it.get('title')}")
            print(f"    dead={it.get('dead')} approx={it.get('approx')} "
                  f"event={it.get('event')} kind={it.get('kind')}")

    if args.dry:
        print("\nDRY RUN — no files written")
        return 0

    # Match the toolchain's shape: one-line array, `const XBEP_COLLECTION = [...];`
    # prefix already ends with the opening `[`, so json.dumps output starts at `{`.
    body = json.dumps(items, ensure_ascii=False)[1:]
    import os
    shared_dir = pathlib.Path(__file__).resolve().parents[1] / "scripts" / "shared"
    if shared_dir.is_dir():
        sys.path.insert(0, str(shared_dir))
    try:
        from collection_io import atomic_write_text
    except ImportError:
        def atomic_write_text(target, content, encoding="utf-8", validate_json=False):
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
    atomic_write_text(DATA, prefix + body + ";\n", encoding="utf-8")
    print(f"\nwrote {DATA} ({len(items)} items)")
    return 0


if __name__ == "__main__":
    sys.exit(main())
