# รายงานตรวจสอบแบ็กเอนด์ (Backend Audit)

รายงานนี้ตรวจประเมินส่วนแบ็กเอนด์ของโปรเจกต์ `Google-Drive-File-Viewer` แบบ `AUDIT ONLY` ณ คอมมิต `614950ceceb82d51a68b60d788ce855704b02829` (`614950c`). ไม่มีการแก้ไขซอร์สโค้ด การตั้งค่า Dependency ข้อมูลถาวร หรือติดต่อระบบ Production และไม่มีการเรียกเครือข่ายจริง.

## 1. บทสรุปผู้บริหาร

ผลประเมินเฉพาะขอบเขตแบ็กเอนด์ที่ตรวจสอบได้คะแนน **36.2 / 95.5 คะแนนที่ประเมินได้** จากคะแนนเต็มที่เกี่ยวข้อง **100.0 คะแนน**. ค่า Execution Coverage เท่ากับ **94.9%** (`37 / 39` เคสที่ไม่ใช่ `N/A`) แบ่งเป็น `Pass` 13 เคส, `Fail` 24 เคส, `Blocked` 2 เคส, `Not tested` 0 เคส และ `N/A` 4 เคส. ข้อสรุปนี้จำกัดเฉพาะโค้ดและไฟล์ในเครื่อง ณ คอมมิต `614950c` เท่านั้น และไม่ถือเป็นการตัดสินปล่อยใช้งานทั้งเว็บไซต์.

ผลลัพธ์ที่มีผลกระทบสูงสุดซึ่งยืนยันได้จริงมี 5 ข้อบกพร่องระดับ `P1` โดยไม่พบระดับ `P0`. จุดเสี่ยงหลักอยู่ที่การไม่มี Rate Limit บน Public Media Proxy ที่แตกคำขอต้นทางได้ถึง **24 คำขอพร้อมกันต่อหนึ่ง Client Request** (`BEF-02`), การขาด Timeout บนคำขอ OAuth `/auth/*` (`BEF-03`), การส่ง `refreshToken` ใน URL Query String ของ `/auth/revoke` (`BEF-14`), ภาวะแข่งกันเขียนไฟล์ `appDataFolder` จนสร้างไฟล์ซ้ำและเขียนทับข้อมูลหาย (`BEF-04`), และการเขียนไฟล์ ETL แบบไม่เป็น Atomic ร่วมกับการข้ามคำสั่ง `node` เมื่อไม่พบเครื่องมือ (`BEF-05`).

การดำเนินการลำดับแรกที่แนะนำคือเพิ่ม `AbortSignal.timeout` ให้คำขอ Google OAuth ทั้งสามจุดและย้าย `refreshToken` ใน `/auth/revoke` ไปส่งใน Request Body ใน [cloudflare-drive-worker.mjs](file:///f:/Projects/Google-Drive-File-Viewer/cloudflare-drive-worker.mjs) พร้อมใส่ Rate Limit บน Route `/?id=...`.

## 2. ขอบเขต สภาพแวดล้อม หลักฐานเอกสาร และข้อสมมติฐาน

### 2.1 ข้อมูลสภาพแวดล้อมและชุดเทคโนโลยี

- Revision ที่ตรวจสอบคือ `614950ceceb82d51a68b60d788ce855704b02829` (`614950c`) บน branch `main`.
- สถานะ Working Tree ก่อนเริ่มตรวจสะอาด (`## main...origin/main`).
- เครื่องที่ตรวจสอบคือ Windows 11, PowerShell 5.1, Node.js `v26.12.1` และ Python `3.14.7`.
- สภาพแวดล้อม CI อ้างอิงจาก [tests.yml](file:///f:/Projects/Google-Drive-File-Viewer/.github/workflows/tests.yml) และ [daily-drive-check.yml](file:///f:/Projects/Google-Drive-File-Viewer/.github/workflows/daily-drive-check.yml) ใช้ `ubuntu-latest`, Node.js `20` และ Python `3.12`.
- Stack แบ็กเอนด์ประกอบด้วย Cloudflare Worker ESM ([cloudflare-drive-worker.mjs](file:///f:/Projects/Google-Drive-File-Viewer/cloudflare-drive-worker.mjs), revision `2026-12-29-r5`), Service Worker ([drive-stream-sw.js](file:///f:/Projects/Google-Drive-File-Viewer/drive-stream-sw.js)) กับสัญญาข้อมูล [stream-protocol.js](file:///f:/Projects/Google-Drive-File-Viewer/stream-protocol.js), กลไกซิงก์ Google Drive `appDataFolder` ([personal-sync.js](file:///f:/Projects/Google-Drive-File-Viewer/personal-sync.js) และ [collection-viewer.js](file:///f:/Projects/Google-Drive-File-Viewer/collection-viewer.js)), Local HTTP Server ([dev_server.js](file:///f:/Projects/Google-Drive-File-Viewer/tools/dev_server.js)) และไปป์ไลน์ข้อมูล ETL บน Python/Node.js.
- ไม่มีฐานข้อมูล SQL/NoSQL, ORM, Message Queue หรือ Container อยู่ในโปรเจกต์.
- ผู้ใช้เป้าหมายคือผู้ชมคลังลิงก์สาธารณะ ผู้ใช้ที่ล็อกอินบัญชี Google เพื่อดูไฟล์ส่วนตัวและซิงก์รายการโปรด และผู้ดูแลคลัง/Worker.
- ผลลัพธ์วิกฤตคือการสตรีมไฟล์ได้เสถียรโดยไม่รั่ว Token การซิงก์ข้อมูลส่วนตัวไม่ซ้ำหรือไม่สูญหาย และการอัปเดตสถานะคลัง 335 รายการได้อย่างสอดคล้องกัน.

### 2.2 การตรวจหลักฐานเอกสาร

| เอกสาร | ขอบเขตที่ระบุ | Revision / วันที่ | กลุ่มเป้าหมาย | ข้อสังเกตและความขัดแย้ง |
| :--- | :--- | :--- | :--- | :--- |
| [README.md](file:///f:/Projects/Google-Drive-File-Viewer/README.md) | โครงสร้างระบบ วิธีรัน และรายการคำสั่งตรวจ | ตรงกับ HEAD `614950c` | นักพัฒนาและผู้ใช้ | สอดคล้องกับ DAG โหลดสคริปต์ 18 ไฟล์ |
| [scripts/README.md](file:///f:/Projects/Google-Drive-File-Viewer/scripts/README.md) | สคริปต์ ETL และ `config.example.json` | ตรงกับ HEAD | ผู้ดูแลคลัง | ระบุว่าบางสคริปต์ใช้ `requests` แต่ไม่มี `requirements.txt` |
| [public-stream-worker.md](file:///f:/Projects/Google-Drive-File-Viewer/docs/public-stream-worker.md) | Worker Proxy และ OAuth `/auth/*` | อ้าง `2026-12-29-r5` | ผู้ดูแล Worker | บรรทัด 22 ยังระบุว่าไม่ได้ยืนยันการ Deploy จริงบน Cloudflare |
| [authenticated-video.md](file:///f:/Projects/Google-Drive-File-Viewer/docs/authenticated-video.md) | SW stream และ fallback Worker | อ้าง `2026-12-29-r5` | นักพัฒนา | บรรทัด 5 กล่าวถึง memory-only token ซึ่งขัดแย้งเชิงสื่อสารกับ flow refresh token ถาวรในย่อหน้าหลัง |
| [0001-tags-drive-appdata-sync.md](file:///f:/Projects/Google-Drive-File-Viewer/docs/adr/0001-tags-drive-appdata-sync.md) | สถาปัตยกรรม `gdv-tags.json` | 2026-10-04 (`accepted`) | นักพัฒนา | ยืนยันเจตนา last-write-wins ต่อ `id` และ debounce 1.5 วินาที |
| [SECURITY-CODE-AUDIT.md](file:///f:/Projects/Google-Drive-File-Viewer/SECURITY-CODE-AUDIT.md) | Static security review | `3a1b9ce` (เก่ากว่า HEAD 10 commits) | ผู้ดูแลระบบ | ล้าสมัยเพราะมี commit แก้ไขหลัง `3a1b9ce` จำนวน 10 รายการ |
| [reports/README.md](file:///f:/Projects/Google-Drive-File-Viewer/reports/README.md) | กฎไฟล์รายงานใน `reports/` | ตรงกับ HEAD | ผู้ดูแลคลัง | ระบุให้คง `drive_mega_map.json` แต่ไม่กล่าวถึงการทำความสะอาด orphan IDs |

### 2.3 กฎการสุ่มตัวอย่าง ขอบเขตที่ยกเว้น และข้อสมมติฐาน

- รันชุดทดสอบที่มีอยู่ทั้งหมดในโปรเจกต์โดยไม่สุ่มตัดออก.
- ทดสอบพฤติกรรม Runtime เฉพาะในโหมดแยกตัว (`mock fetchImpl`, `mock Drive appDataFolder`, และสำเนา ETL ชั่วคราวในพื้นที่ scratch).
- ยกเว้นการเรียกเครือข่ายจริงไปยัง Google APIs, Cloudflare Workers, GitHub Actions, และ MEGA.
- ยกเว้นการทดสอบความทนทานเชิง Load/Stress ข้ามภูมิภาคของ Cloudflare Edge, การทำงานบนอุปกรณ์มือถือจริง, และ CVE scan ออนไลน์ของ Dependency ภายนอก.
- หัวข้อ SQL query planner (`BE21`), SQL index (`BE22`), migration runner (`BE25`) และ DB connection pool (`BE26`) ถูกจัดเป็น `N/A` อย่างมีเหตุผลเนื่องจากระบบใช้ไฟล์ JSON/JS และ Drive `appDataFolder`.
- ตัวเลขความเร็วใน `BE-C32` เป็น micro-benchmark แบบ bounded ในเครื่องเดียว ใช้ค่า raw `cold`, `min`, `median`, `max` โดยไม่ประมาณค่า `p95`/`p99`.

## 3. สารบัญคอมโพเนนต์แบ็กเอนด์และสถาปัตยกรรม

### 3.1 ตารางสารบัญ Runtime และผู้ถือข้อมูล

| คอมโพเนนต์ | Runtime / ขอบเขต Deploy | Entry Point | Middleware / Guard | Data Owner / ที่เก็บข้อมูล | Provider ภายนอก |
| :--- | :--- | :--- | :--- | :--- | :--- |
| Public Proxy และ Auth Worker | Cloudflare Workers (`google-drive-file-viewer`, deploy แยกด้วยมือ) | [cloudflare-drive-worker.mjs](file:///f:/Projects/Google-Drive-File-Viewer/cloudflare-drive-worker.mjs) (`/?id=`, `/auth/*`, `/telemetry`) | Origin allowlist, redirect URI allowlist, AAD AES-GCM, 4/8 KiB cap, isolate rate limit | In-memory `authState`, `telemetryState` (50 entries), `confirmUrlCache`, `parallelFiles`, `caches.default` (4h) | Google OAuth2, Google Drive usercontent |
| Authenticated Stream SW | Browser Service Worker (GitHub Pages / `127.0.0.1`) | [drive-stream-sw.js](file:///f:/Projects/Google-Drive-File-Viewer/drive-stream-sw.js) (`/__drive_stream`, `message`) | `isTrustedMessageSource`, `fileId` regex, `stream-protocol.js`, `HEAD_BYPASS_TTL_MS` | Cache Storage `gdv-video-heads-v1` (512 MiB, 32 entries, 30d TTL) | Google Drive API v3 (`alt=media`) |
| Personal Sync Client Backend | Browser JS (I/O ต่อ Google Drive) | [personal-sync.js](file:///f:/Projects/Google-Drive-File-Viewer/personal-sync.js) (`pushPersonalSync`, `pullPersonalSync`) | `validatePersonalData`, `personalSyncBusy` (เฉพาะแท็บเดียว), 90d tombstones | `localStorage` และ `gdv-personal-sync.json` บน `appDataFolder` | Google Drive API v3 |
| Tag Sync Client Backend | Browser JS (I/O ต่อ Google Drive) | [collection-viewer.js](file:///f:/Projects/Google-Drive-File-Viewer/collection-viewer.js) (`tagPull`, `tagPushMerged`) | `tagBusy` (เฉพาะแท็บเดียว), last-write-wins timestamp `t` | `localStorage` (`gdv_tags_v1`) และ `gdv-tags.json` บน `appDataFolder` | Google Drive API v3 |
| Local Static Dev Server | Node.js HTTP (เฉพาะ `127.0.0.1`) | [dev_server.js](file:///f:/Projects/Google-Drive-File-Viewer/tools/dev_server.js) | `resolveSafePath`, dot-segment/dir/`.bak` denylist, gzip level 6 | ระบบไฟล์โครงการ (read-only) | ไม่มี |
| Daily Drive Check Scheduler | GitHub Actions (`0 21 * * *` UTC = 04:00 ICT) | [daily-drive-check.yml](file:///f:/Projects/Google-Drive-File-Viewer/.github/workflows/daily-drive-check.yml) → [daily_drive_check_and_push.py](file:///f:/Projects/Google-Drive-File-Viewer/scripts/daily_drive_check_and_push.py) | `permissions: {}` ระดับ workflow, `contents: write` ระดับ job, SHA-pinned actions | Git repository (`collections-data.js`, `collections_merged.json`, `collections-alive.js`, `collections-dead.js`, `reports/drive_alive_report.json`) | Google Drive API v3, GitHub `origin/main` |
| Data Sync และ Tagging Tools | Node.js / Python CLI | [collection_data.js](file:///f:/Projects/Google-Drive-File-Viewer/tools/collection_data.js), [tag_categories.py](file:///f:/Projects/Google-Drive-File-Viewer/tools/tag_categories.py), [patch_alive_from_report.py](file:///f:/Projects/Google-Drive-File-Viewer/scripts/data/patch_alive_from_report.py), [merge_new_posts.py](file:///f:/Projects/Google-Drive-File-Viewer/scripts/data/merge_new_posts.py) | Schema check ใน `collection_data.js check` และ dry-run ใน `tag_categories.py` | ไฟล์ JSON/JS คลัง และ `reports/drive_mega_map.json` | ไม่มี (offline) หรือ Drive API (เฉพาะสคริปต์ตรวจ) |

### 3.2 แผนภาพสถาปัตยกรรมและการไหลของข้อมูล

เส้นประแทนขอบเขตหรือการพึ่งพาที่อนุมานจากเอกสารหรือการ Deploy ภายนอกที่ไม่ได้อยู่ในซอร์สโค้ด.

```mermaid
flowchart LR
  User["Browser Client (GitHub Pages / 127.0.0.1)"]
  SW["Service Worker (drive-stream-sw.js)"]
  HeadCache["Cache Storage (gdv-video-heads-v1)"]
  Worker["Cloudflare Worker (cloudflare-drive-worker.mjs)"]
  EdgeCache["CF Edge Cache (caches.default 4h)"]
  GDrive["Google Drive API v3 / usercontent"]
  GOAuth["Google OAuth2 (/token, /revoke)"]
  AppData["Drive appDataFolder (JSON Sync Files)"]
  GHA["GitHub Actions (0 21 * * * UTC)"]
  Repo["Git Repo (collections-*.js / merged.json)"]

  User -->|"GET/HEAD /__drive_stream + MessageChannel"| SW
  SW -->|"Read/Write opening chunk"| HeadCache
  SW -->|"Bearer + Range (max 16 MiB)"| GDrive
  User -->|"GET/HEAD /?id=... (no token)"| Worker
  User -->|"POST /auth/* (PKCE + sealed token)"| Worker
  User -->|"POST /telemetry"| Worker
  Worker -->|"206 chunk tee"| EdgeCache
  Worker -->|"Up to 24x Range fetches (continuous=1)"| GDrive
  Worker -->|"OAuth exchange/refresh/revoke (no timeout)"| GOAuth
  User -->|"personal-sync.js & tag sync"| AppData
  GHA -->|"check_drive_alive.py (urllib)"| GDrive
  GHA -.->|"Commit/Rebase/Push main (no concurrency guard)"| Repo
  Repo -.->|"GitHub Pages static serve"| User
  User -.->|"Manual Dashboard Worker deploy"| Worker
```

## 4. ตาราง Request × Persisted State × Recovery และขอบเขตการเขียนที่มีผลกระทบสูงสุด

### 4.1 Request × Persisted State × Recovery

| คำขอ / งาน | Validation หลัก | Persisted State ที่เปลี่ยน | Recovery / Fallback ที่ยืนยัน | ช่องว่างที่พบ |
| :--- | :--- | :--- | :--- | :--- |
| `GET/HEAD /?id=...` (Worker) | `fileId` regex, Origin allowlist, bounded range | `caches.default` (206), `confirmUrlCache`, `parallelFiles` (RAM) | 60s `AbortController`, adaptive `8→2→1 MiB`, fallback single connection | ไม่มี Rate Limit และแตก 24 คำขอพร้อมกัน (`BEF-02`) |
| `POST /auth/exchange` (Worker) | Origin, 4 KiB cap, `redirectUri`, PKCE `codeVerifier` | ไม่มี state กลาง (คืน AES-GCM `sessionToken`) | Error คืน `401`/`502` และ client ถอยกลับ GIS flow | ไม่มี timeout ไป Google OAuth (`BEF-03`) |
| `POST /auth/refresh` (Worker) | Origin, AAD Origin binding, 90d sliding `iat` | ไม่มี state กลาง (คืน `sessionToken` ใหม่) | `401 invalidSession` ให้ client ลงชื่อเข้าใช้ใหม่ | ไม่มี timeout ไป Google OAuth (`BEF-03`) |
| `POST /auth/revoke` (Worker) | Origin, unseal token | ไม่มี | `.catch(() => {})` คืน `200 {ok:true}` | ส่ง token ใน query string (`BEF-14`) และกลืน error (`BEF-03`) |
| `POST /telemetry` (Worker) | Origin, 8 KiB cap, rate limit 20/min, field allowlist | Ring buffer RAM 50 entries และ `console.log` | `429 Retry-After` และ `413` | สูญหายเมื่อ isolate recycle (`BEF-02`, `BEF-17`) |
| `pushPersonalSync` (Client) | `validatePersonalData`, fingerprint dedup | `gdv-personal-sync.json` และ `localStorage` | ถ้า `PATCH` ได้ `404` จะล้าง `fileId` แล้วสร้างใหม่ | ไม่มี `If-Match`/ETag ทำให้ไฟล์ซ้ำและทับข้อมูล (`BEF-04`) |
| `tagPushMerged` (Client) | ไม่มี schema check กว้าง | `gdv-tags.json` และ `localStorage` | ถ้า `PATCH` ได้ `404` จะสร้างใหม่ | ไม่เรียก `tagApiList` ก่อน `POST` เมื่อ `tagFileId` เป็น `null` (`BEF-04`) |
| `patch_alive_from_report.py` (ETL) | กรองเฉพาะ `ok`, `trashed`, `404`, `410` | `collections-data.js` และ `collections_merged.json` | ข้ามผลคลุมเครือ, `collections_merged.json` ใช้ `.tmp` + `replace` | `collections-data.js` เขียนตรงแบบไม่ Atomic (`BEF-05`) |
| `daily_drive_check_and_push.py` (CI) | เช็ก exit code ของ step 1 ถึง 5 และ git | Commit 6 ไฟล์ขึ้น `origin/main` | `git pull --rebase` ก่อน push | ข้าม `collection_data.js` หากไม่มี `node` (`BEF-05`) และไม่มี `concurrency:` (`BEF-20`) |

### 4.2 การทดสอบขอบเขตการเขียนที่มีผลกระทบสูงสุด (Failure Before Commit vs Lost Response After Commit)

ตารางนี้เปรียบเทียบการทดสอบในสภาพแวดล้อมจำลองแยกตัว (mock `appDataFolder` และสำเนา ETL ชั่วคราว). ขอบเขตสังเกตสุดท้ายคือ mock Drive response หรือระบบไฟล์ใน temp directory โดยไม่แตะบริการจริง.

| เส้นทางเขียน | Failure Before Commit | Lost Response After Commit | ผลหลัง Retry และจำนวน Durable Effect | ขอบเขตที่จำลอง |
| :--- | :--- | :--- | :--- | :--- |
| `personal-sync.js` `pushPersonalSync` | Mock `PATCH` คืน `500` ทำให้ remote คง `null` และ `gdv_sync_last_push` ไม่ถูกอัปเดต | Mock `PATCH` บันทึก `["f2"]` แล้วโยน `TypeError` ทำให้ remote มี `["f2"]` แต่ local ไม่บันทึก `lastPush` | Retry สำเร็จทั้งคู่, **จำนวนไฟล์ถาวร = 1**, remote ตรงกับข้อมูลล่าสุด (`patchCountAfterRetry = 2` กรณี lost response) | จำลอง `fetch` ของ Drive API ใน Node.js |
| `personal-sync.js` สองแท็บพร้อมกัน (`Promise.all`) | ไม่ applicable (สร้างสำเร็จทั้งคู่) | ไม่ applicable | เมื่อ remote ว่างทั้งคู่สร้างไฟล์ **`gdv-personal-sync.json` ซ้ำ 2 ไฟล์** (`sync-file-1`, `sync-file-2`) และเมื่อใช้ `fileId` เดียวกัน `favB` ทับ `favA` หายไป | จำลองสอง instance ของ `createPersonalSync` ใช้ mock store เดียวกัน |
| `collection-viewer.js` `tagPushMerged` (`tagFileId = null`) | ไม่ applicable | ไม่ applicable | ข้าม `tagApiList` (`listCallsBeforeCreate = 0`) และเรียก `POST` สร้างไฟล์ใหม่ทันที (`postCallsCreatingNewFile = 1`) แม้มีไฟล์อยู่แล้ว | แยกฟังก์ชันจริงมารันด้วย mock `fetch` |
| `patch_alive_from_report.py` (สำเนาชั่วคราว) | ไม่พบ crash ในตัวสคริปต์ แต่ lines 61 เขียน `DATA_FILE` ก่อน line 68 เขียน `JSON_FILE.tmp` จึงเสี่ยงข้อมูลต่างฝั่งหาก crash กลางทาง | ไม่ applicable (ระบบไฟล์ในเครื่อง) | รันซ้ำ 2 ครั้งได้ SHA-256 ตรงกันทั้ง `collections-data.js` และ `collections_merged.json` (idempotent = `true`); จำลองสลับสถานะ 1 รายการโดยไม่รัน `node extract` ทำให้ `collections-alive.js` ค้างเก่าและ `collection_data.js check` exit `1` | สำเนาไฟล์จริงลง temp directory แล้วรัน Python/Node subprocess |

## 5. ผลคะแนนตามเกณฑ์ SCORING RULES v3

การจัดสรรเคสยึดตามแผนคงที่ 43 เคส (39 Applicable + 4 `N/A`). ทุก Case ID ถูกผูกกับหนึ่งหมวดหลักเท่านั้น และไม่หักคะแนนซ้ำข้ามเคสหรือจาก Finding เดียวกัน. การปัดทศนิยม 1 ตำแหน่งทำเฉพาะผลรวม.

| หมวดหมู่ | น้ำหนัก | Applicable Cases | N/A | Pass | Fail | Blocked | Earned | Evaluated Max | Applicable Max | Execution Coverage |
| :--- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| Architecture (`BE01-03`) | 10 | 3 | 0 | 2 | 1 | 0 | 6.7 | 10.0 | 10.0 | 100.0% |
| Code quality (`BE04-09`) | 10 | 5 | 0 | 1 | 4 | 0 | 2.0 | 10.0 | 10.0 | 100.0% |
| Business correctness (`BE10-12`) | 15 | 5 | 0 | 3 | 2 | 0 | 9.0 | 15.0 | 15.0 | 100.0% |
| API (`BE13-18`) | 10 | 5 | 0 | 2 | 3 | 0 | 4.0 | 10.0 | 10.0 | 100.0% |
| Database integrity (`BE19-26`) | 15 | 4 | 4 | 2 | 2 | 0 | 7.5 | 15.0 | 15.0 | 100.0% |
| Defensive evidence (`BE27-31`) | 10 | 5 | 0 | 1 | 3 | 1 | 2.0 | 8.0 | 10.0 | 80.0% |
| Performance and scalability (`BE32-35`) | 10 | 4 | 0 | 1 | 3 | 0 | 2.5 | 10.0 | 10.0 | 100.0% |
| Resilience and monitoring (`BE36-37,41`) | 10 | 4 | 0 | 0 | 4 | 0 | 0.0 | 10.0 | 10.0 | 100.0% |
| Tests (`BE38`) | 5 | 2 | 0 | 1 | 1 | 0 | 2.5 | 5.0 | 5.0 | 100.0% |
| Deployment and recovery (`BE39-40`) | 5 | 2 | 0 | 0 | 1 | 1 | 0.0 | 2.5 | 5.0 | 50.0% |
| **รวมทั้งหมด** | **100** | **39** | **4** | **13** | **24** | **2** | **36.2** | **95.5** | **100.0** | **94.9%** |

หมายเหตุการคำนวณ. ผลรวมแบบยังไม่ปัดคือ `6.6667 + 2.0 + 9.0 + 4.0 + 7.5 + 2.0 + 2.5 + 0.0 + 2.5 + 0.0 = 36.1667` ปัดเป็น `36.2`. คะแนนไม่ถูก scale ขึ้นเป็น 100. ค่า Execution Coverage คำนวณจาก `(13 + 24) / (13 + 24 + 2 + 0) = 37 / 39 = 94.87%` ปัดเป็น `94.9%`.

## 6. รายการข้อบกพร่องที่ยืนยันแล้วจัดกลุ่มตามต้นตอ

สรุปจำนวนตามระดับความรุนแรงคือ `P0` จำนวน 0 รายการ, `P1` จำนวน 5 รายการ, `P2` จำนวน 11 รายการ และ `P3` จำนวน 4 รายการ (รวม 20 รายการ).

### 6.1 ระดับ P1 (ผลกระทบสูง)

#### `BEF-02` | Public Media Proxy แตกคำขอต้นทาง 24× โดยไม่มี Rate Limit และเก็บ Rate State แค่ใน RAM (`BE-C34`, `BE-E05`)
- **เส้นทางที่กระทบ**: `GET /?id=...&continuous=1` ใน [cloudflare-drive-worker.mjs](file:///f:/Projects/Google-Drive-File-Viewer/cloudflare-drive-worker.mjs#L465-L485) และ `checkAuthRateLimit` / `checkTelemetryRateLimit` ([cloudflare-drive-worker.mjs](file:///f:/Projects/Google-Drive-File-Viewer/cloudflare-drive-worker.mjs#L139-L163), [L538-L561](file:///f:/Projects/Google-Drive-File-Viewer/cloudflare-drive-worker.mjs#L538-L561)).
- **ผลกระทบทางธุรกิจ**: คำขอเดียวจากผู้ใช้หรือบอทสั่งเปิด `PIPELINE = 3` × `fetchParallelChunk = 8` รวม 24 คำขอพร้อมกันไปยัง Google Drive ทำให้โควตาของ Worker และ Google หมดเร็ว และ Limit ที่เก็บใน isolate RAM ไม่แชร์ข้าม Edge PoP.
- **หลักฐานและวิธีทวนซ้ำ**: ยิง `continuous=1&size=83886080` ใน harness แยกตัวพบ `peakConcurrentUpstreamFetches = 24` และ `totalFetchesBeforeCancel = 32` รวมถึงยิง `/?id=mediaRL_*` 35 ครั้งต่อเนื่องได้ `206` ทั้ง 35 ครั้ง.
- **ความมั่นใจ**: สูง.
- **วิธีแก้ที่เล็กที่สุด**: เพิ่ม rate limit ต่อ IP บน route `/?id=...` ก่อน `fetchMediaChunk` และลด `PIPELINE` หรือปิด parallel fan-out ในโหมด `continuous=1` หากไม่มี Edge Cache hit พร้อมพิจารณา Cloudflare Rate Limiting rule ระดับ zone.
- **Retest ที่วัดผลได้**: ยิงคำขอจำลอง 25 ครั้งต่อนาทีจาก IP เดียวกันแล้วต้องได้ `429` พร้อม `Retry-After` และ `peakConcurrentUpstreamFetches <= 8`.

#### `BEF-03` | ขาด Timeout บนคำขอ OAuth/Sync และกลืน Error เงียบ (`BE-C08`, `BE-C36`, `BE-E03`)
- **เส้นทางที่กระทบ**: `/auth/exchange`, `/auth/refresh`, `/auth/revoke` ใน [cloudflare-drive-worker.mjs](file:///f:/Projects/Google-Drive-File-Viewer/cloudflare-drive-worker.mjs#L219-L273) รวมถึง `fetch` ใน [personal-sync.js](file:///f:/Projects/Google-Drive-File-Viewer/personal-sync.js#L225-L290) และ [collection-viewer.js](file:///f:/Projects/Google-Drive-File-Viewer/collection-viewer.js#L120-L162).
- **ผลกระทบทางธุรกิจ**: หาก Google OAuth หรือ Drive API ช้าหรือค้าง คำขอ Worker จะแขวนจนถูก platform kill และ `/auth/revoke` รายงาน `200 {ok:true}` ทั้งที่เพิกถอน Token ไม่สำเร็จ.
- **หลักฐานและวิธีทวนซ้ำ**: harness ตรวจ `fetchImpl` options ของ `/auth/exchange`, `/auth/refresh`, และ `/auth/revoke` พบ `hasSignal: false` ทั้งสามจุด ส่วนกรณี `/auth/revoke` โยน network error ยังคืน HTTP `200 {"ok":true}`. เทียบกับ media proxy ที่ส่ง `signal` ครบ `35/35`.
- **ความมั่นใจ**: สูง.
- **วิธีแก้ที่เล็กที่สุด**: เพิ่ม `AbortSignal.timeout(10000)` ให้ทุก `fetchImpl` ใน `handleAuth` และ `fetch` ใน sync modules พร้อมคืน status `502` หรือฟิลด์ `revoked: false` เมื่อ revoke ล้มเหลว.
- **Retest ที่วัดผลได้**: mock endpoint ที่ตอบช้าเกิน 10 วินาทีต้องถูก abort และคืน `504`/`502` โดยไม่ค้าง และ revoke failure ต้องไม่รายงานสำเร็จเต็มรูปแบบ.

#### `BEF-04` | Race Condition และ Missing Concurrency Guard ใน Sync Engines (`BE-C13`, `BE-E07`, `BE-E08`)
- **เส้นทางที่กระทบ**: `pushPersonalSync` ([personal-sync.js](file:///f:/Projects/Google-Drive-File-Viewer/personal-sync.js#L244-L268)) และ `tagPushMerged` ([collection-viewer.js](file:///f:/Projects/Google-Drive-File-Viewer/collection-viewer.js#L140-L157)).
- **ผลกระทบทางธุรกิจ**: การเปิดสองแท็บหรือสองเครื่องซิงก์พร้อมกันสร้างไฟล์ `gdv-personal-sync.json` หรือ `gdv-tags.json` ซ้ำจนข้อมูลแยกสาย และเมื่อเขียนทับไฟล์เดียวกันไม่มีการดึงข้อมูลล่าสุดก่อนทำให้รายการโปรดหรือแท็กที่บันทึกก่อนหาย.
- **หลักฐานและวิธีทวนซ้ำ**: ยิง `Promise.all([tabA.pushPersonalSync(true), tabB.pushPersonalSync(true)])` กับ remote ว่างได้ `createdFileCount = 2` (`sync-file-1`, `sync-file-2`). การ push ตามหลังบน `shared-1` ทำให้ `survivingFavIds = ["favB"]` (`favA` หาย). `tagPushMerged` เมื่อ `tagFileId = null` มี `listCallsBeforeCreate = 0` และ `postCallsCreatingNewFile = 1`.
- **ความมั่นใจ**: สูง.
- **วิธีแก้ที่เล็กที่สุด**: ใน `tagPushMerged` เรียก `tagApiList` ก่อน `tagCreateFile`. ใน `personal-sync.js` ดึงข้อมูล remote มา merge ก่อน `PATCH` (หรือใช้ `If-Match` / `modifiedTime` check) และจัดการกรณีพบหลายไฟล์ชื่อเดียวกันโดยเลือกไฟล์ล่าสุดหรือรวมเนื้อหา.
- **Retest ที่วัดผลได้**: ทดสอบ `Promise.all` สองแท็บและเคส `tagFileId = null` ที่มีไฟล์เดิมอยู่แล้วต้องคงจำนวนไฟล์เท่ากับ `1` และรักษาทั้ง `favA` และ `favB`.

#### `BEF-05` | การเขียนไฟล์ ETL แบบไม่ Atomic และการข้าม `node` ที่ทำให้ Split Files ค้างเก่า (`BE-C21`, `BE-C37`, `BE-E11`)
- **เส้นทางที่กระทบ**: [patch_alive_from_report.py](file:///f:/Projects/Google-Drive-File-Viewer/scripts/data/patch_alive_from_report.py#L61), [check_drive_alive.py](file:///f:/Projects/Google-Drive-File-Viewer/scripts/checks/check_drive_alive.py#L81), [tag_categories.py](file:///f:/Projects/Google-Drive-File-Viewer/tools/tag_categories.py#L378), [merge_new_posts.py](file:///f:/Projects/Google-Drive-File-Viewer/scripts/data/merge_new_posts.py#L106-L116), [refresh_deep_scan_cache.py](file:///f:/Projects/Google-Drive-File-Viewer/scripts/checks/refresh_deep_scan_cache.py#L136), [scan_media_metadata.py](file:///f:/Projects/Google-Drive-File-Viewer/scripts/checks/scan_media_metadata.py#L240), [check_drive_names.py](file:///f:/Projects/Google-Drive-File-Viewer/scripts/checks/check_drive_names.py#L107), [collection_data.js](file:///f:/Projects/Google-Drive-File-Viewer/tools/collection_data.js#L58-L89), และ [daily_drive_check_and_push.py](file:///f:/Projects/Google-Drive-File-Viewer/scripts/daily_drive_check_and_push.py#L84-L85).
- **ผลกระทบทางธุรกิจ**: หากกระบวนการถูกหยุดกลางคันไฟล์ `collections-data.js` หรือรายงาน JSON เสียหาย/ถูกตัดทอน และหากไม่มี `node` ในเครื่อง `daily_drive_check_and_push.py` ยังเดินหน้า commit/push `collections-data.js` ทั้งที่ `collections-alive.js` กับ `collections-dead.js` เก่า.
- **หลักฐานและวิธีทวนซ้ำ**: จำลองเปลี่ยนสถานะ 1 รายการในสำเนาชั่วคราวแล้วไม่รัน `node extract` พบ `flip_alive_stale_without_node: true` และ `collection_data.js check` exit `1`. ตรวจซอร์สยืนยันเฉพาะ `collections_merged.json` ใน `patch_alive_from_report.py:68-72` เท่านั้นที่ใช้ `.tmp` + `replace`.
- **ความมั่นใจ**: สูง.
- **วิธีแก้ที่เล็กที่สุด**: เพิ่ม helper `atomic_write_text` (เขียน `.tmp` แล้ว `os.replace`) ใช้ร่วมในทุกสคริปต์ Python และ `atomicWriteFileSync` ใน `collection_data.js` รวมถึงให้ `daily_drive_check_and_push.py` หยุดด้วย exit code ไม่เป็นศูนย์แทนการ warn แล้วข้ามเมื่อไม่พบ `node`.
- **Retest ที่วัดผลได้**: จำลอง failure ก่อน rename และกรณีไม่มี `node` ใน PATH ต้องไม่ทิ้งไฟล์ปลายทางเสียหาย และต้อง exit non-zero โดยไม่ commit.

#### `BEF-14` | `/auth/revoke` ส่ง `refreshToken` ใน URL Query String แทน Request Body (`BE-C27`, `BE-E03`)
- **เส้นทางที่กระทบ**: [cloudflare-drive-worker.mjs](file:///f:/Projects/Google-Drive-File-Viewer/cloudflare-drive-worker.mjs#L267-L273).
- **ผลกระทบทางธุรกิจ**: ขัดต่อ RFC 7009 §2.1 ที่แนะนำให้ส่ง `token` ใน POST `application/x-www-form-urlencoded` body. การแปะไว้ใน URL `?token=...` เพิ่มความเสี่ยงที่ refresh token จะถูกบันทึกลง proxy log, error trace หรือ monitoring ของโครงสร้างพื้นฐาน.
- **หลักฐานและวิธีทวนซ้ำ**: harness ตรวจคำขอออกจาก `/auth/revoke` พบ `hasTokenInQuery: true` และพบค่า token จำลองอยู่ใน URL จริง.
- **ความมั่นใจ**: สูง.
- **วิธีแก้ที่เล็กที่สุด**: ส่ง `body: new URLSearchParams({ token: refreshToken }).toString()` พร้อม header `Content-Type: application/x-www-form-urlencoded` แทนการใช้ query string.
- **Retest ที่วัดผลได้**: mock `fetchImpl` ตรวจว่า `url` ไม่มี `?token=` และ `opts.body` มี `token=...` ครบถ้วน.

### 6.2 ระดับ P2 (แรงเสียดทานและความเสี่ยงเชิงโครงสร้างที่สำคัญ)

#### `BEF-01` | State ระดับ Module และ `Date.now()` ที่ไม่เคารพ `options.now` ใน Worker (`BE-C02`, `BE-C33`, `BE-E04`)
- **ตำแหน่ง**: `parallelOk`, `parallelTotal`, `parallelFiles`, `confirmUrlCache` ([cloudflare-drive-worker.mjs](file:///f:/Projects/Google-Drive-File-Viewer/cloudflare-drive-worker.mjs#L298-L320)) และ `checkTelemetryRateLimit` ([L539](file:///f:/Projects/Google-Drive-File-Viewer/cloudflare-drive-worker.mjs#L539)).
- **ผลกระทบ**: Worker instance ที่สร้างแยกกันแชร์ cache ข้ามกัน ทำให้ test/context ปนเปื้อน และ clock injection สำหรับตรวจ TTL/rate-limit ใน test ใช้ไม่ได้จริง.
- **หลักฐาน**: harness สร้าง `w1` และ `w2` แยกกันพบ `w2ReusedW1ConfirmUrl: true` และหลังเลื่อน `options.now` +120 วินาที `POST /telemetry` ยังคืน `429`.
- **ความมั่นใจ**: สูง.
- **วิธีแก้**: ย้าย `confirmUrlCache`, `parallelFiles`, `parallelOk`, `parallelTotal` เข้าไปใน `createDriveWorker()` และเปลี่ยน `Date.now()` ใน `confirmUrlCache` กับ `checkTelemetryRateLimit` เป็น `state.now()`.
- **Retest**: รัน test สร้าง `w1`/`w2` และเลื่อน clock +120s ต้องได้ `w2ReusedW1ConfirmUrl === false` และ telemetry คืน `200`.

#### `BEF-06` | ขาด Dependency Manifests และ Lockfiles (`BE-C04`, `BE-E13`)
- **ตำแหน่ง**: รากโปรเจกต์ไม่มี `package.json`, `package-lock.json`, `requirements.txt`, หรือ `pyproject.toml`. [check_drive_names.py](file:///f:/Projects/Google-Drive-File-Viewer/scripts/checks/check_drive_names.py#L9) import `requests` แบบไม่ระบุเวอร์ชัน และ [media-lightbox.js](file:///f:/Projects/Google-Drive-File-Viewer/media-lightbox.js#L433-L435) โหลด `pdfjs-dist@4.10.38` จาก jsDelivr CDN โดยไม่มี lockfile หรือ SRI.
- **ผลกระทบ**: ไม่สามารถทำ reproducible install หรือตรวจสอบ CVE ของ transitive dependencies แบบอัตโนมัติได้.
- **ความมั่นใจ**: สูง.
- **วิธีแก้**: เพิ่ม `requirements.txt` (หรือแปลง `check_drive_names.py` เป็น `urllib` ตามสคริปต์อื่น) และบันทึก dependency/hash ของ `pdfjs-dist` ที่ใช้จริง (หรือ self-host ในรีโป).
- **Retest**: ติดตั้ง/ตรวจสภาพแวดล้อมใหม่จากไฟล์ manifest ได้สำเร็จและสคริปต์ผ่านการตรวจ import ทั้งหมด.

#### `BEF-07` | Logic ซิงก์และการเขียนไฟล์ซ้ำซ้อนหลายจุด (`BE-C06`, `BE-E11`)
- **ตำแหน่ง**: ระบบซิงก์ `appDataFolder` แยกสองชุดระหว่าง [personal-sync.js](file:///f:/Projects/Google-Drive-File-Viewer/personal-sync.js) กับ [collection-viewer.js](file:///f:/Projects/Google-Drive-File-Viewer/collection-viewer.js#L100-L162) และฟังก์ชันอ่าน/เขียน `collections-data.js` ซ้ำใน 6+ สคริปต์ Python.
- **ผลกระทบ**: แก้ bug อย่าง concurrency หรือ atomicity ต้องแก้หลายจุดและหลุดได้ง่าย (เช่น `tagPushMerged` พลาดเช็กรายการไฟล์เดิม ขณะที่ `personal-sync.js` เช็กแล้ว).
- **ความมั่นใจ**: สูง.
- **วิธีแก้**: รวม helper Drive `appDataFolder` CRUD และ helper `scripts/shared/collection_io.py` เป็นจุดเดียว.
- **Retest**: เปลี่ยนแปลงพฤติกรรม write/retry ใน helper เดียวแล้วครอบคลุมทุก caller ผ่าน test.

#### `BEF-08` | `drive-stream-sw.js` แปลง Offset เป็น `Number()` ทำให้สูญเสียความแม่นยำเหนือ `2^53` (`BE-C07`, `BE-E06`)
- **ตำแหน่ง**: [drive-stream-sw.js](file:///f:/Projects/Google-Drive-File-Viewer/drive-stream-sw.js#L116), [L210](file:///f:/Projects/Google-Drive-File-Viewer/drive-stream-sw.js#L210), [L325](file:///f:/Projects/Google-Drive-File-Viewer/drive-stream-sw.js#L325), [L355](file:///f:/Projects/Google-Drive-File-Viewer/drive-stream-sw.js#L355).
- **ผลกระทบ**: แม้ `boundedMediaRange` ใช้ `BigInt` แต่เมื่อนำผลกลับมาคำนวณต่อด้วย `Number()` offset `9007199254740993` จะปัดเป็น `9007199254740992` (คลาด 1 ไบต์). ปัจจุบันไฟล์ใหญ่สุดในคลังคือ 36.7 GB จึงยังไม่โดนขอบเขตจริง แต่พฤติกรรมไม่สอดคล้องกับ Worker.
- **ความมั่นใจ**: สูง.
- **วิธีแก้**: เปลี่ยนการคำนวณ byte range ใน `drive-stream-sw.js` เป็น `BigInt` แบบเดียวกับ Worker.
- **Retest**: unit test ยืนยัน offset `2^53 + 1` ไม่คลาดเคลื่อนตลอด path `boundedMediaRange` ถึง `streamFile`.

#### `BEF-09` | ปฏิทิน พ.ศ. `d.m.yy` ไม่ตรวจวันที่มีจริงและเรียงปีข้ามศตวรรษผิด (`BE-C12`, `BE-E09`)
- **ตำแหน่ง**: `dateKey` ใน [collection-viewer.js](file:///f:/Projects/Google-Drive-File-Viewer/collection-viewer.js#L46).
- **ผลกระทบ**: `29.2.69` (ปี ค.ศ. 2026 ไม่ใช่อธิกสุรทิน) ถูกยอมรับเป็น `690229` และ `1.1.00` (ปี 2600) ได้ค่า `101` ซึ่งน้อยกว่า `31.12.99` (`991231`).
- **ความมั่นใจ**: สูง.
- **วิธีแก้**: แปลงปี 2 หลักเป็นปีเต็ม (กำหนด pivot ชัดเจนหรือเก็บ ISO `YYYY-MM-DD`) และตรวจความถูกต้องของวันที่จริงด้วย `Date.UTC` ก่อนนำไปเรียง.
- **Retest**: unit test ยืนยันปฏิเสธ/ติดป้าย `29.2.69` และเรียง `1.1.00` ใหม่กว่า `31.12.99`.

#### `BEF-11` | การเรียงและแบ่งหน้าคลังขาด Deterministic `id` Tie-Breaker (`BE-C17`, `BE-E09`)
- **ตำแหน่ง**: `filtered.sort(...)` ใน [collection-viewer.js](file:///f:/Projects/Google-Drive-File-Viewer/collection-viewer.js#L559).
- **ผลกระทบ**: ชุดข้อมูลที่มี `sourceTier`, `date` และ `size` เท่ากันจะสลับลำดับหน้าเมื่อ input เปลี่ยนลำดับ ทำให้ผลลัพธ์ pagination ไม่แน่นอนสำหรับผู้ใช้ที่รีเฟรชหลังอัปเดตคลัง.
- **หลักฐาน**: harness 12 รายการที่ tie ทุกคีย์ให้ลำดับหน้าแรก `["item-01".."item-04"]` บน input ปกติ แต่กลับเป็น `["item-12".."item-09"]` เมื่อ input กลับลำดับ (`orderChangesWhenInputReversed: true`, จำนวนรวม 12 และไม่ซ้ำ).
- **ความมั่นใจ**: สูง.
- **วิธีแก้**: เติม tie-breaker ท้าย comparator เป็น `String(a.id || "").localeCompare(String(b.id || ""))`.
- **Retest**: รัน fixture 12 รายการเดียวกันทั้งลำดับปกติและกลับลำดับแล้วต้องได้ลำดับ ID ตรงกัน 100%.

#### `BEF-13` | ข้อมูล `reports/drive_mega_map.json` คลาดเคลื่อนจาก `collections_merged.json` (`BE-C20`, `BE-E12`)
- **ตำแหน่ง**: [drive_mega_map.json](file:///f:/Projects/Google-Drive-File-Viewer/reports/drive_mega_map.json) เทียบกับ [collections_merged.json](file:///f:/Projects/Google-Drive-File-Viewer/collections_merged.json).
- **ผลกระทบ**: พบ **67 orphan IDs** ใน `drive_mega_map.json` ที่ไม่มีในคลัง และ **209 รายการ** ที่มีในทั้งสองไฟล์แต่ `mega_url` ว่างในคลัง (ไม่มี URL ขัดแย้งกัน, `diff_non_empty = 0`). อาจทำให้ผู้ใช้พลาดลิงก์สำรอง MEGA ที่ยังมีอยู่จริง.
- **ความมั่นใจ**: สูง (ตัวเลขตรงจากไฟล์จริง แต่เจตนาว่า 67 รายการเป็นรายการเก่าที่ถูกลบหรือไม่ต้องให้เจ้าของคลังยืนยัน).
- **วิธีแก้**: ตรวจสอบว่า 209 รายการควรผสานกลับเข้า `collections_merged.json` หรือไม่ และบันทึกสถานะของ 67 orphan IDs ใน `reports/README.md` พร้อมเพิ่มสคริปต์ reconciliation report.
- **Retest**: รันสคริปต์ตรวจแล้วรายงานรายการคลาดเคลื่อนที่ไม่ได้รับการยกเว้นเท่ากับ `0`.

#### `BEF-15` | `check_drive_names.py` ขาด URL Quoting/Redaction และเก็บข้อมูล `owners(displayName)` เกินจำเป็น (`BE-C30`, `BE-C31`, `BE-E14`)
- **ตำแหน่ง**: [check_drive_names.py](file:///f:/Projects/Google-Drive-File-Viewer/scripts/checks/check_drive_names.py#L23-L35).
- **ผลกระทบ**: การประกอบ `fid` และ `api_key` ลง URL โดยไม่ `quote()` และบันทึก raw HTTP error text / `"raw": j` รวมถึง `owners(displayName)` เสี่ยงรั่ว API key หรือข้อมูลส่วนบุคคลเจ้าของไฟล์ลงไฟล์รายงาน.
- **ความมั่นใจ**: สูง.
- **วิธีแก้**: ใช้ `build_drive_check_url` และ `redact_secret` แบบเดียวกับ [check_drive_alive.py](file:///f:/Projects/Google-Drive-File-Viewer/scripts/checks/check_drive_alive.py#L14-L25) และตัด `owners(displayName)` กับ `"raw": j` ออกจาก query/report.
- **Retest**: unit test ยืนยัน output ไม่มี literal API key และไม่มี field `owners` ในรายงาน.

#### `BEF-17` | Observability ไม่ครอบคลุม Route หลัก และไม่มี Correlation ID (`BE-C38`, `BE-E05`)
- **ตำแหน่ง**: [cloudflare-drive-worker.mjs](file:///f:/Projects/Google-Drive-File-Viewer/cloudflare-drive-worker.mjs#L604-L614).
- **ผลกระทบ**: มีเพียง `POST /telemetry` ที่บันทึก `[GDV-TELEMETRY]` และเก็บ 50 entries ใน RAM ชั่วคราว ส่วน `/auth/*` และ `/?id=...` ไม่มี structured logs, request/correlation ID, metrics หรือ alert ทำให้สืบสาเหตุ latency/error ข้าม request ยาก.
- **ความมั่นใจ**: สูง.
- **วิธีแก้**: เพิ่ม structured log ขั้นต่ำแบบ JSON (ห้ามใส่ token/secret) พร้อม header `X-Request-Id` (`crypto.randomUUID()`) ต่อ request บน `/auth/*` และ `/?id=...` และเปิดใช้งาน Workers Logs/Alerting บน Cloudflare.
- **Retest**: ตรวจ response header มี `X-Request-Id` และ log มี event `route`, `status`, `durationMs`, `reqId` โดยไม่มีข้อมูลอ่อนไหว.

#### `BEF-19` | ชุดทดสอบยังขาดการครอบคลุมจุดเสี่ยงแบ็กเอนด์สำคัญ (`BE-C41`, `BE-E16`)
- **ตำแหน่ง**: โฟลเดอร์ `tests/` เทียบกับคอมโพเนนต์จริง.
- **ผลกระทบ**: แม้ 308 Node tests + 14 Python tests + 1 PowerShell test จะผ่านทั้งหมด แต่ยังไม่มี test สำหรับ concurrent sync races, `/auth/*` upstream timeout, `tools/dev_server.js`, `tools/tag_categories.py`, `scripts/data/merge_new_posts.py`, pagination tie-breaker, และ `check_drive_names.py` redaction.
- **ความมั่นใจ**: สูง.
- **วิธีแก้**: เพิ่มชุดทดสอบจำเพาะสำหรับเคส `BEF-01` ถึง `BEF-05`, `BEF-11`, และ `BEF-15` เข้าสู่ CI [tests.yml](file:///f:/Projects/Google-Drive-File-Viewer/.github/workflows/tests.yml).
- **Retest**: รัน CI ผ่านทั้งหมดพร้อม assertion ที่ล้มทันทีเมื่อพฤติกรรมเดิมกลับมา.

#### `BEF-20` | ขาด IaC สำหรับ Worker Deploy/Rollback และขาด CI `concurrency:` Guard (`BE-C42`, `BE-E15`)
- **ตำแหน่ง**: ไม่มี `wrangler.toml`/`cloudflare.config.*` หรือ Worker deploy workflow และ [daily-drive-check.yml](file:///f:/Projects/Google-Drive-File-Viewer/.github/workflows/daily-drive-check.yml) ไม่มี `concurrency:`.
- **ผลกระทบ**: การ copy-paste โค้ด Worker บน Dashboard เพิ่มโอกาส version drift และ rollback ช้า ส่วนการรัน `workflow_dispatch` ชนกับ `schedule` อาจทำให้ push แข่งกันและล้มเหลว.
- **ความมั่นใจ**: สูง.
- **วิธีแก้**: เพิ่ม `concurrency: { group: 'daily-drive-check', cancel-in-progress: false }` ใน [daily-drive-check.yml](file:///f:/Projects/Google-Drive-File-Viewer/.github/workflows/daily-drive-check.yml) และพิจารณาเพิ่ม `wrangler.toml` พร้อม runbook deploy/rollback Worker (แยกจาก GitHub Pages).
- **Retest**: ตรวจ YAML ด้วย actionlint/review และยืนยัน deploy/rollback Worker จาก revision เดิมได้จาก CLI.

### 6.3 ระดับ P3 (การปรับปรุงและเก็บรายละเอียด)

#### `BEF-10` | HTTP `405` ใน Worker ไม่มี Header `Allow` (`BE-C15`, `BE-E02`)
- **ตำแหน่ง**: [cloudflare-drive-worker.mjs](file:///f:/Projects/Google-Drive-File-Viewer/cloudflare-drive-worker.mjs#L174), [L178](file:///f:/Projects/Google-Drive-File-Viewer/cloudflare-drive-worker.mjs#L178), [L697](file:///f:/Projects/Google-Drive-File-Viewer/cloudflare-drive-worker.mjs#L697).
- **ผลกระทบ**: ขัด RFC 9110 §15.5.6 เล็กน้อย; harness พบ `authAllow: null` และ `mediaAllow: null`.
- **วิธีแก้**: แนบ `{'Allow': 'GET, OPTIONS'}` / `{'Allow': 'POST, OPTIONS'}` / `{'Allow': 'GET, HEAD, OPTIONS'}` ใน `405` response.
- **Retest**: `DELETE /auth/exchange` และ `DELETE /?id=abc123` คืน `405` พร้อม header `Allow` ที่ถูกต้อง.

#### `BEF-12` | เอกสาร Deploy และข้อความ Test Drift (`BE-C18`, `BE-E17`)
- **ตำแหน่ง**: [public-stream-worker.md](file:///f:/Projects/Google-Drive-File-Viewer/docs/public-stream-worker.md#L22), [authenticated-video.md](file:///f:/Projects/Google-Drive-File-Viewer/docs/authenticated-video.md#L5), และชื่อ test ใน `tests/video-download.cjs` ที่ระบุ `six connections` (โค้ดจริงใน [video-runners.js](file:///f:/Projects/Google-Drive-File-Viewer/video-runners.js#L221-L222) คือ `4` normal / `8` turbo).
- **ผลกระทบ**: ทำให้ผู้อ่านและผู้ดูแลเข้าใจสถานะการ Deploy หรือจำนวน connection คลาดเคลื่อน.
- **วิธีแก้**: ปรับข้อความในเอกสารและชื่อ test ให้ตรงกับโค้ดปัจจุบัน.
- **Retest**: ตรวจเทียบข้อความเอกสารและโค้ดแล้วไม่พบความขัดแย้ง.

#### `BEF-16` | `setInterval` ไม่มี Cleanup และ SW Prefetch เป็น Single Slot (`BE-C35`, `BE-E06`)
- **ตำแหน่ง**: [collection-viewer.js](file:///f:/Projects/Google-Drive-File-Viewer/collection-viewer.js#L272) (`setInterval(..., 3000)`) และ `let ahead = null` ใน [drive-stream-sw.js](file:///f:/Projects/Google-Drive-File-Viewer/drive-stream-sw.js#L35).
- **ผลกระทบ**: polling token ทำงานตลอดอายุหน้า แม้มี `gdv-auth` event อยู่แล้ว และเปิดดูสองแท็บพร้อมกันจะยกเลิก prefetch ของอีกแท็บหนึ่ง.
- **วิธีแก้**: ถอด polling 3 วินาทีหาก `gdv-auth` event ครอบคลุมครบ (หรือเก็บ timer handle ไว้ clear) และเปลี่ยน `ahead` ใน SW เป็น `Map` จำกัดขนาดแบบเดียวกับ Worker `aheadByFile`.
- **Retest**: เปิดสองแท็บจำลองใน SW แล้ว prefetch ของแท็บแรกไม่ถูก abort จากแท็บสอง.

#### `BEF-18` | `dev_server.js` ขาด Graceful Shutdown และ CI Job ขาด `timeout-minutes` (`BE-C39`, `BE-E10`, `BE-E15`)
- **ตำแหน่ง**: [dev_server.js](file:///f:/Projects/Google-Drive-File-Viewer/tools/dev_server.js#L128-L136) และ [daily-drive-check.yml](file:///f:/Projects/Google-Drive-File-Viewer/.github/workflows/daily-drive-check.yml#L12-L16).
- **ผลกระทบ**: `dev_server.js` จบด้วย signal ทันทีโดยไม่ปิด socket ค้าง (`hasShutdownHandler: false`, `exitAfterSigterm.code = null`) และ `daily-drive-check.yml` อาจกินเวลา GitHub Actions นานสุดถึงค่า default 6 ชั่วโมงหากเกิดอาการค้าง.
- **วิธีแก้**: เพิ่ม handler `SIGINT`/`SIGTERM` เรียก `server.close()` ใน `dev_server.js` และเพิ่ม `timeout-minutes: 20` ใน `daily-drive-check.yml`.
- **Retest**: ส่ง `SIGTERM` แล้ว `dev_server.js` ออกอย่างสะอาดด้วย exit `0` และ YAML มี `timeout-minutes`.

## 7. แผนจัดลำดับการแก้ไข (Fix Prioritization)

| ลำดับ | Finding ID | ระดับ | บทบาทผู้รับผิดชอบ | เหตุผลเชิง Effort | ความเสี่ยงการเปลี่ยนแปลง | แผน Rollback |
| ---: | :--- | :--- | :--- | :--- | :--- | :--- |
| 1 | `BEF-14` | P1 | Worker Engineer | เล็ก (เปลี่ยน URL query เป็น form body 5 บรรทัด) | ต่ำ | Revert Worker revision บน Cloudflare Dashboard |
| 2 | `BEF-03` | P1 | Worker / Frontend Engineer | เล็ก (เพิ่ม `AbortSignal.timeout` และคืน status revoke) | ต่ำ | Revert Worker revision และ commit |
| 3 | `BEF-02` | P1 | Worker / Platform Engineer | ปานกลาง (เพิ่ม rate limit บน media proxy และปรับ fan-out) | ปานกลาง (กระทบความเร็วผู้ใช้มือถือช้าหากจำกัดต่ำเกิน) | ปรับ env limit หรือ revert Worker revision |
| 4 | `BEF-04` | P1 | Frontend Sync Engineer | ปานกลาง (pull-before-push และ list-before-create) | ปานกลาง | Git revert (ข้อมูล localStorage ไม่เสีย) |
| 5 | `BEF-05` | P1 | Data / CI Engineer | เล็ก (เพิ่ม helper atomic write และเลิกข้าม `node`) | ต่ำ | Git revert สคริปต์ ETL |
| 6 | `BEF-01` | P2 | Worker Engineer | เล็ก (ย้าย state เข้า factory และใช้ `state.now()`) | ต่ำ | Revert Worker revision |
| 7 | `BEF-15` | P2 | Data / Security Engineer | เล็ก (reuse helpers จาก `check_drive_alive.py`) | ต่ำ | Git revert |
| 8 | `BEF-20` | P2 | DevOps / Maintainer | เล็กสำหรับ `concurrency:`, ปานกลางสำหรับ `wrangler.toml` | ต่ำ | Revert workflow YAML |
| 9 | `BEF-19` | P2 | QA / Engineer | ปานกลาง (เพิ่ม tests ครอบคลุม race/timeout/tie-breaker) | ต่ำ | Git revert test files |
| 10 | `BEF-11`, `BEF-09` | P2 | Frontend / Data Engineer | เล็ก (เพิ่ม `id` tie-breaker และ validation ปี/วัน) | ต่ำ | Git revert |
| 11 | `BEF-08`, `BEF-13`, `BEF-06`, `BEF-07`, `BEF-17` | P2 | Maintainer / Platform | ปานกลางถึงสูง (แยกเฟสได้) | ต่ำถึงปานกลาง | Git revert ราย PR |
| 12 | `BEF-10`, `BEF-12`, `BEF-16`, `BEF-18` | P3 | Maintainer | เล็ก | ต่ำ | Git revert |

## 8. บัญชีหลักฐานรวม (Unified Evidence Ledger)

ทุก Case ID ถูกนับเพียงหนึ่งครั้ง. คอลัมน์อ้างอิง Findings ใช้รหัส `BEF-*` และ Evidence ใช้รหัส `BE-E*`.

| Case ID | Topic IDs | Requirement | Method and fixture | Expected | Actual | Status and reason | Evidence IDs |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| `BE-C01` | `BE01` | สถาปัตยกรรมแยกชั้นและ failure domain ชัดเจน | Source review และ architecture diagram | แยก Edge Worker, SW, Sync, Dev Server และ CI ชัดเจน | โครงสร้างแยก runtime และ failure domain ชัดเจน มีเอกสารและขอบเขต Deploy แยก | Pass | `BE-E01`, `BE-E15` |
| `BE-C02` | `BE02` | Ownership ของ state และ separation of concerns | Source review + isolated Worker cross-instance test | ไม่มีการแชร์ mutable cache ข้าม instance | `confirmUrlCache` และ `parallelFiles` อยู่ระดับ module นอก factory (`w2ReusedW1ConfirmUrl: true`) (`BEF-01`) | Fail (`BEF-01`) | `BE-E04` |
| `BE-C03` | `BE03` | โครงสร้างโปรเจกต์ค้นหาและทดสอบได้ง่าย | Source inventory + docs check | โครงสร้างจัดหมวดชัดพร้อมคู่มือ | `scripts/*`, `tools/`, `tests/`, `.github/workflows/` จัดหมวดสม่ำเสมอ | Pass | `BE-E01`, `BE-E17` |
| `BE-C04` | `BE04` | Manifest และ lockfile ครบถ้วน | Repo file scan + Python AST import scan + CDN check | มี manifest/lockfile คุม dependency และเวอร์ชัน | ไม่มี `package.json`/`requirements.txt`, `check_drive_names.py` ใช้ `requests`, โหลด `pdfjs-dist@4.10.38` จาก CDN (`BEF-06`) | Fail (`BEF-06`) | `BE-E13` |
| `BE-C05` | `BE05` | Config validation และแยก environment | Offline settings tests + Worker env check + `git check-ignore` | Template ชัด, หยุดเมื่อค่าผิด, ignore ไฟล์ลับ | `project-settings.ps1` PASS, Worker คืน `503` เมื่อ secret ขาด, `.gitignore` ครอบ `.env` และ `config.local.json` | Pass | `BE-E01`, `BE-E14`, `BE-E16` |
| `BE-C06` | `BE06`, `BE07` | ลดความซ้ำซ้อนและผลกระทบเวลาแก้ | Source comparison ของ sync และ ETL writers | ไม่ทำ logic CRUD/write ซ้ำหลายจุด | แยก sync engine 2 ชุดและเขียนไฟล์คลังซ้ำใน 6+ สคริปต์ Python (`BEF-07`) | Fail (`BEF-07`) | `BE-E08`, `BE-E11` |
| `BE-C07` | `BE08` | Type/precision safety ตลอด path | Isolated `BigInt` vs `Number()` check (`2^53 + 1`) | คงความแม่นยำ offset เกิน `2^53` | Worker คงค่า `9007199254740993` แต่ `drive-stream-sw.js` cast เป็น `Number()` ได้ `9007199254740992` (`BEF-08`) | Fail (`BEF-08`) | `BE-E06` |
| `BE-C08` | `BE09` | Error handling และไม่กลืน error เงียบ | Isolated `/auth/revoke` error test + source inspection | Error สำคัญถูกส่งต่อหรือรายงานชัด | `/auth/revoke` กลืน error คืน `200`, `daily_drive_check_and_push.py` warn แล้วข้าม `node`, `check_drive_names.py` เก็บ raw error (`BEF-03`) | Fail (`BEF-03`) | `BE-E03`, `BE-E11`, `BE-E14` |
| `BE-C09` | `BE10` | Business workflows หลักถูกต้อง | Existing test suite (308 JS + 14 Py) + harness | range cap, quota retry, PKCE sliding, uncertain status preserve ผ่าน | ผ่านทุก assertion และคงผลคลุมเครือใน `patch_alive_from_report.py` | Pass | `BE-E16`, `BE-E11` |
| `BE-C10` | `BE10` | Highest-impact write failure before/after commit + retry | Isolated mock Drive + disposable ETL copy | Retry หลัง failure/lost response ไม่สร้างไฟล์ซ้ำและผล idempotent | `personal-sync.js` คง 1 ไฟล์และตรงปลายทางทั้งสองเคส, `patch_alive_from_report.py` idempotent 2 รอบ | Pass | `BE-E07`, `BE-E11` |
| `BE-C11` | `BE11` | Input/boundary validation (Thai NFC, size cap, regex) | Source check + harness (`413`, `fileId`, NFC) | ตรวจ NFC ทั้ง query/hay, ปฏิเสธ body เกิน 4/8 KiB และ ID ผิด | `collection-viewer.js:735` และ `495` ใช้ NFC ทั้งคู่, Worker คืน `413` และปฏิเสธ `../evil` | Pass | `BE-E02`, `BE-E09` |
| `BE-C12` | `BE11`, `BE10` | ปฏิทิน พ.ศ., leap year, timezone, cron | Isolated `dateKey` test + UTC→ICT check | ปฏิเสธ `29.2.69`, เรียงข้ามศตวรรษถูก, cron `04:00` ICT | cron `0 21 * * *` = `04:00+07:00` ถูก แต่ `29.2.69` ถูกยอมรับเป็น `690229` และ `1.1.00 < 31.12.99` (`BEF-09`) | Fail (`BEF-09`) | `BE-E09`, `BE-E15` |
| `BE-C13` | `BE12` | Async/concurrency และ duplicate submissions | Isolated two-tab `Promise.all` + `tagPushMerged` + YAML check | ไม่สร้างไฟล์ซ้ำ ไม่ทับข้อมูลหาย และ CI ไม่ชนกัน | สร้าง `gdv-personal-sync.json` ซ้ำ 2 ไฟล์, `favB` ทับ `favA`, `tagPushMerged` ข้าม list, CI ไม่มี `concurrency:` (`BEF-04`) | Fail (`BEF-04`) | `BE-E07`, `BE-E08`, `BE-E15` |
| `BE-C14` | `BE13` | โครงสร้าง API ข้าม Worker/SW/Drive | Source review และ protocol check | แยกสัญญา API ชัดเจนไม่ผูก credential ใน URL | Worker, SW `MessageChannel`, และ Drive REST client แยกขอบเขตชัด | Pass | `BE-E01`, `BE-E06` |
| `BE-C15` | `BE14` | HTTP semantics (`405` + `Allow`, status codes, CORS) | Isolated HTTP matrix บน Worker | `405` มี header `Allow`, อื่นๆ ตรงตาม RFC 9110 | `200`/`204`/`206`/`400`/`403`/`413`/`429` + `Retry-After` ผ่าน แต่ `405` ไม่มี `Allow` (`BEF-10`) | Fail (`BEF-10`) | `BE-E02` |
| `BE-C16` | `BE15`, `BE16` | Contract และ versioning backward compatibility | Legacy `{token}` replay + rev match check | `WORKER_REVISION` ตรง client และรองรับ legacy shape | `2026-12-29-r5` ตรง `EXPECTED_WORKER_REV`, legacy `{token}` degradable เป็น `heads: false` | Pass | `BE-E02`, `BE-E06` |
| `BE-C17` | `BE17` | Pagination และ deterministic tie-breaker | Fixed 12-item tied fixture (ปกติ vs กลับลำดับ) | ครบ 12 ไม่ซ้ำ และลำดับคงที่แม้ input สลับ | ครบ 12 ไม่ซ้ำ แต่ลำดับสลับจาก `item-01..04` เป็น `item-12..09` (`BEF-11`) | Fail (`BEF-11`) | `BE-E09` |
| `BE-C18` | `BE18` | ความตรงกันของเอกสาร API กับโค้ดจริง | เทียบ docs/test names กับ implementation | เอกสารสถานะ Deploy, token model และ connection count ตรง | `public-stream-worker.md` ค้างสถานะ deploy, `authenticated-video.md` ขัดสื่อสาร, `video-download.cjs` เขียน `six connections` (`BEF-12`) | Fail (`BEF-12`) | `BE-E17` |
| `BE-C19` | `BE19` | Schema ของ file-backed data stores | Full scan 335 records ใน `collections_merged.json` | Field ครบ, type สม่ำเสมอ, มี `format`/`version` ใน sync JSON | 335 records type สอดคล้องกัน, `size` เป็น int ทั้ง 44 alive, sync JSON มี `format`/`version` | Pass | `BE-E12` |
| `BE-C20` | `BE20` | Cross-file relationships และ orphan checks | Cross-check `drive_alive_report.json` และ `drive_mega_map.json` | ไม่มี orphan หรือ link ตกหล่นโดยไม่บันทึกเหตุผล | `drive_alive_report` ตรง 335/335 แต่ `drive_mega_map.json` มี 67 orphan และ 209 `mega_url` ว่างในคลัง (`BEF-13`) | Fail (`BEF-13`) | `BE-E12` |
| `BE-C21` | `BE23` | Atomic write และ multi-file commit boundaries | Source audit `write_sites` + disposable ETL test | ทุกการเขียนไฟล์หลักใช้ temp + atomic replace | พบ direct non-atomic `write_text`/`writeFileSync` ใน 8 ไฟล์ ETL/tools (`BEF-05`) | Fail (`BEF-05`) | `BE-E11` |
| `BE-C22` | `BE24` | Data invariants ในคลังปัจจุบัน | Full dataset scan 335 records | ID ไม่ซ้ำ, NFC ครบ, dead/status/category สอดคล้อง, split ตรง | 335 unique, 0 dup, 0 non-NFC, 0 dead mismatch, `alive 102 + dead 233 = 335`, sync PASS | Pass | `BE-E12`, `BE-E16` |
| `BE-C23` | `BE21` | SQL/NoSQL query performance | Architecture check | ไม่เกี่ยวข้อง | ไม่มี SQL/NoSQL query planner ในโปรเจกต์ | N/A | `BE-E01` |
| `BE-C24` | `BE22` | Database table indexes | Architecture check | ไม่เกี่ยวข้อง | ไม่มี database index (โหลด static array 335 รายการ) | N/A | `BE-E01` |
| `BE-C25` | `BE25` | Database schema migrations | Architecture check | ไม่เกี่ยวข้อง | ไม่มี migration runner; versioning ของ JSON ตรวจใน `BE-C16` | N/A | `BE-E01` |
| `BE-C26` | `BE26` | Database connection pools | Architecture check | ไม่เกี่ยวข้อง | ไม่มี RDBMS/SQLite pool หรือ ORM | N/A | `BE-E01` |
| `BE-C27` | `BE27` | Authentication lifecycle และ RFC 7009 | Isolated `/auth/*` flow trace | PKCE, sliding 90d, revoke token ใน POST body | PKCE และ 90d sliding ผ่าน แต่ `/auth/revoke` ส่ง `refreshToken` ใน query string (`BEF-14`) | Fail (`BEF-14`) | `BE-E03` |
| `BE-C28` | `BE28` | Authorization และ boundary enforcement | Worker Origin/AAD test + `dev_server.js` probe | ปฏิเสธ Origin แปลก, config, `.git`, traversal | Worker คืน `403`, `dev_server.js` คืน `403` ทั้ง `/scripts/config.local.json`, `/.git/HEAD`, `/../README.md` | Pass | `BE-E02`, `BE-E10` |
| `BE-C29` | `BE29` | หลักฐานการตรวจทานโค้ดด้านความปลอดภัยปัจจุบัน | Check `SECURITY-CODE-AUDIT.md` revision age | มีบันทึก review ตรงหรือใกล้ HEAD พร้อม sign-off | เอกสารหยุดที่ `3a1b9ce` (เก่ากว่า HEAD 10 commits) จึงไม่มีหลักฐานรับรองฉบับปัจจุบัน | Blocked | `BE-E17` |
| `BE-C30` | `BE30` | Secrets management และ redaction | `.gitignore` + `git ls-files` + Python scan | ignore ไฟล์ลับ, redact key ใน error, มีกระบวนการ rotation | `.gitignore` ครอบคลุมและไม่มี secret tracked แต่ `check_drive_names.py` ไม่ quote/redact และไม่มีเอกสาร rotation (`BEF-15`) | Fail (`BEF-15`) | `BE-E14` |
| `BE-C31` | `BE31` | Data privacy และ minimization | Source inspect ของ telemetry และ `check_drive_names.py` | เก็บเฉพาะฟิลด์ที่จำเป็นต่อการตรวจ | `check_drive_names.py` ดึง `owners(displayName)` และบันทึก `"raw": j` ลงรายงาน (`BEF-15`) | Fail (`BEF-15`) | `BE-E14` |
| `BE-C32` | `BE32` | Bounded local runtime micro-benchmark | Cold + warm raw timings ในเครื่อง | บันทึกเวลาจริงพร้อมขอบเขต env และไม่ extrapolate | Worker `/auth/status` warm median `0.050 ms` (`n=20`), `collection_data.js check` `59.8 ms` (`n=10`), `dev_server` gzip `11,477 B` (`2.48 ms` warm) | Pass | `BE-E05`, `BE-E10`, `BE-E11` |
| `BE-C33` | `BE33` | Caching correctness และ clock/invalidation | Isolated clock-advance + cross-instance cache test | เคารพ injected clock และไม่แชร์ state ข้าม instance | `checkTelemetryRateLimit` และ `confirmUrlCache` ใช้ `Date.now()` (เลื่อน clock +120s ยัง `429`) และแชร์ข้าม instance (`BEF-01`) | Fail (`BEF-01`) | `BE-E04` |
| `BE-C34` | `BE34` | Scalability และ upstream fan-out limits | Isolated `continuous=1` fan-out + 35x media burst | จำกัด fan-out และมี rate limit บน public proxy | แตกสูงสุด **24 คำขอพร้อมกันต่อ request** และไม่มี rate limit (`35/35` ได้ `206`), state อยู่เฉพาะ RAM (`BEF-02`) | Fail (`BEF-02`) | `BE-E05` |
| `BE-C35` | `BE35` | Resource lifecycle และ timer cleanup | Source inspection ของ timers และ SW prefetch map | timer มี cleanup และ prefetch แยกต่อไฟล์ | `collection-viewer.js:272` มี `setInterval` ไร้ clear และ `drive-stream-sw.js:35` ใช้ `ahead` เดียว (`BEF-16`) | Fail (`BEF-16`) | `BE-E06` |
| `BE-C36` | `BE36` | Upstream timeout และ failure isolation | Isolated mock `fetchImpl` signal inspection | ทุกคำขอออกนอกระบบมี `AbortSignal`/timeout | `/auth/*` ทั้ง 3 จุดไม่มี `signal` (`hasSignal: false`) และ sync fetches ไม่มี timeout (`BEF-03`) | Fail (`BEF-03`) | `BE-E03`, `BE-E05` |
| `BE-C37` | `BE36` | Dependency failure recovery ในงาน ETL/CI | Disposable copy จำลองสลับสถานะไม่มี `node` | งานต้อง fail แทนการ push split files เก่า | `daily_drive_check_and_push.py:85` warn แล้วข้ามได้, `collections-alive.js` ค้างเก่า และ `check` exit `1` (`BEF-05`) | Fail (`BEF-05`) | `BE-E11` |
| `BE-C38` | `BE37` | Observability, structured logs, correlation ID | Source inspect + harness output | มี request ID, structured logs และ alert บน route หลัก | มีแค่ `[GDV-TELEMETRY]` ใน RAM 50 entries; `/auth/*` และ `/?id=...` ไม่มี log หรือ `X-Request-Id` (`BEF-17`) | Fail (`BEF-17`) | `BE-E05` |
| `BE-C39` | `BE41` | Graceful shutdown และ job timeout | Spawn `dev_server.js` + `SIGTERM`, YAML inspect | ปิด socket อย่างสะอาดและมี `timeout-minutes` | `hasShutdownHandler: false`, exit `code: null / sig: SIGTERM`, `daily-drive-check.yml` ไม่มี `timeout-minutes` (`BEF-18`) | Fail (`BEF-18`) | `BE-E10`, `BE-E15` |
| `BE-C40` | `BE38` | รันชุดทดสอบเดิมและตรวจความตรงกันกับ CI | Execute existing checks/tests ทั้งหมด | ผ่านทั้งหมดและรายงาน exit code ชัด | `health_check`, `collection_data check`, 308/308 JS, 14/14 Python, และ PowerShell PASS (exit `0`) | Pass | `BE-E16` |
| `BE-C41` | `BE38` | ความครอบคลุม test ต่อความเสี่ยงวิกฤต | Audit รายการไฟล์ test เทียบจุดเสี่ยง | มี tests คุม concurrency, timeout, dev server, ETL, tie-breaker | ขาด test ครอบคลุม 7 พื้นที่เสี่ยงหลัก (`BEF-19`) | Fail (`BEF-19`) | `BE-E16` |
| `BE-C42` | `BE39` | Reproducible deploy/rollback และ CI concurrency | Repo scan + `daily-drive-check.yml` inspect | มี IaC/CI deploy Worker และ `concurrency:` guard | ไม่มี `wrangler.toml`/Worker CI deploy, ไม่มี `concurrency:` ใน workflow รายวัน (`BEF-20`) | Fail (`BEF-20`) | `BE-E15` |
| `BE-C43` | `BE40` | Disaster recovery, RPO/RTO และ restore drill | ตรวจเอกสาร runbooks และ drill records | มี RPO/RTO, runbook rollback/rotation และผลซ้อมกู้คืน | มีแค่ git history กับ client export/import JSON แต่ไม่พบ RPO/RTO หรือหลักฐาน restore drill | Blocked | `BE-E17` |

## 9. ดัชนีหลักฐาน (Evidence Index)

ผลรันทั้งหมดเก็บและวิเคราะห์ในพื้นที่ชั่วคราวแบบใช้แล้วทิ้งและสรุปข้อมูลสำคัญไว้ในรายงานนี้โดยไม่มีการลิงก์ไปยังไฟล์ scratch หรือเปิดเผยความลับ.

| Evidence ID | ประเภท | แหล่งอ้างอิง / ผลสังเกตหลัก |
| :--- | :--- | :--- |
| `BE-E01` | Source / Inventory | `git rev-parse HEAD` = `614950ceceb82d51a68b60d788ce855704b02829` (clean tree), Node `v26.12.1`, Python `3.14.7`, inventory `scripts/`, `tools/`, `tests/`, `.github/`. |
| `BE-E02` | Isolated Runtime | Worker HTTP matrix (`WORKER_REVISION = '2026-12-29-r5'`): `status` `200`, `badOrigin` `403`, `auth413`/`tel413` `413`, `rateLimitBurst` `25` (`10`×`400`, `15`×`429`, `Retry-After: 60`), `DELETE /auth/exchange` และ `DELETE /?id=abc123` คืน `405` (`Allow: null`). |
| `BE-E03` | Isolated Runtime | Worker `/auth/*` upstream calls: `/token` (exchange), `/token` (refresh), และ `/revoke` มี `hasSignal: false` ทั้งหมด; `/revoke` มี `tokenInQuery: true` และคืน `200 {"ok":true}` เมื่อ upstream throw error. |
| `BE-E04` | Isolated Runtime | Worker cross-instance & clock check: `w1` cached confirm URL ถูก `w2` นำไปใช้ตรง (`w1FetchCount: 2`, `w2ReusedW1ConfirmUrl: true`); `POST /telemetry` หลังเลื่อน `options.now` +120s ยังคืน `429`. |
| `BE-E05` | Isolated Runtime | Worker `continuous=1` fan-out (`size=83886080`): `peakConcurrentUpstreamFetches = 24`, `totalFetchesBeforeCancel = 32`; media burst 35 คำขอได้ `206` ทั้งหมด (`signalsSeen: 35`); micro-bench `/auth/status` cold `0.089 ms`, warm `0.047 / 0.050 / 0.094 ms` (`n=20`). |
| `BE-E06` | Source / Runtime | [stream-protocol.js](file:///f:/Projects/Google-Drive-File-Viewer/stream-protocol.js) legacy `{token}` replay → `heads: false`, reject `../evil` และ oversized reason; `BigInt` test: `9007199254740993` → Worker exact vs SW `Number()` `9007199254740992`; [drive-stream-sw.js](file:///f:/Projects/Google-Drive-File-Viewer/drive-stream-sw.js#L35) single `ahead`; [collection-viewer.js](file:///f:/Projects/Google-Drive-File-Viewer/collection-viewer.js#L272) `setInterval(..., 3000)`. |
| `BE-E07` | Isolated Runtime | [personal-sync.js](file:///f:/Projects/Google-Drive-File-Viewer/personal-sync.js): fail-before-commit (`500`) คง remote `null` → retry สำเร็จ (1 ไฟล์); lost-response-after-commit คง `["f2"]` → retry (1 ไฟล์, `patchCountAfterRetry: 2`); concurrent empty remote (`Promise.all`) สร้าง **2 ไฟล์** (`sync-file-1`, `sync-file-2`); shared `fileId` ทับ `favA` หายเหลือ `["favB"]`. |
| `BE-E08` | Isolated Runtime | [collection-viewer.js](file:///f:/Projects/Google-Drive-File-Viewer/collection-viewer.js#L140-L157) `tagPushMerged` ด้วย `tagFileId = null`: `listCallsBeforeCreate = 0`, `postCallsCreatingNewFile = 1`. |
| `BE-E09` | Isolated Runtime | Fixed 12-item tied fixture บน `collection-viewer.js:559`: length `12`, unique `12`, `orderChangesWhenInputReversed: true`; `searchHasNfc: true`, `hayHasNfc: true`; `dateKey('29.2.67') = 670229`, `dateKey('29.2.69') = 690229`, `dateKey('1.1.00') = 101 < dateKey('31.12.99') = 991231`. |
| `BE-E10` | Isolated Runtime | [dev_server.js](file:///f:/Projects/Google-Drive-File-Viewer/tools/dev_server.js): `/index.html` gzip `200` `11,477 B` (cold `13.5 ms`, warm `2.48 ms`, `Cache-Control: no-store`, `nosniff: null`), `/scripts/config.local.json` `403`, `/.git/HEAD` `403`, `/../README.md` `403`, `/does-not-exist.txt` `404`, `hasShutdownHandler: false`, `exitAfterSigterm: { code: null, sig: "SIGTERM" }`. |
| `BE-E11` | Disposable Copy / Source | ETL disposable copy: `patch_alive_from_report.py` run1/run2 exit `0` (idempotent `true`), flip test without `node`: `flip_alive_stale_without_node: true`, `check_rc_detects_drift: 1`; micro-bench `collection_data.js check` cold `53.8 ms`, warm `50.6 / 59.8 / 67.0 ms` (`n=10`); non-atomic write sites verified at exact lines across 8 files. |
| `BE-E12` | Read-Only Data Scan | `collections_merged.json`: `335` records, `335` unique IDs, `0` dup, `0` non-NFC, `0` dead/status/category mismatch, `alive 102 + dead 233 = 335`, `size` 44 items (`71,532,734` ถึง `36,725,311,307` bytes); `drive_alive_report.json`: `335/335`, `0` diff; `drive_mega_map.json`: `313` keys, `67` orphan, `209` `mega_url` ว่างในคลัง, `0` URL ขัดแย้ง. |
| `BE-E13` | Repo / Import Scan | Zero `package.json`/`package-lock.json`/`requirements.txt`/`pyproject.toml`/`wrangler.*`/`Dockerfile`; `check_drive_names.py` imports `requests`; `media-lightbox.js:433-435` imports `pdfjs-dist@4.10.38` จาก jsDelivr CDN. |
| `BE-E14` | Source / Git Policy | `git check-ignore -v`: `.gitignore:14:reports/*` (`media_meta.json`), `.gitignore:18` (`config.local.json`), `.gitignore:2` (`.env`); `git ls-files` ไม่พบ `.env` หรือ `config.local.json`; `check_drive_names.py` มี `fetches_owners_displayName: true`, `stores_raw_json: true`, `uses_url_quote: false`, `has_redact_secret: false`. |
| `BE-E15` | Workflow / Timezone | [daily-drive-check.yml](file:///f:/Projects/Google-Drive-File-Viewer/.github/workflows/daily-drive-check.yml): `has_concurrency: false`, `has_timeout_minutes: false`, `has_fetch_depth_0: true`, `has_pinned_action_sha: true`; cron `0 21 * * *` แปลง `2026-12-31T21:00:00+00:00` → `2027-01-01T04:00:00+07:00`. |
| `BE-E16` | Existing Test Suites | `node tools/health_check.js` (exit `0`), `node tools/collection_data.js check` (exit `0`), `node --test` **308/308 pass** (`23.89 s`, exit `0`), `project_paths.py` `1/1 OK`, `test_patch_alive_sync.py` `1/1 OK`, `test_ci_drive_check.py` `4/4 OK`, `test_tag_content.py` `8/8 OK`, `project-settings.ps1` PASS (exit `0`). |
| `BE-E17` | Documentary Check | `git rev-list --count 3a1b9ce..HEAD` = `10` commits หลัง `SECURITY-CODE-AUDIT.md`; ตรวจสอบ [public-stream-worker.md](file:///f:/Projects/Google-Drive-File-Viewer/docs/public-stream-worker.md#L22), [authenticated-video.md](file:///f:/Projects/Google-Drive-File-Viewer/docs/authenticated-video.md#L5), และ [video-runners.js](file:///f:/Projects/Google-Drive-File-Viewer/video-runners.js#L221-L222). |

## 10. ข้อเสนอแนะเชิงออกแบบและทางเลือกเสริม (แยกจากข้อบกพร่อง)

รายการต่อไปนี้เป็นแนวทางปรับปรุงเชิงสถาปัตยกรรมทางเลือก ไม่ใช่ข้อบกพร่องที่ยืนยันและไม่ถูกนำมาคิดคะแนน.

1. หากปริมาณผู้ใช้ Worker สูงขึ้น ควรพิจารณาย้าย rate limiting จาก in-memory isolate Map ไปใช้ Cloudflare Rate Limiting rule หรือ Durable Object เฉพาะเส้นทาง `/auth/*` และ `/?id=...`.
2. สำหรับ `collections_merged.json` ที่อาจเติบโตเกินพันรายการในอนาคต สามารถคง JSON/JS static ได้จนกว่าจะถึงหลักหลายพันรายการ โดยไม่จำเป็นต้องเพิ่ม SQL database หากยังไม่มีความต้องการ query ซับซ้อน.
3. อาจเพิ่ม `X-Content-Type-Options: nosniff` ใน [dev_server.js](file:///f:/Projects/Google-Drive-File-Viewer/tools/dev_server.js) เพื่อความสม่ำเสมอเชิง hardening กับ Worker และ production.
4. ใน [video-runners.js](file:///f:/Projects/Google-Drive-File-Viewer/video-runners.js#L211) ควรห่อ `encodeURIComponent(s.apiKey)` เพื่อความสอดคล้องกับ [collection-viewer.js](file:///f:/Projects/Google-Drive-File-Viewer/collection-viewer.js#L698).

## 11. ข้อจำกัด สิ่งที่ยังไม่ทราบ และขั้นตอนตรวจสอบถัดไป

### 11.1 ข้อจำกัดและสิ่งที่ยังไม่ทราบ

- ไม่มีการติดต่อ Cloudflare Worker ที่ใช้งานจริง จึงยังไม่ทราบว่า live deployment ตรงกับซอร์ส `2026-12-29-r5` ในเครื่องหรือไม่ และไม่มีข้อมูล metrics, rate-limit events หรือ logs จริงจาก Cloudflare Dashboard.
- การทดสอบ runtime ใช้ mock `fetchImpl` และสำเนาไฟล์ชั่วคราว จึงไม่ยืนยัน quota จริงของ Google Drive/OAuth2 หรือพฤติกรรม network timeout จริงบนมือถือ.
- สภาพแวดล้อมที่รันในเครื่องคือ Node `v26.12.1` และ Python `3.14.7` ซึ่งใหม่กว่า CI (Node `20` และ Python `3.12`) จึงอาจมีความต่างของ edge-case ใน runtime รุ่นเก่า.
- ยังไม่มี advisory scan ออนไลน์ของ `pdfjs-dist@4.10.38` และ `requests` เนื่องจากโหมด `AUDIT ONLY` งดต่อเครือข่ายและไม่มี lockfile ในรีโป.
- ไม่ทราบเจตนาทางธุรกิจของ 67 orphan IDs และ 209 รายการที่ขาด `mega_url` ใน `collections_merged.json` เทียบกับ `reports/drive_mega_map.json`.

### 11.2 ขั้นตอนตรวจสอบถัดไปที่แนะนำ

1. แก้ไขกลุ่ม `P1` ทั้ง 5 ข้อ (`BEF-14`, `BEF-03`, `BEF-02`, `BEF-04`, `BEF-05`) ตามลำดับในหัวข้อ 7 และเพิ่ม automated tests ตาม `BEF-19`.
2. รัน `SECURITY-CODE-AUDIT.md` ฉบับอัปเดต ณ HEAD ปัจจุบันหลังแก้ `BEF-14` และ `BEF-15` เพื่อปลดล็อก `BE-C29`.
3. จัดทำ runbook กู้คืน, เป้าหมาย RPO/RTO, และบันทึกผลการทดสอบ rollback/restore Worker เพื่อปลดล็อก `BE-C43`.
4. เจ้าของคลังตรวจทาน 67 orphan IDs และ 209 รายการ `mega_url` ใน `reports/drive_mega_map.json` เทียบกับคลังปัจจุบัน (`BEF-13`).
5. ยืนยันผล CI บน Node 20 / Python 3.12 และตรวจเวอร์ชัน `X-GDV-Worker-Rev` บน Worker จริงหลัง deploy รอบถัดไป.
