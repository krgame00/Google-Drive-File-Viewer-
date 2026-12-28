# Google Drive File Viewer

เว็บดูไฟล์ Google Drive และคลังลิงก์ Drive/MEGA พร้อมเครื่องเล่นวิดีโอและรูปภาพ

## เปิดเว็บในเครื่อง

ดับเบิลคลิก `start.bat` หรือรันจากโฟลเดอร์โปรเจกต์:

```powershell
node tools/dev_server.js 8000
# หรือกรณีไม่มี Node.js (ผูกเฉพาะเครื่องตัวเอง)
py -m http.server 8000 --bind 127.0.0.1
```

เปิด http://127.0.0.1:8000/index.html ใช้ HTTP สำหรับ Service Worker; การเปิด `index.html` แบบ `file://` ใช้สตรีมผ่าน Service Worker ไม่ได้

## โครงสร้าง

| ตำแหน่ง | หน้าที่ |
| --- | --- |
| `index.html` | โครง HTML และ DOM IDs ที่โมดูลใช้งาน |
| `nav-shell.js` | View Switcher (`home` / `collections` / `browser`), คีย์ลัด `/` และการซิงก์ hash |
| `app-state.js` | ชั้นฐาน Layer 0: safe `localStorage`, Media Cache Storage, helpers จัดรูปแบบ/ไอคอน และ state factory (`window.GDVCore`) |
| `personal-sync.js` | ชั้นบริการ Layer 1: validate/backup/merge ข้อมูลส่วนตัว และซิงก์ Google Drive `appDataFolder` (`window.GDVPersonalSync`) |
| `library-drawer.js` | ชั้นบริการ Layer 1: Recent Folders, My Library Drawer และตัวดึง thumbnail/เฟรมวิดีโอ (`window.GDVLibraryDrawer`) |
| `app-core.js` | ชั้นประสานงาน Layer 2: DOM wiring, ธีม, event handlers และ flat bridges (`GDVVideoApi`, `GDVExplorerApi`, `GDVLightboxApi`, `GDVCollectionApi`) |
| `styles.css` | สไตล์หน้าเว็บและตัวดูสื่อ |
| `collections-alive.js` | ข้อมูลคลัง XBep รายการที่ยังใช้งานได้ที่หน้าเว็บโหลดตอนเริ่ม (สร้างจาก `tools/collection_data.js`) |
| `collections-dead.js` | ข้อมูลคลังรายการที่ลิงก์ตาย แบบ lazy-load เมื่อเปิด `#collShowDead` (สร้างจาก `tools/collection_data.js`) |
| `collections-data.js` | ชุดข้อมูลคลังเต็มพร้อม `COLL_CHECKED_AT` ที่สคริปต์ตรวจลิงก์และ fallback ใช้งาน |
| `collection-viewer.js` | ค้นหา กรอง สุ่ม และแสดงผลรายการคลัง |
| `video-cache.js` | แคชข้อมูลวิดีโอและ cooldown เส้นทางสตรีม |
| `stream-protocol.js` | สัญญาณและ protocol สำหรับสื่อสารการสตรีม |
| `video-runners.js` | runner สตรีมสาธารณะ (Worker/Direct), โหลดทั้งไฟล์ Blob, และแท็ก video src |
| `video-codec.js` | ตรวจสอบและระบุ codec MP4 (avc1/hvc1/mp4a) และการรองรับของเบราว์เซอร์ |
| `video-seek-preview.js` | แถบเวลา hover preview thumbnail และ seek pop |
| `video-trace.js` | trace telemetry และคัดลอกรายงานวินิจฉัยสำหรับนักพัฒนา |
| `video-library.js` | รายการดูแล้ว ดูต่อ (Continue Watching), บันทึกตำแหน่งการเล่น และเรนเดอร์ชั้นวาง |
| `video-preview-layout.js` | คำนวณ aspect ratio, layout, และ fullscreen orientation ของพรีวิว |
| `video-player.js` | แกนเครื่องเล่นวิดีโอ (วงจรสตรีม, fallback chain, next-up, UI control, Service Worker) |
| `drive-explorer.js` | Google OAuth, Drive API, สำรวจไฟล์ ค้นหา/เรียงลำดับ และนำทางโฟลเดอร์ |
| `media-lightbox.js` | Lightbox รูปภาพ, gesture/zoom และตัวดู PDF/เอกสาร |
| `drive-stream-sw.js` | Service Worker สำหรับสตรีมผ่านบัญชี Google |
| `cloudflare-drive-worker.mjs` | ซอร์ส Worker สำหรับสตรีมสาธารณะ ต้อง Deploy แยก |
| `collections_merged.json` | สำเนาข้อมูลคลังสำหรับเครื่องมือซิงก์และบำรุงรักษา |
| `scripts/` | งานตรวจลิงก์ แก้ข้อมูล ดาวน์โหลด ย้ายไฟล์ และติดตามงาน |
| `scripts/config.example.json` | ค่าเริ่มต้นของเครื่องมือและปลายทาง; ปรับเฉพาะเครื่องใน `config.local.json` |
| `tools/collection_data.js` | ตรวจ/ซิงก์ข้อมูลระหว่าง `collections-data.js`, `collections_merged.json` และไฟล์แยก `collections-alive.js` / `collections-dead.js` |
| `tests/` | ชุดทดสอบด้วย Node.js; โมดูลที่ export API จะถูกทดสอบผ่าน API โดยตรง |
| `tests/helpers/load-video-player-api.cjs` | โหลด Video Player module API ด้วย test bridge แบบแยก state |
| `tests/helpers/load-drive-explorer-api.cjs` | โหลด Drive Explorer module API ด้วย test bridge แบบแยก state |
| `reports/` | ผลตรวจและข้อมูลประกอบสคริปต์ ดูรายการใน `reports/README.md` |
| `docs/` | คู่มือสตรีม แผนงาน และรายงานทดสอบ |

เว็บยังใช้ static script tags แบบ `defer` เรียงเป็น DAG ทางเดียวโดยไม่ต้องมี bundler/build step: `video-cache.js` → `stream-protocol.js` → `nav-shell.js` → `app-state.js` → `personal-sync.js` → `library-drawer.js` → `app-core.js` → `video-runners.js` → `video-codec.js` → `video-seek-preview.js` → `video-trace.js` → `video-library.js` → `video-preview-layout.js` → `video-player.js` → `drive-explorer.js` → `media-lightbox.js` → `collections-alive.js` → `collection-viewer.js` ตามลำดับใน `index.html` โดย `app-core.js` เชื่อมต่อบริการจาก Layer 0/1 และเผยแพร่ flat bridges (`GDVVideoApi`, `GDVExplorerApi`, `GDVLightboxApi`, `GDVCollectionApi`) ให้ฟีเจอร์โมดูล จึงต้องรักษาลำดับโหลดนี้ไว้ก่อนเผยแพร่

แอป Gemini ชุด Portable แบบหน้าเว็บทดลอง และคลิปตัวอย่างในเครื่องถูกล้างออกตามคำขอผู้ใช้ รายละเอียดอยู่ใน `docs/local-projects.md` เว็บหลักและชุดทดสอบใน `tests/` ยังคงอยู่

## ตรวจงานก่อนเผยแพร่

ต้องมี Node.js:

```powershell
node tools/health_check.js
node --test tests/*.cjs
node tools/collection_data.js check
node --check video-cache.js
node --check stream-protocol.js
node --check nav-shell.js
node --check app-state.js
node --check personal-sync.js
node --check library-drawer.js
node --check app-core.js
node --check video-runners.js
node --check video-codec.js
node --check video-seek-preview.js
node --check video-trace.js
node --check video-library.js
node --check video-preview-layout.js
node --check video-player.js
node --check drive-explorer.js
node --check media-lightbox.js
node --check collections-alive.js
node --check collections-dead.js
node --check collections-data.js
node --check collection-viewer.js
node --check drive-stream-sw.js
node --check cloudflare-drive-worker.mjs
```

ถ้าข้อมูลคลังไม่ตรงกัน เลือกคำสั่งตามแหล่งข้อมูลที่ต้องการให้เป็นค่าหลัก:

```powershell
# collections-data.js -> collections_merged.json
node tools/collection_data.js extract
# collections_merged.json -> collections-data.js
node tools/collection_data.js inject
```

`extract` และ `inject` เขียนไฟล์ จึงควรตรวจ Git diff หลังรัน

## เผยแพร่และคู่มือ

การ push Git เผยแพร่ซอร์สเว็บ ส่วน Cloudflare Worker ต้อง Deploy ใน Cloudflare แยกกัน

- [คู่มือสคริปต์และตำแหน่งใหม่](scripts/README.md)
- [บันทึกโฟลเดอร์ที่ล้างออก](docs/local-projects.md)
- [สตรีมผ่านบัญชี Google](docs/authenticated-video.md)
- [สตรีมผ่าน Cloudflare Worker](docs/public-stream-worker.md)
- [รายงานตรวจช่วงข้อมูลสตรีม](docs/test-report-2026-10-02-stream-ranges.md)

ไฟล์เว็บและ Service Worker คงอยู่ที่รากโปรเจกต์เพื่อรักษา URL เดิม
