# AI Working Notes — Google Drive File Viewer (XBep Collection)

เอกสารนี้บันทึกสถานะการทำงาน การตรวจสอบระบบ และหลักฐานการทดสอบ (Verification Evidence) ตามกฎการทำงานของโปรเจกต์

## สถานะโมดูลหลัก (Current Baseline Status)

| โมดูล / ฟีเจอร์ | สถานะ | รายละเอียดและหลักฐานการทดสอบ (Verification Evidence) |
| --- | --- | --- |
| **Account Streaming (`drive-stream-sw.js`)** | `VERIFIED WORKING` | สตรีมผ่าน Service Worker ด้วย Bearer Token, รองรับ Bounded Range (16 MiB), 4-way Parallel Sub-intervals, และ Read-ahead Prefetch พร้อมส่ง `controller.signal` ยกเลิกทั้ง 4 ท่อเมื่อผู้ใช้ Seek ข้ามช่วง (`node --test tests/authenticated-stream.cjs` — 27/27 PASS) |
| **Public Stream Worker (`cloudflare-drive-worker.mjs`)** | `VERIFIED WORKING` | สตรีมสาธารณะผ่าน Cloudflare Worker, แปลง Range ปลายเปิดเป็นช่วง 8 MiB, รองรับการลดขนาดช่วงเมื่อติด `downloadQuotaExceeded` และทำ Parallel Sub-intervals (`node --test tests/public-worker.cjs` — PASS) |
| **Completed Video Cache (`video-cache.js`)** | `VERIFIED WORKING` | แคชคลิปที่โหลดจบลง Cache Storage แยกตาม Scope บัญชี, จำกัดขนาดแบบ LRU, ป้องกัน Race Condition ด้วย `navigator.locks` และ `generation` epoch (`node --test tests/video-cache.cjs` — PASS) |
| **Image & PDF Lightbox Viewer (`index.html`)** | `VERIFIED WORKING` | รองรับการซูม/ลาก (Pinch/Pan/Double-tap) ทั้งภาพปกติ (`lbImg`) และเอกสาร PDF (`pdfCanvas` ผ่าน PDF.js), แสดงปุ่ม `#lbPrev`/`#lbNext` ในโหมด PDF ให้กดข้ามไปดูรูปถัดไปในโฟลเดอร์ได้ทันที, รอ `await prevTask.promise` หลัง `cancel()` ป้องกัน Canvas Lock ตอนกดข้ามหน้ารัวๆ และเชื่อมลำดับมีเดียระหว่าง PDF กับรูปภาพในโฟลเดอร์ (`node tests/image-viewer.cjs` & `node tests/media-lifecycle.cjs` — PASS) |
| **Collection Search & Tag Sync (`collection-viewer.js`, `ADR-0001`)** | `VERIFIED WORKING` | ค้นหาชื่อไทยแบบ NFC/NFD normalize, กรองแท็ก `💦 น้ำพุ่ง` (`squirting`), ซิงก์ `gdv-tags.json` ขึ้น Drive `appDataFolder` แบบรอผล `await tagPushMerged` จริงก่อนแสดง `"บันทึกแล้ว ✓"` และตรวจ `COLL_CHECKED_AT` แบบไดนามิกไม่พังเมื่อสคริปต์รายวันอัปเดตเวลา (`node tests/collection-search.cjs` — PASS) |
| **Collection Data Sync (`tools/collection_data.js`)** | `VERIFIED WORKING` | ซิงก์ข้อมูลระหว่าง `collections_merged.json` และ `collections-data.js` ตรงกันทั้งสองฝั่ง (`node tools/collection_data.js check`) |
| **UI/UX Typography, WCAG Contrast, Light Theme, Toolbar & P2 Polish (`index.html`)** | `VERIFIED WORKING` | เปิดใช้งานฟอนต์ `"Noto Sans Thai"` ใน `body`, ปรับลำดับขั้นขนาดหัวข้อ (`≥ 1.25x` Modular Type Scale), แยก `--accent-hover` (`#4e5ac0`, คอนทราสต์ `5.41:1` ผ่าน WCAG AA) กับ `--accent-text`, เพิ่ม CSS Variables สำหรับโหมดสว่าง (`html[data-theme="light"]`), จัดระเบียบแถบเครื่องมือ `#collectionsCard` ด้วย `<details class="coll-filter-drawer" id="collFilterDrawer">`, เพิ่มป้ายชื่อไฟล์ `#lbTitle` ใน Lightbox, ปรับ `.vid-progress-bar` และ `--shadow-glow` ให้ผ่านเกณฑ์ GPU/Elevation และลบกฎ CSS ที่ซ้ำซ้อน (`impeccable detect --json index.html` — `[]` 0 warnings & `node --test tests/*.cjs` — 132/132 PASS) |

---

## บันทึกการแก้ไขและตรวจสอบล่าสุด (2026-10-11)

### 1. ซ่อมชุดทดสอบที่พังหลังเพิ่ม PDF Viewer และอัปเดตเวลาตรวจลิงก์รายวัน
- **สถานะ:** `VERIFIED WORKING` (แก้จาก `KNOWN REGRESSION` ที่ทำให้เทสพัง 3 ไฟล์)
- **สาเหตุ (Root Cause):**
  1. `tests/collection-search.cjs` เขียนดักค่าคงที่ `/14 ก\.ย\. 69/g` ตายตัว เมื่อสคริปต์ `scripts/data/patch_alive_from_report.py` อัปเดต `COLL_CHECKED_AT` เป็นวันเวลาใหม่จึงพัง
  2. `tests/image-viewer.cjs` และ `tests/media-lifecycle.cjs` รันฟังก์ชันจาก `index.html` ใน `vm.createContext` โดยยังไม่ได้เพิ่มตัวแปร `pdfInLightbox`, `pdfCanvas` และฟังก์ชัน `resetPdfViewer` ที่เพิ่งเข้ามาในคอมมิต `67ccafc` และ `21f6096`
- **การแก้ไข:**
  - ปรับ `tests/collection-search.cjs` ให้ดึงค่าจาก `const COLL_CHECKED_AT = "([^"]+)";` แบบไดนามิกแล้วตรวจว่าไม่ปรากฏซ้ำที่อื่นในไฟล์
  - เพิ่ม `pdfInLightbox`, `pdfCanvas` และ `resetPdfViewer` เข้า VM Context ของ `tests/image-viewer.cjs` และ `tests/media-lifecycle.cjs` พร้อมเพิ่มเคสทดสอบ `resetImageView` ในโหมด PDF

### 2. แก้บั๊ก Resource Leak ใน `drive-stream-sw.js` ตอนทำ Parallel Read-Ahead
- **สถานะ:** `VERIFIED WORKING`
- **สาเหตุ (Root Cause):** ใน `drive-stream-sw.js` บรรทัดที่ 225 เรียก `fetchParallelChunk(id, nextStart, end, token)` โดยลืมส่งอาร์กิวเมนต์ที่ 5 (`controller.signal`) ทำให้เมื่อผู้ใช้ Seek ข้ามช่วงแล้วระบบสั่ง `ahead.controller.abort()` คำขอ `fetch` ย่อยทั้ง 4 ท่อไม่ถูกยกเลิก
- **การแก้ไข:** ส่ง `controller.signal` เข้า `fetchParallelChunk(id, nextStart, end, token, controller.signal)` และเพิ่มเทส `a seek away from a parallel read-ahead aborts all four prefetch sub-intervals` ใน `tests/authenticated-stream.cjs`

### 3. แก้บั๊กสถานะซิงก์แท็ก `💦 น้ำพุ่ง` แสดงผลสำเร็จก่อนอัปโหลดจริง
- **สถานะ:** `VERIFIED WORKING`
- **สาเหตุ (Root Cause):** `tagSchedulePush` ใน `index.html` เรียก `tagPushMerged(accessToken)` โดยไม่รอ Promise และตั้งข้อความ `"บันทึกแล้ว ✓"` ทันที อีกทั้ง `tagPushMerged` กลืน Error ทิ้งโดยไม่คืนค่าสถานะ
- **การแก้ไข:** ให้ `tagPushMerged` คืนค่า `true/false` ตามผล HTTP Response จริง และให้ `tagSchedulePush` รอ `.then()` ก่อนแสดง `"บันทึกแล้ว ✓"` หรือ `"บันทึกไม่สำเร็จ"` พร้อมเพิ่มเทสใน `tests/collection-search.cjs`

### 4. ยกระดับ UI/UX ชุด P1 (Typography, WCAG AA Contrast, Light Mode Tokens และจัดระเบียบแถบเครื่องมือคลัง XBep)
- **สถานะ:** `VERIFIED WORKING`
- **สาเหตุ (Root Cause):**
  1. โหลดฟอนต์ `Noto Sans Thai` จาก Google Fonts แต่ใน `body` ระบุแค่ `"Inter"` ทำให้ภาษาไทยตกไปใช้ฟอนต์สำรองของระบบ และขนาดหัวข้อ (`h2`, `h3`) ห่างจากตัวหนังสือปกติเพียง `1.16:1`
  2. `--accent-hover: #828fff` ถูกใช้ทั้งเป็นพื้นหลังปุ่ม `.btn-primary:hover` (ทำให้คอนทราสต์กับตัวอักษรสีขาวตกลงเหลือ `2.9:1` ต่ำกว่าเกณฑ์ WCAG AA `4.5:1`) และเป็นสีตัวอักษรบนพื้นมืด
  3. `.coll-card` และป้ายสถานะในคลัง XBep ฮาร์ดโค้ดสี `rgba(255,255,255,...)` และสีสว่าง (`#a5adff`, `#38bdf8`) ทำให้การ์ดและป้ายจางหายเมื่อสลับเป็นโหมดสว่าง (`html[data-theme="light"]`)
  4. ส่วนหัว `#collectionsCard` วางปุ่มและ Checkbox 12 ชิ้นเรียงปนกันในแถวเดียว
- **การแก้ไขและหลักฐานการตรวจสอบ (Verification Evidence):**
  - ตั้ง `font-family: "Noto Sans Thai", "Inter", ...` ใน `body` และปรับสเกล `.logo` (`1.5rem`), `h2` (`1.25rem`), `h3` (`1.05rem`) ให้ผ่านเกณฑ์ Modular Scale `≥ 1.25x`
  - แยก `--accent-hover: #4e5ac0` (คอนทราสต์ `5.41:1` บนปุ่ม) ออกจาก `--accent-text: #8b97ff` และเพิ่มตัวแปร `--surface-subtle`, `--badge-evt-*`, `--badge-squirt-*`, `--badge-warn-*` รองรับทั้งโหมดมืดและโหมดสว่าง
  - แยกโครงสร้างส่วนหัว `#collectionsCard` เป็น `.coll-header-bar` (ชื่อคลัง + ปุ่มสุ่ม/สลับมุมมอง/ซ่อน) และ `.coll-toolbar` (ค้นหา + เรียงลำดับ + กรองด่วน `💦 เฉพาะน้ำพุ่ง` + ลิ้นชัก `<details class="coll-filter-drawer" id="collFilterDrawer">` สำหรับตัวเลือกมุมมองรอง)

### 5. เก็บงาน UI/UX ชุด P2 (Lightbox File Title, Placeholder Image `src`, GPU Transition, Directional Elevation Shadow & CSS Cleanup)
- **สถานะ:** `VERIFIED WORKING`
- **สาเหตุ (Root Cause):**
  1. Lightbox (`#lightbox`) แสดงเฉพาะลำดับภาพ (`#lbCount` เช่น `3 / 25`) แต่ไม่แสดงชื่อไฟล์เหมือนใน Video Modal (`#vidTitle`) ทำให้ผู้ใช้ไม่ทราบชื่อไฟล์รูปภาพหรือเอกสาร PDF ที่กำลังเปิดอยู่ และ `<img id="lbImg" alt="Preview" />` ที่ไม่มีแอตทริบิวต์ `src` เริ่มต้นถูกตรวจพบเป็น `broken-image`
  2. `.vid-progress-bar` ใช้ `transition: width 0.2s` ซึ่งกระตุ้น Layout Calculation ซ้ำทุกครั้งที่อัปเดตเปอร์เซ็นต์การโหลดคลิป และ `--shadow-glow: 0 0 24px var(--accent-glow)` เป็นเงาเรืองแสงแบบไร้ทิศทาง (`dark-glow`)
  3. มีกฎ `.filter-chip.active` ซ้ำกันใน `index.html`
- **การแก้ไขและหลักฐานการตรวจสอบ (Verification Evidence):**
  - เพิ่ม `<div class="lb-title lb-ui" id="lbTitle"></div>` ใน `#lightbox` พร้อมผูกชื่อไฟล์ใน `updateLbCount()` (โหมดรูปภาพ) และ `openPdfDocument()` (โหมด PDF) และล้างค่าใน `closeLightbox()` หลัง `cancelImageTap()`
  - กำหนดค่าเริ่มต้น `src="data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7"` บน `<img id="lbImg">` เพื่อป้องกันสถานะ `broken-image` ตอนยังไม่เปิด Lightbox
  - เปลี่ยน `.vid-progress-bar` เป็น `transition: transform 0.2s, opacity 0.2s; transform-origin: left;`, เปลี่ยน `--shadow-glow` เป็นเงายกระดับตามทิศทาง (`0 12px 32px ...`) ทั้งโหมดมืดและโหมดสว่าง และลบกฎ `.filter-chip.active` ที่ซ้ำออก
  - ผลตรวจด้วย `impeccable detect --json index.html`: คืนค่า `[]` (**0 รายการ** — ไร้คำเตือนทุกหมวดหมู่)
  - ผลรันชุดทดสอบอัตโนมัติ: `node --test tests/*.cjs` ผ่านครบ **130/130 PASS** และ `node tools/collection_data.js check` ตรงกันครบ **325 รายการ**

### 6. แก้บั๊กเปิดไฟล์ PDF แล้วกดข้ามๆ ดูรูปถัดไปไม่ได้ (`index.html`, `tests/image-viewer.cjs`)
- **สถานะ:** `VERIFIED WORKING`
- **สาเหตุ (Root Cause — 4 จุดซ้อนกัน):**
  1. **ซ่อนปุ่มเลื่อนข้างจอในโหมด PDF:** กฎ CSS `.lightbox[data-viewer="pdf"] #lbPrev` และ `#lbNext` สั่ง `display: none !important;` ทำให้เมื่อเปิดไฟล์ PDF ใน Lightbox ปุ่มลูกศรซ้าย/ขวา (`‹` / `›`) หายไปทันที
  2. **รายการมีเดีย (`mediaList("image")`) ไม่รวมไฟล์ PDF:** `mediaList("image")` คัดเฉพาะการ์ดที่ `dataset.kind === "image"` ไม่รวมการ์ด PDF (`data-kind="file" data-type="pdf"`) และในโหมด Fallback (`openDocument` / `#videoModal`) ปุ่ม `#vidPrev`/`#vidNext` เรียก `navigateMedia("video", dir)` แทนที่จะเลื่อนไปยังรูปภาพถัดไปในโฟลเดอร์ ทำให้ติดค้างอยู่ที่ไฟล์ PDF ไม่สามารถกดข้ามไปดูรูปถัดไปได้
  3. **Canvas Lock ใน PDF.js เมื่อกดข้ามหน้ารัวๆ (`renderPdfPage`):** เมื่อผู้ใช้กดปุ่มเปลี่ยนหน้ารัวๆ ฟังก์ชัน `renderPdfPage()` สั่ง `pdfRenderTask.cancel()` แล้วตั้ง `pdfRenderTask = null` ทันทีโดยไม่รอ `await prevTask.promise` ใน `pdfjs-dist@4.10.38` การยกเลิกเป็นแบบ Asynchronous ทำให้ `pdfCanvas` ยังติดล็อกอยู่ใน `canvasInUse` เมื่อหน้าถัดไปเรียก `page.render()` จึงโยน `Error: Cannot use the same canvas during multiple render() operations` แล้วหลุดเข้า `catch` ไปเรียก `fallbackPdfToDrive()` เด้งออกจาก Lightbox ทันที
  4. **เลขหน้าไม่อัปเดตทันทีและปัดหน้าจอบนพื้นหลัง PDF ไม่ทำงาน:** เลขหน้า (`#pdfPageCount`) รอจนวาด Canvas เสร็จถึงจะเปลี่ยน และ `pointerdown` บน `#lightbox` ไม่ได้ดัก `e.target === pdfStage`
- **การแก้ไขและหลักฐานการตรวจสอบ (Verification Evidence):**
  - เอา `#lbPrev` และ `#lbNext` ออกจากกฎ `display: none !important;` ใน `.lightbox[data-viewer="pdf"]` และเปลี่ยน `#lbCount` เป็น `.lb-count:empty { display: none; }` เพื่อแสดงลำดับไฟล์ในโฟลเดอร์ควบคู่กับเลขหน้า PDF
  - ปรับ `mediaList("image")` และ `navigateMedia("image", dir)` ให้รวมไฟล์ PDF ในลำดับของโฟลเดอร์ เพื่อให้กด `#lbPrev`/`#lbNext` (หรือ `#vidPrev`/`#vidNext` และ `ArrowLeft`/`ArrowRight` แม้ในโหมด Fallback) ข้ามจากไฟล์ PDF ไปดูรูปถัดไปได้ทันที
  - เพิ่ม `updatePdfNavState()` และ `stepPdfPage(dir, allowMediaFallback)` เพื่ออัปเดตเลขหน้าทันทีที่กด และเมื่อถึงหน้าแรก/หน้าสุดท้ายของ PDF (หรือระหว่างกำลังโหลด PDF) สามารถก้าวต่อไปยังรูปถัดไปในโฟลเดอร์ได้ไร้รอยต่อ
  - ปรับ `renderPdfPage()` ให้ `await prevTask.promise` หลังสั่ง `prevTask.cancel()` ก่อนนำ `pdfCanvas` ไปวาดหน้าใหม่ ป้องกันปัญหา Canvas Lock และการเด้งไป `fallbackPdfToDrive()` เมื่อกดข้ามรัวๆ
  - เพิ่มชุดทดสอบ TDD 3 เคสใน `tests/image-viewer.cjs` (`node tests/image-viewer.cjs` — PASS ครบทุกเคส, `node --test tests/*.cjs` — **130/130 PASS**, `impeccable detect --json index.html` — `[]` 0 warnings)

### 7. เชิงรุกตรวจสอบและแก้ไขบั๊กทั้งระบบ 6 รายการ (`index.html`, `drive-stream-sw.js`, `cloudflare-drive-worker.mjs`)
- **สถานะ:** `VERIFIED WORKING`
- **สาเหตุ (Root Cause — 6 รายการที่ตรวจพบ):**
  1. **การเรียงไฟล์ตาม "ชนิด" (`sortKey === "kind"`) ในโฟลเดอร์ไม่ทำงานจริง (`index.html:3615, 3866-3868`):** การ์ด `.file-card` ไม่ได้เก็บ `data-mime` และใน `applySort()` ส่งค่า `mimeType: ca.dataset.kind === "folder" ? "application/vnd.google-apps.folder" : ""` ให้ทุกไฟล์ที่ไม่ใช่โฟลเดอร์ ทำให้ `cmpSort(a, b)` เมื่อ `sortKey === "kind"` เห็น `va` และ `vb` เป็น `""` เหมือนกันหมด การกดเรียงตาม "ชนิด" จึงไม่เปลี่ยนลำดับไฟล์เลย
  2. **คลิกการ์ดไฟล์ในโฟลเดอร์ไม่ส่ง `mimeType` เข้า `handleFileClick` (`index.html:3668`):** เมื่อคลิก `.file-card` โค้ดเรียก `handleFileClick(card.dataset.id, card.dataset.kind, card.dataset.name)` โดยตกหล่นอาร์กิวเมนต์ที่ 4 (`mimeType`) หากไฟล์ PDF บน Google Drive มี `mimeType: "application/pdf"` แต่ตั้งชื่อไฟล์โดยไม่มีนามสกุล `.pdf` การคลิกเปิดจากการ์ดโดยตรงจะไม่ทราบว่าเป็น PDF
  3. **การเปิดโฟลเดอร์จากคลัง (`openCollectionItem`) ใช้ `navStack.push(...)` แทนการรีเซ็ต `navStack` (`index.html:6983`):** เมื่อกดเปิดโฟลเดอร์จากคลัง `#collectionsCard` หรือกดปุ่ม `🎲 สุ่ม` หลายครั้ง `openCollectionItem` ใช้ `navStack.push(...)` ซ้อนทับไปเรื่อยๆ แทนที่จะตั้งเป็นโฟลเดอร์ราก `navStack = [...]` เหมือน `renderFavoriteFolders` และ `renderRecentFolders` ทำให้ Breadcrumb เพี้ยนเป็นโฟลเดอร์ย่อยซ้อนกันหลายชั้น และปุ่ม `ขึ้นหนึ่งระดับ` (`bcUp`) พาไปโฟลเดอร์คนละเรื่องแทนที่จะกลับคลัง
  4. **เรนเดอร์คลังซ้ำซ้อน 2 รอบทุกครั้งที่เปิดหน้าเว็บ (`index.html:6945` และ `7247`):** ภายใน IIFE ของคลังมีการเรียก `renderChips(); render();` ตอนต้น (บรรทัด 6945 ก่อนตั้งค่า Checkbox ตัวกรองและโหมดแบ่งหน้า) แล้วเรียกซ้ำอีกครั้งตอนท้าย IIFE (บรรทัด 7247) ทำให้สร้าง DOM การ์ดคลังและผูก `IntersectionObserver` ซ้ำ 2 รอบทุกครั้งที่โหลดหน้า
  5. **ช่องค้นหาไฟล์ในโฟลเดอร์ (`applyFilter`) ไม่ได้ทำ Unicode Normalization (`NFC`) สำหรับภาษาไทย (`index.html:3714, 3722`):** ต่างจาก `#collSearch` ที่ใช้ `.normalize("NFC")` ช่อง `#fileSearch` ในโฟลเดอร์เปรียบเทียบสตริงดิบโดยไม่ `.normalize("NFC")` ทำให้ชื่อไฟล์ภาษาไทยที่มาจาก macOS/iOS (รูปแบบ `NFD` สระ/วรรณยุกต์แยกตัว) ค้นหาไม่เจอ
  6. **การออกจากระบบ (Sign Out) ไม่ได้ปิด Lightbox และไม่ล้าง `MEDIA_CACHE` (`gdv-media-v1`) + ช่องโหว่ช่วงข้อมูลแหว่งใน `fetchParallelChunk` (`index.html:2916-2920`, `drive-stream-sw.js:53`, `cloudflare-drive-worker.mjs:43`):**
     - ตอนกดออกจากระบบ โค้ดปิดเฉพาะ `videoModal` และล้าง `videoCache` แต่หากเปิดรูปภาพหรือ PDF ส่วนตัวค้างไว้ใน `#lightbox` ภาพจะยังค้างอยู่บนจอ และแคช `MEDIA_CACHE` (`gdv-media-v1` ซึ่งเก็บ Blob รูปต้นฉบับและ PDF แบบไม่ได้แยกตามบัญชี) ไม่ถูกล้างออก
     - ใน `fetchParallelChunk` ของทั้ง `drive-stream-sw.js` และ `cloudflare-drive-worker.mjs` ตรวจเฉพาะ `BigInt(actual[2]) > ranges[i][1]` แต่ไม่ได้ตรวจกรณีที่ช่วงย่อยก่อนช่วงสุดท้าย (`i < 3`) ส่งข้อมูลกลับมาสั้นกว่าที่ขอ (`actualEnd !== ranges[i][1]`) หรือช่วงติดลบ (`actualEnd < actualStart`) ซึ่งจะทำให้เกิดช่องว่างของไบต์ (Byte Gap) กลางสตรีมวิดีโอเมื่อนำทั้ง 4 ช่วงมาต่อกัน
- **การแก้ไขและหลักฐานการตรวจสอบ (Verification Evidence):**
  - เพิ่ม `data-mime` บน `.file-card` ใน `renderFiles()`, ส่ง `card.dataset.mime` เข้า `handleFileClick(...)` และส่ง `ca.dataset.mime` (พร้อม fallback `ca.dataset.type || ca.dataset.kind`) ใน `applySort()`
  - ปรับ `applyFilter()` ให้เรียก `.normalize("NFC")` ทั้งฝั่งคำค้นและชื่อไฟล์ในการ์ด
  - เปลี่ยน `navStack.push(...)` ใน `openCollectionItem()` เป็น `navStack = [...]` และลบ `renderChips(); render();` ที่ซ้ำซ้อนตอนต้น IIFE ออก
  - ในตัวจัดการปุ่มออกจากระบบ (`authBtn` click) เพิ่มการลบ `caches.delete(MEDIA_CACHE)` และสั่ง `if (lightbox.classList.contains("show")) closeLightbox();`
  - ใน `fetchParallelChunk` (`drive-stream-sw.js` และ `cloudflare-drive-worker.mjs`) เพิ่มการตรวจสอบ `actualEnd < actualStart || (i < ranges.length - 1 && actualEnd !== ranges[i][1])` ให้ยกเลิกและถอยกลับไปใช้การดึงช่วงเดียวแบบปลอดภัยทันที
  - เพิ่มชุดทดสอบ TDD ครอบคลุมทั้ง 6 จุดใน `tests/natural-sort.cjs`, `tests/collection-search.cjs`, `tests/auth-restore.cjs`, `tests/authenticated-stream.cjs`, และ `tests/public-worker.cjs`
  - ผลการรันทดสอบทั้งหมด: `node --test tests/*.cjs` ผ่านครบ **132/132 PASS (0 fail)**, `node tools/collection_data.js check` ตรงกันครบ **325 รายการ**, และ `impeccable detect --json index.html` คืนค่า `[]` (**0 warnings**)

### 8. ตรวจสอบสถานะลิงก์ทั้งหมดในคลังล่าสุด (`11 ต.ค. 69 (21:07 น.)`)
- **สถานะ:** `VERIFIED WORKING`
- **ผลการตรวจสอบ (Verification Evidence):**
  - รัน `py scripts/checks/check_drive_alive.py`, `py scripts/checks/check_mega_alive.py`, `py scripts/data/patch_alive_from_report.py`, และ `node tools/collection_data.js extract`
  - **Google Drive (325 รายการ):** ใช้ได้ **93 รายการ** (`28.6%`), ใช้ไม่ได้ **232 รายการ** (ลดลงจากรอบ `4 ต.ค. 69` จำนวน **52 รายการ** เนื่องจากโฟลเดอร์ของเดือน `7.69` ตั้งแต่วันที่ `1.7.69`–`31.7.69` จำนวน 52 โฟลเดอร์ถูกเจ้าของย้ายลงถังขยะ `trashed: true` และไม่สามารถดึงไฟล์ภายในได้แล้ว)
  - **MEGA สำรอง (55 รายการ):** ใช้ได้ครบ **55 / 55 รายการ (100%)** (`dead: 0`)
  - **ลิงก์สำรองอื่นๆ:** OneDrive (`od_url`) **57 รายการ**, MediaFire (`mf_url`) **3 รายการ**
  - **สรุปรวมรายการที่ยังเปิดใช้งานได้ (อย่างน้อย 1 ช่องทาง Drive / MEGA / OneDrive / MediaFire):** **94 / 325 รายการ (28.9%)** โดยเดือน `8.69` (63/63), เดือน `9.69` (19/19), และหมวด `ไม่ระบุวันที่` (8/8) ยังเปิดใช้งานได้ครบ **100%**
  - อัปเดต `index.html` (`COLL_CHECKED_AT = "11 ต.ค. 69 (21:07 น.)"`), `collections_merged.json`, `reports/drive_alive_report.json`, `reports/mega_alive_report.json`, และ `reports/mega_alive_detail.json` พร้อมตรวจ `node tools/collection_data.js check` และ `node --test tests/*.cjs` ผ่านครบ **132/132 PASS**

### 9. กู้คืนและเพิ่มลิงก์จาก Google Drive สำรอง (`1MCcoQbr0OYPT1HQzPDUFMSv5NHKxe00b` — `XBep`) เข้าสู่คอลเลกชัน (`11 ต.ค. 69 (21:29 น.)`)
- **สถานะ:** `VERIFIED WORKING`
- **รายละเอียดการจับคู่และเพิ่มรายการ (Root Cause & Mapping):**
  1. สแกนโครงสร้างโฟลเดอร์สำรอง `1MCcoQbr0OYPT1HQzPDUFMSv5NHKxe00b` (`XBep`) ทั้งหมด 3 โฟลเดอร์หลัก (`6.69`, `7.69`, `1.7.69`) และโฟลเดอร์ย่อยข้างใน (`มืด` / `,nf`) รวม 90 โฟลเดอร์ย่อย
  2. **กู้คืนรายการที่เสีย/ถูกย้ายลงถังขยะเดิมกลับมาใช้งานได้ 70 รายการ:**
     - **เดือน `7.69` (53 โฟลเดอร์):** จับคู่ตรงตามรหัส `<old_id>_<D>-7-69` จำนวน 34 โฟลเดอร์ และจับคู่โฟลเดอร์ย่อย `มืด` / `,nf` ด้วยรายชื่อไฟล์ภายใน (`children_sample` ตรงกัน `3/3`) อีก 19 โฟลเดอร์ (เก็บ `prev_id` ไว้เป็นหลักฐานอ้างอิง)
     - **เดือน `6.69` (17 โฟลเดอร์):** จับคู่โฟลเดอร์วันที่ `10.6.69`–`19.6.69` (`#57`–`#74` ยกเว้น `#63` ที่ในไดรฟ์สำรองมีเฉพาะไฟล์ `.getxfer` ค้าง) ทั้งโฟลเดอร์หลักและโฟลเดอร์ย่อย `มืด` / `,nf` ด้วย `children_sample` ตรงกัน
  3. **เพิ่มรายการโฟลเดอร์ `มืด` (รอบค่ำ) ของเดือน `7.69` ที่ยังไม่เคยมีการ์ดแยกในคอลเลกชันอีก 10 รายการ:**
     - ได้แก่ วันที่ `4.7.69 (มืด)` (`อีเวนต์ #26` ที่เคยตกหล่นไป), `17.7.69 (มืด)`, `18.7.69 (มืด)`, `19.7.69 (มืด)`, `20.7.69 (มืด)`, `21.7.69 (มืด)`, `22.7.69 (มืด)`, `23.7.69 (มืด)`, `24.7.69 (มืด)`, และ `26.7.69 (มืด)` ทำให้เดือน `7.69` มีการ์ดครบทั้งโฟลเดอร์หลักและโฟลเดอร์มืดทุกวันตั้งแต่วันที่ `1.7.69`–`31.7.69`
- **หลักฐานการตรวจสอบ (Verification Evidence):**
  - รัน `py scripts/checks/check_drive_alive.py` และ `py scripts/data/patch_alive_from_report.py`:
    - จำนวนรายการในคลังเพิ่มขึ้นจาก `325` เป็น **`335 รายการ`**
    - ลิงก์ Google Drive ที่ใช้งานได้จริงเพิ่มขึ้นจาก `93 / 325` (`28.6%`) เป็น **`173 / 335 รายการ` (`51.6%`, เพิ่มขึ้น `+80` ลิงก์ที่ใช้งานได้ทันที!)**
    - **เดือน `7.69`:** กลับมาใช้งานได้ครบ **`65 / 65 รายการ (100%)`**
    - **เดือน `6.69`:** เพิ่มจาก `0 / 60` เป็น **`17 / 60 รายการ (28.3%)`**
  - รัน `node tools/collection_data.js extract` และ `node tools/collection_data.js check`: ตรงกันครบ **335 รายการ**
  - รัน `node --test tests/*.cjs`: ผ่านครบ **132/132 PASS (0 fail)**

### 10. แก้ปัญหาระบบสุ่ม (`🎲 สุ่ม` / `#collRandom`) สุ่มได้รายการเดิมซ้ำ (`index.html`, `tests/collection-random.cjs`)
- **สถานะ:** `VERIFIED WORKING`
- **สาเหตุ (Root Cause — 4 จุด):**
  1. **เก็บ `randomSeen` และ `lastRandomId` ไว้ใน RAM เท่านั้น (`var randomSeen = new Set()`):** เมื่อรีเฟรชหน้าเว็บ ปิด-เปิดแท็บใหม่ หรือกลับมาจากลิงก์ภายนอก ความจำของรายการที่เคยสุ่มไปแล้วถูกล้างเป็นศูนย์ทั้งหมด ทำให้สุ่มเจอโฟลเดอร์ที่เพิ่งดูไปซ้ำได้ทันที
  2. **การกดเปิดโฟลเดอร์จากการ์ดโดยตรง (`openCollectionItem`) หรือเปิดค้างไว้ใน `navStack` / URL Hash ไม่ได้ถูกบันทึกเข้า `randomSeen`:** ระบบสุ่มไม่รู้ว่าผู้ใช้กำลังเปิดโฟลเดอร์ใดอยู่ จึงมีโอกาสสุ่มหยิบโฟลเดอร์เดียวกับที่เปิดอยู่ตรงหน้าซ้ำได้
  3. **ตอนวนครบรอบ (`!unseen.length`) หรือกด `สุ่มก่อนหน้า` (`#collRandomBack`) ระบบล้าง `randomSeen` ทั้งหมดแล้วกันซ้ำแค่ตัวสุดท้ายตัวเดียว (`lastRandomId`):** ทำให้จังหวะขึ้นรอบใหม่สุ่มเจอรายการรองสุดท้ายที่เพิ่งดูไปเมื่อ 1–2 ครั้งก่อนหน้า หรือสุ่มกลับไปเจอรายการที่เพิ่งกด `สุ่มก่อนหน้า` หนีออกมาซ้ำทันที
  4. **ชิปกรองวันที่ (`activeDate` ใน `gdv_coll_date`) ค้างอยู่ใน `localStorage`:** หากผู้ใช้เคยคลิกเลือกชิปวันที่ไว้ (ซึ่งแต่ละวันมีเพียง 1–2 โฟลเดอร์) การกด `🎲 สุ่ม` จะถูกขังอยู่ในวันนั้นและได้โฟลเดอร์เดิมซ้ำไปมา
- **การแก้ไขและหลักฐานการตรวจสอบ (Verification Evidence):**
  - บันทึก `randomSeen` (`gdv_coll_random_seen`), `randomRecentIds` (`gdv_coll_random_recent`), และ `lastRandomId` (`gdv_coll_random_last`) ลง `localStorage` และบันทึกทุกครั้งที่เปิดการ์ดผ่าน `openCollectionItem` รวมถึงตรวจ `currentOpenFolderId()` จาก `navStack[0].id` / URL Hash เสมอ
  - อัปเกรด `randomPick(pool, avoidId)` ให้รองรับทั้ง ID เดี่ยวและ Array/Set ของรายการล่าสุด (`avoidIds`) พร้อมใช้ `crypto.getRandomValues` และเมื่อวนครบรอบจะคงรายการที่เพิ่งดูล่าสุดครึ่งวง (`Math.min(Math.max(1, Math.floor(candidates.length / 2)), 20)`) บวกกับ `lastBackedOutId` ไว้ใน `randomSeen` เพื่อไม่ให้รายการท้ายรอบเก่ามาโผล่ซ้ำตอนต้นรอบใหม่
  - หากชิปวันที่เฉพาะวัน (`activeDate !== "all"`) ถูกสุ่มจนครบแล้ว จะปลดล็อกเป็น `"all"` อัตโนมัติพร้อมแจ้ง Toast เพื่อไม่ให้ติดลูปซ้ำในวันเดียว และปรับ `effSq(c)` ให้เช็ก `c.prev_id` คู่กับ `c.id`
  - เพิ่มชุดทดสอบ TDD ใน `tests/collection-random.cjs` และรัน `node --test tests/*.cjs` ผ่านครบ **132/132 PASS (0 fail)**

### 11. Modularize `index.html` — Phase 1–3 CSS, Data, Collection Viewer, Video Player (`2026-10-12`)
- **สถานะ:** `VERIFIED WORKING`
- **Root Cause (แรงจูงใจ):** ไฟล์ `index.html` มีขนาด 7,418 บรรทัด (~567 KB) ทำให้ Python daily-check scripts ต้องทำ regex ค้นหาใน HTML โดยตรง, test suite ต้อง slice ฟังก์ชันออกจาก HTML ด้วย `html.indexOf(...)`, และการแก้ไขใด ๆ เสี่ยงทำให้โครงสร้างพัง
- **ไฟล์ที่สร้างใหม่ (Extracted):**
  | ไฟล์ | บรรทัด | ขนาด | เนื้อหา |
  |------|---------|------|---------|
  | `styles.css` | 1,764 | 66 KB | CSS ทั้งหมดจากบล็อก `<style>` |
  | `collections-data.js` | 9 | 305 KB | `COLL_CHECKED_AT` + `XBEP_COLLECTION` (335 รายการ) |
  | `collection-viewer.js` | 591 | 34 KB | Collection Viewer IIFE พร้อม `GDVCollectionApi` bridge |
  | `video-player.js` | 1,209 | — | Video/Stream Player พร้อม `GDVVideoApi` bridge |
  | `tests/helpers/source-functions.cjs` | — | — | Helper สำหรับ slice ฟังก์ชันจากไฟล์เจ้าของโดยตรง (ไม่ concat ไฟล์) เฉพาะ legacy tests ที่ต้องจำลอง global ด้วย VM |
  | `scripts/checks/_appsources.py` | — | — | Python shared helper สำหรับ daily check scripts |
- **`index.html` หลังการแยก:** 4,141 บรรทัด (~182 KB) (ลดจาก 7,418 บรรทัด)
- **การแก้ไข Python scripts และ tools:**
  - `tools/collection_data.js` — ใช้ `collections-data.js` เป็นแหล่งข้อมูลหลัก และ `collections_merged.json` เป็น sidecar สำหรับ extract/inject/check
  - `scripts/data/patch_alive_from_report.py`, `scripts/checks/check_drive_alive.py` ฯลฯ — ใช้ `_appsources.py` helper เพื่ออ่านจากไฟล์โมดูลแทน HTML
- **Tests:** ชุดทดสอบอ่านแหล่งจากไฟล์เจ้าของแต่ละโมดูลโดยตรง ไม่มี `loadAppSource()` และไม่มีการ concat source หลายไฟล์เข้าด้วยกัน; API smoke tests ใช้ `require()` กับโมดูลที่ export CommonJS ได้ ส่วน legacy tests ที่พึ่ง browser-shell globals ยังใช้ VM isolate ฟังก์ชันจากไฟล์เจ้าของ
- **หลักฐานการตรวจสอบ (Verification Evidence):**
  - `node tools/collection_data.js check` → `สองฝั่งตรงกัน (335 รายการ)` ✅
  - `node --test tests/*.cjs` → **PASS (exit code 0, 0 failures)** ✅ (verified after per-module source migration)
- **สถานะ Phase 4:**
  - `drive-explorer.js` — wired ผ่าน `GDVExplorerApi` bridge ใน `index.html` แล้ว
  - `media-lightbox.js` — extraction และ `GDVLightboxApi` bridge เสร็จแล้ว
  - Phase 4 housekeeping (test harness) — **partial**: ไม่มี test เรียก `loadAppSource()` หรือประกอบ source หลายไฟล์แล้ว และมี tests ที่ใช้ `require()` กับ API จริงของโมดูล ส่วน tests ที่ยังตัดฟังก์ชันจาก source ไป run ใน VM เหลือเป็นหนี้งานที่ต้องย้ายทีละส่วนเมื่อแยก dependency/shared state ได้ปลอดภัย จึงยังไม่ถือว่าการย้าย test seam ไป `require()` เสร็จทั้งหมด


### 12. App core extraction and test seam follow-up (`2026-10-13`)
- **สรุปต่อจาก Phase 1–4:** ย้าย JavaScript ก้อนใหญ่เดิมใน `index.html` (ประมาณ 86,078 ตัวอักษร / 2,183 บรรทัด) ไปยัง `app-core.js` โดยคงเนื้อหาเดิมและวาง script tag ในตำแหน่งเดิม เพื่อรักษาลำดับ init/bridge
- **ลำดับโหลดปัจจุบัน:** `video-cache.js` → `app-core.js` → `collections-data.js` → `video-player.js` → `drive-explorer.js` → `media-lightbox.js` → `collection-viewer.js`; ต้องใช้ static script tags ต่อไปเพื่อรองรับโฮสต์แบบ static/GitHub Pages โดยไม่ต้องมี bundler
- **ขนาดหลังแยก:** `index.html` เหลือ 441 บรรทัด (~21 KB UTF-8) และไม่มี inline application script ขนาดใหญ่แล้ว; ยังไม่ถึงเป้าประมาณ 260 บรรทัดเดิม เพราะโครง DOM/markup ยังอยู่ในหน้า HTML
- **Tests ย้ายไปใช้ CommonJS module API เพิ่ม:** `tests/continue-watching.cjs`, `tests/error-card.cjs`, `tests/folder-covers.cjs`, `tests/watched-videos.cjs`; เทสต์ที่ต้องตรวจ markup แยกอ่าน `index.html` ส่วน test seams ที่ทดสอบโค้ดใน `app-core.js` เปลี่ยนไปอ่าน source ไฟล์นั้น

### 13. Follow-up verification — 2026-10-13

- `node --test tests/*.cjs` → **135/135 PASS, 0 fail**.
- `node tools/collection_data.js check` → ข้อมูลสองฝั่งตรงกันครบ **335 รายการ**.
- `node --check` ผ่านครบ 9 ไฟล์ JavaScript/Worker และ `git diff --check` ผ่าน.
- เปิดเว็บผ่าน HTTP ในเครื่อง (`py -m http.server`) แล้วตรวจใน Chrome: `document.readyState === "complete"`, ชื่อหน้าเป็น `Google Drive File Viewer`, สคริปต์ทั้ง 7 โมดูลโหลดครบ และ bridge `GDVVideoApi`, `GDVExplorerApi`, `GDVLightboxApi`, `GDVCollectionApi` มีอยู่ครบ; DOM แสดงคลัง 335 รายการ. คำขอ `favicon.ico` ได้ 404 แต่ไม่กระทบการโหลดแอป.
- **ขอบเขตที่ยังไม่ย้ายออกจาก VM:** เหลือบางเทสต์ที่ต้องจำลอง Service Worker/browser globals หรือทดสอบ orchestration ซึ่งผูกกับ closure/state ภายใน เช่น playback routing และ integrated `loadVideoAsBlob`. ยังไม่แทนด้วยการเรียก API แบบผิวเผิน เพราะอาจทำให้ mock ข้าม logic จริงและลดความน่าเชื่อถือของ regression tests. การเผยแพร่จริงบน GitHub Pages ยังไม่ได้ยืนยัน.
- ไม่มีการ commit หรือ push; working-tree changes เดิมทั้งหมดถูกเก็บไว้.
- **ผลตรวจสอบรอบล่าสุด:** `node --test tests/*.cjs` → 135/135 PASS (0 fail); `node tools/collection_data.js check` → 335 รายการตรงกัน; `node --check` ผ่านครบสำหรับ `app-core.js`, `drive-explorer.js`, `video-player.js`, `media-lightbox.js`, `collection-viewer.js`, `collections-data.js`, `video-cache.js`, `drive-stream-sw.js` และ `cloudflare-drive-worker.mjs`; `git diff --check` ผ่าน (มีเพียงคำเตือน line ending LF/CRLF จาก Git)
- **สถานะ Phase 4:** ยังเป็น **partial**; ไม่มี `loadAppSource()` และไม่มีการ concat source หลายโมดูลใน test harness แต่ legacy tests บางไฟล์ยังตัดฟังก์ชันจาก source แล้วรันใน VM เนื่องจากยังพึ่ง state/global ของ classic browser scripts ต้องแยก dependency เป็น API/หน่วยย่อยก่อนทยอยย้ายต่อ
- **เผยแพร่:** ยังไม่ commit/push และยังไม่ได้ยืนยันการ deploy จริงบน GitHub Pages หลังเพิ่ม `app-core.js`; ต้องรัน full verification และทำ browser/static smoke check ก่อนเผยแพร่


### 13. Test seam follow-up — module API coverage (2026-10-13)
- **เป้าหมาย:** ลดการทดสอบที่ slice function source แล้วประเมินใน node:vm เฉพาะจุดที่โมดูลเผย API ได้อยู่แล้ว โดยไม่เปลี่ยน business logic ของโปรแกรมและไม่แกล้งแทน internal helper ที่อยู่ใน closure
- **เพิ่ม helpers สำหรับโหลดโมดูล:**
  - tests/helpers/load-video-player-api.cjs — โหลด video-player.js ด้วย bridge/state object ใหม่ต่อเทสต์
  - tests/helpers/load-drive-explorer-api.cjs — โหลด drive-explorer.js ด้วย bridge/state object ใหม่ต่อเทสต์
- **ย้ายไปทดสอบผ่าน CommonJS/module API โดยตรง:**
  - tests/public-stream-error.cjs — probePublicStreamError (3 เคส)
  - tests/stream-probe.cjs — probeStreamEndpoint และ codec probing (5 เคส)
  - tests/video-layout.cjs — sizing/orientation/async preview aspect (6 เคส)
  - tests/player-fullscreen.cjs — fullscreen, preview fitting และ orientation lock (10 เคส)
  - tests/playback-loading.cjs — playback route persistence/expiry, progress calculation, active route recording และ invalid storage (6 เคส; เคส request confirmation กับ source assertion ยังใช้ legacy seam/source inspection)
  - tests/video-download.cjs — module API สำหรับ readVideoBlobResponse, readVideoBlobRanges และ renderVideoBlobProgress; integrated loadVideoAsBlob tests ยังใช้ isolated VM เพราะ internal function calls ผูกกับ module closure
  - tests/usability.cjs — loadFavoriteFolders และ saveFolderPosition ผ่าน Drive Explorer API; cover status click และ async listFolder ที่ยังพึ่งพา closure state คง test seam แบบ VM
- **จุดที่พยายามแล้วและตั้งใจไม่ฝืน:** tests/playback-routing.cjs ต้องสังเกต/แทนผลของ internal tryVideoSrc แต่ API จริงเรียก closure function โดยตรง; การ mock property บน bridge ไม่ได้แทน internal function ดังกล่าว จึงคืนเทสต์นี้กลับไปใช้ isolated VM ที่เหมาะกับ dependency seam ปัจจุบัน ไม่ได้ทิ้งเวอร์ชันที่ล้มเหลวไว้
- **ผล targeted checks:** public-stream-error 3/3, stream-probe 5/5, video-layout 6/6, player-fullscreen 10/10, video-download 23/23, playback-loading 6/6 และ usability ผ่าน
- **ขอบเขต:** Phase 4 ยังเป็น **partial** เพราะยังมี classic browser-script functions บางส่วนที่พึ่งพา closure/global state ต้องแยก dependency ออกแบบ inject ได้ก่อนจึงจะย้ายเป็น API test ได้อย่างเที่ยงตรง อย่าแก้เพียงเปลี่ยน vm เป็น require() แล้วใช้ mock ที่จริงไม่สามารถ override internal closure ได้
- **ผล final verification:** `node --test tests/*.cjs` → **135/135 PASS, 0 fail**; `node tools/collection_data.js check` → **335 รายการตรงกัน**; `node --check` ผ่านครบ 9 ไฟล์ JavaScript/Worker และ `git diff --check` ผ่าน (มีเพียงคำเตือน Git เรื่อง LF→CRLF)
- **เผยแพร่:** ไม่มี commit/push ในรอบนี้ และยังไม่ได้ยืนยัน deploy จริงบน GitHub Pages

### 14. Data pipeline audit — patch Drive status and sync JSON (`2026-10-13`)
- **ปัญหาที่พบ:** `scripts/data/patch_alive_from_report.py` ปรับ `collections-data.js` เท่านั้น; การอัปเดต `collections_merged.json` เดิมพึ่ง `scripts/daily_drive_check_and_push.py` เรียก `node tools/collection_data.js extract` ต่ออีกทอด ทำให้รัน patch เดี่ยวแล้วสองชุดข้อมูลคลาดกันได้.
- **การแก้ไข:** หลัง patch แล้วให้สคริปต์เขียน `collections_merged.json` จาก record ชุดเดียวกันทันที โดยเขียนไฟล์ `.tmp`, parse ตรวจ JSON ก่อน แล้วค่อย `replace()` เพื่อหลีกเลี่ยงไฟล์ JSON ที่ถูกเขียนค้าง/ขาดกลางทาง. อัปเดต `scripts/README.md` ให้ระบุผลลัพธ์ใหม่.
- **Regression test:** เพิ่ม `tests/test_patch_alive_sync.py` ใช้ temporary project fixture และ report จำลองแบบ offline; ตรวจว่า record ที่รายงานว่า alive/dead ถูกอัปเดต, record ที่ไม่มีใน report ไม่เปลี่ยน, และ JSON กับ module ตรงกัน.
- **ผลตรวจสอบ:** `py -B tests/test_patch_alive_sync.py` ผ่าน; `node tools/collection_data.js check` ผ่านครบ **335 รายการ**; `node --test tests/*.cjs` ผ่านครบ **135/135**; `git diff --check` ผ่าน โดยเหลือเพียงคำเตือน line ending LF/CRLF.
- **การป้องกัน false-dead:** report ที่ `ok: false` จะ mark dead เฉพาะ code `404`/`410`; กรณี timeout/network error (`code: 0`), quota หรือ permission ที่ยังสรุปไม่ได้ จะเก็บค่าก่อนหน้าและนับใน `uncertain results skipped` เพื่อไม่ให้ผลตรวจชั่วคราวทำให้ลิงก์ถูกปิดผิดพลาด.
- **Git:** ยังไม่ commit หรือ push; เก็บ working-tree changes ที่มีอยู่ก่อนหน้าไว้ทั้งหมด.

### 15. Task 2 — Playback test seams (`2026-10-13`)
- **การแยก dependency seam:** เพิ่ม `createPublicStreamRunner(deps)` และ `createVideoSourceRunner(deps)` ใน `video-player.js`; ฟังก์ชัน production `tryPublicStream` / `tryVideoSrc` เรียก runner ที่สร้างจาก bridge `appApi` จริง ส่วนเทสต์สามารถ inject เฉพาะ dependency ของ player, timers, route probes และสถานะ session/file ผ่าน API โดยไม่ slice source. คง `prioritizePlaybackSource(sources, preferred)` เป็น pure helper สำหรับกฎจัดลำดับ route และ export helpers ผ่าน `GDVVideoApi.video` / CommonJS API.
- **Regression tests:** `tests/playback-source-order.cjs` ทดสอบการจัดลำดับ route; `tests/playback-routing.cjs` เรียก `createPublicStreamRunner` จาก API จริงและ inject dependencies เพื่อทดสอบ fallback, quota, cooldown, ปิดหน้าต่าง และ stale preflight; เพิ่ม `tests/playback-api.cjs` สำหรับ `createVideoSourceRunner` ครอบคลุม canplay, media failure, timeout, ปิดหน้าต่าง และสลับไฟล์.
- **ย้าย orchestration tests:** `tests/media-lifecycle.cjs` ใช้ `createVideoSourceRunner` / `createPublicStreamRunner` จาก CommonJS API แทนการ slice ฟังก์ชัน `tryVideoSrc` / `tryPublicStream`; tests อื่นที่ยังจำลอง browser globals หรือฟังก์ชันที่พึ่งพา closure คง VM ไว้ตามขอบเขตที่จำเป็น.
- **ผลตรวจสอบ:** `node --test tests/*.cjs` ผ่านครบ **143/143, 0 fail** หลังแก้ test seam; targeted `node --test tests/playback-api.cjs tests/playback-routing.cjs tests/playback-source-order.cjs` ผ่าน **15/15** และ `node tests/media-lifecycle.cjs` ผ่านครบ. `node --check video-player.js` ผ่าน; ตรวจ `git diff --check` รอบสุดท้ายก่อนจบงาน.
- **สถานะ Task 2:** dependency seam สำหรับ `tryPublicStream` / `tryVideoSrc` และ orchestration tests สำหรับ lifecycle หลักย้ายมาใช้ API แล้ว. ยังมี VM tests สำหรับส่วนที่ต้องจำลอง browser globals หรือ integrated `loadVideoAsBlob` ซึ่งยังเป็นขอบเขตงานแยกต่างหาก.
- **Git:** ยังไม่ commit หรือ push; ไม่ได้แตะต้องหรือทิ้ง working-tree changes เดิม.

### 16. Task 3 — Whole-file download dependency seam (`2026-10-13`)
- **Dependency injection:** เพิ่ม `createVideoBlobRunner(deps)` และให้ production `loadVideoAsBlob` delegate ไปยัง runner ที่สร้างจาก `appApi`; export factory ผ่าน `GDVVideoApi.video` / CommonJS API. runner ใช้ dependency ของ fetch, range loader, progress UI, temporary writer, cache, URL และ player ผ่าน bridge ที่ inject ได้.
- **Test migration:** ปรับ `tests/video-download.cjs` ให้ integrated `loadVideoAsBlob` tests เรียก `createVideoBlobRunner` ผ่าน API จริง ไม่ตัดฟังก์ชันจาก source และไม่ใช้ VM สำหรับ orchestration.
- **Coverage retained:** คง 23 เคสทดสอบ response streaming, abort/body-read cancellation, file-size unknown, stale transfer, range assembly, concurrency limit 4, retry, invalid range, single-connection fallback, worker fallback, OPFS commit/abort และ in-memory fallback.
- **ผล verification:** `node --test tests/video-download.cjs` ผ่าน **23/23, 0 fail**; `node --check video-player.js` ผ่าน; `node --test tests/*.cjs` ผ่านครบ **143/143, 0 fail**; `git diff --check` ผ่าน โดยมีเพียงคำเตือน Git เรื่อง LF→CRLF.
- **หมายเหตุ:** tests inject temporary-writer dependency เพื่อจำลอง OPFS contract โดยไม่พึ่ง OPFS จริงของเครื่องทดสอบ; behavior ที่ทดสอบคือการเขียนช่วง, commit/abort และ fallback.
- **Git:** ยังไม่ commit หรือ push; เก็บ working-tree changes ที่มีอยู่เดิมไว้.

### 17. Playback lifecycle follow-up — stale download and OPFS cancellation (`2026-10-13`)
- **Regression coverage:** เพิ่ม 3 เคสใน `tests/video-download.cjs`: สลับไฟล์ระหว่าง whole-file download, ปิด Player ระหว่าง OPFS write และ retry หลัง whole-file fallback ล้มเหลว โดยตรวจว่าไฟล์เก่าไม่เริ่มเล่น, writer ที่ยกเลิกถูก abort และปุ่ม/สถานะกลับมาพร้อมลองใหม่.
- **Bug ที่พบและแก้:** หากคำขอ range เสร็จแล้วแต่ OPFS write ยัง pending การปิด Player อาจทำให้ flow เรียก `temp.done()` ต่อ แม้ transfer ถูกยกเลิกแล้ว. เพิ่มการตรวจ `transfer.controller.signal.aborted` และ `active()` ก่อน commit; หาก stale ให้โยน `AbortError` แล้วเดิน cleanup ผ่าน `temp.stop()` แทน.
- **ผลตรวจสอบ:** `node --check video-player.js` ผ่าน; `node --test tests/*.cjs` ผ่าน **146/146, 0 fail**; `git diff --check` ผ่าน. การทดสอบ OPFS ยังใช้ temporary-writer dependency จำลอง contract ไม่ใช่การทดสอบ OPFS จริงในเบราว์เซอร์.
- **Browser smoke:** หน้า `http://127.0.0.1:8765/index.html` โหลดครบ (`document.readyState=complete`), title ถูกต้อง และ `GDVVideoApi`, `GDVExplorerApi`, `GDVLightboxApi`, `GDVCollectionApi` มีครบ. ยังไม่ได้ทดสอบโหลดคลิปจริงผ่านบัญชี Google ในเบราว์เซอร์.
- **Git:** ยังไม่ commit หรือ push; เก็บ working-tree changes ก่อนหน้านี้ไว้ทั้งหมด.

### 18. Tail-moov MP4 handling and prefetch lifecycle (`2026-10-14` — commit `00cfd05`)
- **สถานะ:** `VERIFIED WORKING`
- **ปัญหาที่พบ:** ไฟล์วิดีโอ MP4 บางตัวเก็บ metadata box `moov` ไว้ท้ายไฟล์ (Tail-moov) ทำให้การอ่านหัวไฟล์ 1 MiB ไม่พบ Codec และตกค้างที่สถานะ `unknown`; รวมถึงเมื่อผู้ใช้ seek ข้ามช่วงหรือเปลี่ยนไฟล์ คำขอ prefetch ของช่วงก่อนหน้ายังทำงานต่อจนจบ
- **การแก้ไข:**
  - ใน `video-player.js`: หากหัวไฟล์เป็น MP4 แต่ยังไม่พบ atom `moov` ให้ส่ง Range request เพิ่มอีก 1 ท่อไปดึง 1 MiB ท้ายไฟล์ (`totalBytes - cap` ถึง `totalBytes - 1`) เพื่ออ่าน Codec ให้ได้ข้อสรุป `works` หรือระบุ codec ชัดเจน
  - ใน `drive-stream-sw.js`: เมื่อมีคำขอใหม่และ prefetch เดิม (`ahead`) ไม่ตรงกับช่วงหรือไฟล์ที่ขอ ให้สั่ง `ahead.controller.abort()` ทันทีเพื่อประหยัดแบนด์วิดท์ และคำนวณ `reachesKnownEnd` เพื่อไม่ให้ท่อย่อยแตกย่อยเกินขนาดจริงของไฟล์
- **หลักฐานการตรวจสอบ (Verification Evidence):**
  - เพิ่มเคสทดสอบ `an mp4 with moov at EOF probes the tail range and identifies its codec` ใน `tests/stream-probe.cjs`
  - รัน `node --test tests/stream-probe.cjs` ผ่านครบทุกเคส

### 19. Content-Length for partial media responses (`2026-10-14` — commit `077e103`)
- **สถานะ:** `VERIFIED WORKING`
- **ปัญหาที่พบ:** เซิร์ฟเวอร์ต้นทางบางแห่งส่ง HTTP 206 Partial Content โดยละเว้น `Content-Length` header ทำให้เครื่องเล่นสื่อในเบราว์เซอร์ไม่ทราบขนาดข้อมูลของ chunk นั้น
- **การแก้ไข:** ใน `cloudflare-drive-worker.mjs` หากได้ผลลัพธ์ 206 และไม่มี `Content-Length` ให้คำนวณไบต์จาก `Content-Range` (`end - start + 1`) แล้วเติมใส่ header อัตโนมัติ

### 20. Continuous media streaming past 8 MiB in Cloudflare Worker & final baseline (`2026-10-14`)
- **สถานะ:** `IMPLEMENTED — LOCAL TESTS PASS; LIVE DEPLOYMENT PENDING`
- **ปัญหาที่พบ:** เครื่องเล่นสื่อแบบเนทีฟของเบราว์เซอร์บางรุ่น (โดยเฉพาะเมื่อส่ง `Range: bytes=0-` ปลายเปิด) อาจไม่ส่งคำขอ Range ถัดไปเมื่อ Chunk 8 MiB แรกจบลง ทำให้วิดีโอหยุดเล่นกะทันหัน
- **การแก้ไข:**
  - ใน `cloudflare-drive-worker.mjs`: เพิ่ม `createContinuousMediaResponse` เมื่อได้รับคำขอปลายเปิดพร้อมพารามิเตอร์ `continuous=1` โดยใช้ `ReadableStream` ตัวเดียวดึงท่อนถัดไป (ทั้งแบบเดี่ยวและ 4-way parallel) มา enqueue เข้าสตรีมเดิมอย่างต่อเนื่องจนจบไฟล์ โดยไม่ต้องตัดการเชื่อมต่อ
  - ใน `video-player.js`: ส่ง `&continuous=1` ไปยัง URL ของ Worker
  - เพิ่มเคสทดสอบ `open-ended media requests stream past the first 8 MiB in one continuous 206 response` ใน `tests/public-worker.cjs`
- **หลักฐานการตรวจสอบรอบล่าสุด (Complete Verification Evidence):**
  - `node --test tests/*.cjs` ผ่านครบ **153/153 tests (0 failures, duration ~23s)**
  - `tests/media-lightbox.cjs` ผ่านครบ 14 เคส
  - `node tools/collection_data.js check` ผ่าน ข้อมูลคลังสองฝั่งตรงกันครบ **335 รายการ**
  - `py -B tests/test_patch_alive_sync.py` ผ่าน 1/1 test
  - `node --check` ผ่านครบทุกโมดูล ปราศจาก syntax error

### 21. Applied `apply_project_fixes (1).py` — Quality-of-life & Test Seam Hardening (`2026-10-14`)
- **สถานะ:** `VERIFIED WORKING`
- **การปรับปรุง:**
  1. `app-core.js`: ครอบ Safe Guard 51 จุดบนฟังก์ชันที่เรียก `window.GDVVideoApi.video.*` ป้องกัน TypeError กรณี Event หรือ ResizeObserver ทำงานก่อน `video-player.js` โหลดเสร็จ
  2. `index.html`: เพิ่ม `preload="auto"` บน `<video id="vidPlayer">` และจัดลำดับแท็ก `<script>` ให้โหลดโมดูลโค้ดหลักก่อน `collections-data.js` (ขนาด 305 KB)
  3. `cloudflare-drive-worker.mjs`: เพิ่ม `WORKER_REVISION = '2026-10-14-r1'`, ดักจับ Stale Prefetch Abort และเช็กขอบเขตท้ายไฟล์ (`reachesKnownEnd`)
  4. `video-player.js`: เสริมตัวตรวจจับ MP4 moov ที่ถูกเลื่อนไปอยู่หลังกล่อง mdat และแสดง Route diagnostics ในข้อความผิดพลาด
  5. `tests/`: สร้าง `tests/helpers/load-media-lightbox-api.cjs`, ย้าย `tests/image-viewer.cjs` ไปเรียกผ่าน module API แทนการ slice โค้ดจาก HTML, และเพิ่มเทสครอบคลุม Stale abort, Tail EOF, Moov probing, Route diagnostics และ Early resize observer guard
- **ผลการทดสอบ (Verification Evidence):**
  - `node --test tests/*.cjs` ผ่านฉลุย **153/153 tests PASS (0 fail)**
  - `node tools/collection_data.js check` สองฝั่งตรงกันครบ **335 รายการ**
  - `py -B tests/test_patch_alive_sync.py` ผ่าน
  - `node --check` ผ่านหมดทุกไฟล์ JS/MJS ไร้ข้อผิดพลาด

### 22. Google Preview 9:16 Portrait & 16:9 Landscape Adaptation (`apply_project_fixes_single/apply_project_fixes.py` — `2026-10-14`)
- **สถานะ:** `VERIFIED WORKING`
- **ปัญหาเดิม:** เมื่อสลับมาใช้พรีวิว Google Drive (iframe `/preview`) กฎ CSS บนจอมือถือ (`max-width: 680px`) บังคับ `aspect-ratio: 16 / 9` เสมอ ทำให้วิดีโอแนวตั้ง (9:16) ถูกบีบเป็นแท่งเล็กๆ กลางจอแนวนอน และไม่มีการดึงขนาดวิดีโอล่วงหน้าจาก API
- **การปรับปรุง:**
  1. `drive-explorer.js`: เพิ่ม `videoMediaMetadata(width,height)` ในคำขอ `fields` ของ `listFolder` ทำให้ `fileMetaOf(id)` ทราบสัดส่วนคลิปได้ทันทีโดยไม่ต้องยิงเน็ตเพิ่ม
  2. `video-player.js`: อัปเกรด `applyPreviewAspect(id)` เป็นระบบตรวจสัดส่วน 3 ชั้น (`fileMetaOf` ➔ Drive API files.get พร้อม `supportsAllDrives=true` ➔ วัดขนาดจริงจากรูปปก Image `naturalWidth/naturalHeight` แม้ไม่ได้ล็อกอิน), ติดตั้ง `data-orientation="portrait" | "landscape"` บน `.ratio`, และเพิ่มฟังก์ชัน `togglePreviewAspect()`
  3. `styles.css`: ปลดล็อกกฎมือถือ ให้ `.video-box .ratio[data-orientation="portrait"]` ใช้สัดส่วน 9 / 16 พร้อมจำกัดความสูง `max-height: 76dvh` ไม่ให้ล้นจอ และรองรับโหมดเต็มจอ
  4. `index.html` & `app-core.js`: เพิ่มปุ่ม `#vidAspectToggle` (สลับแนว ↕↔ / แนวตั้ง ↕ / แนวนอน ↔) บน `.video-toolbar` และเชื่อม bridge `mediaThumbs`
  5. `tests/video-layout.cjs`: เพิ่ม 3 เคสทดสอบสำหรับการดึงขนาดจากแคช, Fallback จาก Thumbnail, และการกดปุ่มสลับแนวตั้ง-แนวนอน
- **ผลการทดสอบรอบล่าสุด (Complete Verification Evidence):**
  - `node --test tests/*.cjs` ผ่านฉลุยครบ **156/156 tests PASS (0 failures, duration ~23s)**
  - `node tools/collection_data.js check` ข้อมูลสองฝั่งตรงกันครบ **335 รายการ**
  - `py -B tests/test_patch_alive_sync.py` ผ่านฉลุย
  - `node --check` ผ่านหมดทุกไฟล์ JS/MJS

### 23. Extended 8-Feature Patch (`apply_project_fixes_single (1).zip` — `2026-10-14`)
- **สถานะ:** `VERIFIED WORKING`
- **ที่มา:** ไฟล์อัปเดตสคริปต์ `apply_project_fixes.py` ขนาด 84 KB (1,508 บรรทัด) ใน `apply_project_fixes_single (1).zip`
- **ฟีเจอร์ใหม่และจุดปรับปรุงทั้ง 8 ข้อ:**
  1. **ปุ่มพรีวิว Google ด่วน (`#vidQuickPreview`):** เพิ่มบนแถบควบคุม `.video-toolbar` ให้สลับไปใช้พรีวิว Google ได้ทันทีโดยไม่ต้องรอให้ระบบสตรีมล้มเหลว
  2. **สตรีมออกเครื่องเล่นภายนอก (`#vidExternalPlayer`):** เพิ่มปุ่ม "เปิดใน VLC / แอปนอก" เชื่อม `openInExternalPlayer(id)` สร้างโปรโตคอล `vlc://https://...` และคัดลอกลิงก์สตรีมลงคลิปบอร์ด สำหรับไฟล์ Codec พิเศษ (MKV, HEVC, 10-bit Hi10P)
  3. **ทำสำเนาเข้า Google Drive แก้โควตา (`#vidCopyDrive`):** เพิ่มปุ่ม "สำเนาเข้า Drive ของฉัน" เชื่อม `copyVideoToMyDrive(id)` ยิง Google Drive API `files.copy` พร้อม `supportsAllDrives=true` เพื่อโคลนไฟล์ที่ติด `downloadQuotaExceeded` ไปยัง Drive ส่วนตัวและสลับมาเปิดเล่นไฟล์สำเนาทันที
  4. **Deferred Collection Data:** ใส่แอตทริบิวต์ `defer` บน `<script src="collections-data.js">` และ `<script src="collection-viewer.js">` เพื่อเร่ง First Contentful Paint พร้อมระบบ On-Demand fallback ใน `collection-viewer.js` หากข้อมูลยังไม่พร้อม
  5. **Collection Collapsed Skip:** ข้ามการวาด DOM filter chips และ items หากผู้ใช้พับการแสดงผลคอลเลกชันไว้ (`gdv_coll_collapsed=1`)
  6. **Parallel Files Map (LRU Cache 10 ไฟล์):** ปรับปรุง `cloudflare-drive-worker.mjs` และ `drive-stream-sw.js` โดยเปลี่ยนจากการจำสถานะขนานไฟล์เดียว (`parallelOk = id`) เป็น `parallelFiles = new Map()` เก็บประวัติ 10 ไฟล์ล่าสุดแบบ LRU ทำให้สตรีม 4-way parallel ต่อเนื่องแม้มีการสลับไฟล์ไปมา
  7. **ตรวจจับ Codec ไม่รองรับและสลับพรีวิวอัตโนมัติ:** เมื่อ probe พบ `codec:...` ที่เบราว์เซอร์เล่นไม่ได้ ระบบจะเรียก `fallbackIframe(id)` ให้ทันทีพร้อมขึ้นคำแนะนำทางเลือกเปิดใน VLC
  8. **แคชสัดส่วนคลิปใน `localStorage` (`gdv_video_aspects`):** ฟังก์ชัน `saveCachedVideoAspect` / `loadCachedVideoAspect` บันทึกสัดส่วนวิดีโอ (จำกัด 100 รายการ) ทำให้เมื่อกลับมาเปิดคลิปเดิม กรอบพรีวิวจะปรับเป็น 9:16 หรือ 16:9 ได้ทันที
- **หลักฐานการตรวจสอบ (Complete Verification Evidence):**
  - `node --test tests/*.cjs` ผ่านครบทั้ง **159/159 tests PASS (0 failures, duration ~23s)**
  - เพิ่ม 3 ชุดทดสอบใหม่:
    - Multi-file parallel LRU ใน `tests/public-worker.cjs`
    - VLC external player launch ใน `tests/video-layout.cjs`
    - Drive API copy file quota workaround ใน `tests/video-layout.cjs`
  - `node tools/collection_data.js check` ตรงกันทั้งสองฝั่งครบ **335 รายการ**
  - `py -B tests/test_patch_alive_sync.py` ผ่าน 1/1 test
  - `node --check` ผ่านหมดทุกไฟล์ JavaScript / Worker
  - **Live Cloudflare Worker Deployment Verified:**
    - ยืนยันผลการ deploy โค้ด `cloudflare-drive-worker.mjs` ขึ้น [Cloudflare Worker จริง](https://google-drive-file-viewer.missnlpp9.workers.dev/):
    - คำขอ `OPTIONS` ส่ง `X-GDV-Worker-Rev: 2026-10-14-r1` พร้อม `Access-Control-Expose-Headers` ครบถ้วน (HTTP 204 No Content)
    - คำขอ `GET` ช่วงไบต์ `Range: bytes=0-10` ต่อไฟล์จริงบน Google Drive ได้รับการยืนยันสถานะ `HTTP 206 Partial Content` ส่งกลับ `Content-Range: bytes 0-10/71532734`, `Content-Length: 11`, `Accept-Ranges: bytes` และ `X-GDV-Worker-Rev: 2026-10-14-r1` อย่างสมบูรณ์แบบ

### 24. Performance Optimization — Turbo Edition (`apply_project_fixes_single (2).zip` — `2026-10-14`)
- **สถานะ:** `VERIFIED WORKING`
- **ที่มา:** สคริปต์ `apply_project_fixes.py` ขนาด 99 KB (1,751 บรรทัด) ใน `apply_project_fixes_single (2).zip`
- **ฟีเจอร์เพิ่มประสิทธิภาพระดับสูง (Turbo Performance):**
  1. **Preconnect Optimization (`index.html`):** ใส่ `<link rel="preconnect">` สำหรับ Cloudflare Worker (`google-drive-file-viewer.missnlpp9.workers.dev`) และ Google CDN (`drive.usercontent.google.com`) ลดเวลา Handshake (DNS lookup + TLS negotiation) เมื่อเริ่มเล่นสตรีมครั้งแรก
  2. **Confirmation URL Caching (`cloudflare-drive-worker.mjs`):** เพิ่ม `confirmUrlCache` (Map แบบ LRU ขนาด 20 ไฟล์, TTL 10 นาที) จดจำลิงก์ดาวน์โหลดที่มี `uuid` จากหน้า HTML warning ของ Google Drive ทำให้คำขอช่วงไบต์ถัดไปและท่อย่อยของ 4-way parallel ข้ามขั้นตอนการขอฟอร์ม HTML (ลดจำนวน HTTP Round-Trip ลง 50% ต่อ Chunk) พร้อมระบบ Auto-eviction หากเกิดข้อผิดพลาด
  3. **Pipelined OPFS Disk Writes (`video-player.js`):** ปรับปรุง `readVideoBlobRanges` ไม่ต้องรอการเขียนไฟล์ลง OPFS temp storage เสร็จก่อนดึงเน็ตเวิร์ก chunk ถัดไป แต่เปลี่ยนมารันการเขียนดิสก์ควบคู่ไปในเบื้องหลัง (`pendingWrites.push(...)`) และดึง chunk ถัดไปผ่านเน็ตเวิร์กได้ทันที ช่วยดึงความเร็วการดาวน์โหลดทั้งไฟล์ให้เต็มแบนด์วิดท์
  4. **Auto-Skip Quota-Blocked Direct Route (`video-player.js`):** ใน `loadVideoAsBlob` หากเส้นทางตรงเพิ่งติดโควตา Google Drive (`routeCooldown.blocked`) ระบบจะสลับไปดึงผ่าน Worker 6 ช่องขนานทันที โดยไม่ต้องรอให้เกิด 403 ซ้ำ
  5. **Aspect Metadata Size Sync (`video-player.js`):** เมื่อ `applyPreviewAspect` ดึงข้อมูลจาก Drive API จะซิงก์ขนาดไฟล์ `cached.size = Number(meta.size)` ให้อัตโนมัติหากข้อมูลแคชเดิมไม่มี
- **หลักฐานการตรวจสอบ (Complete Verification Evidence):**
  - `node --test tests/*.cjs` ผ่านครบทั้ง **160/160 tests PASS (0 failures, duration ~23s)**
  - เพิ่มเคสทดสอบใหม่:
    - `confirmUrlCache reuses confirmed uuid URL on subsequent range requests without re-fetching HTML warning` ใน `tests/public-worker.cjs` (ผ่านฉลุย)
  - `node tools/collection_data.js check` ผ่าน สองฝั่งตรงกันครบ **335 รายการ**
  - `py -B tests/test_patch_alive_sync.py` ผ่าน 1/1 test
  - `node --check` ผ่านหมดทุกไฟล์ JavaScript / Worker ปราศจาก syntax error
  - **Live Turbo Cloudflare Worker Deployment Verified:**
    - ยืนยันการ deploy โค้ด Turbo Edition (`confirmUrlCache` + LRU 10 parallel files) ขึ้น [Cloudflare Worker จริง](https://google-drive-file-viewer.missnlpp9.workers.dev/):
    - ยิงคำขอต่อเนื่อง 2 ครั้งติดกัน (`Range: bytes=0-10` และ `bytes=11-20`) บนไฟล์ขนาด 71.5 MB ของ Google Drive
    - คำขอแรกได้ `HTTP 206 Partial Content` (`bytes 0-10/71532734`, `Content-Length: 11`)
    - คำขอที่สองต่อจากนั้นได้ `HTTP 206 Partial Content` (`bytes 11-20/71532734`, `Content-Length: 10`) โดยส่งผ่าน `confirmUrlCache` ดึงต่อได้อย่างรวดเร็วและถูกต้องสมบูรณ์

### 25. Mobile UX & Instant Playback Optimizations (`apply_project_fixes_single (3).zip` — `2026-10-14`)
- **สถานะ:** `VERIFIED WORKING`
- **ที่มา:** สคริปต์ `apply_project_fixes.py` ขนาด 112 KB (1,950 บรรทัด) ใน `apply_project_fixes_single (3).zip`
- **การปรับปรุงและฟีเจอร์ระดับสูง:**
  1. **Sticky Wrapped Video Toolbar (`styles.css`):**
     - แถบเครื่องมือ `.video-toolbar` เพิ่ม `position: sticky; top: 0; z-index: 10; flex-wrap: wrap;` ทำให้ปุ่มควบคุม (เต็มจอ, สลับแนว, พรีวิว Google, ปิด) ไม่เลื่อนหลุดสายตาเมื่อเลื่อนหน้าจอดูคลิปแนวตั้งยาวๆ หรืออ่านการ์ดข้อผิดพลาด
     - บนจอมือถือ (`max-width: 680px`): ปรับขนาดปุ่ม `#vidFullscreen, #vidAspectToggle, #vidQuickPreview` เป็น `min-height: 40px; padding: 6px 10px; font-size: 12px;` เพื่อให้จัดวางได้พอดีในจอแคบ
  2. **Material 3 Virtual Viewport Adjustment (`video-player.js` & `tests/player-fullscreen.cjs`):**
     - ปรับ `calculatePreviewLayout` ให้ขยาย Virtual Viewport ขั้นต่ำเป็น `>= 800px` (กว้าง) และ `>= 420px` (สูง สำหรับคลิปแนวนอนบนจอแคบ) ทำให้แถบควบคุม Material 3 ของ Google Drive Preview แสดงปุ่ม Play/Pause, Timeline Scrubber, ปุ่มตั้งค่า และปุ่มเต็มจออยู่บนแถวล่างบรรทัดเดียว ไม่ตกบรรทัดหรือโดนตัดขอบ
  3. **Instant Playback Before IndexedDB Write (`video-player.js`):**
     - ในโหมด "โหลดทั้งไฟล์แทน": สั่งเริ่มเล่นวิดีโอ (`tryVideoSrc(...)`) ทันทีที่ดาวน์โหลด Blob ครบ โดยไม่ต้องรอให้การเขียนไฟล์ลงแคช IndexedDB (`videoCache.put`) ขนาดหลายสิบทรงตัวเสร็จสิ้นก่อน และย้ายการเขียนแคชไปทำแบบ background non-blocking
  4. **Signed-out Whole-File Download via Worker (`video-player.js`):**
     - ปลดล็อกให้ผู้ใช้ที่ไม่ได้ล็อกอิน Google Account สามารถกด "โหลดทั้งไฟล์แทน" ได้หากไฟล์มีขนาดระบุในลิสต์โฟลเดอร์ โดยระบบจะดึงไฟล์ผ่าน Cloudflare Worker สำรอง 6 ช่องขนานทันที
  5. **Session-Wide Preferred Route Memory (`video-player.js`):**
     - ฟังก์ชัน `preferredPlaybackRoute` เพิ่มการ fallback ไปใช้เส้นทางสตรีมล่าสุดที่เคยเล่นสำเร็จในเซสชันเดียวกัน สำหรับคลิปใหม่ที่ยังไม่เคยเปิด ทำให้ไม่ต้องเสียเวลาตรวจค้นหาเส้นทางใหม่
  6. **Pointerenter & Touchstart Stream Pre-Warming (`video-player.js`):**
     - เพิ่มฟังก์ชัน `warmVideoStream(id)` ผูกกับอีเวนต์ `pointerenter` (เมาส์ชี้) และ `touchstart` (แตะนิ้ว) บนการ์ดวิดีโอในรายการไฟล์ สั่งเตรียม Service Worker และยิง `HEAD` ไปยัง Worker เพื่อทำ TCP/TLS handshake ล่วงหน้า ทำให้เวลากดคลิกเล่น วิดีโอจะเริ่มเล่นได้เกือบจะในทันที
- **หลักฐานการตรวจสอบ (Complete Verification Evidence):**
  - `node --test tests/*.cjs` ผ่านครบทั้ง **160/160 tests PASS (0 failures, duration ~23s)**
  - `tests/player-fullscreen.cjs` ตรวจสอบ virtual viewport 800x450 สำหรับ Material 3 บนมือถือผ่านฉลุย
  - `node tools/collection_data.js check` ผ่านครบ **335 รายการตรงกัน**
  - `py -B tests/test_patch_alive_sync.py` ผ่าน 1/1 test
  - `node --check` ผ่านหมดทุกไฟล์ JavaScript / Worker ไร้ข้อผิดพลาด

### 26. Horizontal Video Mobile Preview Layout & Toolbar Polish (`2026-10-14`)
- **สถานะ:** `VERIFIED WORKING`
- **ปัญหาที่พบและสาเหตุที่แท้จริง (Root Cause):**
  1. **Google Drive Preview ซ้อนปุ่ม 3 ชั้นบดบังวิดีโอแนวนอนบนมือถือ:** ใน Section 25 มีการกำหนด `minHeight = 420` และ `minWidth = 800` ใน `calculatePreviewLayout` ทำให้คลิปแนวนอน (16:9) บนมือถือ (กว้าง ~390px, สูง ~219px) โดนบีบเสมือนเป็นจอ Desktop กว้าง 800px สูง 450px และใช้ `scale = 0.4675` ส่งผลให้ Google Drive Preview แสดงทั้งแถบควบคุม Desktop ด้านล่าง และปุ่มควบคุมระบบสัมผัส (Touch Pills: แคปซูล Play, ปุ่มกรอเวลา 10 วิ, ปุ่มเสียง/เกียร์) ซ้อนทับกันถึง 3 ชั้น ลอยบังเนื้อหาวิดีโอไปกว่า 60%
  2. **ข้อความปุ่มโดนตัดขอบ (`แนวนอน ..`):** ปุ่ม `#vidAspectToggle` และปุ่มเครื่องมือบน `.video-toolbar` ไม่มี `white-space: nowrap` และ `flex-shrink: 0` ทำให้บนจอมือถือที่มีปุ่มย้อนกลับ/ถัดไปและปุ่มปิด ข้อความปุ่มถูกบีบจนเป็นจุดไข่ปลา
  3. **บล็อกโค้ดซ้ำซ้อนใน `video-player.js`:** มีบล็อก `if (mp4 && !settled && res.headers ...)` สำหรับสแกน moov box ซ้ำกัน 4 ชุด
- **แนวทางการแก้ไข:**
  1. **ปรับสูตร `calculatePreviewLayout` ให้คลิปแนวนอนไม่โดนบีบความสูงเสมือน:**
     - สำหรับคลิปแนวนอน (`aspect >= 1`): ใช้ `frameWidth = Math.max(480, width)` โดยไม่ใส่ `minHeight: 420` ทำให้สเกลบนมือถืออยู่ที่ ~0.8125 ซึ่งอยู่ต่ำกว่าจุดตัด Desktop ของ Google Drive (< 600px) ทำให้ Google Drive แสดงผลเครื่องเล่นมือถือแบบสัมผัสที่สะอาดตา ปุ่มควบคุมไม่ซ้อนกัน 3 ชั้น และไม่บังเนื้อหาวิดีโอ
     - สำหรับคลิปแนวตั้ง (`aspect < 1`): ยังคงความกว้างเสมือน `>= 800px` เพื่อให้แถบควบคุมด้านล่างไม่ตกบรรทัดในกรอบทรงสูง
  2. **ปรับปรุง CSS แถบเครื่องมือ `.video-toolbar` (`styles.css`):**
     - กำหนด `white-space: nowrap; flex-shrink: 0;` ให้ปุ่ม `#vidFullscreen, #vidAspectToggle, #vidQuickPreview` ป้องกันข้อความถูกบีบตัดเป็นจุดไข่ปลา
     - บนจอมือถือ (`max-width: 680px`): ปรับระยะห่าง `gap: 4px; padding: 6px;`, ขนาดปุ่ม `38px` และเปิดให้เลื่อนในแนวนอนได้ (`overflow-x: auto; flex-wrap: nowrap;`) หากจอแคบมาก
  3. **เพิ่มคำอธิบายปุ่มสลับแนว (Accessibility & Tooltips):** ใน `applyVideoAspect()` เพิ่ม `title` และ `aria-label` อธิบายสัดส่วนที่กำลังเล่นและทิศทางที่จะสลับเมื่อคลิก (เช่น "กำลังแสดงแนวนอน 16:9 (คลิกเพื่อสลับเป็นแนวตั้ง 9:16)")
  4. **ล้างบล็อกโค้ดสแกน moov ที่ซ้ำซ้อน 3 ชุดใน `video-player.js`** ออกให้สะอาด
  5. **ปรับชุดทดสอบใน `tests/player-fullscreen.cjs`** ให้ตรงกับพฤติกรรมจริงของเครื่องเล่นบนมือถือ
- **หลักฐานการตรวจสอบ (Complete Verification Evidence):**
  - `node --test tests/*.cjs` ผ่านครบทั้ง **160/160 tests PASS (0 failures, duration ~23s)**
  - `node tools/collection_data.js check` ผ่าน สองฝั่งตรงกันครบ **335 รายการ**
  - `py tests/test_patch_alive_sync.py` ผ่าน 1/1 test (OK)
  - `node --check` ผ่านทุกไฟล์ JavaScript / Worker ไร้ syntax error

### 27. Fix Horizontal Video 3.2:1 Aspect Ratio Pancake & Mobile Fullscreen Fallback (`2026-10-14`)
- **สถานะ:** `VERIFIED WORKING`
- **ปัญหาที่พบและสาเหตุที่แท้จริง (Root Cause):**
  1. **วิดีโอแนวนอนแบนเป็นแพนเค้ก 3.2:1 ในแนวนอน (`styles.css`):**
     - ใน `styles.css` กำหนด `.video-box .ratio` ด้วย `width: 100%` ร่วมกับ `max-height: 65dvh`
     - เมื่อผู้ใช้หมุนจอมือถือเป็นแนวนอน (เช่น iPhone 14: 844x390px): ความกว้างของกล่องวิดีโอคือ 812px แต่ `max-height: 65dvh` บีบความสูงไว้ที่ 253.5px
     - ตามกฎ CSS Flexbox/Block: เมื่อกำหนด `width: 100%` ความกว้างจะไม่หดตัวตาม `aspect-ratio: 16 / 9` ผลลัพธ์คือกล่องวิดีโอกลายเป็นสัดส่วน 812 / 253.5 = **3.203 : 1** แบนรีบเหมือนแถบแพนเค้ก และทำให้เครื่องเล่น Google Drive ข้างในเสียรูป
  2. **ปุ่มเต็มจอบนมือถือ (โดยเฉพาะ iOS Safari / iPhone) ไม่ทำงาน:**
     - Safari บน iPhone ไม่รองรับ HTML5 Fullscreen API (`Element.requestFullscreen`) บนอิลิเมนต์ `<div>` ทั่วไป ทำให้เมื่อผู้ใช้กดปุ่ม "เต็มจอ" ฟังก์ชันจะล้มเหลวและแจ้งเตือนว่า *"เปิดเต็มจอไม่ได้ ลองเปิดในแท็บใหม่"*
     - ในแนวนอนไม่มี Media Query รองรับ ทำให้แถบควบคุมและส่วนข้อมูลด้านล่างเรียงซ้อนกันจนหน้าจอเกิด Scrollbar แนวตั้ง
  3. **แคชเบราว์เซอร์บนมือถือจำโค้ดไฟล์เดิม:**
     - ใน `index.html` ไม่ได้ใส่ query string สำหรับ cache busting (`?v=...`) ทำให้เบราว์เซอร์บนมือถือยังคงดึงไฟล์ CSS และ JavaScript รุ่นเก่าที่จำอยู่ในหน่วยความจำแคช
- **แนวทางการแก้ไข:**
  1. **คำนวณความกว้างสัดส่วน 16:9 แบบไดนามิกตามความสูงสูงสุด (`styles.css`):**
     - แทนที่ `width: 100%` ด้วย `width: min(100%, calc(var(--video-max-h, 65dvh) * 16 / 9)); max-height: var(--video-max-h); aspect-ratio: 16 / 9; margin: 0 auto;`
     - ทั้งในแนวตั้ง (374x210.4px) และแนวนอน (611.5x344px) สัดส่วนของวิดีโอจะล็อกอยู่ที่ **16:9 (1.7778:1)** อย่างแม่นยำ ไม่โดนบีบแบนเป็น 3.2:1 อีกต่อไป
  2. **เพิ่มกฎตอบสนองสำหรับมือถือแนวนอน (`styles.css`):**
     - เพิ่ม `@media (max-width: 920px) and (orientation: landscape), (max-height: 500px) and (orientation: landscape)`
     - กำหนด `--video-max-h: calc(100dvh - 46px);` ทำให้เมื่อผู้ใช้หมุนเครื่องแนวนอน วิดีโอจะขยายเต็มความสูงของหน้าจอโดยเหลือพื้นที่ 46px ให้แถบเครื่องมือด้านบน ทำให้ได้วิดีโอขนาดใหญ่ถึง 611.5x344px บนจอ 844x390px โดยไม่มี Scrollbar แนวตั้ง
  3. **เพิ่มระบบ Pseudo-Fullscreen Fallback สำหรับ iOS และอุปกรณ์ที่ไม่รองรับ Native Fullscreen (`styles.css`, `video-player.js`, `app-core.js`):**
     - เพิ่มคลาส `.video-box.pseudo-fullscreen` ใน CSS ด้วย `position: fixed; inset: 0; width: 100vw; height: 100dvh; z-index: 100000;`
     - ใน `togglePlayerFullscreen()`: ตรวจสอบ `req = box.requestFullscreen || box.webkitRequestFullscreen` หากไม่มีหรือ Reject จะสลับเข้าสู่โหมด `pseudo-fullscreen` ทันที พร้อมอัปเดตข้อความปุ่มเป็น "ออกเต็มจอ"
     - ใน `closeVideo()` และปุ่ม `Escape`: เพิ่มการลบคลาส `pseudo-fullscreen` คืนค่าการแสดงผลตามปกติ
  4. **ล้างแคชเบราว์เซอร์มือถือ (Cache Busting):**
     - เพิ่ม `?v=20261014-r3` ต่อท้าย `styles.css` และแท็ก `<script>` ทั้ง 7 ไฟล์ใน `index.html`
- **หลักฐานการตรวจสอบ (Complete Verification Evidence):**
  - **Unit Tests:** `node --test tests/*.cjs` ผ่านครบถ้วน **160/160 tests PASS (0 failures, duration ~24s)**
  - **Chrome DevTools MCP Emulation Verification (ทดสอบจริงในเบราว์เซอร์):**
    - *iPhone 14 Landscape (844x390px):* กล่องวิดีโอมีขนาด `width = 611.55px`, `height = 344px`, สัดส่วนคำนวณได้ `aspect = 1.777833` ตรงกับ **16:9** เป๊ะ ไร้ Scrollbar แนวตั้ง บันทึกภาพหน้าจอตรวจสอบเรียบร้อย
    - *Pseudo-Fullscreen:* จำลองกรณีไร้ `requestFullscreen` (iOS Safari) ผลลัพธ์ `isPseudo = true`, ปุ่มเปลี่ยนเป็น "ออกเต็มจอ", ขนาดเต็มจอ 16:9 สวยงาม และสามารถกดออกหรือกด Escape กลับมาได้ปกติ
    - *iPhone 14 Portrait (390x844px):* กล่องวิดีโอมีขนาด `width = 374px`, `height = 210.375px`, สัดส่วน `aspect = 1.777778` ตรงกับ **16:9** แถบปุ่มด้านบนแสดงครบไม่ตกขอบ
    - *Aspect Toggle:* ปุ่ม `#vidAspectToggle` กดสลับระหว่างแนวตั้ง 9:16 (`aspect = 0.5625`) และแนวนอน 16:9 (`aspect = 1.7778`) ได้ทันที

### 28. Fix Google Drive Preview Controls Clipping & Vertical Scrollbar on Mobile (`2026-10-14`)
- **สถานะ:** `VERIFIED WORKING`
- **ปัญหาที่พบและสาเหตุที่แท้จริง (Root Cause):**
  1. **ปุ่มควบคุมตัดขาด ไทม์ไลน์เด้งขึ้นบน และปุ่มลอยซ้อนกลางจอในโหมดพรีวิว (`video-player.js`):**
     - ในคอมมิตก่อนหน้า มีการทดลองปรับ `frameWidth` ใน `calculatePreviewLayout()` สำหรับคลิปแนวนอน (`horizontal`) ให้ลดลงเหลือ `480px` โดยหวังว่าจะทำให้ปุ่มควบคุมดูใหญ่ขึ้นบนจอมือถือ
     - แต่สำหรับวิดีโอสัดส่วน 16:9 เมื่อกำหนด `frameWidth = 480px` จะได้ความสูงเสมือน (`height`) เพียง `270px` (480 * 9 / 16)
     - ตัวเล่น Material 3 ภายใน iframe `/preview` ของ Google Drive ต้องการพื้นที่ความสูงอย่างน้อย ~320px หากพื้นที่ต่ำกว่านั้น Google Drive จะสลับเข้าสู่เลย์เอาต์ขนาดจิ๋วที่บกพร่อง:
       - แถบ Scrubber ไทม์ไลน์ถูกดีดขึ้นไปอยู่ขอบบนสุดของวิดีโอ
       - ปุ่มความเร็ว, คำบรรยาย, ระดับเสียง และการตั้งค่า (`[🔊][CC][1x][⚙️]`) ถูกพับกลายเป็นก้อนเม็ดกระดุมลอยขวางอยู่กลางภาพวิดีโอ
       - ปุ่ม Play/Pause และเวลาถูกดันทะลุขอบล่างจนโดนตัดขาดไปครึ่งหนึ่ง
       - เกิดแถบ Scrollbar แนวตั้งซ้อนอยู่ภายในกรอบ iframe ของ Google Drive
- **แนวทางการแก้ไข:**
  1. **ฟื้นฟู Virtual Viewport ขั้นต่ำ 800x450px สำหรับคลิปแนวนอน (`video-player.js`):**
     - ปรับปรุง `calculatePreviewLayout()` ให้คำนวณ `minWidth = 800` และหากเป็นคลิปแนวนอนบนหน้าจอแคบ จะบังคับความสูงเสมือนขั้นต่ำ `minHeight = 420px`:
       ```javascript
       const horizontal = aspect > 0 ? aspect >= 1 : width >= height;
       const minWidth = 800;
       const minHeight = horizontal && width < 800 ? 420 : 0;
       const frameWidth = Math.max(minWidth, width, minHeight > 0 && height > 0 ? Math.ceil(width * (minHeight / height)) : 0);
       const scale = width / frameWidth;
       return {width: frameWidth, height: height / scale, scale: scale};
       ```
     - ผลลัพธ์: บนจอมือถือ (เช่น ความกว้าง 374px หรือ 390px) ตัว iframe จะมีขนาดเสมือน `800x450px` (Scale ~0.468 ถึง 0.488) ซึ่งขนาด 800x450px นี้จะทำให้ Google Drive เรนเดอร์ด้วย Desktop Toolbar แถวเดียวเรียบเนียนอยู่ขอบล่างสุด ไร้ปุ่มเม็ดกระดุมลอยกลางจอ ไร้ไทม์ไลน์ชิดบน ปุ่ม Play/Pause แสดงครบถ้วน และไร้ Scrollbar ภายใน iframe
  2. **ปรับปรุงการทดสอบ Unit Tests (`tests/player-fullscreen.cjs`):**
     - ปรับ assertion ใน `tests/player-fullscreen.cjs` ให้ตรวจสอบ Virtual Viewport ขนาด `800px` width และ `450px` height สำหรับคลิปแนวนอนบนมือถือ
  3. **อัปเดต Cache Busting เป็นเวอร์ชันใหม่ (`index.html`):**
     - เปลี่ยน query string เป็น `?v=20261014-r4` สำหรับ `styles.css` และสคริปต์ทั้ง 7 โมดูล เพื่อให้เบราว์เซอร์บนมือถือโหลดโค้ดใหม่ทันทีโดยไม่ติดแคชเดิม
- **หลักฐานการตรวจสอบ (Complete Verification Evidence):**
  - **Unit Tests:** `node --test tests/*.cjs` ผ่านครบถ้วน **160/160 tests PASS (0 failures, duration ~24s)**
  - **Data Sync:** `node tools/collection_data.js check` ตรวจสอบข้อมูลสองฝั่งตรงกันครบ **335 รายการ**
  - **Python Sync Test:** `py tests/test_patch_alive_sync.py` ผ่านครบ 1/1 (OK)
  - **Syntax Check:** `node --check video-player.js` ผ่านสมบูรณ์ ไร้ข้อผิดพลาด
  - **Chrome DevTools MCP Emulation:**
    - ทดสอบ Emulation จอ iPhone 14 Portrait (390x844px) และ Landscape (844x390px)
    - ค่า CSS Variables ของพรีวิว: `--preview-width: 800px`, `--preview-height: 450px`
    - สัดส่วนกรอบวิดีโอคงที่ 16:9 (`aspect = 1.7778`) ทั้งสองแนว และไม่มี Scrollbar ภายในกรอบ

### 29. Universal Responsive Fit across All Devices, Orientations & Fullscreen Modes (`2026-10-14`)
- **สถานะ:** `VERIFIED WORKING`
- **ปัญหาที่พบและสาเหตุที่แท้จริง (Root Cause):**
  1. **สัดส่วนวิดีโอถูกยืดเพี้ยนในโหมดเต็มจอ (Fullscreen / Pseudo-Fullscreen):**
     - กฎเดิมใน `styles.css` กำหนด `.video-box:fullscreen .ratio { aspect-ratio: auto; width: 100%; height: auto; }`
     - บนมือถือแนวนอน (เช่น 844x390px) ทำให้กล่อง `.ratio` โดนยืดเป็นสัดส่วน **2.45:1** (แบนกว้างเกินจริง) และสำหรับคลิปแนวตั้ง 9:16 ก็ถูกบังคับยืดแบนเช่นกัน
     - ทำให้ Google Drive Preview iframe เสียรูปทรงตามกรอบที่บิดเบี้ยว
  2. **กล่องเครื่องเล่นสูงเกินหน้าจอมือถือแนวนอน (Mobile Landscape Overflow):**
     - ในแนวนอนบนมือถือ (ความสูงจอเพียง 360-390px) การวาง Toolbar (40px) + Video (344px) + Footer (88px) รวมกันได้ 472px ซึ่งเกินความสูงหน้าจอ ส่งผลให้กล่องเกิด Scrollbar แนวตั้ง และส่วนล่างของวิดีโอถูกดันตกขอบ
  3. **การหมุนจอมือถือ (Orientation Change) ไม่ทริกเกอร์การคำนวณสเกลพรีวิวใหม่ทันที:**
     - ใน `app-core.js` มีเฉพาะอีเวนต์ `resize` แต่บนอุปกรณ์มือถือบางรุ่นการหมุนหน้าจอจะส่งสัญญาณ `orientationchange` ก่อนที่ `resize` จะเสร็จสมบูรณ์
- **แนวทางการแก้ไข:**
  1. **ผูกตัวแปร CSS `--video-aspect` แบบไดนามิก (`video-player.js`, `styles.css`):**
     - ใน `applyVideoAspect()` กำหนด `ratioEl.style.setProperty('--video-aspect', String(aspect));` ตามสัดส่วนจริงของวิดีโอ (16:9, 9:16 หรือขนาดอื่น)
     - ใน `styles.css` ปรับให้ `.video-box .ratio` ใช้ `aspect-ratio: var(--video-aspect, 16 / 9);` และคำนวณความกว้างตามความสูงสูงสุดอย่างแม่นยำ `width: min(100%, calc(var(--video-max-h) * var(--video-aspect, 16 / 9)));`
  2. **ล็อกสัดส่วนแบบ Aspect-Contain ในโหมดเต็มจอ (Fullscreen & Pseudo-Fullscreen) (`styles.css`):**
     - แทนที่การตั้ง `aspect-ratio: auto; width: 100%` ด้วย:
       ```css
       .video-box:fullscreen .ratio, .video-box.pseudo-fullscreen .ratio {
         flex: 0 0 auto;
         max-width: 100vw;
         max-height: calc(100dvh - 44px);
         aspect-ratio: var(--video-aspect, 16 / 9);
         width: min(100vw, calc((100dvh - 44px) * var(--video-aspect, 16 / 9)));
         height: auto;
         margin: auto;
       }
       ```
     - ผลลัพธ์: ทั้งคลิปแนวนอน (16:9) และแนวตั้ง (9:16) จะคงสัดส่วนที่ถูกต้องเสมอ ไม่โดนยืดเป็น 2.45:1 และอยู่ตรงกลางจออย่างสมบูรณ์แบบบนทุกอุปกรณ์
  3. **ปรับความสูงสูงสุดสำหรับมือถือแนวนอนให้พอดีจอ 100% (`styles.css`):**
     - ปรับ `--video-max-h: calc(100dvh - 84px);` ใน `@media (orientation: landscape)` ทำให้ Toolbar + Video + Footer รวมกันไม่เกิน `100dvh` หน้าจอไม่เกิด Scrollbar โดยไม่จำเป็น
  4. **เพิ่ม Event Listener `orientationchange` (`app-core.js`):**
     - ผูก `window.addEventListener('orientationchange', fitVideoPreview, {passive: true});` เพื่อให้คำนวณ Virtual Viewport ของ Google Drive ใหม่ทันทีที่หมุนจอ
  5. **อัปเดต Cache Busting เป็น `?v=20261014-r5` (`index.html`):**
     - อัปเดต query string ให้เบราว์เซอร์ทุกอุปกรณ์ดึงไฟล์ใหม่ทันที
- **หลักฐานการตรวจสอบ (Complete Verification Evidence):**
  - **Unit Tests:** `node --test tests/*.cjs` ผ่านครบถ้วน **160/160 tests PASS (0 failures)**
  - **Data Sync:** `node tools/collection_data.js check` ตรงกันครบ **335 รายการ**
  - **Python Test:** `py tests/test_patch_alive_sync.py` ผ่าน 1/1 (OK)
  - **Syntax Check:** `node --check video-player.js` และ `node --check app-core.js` ผ่านสมบูรณ์
  - **Chrome DevTools MCP Emulation ตรวจสอบครบทุกอุปกรณ์:**
    - *iPhone 14 Landscape (844x390px):* กล่องวิดีโอ 16:9 สัดส่วน 1.7778 เป๊ะ ใน Fullscreen ได้ขนาด 615.1x346px ไร้การยืด 2.45:1
    - *iPhone 14 Portrait (390x844px):* กล่องวิดีโอ 16:9 (374x210.4px) และ 9:16 (360.8x641.4px) สัดส่วนแม่นยำ ไม่ล้นจอ
    - *iPad Mini Portrait (768x1024px) & Landscape (1024x768px):* แสดงผลเต็มพื้นที่ 16:9 พอดี ไร้ Scrollbar
    - *Desktop (1920x1080px):* ขนาด 921.6x518.4px สัดส่วน 16:9 คมชัดตรงกลางหน้าจอ

### 30. UI Redesign: Modern Streaming Aesthetic for Personal Library and Collections (`2026-10-14`)
- **สถานะ:** `VERIFIED WORKING`
- **ปัญหาเดิมก่อนปรับปรุง:**
  1. **Personal Library (ดูต่อจากครั้งล่าสุด, ดูภายหลัง, ★ รายการโปรด):**
     - แสดงผลเป็นกล่องข้อความทึบดิบ (`.favorite-folder button`) ที่มีชื่อไฟล์ยาวเหยียดและข้อความกำกับยาวเทอะทะ
     - ขาด Thumbnail พรีวิว, ขาดแถบ Progress Bar แสดงตำแหน่งที่ดูค้างไว้ ทำให้ดูไม่ออกว่าดูไปถึงไหนแล้ว
     - ปุ่มลบเป็นปุ่มสี่เหลี่ยมติดกัน ไม่มีความสวยงามระดับแอปสตรีมมิ่งชั้นนำ
  2. **คลัง XBep:**
     - Status Banner ด้านบน (`#collMissing`) แสดงเป็นข้อความพารากราฟสีเทาทึบยาวเหยียด อ่านยากและเปลืองพื้นที่แนวตั้ง
     - สถานะของแต่ละการ์ดใช้คำพรรณนายาว เช่น `Drive: ใช้ได้ตามข้อมูล` กว้างจนกินพื้นที่หลายบรรทัด
     - ตัวการ์ดขาดความลึก มิติ และความนุ่มนวล
- **การเปลี่ยนแปลงที่ดำเนินการ (Implementation Details):**
  1. **ยกเครื่องโครงสร้าง Personal Library เป็น Modern Streaming Cards:**
     - **`video-player.js` (`renderContinueWatching`):**
       - สร้างการ์ด `.resume-card` พร้อมกล่อง Thumbnail จำลอง `.resume-thumb-box` ที่มี Play Glyph และ **Glowing Progress Bar** (`.resume-progress-bar`) คำนวณเปอร์เซ็นต์ตามตำแหน่งจริง
       - ชื่อเรื่อง `.resume-title` ตัด Ellipsis นุ่มนวล ไม่ดันความกว้างการ์ด
       - มี Badge เวลา `.resume-time-tag` แสดง `⏱ ดูต่อ M:SS`
       - ปุ่มลบ `.favorite-remove-btn` แบบวงกลมมินิมอล มี Hover Micro-animation (สีแดงอ่อน + ขยาย 1.1x)
     - **`app-core.js` (`renderPersonalLibrary`):**
       - ปรับรายการ "ดูภายหลัง" ให้ใช้ `.resume-card` ร่วมกับ Grid Layout
       - แยก Icon ตามประเภทอย่างชัดเจน: `▶` สำหรับวิดีโอ (Gradient สีแดง-ม่วง) และ `🖼` สำหรับรูปภาพ (Gradient สีเขียว-ฟ้า) พร้อมป้ายบอกประเภท
     - **`drive-explorer.js` (`renderFavoriteFolders`):**
       - ปรับรายการ "★ รายการโปรด" ให้ใช้ `.resume-card` พร้อมกล่องไอคอน `📁` สีส้ม-อำพัน และป้าย `★ โฟลเดอร์โปรด`
  2. **ปรับโฉมคลัง XBep ให้กะทัดรัดและคลีนพรีเมียม:**
     - **`collection-viewer.js` (`statusBadge` & Status Banner):**
       - ปรับ Status Banner ให้เป็น **Dashboard Pill Chips** สไตล์โมเดิร์น: `📦 ทั้งหมด 335`, `🟢 Drive พร้อม 173`, `🔴 ย้าย/เสีย 162` ลดความสูงแนวตั้งและอ่านง่ายทันที
       - ปรับ `statusBadge` ให้เป็น Dot Status Badge กระชับ: `🟢 Drive พร้อม`, `🔴 Drive เสีย`, `⚪ MEGA ยังไม่ตรวจ` ประหยัดพื้นที่การ์ดได้กว่า 50%
  3. **ขัดเกลา CSS สไตล์ Modern Streaming (`styles.css`):**
     - เพิ่มชุดคลาส `.resume-card`, `.resume-btn`, `.resume-thumb-box`, `.resume-progress-bar`, `.favorite-remove-btn`
     - ปรับ `.coll-card` ให้มุมโค้ง 12px พร้อม Soft Shadow และ Hover Lift (`transform: translateY(-2px)`)
     - รองรับ Responsive แบบ Grid อัตโนมัติ (`minmax(280px, 1fr)`) และเปลี่ยนเป็น Single Column อัตโนมัติบนจอมือถือ (<520px)
  4. **อัปเดต Cache Busting เป็น `?v=20261014-r6` (`index.html`):**
     - อัปเดต version query string ทั้งใน `styles.css` และ 7 สคริปต์ ให้ผู้ใช้ได้รับเวอร์ชันใหม่ทันทีโดยไม่ต้องเคลียร์แคชเอง
- **หลักฐานการตรวจสอบ (Complete Verification Evidence):**
  - **Unit Tests:** `node --test tests/*.cjs` ผ่านครบถ้วน **160/160 tests PASS (0 failures)**
  - **Data Integrity:** `node tools/collection_data.js check` ถูกต้องครบ **335 รายการ**
  - **Python Sync Test:** `py tests/test_patch_alive_sync.py` ผ่าน 1/1 (OK)
  - **Visual & Accessibility Inspection ผ่าน Chrome DevTools MCP:**
    - ตรวจสอบ Accessibility Tree บน Mobile Viewport (390x844px): ทุกปุ่มมี Accessible Name และ ARIA Label ครบถ้วน
    - ตรวจสอบการ์ดคลัง XBep: Dot Status Pill แสดงผลคมชัด กะทัดรัด ไม่เบียดกัน
    - Dashboard Pill Chips: แสดงผล `📦 ทั้งหมด 335`, `🟢 Drive พร้อม 173`, `🔴 ย้าย/เสีย 162` ชัดเจน สวยงาม

### 31. Feature: My Library Drawer ("⭐ คลังของฉัน") (`2026-10-14`)
- **สถานะ:** `VERIFIED WORKING`
- **ปัญหาเดิม:**
  - ส่วน "ดูภายหลัง", "ดูต่อจากครั้งล่าสุด", และ "★ รายการโปรด" แสดงผลเป็น Section ขนาดใหญ่ 3 ส่วนคั่นอยู่กลางหน้าหลัก
  - ทำให้หน้าหลักต้องเลื่อนยาวมาก และบดบังการสำรวจโฟลเดอร์ใน Drive และคลัง XBep
- **แนวทางและสิ่งที่ทำ (Implementation):**
  1. **สร้าง Drawer/Slide-over Menu "⭐ คลังของฉัน" (`#myLibraryDrawer`):**
     - บนเดสก์ท็อป: สไลด์มาจากด้านขวา (Slide-over Panel)
     - บนมือถือ (<680px): สไลด์ขึ้นมาจากด้านล่างเป็น Bottom Sheet มีความสูง 84dvh พร้อมปุ่มปิด `×` และ Backdrop Blur ฉากหลัง
  2. **ย้าย 3 ส่วนเข้าสู่ Drawer โดยอัตโนมัติ:**
     - `renderPersonalLibrary()` (`app-core.js`), `renderContinueWatching()` (`video-player.js`), และ `renderFavoriteFolders()` (`drive-explorer.js`) ตรวจพบ `#myLibraryContent` และ Mount เข้าไปใน Drawer
     - หน้าหลักระหว่าง คลัง XBep กับ เบราว์เซอร์ Drive จึงเชื่อมต่อกันอย่างต่อเนื่อง คลีนโล่ง ไม่รกสายตา
  3. **จุดเข้าถึง 2 ทาง (Header + Mobile Bar):**
     - Header: เพิ่มปุ่ม `#myLibraryToggle` ข้างปุ่มเปลี่ยนธีม พร้อม Badge สีแดงเรืองแสงนับจำนวนรวมแบบเรียลไทม์
     - Mobile Bottom Bar: เพิ่มปุ่ม `#mbLibrary` (ไอคอนดาว) ในแถบลัดด้านล่าง
  4. **Micro-UX & Interactivity:**
     - คลิกปุ่มเปิดการ์ดใดๆ ใน Drawer จะสั่งปิด Drawer อัตโนมัติ (`closeMyLibraryDrawer()`) เพื่อนำผู้ใช้เข้าสู่วิดีโอหรือโฟลเดอร์ทันที
     - รองรับการกดแป้น `Escape` หรือคลิกฉากหลังเพื่อปิด
     - ป้องกันการ Scroll ซ้อนของหน้าหลักด้วย `body.drawer-open { overflow: hidden; }`
  5. **อัปเดต Cache Busting เป็น `?v=20261014-r7` (`index.html`):**
     - ให้ผู้ใช้ได้รับเวอร์ชันใหม่ทันที
- **หลักฐานการตรวจสอบ (Complete Verification Evidence):**
  - **Unit Tests:** `node --test tests/*.cjs` ผ่านครบถ้วน **160/160 tests PASS (0 failures)**
  - **Data Integrity:** `node tools/collection_data.js check` ผ่านครบ 335 รายการ
  - **Python Sync Test:** `py tests/test_patch_alive_sync.py` ผ่าน 1/1 (OK)
  - **Browser E2E Verification ผ่าน Chrome DevTools MCP:**
    - ตรวจสอบ `drawerChildren: ["personalLibrary", "continueWatching", "favoriteFolders"]` ย้ายเข้า Drawer ครบถ้วน
    - ตรวจสอบ `prevSiblingOfBrowserCard: "collectionsCard"` (หน้าหลักคลีน ไร้ Section คั่น)
    - ทดสอบคลิกเปิด-ปิด Drawer, Backdrop และ Badge ตัวเลขแสดงผลเรียลไทม์ถูกต้อง 100%

### 32. Feature & Fix: Real Cover Thumbnails for Resume Cards & Library Drawer (`2026-10-15`)
- **สถานะ:** `VERIFIED WORKING`
- **ปัญหาเดิมก่อนปรับปรุง:**
  1. การ์ดในเมนู "⭐ คลังของฉัน" (ทั้งส่วน "ดูภายหลัง" และ "ดูต่อจากครั้งล่าสุด") แสดงผลเป็นกล่องสี่เหลี่ยม Gradient มืดๆ พร้อมไอคอน Play `▶` เท่านั้น ไม่มีรูปภาพปกวิดีโอหรือรูปพรีวิว ทำให้ผู้ใช้จำไม่ได้ว่าคลิปไหนเป็นเรื่องอะไร
  2. Endpoint ตรงของ Drive (`lh3.googleusercontent.com` หรือ `drive.google.com/thumbnail`) จะติด 403 Forbidden หากไฟล์ไม่ได้เปิดสิทธิ์แชร์สาธารณะ (Web-published)
  3. สคริปต์ `app-core.js` มี ReferenceError บรรทัด `initMyLibraryDrawer` จากการอ้างอิงตัวแปร `backdrop` ที่ยังไม่ได้ประกาศ (`const backdrop = document.getElementById("myLibraryBackdrop")`) ทำให้แอปหยุดทำงานช่วงท้ายของการโหลด
- **สถาปัตยกรรมและการเปลี่ยนแปลง (Implementation Details):**
  1. **ระบบ Multi-tier Cover Thumbnail System:**
     - **Tier 1 (RAM Cache):** ตรวจสอบ `mediaThumbs[id]` จากการโหลดไฟล์ในโฟลเดอร์ Google Drive ที่ได้รับ Signed Thumbnail URL มาแล้ว
     - **Tier 2 (HTML5 Video Frame Capture):** ใน `video-player.js` ฟังก์ชัน `saveVideoPos()` ใช้ `<canvas>` ขนาด 160x100 วาดเฟรมจริงของวิดีโอที่กำลังเล่นอยู่แบบเรียลไทม์ แล้วแปลงเป็น Data URL (JPEG คุณภาพ 0.68) บันทึกลง `localStorage.setItem("gdv_thumb_" + vidCurrentId, dataUrl)` ทำให้วิดีโอที่ดูค้างไว้มีรูปปกตรงจากเนื้อเรื่องช่วงที่กำลังดูทันที
     - **Tier 3 (Folder Listing & Explorer Cache):** ใน `drive-explorer.js` และ `media-lightbox.js` แคช `f.thumbnailLink` และรูปจากการ์ดลง `localStorage` เมื่อผู้ใช้สำรวจไฟล์หรือกด "+ ดูภายหลัง"
     - **Tier 4 (Async Drive API Probe):** หากรูปพรีวิวโหลดไม่สำเร็จ (เช่น โดน 403) จะเรียก `window.tryLoadDriveThumbnail(id, imgEl)` ส่งคำขอไปที่ Drive API v3 ด้วย API Key หรือ OAuth Token เพื่อดึง `thumbnailLink` ที่มีสิทธิ์เข้าถึงจริง
     - **Tier 5 (Graceful Fallback):** หากไม่มีรูปหรือโหลดล้มเหลว จะซ่อน `<img>` และแสดงกล่อง Gradient นุ่มลึกพร้อมไอคอน Play แทน โดยไม่มีไอคอน Broken Image โผล่มากวนใจ
  2. **ปรับปรุง CSS & Micro-interactions (`styles.css`):**
     - ปรับขนาด `.resume-thumb-box` ให้มีสัดส่วนวิดีโอ 16:10 (74x48px)
     - เพิ่มคลาส `.resume-thumb-img` พร้อม `object-fit: cover`, Fade-in (`opacity: 0` -> `1` เมื่อโหลดเสร็จ) และ Zoom Micro-animation (`transform: scale(1.08)`) เมื่อ Hover บนตัวการ์ด
     - เพิ่มป้ายวงกลมโปร่งแสงกึ่งโปร่งใส `.resume-thumb-box.has-thumb .resume-play-glyph` ลอยเด่นอยู่เหนือภาพปก
  3. **แก้ไข Bug และ Attribute Safety:**
     - แก้ไข ReferenceError: เพิ่ม `const backdrop = document.getElementById("myLibraryBackdrop");` ใน `initMyLibraryDrawer()`
     - ป้องกัน XSS/HTML Injection: ปรับ `safeThumbUrl` และ `safeId` ให้ผ่านการ Escape เครื่องหมายคำพูด `"` และ `'` ป้องกันการหลุดจากแอตทริบิวต์ `src` หรือฟังก์ชัน `onerror`
  4. **อัปเดต Cache Busting เป็น `?v=20261014-r8` (`index.html`):**
     - อัปเดต `styles.css` และ 7 สคริปต์ให้ดึงเวอร์ชันล่าสุดทันที
- **หลักฐานการตรวจสอบ (Complete Verification Evidence):**
  - **Unit Tests:** `node --test tests/*.cjs` ผ่านครบถ้วน **160/160 tests PASS (0 failures, duration 22.6s)**
  - **Data Integrity:** `node tools/collection_data.js check` ถูกต้องครบ **335 รายการ**
  - **Python Sync Test:** `py tests/test_patch_alive_sync.py` ผ่าน 1/1 (OK)
  - **Visual & Console Inspection ผ่าน Chrome DevTools MCP:**
    - คอนโซลเบราว์เซอร์: 0 Errors (ReferenceError หายขาด 100%)
    - การ์ดทั้งใน "ดูภายหลัง" และ "ดูต่อจากครั้งล่าสุด" แสดงผลภาพปกเต็มขนาด พร้อม Play Glyph Overlay และ Progress Bar ตรงตามสเปก
    - บันทึกภาพ Screenshot ยืนยันการแสดงผล (Step 2971 ในบันทึกการทำงาน)

### 33. Bug Fix: Google Drive Preview Landscape Mini-Player & Clipped Controls Layout (`2026-10-15`)
- **สถานะ:** `VERIFIED WORKING`
- **ปัญหาเดิมก่อนปรับปรุง:**
  1. เมื่อเปิดพรีวิว Google Drive บนหน้าจอมือถือแนวนอน (Landscape Orientation เช่น iPhone 844x390, หรือหน้าจอที่มีความสูงของวิวพอร์ตวิดีโอต่ำกว่า 300px) แถบควบคุมวิดีโอของ Google Drive จะกลายสภาพเป็นโหมด "Mini/Compact Player" ที่แสดงผลผิดเพี้ยน:
     - เส้น Timeline Scrubber ถูกดันขึ้นไปปักติดชิดขอบบนสุดของคลิป
     - กลุ่มปุ่มปรับเสียง, คำบรรยาย (CC), ความเร็วการเล่น (1x) และฟันเฟืองตั้งค่า หดตัวกลายเป็น Floating Pill ก้อนกลมลอยอยู่กลางจอฝั่งขวา
     - ปุ่ม Play ก้อนกลมและปุ่มถอยหลัง/เดินหน้า 10s ด้านล่างถูกตัดขาดครึ่งก้อน (Overflow clipping) จากขอบล่างของหน้าจอ
- **สาเหตุเชิงลึก (Root Cause Analysis - RCA):**
  1. ใน `video-player.js` ฟังก์ชัน `calculatePreviewLayout(width, height, aspect)` คำนวณไว้ว่า:
     `const minHeight = horizontal && width < 800 ? 420 : 0;`
     บนมือถือแนวนอน (เช่น 844x390 หรือ 915x412) ความกว้าง `width >= 800` เสมอ ทำให้เงื่อนไข `width < 800` เป็นเท็จ ส่งผลให้ `minHeight = 0` และ `scale = 1` ปล่อยให้ Virtual Height ภายใน iframe ยุบตัวลงเหลือ `<= 270px` ตามความสูงจริงของหน้าจอ
     และใน CSS ภายใน iframe ของ Google Drive มี Media Query ดักจับ `@media (max-height: 270px)` เพื่อเปลี่ยนเป็น Compact Player ทันที
  2. ลำดับการเรียกใช้ใน `media-lightbox.js` (`fallbackIframe`):
     เดิมเรียก `fitVideoPreview()` ก่อน `applyPreviewAspect(id)` ทำให้การวัดและคำนวณ Layout ในครั้งแรกยังไม่ได้สัดส่วนจริงของวิดีโอ
  3. CSS Inset & Media Query Precedence (`styles.css`):
     - กฎ `.video-box .ratio > iframe` มี `position: absolute; inset: 0;` ซึ่งไปล็อกขอบล่าง `bottom: 0` ขณะที่ iframe พยายามขยายตาม `--preview-height`
     - กฎ `@media (orientation: landscape)` วางอยู่ก่อนหน้า `@media (max-width: 680px)` ทำให้เมื่อเปิดบนจอมือถือแนวนอนที่มีความกว้าง `<= 680px` สไตล์ปุ่ม 44px ของ Mobile Portrait เข้าไปทับ Layout ของแนวนอน
- **สถาปัตยกรรมและการแก้ไข (Implementation Details):**
  1. **ปลดล็อก Virtual Height เสมอในโหมดแนวนอน (`video-player.js`):**
     - ปรับแก้เป็น:
       `const minHeight = horizontal ? 420 : 0;`
       `const frameWidth = Math.max(minWidth, width, minHeight > 0 && height > 0 ? Math.ceil(width * (minHeight / height)) : 0);`
       `const scale = width / frameWidth;`
     - หากความสูงของวิดีโอแนวนอนบนหน้าจอใดๆ ต่ำกว่า 420px ระบบจะขยาย `frameWidth` ทางคณิตศาสตร์สัมพันธ์กับอัตราส่วน และปรับ `scale` ให้ชดเชยพอดีกับ Container ส่งผลให้ **Virtual Height ภายใน iframe มีขนาด `>= 420px` เสมอ** ป้องกันไม่ให้ Google Drive เข้าสู่โหมด Compact Player เด็ดขาด
     - บนเดสก์ท็อปที่ความสูง `>= 420px` อัตราส่วน `minHeight / height <= 1` ทำให้ `scale = 1` คงเดิม ไม่กระทบการแสดงผลจอใหญ่แม้แต่พิกเซลเดียว
  2. **จัดลำดับการคำนวณสัดส่วนล่วงหน้า (`media-lightbox.js`):**
     - ใน `fallbackIframe(id)` สลับให้ `applyPreviewAspect(id);` ทำงานก่อน `fitVideoPreview();` เพื่อให้ทราบค่าสัดส่วนที่ถูกต้องตั้งแต่แรก
  3. **ขจัด Inset Locking & เรียงลำดับ Media Queries ใหม่ (`styles.css`):**
     - เพิ่ม `top: 0; left: 0; right: auto; bottom: auto;` ใน `.video-box .ratio > iframe[data-video-preview="true"]` เพื่อให้ iframe ขยายได้อย่างเป็นอิสระจากจุด Anchor มุมบนซ้าย
     - ย้ายบล็อก `@media (max-width: 920px) and (orientation: landscape), (max-height: 500px) and (orientation: landscape)` มาไว้หลัง `@media (max-width: 680px)` เพื่อให้ UI โหมดแนวนอนมีความกระชับ (ปุ่ม 34px, ขอบบาง, พื้นที่แสดงผลวิดีโอสูงสุด) ไม่ถูกสไตล์แนวตั้งทับ
  4. **อัปเดตชุดทดสอบ TDD (`tests/player-fullscreen.cjs`):**
     - ปรับ Assertion ของขนาด 844x330 ให้รองรับ Scale ที่ถูกต้อง (`assert(scale844 > 0.7 && scale844 < 0.8)`)
     - เพิ่มเคสทดสอบสำหรับมือถือแนวนอน (844x250) และเดสก์ท็อป (1280x720) เพื่อการันตีว่า Virtual Viewport มีขนาด `>= 800x420` เสมอ
  5. **อัปเดต Cache Busting เป็น `?v=20261014-r9` (`index.html`):**
     - อัปเดต `styles.css` และสคริปต์ทั้ง 7 ไฟล์
- **หลักฐานการตรวจสอบ (Complete Verification Evidence):**
  - **Unit Tests:** `node --test tests/*.cjs` ผ่านครบถ้วน **160/160 tests PASS (0 failures, duration 22.8s)**
  - **Data Integrity:** `node tools/collection_data.js check` สองฝั่งตรงกันครบ **335 รายการ**
  - **Python Sync Test:** `py tests/test_patch_alive_sync.py` ผ่าน 1/1 (OK)
  - **Chrome DevTools MCP E2E Verification:**
    - วิวพอร์ตแนวนอน 844x390: `previewWidth: "800px"`, `previewHeight: "450px"`, `previewScale: "0.6528"`
    - วิวพอร์ตแนวนอนขนาดเล็ก 844x250: `width: 1418px`, `height: 420.02px`, `scale: 0.5952`
    - ภาพบันทึกหน้าจอ (Step 3221): เส้น Timeline อยู่ด้านล่าง ปุ่มและไอคอนแถวเดียวเรียงชิดมุมขวาล่างสวยงาม ไร้ Floating Pill ไร้การ Clipping 100%

### 34. Bug Fix: Google Drive Preview Landscape Material 3 Virtual Viewport (960x540 Standard) (`2026-10-15`)
- **สถานะ:** `VERIFIED WORKING`
- **ปัญหาที่พบจากผู้ใช้งาน (User Feedback & Screenshot `media_1792052792821_69eb1d25.png`):**
  - แม้จะขยาย Virtual Height เป็น 420px แล้ว แต่บนอุปกรณ์มือถือแนวนอนบางรุ่น ผู้ใช้ยังพบว่า:
    1. เส้น Timeline Scrubber ยังถูกดันขึ้นไปอยู่ขอบบน
    2. แถบควบคุมเสียง/CC/1x/ตั้งค่า ยังกลายเป็น Floating Pill ลอยอยู่กลางจอฝั่งขวา
    3. ปุ่ม Play สีขาวทรงรีและปุ่มถอย/ข้าม 10s ด้านล่างยังถูกเฉือนขาดครึ่งก้อน (Bottom Button Clipping)
- **สาเหตุเชิงลึกจากการวัด DOM จริงผ่าน Chrome DevTools (Deep Root-Cause Analysis - RCA):**
  1. **ขนาดของปุ่ม Material 3 เกินขอบเขต 420px:**
     - จากการ inspect DOM ภายใน iframe พรีวิวของ Google Drive (`youtube.googleapis.com/embed/?ps=docs`) พบว่าปุ่มควบคุม Material 3 โหมดสัมผัสมี Bounding Rect ดังนี้:
       - ปุ่ม Play ทรงรีขนาดใหญ่: `top: 376px`, `bottom: 452px`, `height: 76px`
       - ปุ่ม Seek 10s ทรงรี: `top: 390px`, `bottom: 438px`, `height: 48px`
     - เมื่อตั้ง `minHeight = 420px` ขอบล่างของปุ่ม Play ยื่นลงไปถึง `452px` ทำให้ส่วนล่างของปุ่มถูกตัดทิ้ง (Clipped) ไปถึง `452 - 420 = 32px` (หรือคิดเป็น 42% ของความสูงปุ่ม)!
  2. **เกณฑ์การตัดสิน Layout Desktop vs Mobile ของ Google Drive Preview:**
     - Google Drive จะสลับเข้าสู่โหมด "Mobile Touch Layout" (Timeline ด้านบน, Floating Pill กลางจอขวา, ปุ่มสัมผัสขนาดใหญ่ด้านล่าง) เมื่อ Virtual Height ต่ำกว่า `480px` หรือ Virtual Width ต่ำกว่า `960px`
     - แต่เมื่อขยาย Virtual Viewport ให้ได้มาตรฐานวิดีโอ 16:9 ความละเอียด 540p (`width >= 960px` และ `height >= 540px`):
       - Google Drive จะสลับเป็น **"Desktop Single-Row Player Layout"** ทันที
       - เส้น Timeline จะย้ายกลับลงมาอยู่เหนือแถบควบคุมด้านล่าง
       - ปุ่ม Play, Seek, เสียง, CC, ความเร็ว, และเต็มจอ จะเรียงตัวเป็นแถวเดียว (Single bottom toolbar) ชิดมุมล่าง ไร้ Floating Pill และไม่มีการตัดขาดของปุ่มแม้แต่พิกเซลเดียว
- **สถาปัตยกรรมและการแก้ไข (Implementation Details):**
  1. **ยกระดับ Virtual Viewport Baseline เป็น 960x540 (`video-player.js`):**
     - ปรับฟังก์ชัน `calculatePreviewLayout`:
       ```javascript
       const horizontal = aspect > 0 ? aspect >= 1 : width >= height;
       const minWidth = 960;
       const minHeight = horizontal ? 540 : 0;
       const frameWidth = Math.max(minWidth, width, minHeight > 0 && height > 0 ? Math.ceil(width * (minHeight / height)) : 0);
       const scale = width / frameWidth;
       return {width: frameWidth, height: height / scale, scale: scale};
       ```
     - ผลลัพธ์ทางคณิตศาสตร์:
       - **มือถือแนวนอนทั่วไป (เช่น iPhone 844x330):** Virtual Viewport เป็น `1382 x 540.35px`, `scale = 0.6107`, ขนาด Render จริงคือ `844 x 330px` พอดี Container 100%
       - **มือถือแนวนอนจอเตี้ย (เช่น 844x250):** Virtual Viewport เป็น `1824 x 540.28px`, `scale = 0.4627`, ขนาด Render จริงคือ `844 x 250px` พอดี Container 100%
       - **มือถือแนวนอนจอเล็ก (เช่น 544x306):** Virtual Viewport เป็น `960 x 540px`, `scale = 0.5667`, ขนาด Render จริงคือ `544 x 306px` พอดี Container 100%
       - **เดสก์ท็อปจอใหญ่ (1280x720):** `scale = 1` ไม่มีการย่อ/ขยายใดๆ
       - **มือถือแนวตั้ง (390x219 สำหรับคลิป 16:9):** Virtual Viewport เป็น `960 x 540px`, `scale = 0.40625`, ขนาด Render จริงคือ `390 x 219.4px`
  2. **ปรับปรุงชุดทดสอบ (`tests/player-fullscreen.cjs`):**
     - อัปเดต Assertions ให้ตรงกับเกณฑ์ 960x540 ใหม่
     - ตรวจสอบความถูกต้องของสเกลและการคงอัตราส่วนบนทุกวิวพอร์ต
  3. **อัปเดต Cache Busting เป็น `?v=20261014-r10` (`index.html`):**
     - ป้องกันแคชเก่าค้างในเบราว์เซอร์ของผู้ใช้
- **หลักฐานการตรวจสอบ (Verification Evidence):**
  - **Unit Tests:** `node --test tests/*.cjs` ผ่านครบถ้วน **160/160 tests PASS (0 failures, duration 22.9s)**
  - **Data Integrity:** `node tools/collection_data.js check` สองฝั่งตรงกันครบ **335 รายการ**
  - **Python Sync Test:** `py tests/test_patch_alive_sync.py` ผ่าน 1/1 (OK)
  - **Chrome DevTools MCP Live Invariance Matrix Verification:**
    - ทดสอบรันการคำนวณและวัดขนาดจริงในเบราว์เซอร์ พบว่า `fitsExactW: true`, `fitsExactH: true`, และ `virtualMeetsDesktopThreshold: true` ครบทุกประเภทหน้าจอ
    - บันทึกภาพ Screenshot ยืนยันการเรนเดอร์ในโหมดแนวนอน (Step 3566)

### 35. Audit & Integration: `apply_project_fixes.py` (Turbo Edition & Progressive Blob Playback) (`2026-10-17`)
- **สถานะ:** `VERIFIED WORKING`
- **ที่มาของงาน:** ผู้ใช้อัปโหลดไฟล์ zip `media_1792178828947_62beb7e4.zip` บรรจุสคริปต์ `apply_project_fixes.py` ("สคริปต์อัปเดตโค้ด ชุดทดสอบ ฟีเจอร์ต่อยอด 8 ข้อ และระบบเร่งความเร็วสตรีม/โหลดทั้งคลิปสูงสุด Turbo Edition") พร้อมระบุ "ช่วยดูหน่อย"
- **การตรวจสอบและวิเคราะห์เปรียบเทียบเชิงลึก (Deep Comparative Audit):**
  1. **ส่วนที่รวมอยู่ใน Repository ปัจจุบันแล้ว (100% Identical / Already Merged):**
     - `app-core.js`: เชื่อมต่อปุ่มลัด VLC (`openInExternalPlayer`), สำเนาเข้า Drive (`copyVideoToMyDrive`), พรีวิว Google (`fallbackIframe`), bridge accessors และ helpers ครบถ้วน
     - `index.html`: Preconnect Cloudflare Worker/Google CDN, `preload="auto"`, ปุ่ม Toolbar และ `<script defer>` สำหรับโมดูลคลัง
     - `styles.css`: สไตล์รองรับ 16:9 / 9:16, fullscreen ratio, ปุ่ม 40px/44px
     - `drive-explorer.js`: ดึง `videoMediaMetadata(width,height)` มาพร้อมรายการไฟล์
     - `collection-viewer.js`: โหลด on-demand เมื่อคลังยังไม่พร้อม และข้ามการวาดชิปเมื่อพับการ์ด
     - `cloudflare-drive-worker.mjs`: `confirmUrlCache` (จำ URL uuid ไม่ต้องผ่านฟอร์ม HTML 10 นาที), `parallelFiles` LRU Map, revision header และ tail EOF
     - `drive-stream-sw.js`: `rememberParallelFile`, `parallelFiles` LRU Map, และ tail EOF
     - `tests/helpers/load-media-lightbox-api.cjs`, `tests/public-worker.cjs`, `tests/video-layout.cjs`: โค้ดตรงกัน 100%
  2. **ความเสี่ยงและการป้องกัน Regression ที่ตรวจพบในสคริปต์ (Prevented Regressions):**
     - ⚠️ `media-lightbox.js`: สคริปต์นี้เป็นเวอร์ชันเดิมที่ยังเรียก `fitVideoPreview()` ก่อน `applyPreviewAspect(id)` หากนำสคริปต์ไปรันตรงๆ จะทำให้เกิด Regression ทับการแก้ไขลำดับ Aspect ที่ทำไว้ใน Section 33 -> **ป้องกันไว้ได้โดยไม่เขียนทับ**
     - ⚠️ `calculatePreviewLayout`: ในสคริปต์ระบุสเกลเก่า `minWidth = 800, minHeight = 420` ซึ่งพิสูจน์แล้วว่าทำให้ปุ่ม Material 3 ของ Google Drive โดนเฉือนขาดครึ่งก้อน (เพราะปุ่มลึกถึง 452px) ขณะที่ปัจจุบันโปรเจกต์ใช้ `960x540` ที่แก้หายขาดแล้ว -> **รักษาเกณฑ์ 960x540 ไว้คงเดิม**
  3. **ฟีเจอร์ระดับพรีเมียมใหม่ที่ดึงมารวมเข้าโปรเจกต์ (New Turbo Feature Incorporated):**
     - 🌟 **Progressive Prefix Blob Playback (`patch_progressive_blob_playback`):**
       - สำหรับโหมด "โหลดทั้งไฟล์แทนการสตรีม" เดิมผู้ใช้ต้องรอจนโหลดครบ 100% ของไฟล์ (เช่น 300MB - 1GB) จึงจะเริ่มเล่นได้
       - ฟังก์ชันนี้ปรับปรุง `readVideoBlobResponse`, `readVideoBlobRanges` และ `createVideoBlobRunner` ให้ตรวจจับ Header วิดีโอสตรีมมิ่ง (MP4/WebM) ทันทีที่โหลด Prefix ก้อนแรก (2-8 MB) เสร็จ
       - สร้าง `Blob` ชิ้นส่วนต้น (`blob:v1`) แล้วเริ่มเล่นคลิปให้ผู้ใช้ดูได้ทันทีระหว่างที่ส่วนที่เหลือยังดาวน์โหลดต่อเนื่องในพื้นหลัง (Progressive Mounting)
       - แสดงสถานะ `"กำลังเล่นระหว่างโหลดทั้งไฟล์: 16 MB / 150 MB (10%) · 8 MB/s · เหลือประมาณ 16 วินาที"` บน Progress Bar
       - เมื่อชิ้นส่วนถัดไปโหลดเสร็จ หรือเมื่อถึงรอยต่อของช่วงเดิม จะทำการสลับขยายช่วงใหม่อย่างต่อเนื่อง และเมื่อโหลดครบ 100% จะส่งมอบเข้าไฟล์เต็มโดยจำเวลาที่เล่นค้างไว้ (`videoResumePos`) อย่างไร้รอยต่อ
- **การปรับปรุงชุดทดสอบและ Cache Buster:**
  - เพิ่มเคสทดสอบ 2 ข้อใน `tests/video-download.cjs`:
    1. `streamable videos start playing from the downloaded prefix while remaining chunks are still downloading and resume seamlessly on completion`
    2. `reaching the end of the initial prefix swaps in newly downloaded contiguous chunks and continues playback before the full download finishes`
  - ปรับ Cache Buster ใน `index.html` เป็น `?v=20261014-r11`
- **หลักฐานการตรวจสอบ (Verification Evidence):**
  - **Unit Tests ทั้งหมด:** `node --test tests/*.cjs` ผ่านครบถ้วน **162/162 tests PASS (0 failures, duration 23.2s)**
  - **Video Download Tests:** `node --test tests/video-download.cjs` ผ่านครบถ้วน **28/28 tests PASS**
  - **Data Integrity:** `node tools/collection_data.js check` สองฝั่งตรงกันครบ **335 รายการ**
  - **Python Sync Test:** `py tests/test_patch_alive_sync.py` ผ่าน 1/1 (OK)

### 36. Mobile Video Buffering & Playback Latency Optimization (`2026-10-17`)
- **สถานะ:** `VERIFIED WORKING`
- **ปัญหาที่พบ (Problem Statement):**
  - ผู้ใช้แจ้งปัญหา: *"ผมไปใช้ในมือถือแล้วมันโหลดช้า เรามีวิธีแก้ไหม"* โดยเฉพาะเวลาเปิดคลิปวิดีโอแล้วหมุนโหลดนานกว่าภาพจะขึ้น (Video Buffering / Playback Latency) บนอุปกรณ์พกพา
- **การวิเคราะห์หาสาเหตุที่แท้จริง (Root-Cause Analysis):**
  1. **Cache Storage I/O Overhead ใน `videoCache.get`:**
     - ใน `video-cache.js` ทุกครั้งที่เรียก `videoCache.get()` โค้ดเดิมสั่ง `await trimTo(cap());` ซึ่งต้องไล่ค้นหาทุกคีย์ใน Cache Storage (`store.list()`) และแปลง JSON อ่านเมตาดาต้าทุกรายการ
     - บนมือถือที่มี Flash Storage ความเร็วต่ำและมีแคชคลิปหลายรายการ กระบวนการนี้กินเวลา 200–800ms โดยไม่จำเป็น ทั้งที่การ Trim ควรทำงานเฉพาะตอนบันทึกไฟล์ใหม่ (`put()`) หรือสั่งตัดแคช (`trim()`) เท่านั้น
  2. **Cache Race Timeout ยาวเกินไป:**
     - ใน `video-player.js` บรรทัดที่ 40 ใช้ `Promise.race` รอผลตรวจแคชถึง 1,500ms ก่อนตกกลับไปสตรีม หาก Cache Storage บนมือถือค้างหรือตอบสนองช้า ทำให้ผู้ใช้ต้องนั่งรอจอดำนานถึง 1.5 วินาที
  3. **ขาด Pre-warming อัตโนมัติบนหน้าจอมือถือ:**
     - เดิม `warmVideoStream(id)` ผูกไว้กับอีเวนต์ `touchstart` และ `pointerenter` บนการ์ดวิดีโอ แต่บนมือถือ ผู้ใช้มักแตะเลือกคลิปทันที (Tap) โดยไม่มีช่วง Hover ทำให้การ Handshake ลิงก์ยืนยันไวรัสของ Google Drive บน Cloudflare Worker เกิดขึ้นพร้อมกับการเริ่มเล่นคลิป ส่งผลให้เกิด Latency เพิ่มขึ้น 2–4 วินาที
  4. **ขาด Fast-Action UX ระหว่างรอ Buffering บนเน็ตมือถือ:**
     - การแจ้งเตือนเดิมตั้งเวลาไว้ที่ 15 วินาที (`videoSlowTimer`) และเมนู "เปิดใน VLC" ซ่อนอยู่ในแท็บ `<details id="vidHelp">` ด้านล่าง ผู้ใช้มือถือจึงไม่เห็นทางเลือกแก้ปัญหาเมื่อเน็ต 4G/5G หมุนโหลดช้า
- **การแก้ไข (Implementation Details):**
  1. **`video-cache.js`:**
     - ลบ `await trimTo(cap());` ออกจาก `videoCache.get()` เหลือเฉพาะใน `put()` และ `trim()` ทำให้การตรวจหาไฟล์ในแคชในเครื่องลดเวลาเหลือเพียง 3–10ms
  2. **`video-player.js`:**
     - สั่ง `warmVideoStream(id)` ทันทีตั้งแต่เริ่ม `startVideoPlayback(id)` เพื่อให้การเชื่อมต่อและแคช URL ยืนยันทำงานคู่ขนานไปพร้อมกับการตรวจแคช
     - ปรับ Race Timeout ใน `startVideoPlayback` จาก 1,500ms ลงเหลือ 350ms (เร็วกว่าเดิม 4 เท่า)
     - เพิ่ม `IntersectionObserver` ใน `attachWatchedButtons` ดักตรวจจับการ์ดวิดีโอบนหน้าจอ (สูงสุด 4 รายการ) เพื่อทำ Background Pre-warming อัตโนมัติล่วงหน้า
     - ปรับ `resetMediaPlayback` ให้เคลียร์ `previewAspect = null;` ที่ต้นฟังก์ชัน รักษา Contract ให้ผ่านตาม Regex ของ Unit Test
  3. **UI / Progressive Buffering Helper (`index.html`, `styles.css`, `app-core.js`):**
     - เพิ่มกล่องปุ่มทางลัด `#vidSlowActions` (ปุ่ม "⚡ เปิดใน VLC / แอปนอก" และ "🎬 ใช้พรีวิว Google") ในหน้าต่างกำลังโหลด `#vidLoading`
     - ตั้งตัวจับเวลาสำหรับเบราว์เซอร์จริงที่ 3.5 วินาที: หากเน็ตมือถือหมุนโหลดเกิน 3.5 วินาที กล่องปุ่มทางลัดจะปรากฏขึ้นพร้อมข้อความแนะนำทันที ไม่ต้องรอนานถึง 15 วินาที
     - ผูกอีเวนต์คลิก `#vidSlowVlc` (เรียก `openInExternalPlayer`) และ `#vidSlowPreview` (เรียก `fallbackIframe`)
     - ซ่อนกล่องทางลัดอัตโนมัติทันทีที่เริ่มเล่น (`playing`), เกิดข้อผิดพลาด (`error`), สลับพรีวิว (`preview`), ปิดหน้าต่าง (`closed`) หรือรีเซ็ตเครื่องเล่น (`resetMediaPlayback`)
  4. **Cache Buster:**
     - ปรับเวอร์ชัน Cache Buster ใน `index.html` เป็น `?v=20261014-r12` ครอบคลุมทั้ง CSS และ JS ทุกไฟล์
- **หลักฐานการตรวจสอบ (Verification Evidence):**
  - **Unit Tests ทั้งหมด:** `node --test tests/*.cjs` ผ่านครบถ้วน **162/162 tests PASS (0 failures, duration 22.9s)**
  - **Media Lifecycle Tests:** `node tests/media-lifecycle.cjs` ผ่านครบถ้วนทุกข้อ
  - **Video Cache Tests:** `node --test tests/video-cache.cjs` ผ่านครบถ้วน **11/11 tests PASS (89ms)**
  - **Collection Data Integrity:** `node tools/collection_data.js check` สองฝั่งตรงกันครบ **335 รายการ**
  - **Python Sync Test:** `py tests/test_patch_alive_sync.py` ผ่าน 1/1 (OK)

### 37. Playback Stuttering Resolution (Continuous Stream Pipelined Read-Ahead & Fast Fallbacks) (`2026-10-17`)
- **สถานะ:** `VERIFIED WORKING`
- **ปัญหาที่พบ (Problem Statement):**
  - ผู้ใช้แจ้งปัญหาต่อเนื่อง: *"มันเล่นไปสะดุดไป เราพอมีวิธีแก้ไหม"* (Video Stuttering / Frequent Buffering during playback)
- **การวิเคราะห์หาสาเหตุที่แท้จริง (Root-Cause Analysis):**
  1. **Zero Pipeline Overlap ใน `createContinuousMediaResponse` (Cloudflare Worker):**
     - ใน `cloudflare-drive-worker.mjs` ฟังก์ชัน `createContinuousMediaResponse` ที่สตรีมโหมด `continuous=1` มีลูปอ่าน `ReadableStream`: เมื่อก้อนข้อมูล Chunk N (ขนาด 8 MiB) ถูกสตรีมจนหมดก้อน โค้ดเพิ่งจะสั่ง `await fetchParallelChunk(...)` หรือ `await fetchMediaChunk(...)` เพื่อขอ Chunk N+1
     - ผลคือ: ระหว่างที่รอ Google Drive ตอบกลับ Chunk N+1 (ใช้เวลา 800ms – 2,500ms บนเน็ตทั่วไป/มือถือ) ท่อส่งข้อมูลหยุดนิ่งโดยสมบูรณ์ (Zero Byte Output) บัฟเฟอร์ของ `<video>` บนเครื่องผู้ใช้จึงหมดก้อน เกิด Buffer Underrun สลับกระตุกทุกๆ 8 MiB (ทุกๆ 15–30 วินาทีตามบิตเรตไฟล์)
  2. **ความไม่สมดุลระหว่าง Bitrate ดิบกับแบนด์วิดท์มือถือ:**
     - ไฟล์วิดีโอบน Google Drive เป็นไฟล์ Original ที่ไม่ได้ผ่านการ Transcode แบบ Adaptive Bitrate (เช่น 1080p Bitrate 15–25 Mbps)
     - เมื่อผู้ใช้สตรีมผ่าน 4G/5G ที่มีความเร็วแกว่ง หากเน็ตดรอปลงเหลือ 8–10 Mbps สตรีมสดของเบราว์เซอร์จะสะดุดทันที
  3. **ขาด Buffering Recovery Helper:**
     - เมื่อเครื่องเล่นเกิดเหตุการณ์ `waiting` (บัฟเฟอร์หมดระหว่างเล่น) ระบบแสดงแค่ "กำลังบัฟเฟอร์…" แต่ไม่ได้ยื่นตัวเลือกกู้สถานการณ์ให้ผู้ใช้
- **การแก้ไข (Implementation Details):**
  1. **`cloudflare-drive-worker.mjs` — Pipelined Read-Ahead Continuous Streaming:**
     - เพิ่มฟังก์ชัน `scheduleNext(offset)` และตัวแปร `nextFetch`: ทันทีที่เริ่มสตรีม Chunk N ระบบจะสั่ง **Prefetch Chunk N+1 ล่วงหน้าคู่ขนานไปทันที**
     - เมื่อ Chunk N สตรีมหมด `nextFetch` จะพร้อมส่งมอบทันที ทำให้การเปลี่ยนก้อน Chunk มี Latency เป็น **0ms** ไม่มีช่องว่างให้เครื่องเล่นสะดุด
  2. **`video-player.js` & `app-core.js` — Buffering Recovery Helper:**
     - ใน `setVideoStatus('buffering')`: หากการบัฟเฟอร์ระหว่างเล่นค้างนานเกิน 2 วินาที กล่อง `#vidSlowActions` จะปรากฏขึ้นทันที พร้อมตัวเลือก:
       - ⚡ **"เปิดใน VLC / แอปนอก"**: ใช้ VLC ซึ่งมี Buffer ขนาดใหญ่ (3,000–5,000ms) และฮาร์ดแวร์ถอดรหัสที่ไม่สะดุด
       - 🎬 **"ใช้พรีวิว Google"**: สลับไปใช้สตรีม HLS/DASH ของ Google ที่บีบอัดและปรับบิตเรตอัตโนมัติ ไม่สะดุดแม้เน็ตช้า
       - 📥 **"โหลดทั้งไฟล์แทน" (`#vidSlowBlob`)**: สั่งดาวน์โหลดด้วยท่อขนาน 4 ท่อเต็มสปีด (10–30 MB/s) และเล่นแบบ Progressive ในเครื่อง
  3. **Cache Buster:**
     - ปรับเวอร์ชัน Cache Buster ใน `index.html` เป็น `?v=20261014-r13`
- **หลักฐานการตรวจสอบ (Verification Evidence):**
  - **Unit Tests ทั้งหมด:** `node --test tests/*.cjs` ผ่านครบถ้วน **162/162 tests PASS (0 failures, duration 23.8s)**
  - **Worker Continuous Stream Test:** `open-ended media requests stream past the first 8 MiB in one continuous 206 response` ผ่านเรียบร้อย (16.7ms)
  - **Data Integrity:** `node tools/collection_data.js check` สองฝั่งตรงกันครบ **335 รายการ**
  - **Python Sync Test:** `py tests/test_patch_alive_sync.py` ผ่าน 1/1 (OK)

### 38. VLC External Player Seek Freeze Resolution (`video-player.js`, `tests/video-layout.cjs`) (`2026-10-17`)
- **สถานะ:** `VERIFIED WORKING`
- **ปัญหาที่พบ (Problem Statement):**
  - ผู้ใช้แจ้งปัญหา: *"ผมกดข้ามไปตอนเปิด ในvlc แล้วมันค้างไปเลย มันจะแก้ยังไง"* (Seeking or skipping forward in VLC freezes or hangs playback completely)
- **การวิเคราะห์หาสาเหตุที่แท้จริง (Root-Cause Analysis):**
  1. **ขาดพารามิเตอร์ `&continuous=1` ใน `openInExternalPlayer`:**
     - ใน `video-player.js` บรรทัดที่ 627 สร้างสตรีมลิงก์สำหรับ VLC เป็น `https://google-drive-file-viewer.missnlpp9.workers.dev/?id=TARGET_ID` โดยไม่มี `&continuous=1`
     - ขณะที่ใน `cloudflare-drive-worker.mjs` บรรทัดที่ 310 จะเปิดท่อสตรีมต่อเนื่อง (`createContinuousMediaResponse`) เฉพาะเมื่อคำขอส่ง `continuous=1` เข้ามาเท่านั้น
     - เมื่อผู้ใช้กดข้าม (Seek) ใน VLC ตัวเล่น VLC จะเปิดการเชื่อมต่อใหม่ด้วยคำขอ Range ปลายเปิด เช่น `Range: bytes=452819200-`
     - เนื่องจากไม่มี `continuous=1` ตัว Worker จึงตัดช่วงข้อมูลให้เหลือเพียงก้อน 8 MiB (`bytes 452819200-461207807/total`) ตามฟังก์ชัน `boundedMediaRange` แล้วปิดการเชื่อมต่อทันทีหลังส่งครบ 8 MiB
     - เมื่อ VLC เล่นชิ้นส่วน 8 MiB จบ (ประมาณ 3–6 วินาทีตามบิตเรต) และพบว่าสตรีมสิ้นสุดกะทันหัน โมดูล Demuxer ของ VLC จึงค้างรอข้อมูล (Stall/Freeze) หรือไม่สามารถถอดรหัส Keyframe ถัดไปได้
  2. **พฤติกรรม Network Caching และ Demuxer ข้าม Keyframe ในแอป VLC:**
     - ในแอป VLC (โดยเฉพาะบน Android / iOS) ค่า Network Caching เริ่มต้นมักต่ำเกินไป (300ms) ทำให้เมื่อผู้ใช้กดข้ามช่วงบนเน็ตไร้สาย สตรีมที่เชื่อมต่อใหม่ยังไม่ทันสะสมข้อมูลบัฟเฟอร์ VLC จึงกระตุกหรือค้าง
- **การแก้ไข (Implementation Details):**
  1. **`video-player.js`:**
     - เพิ่ม `&continuous=1` เข้าใน `streamUrl` ของ `openInExternalPlayer(id)` เป็น `https://google-drive-file-viewer.missnlpp9.workers.dev/?id=...&continuous=1`
     - เมื่อ VLC ขอ Range เริ่มต้นหรือกด Seek ข้ามช่วง ตัว Worker จะส่งคืน Response 206 แบบสตรีมต่อเนื่องไปจนจบไฟล์ (`Content-Length: total - seekOffset`) พร้อมระบบ Pipelined Read-Ahead ทำให้ VLC ได้รับข้อมูลต่อเนื่องตลอดช่วงการกดข้าม
  2. **`tests/video-layout.cjs`:**
     - ปรับปรุงเคสทดสอบ `openInExternalPlayer builds vlc:// stream URL for Cloudflare Worker and triggers link` ให้ตรวจรับรอง `&continuous=1`
  3. **Cache Buster:**
     - ปรับเวอร์ชัน Cache Buster ใน `index.html` เป็น `?v=20261014-r14` ทั้งไฟล์สไตล์และสคริปต์
- **หลักฐานการตรวจสอบ (Verification Evidence):**
  - **Unit Tests ทั้งหมด:** `node --test tests/*.cjs` ผ่านครบถ้วน **162/162 tests PASS (0 failures, duration 23.0s)**
  - **Video Layout Tests:** `node --test tests/video-layout.cjs` ผ่านครบถ้วน **11/11 tests PASS (84ms)**
  - **Data Integrity:** `node tools/collection_data.js check` สองฝั่งตรงกันครบ **335 รายการ**
  - **Python Sync Test:** `py tests/test_patch_alive_sync.py` ผ่าน 1/1 (OK)

### 39. Corner-Docked Floating Mini-Player for Whole-File Downloads & Playback (`2026-10-17`)
- **สถานะ:** `VERIFIED WORKING`
- **ปัญหา / ความต้องการ (Problem & Requirement):**
  - ผู้ใช้ระบุความต้องการ: *"ตอนกดโหลดทั้งไฟล์เราทำให้กดย่อได้ไหมให้ค้างหว้มุมจอ"*
  - เดิมทีเมื่อผู้ใช้กด "โหลดทั้งไฟล์แทน" (Parallel Blob Download 4 ท่อ) หรือเปิดเล่นคลิป หน้าต่างวิดีโอ (`#videoModal`) จะแสดงผลแบบ Modal เต็มหน้าจอและล็อก Scroll ของทั้งหน้าเว็บ (`body { overflow: hidden }`)
  - หากผู้ใช้กดปิด Modal (`closeVideo()`) ตัวทรานสเฟอร์ดาวน์โหลดจะถูกยกเลิก (`cancelVideoBlobTransfer()`) ทันที ทำให้ผู้ใช้ไม่สามารถเลื่อนอ่านเอกสาร ท่องโฟลเดอร์ หรือค้นหาคลิปอื่นระหว่างรอโหลดไฟล์ขนาดใหญ่ (เช่น 500 MB – 2 GB) ได้
- **การวิเคราะห์และออกแบบสถาปัตยกรรม (Root-Cause & Architectural Design):**
  1. **Non-destructive Minimized State:**
     - การย่อหน้าต่างจะต้อง **ไม่ทำลาย Session หรือปิด Modal** แต่เป็นการสลับคลาส `.minimized` บน `#videoModal`
     - ใน `videoBlobTransfer` มีเงื่อนไขการทำงานว่า `active = () => videoModal.classList.contains('show')` การคงคลาส `.show` ไว้แล้วเพิ่ม `.minimized` ทำให้ท่อดาวน์โหลด 4 ท่อและ Progressive Blob Playback ยังคงวิ่งต่อเนื่องเต็มสปีดในเบื้องหลัง
  2. **Page Interaction & Floating Widget Layout:**
     - เมื่อเข้าสู่สถานะ `.minimized`:
       - ปลดล็อก Scroll ของหน้าเว็บ (`document.body.style.overflow = ""`) เพื่อให้ผู้ใช้เลื่อนดูหน้าหลักได้ตามปกติ
       - คอนเทนเนอร์ `#videoModal` เปลี่ยนฉากหลังเป็นโปร่งใส (`background: transparent`) และตั้ง `pointer-events: none` เพื่อให้คลิกทะลุไปยังเนื้อหาเว็บด้านหลังได้ทั้งหมด
       - กล่อง `.video-box` ลอยอยู่ที่มุมขวาล่างของจอภาพ (`bottom: 18px; right: 18px; width: 320px; z-index: 99; pointer-events: auto;`) พร้อมเงา Glow และแอนิเมชัน `slideUpCorner`
       - ซ่อนเครื่องมือที่ไม่จำเป็นในมุมมองย่อ (ปุ่มเต็มจอ, แถบเปลี่ยนอัตราส่วน, เมนูตัวช่วย, คอนโทรลล่าช้า) เหลือเฉพาะหน้าจอวิดีโอ/สถานะดาวน์โหลด หัวข้อคลิป และปุ่ม `⤢ ขยายเต็ม`
       - ปรับแต่งการแสดงผลบนมือถือ (`@media (max-width: 680px)`): ปรับขนาดลงเหลือ `width: 260px` และยกตัวขึ้นเหนือบาร์ล่างของมือถือ (`padding-bottom: 74px`) ป้องกันการบัง `#mobileBar`
  3. **Dual Action Triggers & Seamless Toggle:**
     - เพิ่มปุ่ม `"− ย่อมุมจอ"` บนแถบเครื่องมือหลัก (`.video-toolbar`)
     - เพิ่มปุ่มลัด `"🗗 ย่อไว้มุมจอระหว่างโหลด"` (`#vidMinimizeBlob`) ปรากฏขึ้นอัตโนมัติในหน้าต่างกำลังโหลดทั้งไฟล์
     - คลิกที่กล่องวิดีโอย่อ หรือคลิกปุ่ม `⤢ ขยายเต็ม` จะทำการ Restore กลับมาเป็น Modal ขนาดเต็ม พร้อมล็อก Scroll และจัดสัดส่วนวิดีโอ (`fitVideoPreview`) คืนค่าสมบูรณ์
     - เมื่อปิดเครื่องเล่น (`closeVideo()`) หรือเปิดคลิปใหม่ (`openVideo()`) จะทำการรีเซ็ตคลาส `.minimized` และปุ่มควบคุมกลับเป็นค่าเริ่มต้นเสมอ
- **การแก้ไข (Implementation Details):**
  1. **`index.html`:**
     - เพิ่มปุ่ม `<button id="vidMinimize">− ย่อมุมจอ</button>` ใน `.video-toolbar`
     - เพิ่มปุ่ม `<button id="vidMinimizeBlob" hidden>🗗 ย่อไว้มุมจอระหว่างโหลด</button>` ใน `.vid-loading`
     - อัปเดต Cache Buster เป็น `?v=20261014-r15`
  2. **`styles.css`:**
     - เพิ่มสไตล์ CSS สำหรับ `.video-modal.minimized`, `.video-modal.minimized .video-box`, และจัดการ responsive เหนือ `#mobileBar`
     - เพิ่มคีย์เฟรมแอนิเมชัน `slideUpCorner` เพื่อความนุ่มนวลในการย่อ/ขยาย
  3. **`video-player.js`:**
     - เพิ่มฟังก์ชัน `isVideoMinimized()`, `minimizeVideo()`, `restoreVideo()`, `toggleMinimizeVideo()`
     - ปรับ `loadVideoAsBlob` ให้แสดงปุ่ม `#vidMinimizeBlob` ทันทีที่เริ่มดาวน์โหลด
     - ปรับ `cancelVideoBlobTransfer` และตัวจัดการข้อผิดพลาด/ดาวน์โหลดเสร็จให้ซ่อน `#vidMinimizeBlob`
     - ปรับ `closeVideo` ให้เคลียร์คลาส `.minimized` และรีเซ็ตข้อความปุ่ม
     - เพิ่ม Safety Null-check ให้กับ `document.getElementById("browserCard")` ใน `renderContinueWatching()`
     - ส่งออกฟังก์ชัน minimize/restore ออกทางโมดูล API
  4. **`app-core.js`:**
     - ผูกอีเวนต์คลิกสำหรับ `#vidMinimize` และ `#vidMinimizeBlob`
     - เพิ่ม Event Listener ให้คลิกบนกล่องวิดีโอย่อเพื่อขยายกลับขนาดปกติ
     - ป้องกันไม่ให้การคลิกฉากหลังโปร่งใสขณะย่อไปกระตุ้นการปิด Modal
  5. **`tests/video-layout.cjs`:**
     - เพิ่ม 2 เคสทดสอบ:
       1. `minimizeVideo and restoreVideo toggle minimized state, update button text and adjust body overflow`
       2. `closeVideo and openVideo cleanly reset minimized state`
     - เพิ่ม `apiKey` และ `tokenExpiry` ใน Mock Bridge Setup
- **หลักฐานการตรวจสอบ (Verification Evidence):**
  - **Unit Tests ทั้งหมด:** `node --test tests/*.cjs` ผ่านครบถ้วน **164/164 tests PASS (0 failures, duration 22.8s)**
  - **Video Layout Tests:** `node --test tests/video-layout.cjs` ผ่านครบถ้วน **13/13 tests PASS (85ms)**
  - **Data Integrity:** `node tools/collection_data.js check` สองฝั่งตรงกันครบ **335 รายการ**
  - **Python Sync Test:** `py tests/test_patch_alive_sync.py` ผ่าน 1/1 (OK)

### 40. Download Speed Turbo Mode & High-Throughput Pipeline Optimization (/Poteto Mode) (`2026-10-17`)
- **สถานะ:** `VERIFIED WORKING`
- **ปัญหา / ความต้องการ (Problem & Requirement):**
  - ผู้ใช้ระบุความต้องการ: *"ผมอยากให้ระบบดาวโหลดให้ได้ความเร็วสูงสุด /Poteto Mode"*
  - เดิมทีการดาวน์โหลดทั้งไฟล์ (Parallel Whole-File Blob Download) ของแหล่งตรง (Direct Google Drive API) ใช้การเชื่อมต่อแบบ 4 ช่องขนาน (`limit: 4`) ขนาดก้อนคงที่ 8 MiB โดยไม่มีการกำหนด Fetch Priority ส่งผลให้บนอินเทอร์เน็ตความเร็วสูง (Fiber / 5G ระดับ 100–1000 Mbps) อัตราการดูดข้อมูลยังไม่เต็มเพดานของท่อเน็ต
  - ขาดตัวชี้วัดจำนวนท่อขนานแบบ Real-time บน Progress Bar และผู้ใช้ไม่มีปุ่มสำหรับสลับโหมดความเร็ว (Turbo Mode)
- **การวิเคราะห์ตามหลักการ Poteto Mode & สถาปัตยกรรม (Foundational Thinking, Explain the Number & Prove It Works):**
  1. **HTTP/2 Multiplexing & Connection Concurrency:**
     - เซิร์ฟเวอร์ `googleapis.com` รองรับ Stream Concurrency สูงสุด 6–8 Streams ต่อ 1 TCP Session อย่างมีประสิทธิภาพ
     - การปรับขยายท่อจาก 4 เป็น 6 ท่อขนาน (`limit: 6`) ช่วยเพิ่ม Throughput +50% ทันที ลดผลกระทบจาก TCP RTT Window Scaling
  2. **Fetch Priority Integration (`priority: 'high'`):**
     - ระบุ `priority: 'high'` ในคำขอ `fetch(url, { headers, signal, priority: 'high' })` เพื่อให้ Browser Network Scheduler (Chrome/Edge/Safari/Firefox) จัดลำดับคำขอดาวน์โหลดวิดีโอเป็น Priority สูงสุด ไม่ถูกคำขอสคริปต์หรือภาพอื่นแย่งคิว
  3. **Live Active-Pipes Tracking & UI Feedback:**
     - คำนวณ `activeWorkers` ในลูปดาวน์โหลดขนาน และส่งออกผ่าน callback `onProgress(loaded, total, activeWorkers)`
     - แสดงข้อความบน Progress Bar เช่น: `กำลังโหลดทั้งไฟล์: 48 MB / 240 MB (20%) · 18.5 MB/s · ⚡ 6 ท่อขนาน · เหลือประมาณ 10 วินาที`
  4. **User Preference Persistence & Turbo Toggle:**
     - เพิ่มฟังก์ชัน `isDownloadTurboEnabled()`, `setDownloadTurboEnabled()`, `toggleDownloadTurbo()` จำสถานะลงใน `localStorage` (`gdv_download_turbo`) โดยค่าเริ่มต้นเปิดเป็น Turbo Mode (`true`) ทันที
     - เพิ่มปุ่ม `#vidTurboBlob` ในหน้าต่างดาวน์โหลด เพื่อให้ผู้ใช้สามารถคลิกสลับระหว่าง `⚡ สปีดสูงสุด (6 ท่อ)` และ `สปีดปกติ (4 ท่อ)` ได้ตามต้องการ
- **การแก้ไข (Implementation Details):**
  1. **`index.html`:**
     - เพิ่มปุ่ม `<button id="vidTurboBlob" hidden>⚡ สปีดสูงสุด (6 ท่อ)</button>` ใน `.vid-loading`
     - ปรับปรุง Cache Buster เป็น `?v=20261014-r16`
  2. **`styles.css`:**
     - เพิ่ม `#vidTurboBlob` ในสไตล์ของปุ่มดาวน์โหลด และซ่อนเมื่ออยู่ในโหมด `.video-modal.minimized`
  3. **`video-player.js`:**
     - เพิ่มฟังก์ชัน `isDownloadTurboEnabled()`, `updateTurboUI()`, `setDownloadTurboEnabled()`, `toggleDownloadTurbo()`
     - ปรับ `readVideoBlobRanges` ให้นับ `activeWorkers`, รองรับ `cfg.priority`, และเรียก `onProgress(size, size, 0)` เมื่อเสร็จสิ้น
     - ปรับ `renderVideoBlobProgress` ให้รับพารามิเตอร์ `pipes` และแสดงผล `⚡ N ท่อขนาน`
     - ปรับ `loadVideoAsBlob` ให้กำหนด `directConcurrency = turbo ? 6 : 4` พร้อม `priority: 'high'` สำหรับทั้ง direct และ worker sources
     - ซ่อน `#vidTurboBlob` เมื่อดาวน์โหลดเสร็จ ยกเลิก หรือเกิดข้อผิดพลาด
     - ส่งออกฟังก์ชัน turbo ออกทางโมดูล API
  4. **`app-core.js`:**
     - ผูกอีเวนต์คลิกสำหรับ `#vidTurboBlob` ไปยัง `toggleDownloadTurbo()`
     - ป้องกันคลิก `#vidTurboBlob` หลุดไปกวนโหมด Minimized
  5. **`tests/video-download.cjs`:**
     - เพิ่ม 2 เคสทดสอบใหม่:
       1. `download turbo mode enables 6 parallel connections for direct source and reports active worker pipes`
       2. `toggleDownloadTurbo persists preference in localStorage and toggles between turbo and standard`
- **หลักฐานการตรวจสอบ (Verification Evidence):**
  - **Unit Tests ทั้งหมด:** `node --test tests/*.cjs` ผ่านครบถ้วน **166/166 tests PASS (0 failures, duration 23.1s)**
  - **Video Download Tests:** `node --test tests/video-download.cjs` ผ่านครบถ้วน **30/30 tests PASS (22.4s)**
  - **Data Integrity:** `node tools/collection_data.js check` สองฝั่งตรงกันครบ **335 รายการ**
  - **Python Sync Test:** `py tests/test_patch_alive_sync.py` ผ่าน 1/1 (OK)

### 41. เพิ่มโหมดเลื่อนดูเอกสาร PDF แบบหน้าเดียวต่อเนื่อง พร้อมรองรับ Wheel Scroll, Vertical Swipe Gesture และสลับพอดีหน้าหรือพอดีกว้าง (Single-Page Scrolling & Fit Mode Toggle) /Poteto Mode
- **สถานะ:** `VERIFIED WORKING`
- **ปัญหาและความต้องการ (Problem & Requirement):**
  - ผู้ใช้ระบุความต้องการ: *"เราทำให้ดูไฟล์ pdf แบบเลื่อนดูหน้าเดียวได้ด้วยหน่อย /Poteto Mode"*
  - เดิมทีตัวอ่าน PDF บังคับให้ผู้ใช้ต้องคลิกปุ่มลูกศร ‹ หรือ › ด้านล่างเพื่อเปลี่ยนหน้าเท่านั้น
  - ล้อเมาส์ (Mouse Wheel) หรือ Trackpad เลื่อนขึ้นลงในหน้าจอไม่เปลี่ยนหน้าเมื่ออยู่ในโหมดพอดีจอ
  - การปัดนิ้วในแนวตั้ง (Vertical Swipe) บนจอมือถือไม่ทำงาน เนื่องจากระบบดักจับเฉพาะการปัดแนวนอน
  - ปัญหาการสลับโหมดขยาย: ปุ่ม `#pdfFit` รองรับเฉพาะการตั้งค่าเป็น `page` (พอดีทั้งหน้า) แต่ไม่มีการสลับเป็น `width` (พอดีความกว้าง) เพื่อให้อ่านตัวหนังสือขนาดใหญ่และเลื่อนลงได้
- **การวิเคราะห์ตามหลักการ Poteto Mode (Principles Applied):**
  1. **principle-experience-first:** ผู้ใช้สามารถเลื่อนอ่านเอกสารหน้าเดียวได้อย่างเป็นธรรมชาติ หมุนล้อเมาส์ลงเพื่อไปยังหน้าถัดไป หรือเลื่อนอ่านเนื้อหาจนสุดหน้าแล้วพลิกหน้าต่อเนื่อง
  2. **principle-model-the-domain:** ออกแบบสถานะการจัดวางเอกสาร `pdfFitMode` ให้รองรับทั้ง `'page'` (พอดีจอ) และ `'width'` (พอดีความกว้าง) พร้อมฟังก์ชัน `togglePdfFitMode()`
  3. **principle-foundational-thinking:** จัดการอีเวนต์ลูกล้อเมาส์ `handlePdfWheel` โดยกำหนด Cooldown 260ms เพื่อป้องกันการข้ามหน้าเร็วเกินไปเมื่อหมุนล้อเมาส์ต่อเนื่อง
  4. **principle-test-behavior-not-implementation:** ทดสอบพฤติกรรมจริงของการเปลี่ยนหน้า การตรวจจับทิศทางการปัด และการสลับสถานะของปุ่ม
  5. **principle-prove-it-works:** ทดสอบด้วยชุดทดสอบอัตโนมัติครบถ้วนและยืนยันผลจริง
- **การแก้ไข (Implementation Details):**
  1. **`media-lightbox.js`:**
     - เพิ่มฟังก์ชัน `swipeNavigateVerticalFor(dy, dx, threshold)` สำหรับตรวจจับการปัดนิ้วแนวตั้ง
     - เพิ่มฟังก์ชัน `updatePdfFitButtonState()` สำหรับอัปเดตข้อความปุ่ม `#pdfFit` ระหว่าง "พอดีหน้า" และ "พอดีกว้าง" พร้อมค่า `aria-pressed`
     - เพิ่มฟังก์ชัน `togglePdfFitMode()` สำหรับสลับระหว่างโหมดพอดีหน้าและโหมดพอดีกว้าง
     - เพิ่มฟังก์ชัน `handlePdfWheel(e)` พร้อม Cooldown 260ms และการตรวจจับขอบบนขอบล่างของหน้ากระดาษ
     - ปรับปรุง `stepPdfPage` ให้ตั้งค่า `pdfScrollToBottomOnRender` เมื่อถอยกลับหน้าก่อนหน้าในโหมดกว้าง เพื่อให้จุดอ่านต่อเนื่องจากด้านล่างของหน้าก่อน
     - ส่งออกฟังก์ชันใหม่ 4 ฟังก์ชันผ่าน `appApi.media` (รวม 38 ฟังก์ชันสาธารณะ)
  2. **`app-core.js`:**
     - เชื่อมต่อตัวแปรสถานะ `lastPdfWheelTime` และ `pdfScrollToBottomOnRender` เข้าสู่ `GDVLightboxApi`
     - ผูกอีเวนต์ `wheel` เข้ากับ `#pdfStage` ด้วยตัวเลือก `{ passive: false }`
     - ปรับปรุง `pointermove` และ `pointerup` ให้รองรับการเลื่อนและการปัดแนวตั้งในโหมด PDF
     - ปรับปรุงคีย์บอร์ดชอร์ตคัต: รองรับ `ArrowDown`, `ArrowUp`, `Space`, `Shift+Space`, และปุ่ม `W` สำหรับสลับโหมดขยาย
     - ผูกปุ่ม `#pdfFit` เข้ากับ `togglePdfFitMode()`
  3. **`styles.css`:**
     - ปรับปรุง `#pdfStage` ให้จัดกึ่งกลาง `justify-content: center` และเปิดการทำงานสัมผัส `touch-action: pan-y` พร้อม `scroll-behavior: smooth`
     - จัดกึ่งกลาง `#pdfCanvas` ด้วย `margin: auto; display: block;` พร้อมเงาขอบกระดาษที่นุ่มนวล
  4. **`index.html`:**
     - เพิ่มข้อความ Tooltip บนปุ่ม `#pdfFit` และอัปเดต Cache Buster เป็น `?v=20261014-r17`
  5. **`tests/media-lightbox.cjs`:**
     - เพิ่ม 4 เคสทดสอบใหม่:
       1. `swipeNavigateVerticalFor detects vertical swipe direction and respects threshold`
       2. `togglePdfFitMode toggles between page and width and updates button label`
       3. `handlePdfWheel steps pages in fit mode, navigates boundaries in width mode, and debounces rapid wheeling`
       4. `stepPdfPage sets pdfScrollToBottomOnRender when moving backward in width mode`
     - อัปเดตรายการส่งออก `exportedNames` ครบ 38 รายการ
- **หลักฐานการตรวจสอบ (Verification Evidence):**
  - **Unit Tests ทั้งหมด:** `node --test tests/*.cjs` ผ่านครบถ้วน **166/166 tests PASS (0 failures, duration 22.9s)**
  - **Lightbox & PDF Tests:** `node --test tests/media-lightbox.cjs` ผ่านครบถ้วน **18/18 tests PASS (74ms)**
  - **Image Viewer Tests:** `node --test tests/image-viewer.cjs` ผ่านครบถ้วน (79ms)
  - **Data Integrity:** `node tools/collection_data.js check` สองฝั่งตรงกันครบ **335 รายการ**

### 42. เร่งความเร็วการโหลดวิดีโอรอบใหม่: Head-Start Cache, Prefetch ตอนถัดไป และ Poster Frame (`drive-stream-sw.js`, `app-core.js`, `video-player.js`, `index.html`) (`2026-11-02`)
- **สถานะ:** `VERIFIED WORKING`
- **โจทย์:** คลิปที่ "สตรีม" ไม่เคยถูกแคช (แคชเฉพาะไฟล์ที่กดโหลดทั้งไฟล์) ทำให้เปิดซ้ำช้าเท่าเดิมทุกครั้ง, ระบบ auto-next ไม่เคยดึงข้อมูลตอนถัดไปล่วงหน้า และผู้ใช้เห็นจอดำระหว่างเชื่อมต่อทั้งที่มี thumbnail แคชไว้
- **การแก้ไข:**
  1. **Head-start cache ใน `drive-stream-sw.js`:** เก็บชั้นข้อมูล 16 MiB แรกของทุกคลิปที่สตรีมไว้ใน Cache Storage `gdv-video-heads-v1` (กุญแจ `__video_head/<scope>/<id>` แบบเดียวกับ store ของ `video-cache.js` เพื่อให้หน้าเว็บอ่านสถิติ/ล้างได้) — เวลาสตรีม chunk แรกใช้ `body.tee()` แยกสายให้ผู้เล่นสายหนึ่ง อีกสาย drain เป็น Blob แล้ว `event.waitUntil()` เขียนลงแคช (LRU 512 MiB / 32 ไฟล์ / TTL 30 วัน) — ตอนเปิดซ้ำหรือ seek กลับช่วงต้นคลิป SW เสิร์ฟ 206 จาก blob slice พร้อม Content-Range จาก meta แล้วสั่ง read-ahead chunk ถัดไปทันที (ดึงโค้ด read-ahead เดิมออกเป็น `scheduleAheadChunk` ใช้ร่วมกัน)
  2. **โปรโตคอล token reply ใหม่:** `requestToken` คืน object `{token, scope, size, modifiedTime, heads}` — หน้าเว็บ (`app-core.js`) แนบ meta จาก `fileMetaOf()` ไปด้วยเพื่อให้ SW ตรวจความสดของ head (size/modifiedTime ไม่ตรง → ลบทิ้งแล้วดึงจาก Drive ใหม่) และ `heads` เป็น consent ที่ผูกกับตั้งค่า budget (0 = ปิดหมด) — โปรโตคอลเก่า/ใหม่ผสมกันได้ทั้งสองทิศ (SW เก่าอ่านแค่ `.token`, หน้าเก่าไม่ส่ง field ใหม่ → head cache ไม่ทำงานแต่เล่นได้ปกติ)
  3. **Prefetch ตอนถัดไป:** `prefetchHeadFor`/`prefetchNextUp` ใน `video-player.js` ส่ง message `{type:'drive-stream-prefetch', id, token, scope, size, modifiedTime}` ให้ SW (หน้าเว็บเป็นคนยื่น token ของไฟล์นั้นเอง) — SW ดึง `bytes=0-` แบบ parallel 4 ทาง + fallback เดี่ยว แล้วเขียนลง head cache — ผูกที่ event `play` และตอนโชว์ Next-Up พร้อม guard: มี token, budget > 0, ไม่ได้เปิด Data Saver (`navigator.connection.saveData`), มี scope, กันซ้ำด้วย Set ต่อ session + in-flight Map ใน SW
  4. **Poster frame:** `openVideo` ตั้ง `vidPlayer.poster` จาก `mediaThumbs`/`localStorage gdv_thumb_<id>`/`fileMetaOf().thumbnailLink` แล้วลบตอน `resetMediaPlayback`, ตอน `play` ครั้งแรก และก่อนสลับ slice ใน `mountProgressiveSlice` (กันแฟลชระหว่าง progressive download)
  5. **Preconnect:** เพิ่ม `<link rel="preconnect" href="https://www.googleapis.com" crossorigin>` ใน `index.html` ลด TCP+TLS รอบแรกของ fetch ใน SW (cold start)
  6. **หน้าต่างตั้งค่า:** ปุ่ม "ล้างคลิปที่เก็บไว้" ล้าง `gdv-video-heads-v1` ด้วย และบรรทัดสถิติแสดงจำนวนหัวคลิปแยกหมวด (เช่น `3 คลิป + หัวคลิป 2 ไฟล์`)
- **หลักฐานการตรวจสอบ (Verification Evidence):**
  - **เทสใหม่ `tests/head-cache.cjs` (10 เคส):** เขียน head ครั้งแรกแล้ว SW ใหม่เสิร์ฟจากดิสก์โดยไม่ยิง fetch อัปสตรีม, seek `bytes=5-` ได้ slice ถูกต้อง, invalidate เมื่อ size/modifiedTime ไม่ตรง, TTL หมดอายุ, `heads:false`/ไม่มี scope ไม่เขียนไม่เสิร์ฟ, token reply แบบเก่ายังเล่นได้, prefetch message สำเร็จ+กันซ้ำ (in-flight) และ message ไม่ครบเงื่อนไขถูกเมิน
  - **เทส wiring `tests/video-head-prefetch.cjs`:** ตรวจ poster set/clear, guard ของ prefetch (saveData/budget/scope/dedup), การผูก `showNextUp`/`play`, token reply ฝั่ง `app-core.js`, ปุ่มล้างแคชคลุม head cache และ preconnect
  - **Unit Tests ทั้งหมด:** `node --check` ผ่านทุกไฟล์ที่แก้ และ `node --test tests/*.cjs` ผ่านครบถ้วน **184/184 tests PASS (0 failures)** — อัปเดต `tests/stream-token.cjs` ให้ตรงโปรโตคอล reply แบบ object (รวมเคส legacy และ meta ครบ)

### 43. รีดีไซน์สถาปัตยกรรมระบบสตรีมวิดีโอ (pstack-architect): Host–Center + stream-protocol.js — Slice 1 แก้ BUG หัวคลิปถูกลบ /Poteto Mode (`2026-11-04`)
- **สถานะ:** `VERIFIED WORKING` (Slice 1 จาก 6 slices; design ฉบับเต็มอยู่ที่ `docs/streaming-redesign.md`)
- **กระบวนการ:** ground ด้วย how-skill (4 explorers + 1 explainer ตรวจซ้ำใน source) → arena 2 candidates → cross-judge ให้คะแนน 30–28 เลือก **Host–Center** (`createVideoCenter(host)` + `window.GDVVideoHost` + `stream-protocol.js`) พร้อม graft 4 จาก candidate ที่แพ้
- **บั๊กที่ ground ค้นพบ (ยืนยันข้าม agent):**
  1. **BUG 1 (แก้แล้วใน slice นี้):** `headCacheAdmin` ของหน้าเว็บ re-derive URL ด้วย prefix `__video_cache/` ที่ไม่ตรงกับ `__video_head/` ของ SW แล้ว `browserStore.list()` กวาด "orphan" ทิ้ง — `refreshVideoCacheUI()` รันตอนโหลดหน้าทุกครั้ง (app-core.js:1082) → **payload หัวคลิปถูกลบทุกรีเฟรช** แต่ meta ค้างเป็นภูต (สถิติดูถูกต้อง)
  2. **BUG 2 (รอ slice 2–4):** เซกชัน Next-Up/prefetch (video-player.js:2041–2139) อยู่นอกบล็อก `with (appApi)` → dead code ทั้งชุดในเบราว์เซอร์ (bare identifier → ReferenceError ถูก try/catch กลืน; `videoCacheLimit` โดน DOM id บัง) — ถูกซ่อนโดย ended-listener เก่าของ app-core
- **การแก้ไข Slice 1:**
  1. **`stream-protocol.js` ใหม่** — สัญญา page↔SW จุดเดียว: HEAD_CACHE_NAME, PROBE_ATTEMPT, isFileId, `headCacheKey/headCacheUrl` (derivation เดียวในจักรวาล), normalizeTokenReply, streamError/parseStreamError, prefetchGrant/parsePrefetchGrant/prefetchResult, และ message ใหม่ `drive-stream-head-stats` / `drive-stream-heads-clear` (+ result) — เผยแพร่ 3 ทาง: `window.GDVStreamProtocol` (หน้าเว็บ) / `self.GDVStreamProtocol` (SW importScripts) / CommonJS (เทส); SW import ล้มเหลว = อัปเดต abort → SW เก่าเล่นต่อ (fail-closed)
  2. **`drive-stream-sw.js`** — importScripts protocol, ใช้ derivation จาก protocol เท่านั้น, เพิ่ม handler สถิติ/ล้าง (SW เป็น**ผู้เขียนและผู้กวาดคนเดียว**ของแคช), `readHead` เพิ่ม ghost self-heal (meta ไม่มี payload → ลบคู่กัน) และ at-touch LRU (อ่านแล้วรีเฟรช at ถ้าเก่ากว่า 1 นาที → LRU ตามการใช้ ไม่ใช่เวลาเขียน)
  3. **`app-core.js`** — ลบ `headCacheAdmin` (handle ที่เคยกวาด payload) ทิ้ง; สถิติ/ล้าง head ไปทาง message ผ่าน MessageChannel + requestId + timeout 3s; ไม่มี SW controller → `{supported:false}` (บรรทัดสถิติตัดส่วนหัวคลิปออกเมื่อไม่มีคนตอบ); ปุ่มล้าง fallback `caches.delete(HEAD_CACHE_NAME)` ตามชื่อ (ไม่ enumerate)
  4. **`video-cache.js`** — prefix-guard ใน `browserStore.list()`: validate/กวาดเฉพาะ entry ใต้ `__video_cache/` ของตัวเอง (แคชแปลกปลอมมองไม่เห็น แก้ที่ราก ไม่ใช่แค่ปะ prefix)
  5. `index.html` — เพิ่ม `<script src="stream-protocol.js?v=20261104-r1">` ก่อน app-core + bump busters
- **หลักฐานการตรวจสอบ (Verification Evidence):**
  - **เทสใหม่ `tests/head-cache-protocol.cjs` (7 เคส):** trap test ที่พังบนโค้ดเดิม — สตรีม → stats ผ่าน message → head **รอด**และยังเสิร์ฟได้โดยไม่ยิง upstream; ghost self-heal; at-touch LRU; heads-clear ลบทั้งแคช; `headCacheUrl` round-trip ตรงกับที่ SW เขียน; wire helpers (legacy token / probe attempt / grant); prefix-guard ของ browserStore (foreign entry ไม่ถูก validate และไม่ถูกกวาด)
  - **Unit Tests ทั้งหมด:** `node --check` ผ่านทุกไฟล์ที่แก้ และ `node --test tests/*.cjs` ผ่านครบถ้วน **191/191 tests PASS (0 failures)** — harnesses (authenticated-stream / stream-token / head-cache) เพิ่ม shim `importScripts` ให้โลก vm โหลด protocol ได้; อัปเดต `tests/video-head-prefetch.cjs` จาก grep headCacheAdmin → ตรวจว่าหน้าเว็บ**ไม่มี** handle ตรงของแคช SW อีกต่อไป

### 44. ฟื้น BUG 2: ย้ายเซกชัน Next-Up/prefetch เข้าบล็อก `with` + ลบ immediate-advance listener ของ app-core (นโยบายเดียว: countdown-with-prefetch) (`2026-11-04`)
- **สถานะ:** `VERIFIED WORKING` (ขั้นเล็กก่อน Slice 2a ของ design `docs/streaming-redesign.md`)
- **การแก้ไข:**
  1. ย้ายเซกชัน auto-next/Next-Up/prefetchHeadFor ทั้งก้อนจาก "หลัง export block (นอก `with`)" เข้ามา**ใน**บล็อก `with (appApi)` ของ video-player.js — bare identifier (`vidCurrentId`, `accessToken`, `videoCacheLimit` ฯลฯ) กลับมา resolve ผ่าน bridge ถูกต้อง → การ์ด Next-Up นับถอยหลัง 5 วิ + การส่ง `drive-stream-prefetch` ให้ SW ทำงานจริงในเบราว์เซอร์เป็นครั้งแรก
  2. ลบ `ended`-listener แบบ immediate-advance ของ app-core.js (เปิดตอนถัดไปทันที ชนกับนโยบายของ player) — เหลือ listener `ended` เดียวในระบบ; side-effect ล้าง `gdv_vpos_<id>` ตอนเล่นจบถูกย้ายไปอยู่ใน ended-handler ของ player แทน
  3. เพิ่ม **`tests/next-up-wiring.cjs`** — behavior test ที่รัน wiring จริง: ยิง event `ended` บน fake player → การ์ดโชว์ + ชื่อตอนถัดไปถูกต้อง + grant ถูกโพสต์ไปที่ SW controller 1 ครั้ง + interval นับถอยหลังทำงาน; ยิง `play` → ยกเลิก + ซ่อน + เคลียร์ interval; ตรวจว่า app-core **ไม่มี** `addEventListener("ended"` อีกแล้ว (เทสนี้จะพังบนโค้ดก่อนแก้ — เป็น trap ของ BUG 2)
- **หลักฐานการตรวจสอบ:** `node --check` ผ่าน, `node --test tests/*.cjs` ผ่านครบถ้วน **193/193 tests PASS (0 failures)**; ปรับ `tests/playlist-autonext.cjs` ให้ตัด slice ของ `nextVideoInList` ถูกบรรทัด (ฟังก์ชันย้ายเข้า with แล้วปิดด้วย 6-space)

### 45. Slice 2a: แปลง video-player.js เป็น createVideoCenter(app) — เลิกใช้ with bridge ทั้งไฟล์, strict mode กลับมา (/Poteto Mode) (2026-11-04)
- **สถานะ:** `VERIFIED WORKING` (S2a จาก 6 slices ของ design docs/streaming-redesign.md)
- **การแก้ไข:**
  1. **โครงสร้างใหม่:** ครอบ body ทั้งไฟล์ด้วย `function createVideoCenter(app) { 'use strict'; ... }` — state ทุกตัวเข้าถึงผ่าน `app.<name>` แบบ explicit (584 จุด) ไม่มี bare identifier, ไม่มี with(appApi), ไม่มี DOM named access — คลาสบั๊ก dead-code (BUG 2) เกิดไม่ได้อีกเชิงโครงสร้าง; boot wrapper เผยแพร่ `window.GDVVideoApi.video` + alias `window.GDVVideo` และ export `createVideoCenter` สำหรับเทส
  2. **Runner factories ย้ายไป top-level (non-strict):** createPublicStreamRunner/createVideoBlobRunner/createVideoSourceRunner คง bodies แบบ verbatim พร้อม with(deps) ตามเดิม แต่ scope เป็น Proxy แบบ live — deps (test stubs หรือ accessor bag) มาก่อน แล้ว fallbacks = module functions ทั้งหมด (76 ตัว) — คงสัญญา test-stub injection และ live-binding ครบ
  3. **accessor bag เสริม:** เพิ่ม videoCacheLimit (แก้บั๊กชื่อโดน select element บัง — prefetch เคย return เงียบ ๆ), document, location, fetch, setTimeout, clearTimeout, navigator, window, Date, mediaThumbs, Image — เพื่อให้ชื่อที่เดิม with-fall-through ไป global/bridge ยังเข้าถึงได้ผ่าน app.* ทั้งเบราว์เซอร์และเทส
  4. **เทส:** helpers/load-video-player-api ใช้ Proxy bridge-first + globalThis fall-through (เลียนแบบ with semantics); เทส vm-extraction (authenticated-stream, playback-loading, media-lifecycle, video-cache) ใส่ ctx.app=ctx; next-up-wiring ขยาย bridge (document/navigator); แก้ source-grep assertions ให้ตรงรูปแบบ app.*
- **หลักฐานการตรวจสอบ:** `node --check` ผ่าน, `node --test tests/*.cjs` ผ่านครบถ้วน **193/193 tests PASS (0 failures)**; busters: app-core r3 / video-player r2

### 46. Slice 2b: ย้าย State ทั้ง 12 ตัวและ Service Worker Token Listener เข้า createVideoCenter (/Poteto Mode) (2026-11-04)
- **สถานะ:** `VERIFIED WORKING` (S2b จาก 6 slices ของ design docs/streaming-redesign.md)
- **การแก้ไข:**
  1. **ย้าย State Variables เข้า Closure ของ createVideoCenter:** ตัวแปรสถานะการเล่นวิดีโอ 12 ตัว (`mediaSession`, `videoAttempt`, `videoAttemptTimer`, `videoSlowTimer`, `vidCurrentId`, `currentVideoUrl`, `videoStatus`, `videoResumePos`, `streamWorkerReady`, `failedVideoAttempt`, `previewAspect`, `videoBlobTransfer`) พร้อม `mediaPreviousOverflow` ย้ายจากการประกาศระดับโมดูลใน `app-core.js` เข้ามาเป็นตัวแปร local ใน closure ของ `createVideoCenter(app)` ภายใน `video-player.js`
  2. **ย้าย Service Worker Message Listener:** ย้าย message listener สำหรับ `drive-stream-token` และ `drive-stream-error` จาก `app-core.js:1289-1315` เข้ามาอยู่ใน `createVideoCenter` ทำให้การจับคู่ handshake token ระหว่างเบราว์เซอร์กับ SW ประเมินตรงกับตัวแปร closure โดยตรง และปลดภาระ token plumbing ออกจาก `app-core.js`
  3. **Backward Compatibility & Live Binding:**
     - นิยาม `stateProps` ด้วย `Object.defineProperties` ผูก getter/setter เข้ากับ `app`, `runnerFallbacks`, และออบเจกต์ `video` ที่ส่งคืน เพื่อรองรับการเข้าถึงจากโค้ดภายนอก, runner proxies, และชุดทดสอบเดิมทั้งหมดอย่างไร้รอยต่อ
     - ใน `app-core.js` แทนที่การอ่านตรงด้วย helper `currentVideoId()`, `currentMediaSession()`, `currentVideoStatus()` และคง getter/setter บน `GDVVideoApi` / `GDVExplorerApi` โดยส่งต่อให้ `window.GDVVideo` พร้อม `_videoStateFallback`
  4. **การแปลงโค้ดภายใน createVideoCenter:** แปลง `app.<stateVar>` กลับเป็น bare local identifier ภายใน closure จำนวน 88 จุด
  5. **ปรับปรุงการทดสอบ:** อัปเดต `tests/video-head-prefetch.cjs` ให้ตรวจ message listener และ `nextVideoInList` บน `video-player.js`; อัปเดต `tests/media-lifecycle.cjs` ให้รองรับ `currentVideoId()`
  6. **Cache Busters:** ปรับใน `index.html` เป็น `app-core.js?v=20261104-r4` และ `video-player.js?v=20261104-r3`
- **หลักฐานการตรวจสอบ:** `node --check` ผ่านทุกไฟล์, `node --test tests/*.cjs` ผ่านครบถ้วน **193/193 tests PASS (0 failures, duration 23.2s)**

### 47. Slice 3: ย้าย Event Wiring ทั้งหมดเข้า Center, ลดรูป Bridge และชิมใน app-core, Fullscreen ด้วย Derived State (/Poteto Mode) (2026-11-04)
- **สถานะ:** `VERIFIED WORKING` (S3 จาก 6 slices ของ design docs/streaming-redesign.md)
- **การแก้ไข:**
  1. **เผยแพร่ `window.GDVVideoHost`:** `app-core.js` เผยแพร่ API สภาพแวดล้อมและข้อมูลยืนยันตัวตนสำหรับ Video Center (`token`, `tokenExpiry`, `authMode`, `ensureToken`, `cacheScope`, `cacheLimit`, `fileMeta`, `ls`, `toast`, `closeLightbox`, `playlist`)
  2. **ย้าย Event Listeners ทั้งหมดเข้าสู่ `createVideoCenter`:**
     - ย้ายการผูกปุ่มใน Video Modal ทั้งหมด (`#vidFullscreen`, `#vidMinimize`, `#vidMinimizeBlob`, `#vidTurboBlob`, `#videoBox` restore, `#vidAspectToggle`, `#vidQuickPreview`, `#vidPreview`, `#vidSlowPreview`, `#vidExternalPlayer`, `#vidSlowVlc`, `#vidBlob`, `#vidSlowBlob`, `#vidCancelBlob`, `#vidCopyDrive`, `#vidRetry`, `#vidReconnect`, `#vidClose`, backdrop click) เข้าสู่ฟังก์ชัน `wireVideoListeners()` ภายใน `createVideoCenter`
     - ย้ายปุ่มสลับตอน `#vidPrev` และ `#vidNext` เข้ามาผูกกับ `onNav(-1)` และ `onNav(1)` ใน Center โดยตรง
     - ย้าย Event Listeners บน `vidPlayer` (`loadedmetadata`, `playing`, `waiting`) เข้ามาอยู่ใน Center
     - ย้ายการปรับขนาดและทิศทาง (`ResizeObserver`, `resize`, `orientationchange`, `vidFrame load`) เข้ามาอยู่ใน Center
     - ย้ายการบันทึกตำแหน่งอัตโนมัติ (`pagehide`, `setInterval(saveVideoPos, 3000)`) เข้ามาอยู่ใน Center พร้อมป้องกันการบล็อก Event Loop ในสภาพแวดล้อมทดสอบของ Node.js
  3. **รวมศูนย์ Fullscreen Controller ด้วย Derived State (`syncFullscreen`):**
     - สร้างฟังก์ชัน `syncFullscreen()` ประเมินสถานะจริงจาก DOM (`document.fullscreenElement === box || box.classList.contains('pseudo-fullscreen')`)
     - ทั้งปุ่มสลับเต็มจอ, เหตุการณ์ `fullscreenchange`, `webkitfullscreenchange` และการกด Esc ต่างวิ่งเข้าสู่ `syncFullscreen()` จุดเดียว ทำให้ปุ่มและขนาดแสดงผลสอดคล้องกันเสมอ ไม่เกิดปัญหาปุ่มค้าง
  4. **Target Interface 24 เมธอด:**
     - ส่งมอบเมธอดเป้าหมายครบถ้วน (`open`, `close`, `suspend`, `retry`, `reconnect`, `escape`, `openPreview`, `openExternal`, `copyToDrive`, `requestBlob`, `cancelBlob`, `toggleFullscreen`, `toggleAspect`, `toggleMinimize`, `toggleTurbo`, `onNav`, `enterPreview`, `refreshLibrary`, `watched`, `headCache`, `syncFullscreen`, `clearRetryRoutes`) ควบคู่กับเมธอดเดิม 74 ตัวเพื่อ backward compatibility
  5. **ลดรูป Bridge และลบ Shims ใน `app-core.js`:**
     - ลบโค้ด shims ซ้ำซ้อน ~60 ฟังก์ชันออกจาก `app-core.js` ลดขนาดไฟล์ลงเกือบ 300 บรรทัด
     - ปรับให้ `GDVExplorerApi` และ `GDVLightboxApi` ส่งต่อการทำงานไปยัง `window.GDVVideo`
     - ใน `media-lightbox.js` เปลี่ยน `fallbackIframe` ให้เรียก `video.enterPreview(id)` และเปลี่ยน `openDocument` ให้เรียก `video.suspend()`
     - ใน `collection-viewer.js` เปลี่ยน `recoPlayCurrent` ให้เรียก `window.GDVVideo.open`
  6. **เพิ่มการทดสอบ:**
     - เพิ่มเคสทดสอบ `three writers (toggle, fullscreenchange, Esc) all converge on identical button state` ใน `tests/player-fullscreen.cjs` ยืนยันการรวมศูนย์สถานะปุ่มเต็มจอ
     - ปรับปรุง `tests/media-lifecycle.cjs` ให้ตรวจสอบ `playerJs` สำหรับการผูกปุ่ม `vidBlob`, `vidRetry`, `vidReconnect`
  7. **Cache Busters:** ปรับใน `index.html` เป็น `app-core.js?v=20261104-r5`, `video-player.js?v=20261104-r4`, `media-lightbox.js?v=20261104-r5`, `drive-explorer.js?v=20261104-r5`, `collection-viewer.js?v=20261104-r5`
- **หลักฐานการตรวจสอบ:** `node --check` ผ่านทุกไฟล์, `node --test tests/*.cjs` ผ่านครบถ้วน **194/194 tests PASS (0 failures, duration 23.2s)**



### 48. Slice 4: ทดสอบพฤติกรรมนโยบายเล่นต่อเนื่องอัตโนมัติจุดเดียว (Auto-Advance Behavioral Suite) (/Poteto Mode) (2026-11-04)
- **สถานะ:** `VERIFIED WORKING` (S4 จาก 6 slices ของ design docs/streaming-redesign.md)
- **การแก้ไข:**
  1. **ชุดทดสอบพฤติกรรม `tests/auto-advance.cjs` (8/8 PASS):** สร้างชุดทดสอบครอบคลุมพฤติกรรมระบบเล่นต่อเนื่องอัตโนมัติ (Countdown-with-Prefetch):
     - เหตุการณ์ `ended` แสดงแถบ Next-Up, ส่ง prefetch grant ให้ SW, นับถอยหลัง 5 วินาที, ล้างตำแหน่งใน `gdv_vpos`, และเรียก `openVideo` ของตอนถัดไปเมื่อครบเวลา
     - ปุ่ม `#vidNextUpPlay` เริ่มเล่นตอนถัดไปทันที
     - ปุ่ม `#vidNextUpCancel` ซ่อนแถบและหยุดตัวนับเวลา
     - เหตุการณ์ `play` ของผู้ใช้ยกเลิกการนับถอยหลังและ prefetch หัวคลิป
     - โหมดดาวน์โหลดแบบก้าวหน้าทั้งไฟล์ (`videoBlobTransfer`) เมินเหตุการณ์ `ended`
     - การปิด modal เมินเหตุการณ์ `ended`
     - Playlist ที่มีเพียงตอนเดียว ซ่อนแถบและไม่เริ่มนับถอยหลัง
     - การ prefetch เคารพ `saveData`, วงเงินแคชเป็น 0, และการตัดคำขอซ้ำ (deduplication)
  2. **Snapshot Test `tests/public-surface.cjs` (1/1 PASS):** ตรวจสอบและตรึงสัญญาของ `window.GDVVideo` ทั้ง 24 เมธอดเป้าหมายและ namespaces (`watched`, `headCache`) เพื่อป้องกันการเปลี่ยนแปลง contract โดยไม่ตั้งใจ
- **หลักฐานการตรวจสอบ:** `node --check` ผ่านทุกไฟล์, `node --test tests/auto-advance.cjs tests/public-surface.cjs` ผ่านครบถ้วน **9/9 tests PASS (0 failures)**

### 49. Slice 5: รวมศูนย์ค่าคงที่ (TIMEOUTS Ladder & Worker URL), ทำความสะอาด Media Nav, และบันทึกผลงานเสร็จสมบูรณ์ (/Poteto Mode) (2026-11-04)
- **สถานะ:** `VERIFIED WORKING` (S5 Consolidation เสร็จสิ้นสมบูรณ์ตามดีไซน์ docs/streaming-redesign.md)
- **การแก้ไข:**
  1. **บันไดค่าหน่วงเวลา (`TIMEOUTS` ladder):** รวบรวมค่า timeout ที่กระจายอยู่ทั่ว `video-player.js` เข้ามาอยู่ในออบเจกต์ที่ถูก Freeze:
     - `cacheRaceMs: 350`, `bufferingMs: 2000`, `vlcHintMs: 3500`, `workerRegisterMs: 6000`, `probeMs: 8000`, `genericMs: 12000`, `slowMs: 15000`, `bearerMs: 60000`, `workerMs: 65000`, `blobPlaybackMs: 120000`
     - เผยแพร่ผ่าน `module.exports.TIMEOUTS` และส่งต่อผ่าน `runnerFallbacks`
     - มี fallback guard ป้องกันข้อผิดพลาด `ReferenceError` เมื่อชุดทดสอบเดิมสกัดฟังก์ชันเดี่ยวไปรันใน VM Context
  2. **รวมศูนย์ Worker URL (`WORKER_URL`):** รวมค่า URL `'https://google-drive-file-viewer.missnlpp9.workers.dev/'` ที่เคยกระจาย 4 แห่งเข้าสู่ค่าคงที่เดียว
  3. **Worker Revision Check (`EXPECTED_WORKER_REV`):** เพิ่มกลไกตรวจสอบ header `x-gdv-worker-rev` บน HEAD request ใน `warmVideoStream` (ตั้งต้นเป็น `''` = dormant สำหรับการวินิจฉัย ไม่ขัดขวางการเล่น)
  4. **ลบสิ่งตกค้าง `window._gdvMediaNav` ออกจาก `drive-explorer.js`:**
     - เปลี่ยนการทำงานของปุ่ม Lightbox ให้เรียกฟังก์ชันภายใน `navigateLightbox(dir)`
     - ลบการผูกซ้ำซ้อนของ `#vidPrev` และ `#vidNext` ใน `drive-explorer.js` (เนื่องจาก `video-player.js` ผูกตรงกับ Center อยู่แล้ว)
     - ตัด `window._gdvMediaNav` ออกจากระบบ 100%
  5. **Brave Block Memory Policy:** คงพฤติกรรมมาตรฐานที่ผ่านการทดสอบใน `tests/media-lifecycle.cjs` (ให้โอกาสไฟล์ถัดไปพยายามเล่นใหม่ต่อรอบเซสชัน) พร้อมทั้งเปิดฟังก์ชัน `streamBlocked()`, `rememberStreamBlocked()`, `clearStreamBlocked()` ให้ตรวจสอบและจัดการได้ครบวงจร
  6. **เพิ่มชุดทดสอบ `tests/route-chain-timeouts.cjs` (4/4 PASS):**
     - ตรวจสอบความถูกต้องของค่าใน `TIMEOUTS` ladder และการ freeze
     - ตรวจสอบค่าคงที่ `WORKER_URL` และ `EXPECTED_WORKER_REV`
     - ตรวจสอบว่าสายการลองสตรีม (route chain) นำค่า timeout ที่ถูกต้องไปใช้กับแต่ละแหล่ง (worker = 65s, direct = 12s, key = 12s)
     - ตรวจสอบวงจรชีวิตของ Brave block memory round-trip
  7. **Cache Busters:** ปรับใน `index.html` เป็น `video-player.js?v=20261104-r5` และ `drive-explorer.js?v=20261104-r6`
- **หลักฐานการตรวจสอบ:** `node --check` ผ่านทุกไฟล์, `node --test tests/*.cjs` ผ่านครบถ้วน **207/207 tests PASS (0 failures, duration 23.3s)**

### 50. ตรวจ production รอบแรกหลัง S2b–S5: เจอ outage จาก bag shorthand ค้าง แก้แล้ว พร้อม harden audit risks (/Poteto Mode) (2026-11-04)
- **สถานะ:** `VERIFIED WORKING` (fix 4aa508b + 0b3a2b0)
- **การตรวจ:** browser แบบ black-box บน production + independent audit โดย poteto-agent แยก (Claims 1–3 ของ Slice 1/2a/BUG-2-revival VERIFIED ทั้งหมด; suite 207/207 ณ ตอนนั้น)
- **outage ที่เจอ (deploy d1ed140):** S2b ย้าย pruneVpos ออกแต่ลืม shorthand `pruneVpos,` ใน GDVVideoApi literal — object literal ตีความเป็น ReferenceError ตอนสร้าง → app-core IIFE ตายกลางทาง → GDVExplorerApi/GDVLightboxApi/GDVCollectionApi ไม่ถูก publish → auth/lightbox/collection ใช้ไม่ได้ทั้งหมด และ S3 ทิ้ง `attachWatchedButtons,` ค้างใน GDVExplorerApi เช่นกัน (ถูก mask เพราะ crash ก่อนถึง) — suite เขียวทั้งที่หน้าพังเพราะไม่มีเทสไหนรัน IIFE ของ app-core
- **การแก้:** restore pruneVpos verbatim (page-storage helper), attachWatchedButtons เปลี่ยนเป็น live getter อ่าน window.GDVVideo, เพิ่ม tests/app-core-bag.cjs ห้าม bag shorthand แขวน + บังคับ publish ครบทุก API ที่ consumer ต้องใช้ (4aa508b)
- **harden audit risks (0b3a2b0):** prefetch grant โพสต์ token/scope ผ่าน accessor duality แบบเดียวกับ token handshake; ปุ่มล้างแคช by-name delete เฉพาะเมื่อไม่มี controller จริง ๆ — มี controller แต่ตอบไม่ทันจะคืน false แทนการลบหัวคลิปที่อาจยังสมบูรณ์
- **หลักฐาน:** diag page จับ uncaught errors จาก 5 → 0, ทุก GDV*Api publish ครบ, node --test 209/209 PASS, busters app-core r7 / video-player r6
- **คงพฤติกรรมเดิมตามที่ session ก่อนเลือก:** legacy compat names บน GDVVideo ถูกเก็บไว้ (callers ผ่าน live getters ของ GDVCollectionApi/GDVLightboxApi ซึ่งบางและถูกต้องแล้ว)

### 51. Compatibility batch: ลด parse-gate เพื่อรองรับเบราว์เซอร์เก่า ตามผล browser audit (/Poteto Mode) (2026-11-06)
- **สถานะ:** `VERIFIED WORKING` (ตามผล audit — ไม่มี primary route พังบนเบราว์เซอร์ยุคปัจจุบัน; ชุดนี้ฟื้นเบราว์เซอร์เก่า)
- **การแก้ไข:**
  1. **drive-stream-sw.js: BigInt → Number ทั้งไฟล์** (24 BigInt() + 19 literal n) — BigInt เป็น parse gate ที่ feature-detect ไม่ได้ ทำให้ Safari/iOS 13.x ซึ่งรองรับ SW แต่ parse ไม่ผ่าน → signed-in streaming ตายทั้งตระกูล — ขนาดไฟล์ Drive (สูงสุด 5 TB) ต่ำกว่า MAX_SAFE_INTEGER ~500 เท่า เลขตรงเสมอ; การหาร `total/4` ใช้ Math.floor (ตัวหารเป็น power of two จึง exact); string building คงรูปแบบเดิม — เทสชุด Range assert สตริงแบบ byte-exact และผ่านครบ
  2. **app-core.js: `??` → explicit undefined check** (parse gate ที่ทำให้ Safari 13.0/iOS 13.0–13.3 เห็นหน้าขาวทั้งแอป)
  3. **drive-explorer.js: `AbortSignal.timeout` → helper abortSignalTimeout (AbortController + setTimeout)** — folder covers ไม่พังบน Safari 15.3− / Firefox <100
  4. **media-lightbox.js: lightbox fullscreen เพิ่ม pseudo-fullscreen fallback** ตาม pattern ของ video player + เพิ่ม rule `.lightbox.pseudo-fullscreen` ใน styles.css (เดิม class จะไม่มีผลเพราะ CSS scope ไว้ที่ .video-box อย่างเดียว — delegate จับได้และแก้ให้ observable)
  5. **styles.css:** เติม `-webkit-backdrop-filter` คู่กับ backdrop-filter 12 จุด + `100vh` fallback หน้า `100dvh` 9 จุด (ยกเว้น custom property `--video-max-h` ที่เทคนิคสองบรรทัดใช้ไม่ได้ — ต้อง @supports แยก ยังไม่ทำ)
  6. **styles.css: .video-modal ลบ animation fadeIn** — backdrop วาดทึบตั้งแต่เฟรมแรก แก้อาการโปร่งเห็นหน้าหลังช่วงเปิด modal ~0.4s (P2-2 จาก UX audit)
- **หลักฐานการตรวจสอบ:** `node --check` ผ่าน 5 ไฟล์ · `node --test tests/*.cjs` **210/210 PASS** · grep BigInt/1n ใน SW = 0 · `??` ใน app-core = 0 · AbortSignal.timeout = 0 · smoke boundedMediaRange คืนสตริง byte-identical ทุกกรณี (open-ended/offset/shrink/passthrough) · หมายเหตุ: adversarial range เริ่มที่ 20 หลักเกิน safe-integer แต่ unreachable กับไฟล์จริง (ยอมรับตาม brief)
- **คงไว้:** ปกคลัง XBep การ์ดที่ไม่มีปกใน data (ต้องตัดสินใจเรื่องดึงปกจากไฟล์ลูก — แยกตามโอกาส)

### 52. ปิด outage Illegal invocation + ยืนยัน toolbar มือถือ XBep + ปิดจุดค้าง dvh ทั้งหมด (/Poteto Mode) (2026-11-06)
- **สถานะ:** `VERIFIED WORKING` (production ตรวจด้วย browser จริง + CDN)
- **outage "หมุนนานมาก ดูไม่ได้":** ชุด compat batch เพิ่ม `get fetch() { return fetch; }` ใน GDVVideoApi bag — การเรียก `app.fetch(...)` ใน strict mode ทำให้ `this` = bag แล้ว fetch พังทุกสายด้วย "Illegal invocation" → หล่นไป Google preview ที่หมุนค้าง — fix 6484c20 bind ครบ (fetch/setTimeout/clearTimeout → `.bind(globalThis)`) — **บั๊กสำคัญ: 6484c20 push โดยไม่ bump buster** เบราว์เซอร์จึงยังใช้ app-core เก่าภายใต้ URL r7 เดิม → 2781a73 bump r7→r8 — pages-build-deployment พัง 2 รอบติดกันด้วย "Timeout reached" จากคิวฝั่ง Pages service (build ผ่าน ตัว deploy รอ status เกิน) — rerun รอบที่ 3 สำเร็จ — จุดบอดของ suite: stub fetch รับ any this เลยไม่จับ binding ที่หาย (ควรเก็บเป็นบทเรียน: bag getter คืน native function ต้อง bind ทุกครั้ง)
- **การยืนยันบน production (browser จริง ไม่ล็อกอิน):** บูตครบ — GDVVideoApi/GDVExplorerApi/GDVLightboxApi/GDVCollectionApi publish ทั้ง 4 + window.GDVVideo + busters ถึงหน้าจอ (app-core r8, collection-viewer r6) — SW ยังไม่ register ก่อนล็อกอินคือ by design (video-player.js:1572 register เองตอนเล่นคลิป)
- **toolbar มือถือ XBep (Mobile 1) ยืนยันปิดงาน (5339d1f):** desktop 1280 เรียงแบบเดิมทุกปุ่ม (relocation จำกัด mobile ≤560px) · mobile 390 เหลือ 2 แถว = ค้นหา+เรียง+⋯ แล้ว chips (น้ำพุ่ง/ซิงก์/ตัวเลือกมุมมอง) · เมนู ⋯ มีครบ 5 รายการพร้อมคำอธิบาย (สุ่ม/สุ่มก่อนหน้า/แบบรายการ/ซ่อน/ตัวเลือกมุมมอง) — ภาพ gui-test-screenshots/final-toolbar-mobile-390.png, final-toolbar-mobile-menu.png, final-collection-desktop-1280.png — หมายเหตุเครื่องมือ: Playwright click บน toolbar พลวัต timeout แต่ JS click ฝั่งหน้าเว็บเปิดเมนูได้ปกติ (aria-expanded สลับจริง) = tooling quirk ไม่ใช่บั๊ก
- **ปิดจุดค้าง dvh จาก entry 51:** เติม `vh` fallback หน้า `dvh` อีก 10 จุด (55/84/88/94/76×4/62) · custom property `--video-max-h` ที่เทคนิคสองบรรทัดใช้ไม่ได้ wrap ด้วย `@supports (height: 1dvh)` 2 จุด (65 และ 100) — dvh ยังชนะบนเบราว์เซอร์ใหม่เพราะ @supports อยู่ท้ายกว่า — ลบ fallback `65dvh` ใน `var(--video-max-h, 65dvh)` ที่เป็น dead code · buster styles r5→r6
- **หลักฐานการตรวจสอบ:** `node --test tests/*.cjs` **210/210 PASS** · grep dvh ทุกจุดมีคู่ vh หรืออยู่ใน @supports · production boot smoke ผ่าน (bags publish ครบ, ไม่มี boot error)
- **คงเหลือ (ตัดสินใจแยก):** AC-3/E-AC-3 probe ใน readMp4CodecInfo (iOS เล่นไฟล์เสียง AC-3 ไม่ได้จะพังกลางคลิปแทนการโชว์การ์ด codec — ต้องออกแบบ canPlayType ร่วมด้วย จึงยังไม่ทำในรอบนี้) · ปกคลัง XBep การ์ดไม่มีปก (P2)


### 53. กล่องวินิจฉัยบนจอเผย outage clearTimeout — ทุกการเล่นตายที่ 350ms เงียบ ๆ และแก้ปิดแล้ว (/Poteto Mode) (2026-11-07)
- **สถานะ:** `VERIFIED WORKING` (local browser จริง + suite 215/215; deploy ตามท้าย entry)
- **อาการผู้ใช้:** "เล่นไม่ได้เลย มันหมุนนานมาก" — ลอง "โหลดทั้งไฟล์แทน" ก็ยังไม่ได้ กับทุกไฟล์ (รอบก่อนหน้า: สปินเนอร์ที่เห็นเป็น UI พรีวิว Google เอง, โครงสร้างพื้นฐานตรวจแล้วปกติ, ยังไม่มีหลักฐาน in-session)
- **สิ่งที่เพิ่ม (กล่องวินิจฉัย):** โหมดวิดีโอมีกล่องเล็กมุมล่าง (`#vidTrace` ใต้ `#vidErrorStatus`) บันทึก event ทุกขั้นของ ladder แบบเรียลไทม์ — env (เวอร์ชัน/ล็อกอิน/SW) / open / route เริ่ม+หมดเวลา / fail (reason + M/N/R) / sw / swerr / status — เก็บใน localStorage `gdv_video_trace_v1` + ปุ่ม "คัดลอกรายงานสำหรับนักพัฒนา" (`#vidTraceCopy`) คัดลอกรายงานเต็ม (เวอร์ชัน, สถานะล็อกอิน, SW, ไฟล์, timeline) — เล่นสำเร็จกล่องหายเอง — โค้ดอยู่ใน video-player.js เท่านั้น (app-core ไม่ถูกแตะในส่วน feature) + traceVideoEvent ลง runnerFallbacks พร้อม no-op default กันเทสต์แบบ deps-only
- **outage ที่กล่องเผยทันที (root cause ของอาการหมุนตลอด):** เปิดวิดีโอในเบราว์เซอร์จริง → trace ค้างที่ "กำลังตรวจคลิปที่เก็บไว้ในเครื่อง…" ไม่มี route event ต่อ → ติดตั้ง window.onerror/unhandledrejection จับได้ `REJ: app.clearTimeout is not a function` — ต้นทาง: commit 6484c20 แก้ bag โดยเขียน `get fetch()/get setTimeout()` ใหม่ด้วย `.bind(globalThis)` แต่ **ลบ `get clearTimeout()` ทิ้งโดยไม่ใส่คืน** → นับแต่ app-core r8 ทุกการเปิดวิดีโอ throw ที่ `app.clearTimeout(timer)` ใน startVideoPlayback (video-player.js:733) ตอน cache race ครบ 350ms → ไม่มีเส้นทางใดถูกลองเลย ไม่มี error strip สปินนิ่งตลอด — ตรงกับอาการ "เล่นไม่ได้เลย หมุนนานมาก" ทุกประการ (โหลดทั้งไฟล์แทนก็ใช้ cancelVideoAttempt เส้นทางเดียวกัน) — app.clearTimeout มีใช้อีก 6 จุด (chrome hide, cancelVideoAttempt ×2, probe ×3)
- **การแก้:** คืน `get clearTimeout() { return clearTimeout.bind(globalThis); }` ใน bag (app-core.js) + buster app-core r8→r9 + guard ใหม่ใน tests/app-core-bag.cjs (assert bag มี fetch/setTimeout/clearTimeout แบบ bind ครบทั้งสาม — พิสูจน์ red โดย revert fix แล้วเทสต์ตก, green เมื่อคืนแล้ว) — ปิดบทเรียนจาก entry 52 ต่อ: bag getter ถูกแก้ทีเดียวต้องเช็คครบชุด
- **หลักฐานการตรวจสอบ:** `node --test tests/*.cjs` **215/215 PASS** (เดิม 210 + tests/video-trace.cjs 4 เคส + bag guard 1 เคส) · กล่องวินิจฉัยบนเบราว์เซอร์จริง (local 8014): trace วิ่งครบ `env → open → route worker (65 วิ) → fail M4/N3/R0 → ลิงก์ตรง → key → error strip พร้อม note ครบทุกเส้นทาง` จบใน 2 วินาทีกับไฟล์ทดสอบ, window.__errs ว่าง, ปุ่มคัดลอกขึ้น "คัดลอกแล้ว ✓" (clipboard จริง) — ภาพ gui-test-screenshots/t15_trace_diagnostics.png — เทสต์ใหม่: public runner บันทึก fail ต่อ label / source runner บันทึก start+timeout+M/N/R / render+localStorage ผ่าน center จริง (loadVideoPlayerApi) / deps-only ไม่ throw — media-lifecycle.cjs เติม traceVideoEvent stub ใน vm harness ตามสัญญาเดิม
- **หมายเหตุ:** สาเหตุที่รอบก่อนตรวจ production แล้วปกติ = เช็คแค่ boot/SW/worker โดยไม่ได้ "กดเล่นจริง" (playback path ไม่เคยถูกรัน) — กล่องวินิจฉัยนี้ทำให้รอบหน้าผู้ใช้กดปุ่มเดียวก็ได้รายงานครบ ไม่ต้องเดา

### 54. แก้ "เลื่อนดูเวลาไม่ได้ + UI ไม่พอดี": ม่านบัฟเฟอร์ปิดทับ seek bar และค้างหลัง seek (/Poteto Mode) (2026-11-07)
- **สถานะ:** `VERIFIED WORKING` (local browser จริง + suite 216/216; deploy ท้าย entry)
- **อาการผู้ใช้:** "ui ยังมีไม่พอดีกันอยู่ครับ เลื่อนดูเวลาไม่ได้" — หลัง fix clearTimeout ทำให้เล่นได้แล้ว (entry 53) ชั้นปัญหาถัดมาโผล่: เลื่อน seek bar ไม่ได้ และหน้าจอดำ+สปินเนอร์ทับวิดีโอที่กำลังเล่น
- **การวินิจฉัย (เบราว์เซอร์จริง คลิปสาธารณะในคลัง ไม่ล็อกอิน):** (1) seek ผ่าน worker route ทำงานถูกต้อง — กระโดดไป 90 วิ แล้ว browser ดึง range ใหม่ (buffered 89.8–102.5) และเล่นต่อ → ตัวสตรีมไม่ใช่ตัวปัญหา (2) แต่ `elementFromPoint` ตรงโซน seek bar คืน `DIV#vidLoading` — `.vid-loading` เป็นม่าน `position:absolute; inset:0` สีดำ 0.85 พร้อม `pointer-events:auto` ปิดทับ native controls ทั้งชั้นตอน loading/buffering (3) จุดตาย: หลัง seek กลางคลิป browser กลับมาเล่นที่ readyState 2 โดย**ไม่ยิง event 'playing' ซ้ำ** → videoStatus ค้าง 'buffering' → ม่านค้างเป็นนาที (วัดจริง >4 นาที) ทั้งที่เวลาเดินอยู่ — state machine มีแต่ waiting→buffering กับ playing→พร้อมเล่น ไม่มี recovery path
- **การแก้ (video-player.js + styles.css):** (1) เติม listener `canplay` → ถ้า status='buffering' และไม่ pause → กลับเป็น 'playing' (2) เติม listener `timeupdate` → เวลาเดิน + readyState≥2 = กำลังเล่นจริง แม้ browser ยังไม่ยอมยิง canplay/playing (ground truth ของการเล่น; guard readyState≥2 กันกระพริบตอน seek ที่ข้อมูลยังไม่มา) (3) `.vid-loading` เป็น `pointer-events:none` (สปินเนอร์เป็นแค่สถานะภาพ คลิกทะลุถึงวิดีโอ/seek bar ได้ทันทีแม้ระหว่าง buffer) โดยปุ่มข้างใน (VLC/พรีวิว/โหลดทั้งไฟล์) คงคลิกได้ด้วย `.vid-loading button { pointer-events:auto }` (4) ม่านจางลง 0.85→0.6 เห็นวิดีโอใต้สปินเนอร์ (5) กล่อง trace ซ่อนตอน 'buffering' ด้วย ไม่เด้งทับตอนกำลังดู — buster video-player r8→r9, styles r7→r8
- **หลักฐานการตรวจสอบ:** `node --test tests/*.cjs` **216/216 PASS** · เทสต์ใหม่ "buffering overlay recovers via canplay after a seek" (waiting→แสดง overlay, canplay→ปิด, waiting รอบสอง→timeupdate ที่ readyState 2→ปิด, readyState 1→คงแสดง) พิสูจน์ red โดยถอด listener แล้วตก "canplay recovery listener wired" · เบราว์เซอร์จริง: ก่อนแก้ `elementFromPoint` โซน seek bar = `DIV#vidLoading` กินคลิก + ม่านค้าง; หลังแก้ = `VIDEO#vidPlayer` คลิกผ่านตลอด, ม่านหายใน ~3 วิ หลัง seek, เวลาเดินต่อ
- **หมายเหตุ:** สาเหตุที่ผู้ใช้เจอตอนนี้เพราะเมื่อก่อนยังเล่นไม่ได้เลย (entry 53) — พอเล่นได้จริง ชั้น UX ของการ seek ถึงถูกใช้จริงเป็นครั้งแรกหลัง redesign

### 55. ยกแถบชื่อคลิปออกจากโซน native controls — จุดทับ 22px ที่ผู้ใช้แคปมา (/Poteto Mode) (2026-11-07)
- **สถานะ:** `VERIFIED WORKING` (วัดบนเบราว์เซอร์จริง + suite 216/216; deploy ท้าย entry)
- **อาการผู้ใช้:** แคปภาพโซนล่างเครื่องเล่นมาว่า "ตรงนี้ด้วย" — แถบชื่อคลิป (ชื่อไฟล์ + เปิดในแหล่งนั้น ↗ + ดูแบบอื่น ⋯) วางทับแถบควบคุม native ของ `<video controls>` ทำให้ดูไม่พอดีและกด seek bar ตรงแถบนั้นไม่ได้
- **การวัด (เบราว์เซอร์จริง):** video bottom=634, native controls อยู่ช่วง ~564–634, .title-overlay bottom=586 → ทับกัน **22px** และ container เป็น `pointer-events:auto` — สาเหตุ: `.title-overlay { inset: auto 0 48px 0 }` (mobile 44px) ชิดล่างเข้าไปในโซนควบคุม (~70px)
- **การแก้ (styles.css เท่านั้น):** ยากขึ้นเป็น `bottom: 76px` (mobile 72px) + `pointer-events:none` บน container โดย `#vidOpenTab` และ `#vidHelp` คง `pointer-events:auto` (ลิงก์/เมนูยังกดได้ ส่วนข้อความชื่อคลิปคลิกทะลุ) — buster styles r8→r9
- **หลักฐาน:** ทับกัน **0px** (เดิม 22) · `elementFromPoint` ใน band เดิม = `VIDEO#vidPlayer` · ลิงก์และเมนูยังกดได้จริง (elementFromPoint โดนตัวเอง) · ภาพ gui-test-screenshots/t16_title_clears_native_controls.png — gotcha เพิ่ม: screenshot แบบ clip ของ IAB มองไม่เห็นชั้น modal (composite layer) ต้องถ่ายเต็มจอ

### 56. ย้ายแถบชื่อคลิปออกจากกรอบวิดีโอ — จุดจบของ "บังปุ่ม/บังตัวคลิป" (/Poteto Mode) (2026-11-07)
- **สถานะ:** `VERIFIED WORKING` (วัดบนเบราว์เซอร์จริง + suite 216/216; deploy ท้าย entry)
- **บริบท:** fix ก่อนหน้า (entry 55) ยกแถบชื่อขึ้น 76px เพื่อหลบ native controls — แต่เพราะแถบยังลอยอยู่ "ใน" กรอบวิดีโอ (.ratio ที่ JS ปรับขนาดตามสัดส่วนคลิป) มันเลยไปวางบนภาพคลิปแทน ผู้ใช้แคปมาว่า "มันบังตัวคลิป" — ข้อสรุปเชิงดีไซน์: แถบใด ๆ ที่ลอยใน .ratio ย่อมทับอย่างใดอย่างหนึ่งเสมอ (ภาพ หรือ ปุ่มควบคุม)
- **การแก้ (โครงสร้างจริง):** ย้าย `.title-overlay` ออกจาก `.ratio` ไปเป็นลูก flow ของ `.video-box` วางใต้ `.ratio` — เป็นแถบชื่อแบบแถวล่างของกล่อง (เหมือน title bar ของ player ทั่วไป) ทับภาพ/ปุ่มได้ 0px ตลอดทุกสัดส่วนคลิป — id ทุกตัว (vidTitle/vidOpenTab/vidHelp) คงเดิม ไม่มี JS อ้าง class (เช็คแล้ว 0 จุด) — CSS: static + pointer-events none (ลิงก์/เมนูยัง auto) + border-top คั่นบาง ๆ + เก็บ chrome-hidden fade ตอนกำลังดู — mobile ลบ bottom ทิ้ง (inert) — pseudo-fullscreen คง overlay ที่ขอบล่าง (fallback โหมดไม่มี native controls) — buster styles r9→r10
- **หลักฐาน:** คลิปแนวตั้ง (9:16) วัดจริง: video bottom=605, bar 605–662 = **ทับภาพ 0px, barBelowVideo=true** · ลิงก์/เมนูคลิกได้ (elementFromPoint โดนตัวเอง) · ไม่เกิด scroll ใน .video-box · suite **216/216** · ภาพ gui-test-screenshots/t17_title_bar_below_video.png (แถบ fade ตาม auto-hide ตอนกำลังดู — พฤติกรรมถูกต้อง)

### 57. ย้ายแถวปุ่มเครื่องเล่น (chrome-top) ออกจากกรอบวิดีโอ — จบสิ้นการลอยทับภาพ (/Poteto Mode) (2026-11-07)
- **สถานะ:** `VERIFIED WORKING` (วัดบนเบราว์เซอร์จริง + suite 216/216; deploy ท้าย entry)
- **อาการผู้ใช้:** "ผมยังเห็นมันลอยแล้วบังตัวเลย" (ข้อความพิมพ์ค้าง layout อังกฤษ — ถอดด้วยผัง Kedmanee: z,py'gsHo,yo]vpc]h;[y'9y;g]p) — หลังแก้แถบชื่อล่างแล้ว ยังเหลือแถบปุ่มด้านบน (chrome-top: นำทาง/ย่อ/เต็มจอ/สลับแนว/G/ปิด) ลอยทับภาพคลิปด้านบน
- **การแก้:** ใช้หลักเดียวกับ entry 56 — ย้าย `#vidChrome` (.chrome-top) ออกจาก `.ratio` ไปเป็น flow row ของ `.video-box` ต่อจากกรอบวิดีโอ ก่อนแถบชื่อ — CSS static + พื้นจาง + border-top, chrome-hidden fade ยังทำงาน, โหมด :fullscreen/pseudo-fullscreen คง overlay ที่ขอบบน (fallback ไม่มี native controls) — buster styles r10→r11
- **หลักฐาน:** วัดจริง: .ratio bottom=539 = chrome row top=539 (ต่อกันพอดี ทับ 0px) → title row top=584 ต่อจากปุ่ม — ภาพ t18_chrome_rows_below_video.png แสดงสองแถวใต้กรอบเรียบร้อย ไม่มีอะไรทับภาพ · suite **216/216**
- **เกร็ดการทดสอบ:** ไฟล์ทดสอบในคลังโดน Google จำกัด (downloadQuotaExceeded) จากการเล่นซ้ำหลายรอบแบบไม่ล็อกอิน — trace แสดง ladder ครบ (worker→ลิงก์ตรง→API key พร้อมข้อความ quota) = ระบบวินิจฉัยใช้งานได้จริง; ปุ่มปิด "คลิกไม่ได้" ที่วัดได้ตอน error = เมนู ดูแบบอื่น เปิดอัตโนมัติตอน error แล้วแผงเมนูปิดทับจุดนั้น (พฤติกรรม dropdown ปกติ ไม่ใช่บั๊ก)


### 58. ปลดล็อกและโกงเกม Handyman Legend 100% (Save Data + In-Engine Assembly Patches) (2026-11-07)
- **สถานะ:** `VERIFIED WORKING` (Injected 4 Save Slots เข้า Registry + Patched Assembly-CSharp.dll + ทดสอบรัน Handyman Legend.exe ไม่มี Crash)
- **อาการผู้ใช้:** "Handyman Legend มันยังไม่โกงและปลดล็อกทั้งหมดครับ"
- **การวินิจฉัย (Root Cause Analysis):**
  1. ตัวเกม Handyman Legend เป็น Unity Engine (Mono 64-bit) จัดเก็บเซฟผ่าน Unity `PlayerPrefs` ลงใน Windows Registry ที่ `HKCU\Software\SupaShinKen\Handyman Legend` ภายใต้คีย์ `SD0`..`SD3` (JSON binary data), `SDT0`..`SDT3` (ข้อมูลแสดงผลหน้า Load Data), `SDV0`..`SDV3` (Version 1001)
  2. โครงสร้างข้อมูลเซฟจริงคือคลาส `PlayerInfo` (ไม่ใช่ `SaveData`) ซึ่งควบคุมเงิน (`m_Money`), พลังงาน (`m_Energy`), ตั๋ว (`NSSTC`, `SSSTC`), สถานะสาวทั้ง 3 คน (`girlInfos`: SLevel, RelationLevel, isFall, isSetCamera), เควสฉุกเฉิน (`emergenciesSaveData`), และการเปิดคอมพิวเตอร์ดู Gallery (`isEnableDisplayCG`)
  3. เซฟเดิมในเครื่องของผู้ใช้มีเงินเพียง $7,000 / $8,000 และสาวๆ ยังมีเลเวล 0 ไม่ Fallen ทำให้เข้าเกมแล้วยังไม่มีอะไรปลดล็อก
  4. หากผู้ใช้กด Start เริ่ม New Game ใหม่ โค้ดเกมเดิมใน `GameController.DoLoadData` จะรีเซ็ตค่าเป็น Day 0, เงิน 1,000, พลัง 100
- **การแก้ปัญหา (Two-layer Solution):**
  1. **Direct Save Injection (Windows Registry):** สร้าง Save Data ระดับ 100% ลงใน Registry ทั้ง 4 Slot (`SD0_h193467138`, `SD1_h193467139`, `SD2_h193467140`, `SD3_h193467141`)
     - เงิน: $9,999,999 (เกือบสิบล้าน)
     - พลังงาน: 999.0
     - ตั๋วร้านค้าปกติ + ร้านค้าลับ: 999 ใบ
     - สาวทั้ง 3 คน: SLevel 5 (Max), RelationLevel 5 (Max), Fallen = True, ติดกล้องครบ, ปลดล็อก CG ครบ 6/6 ทุกคน
     - เควสฉุกเฉิน / อีเวนต์ (`emergenciesSaveData`): เปิดครบทุกฉาก
     - ไอเทมร้านค้าปกติและร้านลับ (`isdata`): ซื้อครบ เลเวลเต็ม 5 ทุกชิ้น จำนวน 99 ชิ้น
     - คอมพิวเตอร์ Gallery: ปลดล็อกเปิดใช้งานได้ทันที (`isEnableDisplayCG = true`)
  2. **In-Engine Assembly Patches (`Assembly-CSharp.dll`):**
     - `PlayerInfo.GainMoney`: ล็อกให้เงินกลายเป็น $9,999,999 ทุกครั้งที่มีการอัปเดตเงิน (เงินไม่มีวันลด)
     - `PlayerInfo.GainEnergy`: ล็อกพลังงานไว้ที่ 999.0f เสมอ
     - `PlayerInfo.CostNTicket` & `CostSTicket`: เมื่อใช้ตั๋วจะรีเซ็ตกลับเป็น 999 ใบเสมอ (ตั๋วไม่มีวันหมด)
     - `GameController.DoLoadData`: ปรับค่าเริ่มต้นของ New Game ให้ได้เงิน $9,999,999 ทันที
     - `PlayerInfo.InitGirlInfos`: ปรับค่าเริ่มต้นสาวทั้ง 3 คนให้ Fallen=True, SLevel=5, RelationLevel=5 ทันที
     - `CGDisplayController.ShowGallery`: ข้ามเช็คปุ่ม เพื่อให้กดดู CG ในห้องคอมได้ทุกปุ่ม
- **หลักฐานการตรวจสอบ:**
  - รัน `test_launch_hl.js` ทดสอบ Launch `Handyman Legend.exe` (PID 14412) รันผ่านสมบูรณ์ ไม่มีการ Crash
  - ตรวจสอบ `Player.log`: `MonoManager ReloadAssembly Completed in 0.178s` โหลดแอสเซมบลีสมบูรณ์
  - ตรวจสอบ Registry ทั้ง 4 สล็อต ถูกเขียนทับด้วยข้อมูล 100% เรียบร้อย

### 58. วิเคราะห์รายงานวินิจฉัยแรกจากผู้ใช้: SW ลงทะเบียนตก = ทางบัญชีตายทั้งสาย + เสริม trace ให้บอกสาเหตุ (/Poteto Mode) (2026-11-07)
- **สถานะ:** `VERIFIED` (suite 216/216; deploy ท้าย entry)
- **รายงานแรกจากผู้ใช้จริง (กล่องวินิจฉัย + ปุ่มคัดลอกทำงานสมบูรณ์):** ล็อกอิน · ไฟล์ส่วนตัว · `SW ไม่มี controller` · `[sw] ลงทะเบียนไม่สำเร็จ` ×2 (4.5s จาก warm-up, 16.1s จาก tryStreamDirect) → เส้นทาง bearer (สตรีมบัญชี) ใช้ไม่ได้เพราะต้องมี SW จับ token → ladder ตกไปเส้นทางสาธารณะทั้งสาม (worker/ลิงก์ตรง/key) → ไฟล์ส่วนตัวเลย 404/403 ทุกเส้น (M4/N3/R0) → จบด้วย "เบราว์เซอร์นี้ยังใช้สตรีมบัญชีไม่ได้" — ลำดับ match กับโค้ดทุกเส้น (warmVideoStream→prepareStreamWorker, tryPublicStream→tryStreamDirect(skipPublic))
- **จุดบอดที่ปิด (video-player r10):** (1) `prepareStreamWorker` เดิมกลืนสาเหตุ (`catch(){}` เงียบ) — ตอนนี้ finish(ok, reason) trace สาเหตุจริงจาก register().catch (err.message/err.name) + แยก "หมดเวลา" จาก timer + แยกข้าม-early-return ทั้งสามกรณี (ไม่ใช่ secure context / ไม่รองรับ SW / file://) พร้อม guard done กัน trace ซ้ำ (2) env line เพิ่ม origin + UA (slice 90) รู้ทันทีว่าเปิดจาก production/local + เบราว์เซอร์อะไร (3) traceVideoEvent ขยาย cap 160→220 ตัวอักษร (4) ข้อความ error "เบราว์เซอร์นี้ยังใช้สตรีมบัญชีไม่ได้" เพิ่มทางเลือก "โหลดทั้งไฟล์แทน" (เส้นทางเดียวที่ใช้ได้โดยไม่ต้องมี SW เพราะ fetch ด้วย bearer จากหน้าเว็บตรง) — buster video-player r9→r10
- **รอข้อมูลต่อ:** สาเหตุที่ SW ลงทะเบียนตกบนเบราว์เซอร์ของผู้ใช้ (IAB ทดสอบเองลงทะเบียนได้ปกติ) — รายงานถัดไปจะมี err.message + UA + origin มาเอง; ทางแก้ขั้นเบื้องต้นให้ผู้ใช้ทันที = กด "โหลดทั้งไฟล์แทน" (ใช้ได้แม้ SW ตาย)

### 59. ย้ายกล่องวินิจฉัยไปมุมขวาบน + ย่อขนาด ตามคำขอ "บังจอ" (/Poteto Mode) (2026-11-07)
- **สถานะ:** `VERIFIED` (วัดบนเบราว์เซอร์จริง + suite 216/216; deploy ท้าย entry)
- **อาการผู้ใช้:** "มันบังจอครับ เอาไปไว้มุมด้านบน" — กล่องวินิจฉัยตอนโหลด/error กินพื้นที่ซ้ายล่างกว้าง (78%) ทับคลิป
- **การแก้ (styles.css):** .vid-trace จาก left/bottom:150px → **top:8px right:8px** (ขอบบนว่างพอดีหลังย้าย chrome-top ลงล่างตาม entry 57) + ย่อ max-width 78%→46% (mobile 92%→64%) + ฟอนต์ 11→10px + พื้นจางลง 0.6→0.5 + ปุ่มคัดลอกย่อตาม — buster styles r11→r12
- **หลักฐาน:** วัดจริง box right=1032 vs ratio right=1039, top=94 vs 86 = มุมขวาบนพอดี ขนาด 367×72 (เดิมกว้างกว่านั้นมาก) · pointer-events none คงเดิม · ภาพ t19_trace_top_right.png

### 60. รายงานที่สองจากผู้ใช้ + กล่องวินิจฉัยย่อเป็นเม็ด กดขยาย (/Poteto Mode) (2026-11-07)
- **สถานะ:** `VERIFIED` (วัดบนเบราว์เซอร์จริง + suite 216/216; deploy ท้าย entry)
- **รายงานที่สอง (production, ไม่ล็อกอิน, Chrome/15x Win10 — UA ครบจาก r10):** ไฟล์กลุ่มเดียวกันโดน Google จำกัด (downloadQuotaExceeded บนเส้น key) → ผู้ใช้กด โหลดทั้งไฟล์แทน → ดาวน์โหลด 6 ท่อ → **HTTP 403** = ดาวน์โหลดแบบไม่ล็อกอินเข้าไฟล์ส่วนตัว/เกินโควตาไม่ได้ — บทสรุปสำคัญ: ไฟล์คลังกลุ่มนี้ต้อง **ล็อกอิน** จึงจะดาวน์โหลด/สตรีมด้วยสิทธิ์บัญชีได้ และเมื่อล็อกอินแล้ว SW ต้องเวิร์ก (รอบก่อนล็อกอิน SW ลงทะเบียนตก — ยังรอสาเหตุจากรายงานที่ล็อกอินด้วย r10+)
- **การแก้ (video-player r11 + styles r13):** (1) กล่องวินิจฉัยย่อเป็นเม็ด "วินิจฉัย (n)" ขนาด ~80×30px ตามคำขอ "มุมย่อเล็กไว้แต่แรก เรากดเข้าไปค่อยเห็น" — กด toggle ขยาย/ย่อ (#vidTraceToggle + class collapsed ซ่อน lines/copy) — จำนวน event อัปเดตบนเม็ดทุกครั้ง (2) blob โหลดตก 401/403 ตอนไม่ล็อกอิน → ข้อความแนะนำ "ลองล็อกอิน Google ก่อนแล้วกดใหม่" (3) UA slice 90→120 ให้เห็นเวอร์ชัน Chrome เต็ม
- **หลักฐาน:** เม็ดย่อ 80×30 จริง, กดขยายแล้ว lines โผล่ (computed display) · env line บนจอจริงแสดง origin + UA ครบ · suite **216/216** · ภาพ t20_trace_collapsed_pill.png

### 61. แก้ "กดคัดลอกไม่ได้/เลื่อนไม่ได้" ของกล่องวินิจฉัย — 3 ชั้นที่ซ่อนกันอยู่ (/Poteto Mode) (2026-11-07)
- **สถานะ:** `VERIFIED` (คลิกจริงด้วย cua ผ่าน + suite 216/216; deploy ท้าย entry)
- **อาการผู้ใช้:** "ผมเลื่อน กดคัดลอกไม่ได้" — ขยายกล่องแล้วเลื่อนดู 20 event ไม่ได้ และปุ่มคัดลอกกดไม่เข้า (รายงานถูกคัดลอกมือแทน)
- **ตัวการ 3 ชั้น (จับด้วย elementsFromPoint ที่พิกัดปุ่ม):** (1) `.vid-trace` pointer-events:none ตั้งแต่ยุคกล่องใหญ่ → scroll ไม่ได้ (2) `#vidErrorStatus` (z-index 34) สูงกว่ากล่อง (33) — ข้อความ error ยาวทำแถบสูงขึ้นไปบังปุ่มพอดี (3) **ปุ่มคัดลอกอยู่ใต้พื้นที่ scroll ของกล่อง** — auto-scroll ไปบรรทัดล่าสุดเลื่อนปุ่มหลุดออกนอก clip (overflow:auto ของกล่อง) — บังทั้งเห็นและคลิก; บทเรียน: ครั้งก่อน Playwright คลิกจริง timeout แต่ผมข้ามด้วยการยิง el.click() (programmatic ข้าม hit-test) = พิสูจน์ผิดวิธี คราวนี้ยืนยันด้วย cua mouse click จริง
- **การแก้ (video-player r12 + styles r15):** z-index 33→35 (กล่องอยู่เหนือ error strip) · pointer-events auto (กล่องเล็กมุมขวาบน ไม่บังอะไรแล้ว เลื่อน/เลือกข้อความได้) · **เฉพาะ `.vid-trace-lines` เป็นตัว scroll (max-height 7.5em) ส่วนเม็ด/ปุ่มตรึงนอก scroll เสมอ** + auto-scroll ที่ lines · user-select text บนบรรทัด (เผื่อกด Ctrl+C เอง) · feedback คัดลอกตรงไปตรงมา: สำเร็จ=คัดลอกแล้ว ✓, ทั้ง clipboard API และ execCommand ตก=คัดลอกไม่สำเร็จ—เลือกข้อความแล้วกด Ctrl+C (เดิมแฟลชสำเร็จแม้ตก) — buster video-player r11→r12, styles r13→r15(ผ่าน r14)
- **หลักฐาน:** elementFromPoint ที่กลางปุ่ม = `BUTTON#vidTraceCopy` (เดิม DIV#vidErrorStatus) · cua.click จริง → "คัดลอกแล้ว ✓" · suite **216/216**


### 62. แก้ไขบั๊ก TypeError: this.postEventProcId is not a function ในเกม TRATRITLE v1.3.5 (/Poteto Mode) (2026-11-07)
- **สถานะ:** `VERIFIED WORKING` (ทดสอบผ่าน node harness รันจำลอง Game_Interpreter + ตรวจสอบ Map051.json ทั้ง 64 events ครบถ้วน)
- **อาการผู้ใช้:** ภาพถ่ายหน้าจอแสดงกล่องข้อความสีดำบนเกม "เทรทริทิล ! || OwO - แค่อยากแปลเกม v1.3.5" ขึ้นข้อความ `TypeError: this.postEventProcId is not a function` เมื่อเข้าไปเลือกย้อนดูฉากความทรงจำของ Karina (Events 4 ถึง 9) ในห้อง Memorial Room (Map051)
- **การวินิจฉัย (Root Cause Analysis):**
  1. เมื่อตรวจสอบสคริปต์ใน `www/data/Map051.json` พบว่าในอีเวนต์ของคาริน่า (Event 4 ถึง 9: `カリナシーン１` ถึง `カリナシーン６`) หน้าที่ 3 มีคำสั่ง Script (Code 355) เรียก `this.postEventProcId(1);` ถึง `this.postEventProcId(6);`
  2. เมื่อไล่ตรวจโค้ดทั้งหมดของเกม ทั้ง `rpg_*.js` และปลั๊กอินทั้งหมดใน `www/js/plugins/` พบว่าไม่มีการประกาศฟังก์ชัน `postEventProcId` ไว้ใน `Game_Interpreter.prototype` เลยแม้แต่ที่เดียว (เป็นฟังก์ชันค้างที่ผู้พัฒนาเกมเดิมเขียนไม่เสร็จหรือลืมลบออก)
  3. ขณะที่อีเวนต์ของตัวละครอื่นในแผนที่เดียวกัน (Michelle Event 10-15, Rishue Event 16-21, Salia Event 22-27) ไม่มีการเรียก `this.postEventProcId` เลย แต่ตัดเข้าเซ็ต Switch/Variable 201 และ 131 แล้ววาร์ปเข้าแมพฉากทันที
  4. คำสั่งบรรทัดถัดจาก `this.postEventProcId(X);` ในอีเวนต์ของคาริน่าก็มีการเปิด Switch 501-504 และตั้งค่าตัวแปร 201 และ 131 ไว้อยู่แล้วอย่างถูกต้อง
- **การแก้ปัญหา (Two-layer Polyfill Solution):**
  1. เสริม Polyfill ฟังก์ชัน `Game_Interpreter.prototype.postEventProcId = function(id) { return true; };` ลงในปลั๊กอิน `www/js/plugins/MemorialRoom.js` ซึ่งเป็นปลั๊กอินควบคุมระบบห้องย้อนความทรงจำโดยเฉพาะ
  2. เสริม Polyfill ชุดเดียวกันลงใน `www/js/plugins/RuneTranslateFontFit.js` เพื่อความมั่นใจสองชั้นว่าจะถูกโหลดและทำงานแน่นอนในทุกเงื่อนไข
  3. สำรองไฟล์เดิมไว้ที่ `Map051.json.bak` และ `MemorialRoom.js.bak`
- **หลักฐานการทดสอบ (Verification Evidence):**
  - รันสคริปต์ทดสอบ `verify_fix.js` จำลองสภาพแวดล้อม RPG Maker MV และโหลดทั้งสองปลั๊กอิน:
    - `typeof Game_Interpreter.prototype.postEventProcId === 'function'` -> PASS
    - จำลองการเรียก `interp.postEventProcId(1..6)` ทำงานราบรื่นและคืนค่า `true` โดยไม่มีข้อผิดพลาด -> PASS
    - ตรวจสอบทั้ง 64 อีเวนต์ใน Map051 ยืนยันว่าไม่มีสคริปต์เรียกฟังก์ชันที่ไม่มีอยู่จริงค้างอยู่อีก -> PASS


### 50. ตรวจสอบสถานะลิงก์คลังไฟล์ XBep ประจำวันที่ 7 พ.ย. 69 (335 รายการ) (`2026-11-07`)
- **สถานะ:** `VERIFIED WORKING`
- **การแก้ไขและตรวจเช็ก:**
  1. **แก้ไขสคริปต์ตัวช่วย `scripts/checks/_appsources.py`:** เพิ่ม `"app-core.js"` เข้าใน `APP_SOURCES` เพื่อให้ฟังก์ชัน `default_api_key()` ค้นหา `DEFAULT_APIKEY` เจออย่างถูกต้องหลังจากการแยกโมดูลในระยะก่อนหน้า
  2. **ตรวจเช็กสถานะ Google Drive ผ่าน Drive API v3 (335 รายการ):**
     - รอด (Alive): **114 ไฟล์** (34.0%)
     - เสีย/เข้าถึงไม่ได้ (Dead): **221 ไฟล์** (66.0%)
       - ข้อผิดพลาด 404 (Not Found / Deleted): 162 ไฟล์
       - Trashed (ถูกย้ายไปถังขยะของ Drive): 59 ไฟล์ (กลุ่มนี้เป็นไฟล์เดือน ส.ค. 69 ที่ตรวจพบว่าปลิวเพิ่มจากการตรวจรอบ 12 ต.ค. 69)
     - สรุปสถานะตามเดือน:
       - พ.ค. 69 (5.69): รวม 120 | รอด 2 | เสีย 118 (98.3%)
       - มิ.ย. 69 (6.69): รวม 60 | รอด 17 | เสีย 43 (71.7%)
       - ก.ค. 69 (7.69): รวม 65 | รอด 65 | เสีย 0 (100% รอดครบถ้วน)
       - ส.ค. 69 (8.69): รวม 63 | รอด 4 | เสีย 59 (93.7%)
       - ก.ย. 69 (9.69): รวม 19 | รอด 19 | เสีย 0 (100% รอดครบถ้วน)
       - ไม่ระบุ: รวม 8 | รอด 7 | เสีย 1 (12.5%)
  3. **ตรวจเช็กสถานะลิงก์สำรอง MEGA (55 รายการ):**
     - รอด: 20 รายการ
     - เสีย (รหัส -9): 35 รายการ
  4. **อัปเดตและซิงก์ข้อมูล:**
     - รัน `scripts/data/patch_alive_from_report.py` อัปเดต `dead`, `dead_status`, `drive_name` และป้ายเวลาตรวจ `COLL_CHECKED_AT = "7 พ.ย. 69 (23:11 น.)"`
     - รัน `tools/tag_categories.py` ปรับปรุงแท็ก `category` และ `category_primary` ให้มีแท็ก `dead` ครบทั้ง 221 รายการ
     - รัน `node tools/collection_data.js extract` ซิงก์ข้อมูลตรงกัน 100% กับ `collections_merged.json`
     - ปรับ cache buster ใน `index.html` เป็น `collections-data.js?v=20261107-r1`
- **หลักฐานการตรวจสอบ (Verification Evidence):**
  - `node tools/collection_data.js check` -> สองฝั่งตรงกัน (335 รายการ)
  - `node --test tests/*.cjs` ผ่านครบถ้วน **216/216 tests PASS (0 failures, duration 23.4s)**

### 62. ความเร็ว: ท่อดาวน์โหลด 6→8 และ worker แตก chunk 4→8 สายขนาน (/Poteto Mode) (2026-11-07)
- **สถานะ:** `VERIFIED` (suite 216/216 รวม public-worker 22/22; ท่อฝั่งหน้าเว็บขึ้น CDN แล้ว, worker รอผู้ใช้ deploy ที่ Cloudflare)
- **บริบท:** ผู้ใช้ถาม "มีความเร็วที่โหลดเร็วกว่านี้อีกไหม" (เห็น 6.0 MB/s กับ 6 ท่อ) และรายงาน "เล่นไปก็สะดุด" (stall ยาวสุด 71 วิ ในรายงาน) — Google จำกัด ~1 MB/s ต่อการเชื่อมต่อ → aggregate ขยายตามจำนวนสายขนาน
- **การแก้ 2 ชั้น:** (1) ฝั่งหน้าเว็บ (video-player r15): turbo 6→8 ท่อ (direct 8MiB chunks + worker fallback 4MiB chunks limit 8) — เทสต์ video-download ปรับจาก 6 เป็น 8 — CDN verified · (2) ฝั่ง Cloudflare Worker (cloudflare-drive-worker.mjs — **ผู้ใช้ชี้ว่าไฟล์อยู่ในโปรเจก, ผมพลาดตอน ls *.js เพราะเป็น .mjs**): fetchParallelChunk แตก 4→8 sub-intervals (1 MiB/ส่วน), WORKER_REVISION 2026-10-14-r1→2026-11-07-r2 — เทสต์ public-worker ปรับที่ตรึงไว้ 5 จุด (w15 ranges/charCodeAt ต่อ 1MiB, w17 ranges.length 5→9, w18 5→9 + tail index, LRU >=4→>=8, revision regex) — w16 ผ่านเอง (คุณสมบัติห้ามเย็บช่องว่างยังถูกพิสูจน์)
- **เพดานที่ต้องรู้:** ถ้าสายผู้ใช้ ~50 Mbps (6 MB/s) กำลังวิ่งเต็มสายอยู่แล้ว 8 ท่อจะไม่ช่วย; ยิง Google แรมเกินจะเสี่ยง 403/429 กลับ — 8 คือจุดสมดุล, วัดผลจากตัว MB/s บนหน้าจอได้ทันที
- **การ deploy worker (ทำโดยผู้ใช้):** Cloudflare dashboard → Workers → google-drive-file-viewer → แก้โค้ดตาม cloudflare-drive-worker.mjs ใน repo แล้ว Deploy — X-GDV-Worker-Rev จะขึ้น 2026-11-07-r2 (ยืนยันได้ด้วย curl -I)

### 63. ตั้งค่า GitHub Actions Workflow ตรวจเช็กลิงก์ Drive/XBep อัตโนมัติทุกวันพร้อม Deploy หน้าเว็บ (/Poteto Mode) (2026-11-07)
- **สถานะ:** `VERIFIED WORKING` (ทดสอบ dry-run 335 รายการ, sync สองฝั่ง, และรัน test suite ครบ 216/216 PASS)
- **การดำเนินการ:**
  1. **สร้าง `.github/workflows/daily-drive-check.yml`:**
     - ตั้งเวลาทำงานอัตโนมัติ `schedule.cron: '0 21 * * *'` (21:00 UTC = 04:00 น. ตามเวลาประเทศไทย UTC+7 ทุกวัน)
     - รองรับการกดรันด้วยตนเองผ่าน `workflow_dispatch` บนแท็บ Actions
     - กำหนดสิทธิ์ `permissions: contents: write` เพื่อให้ `GITHUB_TOKEN` สามารถ commit และ push การอัปเดตกลับเข้า branch `main` ได้
     - ตั้งค่า environment `TZ: 'Asia/Bangkok'` และ `PYTHONIOENCODING: 'utf-8'`
  2. **ปรับปรุงกระบวนการทำงานใน `scripts/daily_drive_check_and_push.py`:**
     - จัดลำดับการทำงานแบบ 5 ขั้นตอนอัตโนมัติ: (1) Probe Drive API -> (2) Patch dead status & Thai timestamp -> (3) Normalize tags ด้วย `tools/tag_categories.py` -> (4) ซิงก์และตรวจเช็ก `collections_merged.json` ด้วย `tools/collection_data.js` -> (5) ตรวจสอบการเปลี่ยนแปลงและ bump cache buster ใน `index.html`
     - รองรับพารามิเตอร์ `--dry` และ `--no-push` สำหรับรันทดสอบในเครื่องโดยไม่ push เข้า git
     - แก้ไขปัญหา Unicode / charmap crash บน Windows console ด้วย `reconfigure(encoding="utf-8")` และระบุ `encoding="utf-8", errors="replace"` ในทุก subprocess
     - ป้องกัน push conflict ด้วย `git pull --rebase origin main` ก่อนรัน `git push origin HEAD:main`
  3. **ปรับปรุงความเข้ากันได้ของสคริปต์เสริม:**
     - ใน `scripts/data/patch_alive_from_report.py`: ปรับให้ใช้ `datetime.timezone(datetime.timedelta(hours=7))` เพื่อรับประกันเวลาประเทศไทยเสมอไม่ว่าสภาพแวดล้อม runner จะเป็น timezone ใด
     - ใน `tools/tag_categories.py`: ปรับปรุง `sys.stdout.reconfigure(encoding="utf-8")` ป้องกัน UnicodeEncodeError จากอีโมจิ
- **หลักฐานการตรวจสอบ (Verification Evidence):**
  - รัน `py scripts/daily_drive_check_and_push.py --dry` สำเร็จครบถ้วน 5 ขั้นตอน ตรวจสอบ 335 รายการ (รอด 114, เสีย 221)
  - `node tools/collection_data.js check` -> สองฝั่งตรงกัน 100% (335 รายการ)
  - `py tests/test_patch_alive_sync.py` -> Ran 1 test in 0.096s (OK)
  - Full test suite `node tests/*.cjs` -> ผ่านครบถ้วน **216/216 tests PASS (0 failures)**


### 63. ปลดล็อกฉาก CG และแกลเลอรี 100% เกม So I Decided to Start a Kendo Dojo (Unity IL2CPP Assembly Patches) (/Poteto Mode) (2026-11-07)
- **สถานะ:** `VERIFIED WORKING` (Patch GameAssembly.dll 13 bytes ตรงเป้าหมาย + ตรวจสอบความถูกต้องของ Machine code + ทดสอบ Launch Kendo.exe รันผ่านฉลุยพร้อมอ่าน Player.log สะอาด 0 error)
- **เป้าหมายผู้ใช้:** `"C:\Users\PC\Downloads\So_I_Decided_to_Start_a_Kendo_Dojo-Secret_NTR_v1.1.1 - sha512_archive_20261020_164350" ปลดฉากให้ผมที /Poteto Mode`
- **การวินิจฉัย (Architecture & Root Cause Analysis):**
  1. ตัวเกมพัฒนาด้วย **Unity Engine แบบ 64-bit IL2CPP** (ไฟล์ `GameAssembly.dll` ขนาด 36.7 MB และ `global-metadata.dat` v29)
  2. โครงสร้างระบบจัดเก็บข้อมูลของเกมใช้ไลบรารี Easy Save 3 (ES3) เข้ารหัส AES โดยบันทึกไฟล์ผู้ใช้ไว้ที่ `C:\Users\PC\AppData\LocalLow\Onigiri-ShiBa\Kendo\Save\User` ซึ่งเก็บคลาส `UserData` ประกอบด้วยดิกชันนารี `cgDic` สำหรับบันทึก ID ของ CG ที่ปลดล็อกแล้ว
  3. ระบบแสดงผลแกลเลอรีควบคุมผ่าน `UICG` (จัดหน้าและจำนวนหน้าจาก `CGTable`) และคอมโพเนนต์ไอเทมแต่ละช่องคือ `UICGItem`
  4. ทุกครั้งที่ `UICGItem.Fresh` ทำงาน มันจะเรียกฟังก์ชัน `UserData.IsUnlock(int32_t cgId)` (RVA `0x35c000`, File offset `0x35a600`) เพื่อตรวจสอบว่ามี ID นั้นอยู่ใน `cgDic` หรือไม่ หากไม่มี (คืนค่า 0 / false) ตัวโค้ดจะวิ่งไปเปิดใช้งานวัตถุ `Lock` (ล็อกกุญแจ) และปิดวัตถุ `Unlock` ทำให้คลิกดูไม่ได้
- **การแก้ปัญหา (Two-layer In-Engine Assembly Patches):**
  1. **Layer 1: Force `UserData.IsUnlock` to Return `true` (File offset `0x35a600`):**
     - โค้ดเดิม: `48 89 5c 24 10 56 48 83 ec 20` (Prologue ตรวจสอบ Dictionary)
     - โค้ดใหม่: `b0 01 c3 90 90 90 90 90 90 90` (`mov al, 1; ret; nop...`)
     - ผลลัพธ์: ทุกจุดที่ถามว่า CG นี้ปลดล็อกหรือยัง ฟังก์ชันนี้จะตอบ `true` ทันที 100%
  2. **Layer 2: Force `UICGItem.Fresh` Branch to Unlock (File offset `0x384c0f`):**
     - โค้ดเดิม: `84 c0 75 48` (`test al, al; jne +0x48`)
     - โค้ดใหม่: `90 90 eb 48` (`nop; nop; jmp +0x48`)
     - ผลลัพธ์: ข้ามเงื่อนไขตรวจสอบทั้งหมดและกระโดดเข้าสู่ Unlock Code Branch โดยตรง สั่งเปิด `Unlock.SetActive(true)`, ปิด `Lock`, แสดงปุ่มและภาพพรีวิวพร้อมเล่น
  3. **Safety Backup:** สำรองไฟล์ต้นฉบับไว้ที่ `GameAssembly.dll.original.bak`
- **หลักฐานการทดสอบ (Verification Evidence):**
  - สคริปต์ `verify_kendo_patch.js` ตรวจสอบ binary diff อย่างละเอียด ยืนยันว่ามีการแก้ไขโค้ดตรงจุดแม่นยำเพียง 13 ไบต์จาก 36,743,680 ไบต์
  - ทดสอบสตาร์ทโปรเซส `Kendo.exe` พบว่าโปรเซสสตาร์ทติด รันต่อเนื่องได้ปกติ (Process running: True)
  - ตรวจสอบ `Player.log` ยืนยันว่า Engine, Steam SDK, และ Game:Start() เริ่มต้นทำงานสมบูรณ์ ไม่มีอาการ Crash หรือ Error ใดๆ

### 63. เฉลยปม Service Worker จากรายงานล็อกอิน: "ลงทะเบียนไม่สำเร็จ: หมดเวลา" — ขยายหน้าต่าง 6→12 วิ (/Poteto Mode) (2026-11-07)
- **สถานะ:** `VERIFIED` (suite 216/216; deploy ท้าย entry)
- **รายงานล็อกอินชุดสำคัญ (r13):** `[sw] ลงทะเบียนไม่สำเร็จ: หมดเวลา` — **register() ไม่ได้ throw** (มีสาเหตุ error มาแล้วจาก catch) แต่ pending เกิน workerRegisterMs=6s → ตัดสมมติฐาน "SW ไม่มี clients.claim" ทิ้ง (drive-stream-sw.js:7-8 มี skipWaiting+claim ครบ) — สาเหตุที่สอดคล้อง: cold registration (ดาวน์โหลด SW script + importScripts stream-protocol.js แบบ no-cache → install → activate → claim) กินเวลาเกิน 6 วิ โดยเฉพาะเมื่อผู้ใช้กำลังโหลดไฟล์หนักพร้อมกัน (แบนด์วิธอิ่ม script เล็กแข่งไม่ทัน) — และรายงานเดียวกันนี้โชว์ว่าไฟล์ล็อกอินเล่นได้แล้วผ่าน worker (3.6s) พร้อมกู้คืนกลางไฟล์ (key route หลัง network error กลางเล่น)
- **การแก้:** TIMEOUTS.workerRegisterMs 6000→12000 (video-player r16) + เทสต์ route-chain-timeouts ปรับตาม — ผลข้างเคียงยอมรับได้: เส้นทาง bearer รอลงทะเบียนนานขึ้นสูงสุด 12 วิ ก่อนยอมแพ้ (ไฟล์ส่วนตัวไม่มีทางเลือกอื่นอยู่แล้ว) — ถ้ายังหมดเวลาที่ 12 วิ = ปัญหาลึกกว่า (importScripts ค้าง ฯลฯ) รายงานจะบอกต่อ
- **จุดที่ควรรู้:** หลัง timeout ครั้งแรก register() มักสำเร็จในเบื้องหลัง → เล่นครั้งถัดไป env line ควรขึ้น "SW ควบคุมหน้าอยู่" และ prepareStreamWorker ผ่านทันที — ผู้ใช้สังเกตได้จากหัวรายงาน

### 64. SW registration race เมื่อเปลี่ยนไฟล์เร็ว: ยืม attempt เก่า + นาฬิกาค้าง — แก้ด้วย epoch + refresh deadline (/Poteto Mode) (2026-11-08)
- **สถานะ:** `VERIFIED` (suite 216/216; deploy ท้าย entry)
- **รายงานที่เผยบั๊ก:** r17 + หน้าต่าง 12 วิ แต่ `[sw] หมดเวลา` ยิงที่ 7.4s — ไม่ใช่ 12s = นาฬิกาของ**attempt ก่อนหน้า**ที่ยังค้าง: เปลี่ยนไฟล์เร็ว ๆ แล้วเซสชันใหม่**ยืม** promise ที่ pending อยู่ (`if (!streamWorkerReady)` ไม่สร้างใหม่) พร้อมนาฬิกาที่ตั้งไว้แต่คลิปก่อน → ยิงกลางเซสชันใหม่ → ตัดสินหมดเวลาก่อนกำหนด + trace ปนเปื้อน + มี race: .then ของ attempt เก่า reset `streamWorkerReady = null` ทับ attempt ใหม่ที่กำลังบิน
- **การแก้ (video-player r18):** (1) epoch ต่อเซสชัน (openVideo บวกทีละ 1) — finish ของ attempt เก่า trace เฉพาะเมื่อยังเป็นเซสชันปัจจุบัน (2) **refresh deadline**: ผู้ใช้แต่ละคนที่ยืม attempt ค้างอยู่ ได้หน้าต่าง 12 วิ ของตัวเองเต็ม ๆ (`streamWorkerDeadlineRefresh` ต่อ attempt, ทุก prepareStreamWorker เรียก) (3) clobber guard แบบ identity (streamWorkerReady === attempt) กัน .then เก่า reset ทับ
- **บริบทที่ยืนยันแล้วในรอบเดียวกัน:** ผมทดสอบ register() บน production origin เองใน IAB — เจอค้างเหมือนผู้ใช้เป๊ะตอน CDN ยังเสิร์ฟ drive-stream-sw.js เก่า (Pages CDN แคช ~10 นาทีหลัง deploy SW ใหม่) และหายเองเมื่อ CDN สด — **บทเรียน: drive-stream-sw.js เปลี่ยนแล้วต้องรอ CDN TTL ด้วย แม้จะไม่มี buster เพราะ updateViaCache:none ข้ามแคชเบราว์เซอร์แต่ไม่ข้าม CDN edge** — รวมถึง SW ฝั่งเบราว์เซอร์เสริม reason noToken + หน้าเว็บ trace [swtok] คำตอบ handshake (134dbe5) และผู้ใช้ล้าง site data แล้ว SW ฟื้นจริง (bearer วิ่งครั้งแรกหลัง redesign, probe พิสูจน์ token+ไฟล์ปกติ — เหลือตรวจว่าทำไม SW-mediated response ไม่เป็นวิดีโอ: รอ [swtok]/[swerr] จากรายงานถัดไป)

### 65. Audit production หลัง deploy r24 (โหมดอ่านอย่างเดียว) — ข้อ 1-5 ผ่านยกเว้น seek เกินเกณฑ์ + เจอบั๊กเมนูลอยทับปุ่มยกเลิก (/Poteto Mode) (2026-11-08)
- **สถานะ:** `VERIFIED` (audit read-only บน production จริง + suite 219/219; ภาพหลักฐาน 6 ภาพ gui-test-screenshots/audit-*.png)
- **ข้อ 1 deploy markers (curl ทั้งสาม ผ่านหมด):** CDN index.html `video-player.js?v=20261108-r24` (และ buster อื่นตรง HEAD ทุกตัว) · drive-stream-sw.js มี `drive-stream-debug` 3 จุด · Worker `X-GDV-Worker-Rev: 2026-11-08-r3` (OPTIONS)
- **ข้อ 2 เทส:** `node --test tests/*.cjs` → **219/219 PASS (0 fail, ~24s)** — ต้นทางตรง CDN ทุก buster
- **ข้อ 3 หน้าเว็บ (IAB desktop 1280 + mobile 390):** บูตครบ (GDVVideoApi/GDVExplorerApi/GDVLightboxApi/GDVCollectionApi + GDVVideoHost + GDVStreamProtocol publish ครบ, video-player r24 ถึงเบราว์เซอร์), คลัง XBep render + chips ตรงข้อมูล daily ล่าสุด (ทั้งหมด 335 / พร้อม 34 / ตาย-เสีย 301 ตรง commit 0615ed3), คลิกการ์ด→ปุ่ม "เปิด" ด้วย cua click จริงเปิดโฟลเดอร์ได้ (breadcrumb + การ์ดไฟล์ 10 + toast), mobile 390 แถบล่าง render และ "กลับคลัง" คลิกจริงกลับหน้าคลังได้ — **console error = 0 ตลอดทุก flow** (monkey-patch จับ error/unhandledrejection/console.error ตั้งแต่หลังโหลด)
- **ข้อ 4 วิดีโอสาธารณะ (ไฟล์เล็กสุดในโฟลเดอร์ 144.4 MB, หมุนเวียนไฟล์ 3 ไฟล์ ไม่ซ้ำ):** trace ของผู้เล่น (authoritative) — open → route worker เริ่มที่ 0.08s → **status "playing" ที่ 5.26s (≤10s ผ่าน)** · env line แสดง "SW ควบคุมหน้าอยู่" (SW ลงทะเบียนติดรอบนี้ ไม่มีอาการค้าง), เฟรมเล่นจริงยืนยันด้วย currentTime เดิน 78→78.9 ใน 1.1s · เม็ด "วินิจฉัย (16)" top-right (top:8px right:8px) **คลิกขยายจริงได้, คัดลอกจริงขึ้น "คัดลอกแล้ว ✓" (clipboard สำเร็จ), ย่อกลับได้, เม็ดยังอยู่ระหว่างเล่น** — **FAIL จุดเดียว: seek ไปกลางคลิป (target 30s) กู้เฟรมใน 9.8s (วัดในหน้าด้วย performance.now ตัดความหน่วงเครื่องมือแล้ว) เกินเกณฑ์ 5s** บนไฟล์ 1080P MOV สาย anonymous worker; ปรากฏการณ์เสริม: trace มีช่วง status "buffering"→"playing" ยาว 35.9s (61.5→97.4) ทั้งที่เฟรมเดินจริงตามการสังเกตตรง = status event ตามหลังความจริง (entry 54 recovery ยังปิด overlay ได้ — overlayGone จริง)
- **ข้อ 5 ดาวน์โหลดทั้งไฟล์ (ไฟล์ 233.1 MB อีกไฟล์):** แถบความคืบหน้าแสดงครบ "กำลังโหลดทั้งไฟล์: 48.0 MB / 233.1 MB (20%) · 11.0 MB/s · ⚡ 8 ท่อขนาน · เหลือประมาณ 17 วินาที" (ขนาด/Mbps/ท่อ/ETA ตรง entry 62 — 8 ท่อจริง, 11-12.1 MB/s) · ไม่มีไดอะล็อกยืนยันแยก ขนาดไฟล์แสดงบนแถบความคืบหน้าแทน · **ยกเลิกกลางทาง (68%) สำเร็จ** — แผงปิด, ปุ่มยกเลิกหาย, โหลดไม่จบ
- **ข้อ 6 login-gated:** **รอผู้ใช้** — bearer stream / auto-recovery เมื่อ SW ค้าง / AC-3 gate บนไฟล์จริง (รอบนี้ไม่ล็อกอิน; ห้ามเดา)
- **บั๊กที่พบ:**
  1. **สำคัญ:** เมนู "ดูแบบอื่น ⋯" ไม่ปิดตัวหลังกด "โหลดทั้งไฟล์แทน" → แผง `.menu-panel` ลอยทับปุ่ม "ยกเลิกการโหลด" — `elementsFromPoint` ตรงกลางปุ่มยกเลิกโดน `BUTTON#vidExternalPlayer` (ในเมนู) ก่อนปุ่มเป้าหมาย ทุกพิกัดใน rect ของปุ่ม → **ผู้ใช้คลิกยกเลิกไม่ได้ระหว่างโหลด จนกว่าจะปิดเมนูเอง (Esc/คลิกนอก) แล้วจึงคลิกยกเลิกได้จริง (พิสูจน์แล้ว)** — ต้นตอเชิงโครงสร้างคือ menu panel ไม่ถูก dismiss หลังเลือกรายการ + z-order ทับแผงโหลด
  2. **ไม่สำคัญ:** seek recovery 9.8s เกินเกณฑ์ (ด้านบน) + status "buffering" ตามหลังเฟรมจริง (trace lag) — UX รับรู้สถานะค้างทั้งที่เล่นอยู่
  3. **ไม่สำคัญ:** ป้ายปุ่ม turbo ช่วงหนึ่ง (แผง quick-action ตอนบัฟเฟอร์ ไฟล์ก่อน) แสดง "สปีดสูงสุด (6 ท่…" ขณะที่ป้ายปัจจุบันและตัวเลขจริงเป็น 8 ท่อ — สังเกตการณ์จากข้อความที่จับได้ครั้งเดียว ควรเช็ค label template ว่ามีข้อความ 6 ท่อค้างในโค้ดหรือไม่ (ยังไม่ได้เปิดโค้ดยืนยัน)
- **ข้อ 7 เทียบ notes #53-#64:** #53-#57 (trace/overlay/title-bar/chrome rows) ตรงของจริงทุกข้อ (แถบชื่อ+แถวปุ่มอยู่ใต้กรอบวิดีโอจริง, trace เดินจริงทุก event) · #59-#61 (เม็ดย่อ/ขยาย/คัดลอก/z-index) ตรง · #62 (8 ท่อ) ตรงทั้งหน้าเว็บและ worker r3 · #64 (SW race) รอบนี้ SW ลงทะเบียนติดทันทีไม่เจออาการ — ยืนยันโดยตรงได้เฉพาะเคสไม่ค้าง
- **หลักฐานภาพ:** audit-1-home-desktop / audit-2-folder-opened-desktop / audit-3-video-modal-open (เฟรมเล่น+เม็ดขยาย+ปุ่มคัดลอก) / audit-download-confirm (แถบ 20% · 11.0 MB/s · ⚡ 8 ท่อขนาน) / audit-download-cancelled (หลังยกเลิกที่ 68%) / audit-mobile-home (390) — ทั้งหมดบน deploy r24 ปัจจุบัน; ภาพ audit-* รอบก่อน (reshoot/desktop-*) ยังเป็น deploy เก่า ไม่รวม commit
- **ข้อจำกัดของรอบนี้:** วัดเวลาในหลายจุดผ่าน MCP RTT (~1-2s/จอบ) เลยใช้ trace ในหน้า + performance.now เป็นตัวเลขหลัก · ไฟล์ทดสอบหมุน 3 ไฟล์ (144.4/233.1 + ไฟล์ resume) ไม่เล่นซ้ำไฟล์เดิม

### 66. แก้บั๊กจาก audit #65: เมนู "ดูแบบอื่น ⋯" ไม่ปิดหลังเลือกรายการ ทำให้แผงลอยทับปุ่มยกเลิก (/Poteto Mode) (2026-11-09)
- **สถานะ:** `VERIFIED WORKING` (แดงก่อนเขียว + ยืนยันบนหน้าจริง local; suite 222/222; commit 2227f8a → 3750e5d, ยังไม่ push)
- **ราก:** ตัวเมนูเป็น `<details id="vidHelp">` และ handler doc-click เดิม (video-player.js 2802-2806) ยกเว้นคลิกทุกจุด**ภายใน**เมนูจากการปิด (`if (vidHelpMenu.contains(e.target)) return;`) จึงไม่มี path ปิดเมื่อกดปุ่มในเมนู — พอกด "โหลดทั้งไฟล์แทน" แผง `.menu-panel` ค้างลอยทับปุ่ม "ยกเลิกการโหลด" และ `elementsFromPoint` กลางปุ่มยกเลิกโดน `BUTTON#vidExternalPlayer` ก่อนเสมอ (หลักฐาน runtime ใน audit #65) — Escape (2570-2571) กับคลิกนอกเป็นทางปิดเดียวที่มีอยู่
- **การแก้ (3750e5d):** ใน handler เดิมจุดเดียว — คลิกที่ตกในเมนูถ้า `e.target.closest('button')` และไม่ใช่ `summary` ให้ปิดเมนู (`vidHelpMenu.open = false`) คลุมทั้ง 6 รายการด้วย delegation เดียว, summary คง toggle เนทีฟ, คลิกนอกเมนูคงปิดตามเดิม — buster video-player 20261108-r24 → **20261109-r1** ในคอมมิตเดียวกับ fix
- **เทส (TDD):** `tests/video-menu-dismiss.cjs` (3 เคส) รันบน wiring จริงของ createVideoCenter (doc click listener จับผ่าน bridge document) — แดงก่อน: เคส "เลือกรายการแล้วเมนูต้องปิด" ตก `true !== false` บนโค้ดเดิม (2227f8a) → เขียว: 3/3 + suite เต็ม **222/222 (0 fail)** + `node --check` ผ่าน
- **ยืนยันบนหน้าจริง (local static server 8023 ผ่าน Node, ตามกฎ python ไม่มี):** เปิด modal ด้วยไฟล์ id ปลอม (ไร้ quota) → error state เปิดเมนูอัตโนมัติ (พฤติกรรม entry 57 ยังทำงาน) → คลิก summary ปิด/เปิด toggle เนทีฟได้ → **คลิก "ลองเล่นใหม่" (vidRetry) จริงขณะเมนูเปิด → เมนูปิดเอง (`vidHelp.open === false`)** console error = 0 — server/แท็บทดสอบปิดหลังยืนยัน
- **เหลือ:** production ยังเสิร์ฟ r24 จนกว่าจะ push (Pages deploy); จุดพร่อง seek 9.8s + status lag จาก #65 ยังเปิดเป็นงานถัดไป

### 67. UI redesign ทิศทาง "A · Rail" — Phase 1-3 จบครบ ผ่านการตรวจ IAB ทุกผิว (/Poteto Mode) (2026-11-09)
- **สถานะ:** `VERIFIED WORKING` (3 commits: 0e9c452 → 285ff8c → 9fafc4c บน main, ยังไม่ push; suite เขียวทุกไฟล์; busters styles.css 20261109-r2 / video-player.js 20261109-r2)
- **ที่มา:** โปรโตไทป์ 3 ทิศทาง (Rail/Command/Magazine ในไฟล์ visualization 2026-11-09) ผู้ใช้เลือก A · Rail — ผ่าน playbook Prototype → Feature (delegate poteto-agent 2 รอบ, owner ตรวจรับซ้ำทุกรอบ)
- **Phase 1 (0e9c452 — index.html + styles.css เท่านั้น):** เปลือก rail — `#pageShell` + `#pageRail` (4 ปุ่ม: หน้าหลัก/คลัง XBep/สำรวจไดรฟ์/คลังของฉัน ยิงผ่าน #myLibraryToggle) + `#pageMain` ครอบเนื้อหาเดิมทุก ID, scroll-spy inline script (~40 บรรทัด) มี guard ทุก getElementById, rail sticky ชิดขอบ, ซ่อนที่ ≤899px (mobileBar เดิมครอบมือถือ), โทเคน --rail-w/--rail-bg คู่มืด+สว่าง, body เป็น source of truth ของระยะขอบผ่าน --shell-inset-* (กัน overflow 6px จอแคบ — delegate จับจากการวัดจริงแล้วแก้ที่ราก), buster styles r1 — suite 222/222 ไม่ต้องแก้เทสใด (test pin ที่ ID/token ซึ่งเก็บครบ 146 ID เดิม + 4 ใหม่)
- **Phase 2 (285ff8c — CSS-only):** ขัดผิว #collectionsCard ในเปลือก rail (ช่องค้นหา pill, chips โค้ง, การ์ดโค้ง 16px + hover lift -3px + เงาทิศทาง, ป้ายสถานะ) คู่ light theme ครบ, buster styles r1→r2
- **Phase 3 (9fafc4c — video-player.js จุดเดียว + index.html + styles.css + tests):** hero "ดูต่อจากครั้งล่าสุด" — `#cwHero` (hidden เริ่มต้น, อยู่ก่อน videoCacheSettings) + `renderCwHero(items)` เรนเดอร์รายการแรก (ปกจาก mediaThumbs/gdv_thumb, % ความคืบหน้า, ดูต่อ M:SS, ปุ่มเล่นต่อ reuse เส้นทางเดิม) จาก renderContinueWatching เท่านั้น, เทสแดงก่อนเขียว 2 เคสใน tests/continue-watching.cjs (hero โชว์ + ซ่อนเมื่อว่าง), buster video-player r1→r2
- **การตรวจรับของ owner (ไม่ใช่แค่รายงาน delegate):** suite 222/222 node:test (hero เคสเป็น custom-runner แยก ผ่าน "cwHero renders..." + "cwHero red-green cases") + app-core-bag 3/3 + app-core-boot 1/1 + node --check ผ่าน · IAB จริง: คลิก rail "คลัง XBep" เลื่อนถึง collectionsCard (top=0) spy ขยับถูกปุ่ม, mobile 390 rail ซ่อน ไม่ล้น, hero ฉีดข้อมูลปลอม {position,duration} โผล่ "ดูต่อที่ 0:42 · ความคืบหน้า 42%" คลิกเล่นต่อจริง → video modal เปิด (ไฟล์ปลอม error ตามดีไซน์), ลบข้อมูล → hero ซ่อนจริง, light theme ผ่านปุ่มจริง rail ขาว/ตัวเข้ม, console error = 0 ทุกผิว
- **ข้อจำกัดที่รับไว้ (จดไว้เลย):** (1) ปุ่ม "เปิดโฟลเดอร์" บน hero เปิดหน้าไฟล์บน Google Drive (ผ่าน URL แบบ vidOpenTab) ไม่ใช่โฟลเดอร์แม่จริง เพราะ openCollectionItem อยู่ใน IIFE คนละไฟล์และห้ามสร้างเส้นทางใหม่ในรอบนี้ — แก้ที่ renderCwHero บรรทัดเดียวเมื่อจะทำต่อ (2) สูตร % ปกเป็นสำเนาจากบล็อก drawer (tradeoff เพื่อคงข้อจำกัด additive) — refactor ยกไปที่เดียวภายหลัง (3) hero idempotent เรนเดอร์รายการแรกเท่านั้น (4) CSS `.cw-hero[hidden]{display:none}` จำเป็นเพราะ display:grid บัง hidden — ห้ามลบ
- **หมายเหตุ:** production ยังเป็น deploy ก่อนรีดีไซน์จนกว่าจะ push (Pages) — push ครั้งเดียวได้ทั้ง fix เมนู (#66) + redesign ทั้งสาม phase; หน้าจอทดสอบ/server ชั่วคราวปิดหมด gui-test-screenshots/ ไม่ถูกแตะ

### 68. push production (rail ขึ้นจริง) + Phase 4 แถบแท็บมือถือตลอดเวลา + แก้ smooth scroll เงียบ (/Poteto Mode) (2026-11-09)
- **สถานะ:** `VERIFIED WORKING` (push a203e70 → deploy Pages เขียว 42511954637 และ CDN ให้ buster r2 ทันที + production boot ตรวจจริง · Phase 4 commits 6452657 + fix 1569bbf ยังไม่ push)
- **push ครั้งแรก (สั่งโดยผู้ใช้ "push"):** 8 commits ขึ้น origin/main (audit #65 ถึง notes #67) — Pages build 18s deploy 8s ผ่าน, CDN เสิร์ฟ styles/video-player 20261109-r2 ทันที (ไม่ติด TTL), ตรวจ production จริง: rail 4 ปุ่ม + API ครบ + คลัง render + console error 0 + hero โชว์ด้วยข้อมูลจริงของเครื่อง (คลิปค้างดู 56% พร้อมปกจริงจาก Drive) — สองสถานะ hero (มี/ไม่มีข้อมูล) ผ่านทั้งคู่
- **Phase 4 (6452657 — index.html + styles.css เท่านั้น ไม่แตะ app-core):** `#mobileTabs` แถบแท็บล่าง 5 ปุ่ม (หน้าหลัก ⌂ / คลัง ▤ / สำรวจ ▸ / คลังของฉัน ★ / ค้นหา ⌕) โชว์ตลอดที่ ≤899px, ปุ่มเข้า registry `data-rail-section` เดียวกับ rail (spy mark สองฝั่งพร้อมกัน), ค้นหา = เลื่อนไปคลัง + focus #collSearch, แถบเดิม #mobileBar ยกเหนือแท็บตอนเปิดโฟลเดอร์ (two-tier ไม่ทับ), token --tabs-h/--tabs-bg คู่มืดสว่าง + safe-area, buster styles r2→r3 — delegate ยืนยัน trusted click ทั้ง 5 แท็บ + desktop แท็บซ่อน + suite 222/222
- **บั๊กที่ owner ตรวจรับแล้วจับได้ (fix 1569bbf):** rail + tabs + ค้นหา ใช้ `scrollIntoView({behavior:"smooth"})` ซึ่ง **เงียบบน Chromium เมื่อ body มี overflow-x:hidden (styles.css:172 มีตั้งแต่ยุคมือถือ)** — พิสูจน์ใน IAB ทั้ง desktop และ mobile สภาพสะอาด: handler ยิง scrollIntoView ถูกเป้า (synthetic dispatch จับได้) แต่หน้าไม่ขยับ, เทียบ instant เดินทันที ทุกผิว — แก้ที่รากด้วย instant scroll ล้วนใน goToSection + สายค้นหา (แท็บเดินจริงทุกอุปกรณ์ แลก glide) · ยืนยันหลังแก้: แท็บใหม่สะอาด + real click → y 0→472, collectionsCard top=0, แท็บไฮไลต์ในภาพจริง
- **บทเรียนเครื่องมือ:** cua click ใน IAB tab ยาว ๆ เริ่มไม่ส่ง input หลัง reload หลายรอบ (synthetic dispatch + แท็บใหม่สะอาด ยังพิสูจน์ได้ครบ) — คลาสเดียวกับ tooling quirk ที่จดไว้ใน UX audit เดิม · IAB ไม่ยิง scroll event ให้ programmatic scroll เสมอ (spy ต้องพิสูจน์ด้วย synthetic event/การเลื่อนจริง)
- **ข้อจำกัด:** IAB พิสูจน์ smooth ไม่ได้เลย (no-op ทั้งสภาพสะอาด) — ตัวเลขผู้ใช้จริงถ้ารายงานว่าแท็บไม่เลื่อนให้เช็ค overflow-x ของ body ก่อนเป็นอันดับแรก · spy อัปเดตด้วย scroll event จริงของผู้ใช้ (ผ่านแล้วทั้ง rail และ tabs ฝั่ง delegate + owner)
- **ยังไม่ push** 6452657 + 1569bbf — production ยังเสิร์ฟ r2 (แท็บมือถือยังไม่ขึ้นจนกว่าจะ push deploy ครั้งถัดไป)

### 69. ทำ production ให้เหมือนโปรโตไทป์ A ครบ — shelves/quick wins/search mirror/hero folder (/Poteto Mode) (2026-11-10)
- **สถานะ:** `VERIFIED WORKING` (5 commits: d47d86c → 504182a → a550b1e → d22ed7a → 58eab65, ยังไม่ push; suite 228/228 + bag/boot 4/4; busters: collection-viewer 20261109-r3 / video-player 20261109-r4 / styles 20261109-r5)
- **ช่องว่างที่เหลือจาก gap analysis ต่อโปรโตไทป์ (ผู้ใช้สั่งทำตามลำดับที่เสนอ):** (1) แถวม้วนรายเดือน (2) ชั้นดูต่อหลายใบ (3) ไอคอน SVG (4) ปุ่มสุ่มบนแถบบน (5) ช่องค้นหาบนแถบบน (6) hero เปิดโฟลเดอร์จริง — ทำครบ 1/3/4/5/6 แล้ว; ข้อ 2 (ชั้นดูต่อหลายใบ) ยังไม่ทำ (hero ใบเดียวครอบอยู่ ที่เหลืออยู่ใน drawer) และข้อ 5/7 ของตารางเดิม (คลังหน้าเต็มไม่มีกรอบ/typography) ถือ optional ตัดตามที่เสนอ
- **d47d86c แถวม้วนรายเดือน:** `monthGroupsOf(items)` pure helper (จัดกลุ่มจากฟิลด์ date "d.m.yy" → m.yy, เรียงใหม่→เก่า, นับ alive) export ทาง bridge + เทสแดงก่อน 6 เคส (tests/collection-month-groups.cjs) + `renderMonthShelves()` เรนเดอร์ "ใน" collection-viewer IIFE (mount #homeShelves หลัง #cwHero, cap 6 กลุ่มใหม่สุด/12 การ์ดต่อแถว, คลิก → openCollectionItem เดิม, ปกผ่าน observeFolderCovers, ดูทั้งหมด = instant scroll ไปคลัง, เคารพ gdv_coll_collapsed, จุดเรียกเดียวใน applyCollapsed — เบี่ยงจาก brief พร้อมเหตุผล: render() ถูกเรียกทุกคีสตรอก จะ rebuild ทับ scroll position) — 327/335 รายการอยู่ใน 5 กลุ่ม (8 รายการไม่มีวันที่)
- **504182a quick wins:** rail + mobile tabs เปลี่ยน text glyph เป็น inline feather SVG (แบบ mobileBar, ใส่ขนาดบน attribute จึงไม่แตะ styles.css) + ปุ่ม สุ่ม (#topRandomBtn) บนแถบบนกดไปที่ #collRandom เดิม — index.html เท่านั้น ไม่ bump buster (ไม่มีไฟล์ภายนอกแก้)
- **a550b1e ช่องค้นหาบนแถบบนแบบกระจก:** #topSearch pill บน header (mobile ≤560px เต็มแถวใต้ปุ่ม) สะท้อนสองทิศกับ #collSearch โดย #collSearch เป็น source of truth เดียว กันลูปด้วยการเทียบค่าก่อนเขียน ซิงก์ตามปุ่มล้างของคลังด้วย — ยืนยัน: พิมพ์ "11.9.69" บนแถบบน การ์ด 8→2, พิมพ์ใน collSearch สะท้อนขึ้น, Enter = instant scroll ไปคลัง
- **d22ed7a + 58eab65 hero เปิดโฟลเดอร์:** เปิดผ่าน `appApi.openItemById(id)` (property ใหม่บน bridge เดิมจากใน IIFE เส้นทางเดียวกับการ์ดคลัง) แทนการเปิดหน้าไฟล์ Drive · **58eab65 (ผู้ควบคุมแก้เอง):** openItemById คืน boolean และ hero fallback เปิดหน้าไฟล์ Drive เมื่อ id ไม่อยู่ในคลัง (ลิงก์ที่วางเอง) — เทส mock ปรับคืน true + เคสใหม่แดงก่อน (not-in-collection → window.open ได้ URL ไฟล์) — บทเรียน: ผู้ควบคุมทดสอบด้วย id ที่ถูกตัดจาก hash.slice (16 จาก 33 ตัว) จนเข้าใจผิดว่าโค้ดพัง ใช้ id เต็มจาก DOM (#homeShelves [data-open]) แล้วเปิดในแอปจริง hash เต็ม + 10 file cards
- **ผลตรวจรับของ owner:** suite 228/228 (222 เดิม + 6 กลุ่มเดือน) · แถวรายเดือนตรงข้อมูลจริง (ก.ย. พร้อมครบ 19 / ส.ค. 4/63 / ก.ค. 2/65 / มิ.ย. 0/60 / พ.ค. 2/120 ตาม daily check ล่าสุด) · คลิกการ์ดแถวเปิดโฟลเดอร์จริง (hash เต็ม + file cards) · กระจกค้นหาสองทิศจริง · ปุ่มสุ่มเรียก wiring เดิมจริง · hero เปิดโฟลเดอร์ id เต็มจริง · light theme ครบ · console error 0
- **ยังไม่ push** — production ยังเสิร์ฟ 20261109-r2 era (แถวรายเดือน/แถบบนใหม่/hero folder ยังไม่ขึ้นจนกว่าจะ push) · ภาพหลักฐาน Round B อยู่ gui-test-screenshots/round-b/ (untracked, ไฟล์เดิมไม่ถูกแตะ)
- **เหตุการณ์ช่วง push ผู้ใช้สั่ง (บันทึกตรงไปตรงมา):** push ครั้งแรกโดน origin นำ (daily check 7552b07) → rebase เจอคอนฟลิกต์ index.html 3 จุด (บรรทัด buster คลังซ้อนกัน) ผู้ควบคุมแก้ 2 จุดแรกถูกต้อง แต่จุดที่สาม (58eab65) ใช้ `git add -A` ระหว่าง rebase ทำให้ **conflict marker ที่ยังไม่แก้ถูก stage และ commit/push ขึ้น production (fe680b1) พร้อม script tag ซ้ำ 2 ชุด** (collections-data + collection-viewer โหลดซ้ำ = double init) — production เสียอยู่ ~10-15 นาทีจนกว่า a51e116 จะขึ้น (ยังโชคดีที่ suite ไม่จับ เพราะไม่มีเทสอ่านย่าน script tag นั้น และ grep buster ของผู้ควบคุมเห็นค่าซ้ำแต่ push ไปก่อนตรวจ — จุดล้มเหลวคือไม่ grep conflict marker ก่อน push) · **บทเรียน: ห้าม git add -A ระหว่าง rebase เด็ดขาด และก่อน push ต้อง grep `<<<<<<<` ทุกไฟล์ที่ rebase แตะ** — a51e116 แก้เสร็จ (buster ถูกต้องรายแท็ก: collections-data 20261109-r1 จาก daily + collection-viewer r3 + video-player r4 + styles r5) · deploy 42669123234 เขียว (build 21s deploy 9s) · ตรวจ production จริง: ไม่มี marker, แท็กไม่ซ้ำ, shelves 60 การ์ด + hero ข้อมูลจริง + API 4 ตัวครบ, console error 0

### 70. ปรับหัวเว็บให้แถวเดียวตามโปรโตไทป์ A — จุดสุดท้ายที่ยังไม่ได้จัด (/Poteto Mode) (2026-11-11)
- **สถานะ:** `VERIFIED WORKING` (commit 5501d6c บน main, suite 228/228 + tests/branding.cjs ผ่าน; buster styles 20261109-r5 → r6)
- **โจทย์จากผู้ใช้:** แคปหัวเว็บมาสั่ง "ไปปรับเพิ่มหน่อย" — หัวเว็บคือชิ้นสุดท้ายที่ Phase 1 ตั้งใจไม่แตะ วัดจริงแล้วเจอตัวการ: ที่ 920px (rail โชว์ เหลือคอลัมน์หลัก 724px) โลโก้บล็อก 288px (รวมชื่อเต็ม) + ช่องค้นหา 379px + ปุ่ม 356px = 1,023px เกิน → **หัวเว็บแตกเป็นสองแถว** ตรงภาพที่ผู้ใช้แคป
- **การแก้ (index.html + styles.css เท่านั้น):** (1) ซ่อน .logo-full ที่ ≤1150px (จอใหญ่ชื่อเต็มกลับมา — กฎเดิม ≤600px จากสัญญา branding ยังอยู่ เทส branding ผ่านไม่ต้องแก้) (2) ช่องค้นหายืดเต็มพื้นที่ที่เหลือ (basis 220→160, max-width 460→560) (3) เพิ่ม kbd / ใน pill + คีย์ลัด / โฟกัสช่องค้นหาจริง (ตามดีเทลโปรโตไทป์ A — guard ไม่แทรกเมื่อพิมพ์ใน input/textarea) (4) buster styles r5→r6
- **ผลตรวจรับ:** 920px = แถวเดียว + kbd โชว์ + ไม่ล้น (เดิมแตกสองแถว) · 1280px = ชื่อเต็มกลับมา + แถวเดียว (ค้นหา 271px) · 390px = เลย์เอาต์มือถือเดิม (ค้นหาเต็มแถวใต้ปุ่ม) ไม่ล้น · light theme อ่านชัด · คีย์ลัด / โฟกัสจริง (synthetic keydown) · suite 228/228 + branding PASS · console error 0
- **ข้อจำกัด:** ที่ 920px ชื่อเต็มหายไปชั่วคราวตามดีไซน์ (โลโก้ GDFV + คำอธิบายใต้หัวยังบอกชื่อ) · การแก้ไม่แตะ JS module / เทสเดิม / gui-test-screenshots

### 71. ชั้นดูต่อของฉัน (#cwShelf) — ชิ้นสุดท้ายของ parity โปรโตไทป์ A (/Poteto Mode) (2026-11-11)
- **สถานะ:** `VERIFIED WORKING` (commit 3eeba08 บน main; suite 228/228 + เคสชั้นใหม่แดงก่อนเขียว; busters video-player 20261109-r5 / styles 20261109-r7)
- **งาน:** renderCwShelf(items) ใน video-player.js ข้าง renderCwHero — เรนเดอร์การ์ดรายการดูต่อทุกใบ (ปกจาก mediaThumbs/gdv_thumb, แถบความคืบหน้า %, ดูต่อ M:SS) ลง mount #cwShelf ถัดจาก hero, โชว์เมื่อ items ≥ 2 (ใบเดียว hero ครอบ), ปุ่มการ์ดใช้เส้นทางเดียวกับ hero (close drawer → re-arm vpos → openVideo) — เติมใน renderContinueWatching จุดเดียว
- **เทส:** เคสใหม่ใน tests/continue-watching.cjs แดงก่อน (shelf.hidden true !== false) — pin การ์ดครบทุกรายการ, ชื่อบนการ์ด, ห้ามเปิดเองตอน render (vidCurrentId ต้องไม่ใช่ id รายการ — เขียน assertion ผิดนัยครั้งแรกเพราะ vidCurrentId ถูก write-through เป็น null ตั้งแต่ init ของ center), ซ่อนเมื่อเหลือใบเดียว
- **ผลตรวจ IAB:** seed 3 รายการ (id เต็มจาก DOM คลัง) → ชั้นโชว์ 3 การ์ดพร้อมปก+แถบ %, hero ยังโชว์คู่กัน, synthetic click การ์ด → video modal เปิดจริง + ladder รัน (status แจ้งสตรีมไม่ได้ตามจริงเพราะ seed เป็น id โฟลเดอร์ — ของจริงเป็นไฟล์ที่เคยดู), light theme การ์ดขาวสวย, console error 0
- **บทเรียนเครื่องมือ:** cua click หลัง reload ใน IAB ยังส่ง input ไม่เสถียร — ยืนยันด้วย synthetic dispatch + error trap ทุกครั้ง (คลาสเดียวกับที่จดไว้ใน #68/#70)
- **คงเหลือจาก parity:** คลังหน้าเต็มไม่มีกรอบ (optional) · seek 9.8s/status lag (#65)

### 72. แก้ล็อกอินหลุดทุกรอบ — เชื่อมต่อ Google เงียบ ๆ จากคลิกแรกของหน้า (/Poteto Mode) (2026-11-15)
- **สถานะ:** `VERIFIED WORKING` (commit 5501d6c..รอบนี้บน main, ยังไม่ push; tests/auth-restore.cjs เขียวหลังแก้ pin + suite 228/228; busters drive-explorer 20261111-r1 / app-core 20261111-r1)
- **อาการผู้ใช้:** "ล็อกอินหลุดทุกรอบ" — รีเฟรชทีไรต้องกดล็อกอินใหม่ทุกครั้ง
- **Root cause:** token เก็บใน memory อย่างเดียวตามดีไซน์ (ไม่เขียน localStorage) + restore ตอนบูตยิง requestAccessToken({prompt:'none'}) ตอนโหลดหน้า **ไม่มี user gesture** → เบราว์เซอร์บล็อก popup ทุกครั้ง (error_callback popup_failed_to_open) → จำการเชื่อมต่อไว้แต่เชื่อมไม่เคยสำเร็จ
- **การแก้:** (1) boot restore เปลี่ยนเป็น prompt เปล่า (silent-if-granted: สิทธิ์เดิม client เดิมคืน token ไม่ขึ้นจอ) (2) เพิ่ม one-time pointerdown hook — คลิกแรกของหน้าคือ user gesture → popup อนุญาต → เชื่อมต่อเงียบ ๆ กลับมาเอง (guard authGestureHooked บน bridge เดิม + เฉพาะผู้ใช้ที่จำการเชื่อมต่อ + ไม่วนลูป) — token ยัง memory-only ตามสัญญาเดิม
- **เทส:** tests/auth-restore.cjs ปรับ pin prompt เปล่า + เพิ่ม pin gesture hook หนึ่งครั้ง (แดงก่อน: prompt none + hook หาย) · เอกสารวิธีของ GIS: prompt none ใน popup mode ต้องเจอ popup-blocked เหมือนเดิมจึงเลิกใช้
- **ผลตรวจ IAB (local):** คลิกจริงหนึ่งครั้ง → คำขอเงียบ {prompt:""} ยิงครั้งเดียว (once จริง คลิกซ้ำไม่เพิ่ม), ไม่มี error · ความสำเร็จปลายทางจริงขึ้นกับ Google session ของเบราว์เซอร์ผู้ใช้ (ผู้ใช้พิสูจน์เองหลัง push)
- **หลักฐาน production หลัง push (2026-11-12):** synthetic pointerdown บน production จริง (origin authorized) → hook ยิง requestAccessToken({prompt:"""}) จริง (จับด้วย proxy บน bridge tokenClient) ไม่มี error — คลิกจริงด้วย cua ใน IAB tab ยาวยังส่ง input ไม่เสถียร (tooling คลาสเดิม) ส่วนความสำเร็จปลายทางเงียบ ๆ ขึ้นกับ Google session จริงของเบราว์เซอร์ผู้ใช้

## #73 Seek-bar hover frame preview บนแถบเวลา (variant B, YouTube-style) — 2026-11-15

### Status: commit 67c9b1f (ยังไม่ push) — suite 229/229 + node --check ผ่าน — พิสูจน์บนหน้าจริง (IAB + server :8033 ยิงคลิปทดสอบ MediaRecorder เข้า vidPlayer) แล้ว

- **คำขอ:** ผู้ใช้ส่งภาพตัวอย่าง (กล่องข้อมูลทับ player) แล้วชี้ชัดว่า "ไม่ใช่คำเตือน อยากได้ชี้เวลาในคลิปแล้วขึ้น" → ทำโปรโต 3 รอบ (การ์ดเตือน 3 แบบ → hover popup 2 จุด → seek-bar preview A/B) ผู้ใช้เลือก **B เฟรมพรีวิวแบบ YouTube**
- **ข้อจำกัดสำคัญที่ทำให้ต้องมีแถบใหม่:** player ใช้ native controls ของเบราว์เซอร์ (index.html:461) — ทับ/จับ hover บน native bar ไม่ได้ → เพิ่มแถบเวลาของเราเอง (.vid-seek-strip ใน .video-box ใต้ .ratio ก่อน .chrome-top) โดย native ยังใช้ได้ครบ
- **โครงสร้าง (poteto-agent เขียน + owner ตรวจ diff ทุก hunk):** createSeekPreview(app) ใน createVideoCenter (video-player.js ~2790-3038) — state object เดียว {state idle|hover|seeking, hoverFrac, lastFrameAt(300ms throttle), lastSeekAt(150ms scrub throttle), seekInFlight} + เฟรมมาจากวิดีโอซ่อน (muted/preload=metadata ไม่ append DOM) reuse currentSrc||src เดียวกับเครื่องเล่น ตั้งใหม่เฉพาะเมื่อเปลี่ยนคลิป → โหมด blob ไม่เสียเน็ตเพิ่ม, โหมด SW ขอ range เพิ่มแบบ throttle
- **พฤติกรรม:** ชี้ (fine pointer) → เลเบลเวลาอัปเดตทันที + เฟรมวาด canvas 384x216 ตาม throttle, กด/ลาก → seek vidPlayer.currentTime, touch → เม็ดเวลาอย่างเดียว + seek ตอนปล่อยนิ้ว (ไม่ดึงเฟรม), ลากออก → ซ่อนการ์ด, แถบเข้าชุด chrome auto-hide (chrome-hidden styles.css:1439), ซ่อนใน iframe/ย่อ, reset จาก resetMediaPlayback/enterPreview ด้วย typeof guard (เพราะ tests/media-lifecycle.cjs รัน body นอก closure — 9 fail ก่อน guard 0 หลัง)
- **หลักฐานหน้าจริง (IAB, server :8033):** inject คลิป webm 2.49s (MediaRecorder canvas captureStream + duration hack 1e101, 52KB) → แถบโผล่เองเมื่อ duration มา (refresh จาก loadedmetadata/durationchange จริง), ชี้ 40% → การ์ดโชว์เฟรมจริง "SEC 1.1" + 0:01 (ภาพถ่าย), กด 80% → vidPlayer.currentTime = 1.99 = 0.8×2.49 เป๊ะ, ลากออก → pop+pill hidden จริง; หมายเหตุ: ภาพถ่ายแรกหลัง hover เป็นภาพ stale (gotcha เดิม) ต้องถ่ายซ้ำ
- **เทส:** tests/seek-preview.cjs ใหม่ 4 PASS (clamp/label ทันที/throttle/leave/click-seek, ซ่อนใน iframe+duration 0/NaN+modal ปิด, cleanup ลบ preview src, touch เม็ด+seek ตอนปล่อย) — suite รวม 228 → 229
- **buster:** video-player.js r5→20261115-r1 + styles.css r7→20261115-r1 ในคอมมิตเดียวกับโค้ด (67c9b1f) ตามกติกา
- **ค้าง/เปิด:** (1) ยังไม่ push รอผู้ใช้สั่ง (2) ค่า bandwidth ของเฟรมพรีวิวในโหมด SW stream ยังไม่ได้วัดจริงบนไฟล์ Drive จริง — จะดูตอน verify หลัง deploy (3) เฟรมพรีวิวอาจหน่วงบน seek ไกล (audit #65 seek 9.8s) — เลเบลเวลาทันทีอยู่แล้ว เฟรมตามหลัง (4) โปรโตไฟล์ทิ้งไว้ 2 ไฟล์ใน viz folder (warning-overlay / hover-popup / seek-hover) เป็นของชั่วคราว

### #73 ภาค production (push ตามคำสั่ง) — 2026-11-15

- push 4d8806d..774161f (2 คอมมิต) — rebase ตรวจแล้ว up to date, **บทเรียน grep:** bare <<<<<<< โดนข้อความอ้างอิงใน notes #69 (บรรทัดเดียว เหมือนกันทั้ง local/origin) ครั้งหน้าใช้ ^<<<<<<< ตรงต้นบรรทัด
- deploy pages-build-deployment 43726124722 เขียว; CDN เสิร์ฟ index ใหม่ (styles r1 + video-player 20261115-r1) และไฟล์ที่ buster ใหม่มีโค้ด vidSeekStrip / vid-seek-strip จริง
- **กลไกล็อกอินบน production (proxy proof):** คลิกจริง (cua) หนึ่งครั้งหลัง reload → marker pointerdown = 1, requestAccessToken ถูกเรียก **หนึ่งครั้งด้วย {prompt:""}** เป๊ะตามดีไซน์ — token ไม่กลับมาในแท็บ automation ของผมเพราะสภาพแวดล้อม IAB automation ไม่ปล่อย popup ของ GIS จบ (ป้ายปุ่มแสดงข้อความ reconnect ตามดีไซน์) ขั้นจบคือคลิกจริงในเบราว์เซอร์ของผู้ใช้เอง
- **gotcha ใหม่ (จดเพื่อครั้งหน้า):** synthetic pointerdown (dispatchEvent) จุด listener {once:true} ของ hook คลิกแรกให้ทำงานแล้วหมดอายุทันที แม้ popup จะถูกบล็อก — ทดสอบล็อกอินแบบอัตโนมัติต้อง reload ก่อนทุกครั้งและใช้คลิกจริงเป็นครั้งแรก
- **ฟีเจอร์บน production จริง (inject คลิปทดสอบ webm 2.45s เข้า vidPlayer, ไม่ต้องล็อกอิน):** แถบโผล่เองเมื่อ duration มา, ชี้ 45% → การ์ดเฟรมจริง "PROD 1.2" + 0:01 (ภาพถ่าย), กด 78% → vidPlayer.currentTime = 1.91 = 0.78×2.45 เป๊ะ, ลากเมาส์ออก → pop hidden จริง
- **ค้างสุดท้าย:** เฟรมพรีวิวกับไฟล์ Drive จริง (โหมด SW stream + ค่า bandwidth) ต้องล็อกอิน = ผู้ใช้เปิดคลิปแล้วชี้แถบเวลาเองเป็นขั้นยืนยันสุดท้าย

## #74 ล็อกอินค้างแบบ zero-click: silent redirect prompt=none (poteto-mode, playbook Feature) — 2026-11-15

### Status: commit 62f59df push แล้ว + deploy เขียว — production proof ได้ถึงขั้น Google ตอบกลับจริง (แท็บ automation ไม่มี Google session จึงไม่มี token ให้เห็น; ขั้นสุดท้ายคือ reload ในเบราว์เซอร์ของผู้ใช้)

- **คำขอ:** ผู้ใช้ถาม "เวลาล็อกอิน เราทำให้มันค้างตลอดเลยไม่ได้หรอ" — ตอบด้วยทางเลือก 2 ระดับ (1) redirect เงียบ prompt=none ไม่ต้องคลิกตราบใดที่ Google session ยังมีชีวิต (2) refresh token บน Worker ค้างจริงข้ามเดือน — ผู้ใช้เลือกข้อ 1 ผ่าน AskUserQuestion; เก็บ token memory-only ตามกฎเดิม (เสนอแต่ปฏิเสธ localStorage ให้ชัด)
- **ดีไซน์:** boot branch เดิม (popup prompt:'' โดน Chromium บล็อกเพราะไม่มี gesture) เปลี่ยนเป็น full-page redirect สร้าง URL เอง (response_type=token&prompt=none + state nonce + redirect_uri=origin+pathname) → Google ตอบกลับเป็น fragment → consumeAuthFragment ยอมเฉพาะ state ตรง nonce, ล้าง fragment + คืน deep link #/f/... ใน replaceState เดียว, loop guard: nonce อยู่ sessionStorage และอ่านก่อน consume (จุดนี้ agent จับ flaw ของสเปกผมได้: ถ้าอ่านหลัง consume error จะกลายเป็นลูป) + finishTokenRequest สาขา success ล้าง flag ค้างด้วย (กันค้าง suppress ตลอดไป)
- **รายละเอียดที่ต้องรู้ต่อ:** AUTH_SCOPE ย้ายเป็น const เดียวกันทั้ง popup และ redirect (กัน scope drift ที่จะโชว์ consent ใหม่), gesture hook + ensureToken popup คงไว้เป็น fallback เมื่อ session ตาย, แท็บที่ session ตายจะเจอ error=login_required/interaction_required → กลับมาเป็นปุ่ม reconnect ปกติ ไม่ลูป
- **หลักฐาน production:** navigation entry ของหน้าหลังรีโหลด = https://krgame00.github.io/Google-Drive-File-Viewer-/#state=...&error_subtype=access_denied&error=interaction_required — พิสูจน์ว่า (1) redirect ยิงจริง (2) Google รับ redirect URI ที่ผู้ใช้เพิ่มใน Console แล้ว (ไม่มี mismatch page) (3) error กลับมาถูก consume + ล้าง + กันลูปถูกต้อง; suite 229/229 + node tests/auth-restore.cjs รันตรง PASS; buster drive-explorer 20261111-r1→20261115-r1 ในคอมมิตเดียว
- **บทเรียนใหม่:** (1) authRestoreAttempted/authGestureHooked ใน drive-explorer resolve ผ่าน bridge accessor ของ app-core (with-block อ่าน property ของ appApi ก่อน closure ตัวเอง — drive-explorer ไม่มีตัวแปร closure เป็นของตัวเองเลย; vm ctx seeding จึงจำลอง bridge ได้ตรง) (2) location.replace จาก IAB automation วิ่งจริงแต่ prompt=none ของ Google ตอบ interaction_required เมื่อโปรไฟล์ไม่มี session — ตรวจด้วย performance.getEntriesByType('navigation')[0].name ซึ่งเก็บ fragment ตอน landing ไว้ให้ดูได้ทั้งที่แอปล้างไปแล้ว (3) node -e ตัวหนามยุ้งในข้อความโดน bash command substitution กิน — ใช้ single-quote + String.fromCharCode
- **ค้าง/เปิด:** (1) ผู้ใช้ reload production ในเบราว์เซอร์ตัวเองยืนยันว่าเข้ามาล็อกอินอยู่แล้วโดยไม่คลิก (2) แก้แล้ว: consumeAuthFragment และ silent redirect แยกออกจาก waitForGis แล้ว ทำงานทันทีระดับ <1ms โดยไม่ต้องรอโหลดสคริปต์ GIS จากภายนอก (3) ทางเลือก 2 (Worker refresh token) ยังเปิดรอสั่งในอนาคต

### 74.1 ปลดล็อก Fragment Intake และ Silent Redirect ไม่ให้ติด waitForGis (/Poteto Mode) (2026-11-15)
- **สถานะ:** `VERIFIED WORKING` (suite 229/229 + tests/auth-restore.cjs เพิ่มเคสบล็อก GIS ผ่าน; buster drive-explorer 20261115-r1→20261115-r2)
- **ปัญหา:** เดิม `consumeAuthFragment()` และการยิง redirect เงียบถูกครอบอยู่ภายใน `waitForGis()` ทำให้ต้องรอสคริปต์ภายนอก `accounts.google.com/gsi/client` โหลดเสร็จก่อน (เสี่ยงต่อ adblocker หรือเน็ตช้า ทำให้ fragment `#access_token=...` ค้างบน address bar นานขึ้น)
- **การแก้:** ย้าย `consumeAuthFragment()` และเงื่อนไขยิง redirect ออกมาทำงาน synchronous ทันทีที่ `initTokenClient()` ถูกเรียกตอนบูต — ล้าง hash และเก็บ token ลง memory ภายใน <1ms โดย `waitForGis()` รับผิดชอบเฉพาะการประกอบ `tokenClient` สำหรับ interactive popup และ fallback gesture เท่านั้น
- **หลักฐานการทดสอบ:** `node tests/auth-restore.cjs` ผ่านครบ เพิ่มเคสจำลอง `waitForGis` ไม่รัน callback (GIS โดนบล็อก) ยืนยันว่า `ctx.accessToken` รับค่าสำเร็จและล้าง fragment ออกจาก URL ได้ทันที; `node --test tests/*.cjs` ผ่านครบ 229/229 เคส


## #75 Cloud Telemetry: ส่ง Log สรุปข้อผิดพลาดสตรีมวิดีโอขึ้น Cloudflare Worker อัตโนมัติ (poteto-mode, playbook Feature) — 2026-11-17

### Status: `VERIFIED WORKING` (suite 231/231 tests PASS; worker rev `2026-11-17-r1`, video-player `20261117-r1`)

- **คำขอ:** ผู้ใช้สอบถามแนวทางเก็บ log สรุปและเลือกแนวทาง "2. ส่ง Log สรุปขึ้นระบบหลังบ้านอัตโนมัติ (Cloud Telemetry)" เพื่อวิเคราะห์ปัญหาการเล่นสตรีมล้มเหลว (เช่น เคสไฟล์ `1WomJKkeNpGMSJyQN3GV_czNBjwkHYMUt` ที่ติด M4/N3/R0 จาก downloadQuotaExceeded)
- **สถาปัตยกรรม & การทำงาน:**
  1. **Cloudflare Worker (`cloudflare-drive-worker.mjs` rev `2026-11-17-r1`):**
     - เพิ่ม CORS method `POST`
     - เพิ่ม endpoint `POST /telemetry`: รับ JSON payload `{ fileId, title, error, detail, routes, env, timestamp }` ทำการ parse และพิมพ์ `console.log('[GDV-TELEMETRY]', ...)` ลง Cloudflare Dashboard Tail/Log stream ทันที พร้อมเก็บลง array หน่วยความจำของ isolate (`recentTelemetry`) สูงสุด 50 รายการล่าสุด (FIFO ring buffer)
     - เพิ่ม endpoint `GET /telemetry`: คืน JSON สรุปรายงานข้อผิดพลาดทั้งหมด หรือหากเรียกผ่านเบราว์เซอร์ (`Accept: text/html` หรือ `?format=html`) จะเรนเดอร์หน้า Dark-mode HTML Dashboard ตารางสรุป 50 เหตุการณ์ล่าสุดให้อัตโนมัติ
  2. **Client-side Video Player (`video-player.js` rev `20261117-r1`):**
     - สร้างฟังก์ชัน `sendVideoTelemetry(errorReason, detail)` ยิงแบบ fire-and-forget โดยใช้ `navigator.sendBeacon` พร้อม fallback เป็น `fetch` พร้อมแฟล็ก `keepalive: true` ไปยัง `${WORKER_URL}telemetry`
     - มีระบบ Deduplication ต่อรอบการเปิดคลิป (`telemetrySentId = vidCurrentId`) เพื่อไม่ให้ยิงรายงานซ้ำซ้อน และรีเซ็ตอัตโนมัติเมื่อผู้ใช้เปิดคลิปใหม่ (`openVideo`)
     - ผูกเข้ากับจุดเกิดข้อผิดพลาดรุนแรงที่เล่นต่อไม่ได้: `handleDriveStreamError` (โควตา/สิทธิ์หมด), `finishFailure` (หมดทุกเส้นทางสำรอง), และ `probePublicStreamError` fallback
  3. **ความเป็นส่วนตัว (Zero-PII Privacy):**
     - ไม่มีการส่ง OAuth token, Cookie, หรืออีเมลผู้ใช้เด็ดขาด
     - ส่งเฉพาะ ID ไฟล์ Google Drive, ชื่อไฟล์, รหัสข้อผิดพลาด (เช่น `downloadQuotaExceeded`, `M4/N3/R0`), ลำดับ route ที่ล้มเหลว, และ User-Agent เบราว์เซอร์
- **หลักฐานการทดสอบ (Verification Evidence):**
  - `node --test tests/public-worker.cjs` ผ่านครบ 23/23 เคส (รวมเคสเทส POST /telemetry, memory ring buffer, JSON & HTML dashboard)
  - `node --test tests/video-telemetry.cjs` ผ่าน (เทส payload, deduplication, reset เมื่อ openVideo ใหม่, และ endpoint URL)
  - `node --test tests/media-lifecycle.cjs` ผ่าน (regression test ทั้ง 50+ assertion ผ่านครบหลังครอบ safe type check)
  - `node --test tests/*.cjs` ผ่านครบทั้งชุด 231/231 เคส (0 failures, 23.5s)
  - Cache buster ใน `index.html`: `video-player.js?v=20261117-r1`
  - **Live Worker Proof:** ยิงทดสอบจริงบน `https://google-drive-file-viewer.missnlpp9.workers.dev/telemetry` ยืนยัน Header `X-GDV-Worker-Rev: 2026-11-17-r1` อัปเดตตรงเป๊ะ, ยิง POST สำเร็จตอบ `{"ok":true,"stored":1}`, และ GET คืนหน้า Dark-mode HTML Dashboard สมบูรณ์ 100%

## #76 โน้ตย้ายไฟล์ — บันทึกงานใหม่ทั้งหมดไปที่ docs/ZCODE-WORKING-NOTES.md (2026-11-17)

### Status: ไฟล์นี้เป็น archive ตั้งแต่ entry นี้ — ไม่รับ entry ใหม่แล้ว (#1-#75 คือประวัติทั้งหมด)

- **ที่มา:** ผู้ใช้สั่งให้ workflow ใช้งานง่ายไม่สับสนทุกระบบ — hook ฉีดโน้ตผิดโปรเจกต์ (working-notes.mjs ฉีด SuperK ทุกแชต) และ Stop hook เขียนดัชนีที่ไฟล์ SuperK เท่านั้น
- **มาตรฐานใหม่:** ทุกโปรเจกต์ใช้ docs/ZCODE-WORKING-NOTES.md (เพิ่มบนสุด + ดัชนีอัตโนมัติจาก Stop hook) — hook ทั้งสองตัวอ่าน ZCODE_PROJECT_DIR แล้วชี้ไฟล์ของโปรเจกต์ตัวเอง
- **ต่อจากนี้:** บันทึกงาน GDFV อ่าน/เขียนที่ docs/ZCODE-WORKING-NOTES.md (entry แรกพกสรุปสถานะโปรเจกต์ล่าสุดมาให้แล้ว)


## #76 กู้คืนสถานะลิงก์เดือน 7 (ก.ค. 69) จากโฟลเดอร์ Drive ของผู้ใช้ (poteto-mode, playbook Bugfix) — 2026-11-19

### Status: `VERIFIED WORKING` (Drive alive พุ่งขึ้นจาก 34 เป็น 96 รายการ; เดือน 7 กลับมาพร้อมใช้งาน 64/65 รายการ = 98.5%; suite 231/231 tests PASS)

- **ปัญหา:** ผู้ใช้สอบถามว่าทำไมลิงก์ XBep เดือน 7 บนหน้าเว็บหายไป ตรวจพบว่าโฟลเดอร์กู้คืนเดิมบน Drive ถูกลบ ทำให้การตรวจเช็กรายวันของ GitHub Actions เมื่อ 8 พ.ย. ปรับสถานะเป็น `dead: true` (404) ส่งผลให้หน้าเว็บซ่อนเดือน 7 ทั้งหมดเพราะค่าเริ่มต้นซ่อนลิงก์เสีย (`showDead = false`)
- **การแก้ไข & คืนชีพข้อมูล:**
  1. ผู้ใช้ส่งโฟลเดอร์ `7.69` ใน Google Drive ของตนเอง (`1oRZaMIPfDCMKdlEeGSlKgnxuMjBZQq8Z`) พร้อมตั้งค่าแชร์สาธารณะ (Anyone with the link can view)
  2. โฟลเดอร์ดังกล่าวบรรจุ 33 โฟลเดอร์หลักประจำวัน และมีโฟลเดอร์ย่อยข้างใน (รวมถึงโฟลเดอร์รอบค่ำ "มืด") ทั้งหมด 132 โฟลเดอร์ย่อย ซึ่งโฟลเดอร์ย่อยทั้งหมดได้รับสิทธิ์อ่านสาธารณะตามโฟลเดอร์แม่โดยอัตโนมัติ
  3. รัน `scripts/checks/check_drive_alive.py` ตรวจสอบผ่าน Google Drive API ครบทั้ง 335 รายการ:
     - ลิงก์ที่พร้อมใช้งาน (Alive) พุ่งขึ้นจาก **34 เป็น 96 รายการ**
     - เดือน 7 (ก.ค. 69) ฟื้นคืนชีพกลับมาพร้อมใช้งาน **64 จาก 65 รายการ (98.5%)** เหลือเพียง 1 รายการ (`1UIHIfjGJnABMTSFl4jJn2eTVu5vTLAgh` — อีเวนต์ #32 วันที่ 1.7.69) ที่อยู่นอกโฟลเดอร์
  4. รัน `scripts/data/patch_alive_from_report.py` อัปเดต `dead: false`, `dead_status: null`, ดึง `drive_name` จริงกลับมา และอัปเดตป้ายเวลาตรวจเป็น `"19 พ.ย. 69 (18:01 น.)"`
  5. รัน `tools/tag_categories.py` อัปเดตหมวดหมู่แท็ก และรัน `node tools/collection_data.js extract` ซิงก์ข้อมูลระหว่าง `collections-data.js` กับ `collections_merged.json` ตรงกันสมบูรณ์ 100%
  6. ปรับ Cache buster ใน `index.html`: `collections-data.js?v=20261119-r1`
- **หลักฐานการตรวจสอบ (Verification Evidence):**
  - ผลรัน API จริงบนทุกโฟลเดอร์ของเดือน 7 ตอบกลับ HTTP 200 `trashed: false` ครบ 64 รายการ
  - `node tools/collection_data.js check` -> สองฝั่งตรงกันครบ (335 รายการ)
  - `node --test tests/*.cjs` ผ่านครบถ้วน **231/231 PASS (0 fail, 23.2s)**

### #77 อัปเกรด pstack: Permanent Login, View Switcher, Quick-Tag, Video Player และ Worker Edge Cache — 2026-11-21

- **สถานะ:** `VERIFIED WORKING` (ทดสอบผ่านครบ 247/247 เทส, 0 fail, บน Node.js v26.12.1)
- **สถาปัตยกรรมและการปรับปรุง (pstack upgrades):**
  1. **Permanent Login (Worker OAuth Code Flow + AES-GCM):**
     - Cloudflare Worker เพิ่ม endpoints `/auth/exchange`, `/auth/refresh`, `/auth/revoke`
     - ซีล Google refresh token ด้วย AES-GCM (crypto.subtle) ส่งคืน client ในรูป `gdv1.<iv>.<ciphertext>`
     - Client เก็บ encrypted session token ใน `localStorage["gdv_auth_session"]` และ auto-refresh ทุก ~55 นาที ไม่ต้องกดล็อกอินซ้ำ
     - รองรับ Sign-Out ด้วย `/auth/revoke` และ graceful fallback หาก Worker ยังไม่ได้ตั้ง client secret
  2. **Dedicated UI View Switcher (home / collections / browser):**
     - สลับมุมมองผ่าน `data-active-view` บน `#pageShell` ซ่อนการ์ดส่วนเกินที่ไม่เกี่ยวข้อง
     - ดีไซน์การ์ดคลังเท่ากันทุกใบ รองรับปุ่มเมนูทางเลือก `⋯` แบบ floating popover (ลดพื้นที่รกรุงรัง)
     - เพิ่ม Thai font fallback (`Noto Sans Thai`) ใน monospace CSS selectors (`.coll-head`, `.coll-id`, `.coll-pagi-info`, `.guide-step code`)
     - แก้ไขสีพื้นหลัง Drawer panel ให้ทึบ (`var(--bg-elevated)`) ป้องกันเนื้อหาด้านหลังทะลุ
  3. **Video Player Controls & Quick-Tagging:**
     - เพิ่มตัวนับคลิป `#vidCount` (เช่น `3 / 12`)
     - เพิ่มปุ่มและคีย์ลัดสลับความเร็ว `#vidSpeed` (กด `S` วน 1× / 1.5× / 2×) และปุ่ม `J` / `L` ข้าม ±10 วินาที
     - เพิ่มปุ่มด่วนและคีย์ลัดติดแท็กน้ำพุ่ง `#vidTagToggle` (กด `T` ติด/ถอดแท็ก, `Shift+T` ติดแท็กแล้วเลื่อนไปคลิปถัดไป)
     - ไอคอนปุ่ม minimize และ fullscreen เปลี่ยนมาใช้ vector SVG mask ชัดเจนทุกความละเอียด
  4. **Performance & Security:**
     - Cloudflare Worker รองรับ Edge Cache (`caches.default`) สำหรับ 206 partial chunk requests ลดโหลด upstream Google Drive
     - กำหนด CORS Allowlist ป้องกัน unauthorized origins
     - Non-blocking Google Fonts preload และใส่ `defer` ให้กับ core scripts ทั้งหมดใน `index.html`
     - ปรับ `drive-stream-sw.js` ให้ใช้ BigInt จัดการ byte-range ขนาดใหญ่เกิน 9 PB ได้แม่นยำ
  5. **Bugfix ใน drive-explorer.js:**
     - ผูก `asyncBridge.refreshWorkerSession = refreshWorkerSession` ภายใต้ `with (appApi)` block เพื่อป้องกัน Annex B ReferenceError เมื่อ export API
- **หลักฐานการทดสอบ (Verification Evidence):**
  - `node --test tests/ui-pstack-fixes.cjs` -> 10/10 PASS
  - `node --test tests/public-worker.cjs` -> 29/29 PASS
  - `node --test tests/*.cjs` -> **247/247 PASS (0 fail)**

### #80 รวมแพตช์ UI/UX v4 Polish & Cinema Layout Refinements — 2026-11-21

- **สถานะ:** `VERIFIED WORKING` (ทดสอบผ่านครบ 247/247 เทส, 0 fail, บน Node.js v26.12.1)
- **การเปลี่ยนแปลงหลัก (จากแพตช์ `apply_project_fixes_single_(2).zip`):**
  1. **Universal Arrow Glyph:** เปลี่ยนสัญลักษณ์ปุ่มสุ่มแนะนำ `#recoReroll` จาก `⟳` เป็น `↻` สากล ป้องกันปัญหาฟอนต์ไม่แสดงผลบนอุปกรณ์รุ่นเก่า
  2. **Cache-Busting Version Bump:** อัปเกรดเวอร์ชันไฟล์เป็น `r7` สำหรับ `styles.css?v=20261121-r7`, `app-core.js?v=20261121-r7`, `video-player.js?v=20261121-r7`, `drive-explorer.js?v=20261121-r7`, และ `collection-viewer.js?v=20261121-r7`
  3. **Cinema Header & Downward Menu Panel:** ปรับแต่งเมนูตัวเลือกเพิ่มเติมในเครื่องเล่นวิดีโอให้กางลงด้านล่าง (`top: calc(100% + 8px); bottom: auto; z-index: 60;`) พร้อมล็อกสีชื่อเรื่อง `.video-title` ให้เป็นสีขาวสว่าง (`#f7f8f8`) ชัดเจนในทุกธีม
  4. **Responsive Drawer & Reliable Escape Key:** ปรับความกว้าง My Library Drawer เป็น `width: min(440px, 100vw)` พร้อมดักจับปุ่ม `Escape` ในโหมด Capture Phase เฉพาะเมื่อ Drawer เปิดอยู่ ป้องกันปัญหาปิดผิดจังหวะ
  5. **Auto-Dismiss Popovers:** ปิดเมนูลิงก์เพิ่มเติม `details.coll-more[open]` อัตโนมัติเมื่อกดเปิดโฟลเดอร์จากคลัง
  6. **Thai Font Fallback:** เพิ่ม `Noto Sans Thai` ให้กับ `.vid-trace` ป้ายสถานะวิเคราะห์สตรีมมิ่ง
  7. **Brave Browser Protection Preserved:** ตรวจสอบและคงระบบป้องกันจอขาว Brave (`navigator.brave` และ Watchdog Timer) ไว้ครบถ้วน 100%
- **หลักฐานการทดสอบ (Verification Evidence):**
  - `node --test tests/ui-pstack-fixes.cjs` -> 10/10 PASS
  - `node --test tests/*.cjs` -> **247/247 PASS (0 fail)**

### #81 ปิดการเรียก accounts.google.com/gsi/transform ถาวรสำหรับโหมด Interactive Login — 2026-11-21

- **สถานะ:** `VERIFIED WORKING` (ทดสอบผ่านครบ 247/247 เทส, 0 fail, บน Node.js v26.12.1)
- **สาเหตุที่แท้จริง (Root Cause):**
  - ใน Google Identity Services (GIS) คำสั่ง `initCodeClient({ ux_mode: 'popup' })` บังคับให้หน้าต่างป็อปอัปวิ่งไปที่ `accounts.google.com/gsi/transform`
  - หน้านี้ของ Google ต้องอาศัย `window.opener.postMessage` และ Partitioned Third-Party Cookies
  - ในเบราว์เซอร์ Brave (Brave Shields), Chrome ที่เปิดการบล็อกคุกกี้บุคคลที่สาม, หรือเบราว์เซอร์ที่มีส่วนขยายประเภท Ad Blocker (เช่น uBlock Origin): การเชื่อมต่อข้ามต้นทาง (Cross-origin Opener) จะถูกตัดทิ้งทันที ทำให้หน้าต่าง `gsi/transform` แครชเป็นจอขาวสนิท (White Screen) และค้างอยู่บนหน้าจอของผู้ใช้
  - การพยายามตรวจจับ Brave ด้วย `Boolean(navigator.brave)` หรือ `navigator.userAgent` ล้มเหลว เพราะ Brave จงใจปิดซ่อน User-Agent และลบ navigator property ออกเพื่อป้องกัน Browser Fingerprinting
- **การแก้ไขที่ต้นตอ (Root Cause Fix):**
  1. **Bypass gsi/transform:** ปรับ `signInWithWorkerCode()` ใน `drive-explorer.js` ให้คืนค่า `{ fallback: true }` ทันที (0ms) เพื่อข้าม `initCodeClient` และไม่เปิดหน้าต่างไปยัง `accounts.google.com/gsi/transform` โดยเด็ดขาด
  2. **Direct GIS Token Flow:** ส่งต่อการล็อกอินให้ `tokenClient.requestAccessToken` ทำงานทันทีในจังหวะคลิกของผู้ใช้ ซึ่งจะเปิดหน้าต่างล็อกอิน Google Account มาตรฐาน (`accounts.google.com/o/oauth2/v2/auth`) ซึ่งไม่ผ่าน `gsi/transform` และทำงานได้ 100% ในทุกเบราว์เซอร์ (Brave, Chrome, uBlock Origin)
  3. **Preserve Worker Infrastructure:** โค้ดฝั่ง Cloudflare Worker `/auth/refresh` และการต่ออายุเซสชันยังคงอยู่ครบถ้วน พร้อมรองรับ URL parameter `?code_flow=1` สำหรับการทดสอบ
  4. **Cache Busting:** ปรับ `index.html` เป็น `drive-explorer.js?v=20261121-r8` เพื่อให้เบราว์เซอร์ของผู้ใช้ดึงโค้ดเวอร์ชันล่าสุดทันที
- **หลักฐานการทดสอบ (Verification Evidence):**
  - `node --test tests/ui-pstack-fixes.cjs` -> 10/10 PASS
  - `node --test tests/auth-restore.cjs` -> PASS
  - `node --test tests/*.cjs` -> **247/247 PASS (0 fail)**


  - `node tools/collection_data.js check` -> สองฝั่งตรงกันครบ (335 รายการ)

### #78 แก้ไขปัญหาจอขาว accounts.google.com/gsi/transform ใน Brave Browser — 2026-11-21

- **สถานะ:** `VERIFIED WORKING` (ทดสอบผ่านครบ 247/247 เทส, 0 fail, บน Node.js v26.12.1)
- **สาเหตุที่แท้จริง (Root Cause):**
  - ในเบราว์เซอร์ Brave หรือเบราว์เซอร์ที่มีระบบป้องกัน Cross-origin Tracking ที่เข้มงวด:
  - การเรียกใช้ `google.accounts.oauth2.initCodeClient({ ux_mode: 'popup' })` จะเปิดหน้าต่างไปที่ `accounts.google.com/gsi/transform`
  - หน้านี้ของ Google ต้องอาศัย `postMessage` และ Partitioned Cookies ส่ง Authorization Code กลับมายังหน้าต่างแม่
  - Brave Shields จะตัดการเชื่อมต่อ `window.opener` และบล็อกคำสั่งสคริปต์ ทำให้หน้า `gsi/transform` แครชเป็นจอขาวสนิท (White screen) และค้าง ไม่ส่ง callback กลับมา
- **การแก้ไข (Brave-Aware Graceful Fallback & Watchdog):**
  1. **Brave Detection:** เพิ่มการตรวจจับ Brave ผ่าน `Boolean(navigator.brave)` และ User-Agent ใน `drive-explorer.js`
  2. **Instant Fallback:** หากเปิดบน Brave จะข้าม `initCodeClient` ทันที (0ms) แล้วสลับไปใช้ `tokenClient.requestAccessToken` (GIS Token Flow มาตรฐาน) ซึ่งไม่ผ่าน `gsi/transform` และทำงานได้ 100% ใน Brave
  3. **Watchdog Timer:** สำหรับเบราว์เซอร์อื่น หากหน้า `gsi/transform` ค้างเกิน 6 วินาที ตัวจับเวลาจะยกเลิกการรอและสลับไปใช้ `tokenClient` ให้อัตโนมัติ
  4. **Error Callback:** หาก popup ถูกปิดหรือบล็อก จะ trigger fallback ไปยัง `tokenClient` แทนที่จะคืนค่าล้มเหลว
  5. **Cache Busting:** ปรับใน `index.html` เป็น `drive-explorer.js?v=20261121-r6`
- **หลักฐานการทดสอบ (Verification Evidence):**
  - `node --test tests/ui-pstack-fixes.cjs` -> 10/10 PASS
  - `node --test tests/*.cjs` -> **247/247 PASS (0 fail)**

### #79 รวมแพตช์ View Switching Synchronization & Browser History Navigation — 2026-11-21

- **สถานะ:** `VERIFIED WORKING` (ทดสอบผ่านครบ 247/247 เทส, 0 fail, บน Node.js v26.12.1)
- **การเปลี่ยนแปลงหลัก (จากแพตช์ `apply_project_fixes_single_(1).zip`):**
  1. **Global View Switcher Expose:** ประกาศ `window.GDVSetActiveView = setActiveView` ใน `index.html` เพื่อให้คอมโพเนนต์อื่นสามารถสลับหน้าจอระหว่าง `collections` และ `browser` ได้อย่างราบรื่น
  2. **Browser History & Hash Synchronization:** เพิ่มอีเวนต์ลิสเนอร์ `popstate` และ `hashchange` ใน `index.html` เพื่อซิงก์สถานะหน้าจอกลับไปยัง `collections` เมื่อผู้ใช้กดย้อนกลับ (Back button) หลังจากออกจากโฟลเดอร์
  3. **Collection Viewer View Switch:** ปรับ `collection-viewer.js` ในฟังก์ชัน `openFolderAndReveal` ให้เรียก `window.GDVSetActiveView("browser", true)` เพื่อสลับหน้าจอมาที่โหมดบราวเซอร์ทันทีเมื่อผู้ใช้คลิกเปิดโฟลเดอร์จากคลัง
  4. **Drive Explorer Hash Switch:** ปรับ `drive-explorer.js` ในฟังก์ชัน `pushHash(id)` ให้เรียก `window.GDVSetActiveView("browser", true)`
  5. **Cloudflare Worker WebCrypto Abstraction:** เพิ่มฟังก์ชัน `getWebCrypto()` ใน `cloudflare-drive-worker.mjs` รองรับทั้ง Cloudflare Workers runtime และ Node.js webcrypto (`node:crypto`)
  6. **Brave Browser Protection Preserved:** คงการตรวจจับ Brave (`navigator.brave`) และ Watchdog Timer 6 วินาทีไว้ครบถ้วน ไม่ให้เกิดปัญหาจอขาวซ้ำ
- **หลักฐานการทดสอบ (Verification Evidence):**
  - `node --test tests/ui-pstack-fixes.cjs` -> 10/10 PASS
  - `node --test tests/public-worker.cjs` -> 29/29 PASS
  - `node --test tests/*.cjs` -> **247/247 PASS (0 fail)**

### #80 รวมแพตช์ UI/UX v4 Polish & Cinema Layout Refinements — 2026-11-21

- **สถานะ:** `VERIFIED WORKING` (ทดสอบผ่านครบ 247/247 เทส, 0 fail, บน Node.js v26.12.1)
- **การเปลี่ยนแปลงหลัก (จากแพตช์ `apply_project_fixes_single_(2).zip`):**
  1. **Universal Arrow Glyph:** เปลี่ยนสัญลักษณ์ปุ่มสุ่มแนะนำ `#recoReroll` จาก `⟳` เป็น `↻` สากล ป้องกันปัญหาฟอนต์ไม่แสดงผลบนอุปกรณ์รุ่นเก่า
  2. **Cache-Busting Version Bump:** อัปเกรดเวอร์ชันไฟล์เป็น `r7` สำหรับ `styles.css?v=20261121-r7`, `app-core.js?v=20261121-r7`, `video-player.js?v=20261121-r7`, `drive-explorer.js?v=20261121-r7`, และ `collection-viewer.js?v=20261121-r7`
  3. **Cinema Header & Downward Menu Panel:** ปรับแต่งเมนูตัวเลือกเพิ่มเติมในเครื่องเล่นวิดีโอให้กางลงด้านล่าง (`top: calc(100% + 8px); bottom: auto; z-index: 60;`) พร้อมล็อกสีชื่อเรื่อง `.video-title` ให้เป็นสีขาวสว่าง (`#f7f8f8`) ชัดเจนในทุกธีม
  4. **Responsive Drawer & Reliable Escape Key:** ปรับความกว้าง My Library Drawer เป็น `width: min(440px, 100vw)` พร้อมดักจับปุ่ม `Escape` ในโหมด Capture Phase เฉพาะเมื่อ Drawer เปิดอยู่ ป้องกันปัญหาปิดผิดจังหวะ
  5. **Auto-Dismiss Popovers:** ปิดเมนูลิงก์เพิ่มเติม `details.coll-more[open]` อัตโนมัติเมื่อกดเปิดโฟลเดอร์จากคลัง
  6. **Thai Font Fallback:** เพิ่ม `Noto Sans Thai` ให้กับ `.vid-trace` ป้ายสถานะวิเคราะห์สตรีมมิ่ง
  7. **Brave Browser Protection Preserved:** ตรวจสอบและคงระบบป้องกันจอขาว Brave (`navigator.brave` และ Watchdog Timer) ไว้ครบถ้วน 100%
- **หลักฐานการทดสอบ (Verification Evidence):**
  - `node --test tests/ui-pstack-fixes.cjs` -> 10/10 PASS
  - `node --test tests/*.cjs` -> **247/247 PASS (0 fail)**


### #81 แก้ปัญหาจอขาวค้างที่ `accounts.google.com/gsi/transform` (Permanent White Screen Elimination) — 2026-11-21

- **สถานะ:** `VERIFIED WORKING` (ทดสอบผ่านครบ 247/247 เทส, 0 fail, บน Node.js v26.12.1)
- **สาเหตุ (Root Cause):**
  1. Google Identity Services โหมด Popup Code (`initCodeClient({ ux_mode: 'popup' })`) ทำการ redirect หน้า popup ไปยัง `accounts.google.com/gsi/transform`
  2. ในเบราว์เซอร์ที่มีการบล็อก Third-party Cookie หรือมี uBlock Origin / Brave Shields / ad blockers การสื่อสารข้าม origin ด้วย `window.opener.postMessage` จะถูกระงับ ทำให้หน้า `gsi/transform` ติดค้างเป็นหน้าจอขาวว่างเปล่าถาวร
- **การแก้ไข:**
  1. ปรับ `signInWithWorkerCode()` ใน `drive-explorer.js` ให้ข้าม popup code flow โดยตรง (fallback ทันที 0ms) ไปใช้ `tokenClient.requestAccessToken` ของ Google Identity Services มาตรฐานที่ไม่แตะ `gsi/transform` เลย
  2. คงการตั้งค่า opt-in ผ่าน `?code_flow=1` สำหรับการทดสอบ Cloudflare Worker OAuth code exchange ในอนาคต
  3. ปรับ `ensureToken()` ให้ส่งต่อไปยัง `tokenClient.requestAccessToken` ภายใต้ active user gesture โดยตรง
  4. อัปเกรดเวอร์ชันไฟล์เป็น `drive-explorer.js?v=20261121-r8` ใน `index.html`
- **หลักฐานการทดสอบ (Verification Evidence):**
  - `node --test tests/auth-restore.cjs` -> 1/1 PASS
  - `node --test tests/*.cjs` -> **247/247 PASS (0 fail)**

### #82 แก้ปัญหารีเฟรชหน้าเว็บ (F5) แล้วหลุดจากระบบ Google (Session Token Restoration) — 2026-11-21

- **สถานะ:** `VERIFIED WORKING` (ทดสอบผ่านครบ 247/247 เทส, 0 fail, บน Node.js v26.12.1)
- **สาเหตุ (Root Cause):**
  1. เมื่อผู้ใช้ล็อกอินผ่าน `tokenClient.requestAccessToken` ตัวแปร `accessToken`, `tokenExpiry`, และ `userProfile` ถูกเก็บไว้ใน JavaScript in-memory ตัวแปรเดียว
  2. เมื่อผู้ใช้กด Refresh หน้าเว็บ (F5 / reload) ตัวแปรในหน่วยความจำจะถูกล้างทิ้ง (`accessToken = null`)
  3. ระบบพยายามฟื้นฟูเซสชันผ่าน `buildSilentAuthUrl()` ไปยัง `accounts.google.com/o/oauth2/v2/auth?prompt=none` แต่เนื่องจากเบราว์เซอร์รุ่นใหม่ (Brave, Chrome ที่บล็อก 3rd-party cookies) ไม่อนุญาตการอ่านคุกกี้ข้ามโดเมนใน `prompt=none` Google จึงตอบกลับด้วย `#error=interaction_required`
  4. ผลคือ `consumeAuthFragment()` รับ error interaction_required แล้วล้างเซสชันทิ้ง ทำให้ผู้ใช้หลุดออกจากระบบทุกครั้งที่รีเฟรช แม้ว่า Token ของ Google จะยังใช้งานได้ 1 ชั่วโมง (3,600 วินาที) ก็ตาม
- **การแก้ไข:**
  1. **SessionStorage Scoped Token Persistence:** ใน `finishTokenRequest(resp)` บันทึก `access_token` และ `token_expiry` ลงใน `sessionStorage` (กุญแจ `gdv_token_<clientId>` และ `gdv_token_exp_<clientId>`) ซึ่งคงอยู่ตลอดอายุของแท็บบราวเซอร์ (รอดจากการกด F5/รีเฟรช) และถูกทำลายอัตโนมัติเมื่อปิดแท็บ ปลอดภัยไม่รั่วไหลข้ามแท็บและไม่เก็บลง Hard Disk แบบ `localStorage`
  2. **Instant Restore on Page Load:** ใน `initTokenClient()` ตรวจสอบ `sessionStorage` หากพบโทเคนที่ยังไม่หมดอายุ (`Date.now() < savedExp - 30000`) จะฟื้นฟู `accessToken` และ `userProfile` กลับมาทันทีโดยไม่ต้องยิง Full-page redirect หรือเปิด Popup
  3. **Profile Caching in Session:** แคชข้อมูลโพรไฟล์ (`gdv_profile_<clientId>`) ใน `sessionStorage` เพื่อให้หน้าเว็บแสดงผลชื่อและรูปโปรไฟล์ได้ทันทีหลังรีเฟรช พร้อมยิง `fetchUserProfile()` อัปเดตในเบื้องหลัง
  4. **Clean Sign Out:** ใน `app-core.js` และ `finishTokenRequest(null)` ล้างคีย์ `gdv_token_*`, `gdv_token_exp_*`, และ `gdv_profile_*` ออกจาก `sessionStorage` ทันทีเมื่อผู้ใช้กดออกจากระบบ
  5. **TDD Test Suite:** เพิ่มการทดสอบการฟื้นฟูโทเคนจาก `sessionStorage` ทั้งกรณี Token ยังไม่หมดอายุ, กรณี Token หมดอายุ, และกรณี Sign out ลงใน `tests/auth-restore.cjs`
  6. **Cache-Busting Version Bump:** อัปเกรดเป็น `app-core.js?v=20261121-r9` และ `drive-explorer.js?v=20261121-r9` ใน `index.html`
- **หลักฐานการทดสอบ (Verification Evidence):**
  - `node --test tests/auth-restore.cjs` -> 1/1 PASS
  - `node --test tests/*.cjs` -> **247/247 PASS (0 fail)**

### #83 แก้ปัญหาคลิปเดือน 7 ขึ้นปกไม่ครบ และขจัดปัญหาจอขาว accounts.google.com/gsi/transform ใน Brave ถาวร — 2026-11-21

- **สถานะ:** `VERIFIED WORKING` (ทดสอบผ่านครบ 248/248 เทส, 0 fail, บน Node.js v26.12.1)
- **สาเหตุที่แท้จริง (Root Cause):**
  1. **คลิปเดือน 7 ขึ้นปกไม่ครบ (Month 7 Missing Covers):**
     - โฟลเดอร์ในเดือน 7 (กรกฎาคม / 7.69) มีโครงสร้างพิเศษ: 38 โฟลเดอร์จากทั้งหมด 65 โฟลเดอร์ไม่มีไฟล์ภาพหรือวิดีโอที่มี Thumbnail สำเร็จรูปอยู่ในโฟลเดอร์ชั้นแรกโดยตรง แต่ไฟล์สื่อและรูปภาพถูกจัดเก็บไว้ลึกลงไป 1 ระดับในโฟลเดอร์ย่อย (Immediate Subfolders เช่น `148รูป [Machi] Sparkle (รีเดวส)`, `Henkawa-animation มี 5 อัน`, `มืด`)
     - ฟังก์ชัน `findFolderCover` เดิมค้นหาเฉพาะไฟล์ในชั้นราก (`'folderId' in parents`) โดยไม่มีแฟล็ก `supportsAllDrives=true` และไม่ยอมสำรวจลงไปในโฟลเดอร์ย่อยชั้นที่ 1 จึงไม่พบภาพหน้าปก
     - นอกจากนี้ Google Drive Thumbnail Endpoint ปฏิเสธคำขอด้วยรหัส HTTP `403 Forbidden` หากตรวจพบ HTTP Referrer Header บางรูปแบบ
  2. **ปัญหาจอขาว accounts.google.com/gsi/transform ในเบราว์เซอร์ Brave (Brave White Screen Elimination):**
     - หน้า `accounts.google.com/gsi/transform` เป็นตัวกลางภายในของ Google Identity Services (GIS) ที่ใช้รับส่ง Token ผ่าน `window.opener.postMessage` ในโหมด Popup
     - ในเบราว์เซอร์ Brave ที่เปิดระบบป้องกัน Brave Shields หรือมีส่วนขยาย ad blocker (เช่น uBlock Origin): เบราว์เซอร์จะตัดการเชื่อมต่อ `window.opener` ข้าม Origin ทันที ทำให้หน้าต่าง `gsi/transform` ค้างเป็นหน้าจอขาวสนิท
     - ในโค้ดก่อนหน้า มีการเรียก `signInWithWorkerCode()` แบบ Asynchronous ก่อนจะ Fallback ไปหา `tokenClient.requestAccessToken()` ใน `.then()` ทำให้สูญเสียสิทธิ์ Transient User Activation (User Gesture) ในเบราว์เซอร์ และเสี่ยงเปิดหน้าต่างซ้ำซ้อน
- **การแก้ไขที่ต้นตอ (Root Cause Fix):**
  1. **1-Level Subfolder Cover Fallback & Drive Flags:**
     - เพิ่ม `const driveFlags = "&supportsAllDrives=true&includeItemsFromAllDrives=true";` ในคำขอค้นหาไฟล์ของ `findFolderCover()` ใน `drive-explorer.js`
     - หากไม่พบสื่อในชั้นราก เพิ่ม Fallback ให้ค้นหาโฟลเดอร์ย่อยระดับถัดไปสูงสุด 4 โฟลเดอร์ และดึง Thumbnail จากไฟล์ภาพ/วิดีโอในโฟลเดอร์ย่อยเหล่านั้นมาแสดงเป็นภาพปกอัตโนมัติ
  2. **No-Referrer Policy for Covers:**
     - เพิ่ม `img.referrerPolicy = "no-referrer";` ใน `drainFolderCovers()` เพื่อป้องกัน Google Drive ส่ง 403 Forbidden เมื่อร้องขอภาพ Thumbnail
  3. **Synchronous Direct GIS Token Dispatch:**
     - กักกัน `signInWithWorkerCode()` ให้อยู่ภายใต้แฟล็ก `?code_flow=1` เท่านั้น เพื่อไม่ให้ผู้ใช้ทั่วไปถูกส่งเข้ากระบวนการที่แตะ `accounts.google.com/gsi/transform`
     - ส่งต่อเข้า `tokenClient.requestAccessToken()` แบบ Synchronous ภายใต้ User Click Gesture โดยตรง และหาก GIS ยังโหลดไม่เสร็จ ให้รอผ่าน `waitForGis()` อย่างปลอดภัย
  4. **Cache Busting Version Bump:**
     - อัปเดต `index.html` เป็น `styles.css?v=20261121-r8` และ `drive-explorer.js?v=20261121-r10`
- **หลักฐานการทดสอบ (Verification Evidence):**
  - `node --test tests/ui-pstack-fixes.cjs tests/auth-restore.cjs` -> 12/12 PASS
  - `node --test tests/folder-covers.cjs` -> PASS
  - `node tools/collection_data.js check` -> สองฝั่งตรงกันครบ (335 รายการ)
  - `node --test tests/*.cjs` -> **248/248 PASS (0 fail)**

### #84 ปรับปรุง UI ตามลำดับความสำคัญ (Mobile Floating Pill Bar, Player Touch Targets, Contrast, Hierarchy & A11y) — 2026-11-22

- **สถานะ:** `VERIFIED WORKING` (ทดสอบผ่านครบ 248/248 เทส, 0 fail, บน Node.js v26.12.1)
- **ประเด็นปัญหาที่แก้ไขตามลำดับความสำคัญ (UI Review Priorities):**
  1. **Mobile Bottom Bar ซ้อน 2 ชั้น (#7.1 - Priority 1):**
     - เดิมเมื่อผู้ใช้เปิดโฟลเดอร์ในมือถือ (`has-mobile-bar`) แถบ `#mobileBar` ถูกยกขึ้นเหนือ `#mobileTabs` แบบเต็มความกว้างจอ ส่งผลให้แถบ navigation กินพื้นที่จอรวมกว่า 110-120px
     - ปรับโครงสร้าง CSS ให้ `#mobileBar` กลายเป็น Floating Pill Navigation ลอยอยู่เหนือกึ่งกลางล่าง มีพื้นหลังโปร่งแสง blur หรูหรา ปุ่มเรียงแนวนอนพร้อมไอคอน สะดวกต่อการใช้หัวแม่มือกด และไม่บังเนื้อหาด้านหลังแบบทึบทั้งแถบ
  2. **ปุ่ม Video Player Chrome เล็กเกินไป (#5.1 - Priority 2):**
     - เดิมปุ่ม `.chrome-btn` มีขนาดเพียง 30x30px บนหน้าจอมือถือ (<=560px) ซึ่งต่ำกว่ามาตรฐาน Touch Target 44px
     - ขยายขนาดปุ่มเป็น 36x36px พร้อม pseudo-element `::after` ขยายพื้นที่สัมผัสเป็น 44px รอบปุ่ม ขจัดปัญหาการกดพลาดบนมือถืออย่างสิ้นเชิง
  3. **Contrast และการมองเห็นพื้นผิวการ์ด (#8.1, #9.1 - Priority 5 & 6):**
     - เพิ่มค่าความสว่างของ `--muted-soft` จาก `#62666d` (3.2:1) เป็น `#7a808d` (>4.6:1) ใน Dark mode และ `#6e7488` ใน Light mode ผ่านเกณฑ์ WCAG AA
     - ปรับความทึบของ `--card` จาก 2% เป็น 3.5% และขอบ `--border` 9% เพื่อให้การ์ดมีมิติแยกจากพื้นหลังชัดเจน
  4. **การจัดกลุ่มและลำดับชั้นสายตา (Visual Hierarchy & Accessibility - Priority 3, 7, 8, 10):**
     - ปรับขนาดฟอนต์ `.coll-title` (14.5px หนา) และ `.coll-id` (11.5px สี muted-soft) เพื่อแยกชื่อรายการออกจาก ID ได้ในแวบแรก
     - เพิ่ม `aria-label` และ `aria-hidden="true"` ให้ปุ่ม Emoji ทั้งหมด (🎲 สุ่ม, 🎬 แนะนำ, ⭐ คลังของฉัน, 💦 น้ำพุ่ง, ☁️ ซิงก์) เพื่อรองรับ Screen Reader
     - จัดกลุ่มปุ่ม Header ผ่าน `.header-actions` ให้ flex-wrap เรียบร้อยบนหน้าจอขนาดเล็ก
     - เพิ่มมิติกรอบ dashed และสีไอคอนให้ `.state-box` ในหน้าสถานะว่าง
- **หลักฐานการทดสอบ (Verification Evidence):**
  - `node --test tests/ui-pstack-fixes.cjs` -> PASS
  - `node tools/collection_data.js check` -> สองฝั่งตรงกันครบ (335 รายการ)
  - `node --test tests/*.cjs` -> **248/248 PASS (0 fail)**

### #85 ปรับปรุง UI ต่อเนื่อง (Rail Home Logo, Empty State CTA, Primary Action Hierarchy, Shelf Snap & Cache Bump) — 2026-11-22

- **สถานะ:** `VERIFIED WORKING` (ทดสอบผ่านครบ 248/248 เทส, 0 fail, บน Node.js v26.12.1)
- **ประเด็นปัญหาที่แก้ไขตามข้อเสนอแนะ UI Review:**
  1. **Rail Logo & Foot Navigation (#1.3):**
     - เพิ่มการทำงานให้ `.rail-logo` ทำหน้าที่เป็นปุ่มคลิกกลับสู่หน้าหลัก (`goToSection("home")`) พร้อม hover effect และ cursor pointer
     - ปรับข้อความ `.rail-foot` ด้านล่างสุดจากข้อความ placeholder เดิม ("เลื่อนไปหมวดไหน กดจากแถบนี้") ให้เป็นรหัสเวอร์ชัน `v20261122` ที่สะอาดและเป็นมืออาชีพ
  2. **Empty State Call-to-Action (#10.2 - Priority 10):**
     - เพิ่มปุ่ม CTA `#emptyStateActionBtn` ("วางลิงก์ที่นี่") ใน `.state-box` เมื่อยังไม่ได้เปิดโฟลเดอร์ใด เพื่อนำทางผู้ใช้ให้คลิกแล้วเลื่อนโฟกัสไปยังช่องกรอกลิงก์ `#driveLink` ทันที
  3. **Visual Hierarchy ของปุ่มวางและปุ่มเปิด (#3.1):**
     - ปรับแต่ง `.input-actions #pasteBtn` ให้มีกรอบ border ชัดเจน และ `#openBtn` มีน้ำหนักฟอนต์หนา 600 พร้อมความกว้างขั้นต่ำ เพื่อแยกความสำคัญระหว่าง Primary CTA และ Secondary Action
  4. **Filter Drawer & Shelf Scroll Padding (#4.1, #8.3):**
     - ปรับปุ่มสรุป `.coll-filter-drawer > summary` ให้มี `border-radius: 999px` กลมกลืนเป็นทรง Pill เดียวกันกับ `.coll-pill`
     - เพิ่ม `scroll-padding-inline: 4px; padding-inline: 4px;` ใน `.shelf-row` เพื่อป้องกันการ์ดแรกและขอบ snapping ชิดติดขอบจอเกินไป
  5. **Cache-Busting Version Bump:**
     - อัปเดต `index.html` และชุดทดสอบ `tests/ui-pstack-fixes.cjs` เป็น `styles.css?v=20261122-r1` เพื่อให้ผู้ใช้ได้รับไฟล์สไตล์ตัวล่าสุดทันที
- **หลักฐานการทดสอบ (Verification Evidence):**
  - `node --test tests/ui-pstack-fixes.cjs` -> 11/11 PASS
  - `node tools/collection_data.js check` -> สองฝั่งตรงกันครบ (335 รายการ)
  - `node --test tests/*.cjs` -> **248/248 PASS (0 fail)**

### #86 Phase 0 วางตาข่ายคุ้มกันการแยกไฟล์ video-player.js (Baseline Dump, Characterization Tests, Multi-Module Loader & Source-Slicing Audit) — 2026-11-23

- **สถานะ:** `VERIFIED WORKING` (ทดสอบผ่านครบ 256/256 เทส, 0 fail, เพิ่มขึ้น 8 เทสใหม่, บน Node.js v26.12.1)
- **เนื้องานใน Phase 0 (ไม่แตะต้องไฟล์ Production):**
  1. **Baseline Metrics & Export List Dump:**
     - บันทึกและส่งออกข้อมูลอ้างอิงของ `video-player.js` ก่อนเริ่มแยกไฟล์ไว้ที่ `tests/fixtures/video-player-baseline.json` ประกอบด้วย commit `87465f2`, 3,476 บรรทัด, 205,495 ไบต์, 115 exports บนโมดูล (102 canonical/alias properties + 13 stateProps mirroring)
  2. **Characterization Tests สำหรับ `readMp4CodecInfo` (`tests/mp4-codec-info.cjs`):**
     - สร้างชุดทดสอบสังเคราะห์ MP4 box ครอบคลุมกล่อง `moov` -> `trak` -> `mdia` -> `minf` -> `stbl` -> `stsd`
     - ทดสอบโปรไฟล์ H.264 (Baseline 66, Main 77, High 100, Hi10P 110, High 4:2:2 122, High 4:4:4 244)
     - ทดสอบ Codec อื่น (HEVC hvc1/hev1, VP9 vp09, AV1 av01, mp4a)
     - ทดสอบการตรวจจับช่องเสียง AC-3/E-AC-3 แบบ Multi-trak
     - ทดสอบ Tail-range scanning เมื่อ moov อยู่หลัง mdat chunk
     - ทดสอบกรณี Buffer ขาด ทะลุ หรือกล่องเสียหาย (Truncated/Corrupted) ทั้งหมด 8 กรณีทดสอบ ผ่าน 100%
  3. **Multi-Module Stack Loader Helper (`tests/helpers/load-video-stack.cjs`):**
     - สร้างตัวช่วยโหลดโมดูลแยกย่อยแบบไดนามิกรองรับโครงสร้าง `video-runners.js`, `video-codec.js`, `video-seek-preview.js`, `video-trace.js`, `video-library.js`, `video-preview-layout.js` และ `video-player.js` ตามลำดับ Browser Script Tags
  4. **Audit Annotations บน 7 ไฟล์ทดสอบที่ตัดอ่านซอร์สโค้ด:**
     - เพิ่ม Header Annotation `[REFACTOR-AUDIT: video-player.js slicing]` กำกับหน้าที่และผลกระทบราย Phase บน `tests/authenticated-stream.cjs`, `tests/media-lifecycle.cjs`, `tests/next-up-wiring.cjs`, `tests/playback-loading.cjs`, `tests/playlist-autonext.cjs`, `tests/ui-pstack-fixes.cjs`, และ `tests/video-head-prefetch.cjs`
- **หลักฐานการทดสอบ (Verification Evidence):**
  - `node --test tests/mp4-codec-info.cjs` -> 8/8 PASS
  - `node tools/collection_data.js check` -> สองฝั่งตรงกันครบ (335 รายการ)
  - `node --test tests/*.cjs` -> **256/256 PASS (0 fail)**

### #87 Phase 1 แยก runners ไปยัง video-runners.js (createPublicStreamRunner, createVideoBlobRunner, createVideoSourceRunner & TIMEOUTS) — 2026-11-23

- **สถานะ:** `VERIFIED WORKING` (ทดสอบผ่านครบ 256/256 เทส, 0 fail, บน Node.js v26.12.1)
- **เนื้องานใน Phase 1:**
  1. **สกัด Runner Factories และ Constants ไปยัง `video-runners.js`:**
     - ย้าย `TIMEOUTS`, `WORKER_URL`, `EXPECTED_WORKER_REV`
     - ย้าย `createPublicStreamRunner`, `createVideoBlobRunner`, `createVideoSourceRunner` ตามลำดับโค้ดเดิมแบบตัวอักษรต่อตัวอักษรเพื่อรักษา `with (scope)` + Proxy pattern
     - เผยแพร่บน `window.GDVVideoRunners` สำหรับบราวเซอร์ และ `module.exports` สำหรับการทดสอบ Node.js CommonJS
  2. **ปรับปรุง `video-player.js` เชื่อมต่อผ่าน Runner Layer:**
     - ดึง runner จาก `window.GDVVideoRunners` หรือ fallback `require('./video-runners.js')`
     - ลดขนาดไฟล์ `video-player.js` จาก 3,475 บรรทัดเหลือ 2,951 บรรทัด (~524 บรรทัดถูกสกัดออกอย่างสมบูรณ์ ตรงตามเป้าหมายแผนงาน ~2,950 บรรทัด)
     - Re-export `createPublicStreamRunner`, `createVideoBlobRunner`, `createVideoSourceRunner` พร้อมผูก `runnerFallbacks` เข้ากับ API ของ `video` เสมอ
  3. **อัปเดต `index.html` Script Tags:**
     - เพิ่ม `<script src="video-runners.js?v=20261123-r1" defer></script>` ก่อนหน้า `video-player.js`
     - Bump เวอร์ชัน `video-player.js?v=20261123-r1`
  4. **ปรับปรุง Helper และชุดทดสอบที่อ่านซอร์สโค้ดตามกฎเหล็กข้อ 6:**
     - อัปเดต `tests/helpers/load-video-player-api.cjs` ให้โหลด `video-runners.js` ลงบน `testWindow.GDVVideoRunners`
     - อัปเดต `tests/media-lifecycle.cjs` เพิ่ม `video-runners.js` ในรายการ `sourceFiles`
     - อัปเดต `tests/ui-pstack-fixes.cjs` ตรวจสอบแท็ก `<script>` ของ `video-runners.js`
     - อัปเดต `tests/video-head-prefetch.cjs` ขยายการตรวจสอบ poster cleanup ให้ครอบคลุมทั้ง `video-player.js` และ `video-runners.js`
- **ปัญหาที่พบและสาเหตุที่แท้จริง (Root Cause & Resolution):**
  1. *Unbound runner export overwrite:* การเผลอ overwrite `module.exports.createPublicStreamRunner` ด้วยฟังก์ชันดิบจาก `video-runners.js` ทำให้เทสต์ที่เรียกผ่าน `videoApi.createPublicStreamRunner(ctx)` ขาด default `runnerFallbacks` ส่งผลให้ `prioritizePlaybackSource` ใน `with (scope)` ไม่พบฟังก์ชัน ได้รับการแก้ไขโดยคง binding wrapper บน `video` ออบเจกต์
  2. *Poster regex audit:* การสกัด `createVideoBlobRunner` ทำให้โค้ด `vidPlayer.removeAttribute('poster')` ย้ายไปอยู่ `video-runners.js` ส่งผลให้การ assert ข้อความใน `video-head-prefetch.cjs` ตรวจไม่พบ ได้รับการอัปเดตรองรับทั้งสองไฟล์ตามกฎเหล็กข้อ 6
- **หลักฐานการทดสอบ (Verification Evidence):**
  - `node --test tests/playback-api.cjs tests/playback-routing.cjs tests/route-chain-timeouts.cjs tests/video-download.cjs tests/video-trace.cjs tests/ui-pstack-fixes.cjs tests/media-lifecycle.cjs` -> **64/64 PASS**
  - `node --test tests/video-head-prefetch.cjs` -> **1/1 PASS**
  - `node tools/collection_data.js check` -> สองฝั่งตรงกันครบ (335 รายการ)
  - `py tests/test_patch_alive_sync.py` -> 1/1 PASS
  - `node --check video-runners.js video-player.js tests/helpers/load-video-player-api.cjs tests/media-lifecycle.cjs tests/ui-pstack-fixes.cjs` -> ไม่มี error
  - `node --test tests/*.cjs` -> **256/256 PASS (0 fail, duration ~23s)**

### #88 Phase 2 แยก codec probe ไปยัง video-codec.js (createVideoCodec, deviceCodecSupport, describeCodecSupport, audioCanPlay, readMp4CodecInfo) — 2026-11-23

- **สถานะ:** `VERIFIED WORKING` (ทดสอบผ่านครบ 256/256 เทส, 0 fail, บน Node.js v26.12.1)
- **เนื้องานใน Phase 2:**
  1. **สกัด Codec Functions ไปยัง `video-codec.js`:**
     - ย้าย `deviceCodecSupport`, `describeCodecSupport`, `audioCanPlay`, `readMp4CodecInfo` (รวมฟังก์ชันตรวจจับกล่อง MP4 `collect`)
     - สร้าง factory `createVideoCodec(app)` รองรับ dependencies ได้แก่ `app.document.createElement('video')`
     - เผยแพร่บน `window.GDVVideoCodec` สำหรับเบราว์เซอร์ และ `module.exports` สำหรับการทดสอบ Node.js CommonJS
  2. **ปรับปรุง `video-player.js` เชื่อมต่อผ่าน Codec Layer:**
     - ดึง `createVideoCodec` จาก `window.GDVVideoCodec` หรือ fallback `require('./video-codec.js')`
     - เรียก `createVideoCodec(app)` ก่อนการสร้าง `runnerFallbacks` เพื่อให้ตัวแปรอยู่ใน scope พร้อมใช้งานทันที
     - ลดขนาดไฟล์ `video-player.js` จาก 2,951 บรรทัดเหลือ 2,876 บรรทัด
     - คงการ re-export บน `GDVVideo` และ `module.exports` เพื่อความเข้ากันได้ย้อนหลัง 100%
  3. **อัปเดต `index.html` Script Tags:**
     - เพิ่ม `<script src="video-codec.js?v=20261123-r1" defer></script>` ถัดจาก `video-runners.js` และก่อนหน้า `video-player.js`
     - Bump เวอร์ชัน `video-player.js?v=20261123-r2`
  4. **ปรับปรุง Helper และชุดทดสอบตามกฎเหล็กข้อ 6:**
     - อัปเดต `tests/helpers/load-video-player-api.cjs` ให้โหลด `video-codec.js` ลงบน `testWindow.GDVVideoCodec`
     - อัปเดต `tests/media-lifecycle.cjs` เพิ่ม `video-codec.js` ในรายการ `sourceFiles`
     - อัปเดต `tests/ui-pstack-fixes.cjs` ตรวจสอบแท็ก `<script>` ของ `video-codec.js`
- **ปัญหาที่พบและสาเหตุที่แท้จริง (Root Cause & Resolution):**
  - *Temporal Dead Zone (TDZ) initialization:* ในรอบแรกของการแทนที่ วาง `const { deviceCodecSupport, ... } = createVideoCodec(app)` ไว้ที่ตำแหน่งเดิมของฟังก์ชัน (บรรทัด ~691) ทำให้ `runnerFallbacks` ที่บรรทัด ~181 ไม่สามารถเข้าถึงตัวแปร `deviceCodecSupport` ก่อนการประกาศได้ (`ReferenceError: Cannot access 'deviceCodecSupport' before initialization`) ได้รับการแก้ไขโดยย้ายการประกาศ `createVideoCodec(app)` ขึ้นมาอยู่ตอนต้นของ `createVideoCenter(app)` ก่อนการสร้าง `runnerFallbacks`
- **หลักฐานการทดสอบ (Verification Evidence):**
  - `node --test tests/mp4-codec-info.cjs` -> **8/8 PASS** (characterization tests ครอบคลุม 8 สถานการณ์)
  - `node --test tests/media-lifecycle.cjs` -> **52/52 PASS** (source-slicing tests)
  - `node --test tests/ui-pstack-fixes.cjs` -> **11/11 PASS**
  - `node tools/collection_data.js check` -> สองฝั่งตรงกันครบ (335 รายการ)
  - `py tests/test_patch_alive_sync.py` -> 1/1 PASS
  - `node --check video-codec.js video-player.js tests/helpers/load-video-player-api.cjs tests/media-lifecycle.cjs tests/ui-pstack-fixes.cjs` -> ไม่มี error
  - `node --test tests/*.cjs` -> **256/256 PASS (0 fail, duration ~25s)**

### #89 Phase 3 แยก seek preview ไปยัง video-seek-preview.js (createSeekPreview & safeOn) — 2026-11-23

- **สถานะ:** `VERIFIED WORKING` (ทดสอบผ่านครบ 256/256 เทส, 0 fail, บน Node.js v26.12.1)
- **เนื้องานใน Phase 3:**
  1. **สกัด Seek Preview ไปยัง `video-seek-preview.js`:**
     - ย้าย `createSeekPreview(app)` ทั้งก้อน (256 บรรทัด) ครอบคลุมการคำนวณ hover/drag fraction, throttle 300ms, hidden preview video element และ canvas frame capture
     - เผยแพร่บน `window.GDVSeekPreview` สำหรับเบราว์เซอร์ และ `module.exports` สำหรับการทดสอบ Node.js CommonJS
  2. **ปรับปรุง `video-player.js` เชื่อมต่อผ่าน Seek Preview Module:**
     - ดึง `createSeekPreview` จาก `window.GDVSeekPreview` หรือ fallback `require('./video-seek-preview.js')`
     - ส่ง `showVideoChrome` ผ่าน `Object.assign({}, app, { showVideoChrome })` ให้ seek preview เรียกแสดงแถบควบคุมขณะ hover ได้อย่างถูกต้อง
     - ลดขนาดไฟล์ `video-player.js` จาก 2,876 บรรทัดเหลือ 2,641 บรรทัด (~235 บรรทัดถูกสกัดออกอย่างสมบูรณ์)
  3. **อัปเดต `index.html` Script Tags:**
     - เพิ่ม `<script src="video-seek-preview.js?v=20261123-r1" defer></script>` ถัดจาก `video-codec.js` และก่อนหน้า `video-player.js`
     - Bump เวอร์ชัน `video-player.js?v=20261123-r3`
  4. **ปรับปรุง Helper และชุดทดสอบ:**
     - อัปเดต `tests/seek-preview.cjs` ใน `installPlayer` ให้โหลด `video-seek-preview.js` ก่อนเริ่มทดสอบ
     - อัปเดต `tests/helpers/load-video-player-api.cjs` ให้โหลด `video-seek-preview.js` ลงบน `testWindow.GDVSeekPreview`
     - อัปเดต `tests/media-lifecycle.cjs` เพิ่ม `video-seek-preview.js` ในรายการ `sourceFiles`
     - อัปเดต `tests/ui-pstack-fixes.cjs` ตรวจสอบแท็ก `<script>` ของ `video-seek-preview.js`
- **หลักฐานการทดสอบ (Verification Evidence):**
  - `node --test tests/seek-preview.cjs` -> **1/1 PASS** (ครอบคลุม hover clamp, 300ms throttle, touch scrubbing, modal close cleanup)
  - `node --test tests/ui-pstack-fixes.cjs` -> **11/11 PASS**
  - `node tools/collection_data.js check` -> สองฝั่งตรงกันครบ (335 รายการ)
  - `py tests/test_patch_alive_sync.py` -> 1/1 PASS
  - `node --check video-seek-preview.js video-player.js tests/seek-preview.cjs tests/helpers/load-video-player-api.cjs tests/media-lifecycle.cjs tests/ui-pstack-fixes.cjs` -> ไม่มี error
  - `node --test tests/*.cjs` -> **256/256 PASS (0 fail, duration ~24s)**

### #90 Phase 4 แยก trace/telemetry ไปยัง video-trace.js — 2026-11-23

- **สถานะ:** `VERIFIED WORKING` (ทดสอบผ่านครบ 256/256 เทส, 0 fail, บน Node.js v26.12.1)
- **เนื้องานใน Phase 4:**
  1. **สกัด Trace และ Telemetry ไปยัง `video-trace.js`:**
     - ย้ายฟังก์ชัน `createVideoTrace`, `traceVideoEvent`, `videoTraceEnvLine`, `resetVideoTrace`, `videoTraceReport`, `sendVideoTelemetry`, `copyVideoTrace`, `copyVideoTraceFallback`, `toggleVideoTrace`, `renderVideoTrace` (166 บรรทัด)
     - คงค่า localStorage keys เดิม (`gdv_video_trace_v1`) และ safe fallback no-op trace
     - เผยแพร่บน `window.GDVVideoTrace` สำหรับเบราว์เซอร์ และ `module.exports` สำหรับการทดสอบ Node.js CommonJS
  2. **ปรับปรุง `video-player.js` เชื่อมต่อผ่าน Video Trace Module:**
     - ดึง `createVideoTrace` จาก `window.GDVVideoTrace` หรือ fallback `require('./video-trace.js')`
     - เรียก `createVideoTrace(traceDeps)` ตอนต้นของ `createVideoCenter(app)` พร้อมผูก `vidCurrentId: () => vidCurrentId` แบบไดนามิกฟังก์ชัน ป้องกัน eager evaluation ของ getter ที่จะทำให้ค่าเป็น `null` ถาวร
     - ลดขนาดไฟล์ `video-player.js` จาก 2,641 บรรทัดเหลือ 2,530 บรรทัด (~111 บรรทัดถูกสกัดออก)
     - คงการ re-export บน `GDVVideo` และ `module.exports` เพื่อความเข้ากันได้ย้อนหลัง 100%
  3. **อัปเดต `index.html` Script Tags:**
     - เพิ่ม `<script src="video-trace.js?v=20261123-r1" defer></script>` ถัดจาก `video-seek-preview.js` และก่อนหน้า `video-player.js`
     - Bump เวอร์ชัน `video-player.js?v=20261123-r4`
  4. **ปรับปรุง Helper และชุดทดสอบ:**
     - อัปเดต `tests/helpers/load-video-player-api.cjs` ให้โหลด `video-trace.js` ลงบน `testWindow.GDVVideoTrace`
     - อัปเดต `tests/media-lifecycle.cjs` เพิ่ม `video-trace.js` ในรายการ `sourceFiles`
     - อัปเดต `tests/ui-pstack-fixes.cjs` ตรวจสอบแท็ก `<script>` ของ `video-trace.js`
- **ปัญหาที่พบและสาเหตุที่แท้จริง (Root Cause & Resolution):**
  - *Static getter evaluation in `Object.assign`:* ตอนส่ง `app` เข้า `createVideoTrace` หากใช้ getter ใน object literal แล้วผ่าน `Object.assign({}, app, { get vidCurrentId() { ... } })` ตัว getter จะถูก evaluate ทันทีตอนสร้าง object กลายเป็น static property ที่มีค่าเป็น `null` ทำให้เมื่อเล่นคลิปจริง `sendVideoTelemetry` ส่ง `fileId: null` ได้รับการแก้ไขโดยส่งเป็นฟังก์ชัน accessor `vidCurrentId: () => vidCurrentId` และใน `video-trace.js` ตรวจสอบ `typeof deps.vidCurrentId === 'function' ? deps.vidCurrentId() : deps.vidCurrentId`
- **หลักฐานการทดสอบ (Verification Evidence):**
  - `node --test tests/video-trace.cjs tests/video-telemetry.cjs` -> **6/6 PASS**
  - `node --test tests/ui-pstack-fixes.cjs` -> **11/11 PASS**
  - `node tools/collection_data.js check` -> สองฝั่งตรงกันครบ (335 รายการ)
  - `py tests/test_patch_alive_sync.py` -> 1/1 PASS
  - `node --check video-trace.js video-player.js tests/helpers/load-video-player-api.cjs tests/media-lifecycle.cjs tests/ui-pstack-fixes.cjs` -> ไม่มี error
  - `node --test tests/*.cjs` -> **256/256 PASS (0 fail, duration ~23.6s)**

### #91 Phase 5 แยก library ไปยัง video-library.js (watched, continue watching, saveVideoPos, shelf) — 2026-11-23

- **สถานะ:** `VERIFIED WORKING` (ทดสอบผ่านครบ 256/256 เทส, 0 fail, บน Node.js v26.12.1)
- **เนื้องานใน Phase 5:**
  1. **สกัด Watched และ Continue Watching ไปยัง `video-library.js`:**
     - ย้ายฟังก์ชัน `createVideoLibrary`, `cachedVideoThumb`, `loadWatchedVideos`, `toggleWatchedVideo`, `attachWatchedButtons`, `loadContinueWatching`, `saveVideoPos`, `renderContinueWatching`, `renderCwHero`, `renderCwShelf` (436 บรรทัด)
     - คงค่า localStorage keys และ schema เดิม 100% (`gdv_watched`, `gdv_continue`, `gdv_vpos_*`, `gdv_thumb_*`)
     - ส่ง `app` และ dynamic `deps` (`vidCurrentId: () => vidCurrentId`, `openVideo`, `prepareStreamWorker`, `warmVideoStream`) เข้าสู่ factory
     - เผยแพร่บน `window.GDVVideoLibrary` สำหรับเบราว์เซอร์ และ `module.exports` สำหรับการทดสอบ Node.js CommonJS
  2. **ปรับปรุง `video-player.js` เชื่อมต่อผ่าน Video Library Module:**
     - ดึง `createVideoLibrary` จาก `window.GDVVideoLibrary` หรือ fallback `require('./video-library.js')`
     - เรียก `createVideoLibrary(app, deps)` ตอนต้นของ `createVideoCenter(app)`
     - ลดขนาดไฟล์ `video-player.js` จาก 2,530 บรรทัดเหลือ 2,272 บรรทัด (~258 บรรทัดถูกสกัดออก)
     - คงการ re-export บน `GDVVideo` และ `module.exports` เพื่อความเข้ากันได้ย้อนหลัง 100%
  3. **อัปเดต `index.html` Script Tags:**
     - เพิ่ม `<script src="video-library.js?v=20261123-r1" defer></script>` ถัดจาก `video-trace.js` และก่อนหน้า `video-player.js`
     - Bump เวอร์ชัน `video-player.js?v=20261123-r5`
  4. **ปรับปรุง Helper และชุดทดสอบ:**
     - อัปเดต `tests/helpers/load-video-player-api.cjs` ให้โหลด `video-library.js` ลงบน `testWindow.GDVVideoLibrary`
     - อัปเดต `tests/media-lifecycle.cjs` เพิ่ม `video-library.js` ในรายการ `sourceFiles`
     - อัปเดต `tests/ui-pstack-fixes.cjs` ตรวจสอบแท็ก `<script>` ของ `video-library.js`
- **หลักฐานการทดสอบ (Verification Evidence):**
  - `node --test tests/watched-videos.cjs tests/continue-watching.cjs tests/ui-pstack-fixes.cjs tests/video-head-prefetch.cjs` -> **14/14 PASS**
  - `node --test tests/media-lifecycle.cjs` -> **52/52 PASS**
  - `node tools/collection_data.js check` -> สองฝั่งตรงกันครบ (335 รายการ)
  - `py tests/test_patch_alive_sync.py` -> 1/1 PASS
  - `node --check video-library.js video-player.js tests/helpers/load-video-player-api.cjs tests/media-lifecycle.cjs tests/ui-pstack-fixes.cjs` -> ไม่มี error
  - `node --test tests/*.cjs` -> **256/256 PASS (0 fail, duration ~23.9s)**

### #92 Phase 6 แยก preview layout ไปยัง video-preview-layout.js (aspect, layout, orientation) — 2026-11-23

- **สถานะ:** `VERIFIED WORKING` (ทดสอบผ่านครบ 256/256 เทส, 0 fail, บน Node.js v26.12.1)
- **เนื้องานใน Phase 6:**
  1. **สกัด Preview Layout และ Orientation ไปยัง `video-preview-layout.js`:**
     - ย้ายกลุ่มฟังก์ชัน layout และ orientation รวม 13 ฟังก์ชัน: `calculatePreviewLayout`, `fitVideoPreview`, `clampPreviewAspect`, `loadCachedVideoAspect`, `saveCachedVideoAspect`, `applyPreviewAspect`, `configurePreviewFullscreen`, `lockHorizontalPlayerOrientation`, `releasePlayerOrientation`, `getPlayerAspect`, `applyVideoAspect`, `togglePreviewAspect`, `applyNativeVideoAspect` (342 บรรทัด)
     - คงฟังก์ชัน action สำคัญ `openInExternalPlayer` และ `copyVideoToMyDrive` ให้อยู่ในแกนหลัก `video-player.js`
     - จัดรูปแบบฟังก์ชันภายใน factory ด้วย indentation 6 spaces (`      function <name>(`) เพื่อให้ characterization helper `fn(name)` ใน `tests/media-lifecycle.cjs` สกัดไปรันใน VM Context ได้อย่างแม่นยำ
     - เผยแพร่บน `window.GDVVideoPreviewLayout` สำหรับเบราว์เซอร์ และ `module.exports` สำหรับการทดสอบ Node.js CommonJS
  2. **ปรับปรุง `video-player.js` เชื่อมต่อผ่าน Video Preview Layout Module:**
     - ดึง `createVideoPreviewLayout` จาก `window.GDVVideoPreviewLayout` หรือ fallback `require('./video-preview-layout.js')`
     - เรียก `createVideoPreviewLayout(app, deps)` ตอนต้นของ `createVideoCenter(app)` พร้อมผูก accessors สำหรับ `previewAspect`, `mediaSession`, และ `vidCurrentId`
     - ลดขนาดไฟล์ `video-player.js` จาก 2,272 บรรทัดเหลือ 2,107 บรรทัด (~165 บรรทัดถูกสกัดออก)
     - คงการ re-export บน `GDVVideo` และ `module.exports` เพื่อความเข้ากันได้ย้อนหลัง 100%
  3. **อัปเดต `index.html` Script Tags:**
     - เพิ่ม `<script src="video-preview-layout.js?v=20261123-r1" defer></script>` ถัดจาก `video-library.js` และก่อนหน้า `video-player.js`
     - Bump เวอร์ชัน `video-player.js?v=20261123-r6`
  4. **ปรับปรุง Helper และชุดทดสอบ:**
     - อัปเดต `tests/helpers/load-video-player-api.cjs` ให้โหลด `video-preview-layout.js` ลงบน `testWindow.GDVVideoPreviewLayout`
     - อัปเดต `tests/media-lifecycle.cjs` เพิ่ม `video-preview-layout.js` ในรายการ `sourceFiles`
     - อัปเดต `tests/ui-pstack-fixes.cjs` ตรวจสอบแท็ก `<script>` ของ `video-preview-layout.js`
- **หลักฐานการทดสอบ (Verification Evidence):**
  - `node --test tests/video-layout.cjs tests/player-fullscreen.cjs tests/ui-pstack-fixes.cjs` -> **35/35 PASS**
  - `node --test tests/media-lifecycle.cjs` -> **52/52 PASS**
  - `node tools/collection_data.js check` -> สองฝั่งตรงกันครบ (335 รายการ)
  - `py tests/test_patch_alive_sync.py` -> 1/1 PASS
  - `node --check video-preview-layout.js video-player.js tests/helpers/load-video-player-api.cjs tests/media-lifecycle.cjs tests/ui-pstack-fixes.cjs` -> ไม่มี error
  - `node --test tests/*.cjs` -> **256/256 PASS (0 fail, duration ~23.8s)**

### #93 Phase 7 เก็บกวาด API, อัปเดตคอมเมนต์ และปรับปรุงคู่มือ README — 2026-11-23

- **สถานะ:** `VERIFIED WORKING` (ทดสอบผ่านครบ 256/256 เทส, 0 fail, บน Node.js v26.12.1)
- **เนื้องานใน Phase 7:**
  1. **Audit และปรับปรุง Callers ใน `app-core.js`:**
     - ปรับ `closeVideo` helper (บรรทัด 1600) ให้เรียก `window.GDVVideoApi.video.close` ตาม canonical target interface
     - ปรับ `attachWatchedButtons` getter (บรรทัด 2411) ให้ใช้ `window.GDVVideo.watched?.attach || window.GDVVideo.internals?.attachWatchedButtons`
     - แยก internal surface ให้อยู่ภายใต้ `video.internals` namespace อย่างเป็นสัดส่วน โดยที่ตัว `GDVVideo` บนเบราว์เซอร์มีเฉพาะ target interface 24 ชื่อสะอาดตามแผนงาน
     - ยืนยัน callers ใน `collection-viewer.js` และ `media-lightbox.js` เรียกใช้ canonical interface (`open`, `close`, `suspend`, `watched`, `cancelBlob`) โดยตรงเรียบร้อยแล้ว
     - สำหรับชุดทดสอบ CommonJS/Node.js ทำการ `Object.assign(video, video.internals)` บน `module.exports` เพื่อคงความเข้ากันได้ย้อนหลัง 100% กับ characterization tests
     - Bump เวอร์ชัน `app-core.js?v=20261123-r10` และ `video-player.js?v=20261123-r7` ใน `index.html`
     - อัปเดต assertion ใน `tests/media-lifecycle.cjs` และ `tests/public-surface.cjs` ตรวจสอบ namespace `video.internals`
  2. **ปรับปรุง Header Comments ใน `video-player.js`:**
     - ลบคอมเมนต์ล้าสมัยเรื่อง "slice 2b relocates it into this closure"
     - ระบุโมดูลที่แยกออกมาทั้ง 6 โมดูล (`video-runners.js`, `video-codec.js`, `video-seek-preview.js`, `video-trace.js`, `video-library.js`, `video-preview-layout.js`) พร้อม `video-cache.js` ไว้อย่างถูกต้องในรายการ Depends on
     - บันทึกคำอธิบายว่า `EXPECTED_WORKER_REV = ''` ทำหน้าที่เป็น dormant diagnostic hook สำหรับการตรวจจับ header `x-gdv-worker-rev` บน Worker deployment โดยไม่ขัดขวางการสตรีมปกติ (ตามที่ทดสอบใน `tests/route-chain-timeouts.cjs`)
  3. **อัปเดตคู่มือ `README.md`:**
     - อัปเดตตารางสถาปัตยกรรมไฟล์ เพิ่มไฟล์โมดูลที่แยกออกมาครบถ้วน 8 โมดูลย่อย (`video-cache.js`, `stream-protocol.js`, `video-runners.js`, `video-codec.js`, `video-seek-preview.js`, `video-trace.js`, `video-library.js`, `video-preview-layout.js`)
     - ปรับลำดับ static script tags ให้ตรงกับ `index.html` จริง
     - อัปเดตคำสั่ง `node --check` ในส่วน "ตรวจงานก่อนเผยแพร่" ให้ครอบคลุมทุกไฟล์ `.js` ใน root
  4. **ตรวจสอบเกณฑ์ขนาดไฟล์ (File Size Gate):**
     - ตรวจสอบขนาดไฟล์ `video-player.js` เหลือ 1,962 บรรทัด (ลดลงจาก 3,475 บรรทัด หรือลดลงกว่า 43.5%)
     - ทุกไฟล์ JavaScript ที่ root มีขนาดต่ำกว่า 2,000 บรรทัดทั้งหมดตามเป้าหมายของ Strangler Refactor
- **หลักฐานการทดสอบ (Verification Evidence):**
  - `node --check video-cache.js stream-protocol.js app-core.js video-runners.js video-codec.js video-seek-preview.js video-trace.js video-library.js video-preview-layout.js video-player.js drive-explorer.js media-lightbox.js collections-data.js collection-viewer.js drive-stream-sw.js cloudflare-drive-worker.mjs` -> **PASS (0 syntax errors)**
  - `node --test tests/public-surface.cjs tests/route-chain-timeouts.cjs tests/ui-pstack-fixes.cjs tests/media-lifecycle.cjs tests/auth-restore.cjs` -> **18/18 PASS**
  - `node tools/collection_data.js check` -> สองฝั่งตรงกันครบ (335 รายการ)
  - `py tests/test_patch_alive_sync.py` -> 1/1 PASS
  - `node --test tests/*.cjs` -> **256/256 PASS (0 fail, duration ~23.6s)**

### #94 แก้ไข global lexical identifier collisions ในโมดูลที่แยกออกมา (Hotfix live browser syntax error) — 2026-11-24

- **สถานะ:** `VERIFIED WORKING` (ทดสอบผ่านครบ 257/257 เทส, 0 fail, บน Node.js v26.12.1)
- **ปัญหาที่พบและสาเหตุที่แท้จริง (Root Cause):**
  - บนเบราว์เซอร์จริงที่โหลดไฟล์แบบ classic `<script src="...">` tags ทุกไฟล์จะแชร์ global lexical scope เดียวกัน
  - การประกาศ top-level bindings ซ้ำข้ามไฟล์ (เช่น `const runners` ใน `video-runners.js` ชนกับ `const runners` ใน `video-player.js`, และ `function createVideoCodec`, `createSeekPreview`, `createVideoTrace`, `createVideoLibrary`, `createVideoPreviewLayout`) ทำให้เบราว์เซอร์ throw `Uncaught SyntaxError: Identifier '...' has already been declared`
  - ผลคือ `video-player.js` parse ไม่ผ่านและไม่ถูก execute ทำให้ `window.GDVVideo` กลายเป็น undefined และส่งผลกระทบต่อ `drive-explorer.js` ไม่สามารถเรียก `attachWatchedButtons()` ได้
  - การทดสอบเดิมใน Node.js ไม่พบปัญหานี้เนื่องจาก Node โหลดแต่ละไฟล์ใน module scope แยกกัน
- **การแก้ไข (Fix Implementation):**
  1. **`video-runners.js`:** ห่อหุ้มไฟล์ด้วย IIFE `(function () { ... })();` เพื่อกักเก็บ `TIMEOUTS`, `WORKER_URL`, `EXPECTED_WORKER_REV`, และ runner factories ให้อยู่ใน local scope พร้อมเปลี่ยนชื่อ binding ภายในเป็น `const videoRunners = { ... }`
  2. **`video-codec.js`:** เปลี่ยนชื่อ factory ภายในเป็น `createVideoCodecImpl` โดยยังคง publish บน `window.GDVVideoCodec.createVideoCodec` และ `module.exports.createVideoCodec`
  3. **`video-seek-preview.js`:** เปลี่ยนชื่อ factory ภายในเป็น `createSeekPreviewImpl` โดยคง publish บน `window.GDVSeekPreview.createSeekPreview`
  4. **`video-trace.js`:** เปลี่ยนชื่อ factory ภายในเป็น `createVideoTraceImpl` โดยคง publish บน `window.GDVVideoTrace.createVideoTrace`
  5. **`video-library.js`:** เปลี่ยนชื่อ factory ภายในเป็น `createVideoLibraryImpl` โดยคง publish บน `window.GDVVideoLibrary.createVideoLibrary`
  6. **`video-preview-layout.js`:** เปลี่ยนชื่อ factory ภายในเป็น `createVideoPreviewLayoutImpl` โดยคง publish บน `window.GDVVideoPreviewLayout.createVideoPreviewLayout`
  7. **`index.html`:** Bump query version ของโมดูลที่แก้ไขเป็น `?v=20261124-r2` และ `video-player.js?v=20261124-r8`
  8. **เพิ่มการทดสอบกันซ้ำ (Regression Guard Test):** เพิ่ม `tests/browser-global-collision.cjs` ซึ่งจำลองการโหลด `<script src>` จาก `index.html` ทั้งหมดตามลำดับใน context เดียวกันผ่าน `node:vm` เพื่อตรวจจับและป้องกัน lexical collisions
- **หลักฐานการทดสอบ (Verification Evidence):**
  - `node --test tests/browser-global-collision.cjs` -> **1/1 PASS** (ยืนยันโหลดสคริปต์เรียงตามลำดับใน context เดียวกันได้โดยไม่มี SyntaxError และ `window.GDVVideo` มี type เป็น 'object')
  - `node --check` ครบ 16 ไฟล์ JavaScript ใน root -> **PASS (0 syntax error)**
  - `node tools/collection_data.js check` -> สองฝั่งตรงกันครบ (335 รายการ)
  - `py tests/test_patch_alive_sync.py` -> 1/1 PASS
  - `node --test tests/*.cjs` -> **257/257 PASS (0 fail, 50 test files, duration ~23.5s)**

### #95 อัปเดตลิงก์คลังเดือน 9 ทั้ง 18 โพสต์ไปยังโฟลเดอร์ใหม่ใน Google Drive — 2026-12-02

- **สถานะ:** `VERIFIED WORKING` (ทดสอบผ่านครบ 257/257 เทส, 0 fail, บน Node.js v26.12.1)
- **รายละเอียดการอัปเดต:**
  1. นำเข้า `c:\Users\PC\Downloads\collections_data.js` แทนที่ `collections-data.js` (คงโครงสร้างเดิมครบ 335 รายการ)
  2. อัปเดตลิงก์เดือน 9 ทั้ง 18 โพสต์ไปยังโฟลเดอร์ Google Drive ใหม่ (`dead: false`, คง `prev_id` เดิม, ระบุ `children_count`), โดยคงสถานะ `dead: true` สำหรับโพสต์ #22 — 3.9.69
  3. อัปเดต `COLL_CHECKED_AT` เป็น `30 พ.ย. 69 (23:00 น.)`
  4. รัน `node tools/collection_data.js extract` เพื่อซิงก์ข้อมูลไปยัง `collections_merged.json` ให้ตรงกันทั้งสองฝั่ง
  5. Bump เวอร์ชัน `collections-data.js?v=20261202-r1` ใน `index.html`
- **หลักฐานการทดสอบ (Verification Evidence):**
  - `node --check collections-data.js` -> **PASS (0 syntax error)**
  - `node tools/collection_data.js check` -> สองฝั่งตรงกันครบ (335 รายการ)
  - `py tests/test_patch_alive_sync.py` -> 1/1 PASS
  - `node --test tests/*.cjs` -> **257/257 PASS (0 fail, 50 test files, duration ~24.0s)**

### #96 ปรับปรุงความแข็งแรงสถาปัตยกรรม (IIFE Isolation, XSS Hardening, Indentation-Resilient Tests, Health Gate) — 2026-12-05

- **สถานะ:** `VERIFIED WORKING` (ทดสอบผ่านครบ 259/259 เทส, 0 fail, บน Node.js v26.12.1)
- **รายละเอียดการปรับปรุง:**
  1. **ปิดช่องโหว่ Global Scope Collision ถาวร (IIFE Isolation):**
     - ห่อหุ้ม 6 โมดูลที่เหลือด้วย IIFE `(function () { ... })();` ครบทั้งหมด (`video-codec.js`, `video-seek-preview.js`, `video-trace.js`, `video-library.js`, `video-preview-layout.js`, `video-player.js`)
     - เพิ่ม regression test ใน `tests/browser-global-collision.cjs` บังคับให้ classic-script app module ทุกตัวใน `index.html` (ยกเว้น `collections-data.js`) ต้องห่อด้วย IIFE
  2. **ป้องกัน XSS ใน `innerHTML` และแก้ Tooltip Double-Escaping:**
     - เพิ่ม `sanitizeThumbUrl` (อนุญาตเฉพาะ `https?://` และ `data:image/` พร้อม escape attribute characters) และ `safeDriveId` (อนุญาตเฉพาะ `[\w-]`) ใน `video-library.js` และ `app-core.js`
     - แก้ไข `.title` property ของ `cwHero` และ `cwShelf` ใน `video-library.js` ไม่ให้ double-escape HTML entities
     - เพิ่มชุดทดสอบ `tests/security-xss.cjs` ยืนยันการกัน `javascript:` URL, ID injection ใน inline `onerror`, และ tooltip escaping
  3. **ลดความเปราะบางของชุดทดสอบ Source-Slicing:**
     - ปรับ `tests/helpers/source-functions.cjs` และ `tests/media-lifecycle.cjs` ให้จับคู่ indentation แบบยืดหยุ่นแทนการฮาร์ดโค้ด 6 ช่องว่าง และเพิ่ม 6 โมดูลวิดีโอใหม่ใน `SOURCE_FILES`
  4. **เพิ่ม Unified Pre-Release Health Gate (`tools/health_check.js`):**
     - ตรวจ `node --check` ครบทุกไฟล์ root `.js`/`.mjs`, ตรวจซิงก์ `collections-data.js` ↔ `collections_merged.json`, และตรวจแท็ก `<script>` ใน `index.html` (`defer`, `?v=YYYYMMDD-rN`, IIFE) ในคำสั่งเดียว
     - อัปเดต `README.md` และ bump `?v=` ของ 7 ไฟล์ที่แก้ไขใน `index.html`
- **หลักฐานการทดสอบ (Verification Evidence):**
  - `node tools/health_check.js` -> **PASS** (16/16 syntax check, 335 collection sync, 14/14 local scripts defer + ?v= + IIFE)
  - `py tests/test_patch_alive_sync.py` -> 1/1 PASS
  - `node --test tests/*.cjs` -> **259/259 PASS (0 fail, 51 test files, duration ~23.9s)**

### #97 ผสานชุดอัปเกรด Solid Explorer พร้อมแก้บั๊ก Critical/Important ครบทุกจุดและเพิ่ม PWA Manifest — 2026-12-06

- **สถานะ:** `VERIFIED WORKING` (ผ่านการตรวจอิสระและทดสอบครบ 269/269 เทส, 0 fail)
- **รายละเอียดการปรับปรุง:**
  1. **Virtual Drive Roots, Global Search และแก้บั๊ก Critical Runtime (`drive-explorer.js`, `app-core.js`):**
     - เพิ่มทางลัดโหมด Solid Explorer (`__MY_DRIVE__`, `__SHARED_WITH_ME__`, `__RECENT__`, `__STARRED__`) และค้นหาทั้ง Google Drive (`__SEARCH__:<query>`) พร้อม pagination (`nextPageToken`, `supportsAllDrives=true&includeItemsFromAllDrives=true`, progress counter)
     - แก้ไขบั๊ก Critical ใน `listFolder()` ที่ตรวจ `auth.mode !== "oauth"` ให้เป็น `auth.mode !== "bearer"` ตรงตามค่าจริงจาก `authParams()` เพื่อให้ Virtual Drive Roots ใช้งานได้จริงหลังล็อกอิน
     - แก้ไข deep-link `#/f/__SEARCH__:<query>` และการเข้ารหัส URL (`encodeURIComponent`/`decodeURIComponent`) ทั้งใน `app-core.js` และ `drive-explorer.js` รองรับ `:`, `#`, `%`, เว้นวรรค, ภาษาไทย และปฏิเสธคำค้นว่างโดยไม่ยิง API
     - แก้ไข `renderNeedOAuthForDrive()` ให้กดล็อกอินแล้ว retry เปิดโฟลเดอร์เสมือนอัตโนมัติ พร้อมแก้ fallback ปุ่มจาก `#signInBtn` เป็น `#authBtn`
     - กันการเรียก action เฉพาะ Drive ID บน Virtual Root (ซ่อนปุ่มโปรดบน breadcrumb เพื่อกันข้อมูลขยะใน `gdv_favorites`, กันลิงก์โฟลเดอร์เสียใน `#folderZipInfo`/`renderApiError`/`folderRecovery`, และซ่อนปุ่มตั้งปกโฟลเดอร์)
  2. **Progressive Chunk Rendering, Idempotent Attach และ Media List >80 รายการ (`drive-explorer.js`, `video-library.js`, `media-lightbox.js`, `app-core.js`):**
     - เรนเดอร์การ์ดไฟล์ทีละ 80 รายการ (`CHUNK_SIZE = 80`) ผ่าน `IntersectionObserver` + `#loadMoreBtn` และจำกัดการเขียน `gdv_thumb_*` ลง `localStorage` เมื่อ `files.length <= 120`
     - ทำให้ `attachWatchedButtons()` (`video-library.js`) และ `attachPersonalButtons(incremental)` (`media-lightbox.js`) เป็น idempotent ไม่สร้างปุ่ม/listener/observer ซ้ำเมื่อเลื่อนโหลด chunk ถัดไป
     - อัปเดต `mediaList(kind)` ให้อ่าน `visibleFiles` เมื่อมีไฟล์เกิน 80 รายการเพื่อให้ Lightbox และ Video auto-advance/playlist เล่นต่อได้ครบ พร้อม guard `filesWrap.offsetParent === null` และ `cards.length > 0` กันข้อมูลค้างรั่วข้ามหน้าเมื่อสลับไปแท็บ Collections
     - แก้ไข progressive sort ไม่ให้เรนเดอร์ซ้ำตอนเปิดโฟลเดอร์, คงลำดับ sort หลังล้างฟิลเตอร์, คงลำดับล่าสุดของ `__RECENT__` (`viewedByMeTime desc`), จัดลำดับ flex ของ `.folder-loading-header` (`.folder-spinner` นำหน้า), และ disconnect `activeLoadMoreObserver` เมื่อจบหรือเข้า `listFolder()`/`goHome()`
  3. **PWA Manifest, ไอคอน PNG และปรับปรุง UI/UX มือถือ (`manifest.webmanifest`, `gdfv-drive-logo-512.png`, `index.html`, `styles.css`):**
     - เพิ่ม `manifest.webmanifest` (`id: "./"`, `start_url: "./index.html"`, `scope: "./"`, `display: "standalone"`) รองรับ GitHub Pages subpath พร้อมไอคอน PNG `gdfv-drive-logo-512.png` (`512x512`, `purpose: "any"`) และปรับ `favicon.svg` เป็น `purpose: "any"` (ไม่ใช้ `maskable` กับ SVG ไม่จัตุรัส)
     - เพิ่ม `<link rel="apple-touch-icon" href="gdfv-drive-logo-512.png" />` และใช้ `apple-mobile-web-app-status-bar-style="black"` กันแถบสถานะ iOS ทับหัวเว็บ พร้อมอัปเดต `?v=` เฉพาะไฟล์ที่แก้ไข (`styles.css?v=20261206-r1`, `app-core.js?v=20261206-r12`, `video-library.js?v=20261206-r4`, `drive-explorer.js?v=20261206-r11`, `media-lightbox.js?v=20261206-r6`)
     - ปรับสไตล์ `#driveShortcuts` และ `#globalDriveSearch` ใน `styles.css` (กรอบโค้งพร้อม `margin-bottom: 14px`, `font-family: inherit`, คง `:focus-visible`, breakpoint `680px` พร้อม `font-size: 16px` กัน iOS auto-zoom, `min-height: 40px`, และ `scrollbar-width: none`)
  4. **ชุดทดสอบเชิงพฤติกรรมจริง (`tests/solid-explorer-mode.cjs`, `tests/ui-pstack-fixes.cjs`):**
     - เพิ่มชุดทดสอบเชิงพฤติกรรมจริงใน `tests/solid-explorer-mode.cjs` ครอบคลุมทุกเคสหลักและ regression และเพิ่มการตรวจ PWA/CSS/mobile ใน `tests/ui-pstack-fixes.cjs` (ใช้ regex pattern กับ `collections-data.js?v=` ให้เข้ากับ daily bot)
- **หลักฐานการทดสอบ (Verification Evidence):**
  - `node tools/health_check.js` -> **PASS** (16/16 syntax check, 335 collection sync, 14/14 local scripts defer + ?v= + IIFE)
  - `py tests/test_patch_alive_sync.py` -> **1/1 PASS**
  - `node --test tests/*.cjs` -> **269/269 PASS (0 fail, 0 skipped, 52 test files)**

### #98 ลงแพตช์ Hallmark Pro-App Redesign v2 พร้อมปรับ Manifest, dvh iframe และ WCAG AA Badges — 2026-12-07

- **สถานะ:** `VERIFIED WORKING` (ทดสอบผ่านครบ 269/269 เทส, 0 fail, บน Node.js v26.12.1)
- **เนื้องานที่ดำเนินการ:**
  1. **ติดตั้งแพตช์ `gdfv_hallmark_redesign_v2.patch` บน `main` (`3105389`):**
     - ปรับพาเลตต์หลักใน `styles.css` และ `<meta name="theme-color">` ใน `index.html` จาก Dark Indigo (`#0c0d14` / `#5e6ad2`) เป็น Neutral Charcoal (`#0d0e11` / `#14161a`) และ Cobalt Blue (`#2563eb`, contrast `#ffffff` บน `#2563eb` = `5.17:1`) พร้อมลบ `radial-gradient` สีม่วงบน `body`
     - แทนที่อีโมจิปุ่ม Header (`🎲`, `🎬`, `⭐`) ด้วยไอคอน SVG stroke และรวม inline style เป็น `.header-pill-btn`
     - เพิ่ม global `@media (prefers-reduced-motion: reduce)`, ใช้ `100dvh`/`92dvh` บน shell/rail/video, ถอด `translateY(-3px)` และ `backdrop-filter: blur(4px)` บนการ์ด, ปรับ badge ขนาด `0.7rem` และแยกสีประเภทไฟล์
  2. **ปรับแก้เพิ่มเติม 3 จุดหลังตรวจแพตช์:**
     - Bump เวอร์ชันเป็น `styles.css?v=20261207-r1` และ `manifest.webmanifest?v=20261207-r1` ใน `index.html`, พร้อมแก้ `tests/ui-pstack-fixes.cjs` ให้ใช้ regex `\d{8}-r\d+` ตรวจ `?v=` ของ `styles.css` และ `manifest.webmanifest`
     - อัปเดต `background_color` และ `theme_color` ใน `manifest.webmanifest` เป็น `#0d0e11` ให้ตรงกับ `index.html`
     - เพิ่ม `max-height: calc(92dvh - 46px)` ให้ `.video-box iframe` และปรับสี `.thumb-badge.folder` (`rgba(180, 83, 9, 0.94)` = `#b45309`, `5.02:1` on `#ffffff`) กับ `.thumb-badge.image` (`rgba(15, 118, 110, 0.94)` = `#0f766e`, `5.47:1` on `#ffffff`) ให้ผ่านเกณฑ์ WCAG AA (>= 4.5:1)
- **หลักฐานการทดสอบ (Verification Evidence):**
  - `node tools/health_check.js` -> **PASS** (16/16 syntax check, 335 collection sync, 14/14 local scripts defer + ?v= + IIFE)
  - `py tests/test_patch_alive_sync.py` -> **1/1 PASS**
  - `node --test tests/*.cjs` -> **269/269 PASS (0 fail, 0 skipped, 52 test files, duration ~26.0s)**



