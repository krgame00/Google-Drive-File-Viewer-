# ZCode Working Notes — Google Drive File Viewer

<!-- session-index:auto:start -->
## 📇 ดัชนีแชตอัตโนมัติ (Stop hook — ห้ามแก้มือ)

อัปเดตอัตโนมัติจากฐานข้อมูล ZCode ทุกครั้งที่ AI ตอบจบรอบ (ใหม่→เก่า, สูงสุด 120 รายการ) — แชตไหนหายจาก UI ให้ยก session id ในรายการนี้ให้ AI เพื่อกู้คืนเนื้อหาเต็มจากฐานข้อมูล

- 29 ธ.ค. 21:22 · `12488fd4` · "ทดสอบ" · ✅ · ↳ "ทำถึ"
- 21 พ.ย. 18:54 · `f990abef` · "อ่าน ZCODE-WORKING-NOTES.md ก่อนทำงาน" · ✅ · ↳ "push"
- 9 พ.ย. 00:43 · `b8ce9235` · "ออกแบบ UI ใหม่ทั้งหมดให้ดู" · ✅ · ↳ "ลองออกแบบ ui ใหม่ทั้งหมดมาให้ผมดูหน่อย ผมอยากลองดู"
- 8 พ.ย. 23:22 · `6b41960c` · "ห้ามอ่านไฟล์ audit-4-video-playing.png" · ⚠️ · ↳ "ไปทำงานจากที่ผมทำไว้ /poteto-mode ตรวจระบบทั้งหมดของเว็บบน production หลังการเปลี่ยนแปลง 2 วันนี้ (https://krgame00.github.io/Google-Drive-…"
- 8 พ.ย. 22:22 · `d1635973` · "ZCode GLM-5.3-Flash Content Filter Block" · ⚠️ · ↳ "ทำต่อ"
- 8 พ.ย. 22:12 · `cb02b926` · "ยังไม่ได้ อย่าไปดูภาพเดิมสิ" · ⚠️ · ↳ "/poteto-mode ตรวจระบบทั้งหมดของเว็บบน production หลังการเปลี่ยนแปลง 2 วันนี้ (https://krgame00.github.io/Google-Drive-File-Viewer-/) — โหมด…"
- 8 พ.ย. 21:57 · `4f893414` · "ZCode content filter error on GLM-5.3-Flash" · ⚠️ · ↳ "คุณเห็นงานที่ผมทำงานค้างไว้ไหม"
- 8 พ.ย. 21:44 · `96aa56e6` · "แก้ปัญหา pstack-poteto-help หมุนนานไม่โหลด" · ⚠️ · ↳ "/poteto-mode ตรวจระบบทั้งหมดของเว็บบน production หลังการเปลี่ยนแปลง 2 วันนี้ (https://krgame00.github.io/Google-Drive-File-Viewer-/) — โหมด…"
- 7 พ.ย. 00:16 · `56eb1c14` · "สอบถามวิธี git push" · ⚠️ · ↳ "เล่นไม่ได้เลย มันหมุนนานมาก"
<!-- session-index:auto:end -->
## เรียงตามขนาดไฟล์ (ใหญ่→เล็ก / เล็ก→ใหญ่) — 2026-12-29

### Status: เพิ่มตัวเลือกจัดเรียงตามขนาดไฟล์ (`size-desc` / `size-asc`), แสดงป้ายขนาดบนการ์ด, ผสาน `size` ถาวรใน `tools/tag_categories.py`, และ bump cache busters เป็น `collections-alive.js?v=20261229-r3` + `collection-viewer.js?v=20261229-r2`

- **ที่มา:** ผู้ใช้ขอ "เรียงตามขนาดใหญ่ไปเล็ก หรือเล็กไปใหญ่" พร้อมกับงานแยกประเภทเนื้อหา
- **collections-data.js:** ผสาน `bytes` จาก `reports/media_meta.json` เข้าไปเป็นฟิลด์ `size` (หน่วย: ไบต์) ของ 44 รายการที่ยังไม่ตาย
- **collection-viewer.js:** เพิ่ม `cmpSize()` (ให้รายการที่มีขนาดจริงมาก่อนเสมอ และดันรายการไม่ทราบขนาด/0 ไปท้ายสุดทั้ง `size-desc` และ `size-asc`) และ `fmtCollSize()` แสดงป้าย `💾 <size>` บน `.coll-status` ของการ์ด
- **tools/tag_categories.py:** ผสาน `bytes` จาก `reports/media_meta.json` เป็น `item["size"]` เมื่อมี cache และไม่ติด error พร้อมคงค่า `size` เดิมไว้เมื่อไม่มี cache (เช่น บน CI)
- **index.html:** เพิ่ม `<option value="size-desc">ขนาดไฟล์ (ใหญ่→เล็ก)</option>` และ `<option value="size-asc">ขนาดไฟล์ (เล็ก→ใหญ่)</option>` ใน dropdown เรียงตาม พร้อม bump `collections-alive.js?v=20261229-r3` และ `collection-viewer.js?v=20261229-r2`
- **การทดสอบ:** `node --test tests/*.cjs` 302/302 PASS; Python tests 14/14 PASS; `node tools/collection_data.js check` ตรงกัน 335 รายการ; `node tools/health_check.js` ผ่านครบ

- **หมายเหตุ:** รายการที่ยังไม่ตายครบทั้ง 44 รายการ (31 โฟลเดอร์ + 13 ไฟล์เดี่ยว) มีฟิลด์ `size` เป็นจำนวนเต็ม (ไบต์) ครบทั้งหมด ช่วงขนาดอยู่ที่ `68.2 MB` (`71,532,734` ไบต์, อีเวนต์ #157) ถึง `34.2 GB` (`36,725,311,307` ไบต์, อีเวนต์ #30) ส่วนรายการ mirror-only/dead ไม่มีข้อมูลขนาดและจะถูกจัดไว้ท้ายสุดเสมอเมื่อเรียงตามขนาด

## จัดประเภทเนื้อหาวิดีโอ + ชิปกรองประเภทในคลัง — 2026-12-29

### Status: 31 alive folders + 13 alive single files tagged, content chips (including เกม 13) verified live in browser, suite 301/301 + 13/13 Python PASS

- **ที่มา:** ผู้ใช้ขอ "จัดประเภทของวิดีโอ" ต่อจากหมวดคุณภาพ → เลือกทำทั้ง content classification และชิปกรองใน UI
- **`scripts/checks/refresh_deep_scan_cache.py` (ใหม่):** list direct children ชื่อไฟล์ของ 31 alive folders ผ่าน Drive API v3 (paginated, `Origin` + `User-Agent` เหมือน scan_media_metadata) → อัปเดต `reports/drive_deep_scan_cache.json` เฉพาะ entry ของ alive folders; 31/31 ok, error 0
- **`tag_content_from_filenames.py`:** รันกับ cache ใหม่และเพิ่ม `tag_single_file()` → tagged 31 folders + 13 single files, skipped 291 (dead/not cached); ไฟล์เดี่ยวทั้ง 13 รายการได้ `content_primary = "game"` (รวม crossover `asmr` สำหรับ `BunnyComing` และ `animation` สำหรับ `Oral_H_Player_3`, และ `format: ["app"]` สำหรับ `.apk`) โดยโฟลเดอร์วิดีโอ/รูปไม่ติด tag `game`
- **UI (`index.html` + `collection-viewer.js`):** เพิ่ม `<div id="collContentChips">` ต่อจาก quality chips, `CONTENT_CHIPS` (ทุกประเภท/แอนิเมชัน/คอสเพลย์/ASMR/ไลฟ์แอ็กชัน/3D/VTuber/เกม), state `localStorage.gdv_coll_content`, `contentCount()`/`renderContentChips()` (ซ่อนชิป count 0, ซ่อนแถวถ้ามีแต่ all), guard `typeof activeContent!=="undefined"` ใน `collMatches`, เคลียร์คืน all ในปุ่มล้างตัวกรอง, buster `20261229-r1` ของ collections-alive.js + collection-viewer.js
- **หลักฐาน (คลิกจริงในเบราว์เซอร์ที่ http://127.0.0.1:8765/index.html หลังเพิ่มแท็กไฟล์เดี่ยว):** chip counts บนหน้า 102 = แอนิเมชัน 86 / คอสเพลย์ 88 / ASMR 73 / ไลฟ์แอ็กชัน 62 / 3D 36 / VTuber 14 / เกม 13; กดชิป `เกม` ได้ `13/335` (3 หน้า: 6+6+1, ทุกการ์ดมีป้าย `FILE` และชื่อ `[Kimochi]`), reload แล้ว state `active` คงที่, กด `ทุกประเภท` กลับเป็น `102/335` (หน้า 1/17), 0 JS console errors
- **checks:** `node tools/collection_data.js check` ตรงกัน 335, `node --test tests/*.cjs` 301/301 PASS, Python tests 13/13 PASS (`test_tag_content.py` 7/7), dead items content fields ไม่เปลี่ยน (0), alive folders เปลี่ยน 31 + alive single files tagged 13

## สแกนข้อมูล Drive ใหม่ + อัปเดต categories (2026-12-29)

### Status: สแกน 44/44 รายการที่ยังไม่ตายสำเร็จ, หมวดคุณภาพอัปเดต 1 รายการ, หมวดของตายคงเดิม, suite 300/300 PASS

- **ที่มา:** ผู้ใช้ขอ "จัดประเภทของวิดีโอให้ผมได้ไหม" (ต่อจากงาน 2026-12-09)
- **ปรับ `scripts/checks/scan_media_metadata.py`:** ส่ง header `Origin: https://krgame00.github.io` + `User-Agent` ใน `api_get()` (ไม่ส่ง → Drive API key ที่ฝังใน `app-core.js` โดน 403 `ACCESS_DENIED`) และ fallback `app.default_api_key()` เมื่อไม่มี env/arg
- **สแกน:** `python scripts/checks/scan_media_metadata.py` → 44/44 รายการไม่มี error, 610 วิดีโอ, 495.85 GiB → `reports/media_meta.json` (gitignored)
- **tag_categories.py:** แก้ preserve logic ให้คงหมวดคุณภาพของ id ที่ไม่อยู่ใน cache (รายการตายที่สแกนไม่ได้) แทนที่จะลบทิ้ง เพราะ cache ใหม่มีแค่ 44 alive ids
- **ผล:** alive 1 รายการเปลี่ยน (`อีเวนต์ #33` เดิม hd1080 → `uh4k + vertical` ยืนยันจาก metadata 3840x2160 + 2 คลิปแนวตั้ง); dead 291 รายการคงหมวดเดิมทั้งหมด; หมวดรวมทั้งคลัง uh4k 35, hd1080 27, vertical 49, long60m 58, short5m 4
- **หลักฐาน:** `node tools/collection_data.js check` ตรงกัน (335 รายการ); `node --test tests/*.cjs` 300/300 PASS; served `collections-data.js` / `collections-alive.js` มีตัวเลขหมวดตรง


## หมวดคุณภาพ/ขนาดวิดีโอจาก Drive จริง + ชิปกรองในคลัง — 2026-12-09

### Status: `VERIFIED WORKING` — สแกน 75/75 รายการไม่ติด error, ชิปกรองทำงานบนหน้าจริง (34/28/48/58/4 ตรงกับข้อมูล), `node tools/collection_data.js check` ตรงกัน 335 รายการ

- **ที่มา (คำขอผู้ใช้):** "จัดประเภทวิดีโอในไดรฟ์" → เลือกแนวทาง "เพิ่มหมวดคุณภาพ/ขนาด" ในระดับข้อมูลคลัง ไม่ย้ายไฟล์บน Drive (ย้ายไฟล์จริงพักไว้ เพราะ ID/ชื่อใน `drive_name` จะเพี้ยนและกู้ยาก)
- **สคริปต์ใหม่ `scripts/checks/scan_media_metadata.py`:** อ่าน `collections_merged.json` (fallback ไป `collections-data.js`), ไล่ children ผ่าน Drive API v3 แบบ paginated (`pageSize=1000`) ถึง `--max-depth 4`, เก็บ `size`, `videoMediaMetadata(width,height,durationMillis)`, นับ video/photo/other, ตรวจจับแนวตั้ง (`height > width`), รวมความยาววิดีโอ; เขียน `reports/media_meta.json`
  - API key อ่านจาก `--api-key` → `GDRIVE_API_KEY` → `GOOGLE_DRIVE_API_KEY` เท่านั้น (ไม่เขียนลงไฟล์)
  - มี `--dry`, `--limit`, `--resume`, `--include-dead`, `--delay` (กัน rate limit)
- **ผลสแกนจริง:** 75 รายการที่ยังไม่ตาย → **923 วิดีโอ, 847.16 GiB**; แยกได้ 4K/UHD 31, 1080p 25, ไม่มี metadata 19 (11 มีวิดีโอแต่ Drive ยังไม่ gen metadata, 8 เป็นไฟล์เดี่ยว/zip) — รายการ `dead` 260 รายการสแกนไม่ได้ (404) จึงไม่มีหมวดคุณภาพ
- **`tools/tag_categories.py` ขยาย (ไม่แตะของเดิม):** เพิ่มหมวดท้าย `CATEGORY_ORDER` → `uh4k / hd1080 / hd720 / sd / vertical / long60m / short5m / photos_only / no_media` โดยอ่าน `reports/media_meta.json` ผ่าน `load_media_meta()` + `media_categories()`
  - **หลักการสำคัญ:** หมวดใหม่ต่อท้ายลิสต์เสมอ → `category_primary` ไม่ขยับ (พิสูจน์แล้ว: กลุ่มหลักก่อน/หลังเหมือนกัน 183/130/10/9/2/1)
  - fallback อ่านจากชื่อไฟล์เมื่อ Drive ไม่มี metadata: `resolution_from_names()` (`2160p/4k/1080p/720p`), `duration_from_names()` (`30นาที11วิ`, `1ชม.เต็ม`) → ได้ 4K +3, 1080p +3, ยาว 60 นาที+ +6
  - `media_categories()` ข้ามรายการที่สแกนมี `errors` และรายการที่ไม่มีไฟล์ใน cache เลย (ไม่เดา)
- **ข้อมูลที่เขียน:** `collections-data.js` 335 รายการ (62 รายการได้หมวดคุณภาพ) → `node tools/collection_data.js extract` ซิงก์ `collections_merged.json`; diff ก่อน extract ยืนยันว่าต่างกันเฉพาะฟิลด์ `category` ของ 62 รายการ ไม่มีฟิลด์อื่นเพี้ยน
- **UI (`index.html` + `collection-viewer.js`):**
  - เพิ่ม `<div id="collQualityChips" class="filter-chips">` ใต้แถวชิปวันที่
  - `QUALITY_CHIPS` = ทุกคุณภาพ / 4K/UHD / 1080p / แนวตั้ง 9:16 / ยาว 60 นาที+ / คลิปสั้น ≤5 นาที; เก็บสถานะใน `localStorage["gdv_coll_quality"]`
  - `collMatches()` เพิ่มเงื่อนไขกรอง → ใช้ร่วมกับปุ่มสุ่ม/ค้นหา/ชิปวันที่โดยอัตโนมัติ (ปุ่มสุ่มเรียก `collMatches` อยู่แล้ว)
  - ชิปที่ยังไม่มีข้อมูลจริงถูกซ่อน (`qualCount()==0`) เพื่อไม่ให้กดแล้วว่าง; ซ่อนทั้งแถวเมื่อพับคลัง; "ล้างตัวกรอง" รีเซ็ตเป็น `all`
  - **กับดักที่เจอระหว่างเทส (2 จุด):** (1) `tests/collection-search.cjs` eval `collMatches` แบบแยกฟังก์ชัน → ต้องเขียน `typeof activeQuality!=="undefined"` เหมือนที่โค้ดเดิมทำกับ `showSoloSquirt` ไม่งั้น ReferenceError (2) `tests/browser-global-collision.cjs` ใช้ DOM stub ที่ไม่มี `children` → `renderQualityChips()` เลิกอ่าน `qualWrap.children` เปลี่ยนเป็นนับ `shown` เอง (โค้ดจริงก็ตรงไปตรงมากว่า)
- **buster:** `collections-data.js?v=20261209-r2`, `collection-viewer.js?v=20261209-r1`
- **หลักฐานตรวจสอบ:**
  - หน้าจริง (`http://localhost:8123/`): ชิปแสดง `ทุกคุณภาพ 335 / 4K/UHD 34 / 1080p 28 / แนวตั้ง 9:16 48 / ยาว 60 นาที+ 58 / คลิปสั้น ≤5 นาที 4`; กดแต่ละชิปแล้ว `แสดง N จาก 335 รายการ` ตรงกับตัวเลขบนชิปทุกตัว, ไม่มี console error
  - `node --test` sweep ของ `tests/*.cjs` ผ่านครบ **57/57 PASS** (หลังแก้กับดักทั้ง 2 จุด); `node --check collection-viewer.js` ผ่าน; `node tools/collection_data.js check` → ตรงกัน (335 รายการ)
  - `tests/collection-*.cjs`, `usability`, `security-xss` PASS หลังแก้ guard
- **ค้าง/ข้อจำกัดที่จดไว้:** (1) 260 รายการลิงก์ตายยังไม่มีหมวดคุณภาพจนกว่าจะกู้ลิงก์ (2) 19 รายการไม่มี `videoMediaMetadata` จริง — 13 รายการยังไม่มีหมวดคุณภาพเลย (3) API key ยังฝังใน `scripts/checks/calc_sizes.py:6` และ repo เป็น public → ควร revoke/rotate แล้วย้ายไป env (สคริปต์ใหม่ไม่อ่านค่านั้นแล้ว) (4) **กับดักสำคัญ: `reports/*` ถูก gitignore** (`reports/media_meta.json` ถูก generate ใหม่เสมอ) → ถ้ารัน `tag_categories.py` ซ้ำโดยไม่มีไฟล์ cache หมวดคุณภาพจะหายทั้งชุด จึงใส่ guard ไว้: ถ้าไฟล์ cache ไม่มีแต่ข้อมูลเดิมมีหมวดคุณภาพอยู่ จะ **หยุดด้วย exit 3** ไม่เขียนทับ ต้องรัน `scan_media_metadata.py` ก่อน หรือส่ง `--allow-media-reset` ถ้าตั้งใจลบทิ้ง (5) ยังไม่ commit/push


## ชุดแพตช์ใหญ่: ล็อกอินถาวร Worker + UI v4 + quick-tag + security/perf (จาก session คู่ขนาน) — 2026-11-21

### Status: commit 669c7a6 push+deploy แล้ว (session คู่ขนาน commit เอง) — production เสิร์ฟ buster 20261121-r5 และบูตสะอาดยืนยันแล้ว — เหลือให้ผู้ใช้ตั้ง env บน Worker

- **ที่มา:** ผู้ใช้ส่ง zip (apply_project_fixes_single.zip) มาให้ใช้ แต่ก่อนที่ผมจะ dry-run จบ session คู่ขนานได้ใช้แพตช์เองครบใน working tree แล้ว commit 669c7a6 + push + deploy เอง (11 ไฟล์ +1119)
- **ของในชุด:** ล็อกอินถาวร Worker OAuth code flow (/auth/exchange|refresh|revoke + AES-GCM sealed session + auto-refresh), CORS allowlist + edge cache chunk 206 (4 ชม. X-GDV-Cache) + &size= cold-start parallel + BigInt byte range, UI v4 (การ์ดคอลเลกชัน ⋯ popover, cinema player header, ตัวนับคลิป, speed pill S/J/L, quick-tag T/Shift+T, view switcher home/collections/browser, SVG mask icons), recoEsc กัน XSS ทุก interpolation ของการ์ด, โฟลเดอร์ cover cache 30 นาที
- **ช่องโหวงที่ผมเก็บตก:** SW_SCRIPT_REV ยังเป็น 20261107-r2 ทั้งที่ drive-stream-sw.js ถูกแก้ (BigInt) — ถ้าไม่ bump SW ตัวใหม่จะไม่ถูกโหลดเลย แก้เป็น 20261121-r1 แล้ว (ถูกกลืนใน 669c7a6)
- **verify:** suite 247/247 ×2 (แดง 3 ครั้งแรกเป็น flake รันทับเวลา), boot production 20261121-r5 สะอาด ทุก bridge รวม GDVCollectionTag ใหม่ ของ UI ใหม่ครบ ชั้นเดือน 60 การ์ด
- **ช่องว่างที่จดไว้:** (1) pushState เปิดโฟลเดอร์ไม่ยิง hashchange → ไฮไลต์ View Switcher ไม่ขยับตาม (เนื้อหายังแสดงครบใน view home) — เป็นของ session คู่ขนาน ไม่แก้แทน (2) ไฟล์ archive มี entry #76 ซ้ำสองอัน (ของผมกับของเขา) ไม่แก้
- **สิ่งที่ผู้ใช้ต้องทำเพื่อเปิดล็อกอินถาวร:** deploy worker ตัวใหม่ (WORKER_REVISION 2026-11-21-r3) + ตั้ง env GOOGLE_CLIENT_ID, GOOGLE_CLIENT_SECRET (+SESSION_SECRET ถ้าต้องการ) ใน Cloudflare dashboard — ก่อนตั้ง /auth/* จะ 503 และระบบ fallback ไป flow เดิมแบบ graceful (ยืนยันจากโค้ด fallback)


## แก้ปุ่มสุ่ม: สุ่มได้แต่อันเดิม (poteto-mode, playbook Bug fix) — 2026-11-18

### Status: commit d38ecd1 (ยังไม่ push) — red-first + verify บนหน้าจริงแล้ว (กดสุ่ม 8 ครั้งเปลี่ยนหน้าในแอปทุกครั้ง)

- **อาการ (ผู้ใช้รายงาน):** กดปุ่มสุ่มแล้วได้แต่อันเดิม หน้าไม่เปลี่ยน
- **root cause (วัดบน production):** pool มีชีวิต 34 = โฟลเดอร์ 21 + ไฟล์ 13 และไฟล์ทั้ง 13 เปิดในแอปไม่ได้ (.rar / ไม่มี drive_mime) — openCollectionItem เขวไป window.open หน้าโหลดไฟล์ Drive ในแท็บใหม่ → ~38% ของการกดไม่เปลี่ยนอะไรในแอปเลย (กดซ้ำที่ดูเหมือน "อันเดิม" จริง ๆ คือกดถัดไปโดนไฟล์ hash เลยไม่ขยับ)
- **แก้:** randomOpenable(c) กรอง pool ของปุ่มสุ่มให้เหลือรายการที่เปิดในแอปได้จริง (โฟลเดอร์ หรือไฟล์ video/image/pdf mime หรือนามสกุลสื่อ) — fallback รายการตายที่มี mega/od คงเดิม, red-first เทสต์บล็อก 7 ใน tests/collection-random.cjs (แดงจริง: "archive file without mime must never be picked" → เขียว)
- **หลักฐานหน้าจริง (server :8033):** กดสุ่ม 8 ครั้งติด → เปลี่ยนหน้าในแอปทุกครั้ง (hash คนละโฟลเดอร์ 8 ที่) ไม่มี window.open แม้แต่ครั้งเดียว ไม่มี console error
- **buster:** collection-viewer 20261109-r3 → 20261118-r1 ในคอมมิตเดียวกัน
- **ค้าง:** push รอคำสั่ง (รวมกับ 7dc00d2/084a1d2 ที่ค้างจากโน้ตมาตรฐาน + audit) · หลัง push ควรยืนยันซ้ำบน production ของจริง


## ตรวจระบบทั้งหมดบน production (audit หลัง telemetry + auth decouple + seek preview) — 2026-11-17

### Status: ผ่านทุกระบบที่ตรวจได้ใน automation ไม่มี console error — เหลือ 2 จุดที่ต้องยืนยันในเบราว์เซอร์ผู้ใช้ (ของที่พ่วง Google session ของตัวเอง)

- **Deploy/CDN:** buster ล่าสุดครบ (styles 20261115-r1, video-player 20261117-r1, drive-explorer 20261115-r2, collections-data 20261117-r1) — origin tip 812d4a4
- **ล็อกอิน zero-click:** redirect ยิงทุก boot จริง (navigation entry กลับมา #error=interaction_required เหมือนเดิม — โปรไฟล์ automation ไม่มี Google session) + loop guard ถูกต้องไม่มีลูป + ป้าย reconnect แสดงถูก · **ตัวชี้ขาดยังเป็น reload ในเบราว์เซอร์ผู้ใช้**
- **คลิกเปิดคลิปแบบไม่ล็อกอิน:** ensureToken พยายาม popup เงียบก่อน (คลิกจริง = gesture ผ่าน) แล้วเปิดหน้า sign-in เมื่อไม่มี session — พฤติกรรมถูกดีไซน์ ในเบราว์เซอร์ผู้ใช้ popup เงียบจะปิดตัวเองแล้วเล่นต่อ
- **หน้าแรก/คอลเลกชัน:** rail (.page-rail), หัวแถวเดียว, ชั้นเดือน ก.ย./ต.ค./พ.ย. การ์ด 60 ใบพร้อมจุด alive/dead, ดูต่อซ่อนถูกต้องเมื่อไม่มีประวัติ, search สองทางเดินถูก (topSearch→collSearch), deep link #/f/... อัปเดต, breadcrumbs + toolbar ZIP + ชิปกรอง (ทั้งหมด 10/โฟลเดอร์ 5/วิดี 5) ครบ
- **มือถือ 390:** แถบแท็บสองชั้น 5 ปุ่ม, rail ซ่อน, search คงค่าข้าม viewport, กลับเดสก์ท็อปคืนทุกอย่างถูก
- **telemetry:** GET /telemetry 200, POST คืน {ok:true,stored:1}, sender อยู่ใน video-player ที่เสิร์ฟ (7 จุด) — หมายเหตุ: ผมยิง probe "audit-probe" 1 รายการจะปรากฏใน dashboard ของคุณ
- **console:** 0 error / 0 unhandledrejection ระหว่าง sweep ทั้งหมด
- **ค้าง (ของผู้ใช้):** (1) reload เบราว์เซอร์ตัวเองยืนยัน zero-click สำเร็จ (2) เปิดคลิปจริงแล้วชี้แถบเวลาดูเฟรมพรีวิวกับไฟล์ Drive จริง


บันทึกประวัติการทำงานของ ZCode ทุก session เรียงจาก **ใหม่ไปเก่า** (ไฟล์นี้เป็นโน้ตหลักของโปรเจกต์ GDFV ตั้งแต่ 2026-11-17 — ประวัติเก่า #1-#75 อยู่ที่ docs/AI-WORKING-NOTES.md ซึ่งเป็น archive ไม่รับ entry ใหม่แล้ว)

กติกา: จบ session ไหนให้เพิ่ม entry ใหม่ **ด้านบนสุด** ของรายการ โดยระบุสิ่งที่ทำ หลักฐาน/ผลตรวจ สถานะ commit และลิงก์เอกสารละเดียดถ้ามี

## ย้ายโน้ตทั้งระบบมามาตรฐานเดียว + hook project-aware (poteto-mode) — 2026-11-17

### Status: hook ทุกตัวรู้จักโปรเจกต์ตัวเองแล้ว — ไฟล์นี้คือโน้ตหลักของ GDFV ตั้งแต่นี้ (push ยังไม่ได้ทำ รอคำสั่ง)

- **ที่มา (วัดจากของจริง):** working-notes.mjs เดิมฉีดหัวโน้ต SuperK (path แข็ง) เข้าทุกแชตทุกโปรเจกต์ และ Stop hook เขียนดัชนีลงไฟล์ SuperK เท่านั้น — พิสูจน์จาก config.json + probe cwd/env ของ hook จริง
- **แก้:** hooks อ่าน `ZCODE_PROJECT_DIR` / `CLAUDE_PROJECT_DIR` / cwd (วัดได้ว่า ZCode ฉีดให้ hook ทุกตัว) → ฉีดและเขียนดัชนีที่ `docs/ZCODE-WORKING-NOTES.md` ของโปรเจกต์นั้น โปรเจกต์ไหนยังไม่มีไฟล์นี้ hook จะไม่ทำอะไรเลย
- **สถานะงานล่าสุดของโปรเจกต์ (ยกจาก archive):** #74 ล็อกอิน zero-click (silent redirect prompt=none, production-verified ถึงขั้น Google ตอบ interaction_required ในแท็บ automation — รอผู้ใช้ reload ในเบราว์เซอร์ตัวเองยืนยัน) · #73 เฟรมพรีวิวบนแถบเวลา (67c9b1f, รอทดสอบกับไฟล์ Drive จริงในเบราว์เซอร์ผู้ใช้) · session คู่ขนาน 2026-11-15/17: `0a7ebda` auth decouple แก้ของค้าง #74 + `800a72e` telemetry บน Cloudflare Worker (live proof แล้ว, suite 231/231)
- **ค้างเปิด:** seek หน่วง 9.8s + status lag (audit #65) · หน้าคอลเลกชันเต็มจอ (optional parity) · SW saga dormant (เครื่องผู้ใช้) · gotcha: ก่อน push grep `^<<<<<<<` ตรงต้นบรรทัดเท่านั้น (ไฟล์เก่ามีข้อความอ้างอิง marker)
