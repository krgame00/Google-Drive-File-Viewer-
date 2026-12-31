# รายงานตรวจสอบ Frontend (`FRONTEND-AUDIT.md`)

> สถานะเอกสารเป็นการตรวจสอบอย่างเดียว (Audit Only) บน commit `5099cb329df788ae0997acc2aaf54937ca4add4d` โดยไม่แก้ไขซอร์สโค้ด ค่ากำหนด หรือข้อมูลในรีโป และไม่ติดต่อ endpoint ภายนอกจริง. ข้อสรุปนี้จำกัดอยู่เฉพาะขอบเขตที่ตรวจแล้วเท่านั้น ไม่ใช่การรับรองการปล่อยระบบทั้งเว็บไซต์ (no site-wide release verdict).

## 1. บทสรุปผู้บริหาร

จากการตรวจ Frontend ทั้งแบบ static source, ชุดทดสอบอัตโนมัติ, isolated headless Chrome/Edge runtime และภาพแคปเจอร์ 12 ภาพ พบคะแนนรวมที่ประเมินได้ **41.4 / 91.8** คะแนน (เต็มที่เกี่ยวข้อง **100.0**, execution coverage **91.5%** จาก **47** เคส, Pass 20, Fail 23, Blocked 4, Not tested 0, N/A 0). ไม่พบข้อบกพร่องระดับ **P0** ในขอบเขตที่ตรวจ, พบ **P1** จำนวน 5 ข้อ, **P2** จำนวน 10 ข้อ และ **P3** จำนวน 4 ข้อ. ระบบแกนหลักทำงานได้ครบทั้งการกรองคลัง, เรียงตามขนาด, เปิดโฟลเดอร์จำลองภาษาไทย, กู้คืนหลัง HTTP 500, โหมดมืดและสว่าง และผ่านชุดเทส Node 303/303 รายการ.

ผลลัพธ์ที่ยืนยันแล้วซึ่งมีผลกระทบสูงสุดคือ **CLS = 0.6163** บน cold load (`FEF-01`) เพราะ `#homeShelves` ซ่อนอยู่ตอนเริ่มและขยายตัวแทรกเหนือการ์ดอื่นที่ `t = 272ms` ทำให้ `#videoCacheSettings` และส่วนล่างถูกดันลง `+722px` ทันทีระหว่างที่ผู้ใช้กำลังเริ่มกดใช้งาน.

**การดำเนินการแรกที่แนะนำ.** แก้ `FEF-01` (จองพื้นที่หรือย้ายลำดับ `#homeShelves` เพื่อลด CLS ให้ต่ำกว่า `0.10`), แก้ `FEF-04` (จำกัด selector `.state-box svg` ใน [styles.css](file:///f:/Projects/Google-Drive-File-Viewer/styles.css#L792) ไม่ให้ขยายไอคอนในปุ่ม `#retryFolder` เป็น `44×44px`) และแก้ `FEF-03` (ซิงก์ `#topSearch` หลังล้างตัวกรองใน [collection-viewer.js](file:///f:/Projects/Google-Drive-File-Viewer/collection-viewer.js#L818-L845) กับ [nav-shell.js](file:///f:/Projects/Google-Drive-File-Viewer/nav-shell.js#L75-L94)).

| ตัวชี้วัด | ค่า |
| --- | --- |
| Revision ที่ตรวจ | `5099cb329df788ae0997acc2aaf54937ca4add4d` (`main...origin/main`) |
| คะแนนที่ได้รับ (ไม่ปรับฐานเป็น 100) | **41.4 / 91.8** evaluated (**100.0** applicable) |
| Execution coverage | **91.5%** (`43 / 47`) |
| สรุปสถานะเคส | Pass **20** / Fail **23** / Blocked **4** / Not tested **0** / N/A **0** |
| สรุป Findings ตามระดับ | P0 **0** / P1 **5** / P2 **10** / P3 **4** (รวม 19 ข้อ) |
| Automated checks | `health_check.js` exit `0`, `collection_data.js check` exit `0`, Node tests `303/303` exit `0` |
| Isolated external requests | ดักจับและจำลองในหน่วยความจำ 100% (Chrome 69 ครั้ง, Edge 11 ครั้ง, ไม่แตะ live endpoints) |

## 2. ขอบเขต สภาพแวดล้อม และข้อกำหนด

### 2.1 ข้อมูลสภาพแวดล้อมและสแต็ก
- **Repository & Local Changes.** `f:/Projects/Google-Drive-File-Viewer`, HEAD `5099cb3` (`feat(auth): add persistent PKCE redirect login and harden worker session broker`), ไม่มีไฟล์ tracked ถูกแก้ไขก่อนเริ่มตรวจ. พบไฟล์ untracked ในรากโปรเจกต์ 2 ไฟล์ คือ `index.html.bak` (`186,167` bytes) และ `gdfv-logo-512.png` (`284,045` bytes).
- **Host & Runtimes.** Windows NT `10.0.26300.0`, Node.js `v26.12.1`, Python `3.14.7`, Google Chrome `159.0.8154.113`, Microsoft Edge `159.0.4402.78`. ไม่พบ Playwright ใน Node หรือ Python และไม่พบ Firefox หรือ Safari WebKit บนเครื่องนี้.
- **Tech Stack.** Static HTML/CSS/Vanilla JS (ES classic scripts แบบ `defer` เรียงเป็น DAG ทางเดียว 18 ไฟล์โดยไม่มี bundler), Service Worker (`drive-stream-sw.js`), Cloudflare Worker แยกส่วน (`cloudflare-drive-worker.mjs`), ข้อมูลคลังแยกโหลด (`collections-alive.js` โหลดตอนเริ่ม, `collections-dead.js` lazy-load), PWA manifest (`manifest.webmanifest`).
- **Intended Users & Critical Outcomes.** ผู้ใช้ภาษาไทยบนมือถือและเดสก์ท็อปที่ต้องการ (1) ค้นหา กรอง เรียง และเปิดรายการคลัง XBep, (2) วางลิงก์ Google Drive หรือเปิด deep link `#/f/<id>` เพื่อสำรวจไฟล์, (3) เล่นวิดีโอและดูรูป/PDF พร้อมจัดการรายการโปรดและดูภายหลัง และ (4) คงการใช้งานได้แม้อยู่บนจอแคบ โหมดมืด/สว่าง หรือเครือข่ายขัดข้อง.

### 2.2 หลักฐานเอกสารอ้างอิงและข้อขัดแย้ง
| เอกสาร | ขอบเขตและผู้รับสาร | วันที่/รุ่นที่ระบุ | หมายเหตุและข้อขัดแย้งที่พบ |
| --- | --- | --- | --- |
| [README.md](file:///f:/Projects/Google-Drive-File-Viewer/README.md) | คู่มือเปิดเว็บ, โครงสร้าง 18 สคริปต์ และคำสั่งตรวจงาน (นักพัฒนา) | `2026-10-02` | โครง DAG ตรงกับ [index.html](file:///f:/Projects/Google-Drive-File-Viewer/index.html#L714-L731). |
| [CONTEXT.md](file:///f:/Projects/Google-Drive-File-Viewer/CONTEXT.md) | คำศัพท์โดเมน `น้ำพุ่ง` (`squirting`) | ไม่ระบุวันที่ | UI ใช้คำ `น้ำพุ่ง` ตรงข้อกำหนด. |
| [0001-tags-drive-appdata-sync.md](file:///f:/Projects/Google-Drive-File-Viewer/docs/adr/0001-tags-drive-appdata-sync.md) | การซิงก์แท็กผ่าน Drive `appDataFolder` | `2026-10-04` (accepted) | ตรงกับกลไก `personal-sync.js`. |
| [mobile-media-acceptance-2026-09-30.md](file:///f:/Projects/Google-Drive-File-Viewer/docs/mobile-media-acceptance-2026-09-30.md) | ตารางตรวจรับสื่อบนมือถือจริง (Brave/Chrome/Safari) | `2026-09-30` | ทุกแถวยังระบุว่า "ยังไม่ได้ทดสอบ" จึงยังปิด gap อุปกรณ์จริงไม่ได้. |
| [public-stream-worker.md](file:///f:/Projects/Google-Drive-File-Viewer/docs/public-stream-worker.md) | รายละเอียด Worker และ OAuth PKCE `2026-12-29-r5` | `2026-12-29` | สอดคล้องกับซอร์ส แต่ footer ใน [index.html](file:///f:/Projects/Google-Drive-File-Viewer/index.html#L90) ยังค้าง `v20261226`. |
| [authenticated-video.md](file:///f:/Projects/Google-Drive-File-Viewer/docs/authenticated-video.md) | สตรีมผ่าน Service Worker และ fallback | `2026-12-29` | เป็นข้อกำหนดอ้างอิงฝั่ง client player. |

### 2.3 กฎการสุ่มตรวจ การแยกเครือข่าย และสิ่งที่อยู่นอกขอบเขต
- **Sampling Rule.** ตรวจครบทั้ง 3 มุมมองหลัก (`home`, `collections`, `browser`), โอเวอร์เลย์ (`myLibraryDrawer`, `recoCard`, `videoModal` chrome), ทดสอบ 14 ความกว้างหน้าจอ (`320` ถึง `1920` CSS px), dark และ light themes, Resize Text `200%`, Reflow `320×568`, `prefers-reduced-motion`, `print` media และ dual-engine Chrome + Edge.
- **Isolation.** ใช้ `createDevServer` จาก [dev_server.js](file:///f:/Projects/Google-Drive-File-Viewer/tools/dev_server.js) บน `127.0.0.1` port ชั่วคราว พร้อม flag `--host-resolver-rules="MAP * ~NOTFOUND, EXCLUDE 127.0.0.1, EXCLUDE localhost"` และ CDP `Fetch.enable` ดักจับทุกคำขอภายนอกและตอบกลับด้วย synthetic fixture ในหน่วยความจำ (Google Fonts ตอบ CSS ว่าง จึงตรวจฟอนต์ fallback บนเครื่องจริง).
- **Exclusions & Unknowns.** ไม่ทดสอบการสตรีมวิดีโอ/PDF/OAuth กับ Google Drive จริง, ไม่มี Firefox/Safari WebKit/มือถือจริง, ไม่มี screen reader AT (NVDA/VoiceOver), ไม่มีข้อมูลภาคสนาม CrUX/RUM และไม่มี baseline ภาพที่ได้รับอนุมัติสำหรับ commit `5099cb3`. ไฟล์ภาพชั่วคราวและ JSON ผลรันถูกเก็บไว้เฉพาะใน disposable scratch storage และไม่ถูกคัดลอกหรือลิงก์ลงรีโป.

## 3. ตารางสรุปคะแนนแบบถ่วงน้ำหนัก (SCORING RULES v3)

การจัดสรรเคสทั้ง **47** เคส (1 เคสต่อ 1 หมวดหลัก) ถูกกำหนดตายตัวก่อนการทดสอบจริง และไม่มีการหักคะแนนซ้ำข้ามเคสหรือซ้ำซ้อนต่อ Finding เดียวกัน. สูตร Execution coverage คือ `(Pass + Fail) / (Pass + Fail + Blocked + Not tested)`. คอลัมน์รายหมวดแสดงค่าความละเอียดเต็มหรือเศษส่วนจริง และปัดทศนิยม 1 ตำแหน่งเฉพาะแถวรวมเท่านั้น.

| หมวดหมู่ (Topic IDs) | น้ำหนัก | เคสที่เกี่ยวข้อง | Pass | Fail | Blocked | คะแนนต่อเคส | คะแนนที่ได้ | คะแนนเต็มที่ประเมินได้ | เต็มที่เกี่ยวข้อง | Coverage |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| Visual hierarchy and composition (`FE01,02,07,08`) | 15 | 6 | 3 | 3 | 0 | 2.50 | 7.50 | 15.00 | 15.0 | 100.0% |
| Typography and spacing (`FE03,05`) | 10 | 4 | 1 | 3 | 0 | 2.50 | 2.50 | 10.00 | 10.0 | 100.0% |
| UX and navigation (`FE09 ถึง 11,13,14`) | 10 | 5 | 2 | 3 | 0 | 2.00 | 4.00 | 10.00 | 10.0 | 100.0% |
| Responsive and visual regression (`FE15,18,26`) | 10 | 5 | 1 | 2 | 2 | 2.00 | 2.00 | 6.00 | 10.0 | 60.0% |
| Accessibility (`FE04,16`) | 10 | 6 | 1 | 4 | 1 | `10/6` | `10/6` (1.67) | `50/6` (8.33) | 10.0 | 83.3% |
| Functional behavior (`FE12,19`) | 10 | 5 | 5 | 0 | 0 | 2.00 | 10.00 | 10.00 | 10.0 | 100.0% |
| Performance (`FE20`) | 10 | 4 | 1 | 2 | 1 | 2.50 | 2.50 | 7.50 | 10.0 | 75.0% |
| Code and architecture (`FE21,22`) | 10 | 4 | 2 | 2 | 0 | 2.50 | 5.00 | 10.00 | 10.0 | 100.0% |
| Design system (`FE06,23`) | 5 | 2 | 0 | 2 | 0 | 2.50 | 0.00 | 5.00 | 5.0 | 100.0% |
| Motion (`FE17`) | 5 | 2 | 1 | 1 | 0 | 2.50 | 2.50 | 5.00 | 5.0 | 100.0% |
| SEO and reliability (`FE24,25`) | 5 | 4 | 3 | 1 | 0 | 1.25 | 3.75 | 5.00 | 5.0 | 100.0% |
| **รวมทั้งหมด** | **100** | **47** | **20** | **23** | **4** | - | **41.4** | **91.8** | **100.0** | **91.5%** |

หมายเหตุ การตรวจสอบสถานะเคสทั้งหมดมี `Not tested = 0` และ `N/A = 0` (ไม่มีการปรับสเกล `41.4 / 91.8` เป็นเต็ม 100 และคะแนนไม่ทับซ้อนความสำคัญของ Findings).

## 4. สารบัญเส้นทาง โครงหน้า โอเวอร์เลย์ และตาราง Route × Viewport × State

แอปเป็น Single Page App ที่สลับมุมมองผ่าน `data-active-view` บน `#pageShell` และ hash route `#/f/<folderId>`.
- **Routes / Views.** `home` (ค่าเริ่มต้น แสดง auth row, `#homeShelves`, `#videoCacheSettings`, `#linkInputCard`, `#collectionsCard`, `#browserCard`), `collections` (ซ่อนการ์ดอื่นเหลือคลัง XBep), `browser` (เปิดจากเมนูหรือ `#/f/<id>`).
- **Overlays & Popovers.** `#myLibraryDrawer` (side sheet/bottom sheet มือถือ), `#lightbox` (รูปภาพและ PDF), `#videoModal` (เครื่องเล่นวิดีโอและเมนูช่วยเหลือ `#vidHelp`), `#recoCard` (การ์ดแนะนำ), `#collFilterDrawer`, `.coll-more`, `#collMenuPanel` (≤560px) และ `#toast`.
- **Integrations (mocked ในรอบนี้).** Google Identity Services, Google Drive API v3, Google Fonts, Cloudflare Worker (`/auth/status`, `/telemetry`, `/?id=...`), `drive-stream-sw.js`.

| Route / Overlay | Viewport | State | ผลลัพธ์ | Evidence IDs |
| --- | --- | --- | --- | --- |
| `home` | `1440×900` (Dark) | Cold load / Populated | CLS `0.6163`, contrast Dark ผ่าน 287/287, `#pageRail` sticky ทำงานปกติ | `EV-04`, `EV-05`, `EV-06` |
| `home` | `1440×900` (Light) | Steady-state Light | พบ contrast ต่ำกว่า `4.5:1` จำนวน 5 จุดบนชิป/ป้ายสถานะ | `EV-07`, `EV-17` |
| `home` | `768×1024` (Dark) | Tablet portrait | แถบข้างซ่อนเป็น bottom nav 5 ปุ่ม, `#topSearch` บีบเหลือ ~9-10 ตัวอักษรไทยและตัดกลางตัว | `EV-17` |
| `home` | `375×812` (Dark, touch) | Mobile portrait | ลำดับ 3 แถวอ่านชัด แต่มี target `<44px` 71 จุด และ `<24px` แบบยืนเดี่ยว 5 จุด, `/` ยังโชว์ | `EV-13`, `EV-17` |
| `home` | `320×568` (Dark, touch) | Reflow `1.4.10` | ไม่มี horizontal scroll แต่ปุ่ม `มืด` ตกบรรทัดโดดเดี่ยวและแถบล่างตัดครึ่งชื่อ `โพสต์ #50` | `EV-14`, `EV-17` |
| `home` | `1440×900` | Resize Text `200%` | ไม่มี overflow หรือ clip เชิงกล่อง แต่ชื่อการ์ดตัดวันที่หายจนเห็นชื่อซ้ำ | `EV-14`, `EV-17` |
| `home` | `1440×900` | Print emulation | ไม่มี `@media print` พิมพ์พื้นดำ sidebar และปุ่มควบคุมครบชุด | `EV-15`, `EV-17` |
| `collections` | `1440×900` | Filter / Sort / Empty / Reset | กรอง `เกม` และเรียง `size-desc` (`34.2 GB`) ผ่าน แต่ `#topSearch` ค้างหลังล้างตัวกรอง และหัวกรอง 6 แถวดันการ์ดลง | `EV-09`, `EV-17` |
| `browser` | `1440×900` | `#/f/mock-folder-thai-01` | เรนเดอร์ชื่อไทยยาวครบไม่ตัดสระบน แต่ `#linkError` แดงเก่ายังค้างด้านบน | `EV-11`, `EV-17` |
| `browser` | `1440×900` | Empty / HTTP 500 + Retry / Offline | กู้คืน HTTP 500 ได้ในครั้งที่ 2 แต่ไอคอนในปุ่ม `ลองใหม่` ขยาย `44×44px` และ breadcrumb เก่าค้าง | `EV-11`, `EV-17` |
| `#myLibraryDrawer` | `375×812` | Empty | โฟกัสไม่เข้า drawer, `Tab` หลุดออกหน้าหลัง, ข้อความว่าง `ดูภายหลัง` ตัวใหญ่ขาวขัดกับส่วนอื่น | `EV-10`, `EV-17` |
| `#videoModal` | `1440×900` | Open chrome | ไม่มี `role="dialog"` / `aria-modal`, ปุ่ม fullscreen ซ้ำ, ปุ่มปิดอยู่มุมล่างขวา | `EV-12`, `EV-17` |
| `home` (Edge) | `1440×900` / `375×812` | Smoke parity | บูตสำเร็จ 8 การ์ด, rail ซ่อนบนมือถือ, tabs แสดง, overflow `false`, console errors `0` | `EV-16` |

## 5. รายการหลักฐานรวม (Unified Evidence Ledger)

### 5.1 ดัชนีหลักฐาน (`EV-01` ถึง `EV-18`)
- `EV-01`: `node tools/health_check.js` exit `0` (22 root JS/MJS, 335/335 sync, 18 local scripts `defer`/`?v=`/IIFE).
- `EV-02`: `node tools/collection_data.js check` exit `0` (`สองฝั่งตรงกัน 335 รายการ`).
- `EV-03`: `node --test "tests/*.cjs"` exit `0` (`303/303` pass, `0` fail, `0` skipped, `23.75s`).
- `EV-04`: Cold-load metrics Chrome `159.0.8154.113` (`fcp=208ms`, `lcp=208ms`, `cls=0.6163`, `longTasks=[65]`, `dcl=224ms`, `load=297ms`, `resources=31`, `transfer=919144B`, `domNodes=1114`, `fontsLoaded=[]`, `fontLinkRel="stylesheet"`).
- `EV-05`: CLS attribution check (`start=272ms`, `#videoCacheSettings` เลื่อนจาก `y=167` ไป `y=889`, `#linkInputCard`/`#collectionsCard`/`#browserCard` shifted จากการแสดง `#homeShelves`).
- `EV-06`: Sticky rail & Dark contrast (`htmlHeight=900px`, `bodyHeight=900px`, `shellHeight=2378px`, `beforeTop=0`, `afterTop=0` ที่ `scrollTop=800`, `contrastDark: 287 checked, 0 fails`).
- `EV-07`: Steady-state Light contrast (`transition:none`, rAF×2) พบ `5` รายการต่ำกว่า `4.5:1` (`3.28`, `3.50`, `4.33`, `4.33`, `4.35`).
- `EV-08`: AX tree (`mainLandmark=0`, `banner=1`, `navigation=0`, `complementary=1`, headings `h3,h3,h3,h2,h3`, `unnamedInteractive=[]`, `toastVisibleInAxTree=true`).
- `EV-09`: Collections runtime + dual-search mirror test (`viewSwitchMs=24.4`, `sortMs=3.3`, `searchMs=0.8`, `firstBadge="💾 34.2 GB"`, `contentChips` 8 รายการรวม `เกม 13`, `emptyVisible=true`, `afterClear={top:"ทดสอบบั๊ก",coll:""}`, `afterExpand={top:"ทดสอบล้างตัวกรอง",coll:""}`, `slotReparenting` คืนปุ่มปกติ).
- `EV-10`: Keyboard & `#myLibraryDrawer` focus test (`logoTag="DIV"`, `logoTabIndex=null`, `slashFocused="topSearch"`, `activeAfterOpen="myLibraryToggle"`, `focusInsideDrawer=false`, `Tab` 6 ครั้งหลุดออกนอก drawer ทั้งหมด, `drawerAfterEsc.isOpen=false`).
- `EV-11`: Browser deep-link / error / retry / offline tests (`#/f/mock-folder-thai-01` เรนเดอร์ 4 การ์ด, `#/f/mock-empty-01` แสดงข้อความว่าง, `#/f/mock-error-500` แสดง error และกด `ลองใหม่` กู้คืนสำเร็จที่ `calls=2`, `#/f/mock-offline-01` แสดงข้อความเครือข่ายขัดข้อง).
- `EV-12`: Video modal / lightbox / reco / invalid-link checks (`videoModalRole=null`, `lightboxRole=null`, `openTabRel="noopener"`, `recoTest.opened=true`, `invalidLinkTest.alertShown=true`, `inputRetained="not-a-drive-url-ภาษาไทย"`, `role="alert"`).
- `EV-13`: Overflow sweep 14 widths (`docSW <= vw` ทุกความกว้าง `320` ถึง `1920`, ปิด `<details>` แล้วเหลือเพียง `.shelf-card` ในแถวเลื่อนแนวนอน) และ touch targets `375×812` (`under44Count=71`, `under24Count=9` เป็น raw checkbox ใน `<details>` ปิด 3 ตัว + ใน `<label>` 1 ตัว + เป้าหมายมองเห็นยืนเดี่ยว 5 จุด).
- `EV-14`: Reflow `320×568` (`scrollWidth=320`, `hasHorizontalScroll=false`) และ Resize Text `200%` ที่ `1440×900` (`scrollWidth=1425`, `clippedCount=0`).
- `EV-15`: Emulated `prefers-reduced-motion` (`railBtnTransitionDuration=1e-05s`, `cardAnimationDuration=1e-05s`) และ `print` (`railVisible=true`, `headerActionsVisible=true`, `settingsVisible=true`, `bodyBg="rgb(11, 12, 15)"`).
- `EV-16`: Microsoft Edge `Edg/159.0.4402.78` smoke parity (`1440×900` & `375×812`, `collCards=8`, `overflow=false`, `consoleErrors=0`, `exceptions=0`, `localFailed=0`).
- `EV-17`: ผลตรวจภาพแคปเจอร์ 12 ภาพโดย Visual Screenshot Auditor subagent (ข้อความล้วนในหน่วยความจำ, ครอบคลุม home 1440/768/375/320, light, collections, browser-thai, error-500, drawer-375, resize-200, print-1440, video-modal-1440).
- `EV-18`: Static source audit ([index.html](file:///f:/Projects/Google-Drive-File-Viewer/index.html), [styles.css](file:///f:/Projects/Google-Drive-File-Viewer/styles.css), [nav-shell.js](file:///f:/Projects/Google-Drive-File-Viewer/nav-shell.js), [app-core.js](file:///f:/Projects/Google-Drive-File-Viewer/app-core.js), [collection-viewer.js](file:///f:/Projects/Google-Drive-File-Viewer/collection-viewer.js), [personal-sync.js](file:///f:/Projects/Google-Drive-File-Viewer/personal-sync.js), [drive-explorer.js](file:///f:/Projects/Google-Drive-File-Viewer/drive-explorer.js), [drive-stream-sw.js](file:///f:/Projects/Google-Drive-File-Viewer/drive-stream-sw.js), [manifest.webmanifest](file:///f:/Projects/Google-Drive-File-Viewer/manifest.webmanifest), [dev_server.js](file:///f:/Projects/Google-Drive-File-Viewer/tools/dev_server.js)).

### 5.2 ตาราง Case Ledger ทั้งหมด (47 เคส)

| Case ID | Topic IDs | Requirement | Method and fixture | Expected | Actual | Status and reason | Evidence IDs |
| --- | --- | --- | --- | --- | --- | --- | --- |
| `FE-C01` | `FE01` | First viewport value & focal clarity | Chrome `1440`/`768`/`375` + screenshot review | ผู้ใช้เข้าใจว่าเป็นคลัง Google Drive ภาษาไทยและเห็นทางเริ่มใช้งานเหนือรอยพับ | สื่อสารชัดเจนทั้ง 3 ขนาด (`ส.ค. 69`, auth row, search, เมนูหลัก) | **Pass** (ชัดเจนเหนือรอยพับทั้งเดสก์ท็อปและมือถือ) | `EV-04`, `EV-17` |
| `FE-C02` | `FE01` | Logical heading hierarchy | AX tree + static `index.html` | มี `<h1>` และลำดับหัวข้อไม่ข้ามขั้น | `h1Count=0`, AX headings เป็น `h3,h3,h3,h2,h3` | **Fail** (`FEF-07`) ไม่มี `<h1>` และ `h3` มาก่อน `h2` | `EV-08`, `EV-18` |
| `FE-C03` | `FE02` | Grid, alignment & sticky rail | Chrome scroll `800px` at `1440×900` | `#pageRail` sticky ค้างขอบบนและกริดสมดุล | `beforeTop=0`, `afterTop=0`, `shellHeight=2378px`, กริด 4/3/1 สมดุล | **Pass** (sticky rail และ rhythm ถูกต้อง) | `EV-06`, `EV-17` |
| `FE-C04` | `FE02` | Card density & composition stability | Screenshot review (`collections-1440`, `error-500`, `browser-thai`) | การ์ดไม่ถูกดันตกขอบและปุ่มไม่บิดเบี้ยว | หัวกรองคลัง 6 แถวเห็นการ์ดเต็มแถวเดียว, ปุ่ม `ลองใหม่` เพี้ยนจาก SVG `44px`, การ์ด `FOLDER`/`PDF` โล่งล่าง | **Fail** (`FEF-04`, `FEF-19`) โครงสร้างปุ่มเพี้ยนและสัดส่วนความหนาแน่นเสีย | `EV-17`, `EV-18` |
| `FE-C05` | `FE07` | Art direction coherence | Visual audit Dark & Light `1440×900` | เอกลักษณ์ Linear Studio Pro-App สม่ำเสมอ | โทนมืด/สว่างสะอาด คมชัด ไม่มีเอฟเฟกต์รกที่บั่นทอนงานหลัก | **Pass** (ภาพลักษณ์สอดคล้องทั้งสองธีม) | `EV-06`, `EV-17` |
| `FE-C06` | `FE08` | Assets, SVG sizing & license records | Static repo check + `error-500` screenshot | SVG ขนาดถูกต้อง ไม่มีไฟล์ค้างไร้การใช้งาน และมีบันทึกสิทธิ์ | `.state-box svg` ขยายไอคอนปุ่ม `ลองใหม่` เป็น `44px`, พบ `gdfv-logo-512.png` (284 KB, 0 refs) และไม่มีไฟล์ license | **Fail** (`FEF-04`, `FEF-16`) SVG เพี้ยนและขาดเอกสาร/ความสะอาดทรัพย์สิน | `EV-17`, `EV-18` |
| `FE-C07` | `FE03` | Font pairing, preload & fallback | Runtime `fontLinkRel` + offline fallback render | จับคู่ `Noto Sans Thai` + `Inter` และเปิด stylesheet ทันที | `nav-shell.js:4-5` ปรับ `#googleFontsPreload` เป็น `stylesheet`, fallback ภาษาไทยอ่านได้ชัด | **Pass** (จัดการฟอนต์และ fallback ถูกต้อง) | `EV-04`, `EV-18` |
| `FE-C08` | `FE03` | Long Thai tone-mark & truncation | Mock long Thai names + `#topSearch` screenshots | ไม่ตัดสระ/วรรณยุกต์ และไม่ตัดกลางตัวอักษรแบบห้วน | ชื่อการ์ดไม่ตัดสระบน แต่ `#topSearch` ตัดกลางตัวอักษรไทยชิด `/` ทุกขนาดจอ `768`/`375`/`320` | **Fail** (`FEF-08`) ข้อความค้นหาตัดกลางตัวอักษร | `EV-11`, `EV-17`, `EV-18` |
| `FE-C09` | `FE05` | Spacing & equivalent-row alignment | Visual audit `drawer-375`, `browser-thai-1440` | องค์ประกอบระดับเดียวกันมี spacing และ typography เท่ากัน | ข้อความว่าง `ดูภายหลัง` (`personal-sync.js:390`) เป็นตัวขาวหนาใหญ่, `ใช้เป็นปกโฟลเดอร์` ตัด 2 บรรทัดข้างปุ่มบรรทัดเดียว | **Fail** (`FEF-12`) การจัดรูปแบบไม่สม่ำเสมอข้ามโมดูล | `EV-17`, `EV-18` |
| `FE-C10` | `FE05` | Compact mobile spacing (`320` ถึง `560px`) | Screenshot `home-320-reflow.png` + `home-375-dark.png` | ปุ่มไม่ตกบรรทัดโดดเดี่ยวและเนื้อหาแรกไม่ถูกบัง | ที่ `320×568` ปุ่ม `มืด` ตกบรรทัดขวาโดดเดี่ยว และแถบล่างบังตัดครึ่ง `โพสต์ #50` | **Fail** (`FEF-10`) crowding และการบังข้อความที่ `320px` | `EV-14`, `EV-17` |
| `FE-C11` | `FE09` | IA grouping & shortest deep-link route | Source `nav-shell.js` + `#/f/mock-folder-thai-01` | เส้นทางหลักแยกชัดและ deep link เข้าตรง `browser` | `syncViewFromHash` พาเข้า `browser` ทันทีโดยไม่ผ่านหน้าอื่น | **Pass** (โครงสร้างนำทางหลักและ deep link ชัดเจน) | `EV-11`, `EV-18` |
| `FE-C12` | `FE10` | Navigation state & error/breadcrumb cleanup | Navigate invalid link -> `#/f/mock-folder-thai-01` -> `#/f/mock-error-500` | ล้าง `#linkError` และอัปเดต breadcrumb เมื่อเปลี่ยนโฟลเดอร์ | `#linkError` แดงเก่ายังค้างทั้งหน้าสำเร็จและหน้า 500, breadcrumb เก่าค้างบนหน้า 500 | **Fail** (`FEF-05`) สถานะเก่าค้างข้ามเส้นทาง | `EV-11`, `EV-17`, `EV-18` |
| `FE-C13` | `FE11` | Pointer/keyboard/mirror interactions | Click `#collSearchClear` & `#collExpandAll`, press `/` | `/` โฟกัส `#topSearch`, ปุ่มล้างซิงก์ทั้งสองช่องตรงกัน | `/` ทำงานได้ แต่หลังกด `#collSearchClear`/`#collExpandAll` ช่อง `#topSearch` ยังค้างข้อความเก่า | **Fail** (`FEF-03`) ลำดับ event listener ทำให้ช่องค้นหาไม่ซิงก์ | `EV-09`, `EV-10`, `EV-18` |
| `FE-C14` | `FE13` | Thai microcopy, terminology & version stamp | Source + `collections-1440-dark` + `CONTEXT.md` | ใช้คำ `น้ำพุ่ง`, ตัวเลขสถานะเข้าใจง่าย, รุ่นหน้าเว็บตรงจริง | ใช้ `น้ำพุ่ง` ถูกต้อง แต่แถบสถานะ `102/335` คู่ `ย้าย/เสีย 291` ชวนบวกเป็น `393`, `ชื่อไม่มีวันที่` โผล่ข้างวันที่จริง, footer ค้าง `v20261226` | **Fail** (`FEF-11`) ข้อความ/ตัวเลขและเวอร์ชันขัดแย้ง | `EV-17`, `EV-18` |
| `FE-C15` | `FE14` | CTA hierarchy & safe user path | Source + home/error screenshots | ปุ่มหลักชัด ไม่มี dark pattern และมีทางออก Drive โดยตรง | CTA `เปิด`, `ลงชื่อเข้าใช้ Google`, `ลองใหม่` และ `เปิดใน Drive ↗` ชัดเจน | **Pass** (เส้นทางการกระทำโปร่งใส) | `EV-11`, `EV-17` |
| `FE-C16` | `FE15` | Responsive sweep & mobile touch targets | 14-width sweep (`320` ถึง `1920`) + `375×812` target measure | ไม่มี overflow หน้า, แตะง่าย (`≥44px`, ขั้นต่ำ `≥24px`) | ไม่มี horizontal overflow ทุกความกว้าง แต่ `375px` มี `71` เป้าหมาย `<44px` และ `5` เป้าหมายมองเห็นยืนเดี่ยว `<24px` (`.shelf-all` `23px`, `#topSearch` `18px`, `<summary>` `22px`) | **Fail** (`FEF-09`, `FEF-10`) เป้าหมายสัมผัสเล็กเกินเกณฑ์ | `EV-13`, `EV-17` |
| `FE-C17` | `FE18` | Modern CSS/JS compat + dual Chromium | Chrome `159` + Edge `159` boot/layout smoke | รองรับ fallback (`100vh`/`100dvh`, `-webkit-`) และผ่านทั้ง Chrome/Edge | ทั้ง Chrome และ Edge บูตสะอาด, `collCards=8`, `overflow=false`, `consoleErrors=0` | **Pass** (ผ่านทั้งสอง Chromium engine ในเครื่อง) | `EV-04`, `EV-16`, `EV-18` |
| `FE-C18` | `FE18` | Firefox, Safari WebKit & physical mobile | Host browser & docs check | ทดสอบข้าม engine และมือถือจริงตามแผน | ไม่มี Firefox, Safari WebKit และอุปกรณ์จริง (`docs/mobile-media-acceptance-2026-09-30.md` ยังว่าง) | **Blocked** (ขาดเบราว์เซอร์ต่าง engine และอุปกรณ์จริง) | `EV-18` |
| `FE-C19` | `FE26` | Print preview & `@media print` | Chrome `emulateMedia({ media: 'print' })` | ซ่อน chrome พิมพ์พื้นสว่างอ่านง่าย | ไม่มี `@media print` เลย พิมพ์พื้นดำ `rgb(11,12,15)`, sidebar และปุ่มครบชุด | **Fail** (`FEF-13`) ไม่มี print stylesheet | `EV-15`, `EV-17`, `EV-18` |
| `FE-C20` | `FE26` | Visual regression vs approved baseline | Check `gui-test-screenshots/` | เทียบกับ baseline ที่อนุมัติของ commit `5099cb3` | มีเพียงภาพเก่าเดือน พ.ย. 2026 แบบ ad-hoc ไม่ตรง revision/fixtures | **Blocked** (ไม่มี baseline ภาพที่อนุมัติ) | `EV-18` |
| `FE-C21` | `FE04` | Dark & Light WCAG AA contrast | Alpha-composited RGB audit (steady-state) | ข้อความปกติ `≥4.5:1`, ข้อความใหญ่ `≥3.0:1` | Dark ผ่าน `287/287` (`0` fails), แต่ Light ตก `5` คู่สีป้าย/ชิป (`3.28:1` ถึง `4.35:1`) | **Fail** (`FEF-06`) Light mode ตกเกณฑ์ contrast 5 จุด | `EV-06`, `EV-07` |
| `FE-C22` | `FE16` | Landmarks, ARIA validity & live regions | AX tree + `index.html` static check | มี `<main>`, skip link, ARIA ถูกต้อง, toast ไม่รั่วก่อนใช้ | `mainLandmark=0`, `skipLink=0`, `4` `<div>` มี `aria-label` ไร้ `role`, `#toast` โผล่ `"สำเร็จ!"` ใน AX tree ไม่มี `role="status"` | **Fail** (`FEF-07`) ขาด landmark/skip link และ ARIA/toast ผิด | `EV-08`, `EV-18` |
| `FE-C23` | `FE16` | Keyboard operability & focus-visible | Source + `#railLogo` & `styles.css:491` check | ทุกตัวกดถึงด้วยคีย์บอร์ดและมี `:focus-visible` ครบ | `#railLogo` เป็น `<div>` `tabindex=null`, `styles.css:491` ไม่ครอบ `a`, `select`, `summary` แบบ global | **Fail** (`FEF-07`) ขาดการเข้าถึงด้วยคีย์บอร์ดและ focus ring ครบถ้วน | `EV-10`, `EV-18` |
| `FE-C24` | `FE16` | Dialog/overlay focus trap & ARIA | Runtime Tab×6 + Esc on `#myLibraryDrawer`; check modals | ย้ายโฟกัสเข้า dialog, ขัง Tab, คืนโฟกัส และมี `role="dialog"` | `#myLibraryDrawer` ไม่ย้าย/ไม่ขังโฟกัส (`Tab` ออกไป `#themeToggle`/`#authBtn`), `#videoModal`/`#lightbox` ไม่มี `role="dialog"`/`aria-modal` | **Fail** (`FEF-02`) dialog accessibility ไม่ครบ | `EV-10`, `EV-12` |
| `FE-C25` | `FE16` | Resize Text `1.4.4` (200%) & Reflow `1.4.10` | Separate tests: `1440×900` `fontSize:200%` และ `320×568` | ไม่มี 2D scroll ที่ `320px` และไม่ตัดข้อความเมื่อขยาย `200%` | Reflow `320×568` `scrollWidth=320`, `200%` `scrollWidth=1425`, `clippedCount=0` | **Pass** (ผ่านทั้งสองเกณฑ์แยกกัน) | `EV-14`, `EV-17` |
| `FE-C26` | `FE16` | Live screen reader announcement check | Environment capability check | ทดสอบเสียงอ่านจริงด้วย NVDA/VoiceOver | ไม่มี screen reader AT ในสภาพแวดล้อม headless ที่แยกเครือข่าย | **Blocked** (ต้องทดสอบด้วย AT จริงเพิ่มเติม) | `EV-08` |
| `FE-C27` | `FE19` | Collections search/filter/sort/paging/sync | Chrome runtime interaction + `localStorage` | กรอง, เรียง `size-desc`, แบ่งหน้า, empty, reset, slot reparenting ทำงาน | `เกม 13`, `size-desc` แสดง `💾 34.2 GB`, reset คืน `102/335`, เก็บ 12 `gdv_*` keys, slot reparenting คืนปกติ (เรื่อง `#topSearch` หักครั้งเดียวที่ `FE-C13`) | **Pass** (ฟีเจอร์หลักคลังทำงานถูกต้อง) | `EV-09` |
| `FE-C28` | `FE19` | Reco, theme, explorer, modals & zero errors | Chrome runtime + console/exception trackers | ฟีเจอร์หลักทำงานและไม่มี JS console error/exception | `recoTest`, theme toggle, Drive render ผ่านครบ, `console=[]`, `exceptions=[]`, `localFailed=[]` | **Pass** (ทำงานสะอาดไม่มี runtime errors) | `EV-11`, `EV-12` |
| `FE-C29` | `FE12` | Loading, empty & populated states | Mocked empty folder, `#collEmpty`, `#myLibraryDrawer`, reco | แสดงสถานะครบถ้วนชัดเจน | พบข้อความโหลด/ว่าง/มีข้อมูลครบทุกจุดทดสอบ | **Pass** (UI states ครบถ้วน) | `EV-09`, `EV-11`, `EV-12` |
| `FE-C30` | `FE12` | Error (invalid URL, 500, offline) & retry | Mock invalid input, HTTP 500->200, `InternetDisconnected` | แจ้งปัญหาชัด, คงค่าอินพุต และกดลองใหม่ฟื้นตัวได้ | invalid URL `role="alert"` คงอินพุต, HTTP 500 กด `ลองใหม่` ฟื้นตัวที่ `calls=2`, offline แสดงปุ่มลองใหม่ | **Pass** (การกู้คืนจาก error ทำงานได้จริง) | `EV-11`, `EV-12` |
| `FE-C31` | `FE19` | Automated test suite & health checks | `health_check.js`, `collection_data.js`, `tests/*.cjs` | ทุกคำสั่ง exit `0` และไม่มี test fail | exit `0` ทั้งหมด, `303/303` Node tests pass | **Pass** (ชุดตรวจอัตโนมัติผ่านครบ) | `EV-01`, `EV-02`, `EV-03` |
| `FE-C32` | `FE20` | Boot payload, unminified assets & splitting | Static byte sum + Network `transferSize` | payload กระชับ มี minify/splitting ที่เหมาะสม | boot `960,594B` uncompressed (`919,144B` local transfer, 31 requests), 18 สคริปต์และ CSS ยังไม่ minify (ยกเว้น `collections-dead.js` ที่ lazy-load) | **Fail** (`FEF-14`) boot payload ใหญ่และไม่ minify | `EV-04`, `EV-18` |
| `FE-C33` | `FE20` | Cold-load FCP/LCP/CLS/long tasks | Chrome `PerformanceObserver` at `1440×900` | CLS `<0.10` (ดี) และไม่มี layout jump ใหญ่ | `fcp=208ms`, `lcp=208ms`, **`cls=0.6163`** (Poor `>0.25`), long task `65ms`, DOM `1114` nodes | **Fail** (`FEF-01`) CLS สูงมากจากการดันการ์ด `+722px` | `EV-04`, `EV-05` |
| `FE-C34` | `FE20` | Local interaction latency | `performance.now()` timing on search/sort/switch | ตอบสนองไวในเครื่อง (แยกจาก field INP) | `viewSwitch=24.4ms`, `sort=3.3ms`, `search=0.8ms` | **Pass** (latency ในเครื่องตอบสนองเร็ว) | `EV-09` |
| `FE-C35` | `FE20` | Field Core Web Vitals (CrUX / RUM) | Check repo & available telemetry | มีข้อมูล percentile จริงของผู้ใช้ | ไม่มีชุดข้อมูล CrUX/RUM ในรีโปหรือสภาพแวดล้อม | **Blocked** (ไม่มีข้อมูลภาคสนาม) | `EV-18` |
| `FE-C36` | `FE21` | CSS/JS maintainability | Static metrics across CSS & 18 JS files | ไม่มี rule ซ้ำซ้อน ไฟล์ไม่ใหญ่เกินดูแลและไม่กลืน error | `styles.css` `3,628` บรรทัด, `@keyframes spin` ซ้ำ (L810/L2392), `!important` 9 จุด, `catch{}` ว่าง `155` จุด, 3 ไฟล์ JS เกิน `1,800` บรรทัด | **Fail** (`FEF-16`) หนี้ทางเทคนิคสูง | `EV-18` |
| `FE-C37` | `FE21` | Frontend repo asset hygiene | Root check + `git ls-files` + `index.html` | ไม่มีไฟล์สำรอง/รูปไร้การใช้งาน/inline styles เกลื่อน | พบ untracked `index.html.bak` (`186 KB`), `gdfv-logo-512.png` (`284 KB`, 0 refs), `29` inline `style=`, และ footer ค้าง `v20261226` | **Fail** (`FEF-16`, `FEF-11`) มีไฟล์ค้างและ metadata ล้าสมัย | `EV-18` |
| `FE-C38` | `FE22` | Script DAG, isolation & ownership | `health_check.js` + `browser-global-collision` / `full-dag` | DAG ทางเดียว, IIFE ครบ, ไม่ชน global | 18/18 classic modules ห่อ IIFE ครบและผ่านเทส collision + DAG | **Pass** (โครงสร้างโมดูลแยกขอบเขตดี) | `EV-01`, `EV-03` |
| `FE-C39` | `FE22` | Dynamic DOM & slot reparenting cleanup | Resize `1440 -> 500 -> 1440` | ย้ายปุ่มไป/กลับ `#collMenuPanel` สะอาดไม่ซ้ำ | `randomInPanel=true` ที่ 500px และคืน `randomInHeader=true`, `randomInPanel=false` ที่ 1440px | **Pass** (reparenting ทำงานสะอาด) | `EV-09` |
| `FE-C40` | `FE06` | Visual consistency across controls | Screenshot & code comparison across overlays | ตำแหน่งปุ่มปิด, empty states และปุ่ม fullscreen เป็นมาตรฐานเดียว | empty state `ดูภายหลัง` ไม่ใช้ `<p>`, ปุ่มปิด `#videoModal` อยู่ล่างขวา, fullscreen ซ้ำกับ native video | **Fail** (`FEF-12`) คอมโพเนนต์เท่าเทียมกันแตกแนว | `EV-17`, `EV-18` |
| `FE-C41` | `FE23` | Design tokens, z-index & manifest sync | CSS token scan + `manifest.webmanifest` | สี/ชั้น/breakpoint ใช้ token กลางและสีธีมตรงกัน | `64` hex (`71` บรรทัดนอก token blocks), `19` ค่า `z-index`, `theme-color` ไม่ตรง (`#0b0c0f` vs `#0d0e11`), ไม่มีเอกสาร tokens | **Fail** (`FEF-17`) token กระจัดกระจายและไม่ตรง manifest | `EV-18` |
| `FE-C42` | `FE17` | Motion timing & zero WebGL bloat | CSS keyframes + JS scan | transition กระชับ มีเป้าหมาย ไม่พึ่ง WebGL โดยไม่จำเป็น | `--transition: 0.16s cubic-bezier(0.16, 1, 0.3, 1)`, ไม่มี WebGL/3D | **Pass** (จังหวะการเคลื่อนไหวเหมาะกับงาน utility) | `EV-18` |
| `FE-C43` | `FE17` | `prefers-reduced-motion` in CSS & JS | Media emulation + JS `behavior:"smooth"` scan | ลด motion ทั้ง CSS และ JS scroll | CSS ลดเหลือ `0.01ms` สำเร็จ แต่ JS เรียก `behavior: "smooth"` 7 จุดโดยไม่ตรวจ `matchMedia` | **Fail** (`FEF-15`) JS ข้ามการเคารพ reduced motion | `EV-15`, `EV-18` |
| `FE-C44` | `FE24` | Public SEO metadata & indexing intent | `index.html` + root check | มี meta description/OG/canonical/robots หรือประกาศ `noindex` ชัด | ขาดทั้งหมด และ route `#/f/...` เป็น hash-only ไม่แยกหน้าให้ index | **Fail** (`FEF-18`) SEO/indexing intent ไม่ถูกกำหนด | `EV-18` |
| `FE-C45` | `FE24` | PWA manifest, lang, icons & status codes | `manifest.webmanifest` + `index.html` + `dev_server.js` | `lang="th"`, viewport, manifest/icons และ HTTP `403`/`404` ถูกต้อง | ครบถ้วนและ `dev_server.js` ตอบ `403`/`404` ตามสิทธิ์ | **Pass** (โครง PWA และ status codes พื้นฐานครบ) | `EV-18` |
| `FE-C46` | `FE25` | Safe rendering, CSP, `rel="noopener"`, no secrets | Source scan + runtime `openTabRel` | CSP แข็งแรง, ลิงก์นอกมี `noopener`, ไม่รั่ว secret ใน UI | CSP ล็อก `object-src 'none'`, `base-uri 'self'`, `form-action 'self'`, `target="_blank"` ไม่มี `rel="noopener"` = `0` | **Pass** (มาตรการความปลอดภัยฝั่งหน้าเว็บครบ) | `EV-12`, `EV-18` |
| `FE-C47` | `FE25` | Resilience, cancellation & offline recovery | SW source + HTTP 500/offline mocks | fail-closed SW update, cancel/retry/offline ฟื้นตัวได้ | `drive-stream-sw.js` fail-closed หาก `GDVStreamProtocol` หาย, error/offline กู้คืนได้ | **Pass** (รับมือความผิดพลาดเครือข่ายได้ดี) | `EV-11`, `EV-18` |

## 6. ตารางวิเคราะห์ตามหมวดเฉพาะทาง

### 6.1 Color Contrast ที่วัดจริง (Light Mode Steady-State อ้างอิง `FE-C21`, `EV-07`)
| Selector | ตัวอย่างข้อความ | ขนาด (px) | Foreground | Composited Background | Ratio | เกณฑ์ | ผล |
| --- | --- | ---: | --- | --- | ---: | ---: | --- |
| `span.source-status.available` | `🟢 Drive พร้อม` | 11.0 | `rgb(5, 150, 105)` | `rgb(229, 242, 239)` | **3.28** | 4.50 | Fail |
| `button.coll-stat-chip.is-btn` | `🟢 Drive พร้อม` | 11.5 | `rgb(5, 150, 105)` | `rgb(236, 249, 245)` | **3.50** | 4.50 | Fail |
| `span.coll-badge.nodate` | `ชื่อไม่มีวันที่` | 10.0 | `rgb(180, 83, 9)` | `rgb(246, 237, 227)` | **4.33** | 4.50 | Fail |
| `span.coll-kind.folder` | `FOLDER` | 10.0 | `rgb(180, 83, 9)` | `rgb(246, 237, 227)` | **4.33** | 4.50 | Fail |
| `button.coll-stat-chip.is-btn` | `🔴 ย้าย/เสีย` | 11.5 | `rgb(220, 38, 38)` | `rgb(254, 240, 240)` | **4.35** | 4.50 | Fail |

หมายเหตุ โหมดมืดผ่านครบ **287/287** text nodes (`EV-06`). ผลรอบแรกก่อนรอ CSS transition จบ (`1.14:1` ถึง `3.07:1`) ถูกคัดออกหลังตรวจยืนยันด้วย `transition: none` + `rAF×2` เพื่อไม่ให้รายงาน measurement artifact เป็นบั๊ก.

### 6.2 Responsive Overflow & Touch Targets (`FE-C16`, `EV-13`, `EV-14`)
- **Overflow Sweep (`320, 360, 375, 430, 560, 640, 680, 768, 899, 900, 1024, 1280, 1440, 1920`).** `documentElement.scrollWidth <= innerWidth` ครบทุก 14 ความกว้าง. หลังกรอง child ภายใน closed `<details>` ออกแล้ว พบเฉพาะ `.shelf-card` ที่ตั้งใจเลื่อนแนวนอนภายใน `#homeShelves` (`overflow-x: auto`).
- **Touch Targets (`375×812`).** พบ `71` รายการ `<44×44px` (เช่นปุ่ม header `40px`, `#authBtn` `37px`, `#collSearch` `40px`, `#collTagSync` `34px`). รายการ `<24px` ที่วัดได้ดิบมี `9` จุด แยกเป็น (ก) raw `<input type="checkbox">` ใน closed `#collFilterDrawer` 3 จุด, (ข) `#collSoloSquirt` `13×13px` ที่ห่อด้วย `<label class="coll-pill">` ขนาด `119×34px` 1 จุด และ (ค) **5 เป้าหมายมองเห็นยืนเดี่ยวที่ต่ำกว่า 24px** คือ `.shelf-all` (3 ปุ่ม `54×23px`), `#topSearch` `<input>` (`276×18px`), `<summary>คลิปที่เก็บไว้ในเครื่อง</summary>` (`325×22px`).

### 6.3 Performance & Initial Boot Payload (`FE-C32`, `FE-C33`, `EV-04`, `EV-05`)
| รายการ | ขนาดดิบ (bytes) | หมายเหตุ |
| --- | ---: | --- |
| `drive-explorer.js` | 142,585 | สคริปต์ใหญ่สุด (2,451 บรรทัด) |
| `styles.css` | 135,544 | ยังไม่ minify (3,628 บรรทัด) |
| `collections-alive.js` | 131,160 | ข้อมูลคลังใช้งานได้ (แยก `collections-dead.js` ออกเป็น lazy-load แล้ว) |
| `video-player.js` | 121,605 | 2,129 บรรทัด |
| `app-core.js` | 83,167 | 1,866 บรรทัด |
| `collection-viewer.js` | 73,649 | 1,300 บรรทัด |
| `index.html` + อีก 12 สคริปต์ | 272,884 | HTML 50,534B + JS ย่อย |
| **รวม Boot Payload (20 ไฟล์)** | **960,594** | Local transfer `919,144B` ข้าม 31 requests, DOM `1,114` nodes |

- **Cold-load Timings (Isolated Localhost).** FCP `208ms`, LCP `208ms`, DCL `224ms`, Load `297ms`, CLS **`0.6163`** (Poor), Long Task `[65ms]`. **ห้าม**นำตัวเลข interaction latency ในเครื่อง (`0.8` ถึง `24.4ms`) ไปสรุปแทน field INP หรือ field LCP percentiles.

## 7. ข้อค้นพบที่ยืนยันแล้วแยกตามต้นตอ (Confirmed Findings)

| Finding ID | ระดับ | ต้นตอหลัก | Case IDs | Evidence IDs | ผลกระทบหลัก |
| --- | --- | --- | --- | --- | --- |
| `FEF-01` | **P1** | `#homeShelves` ขยายตัวแทรกเหนือการ์ดตอนโหลด (`CLS 0.6163`) | `FE-C33` | `EV-04`, `EV-05` | เนื้อหาถูกดันลง `+722px` ที่ `t=272ms` เสี่ยงกดพลาด |
| `FEF-02` | **P1** | Dialog focus trap / restore และ `role="dialog"` ไม่ครบ | `FE-C24` | `EV-10`, `EV-12` | ผู้ใช้คีย์บอร์ดหลุดออกนอก `#myLibraryDrawer` และ AT ไม่รู้ว่าเป็น modal |
| `FEF-03` | **P1** | ลำดับ event listener ทำให้ `#topSearch` ไม่ซิงก์หลังล้างตัวกรอง | `FE-C13` | `EV-09`, `EV-18` | กดล้างแล้วยังเห็นคำค้นเก่าค้างบนแถบบน |
| `FEF-04` | **P1** | `.state-box svg` ขยายไอคอนในปุ่ม `#retryFolder` เป็น `44×44px` | `FE-C04`, `FE-C06` | `EV-17`, `EV-18` | ปุ่มหลักหน้า HTTP 500 พังและบิดสัดส่วน |
| `FEF-05` | **P1** | `#linkError` และ breadcrumb เก่าค้างเมื่อเปลี่ยน route ผ่าน hash | `FE-C12` | `EV-11`, `EV-17`, `EV-18` | หน้าโหลดสำเร็จยังแสดงข้อความแดงว่าลิงก์ผิด |
| `FEF-06` | **P2** | Light-mode badge/status contrast ต่ำกว่า `4.5:1` จำนวน 5 จุด | `FE-C21` | `EV-07` | อ่านสถานะยากบนโหมดสว่าง |
| `FEF-07` | **P2** | ขาด `<main>`, `<h1>`, skip link, keyboard `#railLogo` และ `#toast` รั่วใน AX tree | `FE-C02`, `FE-C22`, `FE-C23` | `EV-08`, `EV-10`, `EV-18` | ลำดับการอ่านและการนำทางคีย์บอร์ดด้อยลง |
| `FEF-08` | **P2** | `#topSearch` ตัดตัวอักษรไทยกลางตัวชิดปุ่ม `/` และโชว์ `/` บนมือถือ | `FE-C08` | `EV-17`, `EV-18` | คำค้นไทยถูกตัดห้วนและเสียพื้นที่จอแคบ |
| `FEF-09` | **P2** | เป้าหมายสัมผัสบน `375×812` ต่ำกว่าเกณฑ์ (`71` `<44px`, `5` ยืนเดี่ยว `<24px`) | `FE-C16` | `EV-13` | กดพลาดง่ายบนมือถือ |
| `FEF-10` | **P2** | จอ `320×568` ปุ่ม `มืด` ตกบรรทัดโดดเดี่ยวและแถบล่างตัดครึ่ง `โพสต์ #50` | `FE-C10`, `FE-C16` | `EV-14`, `EV-17` | เนื้อหาแรกถูกตัดขาดและหัวเว็บไม่สมดุล |
| `FEF-11` | **P2** | ตัวเลขแถบสถานะคลังชวนสับสน, `ชื่อไม่มีวันที่` คู่วันที่จริง, footer `v20261226` | `FE-C14`, `FE-C37` | `EV-17`, `EV-18` | ผู้ใช้เข้าใจจำนวน `102 + 291 = 393` ผิด |
| `FEF-12` | **P2** | Empty-state `ดูภายหลัง` ไม่ใช้ `<p>`, ปุ่มปิด `#videoModal` ล่างขวา, fullscreen ซ้ำ | `FE-C09`, `FE-C40` | `EV-17`, `EV-18` | หน้าตาและพฤติกรรมคอมโพเนนต์ไม่เป็นมาตรฐานเดียว |
| `FEF-13` | **P2** | ไม่มี `@media print` ใน `styles.css` | `FE-C19` | `EV-15`, `EV-17`, `EV-18` | สั่งพิมพ์ได้พื้นดำพร้อม sidebar และปุ่มครบชุด |
| `FEF-14` | **P2** | Boot payload `960.6 KB` และไม่ minify assets | `FE-C32` | `EV-04`, `EV-18` | โหลดช้าบนมือถือเครือข่ายอ่อน |
| `FEF-15` | **P2** | JS smooth-scroll 7 จุดไม่ตรวจ `prefers-reduced-motion` | `FE-C43` | `EV-15`, `EV-18` | ผู้ใช้ที่ตั้งลด motion ยังโดน smooth scroll |
| `FEF-16` | **P3** | หนี้ทางเทคนิค CSS/JS, `catch {}` 155 จุด, untracked clutter และขาดไฟล์ license | `FE-C06`, `FE-C36`, `FE-C37` | `EV-18` | ดูแลรักษายากและเสี่ยงเก็บไฟล์เก่าปน |
| `FEF-17` | **P3** | Token กระจัดกระจาย (64 hex, 19 z-index, `theme-color` ไม่ตรง manifest) | `FE-C41` | `EV-18` | ปรับธีมและชั้นซ้อนทับเสี่ยงชนกัน |
| `FEF-18` | **P3** | ขาด SEO meta tags / robots / canonical หรือ `noindex` intent | `FE-C44` | `EV-18` | สถานะการทำดัชนีไม่ชัดเจน |
| `FEF-19` | **P3** | ส่วนหัวคลัง 6 แถวดันการ์ดลงต่ำและการ์ด `FOLDER`/`PDF` โล่งด้านล่าง | `FE-C04` | `EV-17` | เห็นการ์ดเหนือรอยพับน้อย |

### รายละเอียดการแก้ไขและการทดสอบซ้ำ (Findings หลัก `FEF-01` ถึง `FEF-19`)

- **`FEF-01` (P1, `CLS 0.6163`).** Affected journey คือ การโหลดหน้าแรก (`home`). Business impact คือ ปุ่มและการ์ดกระโดด `+722px` ช่วง `272ms` ทำให้กดผิดเป้า. Evidence คือ `EV-04`, `EV-05` ([index.html](file:///f:/Projects/Google-Drive-File-Viewer/index.html#L232), [collection-viewer.js](file:///f:/Projects/Google-Drive-File-Viewer/collection-viewer.js)). Safe reproduction คือ โหลด `index.html` แบบ cold load ที่ `1440×900` พร้อม `PerformanceObserver`. Confidence สูง. Smallest fix คือ ย้าย `#homeShelves` ลงไปใต้ `#linkInputCard` หรือจอง `min-height` คงที่/skeleton ระหว่างเรนเดอร์. Measurable retest คือ `CLS < 0.10` บน cold load `1440×900` และ `375×812`.
- **`FEF-02` (P1, Dialog focus & ARIA).** Affected journey คือ การเปิด `#myLibraryDrawer`, `#videoModal`, `#lightbox` ด้วยคีย์บอร์ดหรือ screen reader. Impact คือ หลุดโฟกัสไปคลิกพื้นหลังและไม่ประกาศ modal. Evidence คือ `EV-10`, `EV-12` ([library-drawer.js](file:///f:/Projects/Google-Drive-File-Viewer/library-drawer.js#L130-L154), [index.html](file:///f:/Projects/Google-Drive-File-Viewer/index.html#L454-L497)). Safe reproduction คือ โฟกัส `#myLibraryToggle`, กด Enter, กด Tab 6 ครั้ง, กด Escape. Confidence สูง. Smallest fix คือ ย้ายโฟกัสไป `#myLibraryClose` เมื่อเปิด, trap Tab/Shift+Tab ภายใน dialog, คืนโฟกัสให้ opener เมื่อปิด และเติม `role="dialog" aria-modal="true"` บน `#videoModal`/`#lightbox`. Measurable retest คือ `focusInsideDrawer === true` ทุก Tab และ `activeElement.id === "myLibraryToggle"` หลัง Escape.
- **`FEF-03` (P1, Dual-search mirror desync).** Affected journey คือ พิมพ์ค้นหาใน `#topSearch` แล้วกดล้าง (`#collSearchClear` / `#collExpandAll`). Impact คือ คำค้นเก่าค้างบนแถบบนทำให้ผู้ใช้เข้าใจผิดว่ายังกรองอยู่. Evidence คือ `EV-09` ([nav-shell.js](file:///f:/Projects/Google-Drive-File-Viewer/nav-shell.js#L90-L94), [collection-viewer.js](file:///f:/Projects/Google-Drive-File-Viewer/collection-viewer.js#L821-L829)). Safe reproduction คือ พิมพ์ใน `#topSearch` แล้วคลิก `#collSearchClear` หรือ `#collExpandAll`. Confidence สูง. Smallest fix คือ dispatch `new Event("input", { bubbles: true })` หลังตั้ง `searchEl.value = ""` ใน [collection-viewer.js](file:///f:/Projects/Google-Drive-File-Viewer/collection-viewer.js) (หรือครอบ `queueMicrotask(syncTopFromColl)` ใน [nav-shell.js](file:///f:/Projects/Google-Drive-File-Viewer/nav-shell.js)). Measurable retest คือ `topSearch.value === ""` และ `collSearch.value === ""` หลังคลิกทั้งสองปุ่ม.
- **`FEF-04` (P1, Oversized `#retryFolder` SVG).** Affected journey คือ กู้คืนข้อผิดพลาด HTTP 500/offline ใน `browser`. Impact คือ ปุ่มหลักบิดสูงผิดสัดส่วนและกลบปุ่มข้างเคียง. Evidence คือ `EV-17`, [styles.css](file:///f:/Projects/Google-Drive-File-Viewer/styles.css#L792), [drive-explorer.js](file:///f:/Projects/Google-Drive-File-Viewer/drive-explorer.js#L1363-L1368). Safe reproduction คือ จำลอง HTTP 500 ที่ `#/f/mock-error-500`. Confidence สูง. Smallest fix คือ เปลี่ยน selector เป็น `.state-box > svg` (child combinator) เพื่อไม่โดน SVG ในปุ่ม. Measurable retest คือ `retryFolder.querySelector('svg').getBoundingClientRect()` เท่ากับ `14×14px`.
- **`FEF-05` (P1, Stale `#linkError` & breadcrumb).** Affected journey คือ เปิดลิงก์ผิดแล้วเปิด `#/f/<id>` ต่อ. Impact คือ ข้อความขัดแย้งระหว่าง "ลิงก์ไม่ถูกต้อง" กับโฟลเดอร์ที่โหลดสำเร็จแล้ว. Evidence คือ `EV-11`, `EV-17`, [app-core.js](file:///f:/Projects/Google-Drive-File-Viewer/app-core.js#L249-L1339). Safe reproduction คือ ส่งค่าผิดใน `#driveLink` แล้วเปลี่ยน `location.hash` ไปโฟลเดอร์จำลอง. Confidence สูง. Smallest fix คือ เรียก `showLinkError(false)` เมื่อเข้า `setActiveView("browser")` หรือ `listFolder`, และล้าง/เปลี่ยน breadcrumb เป็นสถานะโหลดพลาดเมื่อ API 500. Measurable retest คือ `#linkError.classList.contains('show') === false` และ breadcrumb ไม่ค้างชื่อโฟลเดอร์เดิม.
- **`FEF-06` (P2, Light-mode contrast).** Journey คือ ใช้งานธีมสว่าง. Impact คือ 5 ป้ายสถานะต่ำกว่า `4.5:1` (`3.28` ถึง `4.35`). Evidence คือ `EV-07`, [styles.css](file:///f:/Projects/Google-Drive-File-Viewer/styles.css#L129-L154). Safe reproduction คือ สลับ light theme แล้ววัด composited RGB. Confidence สูง. Smallest fix คือ ปรับ light tokens ให้เข้มขึ้น (เช่น `--success: #047857`, `--badge-warn-text: #92400e`, `--danger: #b91c1c`). Measurable retest คือ Light contrast ผ่าน `100%` (`0` fails `≥4.5:1`).
- **`FEF-07` (P2, Semantics, ARIA & keyboard).** Journey คือ การนำทางด้วยคีย์บอร์ด/AT. Evidence คือ `EV-08`, `EV-10`, [index.html](file:///f:/Projects/Google-Drive-File-Viewer/index.html#L56-L697), [styles.css](file:///f:/Projects/Google-Drive-File-Viewer/styles.css#L491). Safe reproduction คือ อ่าน AX tree บน cold load. Confidence สูง. Smallest fix คือ ครอบ `<main>`, เพิ่ม skip link, เปลี่ยน `#railLogo` เป็น `<button type="button">`, ล้างข้อความเริ่มต้น `#toast` พร้อม `role="status" aria-live="polite"`, ปรับ `h1`/`h2`/`h3`, เติม `role="group"`/`region` บน `div[aria-label]`, ขยาย `:focus-visible` ไปยัง `a`, `select`, `summary`. Measurable retest คือ `mainLandmark=1`, `h1Count=1`, `toastVisibleInAxTree=false` ตอนเริ่ม, `#railLogo` เข้าถึงด้วย Tab.
- **`FEF-08` (P2, `#topSearch` Thai clipping).** Journey คือ ค้นหาภาษาไทยบน `320` ถึง `768px`. Evidence คือ `EV-17`, [styles.css](file:///f:/Projects/Google-Drive-File-Viewer/styles.css#L344-L364). Safe reproduction คือ พิมพ์ภาษาไทยยาวบน `768px`/`375px`. Confidence สูง. Smallest fix คือ ซ่อน `.top-search-kbd` ที่ `max-width: 899px` (จอมือถือ/ทัช) และเพิ่ม `padding-right` / `text-overflow: ellipsis`. Measurable retest คือ ไม่มีอักษรไทยถูกตัดติดขอบ `/` บน `375px` และ `320px`.
- **`FEF-09` (P2, Mobile touch targets).** Journey คือ กดลิงก์และควบคุมบนมือถือ `375×812`. Evidence คือ `EV-13`. Safe reproduction คือ วัด `getBoundingClientRect()` บนปุ่มและลิงก์ที่มองเห็น. Confidence สูง. Smallest fix คือ ตั้ง `min-height: 28px` (หรือ `44px` สำหรับปุ่มหลัก/`.shelf-all`/`#topSearch`/`summary`) และขยาย padding ของ `#videoCacheSettings > summary`. Measurable retest คือ `under24Count === 0` สำหรับทุกเป้าหมายที่มองเห็น.
- **`FEF-10` (P2, `320×568` header wrap & fold clipping).** Journey คือ Reflow บนจอแคบสุด. Evidence คือ `EV-14`, `EV-17`, [styles.css](file:///f:/Projects/Google-Drive-File-Viewer/styles.css#L3341-L3347). Safe reproduction คือ เปิดหน้าแรกที่ `320×568`. Confidence สูง. Smallest fix คือ ตั้ง `.header-actions` เป็น `grid` หรือ `flex` แบบ `justify-content: space-between` ที่ `≤360px` และลด padding บนหัวเว็บเล็กน้อยให้เห็นหัวข้อการ์ดแรกพ้น `#mobileTabs`. Measurable retest คือ ไม่มีปุ่มตกโดดเดี่ยวและไม่ตัดกลางบรรทัด `โพสต์ #50`.
- **`FEF-11` (P2, Misleading banner math & stale stamps).** Journey คือ อ่านจำนวนสถานะคลัง. Evidence คือ `EV-17`, [collection-viewer.js](file:///f:/Projects/Google-Drive-File-Viewer/collection-viewer.js#L461-L464), [index.html](file:///f:/Projects/Google-Drive-File-Viewer/index.html#L90). Safe reproduction คือ เปิดแท็บ `collections` และดูแถบบนกับ footer. Confidence สูง. Smallest fix คือ แสดงยอดไม่ซ้อนกัน (`44` Drive พร้อม + `58` เฉพาะ Mirror + `233` เสียทั้งหมด = `335`) และปรับ `rail-foot` เป็น `v20261229` (หรือดึงจากค่าคงที่เดียว). Measurable retest คือ ผลรวมตัวเลขสถานะเท่ากับ `335` พอดีและเวอร์ชันตรงรุ่นสคริปต์.
- **`FEF-12` (P2, Component inconsistency).** Journey คือ ดูรายการว่างใน drawer, เล่นวิดีโอ และจัดการโฟลเดอร์. Evidence คือ `EV-17`, [personal-sync.js](file:///f:/Projects/Google-Drive-File-Viewer/personal-sync.js#L390), [video-library.js](file:///f:/Projects/Google-Drive-File-Viewer/video-library.js#L305). Safe reproduction คือ เปิด `#myLibraryDrawer` และ `#videoModal`. Confidence สูง. Smallest fix คือ ห่อข้อความว่างใน `personal-sync.js:390` ด้วย `<p>` ให้ตรง `video-library.js`, ย้าย `#vidClose` ไปมุมขวาบนและเพิ่มป้าย tooltip/ข้อความชัดเจนบนปุ่ม `G`/`⇅`, และปรับความกว้างปุ่ม `ใช้เป็นปกโฟลเดอร์`. Measurable retest คือ ขนาดตัวหนังสือ empty-state ทั้ง 3 ส่วนเท่ากันและไม่มีปุ่มซ้อนบรรทัดใน `1440px`.
- **`FEF-13` (P2, Missing `@media print`).** Journey คือ สั่งพิมพ์รายการ. Evidence คือ `EV-15`, `EV-17`, [styles.css](file:///f:/Projects/Google-Drive-File-Viewer/styles.css). Safe reproduction คือ `emulateMedia({ media: 'print' })`. Confidence สูง. Smallest fix คือ เพิ่ม `@media print` บังคับพื้นขาวตัวอักษรดำและซ่อน `#pageRail`, `.header-actions`, `#mobileTabs`, `#settingsCard`, `#videoCacheSettings`. Measurable retest คือ `railVisible=false` และ `bodyBg="rgb(255, 255, 255)"` ในโหมด print.
- **`FEF-14` (P2, Unminified `960.6 KB` boot payload).** Journey คือ โหลดครั้งแรกบนเครือข่ายช้า. Evidence คือ `EV-04`, `EV-18`. Safe reproduction คือ รวมขนาดไฟล์จาก `<script>` และ `<link>` ใน `index.html`. Confidence สูง. Smallest fix คือ สร้าง build/dist minification เสริม (โดยคงโครง source ที่ไม่พึ่ง bundler ไว้ได้) หรือทำ Brotli/Gzip ที่โฮสต์และพิจารณา lazy-load `media-lightbox.js` / `video-player.js`. Measurable retest คือ วัด `transferSize` ลดลงอย่างน้อย 30%-50% บน build ที่มี compression.
- **`FEF-15` (P2, JS smooth-scroll bypasses reduced motion).** Journey คือ เปลี่ยนหน้า/ค้นหาเมื่อเปิด Reduced Motion. Evidence คือ `EV-15`, [app-core.js](file:///f:/Projects/Google-Drive-File-Viewer/app-core.js#L1297-L1319), [collection-viewer.js](file:///f:/Projects/Google-Drive-File-Viewer/collection-viewer.js#L623-L845), [nav-shell.js](file:///f:/Projects/Google-Drive-File-Viewer/nav-shell.js#L160). Safe reproduction คือ เปิด `prefers-reduced-motion: reduce` แล้วกดเปลี่ยนหน้าคลัง. Confidence สูง. Smallest fix คือ สร้าง helper `scrollBehavior()` คืน `'auto'` เมื่อ `matchMedia('(prefers-reduced-motion: reduce)').matches` เป็น `true`. Measurable retest คือ ไม่มี smooth scroll เมื่อเปิด reduced motion.
- **`FEF-16` (P3, Technical debt, clutter & missing license).** Evidence คือ `EV-18` ([styles.css](file:///f:/Projects/Google-Drive-File-Viewer/styles.css#L810), [styles.css](file:///f:/Projects/Google-Drive-File-Viewer/styles.css#L2392), 155 empty `catch {}`, `29` inline styles, `index.html.bak`, `gdfv-logo-512.png`). Smallest fix คือ ลบ `@keyframes spin` ซ้ำ, ย้ายไฟล์สำรองออกนอก root, ทยอยเพิ่ม logging/comment ใน `catch` ที่สำคัญ, และเพิ่มบันทึกแหล่งที่มา/สิทธิ์ของไอคอนใน `docs/`. Measurable retest คือ `@keyframes spin` เหลือ 1 ชุดและไม่มีไฟล์ `.bak`/รูปไร้ refs ค้างใน root.
- **`FEF-17` (P3, Token fragmentation & manifest mismatch).** Evidence คือ `EV-18` ([index.html](file:///f:/Projects/Google-Drive-File-Viewer/index.html#L17), [manifest.webmanifest](file:///f:/Projects/Google-Drive-File-Viewer/manifest.webmanifest#L9-L10)). Smallest fix คือ ปรับ `manifest.webmanifest` เป็น `#0b0c0f` ให้ตรง `index.html`, รวบ `z-index` เป็นตัวแปร `--z-*` และบันทึก token ใน `docs/`. Measurable retest คือ `theme-color` ตรงกันทั้ง 2 ไฟล์.
- **`FEF-18` (P3, Missing SEO metadata / indexing intent).** Evidence คือ `EV-18` ([index.html](file:///f:/Projects/Google-Drive-File-Viewer/index.html#L5-L18)). Smallest fix คือ เพิ่ม `<meta name="description">`, OG, canonical หากเปิดสาธารณะ หรือ `<meta name="robots" content="noindex">` หากตั้งใจเป็นเครื่องมือส่วนตัว. Measurable retest คือ มี tag กำหนด indexing ชัดเจนใน `index.html`.
- **`FEF-19` (P3, Collections toolbar height & empty card space).** Evidence คือ `EV-17`. Smallest fix คือ รวมแถว filter chips ที่ซ้ำกันใน `collections` ให้เห็นการ์ดอย่างน้อย 2 แถวบน `1440×900` และปรับสัดส่วนการ์ด `FOLDER`/`PDF` ให้กระชับ. Measurable retest คือ เห็นการ์ดเต็มอย่างน้อย 2 แถวเหนือรอยพับที่ `1440×900`.

## 8. ลำดับความสำคัญแผนแก้ไข (Fix Prioritization)

| ลำดับ | Finding ID | ระดับ | บทบาทรับผิดชอบ | เหตุผลความพยายาม (Effort) | ความเสี่ยงการเปลี่ยนแปลง | แผนย้อนกลับ (Rollback) |
| --- | --- | --- | --- | --- | --- | --- |
| 1 | `FEF-04` | P1 | Frontend Engineer | ต่ำมาก (แก้ CSS 1 บรรทัด) | ต่ำ | Revert CSS selector |
| 2 | `FEF-03` | P1 | Frontend Engineer | ต่ำ (เพิ่ม `dispatchEvent` 1 ถึง 2 จุด) | ต่ำ | Revert commit |
| 3 | `FEF-05` | P1 | Frontend Engineer | ต่ำ (เรียก `showLinkError(false)` + อัปเดต breadcrumb) | ต่ำ | Revert commit |
| 4 | `FEF-01` | P1 | Frontend Engineer | ต่ำ-กลาง (ย้ายตำแหน่งหรือจอง skeleton `#homeShelves`) | ต่ำ-กลาง (ตรวจ UI tests) | Revert ลำดับ DOM/CSS |
| 5 | `FEF-02` | P1 | Frontend Engineer | กลาง (เขียน focus trap + ARIA บน 3 overlay) | กลาง (ระวัง 충돌กับ Escape handler เดิม) | Revert ไฟล์ overlay |
| 6 | `FEF-06` | P2 | Design / Frontend | ต่ำ (ปรับค่าสี light tokens 3 ตัว) | ต่ำ | Revert token block |
| 7 | `FEF-07` | P2 | Frontend Engineer | กลาง (ปรับ landmarks, `<button>`, `#toast`) | กลาง (ตรวจ `tests/app-core-boot.cjs` / selectors) | Revert `index.html` + CSS |
| 8 | `FEF-08`, `FEF-09`, `FEF-10` | P2 | Frontend Engineer | ต่ำ-กลาง (ปรับ responsive CSS ≤899px / ≤360px) | ต่ำ | Revert media queries |
| 9 | `FEF-11`, `FEF-12`, `FEF-13`, `FEF-15` | P2 | Frontend Engineer | ต่ำ-กลาง (ปรับ copy, `@media print`, `scrollBehavior`) | ต่ำ | Revert เฉพาะส่วน |
| 10 | `FEF-14` | P2 | Frontend / Infra | กลาง (ตั้ง build minify หรือ CDN compression) | กลาง (คง static DAG) | ปิด step minify |
| 11 | `FEF-16` ถึง `FEF-19` | P3 | Frontend Engineer | กลาง (ทำเป็นรอบเล็กแยกกัน) | ต่ำ | Revert ต่อ PR |

## 9. ข้อเสนอแนะเชิงออกแบบและตัวเลือกเสริม (แยกจากข้อบกพร่องที่ยืนยันแล้ว)

รายการด้านล่างเป็นความเห็นเชิงออกแบบ (subjective polish) ไม่ถูกนำมาคิดคะแนนหรือนับเป็น Defect.
- ปุ่มสลับธีมแสดงคำว่า `มืด` / `สว่าง` (โหมดปัจจุบัน) อาจพิจารณาเปลี่ยนเป็นคำกริยาบอกผลลัพธ์ เช่น `เปลี่ยนเป็นสว่าง` หรือไอคอนอย่างเดียวที่มี `aria-label` ชัด.
- ลดความซ้ำซ้อนของปุ่ม `GDFV` และ `คลังของฉัน` ระหว่าง sidebar กับ topbar เมื่อต้องการพื้นที่ header เพิ่ม.
- ปรับ scrollbar แนวนอนบน desktop ของ `#homeShelves` ให้บางลงหรือแสดงปุ่มเลื่อนซ้าย/ขวา.
- เติม `margin-left` ของคำบรรยายใต้โลโก้ (`#appTagline`) ให้ตรงแนวเดียวกับ auth banner บน `1440px` และแก้คำตก `เลย` บน `375px`.
- ปรับสีป้าย `โหลดปกไม่สำเร็จ · ลองใหม่` บนโหมดสว่างให้อ่อนลงเพื่อไม่ให้เด่นแย่งสายตากว่าชื่อคลัง.

## 10. ข้อจำกัดและขั้นตอนการตรวจสอบถัดไป

1. **ความครอบคลุมเบราว์เซอร์และมือถือจริง (`FE-C18`, Blocked).** ต้องทดสอบจริงบน Brave Android, Chrome Android และ Safari iOS ตาม [mobile-media-acceptance-2026-09-30.md](file:///f:/Projects/Google-Drive-File-Viewer/docs/mobile-media-acceptance-2026-09-30.md) รวมถึงการเล่นไฟล์ MP4/MKV, seek, pinch zoom และ safe area.
2. **การตรวจด้วย Screen Reader จริง (`FE-C26`, Blocked).** หลังแก้ `FEF-02` และ `FEF-07` ให้ทดสอบซ้ำด้วย NVDA (Windows) และ TalkBack/VoiceOver (มือถือ).
3. **Visual Regression Baseline (`FE-C20`, Blocked).** เก็บชุดภาพ baseline ที่อนุมัติแล้วแยกจากภาพ ad-hoc ใน `gui-test-screenshots/` เพื่อใช้เทียบ diff อัตโนมัติรอบถัดไป.
4. **Field Performance (`FE-C35`, Blocked).** เก็บข้อมูล Web Vitals จริง (LCP, INP, CLS) บน GitHub Pages HTTPS เพื่อยืนยันผลหลังแก้ `FEF-01` และ `FEF-14`.
5. **การตรวจสอบหลังแก้ไข.** รัน `node tools/health_check.js`, `node --test "tests/*.cjs"`, `CLS < 0.10`, Light-mode contrast `0` fails และจับภาพซ้ำที่ `320×568`, `375×812`, `1440×900` และ `print`.
