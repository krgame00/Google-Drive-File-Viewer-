# รายงานตรวจสอบโค้ดด้านความปลอดภัย (Security Code Review)

รายงานฉบับนี้เป็นการตรวจทานซอร์สโค้ดด้านความปลอดภัยแบบ Static Source Review ฉบับอัปเดตสำหรับโปรเจกต์ `Google-Drive-File-Viewer` หลังการแก้ไขชุดปิดช่องโหว่ด้านโค้ดบนฐานคอมมิต `e29cf461de1f167bdc210c7bf8185d0342117a2f` (`e29cf46`) ต่อจากรายงานรอบก่อนที่คอมมิต `3a1b9ce`. ไม่มีการติดต่อระบบจริงหรือทดสอบเชิงรุกในรอบนี้.

## 1. บทสรุปผู้บริหาร

จากการตรวจทานซอร์สโค้ดจำนวน 12 Entry Points และ 26 เคสตรวจสอบ (`SCR01` ถึง `SCR11`) พบสถานะ `Pass` เพิ่มจาก 16 เป็น **17 เคส**, `Fail` ลดจาก 8 เหลือ **7 เคส**, `Blocked` **1 เคส** (`SEC-23`), `Not tested` **0 เคส**, และ `N/A` **1 เคส** (`SEC-19`). ค่า Execution Coverage เท่ากับ `24 / 25 = 96.0%`. ข้อค้นพบที่เปิดอยู่มี **6 รายการ** แบ่งเป็น `P0` จำนวน **0**, `P1` จำนวน **0**, `P2` จำนวน **3** (`SF-03`, `SF-04`, `SF-06`), และ `P3` จำนวน **3** (`SF-02`, `SF-05`, `SF-07`). ข้อค้นพบที่ปิดสมบูรณ์แล้วมี 2 รายการ (`SF-01`, `SF-08`).

ข้อสรุปนี้จำกัดเฉพาะซอร์สโค้ดใน Working Tree บนฐานคอมมิต `e29cf46` เท่านั้น และใช้ปลดล็อกหลักฐานบันทึกการตรวจทานด้านความปลอดภัยปัจจุบัน (`BE-C29`) ใน [BACKEND-AUDIT.md](file:///f:/Projects/Google-Drive-File-Viewer/BACKEND-AUDIT.md). รายงานนี้ไม่ถือเป็นการตัดสินปล่อยใช้งานทั้งเว็บไซต์และไม่ทดแทนการทำ Penetration Test.

ช่องโหว่ฝั่งโค้ดที่แก้ได้ในรอบนี้ได้รับการปิดครบทั้ง `SF-02` (account scope ใน `origCacheKey()` และ `gdv_thumb_*` พร้อมการล้างแคชและ sync IDs ผ่าน `clearAccountLocalCaches()` ใน `switchGoogleAccount()`), `SF-03` (ถอด `Math.random()` fallback ใน `buildSilentAuthUrl()` เป็น fail-closed CSPRNG, แก้คอมเมนต์ค้างที่ [app-core.js](file:///f:/Projects/Google-Drive-File-Viewer/app-core.js#L198), และเพิ่ม `[env.production.vars] ALLOWED_ORIGINS` ใน [wrangler.toml](file:///f:/Projects/Google-Drive-File-Viewer/wrangler.toml#L16-L17)), และ `SF-06` (บีบ Meta CSP จาก `https://cdn.jsdelivr.net` เหลือ `https://cdn.jsdelivr.net/npm/pdfjs-dist@4.10.38/build/` และใส่ `sandbox` บน `<iframe id="vidFrame">`).

ความเสี่ยงคงเหลือที่สูงที่สุดอยู่ในระดับ `P2` สามประเด็นที่ผูกกับโครงสร้างพื้นฐานภายนอกและโฮสติ้ง. ประเด็นแรก (`SF-04`) คือ `DEFAULT_APIKEY` ยังฝังในซอร์สฝั่ง client โดยไม่มีบันทึกยืนยัน Referrer/API Restriction บน Google Cloud Console ในรีโป. ประเด็นที่สอง (`SF-03`) คือเว็บยังอยู่บน Origin ร่วม `https://krgame00.github.io` ขณะเก็บ token ใน Web Storage. ประเด็นที่สาม (`SF-06`) คือยังโหลด `pdfjs-dist@4.10.38` จาก CDN โดยไม่มี SRI และ GitHub Pages ไม่รองรับการส่ง `frame-ancestors` ระดับ HTTP Header.

การดำเนินการลำดับแรกที่แนะนำคือตรวจสอบและบันทึกวันที่ตั้งค่า HTTP Referrer และ API Restriction สำหรับ `DEFAULT_APIKEY` บน Google Cloud Console และพิจารณา deploy Worker โปรดักชันด้วยคำสั่ง `npx wrangler deploy --env production`.

### 1.1 สรุปความคืบหน้าตั้งแต่รอบ `3a1b9ce` ถึงหลังแก้ไขบนฐาน `e29cf46`

| Finding ID | ระดับเดิม (`3a1b9ce`) | ระดับก่อนแก้ (`e29cf46`) | ระดับปัจจุบัน | สถานะ | สรุปการแก้ไขที่ยืนยันในซอร์ส |
| :--- | :---: | :---: | :---: | :---: | :--- |
| `SF-01` | `P1` | ปิดแล้ว | ปิดแล้ว | **Closed** | [start.bat](file:///f:/Projects/Google-Drive-File-Viewer/start.bat#L11-L48) ใช้ [dev_server.js](file:///f:/Projects/Google-Drive-File-Viewer/tools/dev_server.js) เป็นหลัก และ Python fallback ผูก `--bind 127.0.0.1`. `dev_server.js` เพิ่ม denylist สำหรับ dotfiles, `scripts/`, `reports/`, `gemini-chatbot/`, `*.bak` และ `nosniff`. |
| `SF-02` | `P1` | `P2` | `P3` | **Downgraded** | `origCacheKey()` และผู้ใช้งาน `gdv_thumb_*` ทั้ง 6 ไฟล์ผูก account scope แล้ว (`SEC-10` เป็น `Pass`) และ `switchGoogleAccount()` เรียก `clearAccountLocalCaches()` ล้างแคช, thumbs, folder cache, sync/tag IDs และ sessionStorage ครบทั้ง GIS และ PKCE. เหลือเฉพาะทางเลือกล้างประวัติส่วนตัวใน `localStorage` สำหรับเครื่องสาธารณะ. |
| `SF-03` | `P1` | `P2` | `P2` | **Open (แก้ฝั่งโค้ดครบแล้ว)** | ถอด `Math.random()` fallback ใน `buildSilentAuthUrl()` ให้ fail closed เมื่อไม่มี CSPRNG, แก้คอมเมนต์ค้างใน [app-core.js](file:///f:/Projects/Google-Drive-File-Viewer/app-core.js#L198), และเพิ่ม `[env.production.vars] ALLOWED_ORIGINS = "https://krgame00.github.io"` ใน [wrangler.toml](file:///f:/Projects/Google-Drive-File-Viewer/wrangler.toml#L16-L17). เหลือ Shared Origin `krgame00.github.io` และ Web Storage token trade-off. |
| `SF-04` | `P2` | `P2` | `P2` | **Open (บางส่วนแก้แล้ว)** | เพิ่ม `.env` และ `.env.*` ใน [.gitignore](file:///f:/Projects/Google-Drive-File-Viewer/.gitignore#L2-L3) แล้ว. เหลือการยืนยัน Referrer/API Restriction และการหมุนเวียน `DEFAULT_APIKEY` ใน Google Cloud Console. |
| `SF-05` | `P2` | `P3` | `P3` | **Open** | แก้ exact routing (`AUTH_PATHS.has`, `=== '/telemetry'`), 4/8 KiB caps, `routes` sanitization, `CF-Connecting-IP`, media rate limit 120 req/min, และลด `continuous=1` fan-out เหลือสูงสุด 8 คำขอพร้อมกัน. เหลือข้อจำกัดที่ rate limits อยู่ใน isolate RAM ไม่แชร์ข้าม PoP. |
| `SF-06` | `P2` | `P2` | `P2` | **Open (แก้ฝั่งโค้ดเพิ่มแล้ว)** | บีบ Meta CSP ใน [index.html](file:///f:/Projects/Google-Drive-File-Viewer/index.html#L16) จาก `https://cdn.jsdelivr.net` เหลือ `https://cdn.jsdelivr.net/npm/pdfjs-dist@4.10.38/build/` ใน `script-src`, `connect-src`, และ `worker-src` และเพิ่ม `sandbox="allow-scripts allow-same-origin allow-popups allow-forms allow-presentation"` บน `<iframe id="vidFrame">`. เหลือ SRI/self-host `pdfjs-dist@4.10.38`, `frame-ancestors` ระดับ HTTP Header, และ `style-src 'unsafe-inline'`. |
| `SF-07` | `P2` | `P3` | `P3` | **Open** | เพิ่ม [package.json](file:///f:/Projects/Google-Drive-File-Viewer/package.json), [requirements.txt](file:///f:/Projects/Google-Drive-File-Viewer/requirements.txt), และ [wrangler.toml](file:///f:/Projects/Google-Drive-File-Viewer/wrangler.toml) พร้อมถอด `requests` ออกจาก `check_drive_names.py`. เหลือ lockfile/SHA-256 checksum ของไฟล์ `pdfjs-dist@4.10.38` จาก CDN. |
| `SF-08` | `P3` | ปิดแล้ว | ปิดแล้ว | **Closed** | [daily-drive-check.yml](file:///f:/Projects/Google-Drive-File-Viewer/.github/workflows/daily-drive-check.yml) จำกัด `permissions` ระดับ workflow เป็น `{}` และเปิด `contents: write` เฉพาะ job พร้อม `concurrency` และ `timeout-minutes: 20`. [daily_drive_check_and_push.py](file:///f:/Projects/Google-Drive-File-Viewer/scripts/daily_drive_check_and_push.py) ตรวจ exit codes ของทุกคำสั่ง git และหยุดเมื่อไม่พบ `node`. |

## 2. ขอบเขต ข้อสมมติฐาน ข้อขัดแย้ง และรายการที่ไม่ได้ติดตาม

### 2.1 ข้อมูลสภาพแวดล้อมและซอร์สโค้ด

- Revision ฐานที่ตรวจสอบคือ `e29cf461de1f167bdc210c7bf8185d0342117a2f` (`e29cf46`) บน branch `main` ร่วมกับการแก้ไขใน Working Tree สำหรับ `SF-02`, `SF-03`, และ `SF-06` (`EV-01`).
- สภาพแวดล้อมที่ใช้ตรวจทานคือ Windows, Node.js `v26.12.1`, Python `3.14.7`, และ PowerShell `5.1`.
- Stack ประกอบด้วย Static Web App (18 classic JS modules), Service Worker ([drive-stream-sw.js](file:///f:/Projects/Google-Drive-File-Viewer/drive-stream-sw.js)), Cloudflare Worker ESM ([cloudflare-drive-worker.mjs](file:///f:/Projects/Google-Drive-File-Viewer/cloudflare-drive-worker.mjs), `WORKER_REVISION = '2026-12-31-r6'`), Local Dev Server ([start.bat](file:///f:/Projects/Google-Drive-File-Viewer/start.bat) และ [dev_server.js](file:///f:/Projects/Google-Drive-File-Viewer/tools/dev_server.js)), Manifests/IaC ([package.json](file:///f:/Projects/Google-Drive-File-Viewer/package.json), [requirements.txt](file:///f:/Projects/Google-Drive-File-Viewer/requirements.txt), [wrangler.toml](file:///f:/Projects/Google-Drive-File-Viewer/wrangler.toml)), และ GitHub Actions ([daily-drive-check.yml](file:///f:/Projects/Google-Drive-File-Viewer/.github/workflows/daily-drive-check.yml) และ [tests.yml](file:///f:/Projects/Google-Drive-File-Viewer/.github/workflows/tests.yml)).

### 2.2 เอกสารข้อกำหนดที่ใช้เป็นเกณฑ์

| เอกสาร | ขอบเขตที่ครอบคลุม | สถานะ / Revision | กลุ่มเป้าหมาย |
| :--- | :--- | :--- | :--- |
| [README.md](file:///f:/Projects/Google-Drive-File-Viewer/README.md) | โครงสร้างแอป Local Dev Server และคำสั่งตรวจ | ตรงกับ `e29cf46` | นักพัฒนาและผู้ใช้ |
| [authenticated-video.md](file:///f:/Projects/Google-Drive-File-Viewer/docs/authenticated-video.md) | ขอบเขต Token ของ SW, Head cache และ Worker `/auth/*` | อ้าง `2026-12-31-r6` | นักพัฒนาและผู้ดูแล |
| [public-stream-worker.md](file:///f:/Projects/Google-Drive-File-Viewer/docs/public-stream-worker.md) | Worker Proxy, OAuth `/auth/*` และบันทึก deploy จริง | `2026-12-31-r6` | ผู้ดูแล Worker |
| [operations-runbook.md](file:///f:/Projects/Google-Drive-File-Viewer/docs/operations-runbook.md) | เป้าหมาย RPO/RTO, Rollback, Secret Rotation และ Restore Drill | ตรงกับ `e29cf46` | ผู้ดูแลระบบ |
| [security-xss.cjs](file:///f:/Projects/Google-Drive-File-Viewer/tests/security-xss.cjs), [auth-restore.cjs](file:///f:/Projects/Google-Drive-File-Viewer/tests/auth-restore.cjs), [full-dag-integration.cjs](file:///f:/Projects/Google-Drive-File-Viewer/tests/full-dag-integration.cjs), [public-worker.cjs](file:///f:/Projects/Google-Drive-File-Viewer/tests/public-worker.cjs), [backend-audit-fixes.cjs](file:///f:/Projects/Google-Drive-File-Viewer/tests/backend-audit-fixes.cjs), [test_ci_drive_check.py](file:///f:/Projects/Google-Drive-File-Viewer/tests/test_ci_drive_check.py), [test_backend_etl_hardening.py](file:///f:/Projects/Google-Drive-File-Viewer/tests/test_backend_etl_hardening.py) | ชุดทดสอบอัตโนมัติระดับซอร์ส/Unit สำหรับ XSS, Auth, Account Switch, Worker, Sync และ CI | รวมการแก้ไขรอบปัจจุบัน (`318/318` Node, `17/17` Python PASS) | CI และนักพัฒนา |

### 2.3 ข้อขัดแย้งและข้อสมมติฐาน

1. การตั้งค่าบน Google Cloud Console (HTTP Referrer และ API Restrictions ของ API Key และ OAuth Authorized Origins) และ Cloudflare WAF/Rate Limiting Rules ระดับ Zone อยู่นอก Repository จึงไม่สามารถยืนยันจากซอร์สได้.
2. ไลบรารีภายนอกที่ไม่มีซอร์สใน Repository (`pdfjs-dist@4.10.38` จาก `cdn.jsdelivr.net` และ GIS `accounts.google.com/gsi/client`) อาศัยพฤติกรรมที่ระบุในเอกสารและลดระดับ Confidence ลงตามสมควร.
3. `[env.production.vars]` ใน [wrangler.toml](file:///f:/Projects/Google-Drive-File-Viewer/wrangler.toml#L16-L17) มีผลเมื่อ deploy ด้วย `--env production` เท่านั้น. โค้ด `DEFAULT_ALLOWED_ORIGINS` คง `localhost` ไว้เพื่อให้การรันในเครื่องและชุดทดสอบ `public-worker.cjs` ทำงานได้.

### 2.4 เกณฑ์การสุ่มตรวจ สิ่งที่อยู่นอกขอบเขต และ Entry Points ที่ไม่ได้ติดตาม

- ตรวจสอบซอร์สเว็บทั้งหมด, Service Worker, Cloudflare Worker, Local Dev Server, และสายงาน CI รวมถึงสคริปต์ `check_drive_alive.py`, `check_drive_names.py`, `collection_io.py`, และ `daily_drive_check_and_push.py`.
- สแกนรูปแบบ Secret, URL และ Sink แบบ Redacted บนไฟล์ที่ Tracked ทั้งหมดด้วยสคริปต์อ่านอย่างเดียวโดยไม่พิมพ์ค่าจริง (`EV-17`).
- งานนอกขอบเขตคือ Dynamic/Penetration Testing, การเปิดอ่านไฟล์ `.env`, และการตรวจคอนฟิกภายใน Google Cloud Console.
- รายการ Entry Points ที่ไม่ได้ติดตาม ได้แก่ สคริปต์ปฏิบัติการเฉพาะเครื่อง (`scripts/download/download_*.ps1`, `scripts/transfer/copy_day.ps1`, `scripts/transfer/rclone_copy_*.ps1`, `scripts/monitor/watch_*.ps1`) และโฟลเดอร์ที่ ignored (`gemini-chatbot/`, `.architect-tmp/`).

## 3. ตาราง Entry Points

| ID | Entry point | Caller | Authentication check | Ownership or tenant check | Input validation | Evidence |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| `EP-01` | Static Web App Shell และ Hash Router ([index.html](file:///f:/Projects/Google-Drive-File-Viewer/index.html), [nav-shell.js](file:///f:/Projects/Google-Drive-File-Viewer/nav-shell.js), [drive-explorer.js](file:///f:/Projects/Google-Drive-File-Viewer/drive-explorer.js)) | เบราว์เซอร์, Deep link, และ OAuth redirect | Public shell และตรวจ `gdv_silent_state` / `gdv_pkce_state` ที่สร้างด้วย CSPRNG แบบ fail-closed | Shared Origin `https://krgame00.github.io` และ PWA scope `./` (`SF-03`) | Meta CSP บีบ `cdn.jsdelivr.net` เหลือ `pdfjs-dist@4.10.38/build/` และใส่ `sandbox` บน `vidFrame` (`SF-06`) | `EV-02`, `EV-05` |
| `EP-02` | Google Drive Read/Search Client Flows ([drive-explorer.js](file:///f:/Projects/Google-Drive-File-Viewer/drive-explorer.js), [media-lightbox.js](file:///f:/Projects/Google-Drive-File-Viewer/media-lightbox.js), [collection-viewer.js](file:///f:/Projects/Google-Drive-File-Viewer/collection-viewer.js)) | ผู้ใช้สาธารณะ (API Key) หรือผู้ใช้ล็อกอิน (Bearer) | Virtual private roots บังคับ `auth.mode === "bearer"` | Google Drive ตรวจ ACL ฝั่งเซิร์ฟเวอร์ และ client `origCacheKey()` กับ `thumbStorageKey()` แยกตามบัญชีแล้ว | `safeFolderId` escape `\` และ `'`, `encodeURIComponent(id)` ครบทุกจุดหลัก, `safeHttpUrl()` กรอง URL | `EV-03`, `EV-04`, `EV-05`, `EV-07`, `EV-08` |
| `EP-03` | Drive Copy, `appDataFolder` Sync และ Backup Import ([video-player.js](file:///f:/Projects/Google-Drive-File-Viewer/video-player.js), [personal-sync.js](file:///f:/Projects/Google-Drive-File-Viewer/personal-sync.js), [collection-viewer.js](file:///f:/Projects/Google-Drive-File-Viewer/collection-viewer.js)) | ผู้ใช้ที่ล็อกอิน หรือผู้ใช้ในเบราว์เซอร์ | Bearer token สำหรับ Drive API และ Import JSON ทำงานเฉพาะในเครื่อง | `switchGoogleAccount()` เรียก `clearAccountLocalCaches()` ล้าง caches/thumbs/sync IDs/sessionStorage ครบทั้ง GIS และ PKCE | จำกัด 2 MB, `validatePersonalData`, sync lock serialization และ pull-before-push merge | `EV-03`, `EV-05`, `EV-06`, `EV-07`, `EV-09` |
| `EP-04` | Service Worker Media Stream `GET`/`HEAD /__drive_stream` ([drive-stream-sw.js](file:///f:/Projects/Google-Drive-File-Viewer/drive-stream-sw.js)) | แท็ก `<video>` ใน Scope | ตรวจ `scriptURL`, `vidCurrentId`, modal และ `tokenExpiry` ผ่าน `MessageChannel` | Head cache ผูก scope `account:<email>`, `credentials: 'omit'` | `GET`/`HEAD`, `id` regex, `redirect: 'error'`, `BigInt` range math, MIME allowlist | `EV-09`, `EV-11` |
| `EP-05` | Service Worker `message` Channel ([drive-stream-sw.js](file:///f:/Projects/Google-Drive-File-Viewer/drive-stream-sw.js)) | Window clients ใน Scope | `isTrustedMessageSource(event.source)` ตรวจ Origin และ Scope path | Head cache แยกตาม `headCacheUrl(scope, id)` | ตรวจ `requestId`, `blockHeadServe` regex, `parsePrefetchGrant`, MIME | `EV-11` |
| `EP-06` | Cloudflare Worker Public Media Proxy `GET`/`HEAD`/`OPTIONS /?id=<id>` ([cloudflare-drive-worker.mjs](file:///f:/Projects/Google-Drive-File-Viewer/cloudflare-drive-worker.mjs)) | เบราว์เซอร์, `<video>`, VLC | สาธารณะตามข้อกำหนด และ Origin allowlist `403`, ไม่รับ Token/Cookie ผู้ใช้ | ไฟล์สาธารณะเท่านั้น และ Edge Cache คีย์ `id + boundedRange` | `id` regex, `confirmationUrl` allowlist, rate limit 120/min (RAM), fan-out `<= 8`, `Allow` on `405` | `EV-12`, `EV-18` |
| `EP-07` | Cloudflare Worker OAuth Broker `POST`/`OPTIONS /auth/*` ([cloudflare-drive-worker.mjs](file:///f:/Projects/Google-Drive-File-Viewer/cloudflare-drive-worker.mjs)) | เบราว์เซอร์ (PKCE redirect flow) | บังคับ Allowed Origin (`403`), Fail closed (`503`) เมื่อขาด secrets | AAD Origin binding และ 90-day sliding `iat` check ใน `unsealSessionToken` | Exact `AUTH_PATHS.has`, 4 KiB cap, `redirectUri` allowlist, `codeVerifier` regex, 10s timeout, POST body `/auth/revoke` | `EV-12`, `EV-18` |
| `EP-08` | Cloudflare Worker Telemetry Intake `POST`/`OPTIONS /telemetry` ([cloudflare-drive-worker.mjs](file:///f:/Projects/Google-Drive-File-Viewer/cloudflare-drive-worker.mjs)) | `sendVideoTelemetry()` ใน [video-trace.js](file:///f:/Projects/Google-Drive-File-Viewer/video-trace.js) | ไม่ต้องล็อกอิน และบังคับ Allowed Origin (`403`) | `video-trace.js` แปลง `fileId` เป็น `'[redacted]'` และล้าง `title` เมื่อล็อกอิน | Exact path `=== '/telemetry'`, 8 KiB cap, `routes` allowlist/truncate, rate limit 20/min (RAM) | `EV-10`, `EV-12`, `EV-18` |
| `EP-09` | Cloudflare Worker Telemetry Admin Viewer `GET /telemetry[?format=html]` ([cloudflare-drive-worker.mjs](file:///f:/Projects/Google-Drive-File-Viewer/cloudflare-drive-worker.mjs)) | ผู้ดูแลระบบ | Fail closed (`503`) เมื่อขาด `TELEMETRY_ADMIN_TOKEN` และตรวจด้วย `timingSafeTokenEqual` จาก Header เท่านั้น | Admin Token เดียว และส่ง `Cross-Origin-Resource-Policy: same-origin` | `escapeHtml`, strict CSP `frame-ancestors 'none'`, `X-Frame-Options: DENY`, `nosniff` | `EV-12`, `EV-18` |
| `EP-10` | Local Dev Server ([start.bat](file:///f:/Projects/Google-Drive-File-Viewer/start.bat), [dev_server.js](file:///f:/Projects/Google-Drive-File-Viewer/tools/dev_server.js)) | นักพัฒนา (เฉพาะเครื่องตัวเอง) | Local server ผูก `127.0.0.1` | Denylist บล็อก dotfiles, `scripts/`, `reports/`, `gemini-chatbot/`, `*.bak` | `decodeURIComponent`, null-byte, prefix path check, `nosniff`, graceful shutdown | `EV-13`, `EV-18` |
| `EP-11` | Scheduled CI `daily-drive-check.yml` ([daily-drive-check.yml](file:///f:/Projects/Google-Drive-File-Viewer/.github/workflows/daily-drive-check.yml), [daily_drive_check_and_push.py](file:///f:/Projects/Google-Drive-File-Viewer/scripts/daily_drive_check_and_push.py)) | GitHub Actions cron และ `workflow_dispatch` | `permissions` ระดับ workflow เป็น `{}` และเปิด `contents: write` เฉพาะ job | `concurrency` ป้องกันชนกัน และ `timeout-minutes` เท่ากับ 20 | SHA-pinned Actions, list-form `subprocess.run`, exit checks ทุก git step, `quote()` + `redact_secret()` | `EV-14`, `EV-15`, `EV-16` |
| `EP-12` | Test CI `tests.yml` ([tests.yml](file:///f:/Projects/Google-Drive-File-Viewer/.github/workflows/tests.yml)) | `push` และ `pull_request` | `contents: read` | สิทธิ์อ่านอย่างเดียว | SHA-pinned Actions, รัน health, Node tests, sync, Python tests, reconcile และ PowerShell tests | `EV-14`, `EV-18` |

## 4. ดัชนีหลักฐาน (Evidence Index)

| Evidence ID | แหล่งอ้างอิง / คำสั่ง (Redacted) | สาระสำคัญที่สังเกตได้ |
| :--- | :--- | :--- |
| `EV-01` | `git rev-parse HEAD` และ `git status --short --branch` (`exit 0`) | ฐานคอมมิต `e29cf461de1f167bdc210c7bf8185d0342117a2f` บน `main` พร้อมการแก้ไข `SF-02`, `SF-03`, และ `SF-06` ใน Working Tree |
| `EV-02` | [index.html](file:///f:/Projects/Google-Drive-File-Viewer/index.html#L16-L32), [index.html](file:///f:/Projects/Google-Drive-File-Viewer/index.html#L511) | Meta CSP บีบ `script-src`, `connect-src`, และ `worker-src` เป็น `https://cdn.jsdelivr.net/npm/pdfjs-dist@4.10.38/build/` และ `<iframe id="vidFrame">` เพิ่ม `sandbox="allow-scripts allow-same-origin allow-popups allow-forms allow-presentation"` แต่ยังขาด `frame-ancestors` ระดับ HTTP Header และคง `style-src 'unsafe-inline'` |
| `EV-03` | [app-core.js](file:///f:/Projects/Google-Drive-File-Viewer/app-core.js#L182-L198), [app-core.js](file:///f:/Projects/Google-Drive-File-Viewer/app-core.js#L259-L275), [app-core.js](file:///f:/Projects/Google-Drive-File-Viewer/app-core.js#L380-L445) | พบ `OAuthClientId` และ `GoogleAPIKey` (ปกปิดค่า), อัปเดตคอมเมนต์ `accessToken` บรรทัด 198 ตรงความจริงแล้ว, เพิ่ม `thumbStorageKey()` และ `origCacheKey()` แบบ account-scoped, แยก `clearAccountLocalCaches()` ใช้ร่วมกันระหว่าง sign-out และ account switch และส่งต่อไปยัง `GDVVideoApi`, `GDVExplorerApi`, `GDVLightboxApi` |
| `EV-04` | [app-state.js](file:///f:/Projects/Google-Drive-File-Viewer/app-state.js#L41-L61) | `MEDIA_CACHE = "gdv-media-v1"` เก็บ Response ด้วยคีย์จาก `origCacheKey()` ที่ผูก account scope แล้ว (`/gdv/orig/public/...`, `/gdv/orig/auth/...`, `/gdv/orig/acct/<email>/...`) |
| `EV-05` | [drive-explorer.js](file:///f:/Projects/Google-Drive-File-Viewer/drive-explorer.js#L71-L79), [L140-L152](file:///f:/Projects/Google-Drive-File-Viewer/drive-explorer.js#L140-L152), [L722-L756](file:///f:/Projects/Google-Drive-File-Viewer/drive-explorer.js#L722-L756), [L868-L885](file:///f:/Projects/Google-Drive-File-Viewer/drive-explorer.js#L868-L885), [L1450-L1470](file:///f:/Projects/Google-Drive-File-Viewer/drive-explorer.js#L1450-L1470), [L1946-L1965](file:///f:/Projects/Google-Drive-File-Viewer/drive-explorer.js#L1946-L1965) | `buildSilentAuthUrl()` ถอด `Math.random()` และคืน `null` เมื่อไม่มี CSPRNG, `switchGoogleAccount()` เรียก `clearAccountLocalCaches()` และ `invalidateFolderCache()` ทั้ง GIS fallback และ Worker PKCE ก่อนสลับบัญชี, และจุดอ่าน/เขียน thumbnail ทั้ง 3 จุดใช้ `thumbKey()` แบบ account-scoped |
| `EV-06` | [personal-sync.js](file:///f:/Projects/Google-Drive-File-Viewer/personal-sync.js#L31-L34), [L480-L485](file:///f:/Projects/Google-Drive-File-Viewer/personal-sync.js#L480-L485), [library-drawer.js](file:///f:/Projects/Google-Drive-File-Viewer/library-drawer.js#L20-L24), [L235-L275](file:///f:/Projects/Google-Drive-File-Viewer/library-drawer.js#L235-L275) | `validatePersonalData`, จำกัด 2 MB, timeout 15s, shared lock serialization, pull-before-push merge และใช้ `thumbStorageKey()` แทน `gdv_thumb_` คงที่ |
| `EV-07` | [collection-viewer.js](file:///f:/Projects/Google-Drive-File-Viewer/collection-viewer.js#L395), [L425](file:///f:/Projects/Google-Drive-File-Viewer/collection-viewer.js#L425), [L454](file:///f:/Projects/Google-Drive-File-Viewer/collection-viewer.js#L454), [L697-L700](file:///f:/Projects/Google-Drive-File-Viewer/collection-viewer.js#L697-L700), [L1078](file:///f:/Projects/Google-Drive-File-Viewer/collection-viewer.js#L1078) | `recoEsc(c.label)` ครบ 3 จุด, `safeHttpUrl()` กรอง URL ทั้ง 4 แหล่ง, และ `safeFolderId` escape `\` และ `'` แล้ว |
| `EV-08` | [media-lightbox.js](file:///f:/Projects/Google-Drive-File-Viewer/media-lightbox.js#L293-L299), [L433-L435](file:///f:/Projects/Google-Drive-File-Viewer/media-lightbox.js#L433-L435), [video-library.js](file:///f:/Projects/Google-Drive-File-Viewer/video-library.js#L86-L95), [video-preview-layout.js](file:///f:/Projects/Google-Drive-File-Viewer/video-preview-layout.js#L160-L165) | `encodeURIComponent(id)` ครบทุกจุด และ `media-lightbox.js`, `video-library.js`, `video-preview-layout.js` ใช้ `thumbStorageKey()` ครบทุกจุดแล้ว แต่ `pdfjs-dist@4.10.38` ยังโหลดจาก jsDelivr CDN โดยไม่มี SRI หรือ local checksum |
| `EV-09` | [video-player.js](file:///f:/Projects/Google-Drive-File-Viewer/video-player.js#L629), [L773](file:///f:/Projects/Google-Drive-File-Viewer/video-player.js#L773) | `vidOpenTab.href` ใช้ `encodeURIComponent(id)` และ SW handshake ตรวจ `scriptURL`, modal และ expiry |
| `EV-10` | [video-trace.js](file:///f:/Projects/Google-Drive-File-Viewer/video-trace.js#L107-L108) | `sendVideoTelemetry()` แปลง `fileId` เป็น `'[redacted]'` และล้าง `title` เมื่อผู้ใช้ล็อกอิน |
| `EV-11` | [drive-stream-sw.js](file:///f:/Projects/Google-Drive-File-Viewer/drive-stream-sw.js) และ [stream-protocol.js](file:///f:/Projects/Google-Drive-File-Viewer/stream-protocol.js) | `isTrustedMessageSource`, `redirect: 'error'`, `credentials: 'omit'`, `BigInt` range math, `aheadByFile` Map และ head cache scoped ตามบัญชี |
| `EV-12` | [cloudflare-drive-worker.mjs](file:///f:/Projects/Google-Drive-File-Viewer/cloudflare-drive-worker.mjs), [wrangler.toml](file:///f:/Projects/Google-Drive-File-Viewer/wrangler.toml#L1-L17) | Exact `AUTH_PATHS.has` / `=== '/telemetry'`, AAD Origin binding, 90d sliding `iat`, 10s OAuth timeout, POST body `/auth/revoke`, `Allow` on `405`, `X-Request-Id`, 120/min media rate limit (RAM), `continuous=1` fan-out `<= 8`, และเพิ่ม `[env.production.vars] ALLOWED_ORIGINS = "https://krgame00.github.io"` ใน `wrangler.toml` |
| `EV-13` | [start.bat](file:///f:/Projects/Google-Drive-File-Viewer/start.bat#L11-L48), [dev_server.js](file:///f:/Projects/Google-Drive-File-Viewer/tools/dev_server.js#L32-L150) | `start.bat` เลือก `dev_server.js` ก่อนและ Python fallback ระบุ `--bind 127.0.0.1`. `dev_server.js` บล็อก dotfiles, `scripts/`, `reports/`, `gemini-chatbot/`, `*.bak` พร้อม `nosniff` |
| `EV-14` | [daily-drive-check.yml](file:///f:/Projects/Google-Drive-File-Viewer/.github/workflows/daily-drive-check.yml), [tests.yml](file:///f:/Projects/Google-Drive-File-Viewer/.github/workflows/tests.yml) | SHA-pinned Actions ทั้งคู่ และ `daily-drive-check.yml` มี `permissions` ระดับ workflow เป็น `{}`, `contents: write` เฉพาะ job, `concurrency` และ `timeout-minutes` 20 |
| `EV-15` | [daily_drive_check_and_push.py](file:///f:/Projects/Google-Drive-File-Viewer/scripts/daily_drive_check_and_push.py#L85-L157) | List-form `subprocess.run`, exit `1` เมื่อไม่พบ `node`, ตรวจ returncode ครบทั้ง `git add`, `git commit`, `git pull --rebase`, และ `git push` |
| `EV-16` | [check_drive_alive.py](file:///f:/Projects/Google-Drive-File-Viewer/scripts/checks/check_drive_alive.py#L14-L86), [check_drive_names.py](file:///f:/Projects/Google-Drive-File-Viewer/scripts/checks/check_drive_names.py), [collection_io.py](file:///f:/Projects/Google-Drive-File-Viewer/scripts/shared/collection_io.py) | ถอด `requests` ใช้ stdlib `urllib`, `quote()` ID/key, `redact_secret()`, ตัด `owners(displayName)` กับ `"raw"` และเขียนแบบ atomic |
| `EV-17` | Redacted scan บน `git ls-files` (`exit 0`), [.gitignore](file:///f:/Projects/Google-Drive-File-Viewer/.gitignore#L1-L30), [package.json](file:///f:/Projects/Google-Drive-File-Viewer/package.json), [requirements.txt](file:///f:/Projects/Google-Drive-File-Viewer/requirements.txt), [wrangler.toml](file:///f:/Projects/Google-Drive-File-Viewer/wrangler.toml) | พบ pattern เฉพาะ `app-core.js:182` (`google_oauth_client_id`) และ `app-core.js:184` (`google_api_key`). ไม่พบ `GOCSPX-`, Private key, `.env` ใน git history, หรือ `eval`/`new Function`. `.gitignore` ครอบคลุม `.env` และ `.env.*` แล้ว |
| `EV-18` | ผลชุดทดสอบล่าสุดหลังแก้ไข (`exit 0`) | `health_check.js` PASS, `node --test` `318/318` PASS (รวม `F-13` account switch GIS+PKCE, `SF-02` thumb scope, `SF-03` fail-closed CSPRNG และ `SF-06` CSP/sandbox), Python `17/17` PASS, `reconcile_reports.py` PASS, `project-settings.ps1` PASS |

## 5. บัญชีหลักฐานเดี่ยว (Single Evidence Ledger)

เคสทั้งหมดเป็นการตรวจทานซอร์สโค้ดแบบ Static บนฐานคอมมิต `e29cf46` ร่วมกับการแก้ไขใน Working Tree.

| Case ID | Topic IDs | Requirement | Method and fixture | Expected | Actual | Status and reason | Evidence IDs |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| `SEC-01` | `SCR01` | `EP-01` เปิดเผยเฉพาะ shell สาธารณะและตรวจ nonce บน OAuth callback | Static trace `drive-explorer.js` | ตรวจ `gdv_silent_state` / `gdv_pkce_state` ก่อนรับ token | ตรวจ state ครบและล้าง URL ด้วย `replaceState` | Pass | `EV-05` |
| `SEC-02` | `SCR01` | `EP-02` เส้นทางเสมือนส่วนตัวบังคับ Bearer Auth | Static trace `drive-explorer.js` | Virtual private roots ต้องใช้ `bearer` | บังคับ `auth.mode === "bearer"` | Pass | `EV-05` |
| `SEC-03` | `SCR01` | `EP-04`/`EP-05` SW stream และ message ตรวจแหล่งที่มา | Static trace `drive-stream-sw.js` | ตรวจ `scriptURL`, modal, expiry และ scope | ครบทั้ง `isTrustedMessageSource` และ `MessageChannel` | Pass | `EV-09`, `EV-11` |
| `SEC-04` | `SCR01` | `EP-07`/`EP-08` Worker route matching แบบ exact pathname | Static trace `cloudflare-drive-worker.mjs` | ใช้ exact allowlist ไม่มี query bypass | ใช้ `AUTH_PATHS.has(url.pathname)` และ `url.pathname === '/telemetry'` | Pass | `EV-12`, `EV-18` |
| `SEC-05` | `SCR01` | `EP-09` Admin Telemetry viewer fail-closed | Static trace `cloudflare-drive-worker.mjs` | ขาด token คืน `503`, ผิดคืน `401` | ใช้ `timingSafeTokenEqual` จาก Header เท่านั้น | Pass | `EV-12`, `EV-18` |
| `SEC-06` | `SCR01` | `EP-11` CI Daily Drive Check สิทธิ์น้อยสุดและตรวจผล git | Static trace `daily-drive-check.yml` และ `daily_drive_check_and_push.py` | `contents: write` เฉพาะ job และ fail เมื่อ git/node ล้ม | ครบทุกเงื่อนไข พร้อม `concurrency` และ `timeout-minutes` 20 | Pass | `EV-14`, `EV-15`, `EV-18` |
| `SEC-07` | `SCR02` | `EP-03` Drive `appDataFolder` sync และ backup import | Static trace `personal-sync.js` | ตรวจ allowlist, ขนาด 2 MB, lock และ merge | `validatePersonalData` + lock + pull-before-push ครบ | Pass | `EV-06`, `EV-18` |
| `SEC-08` | `SCR02` | `EP-02`/`EP-03` การสลับบัญชีและออกจากระบบล้างสถานะบัญชีเดิมครบ | Static trace `drive-explorer.js` และ `app-core.js` + `F-13` | ล้าง cache, thumbs, sync/tag IDs, session และประวัติส่วนตัวเมื่อสลับ/ออก | `clearAccountLocalCaches()` ล้าง caches, thumbs, folder cache, sync/tag IDs และ sessionStorage ครบทั้ง sign-out และ `switchGoogleAccount()` (GIS + PKCE) แต่ยังคงประวัติ local-first ใน `localStorage` (`gdv_favorites`, `gdv_watched`, `gdv_continue`, `gdv_watch_later`, `gdv_tags_v1`) | Fail (`SF-02`) | `EV-03`, `EV-05`, `EV-18` |
| `SEC-09` | `SCR03` | `EP-01`/`EP-07` Origin isolation และขอบเขต Allowlist ของ Worker | Static trace `manifest.webmanifest`, `wrangler.toml`, `cloudflare-drive-worker.mjs` | แยก Origin จากแอปอื่นและจำกัด dev origins ในโปรดักชัน | เพิ่ม `[env.production.vars] ALLOWED_ORIGINS = "https://krgame00.github.io"` แล้ว แต่เว็บยังอยู่บน subpath ร่วมของ `https://krgame00.github.io` | Fail (`SF-03`) | `EV-12`, `EV-17` |
| `SEC-10` | `SCR03` | `EP-02`/`EP-04` แคชฝั่ง Client แยกตามบัญชีผู้ใช้ | Static trace `app-core.js` และผู้ใช้งาน `gdv_thumb_*` ทั้ง 6 ไฟล์ + `F-13` | คีย์แคชทุกตัวผูกกับ account scope | `video-cache.js`, `drive-stream-sw.js`, `origCacheKey()` และ `thumbStorageKey()` ในทุกไฟล์แยกตาม `public` / `auth` / `acct/<email>` ครบแล้ว | Pass | `EV-03`, `EV-04`, `EV-05`, `EV-06`, `EV-08`, `EV-11`, `EV-18` |
| `SEC-11` | `SCR04` | `EP-06` Worker SSRF guard ใน `confirmationUrl` | Static trace `cloudflare-drive-worker.mjs` | จำกัดเฉพาะ HTTPS โดเมน Google | ตรวจ protocol, host, pathname และ `id` ตรงต้นทาง | Pass | `EV-12` |
| `SEC-12` | `SCR04` | `EP-01`/`EP-02` การป้องกัน XSS, Safe URL, Encoding, CSP, SRI และ iframe sandbox | Static trace `index.html:16,511` และ `media-lightbox.js:433-435` + `security-xss.cjs` | มี SRI/self-host, CSP เข้มงวดพร้อม `frame-ancestors`, และ sandbox iframe | บีบ Meta CSP เป็น `pdfjs-dist@4.10.38/build/` และใส่ `sandbox` บน `vidFrame` แล้ว แต่ยังโหลด `pdfjs-dist@4.10.38` จาก jsDelivr ไม่มี SRI, ขาด `frame-ancestors` ระดับ HTTP Header และเปิด `style-src 'unsafe-inline'` | Fail (`SF-06`) | `EV-02`, `EV-05`, `EV-07`, `EV-08`, `EV-09`, `EV-18` |
| `SEC-13` | `SCR04` | `EP-09` Telemetry Admin HTML ป้องกัน XSS และ Clickjacking | Static trace `cloudflare-drive-worker.mjs` | `escapeHtml`, strict CSP, `X-Frame-Options: DENY` | ครบทุก header และ escape ทุกคอลัมน์ | Pass | `EV-12` |
| `SEC-14` | `SCR04` | `EP-11` สคริปต์ CI หลีกเลี่ยง Shell Injection และ sink อันตราย | Redacted scan บน `scripts/` และ `tools/` | ไม่มี `shell=True`, `eval`, `new Function` | ใช้ list-form `subprocess.run` และไม่พบ sink อันตราย | Pass | `EV-15`, `EV-17` |
| `SEC-15` | `SCR05` | `EP-02`/Repo ไม่มี live API key ฝังโดยไม่ยืนยัน restriction และ `.gitignore` ครอบคลุม `.env` | Redacted scan บน `git ls-files` และตรวจ `.gitignore` | `.gitignore` กัน `.env` และไม่มี unverified embedded key | `.gitignore` กัน `.env`/`.env.*` แล้ว และไม่พบ `.env` ใน git history แต่ `DEFAULT_APIKEY` ยังฝังอยู่ที่ `app-core.js:184` โดยไม่มีบันทึก Referrer/API Restriction ในรีโป | Fail (`SF-04`) | `EV-03`, `EV-17` |
| `SEC-16` | `SCR05`/`SCR08` | `EP-11` CI scripts quote URL, redact keys และไม่เก็บ owner PII | Static trace `check_drive_alive.py` และ `check_drive_names.py` | URL-quote, redaction และไม่บันทึก raw/owners | ใช้ `collection_io.py` ครบทั้ง `quote()`, `redact_secret()`, atomic write และตัด `owners(displayName)` | Pass | `EV-16`, `EV-18` |
| `SEC-17` | `SCR06` | `EP-01`/`EP-07` Lifecycle ของ Session Token, Expiration, Binding และ OAuth Flow | Static trace `cloudflare-drive-worker.mjs`, `drive-explorer.js:140-152,190` + `auth-restore.cjs` | ตรวจ `iat`, AAD, ใช้ CSPRNG และลดการเก็บ token ใน Web Storage | Worker ตรวจ 90d sliding `iat`, ผูก AAD Origin, revoke ผ่าน POST body และ `buildSilentAuthUrl()` fail-closed เมื่อขาด CSPRNG แล้ว แต่ client ยังเก็บ `gdv_token_*` ใน `sessionStorage` และ `gdv_auth_session` ใน `localStorage` | Fail (`SF-03`) | `EV-03`, `EV-05`, `EV-12`, `EV-18` |
| `SEC-18` | `SCR06` | `EP-07` Worker `/auth/exchange` ตรวจ `redirectUri` Allowlist | Static trace `cloudflare-drive-worker.mjs` | ปฏิเสธ `redirectUri` นอก Allowlist | `isRedirectUriAllowed` บังคับ allowlist หรือ `postmessage` | Pass | `EV-12`, `EV-18` |
| `SEC-19` | `SCR07` | Webhooks และ Payment Callbacks | ตรวจ Entry point inventory | ตรวจลายเซ็นและ idempotency | ไม่มีระบบชำระเงินหรือ Webhook ในโปรเจกต์ | N/A | `EV-01`, `EV-12` |
| `SEC-20` | `SCR08` | `EP-06` Worker Edge Cache แยกเฉพาะไฟล์สาธารณะ | Static trace `cloudflare-drive-worker.mjs` | ไม่ cache/forward credential | ใช้คีย์ `id + boundedRange` ไม่มี auth header | Pass | `EV-12` |
| `SEC-21` | `SCR08` | `EP-08` Telemetry ไม่ส่งหรือบันทึกข้อมูลไฟล์ส่วนตัว | Static trace `video-trace.js:107-108` และ Worker `[GDV-REQ]` | ปกปิด `fileId` และ `title` เมื่อล็อกอิน | แปลง `fileId` เป็น `'[redacted]'` และล้าง `title` เมื่อ `signedIn` เป็นจริง | Pass | `EV-10`, `EV-12`, `EV-18` |
| `SEC-22` | `SCR09` | `EP-06`/`EP-07`/`EP-08` Rate Limit ข้าม Isolate, Body Cap และ Fan-Out | Static trace `cloudflare-drive-worker.mjs` | จำกัดความถี่ข้าม PoP, cap body และ upstream fan-out | Body cap (4/8 KiB), 10s OAuth timeout, media rate limit 120/min และ fan-out `<= 8` ทำครบแล้ว แต่ rate limit ทั้งหมดยังเก็บใน isolate RAM ไม่แชร์ข้าม Edge PoP | Fail (`SF-05`) | `EV-12`, `EV-18` |
| `SEC-23` | `SCR10` | เทียบ Dependency เวอร์ชันจริงกับ Dated Advisory Report | ไม่มีรายงาน Advisory และไม่มีคำอนุมัติ query registry | ระบุ CVE, affected range, fixed version และ reachability | ไม่มีรายงาน Advisory แนบมาและไม่ได้รับอนุมัติให้สแกน Registry ออนไลน์สำหรับ `pdfjs-dist@4.10.38` และ GIS script | Blocked (ขาด Advisory report และคำอนุมัติ) | `EV-08`, `EV-17` |
| `SEC-24` | `SCR10` | Manifest และ Lockfile/Checksum ของ Runtime Dependency | ตรวจไฟล์รากโปรเจกต์ | มี manifest, lockfile หรือ SRI checksum คุมไฟล์ภายนอก | มี `package.json`, `requirements.txt` และ `wrangler.toml` แล้ว และถอด `requests` แล้ว แต่ยังไม่มี lockfile หรือ SHA-256/SRI คุม `pdfjs-dist@4.10.38` จาก CDN | Fail (`SF-07`) | `EV-08`, `EV-17` |
| `SEC-25` | `SCR11` | `EP-03` นำเข้าข้อมูลสำรอง JSON จำกัดขนาดและตรวจ schema | Static trace `personal-sync.js` | ปฏิเสธไฟล์เกิน 2 MB และ schema ผิด | จำกัด 2 MB และผ่าน `validatePersonalData` | Pass | `EV-06` |
| `SEC-26` | `SCR11` | `EP-10` Local Dev Server ผูก `127.0.0.1` และบล็อกไฟล์ลับ | Static trace `start.bat` และ `tools/dev_server.js` | ผูกเฉพาะ `127.0.0.1` พร้อม denylist | ใช้ `dev_server.js` เป็นหลัก, Python fallback ผูก `127.0.0.1`, บล็อก dotfiles/`scripts/`/`reports/`/`gemini-chatbot/`/`*.bak` | Pass | `EV-13`, `EV-18` |

### 5.1 สรุปจำนวนสถานะและ Execution Coverage

| สถานะ | จำนวนเคส | รายการ Case IDs |
| :--- | :---: | :--- |
| Pass | 17 | `SEC-01`, `SEC-02`, `SEC-03`, `SEC-04`, `SEC-05`, `SEC-06`, `SEC-07`, `SEC-10`, `SEC-11`, `SEC-13`, `SEC-14`, `SEC-16`, `SEC-18`, `SEC-20`, `SEC-21`, `SEC-25`, `SEC-26` |
| Fail | 7 | `SEC-08`, `SEC-09`, `SEC-12`, `SEC-15`, `SEC-17`, `SEC-22`, `SEC-24` |
| Blocked | 1 | `SEC-23` |
| Not tested | 0 | ไม่มี |
| N/A | 1 | `SEC-19` |
| **รวม (Unique Case IDs)** | **26** | นับแต่ละ Case ID เพียงครั้งเดียว |

Execution Coverage คือ `(17 + 7) / (17 + 7 + 1 + 0) = 24 / 25 = 96.0%`.

## 6. ข้อค้นพบที่ยังเปิดอยู่และที่ปิดแล้ว

### 6.1 ข้อค้นพบที่ยังเปิดอยู่ (6 รายการ, `P0` 0, `P1` 0, `P2` 3, `P3` 3)

#### `SF-04` (`P2`) `DEFAULT_APIKEY` ฝังในซอร์สฝั่ง Client สาธารณะโดยไม่มีหลักฐาน Restriction ในรีโป
- **เคสที่เกี่ยวข้อง** `SCR05` | `SEC-15`.
- **Journey และข้อมูลที่กระทบ** Google Drive API ในโหมดสาธารณะ.
- **ผลกระทบ** เสี่ยงถูกนำไปใช้เผาโควตาหากไม่ได้จำกัด HTTP Referrer และ API Restriction บน Google Cloud Console.
- **หลักฐาน** [app-core.js](file:///f:/Projects/Google-Drive-File-Viewer/app-core.js#L184) (`EV-03`, `EV-17`).
- **Confidence** High สำหรับการฝังค่า และ Medium สำหรับผลกระทบจริงเพราะการตั้งค่า Cloud Console อยู่นอกรีโป.
- **วิธีแก้ที่เล็กที่สุด** เจ้าของโปรเจกต์ตรวจสอบและบันทึกวันที่ตั้ง HTTP Referrer + API Restriction (เฉพาะ Google Drive API) หรือ rotate คีย์ตาม [operations-runbook.md](file:///f:/Projects/Google-Drive-File-Viewer/docs/operations-runbook.md).
- **Retest ที่วัดผลได้** มีบันทึกยืนยันวันที่ตรวจสอบ Restriction และผลการทดสอบปฏิเสธ referrer นอก allowlist.

#### `SF-03` (`P2`) Shared Origin บน GitHub Pages และ Web Storage Token
- **เคสที่เกี่ยวข้อง** `SCR03`, `SCR06` | `SEC-09`, `SEC-17`.
- **Journey และข้อมูลที่กระทบ** OAuth `access_token` ใน `sessionStorage` (`gdv_token_*`) และ sealed `sessionToken` ใน `localStorage` (`gdv_auth_session`).
- **ผลกระทบ** หาก repo อื่นบน `krgame00.github.io` มี XSS จะเข้าถึง Web Storage ร่วมกันได้.
- **หลักฐาน** [drive-explorer.js](file:///f:/Projects/Google-Drive-File-Viewer/drive-explorer.js#L140-L152), [L190](file:///f:/Projects/Google-Drive-File-Viewer/drive-explorer.js#L190), [wrangler.toml](file:///f:/Projects/Google-Drive-File-Viewer/wrangler.toml#L16-L17) (`EV-03`, `EV-05`, `EV-12`, `EV-17`). แก้ฝั่งโค้ดครบแล้วทั้งการถอด `Math.random()` fallback, การแก้คอมเมนต์ค้างใน `app-core.js:198`, และการเพิ่ม `[env.production.vars] ALLOWED_ORIGINS`.
- **Confidence** High สำหรับซอร์ส และ Medium สำหรับความเสี่ยงข้าม repo ขึ้นกับรายการ repo ที่เปิด Pages บนบัญชีเดียวกัน.
- **วิธีแก้ที่เล็กที่สุด** ย้ายเว็บไปยัง Custom Domain หรือ Cloudflare Pages origin แยก และ deploy Worker ด้วย `npx wrangler deploy --env production`.
- **Retest ที่วัดผลได้** Origin ใหม่แยกออกจาก `krgame00.github.io` และ Worker โปรดักชันปฏิเสธ `http://localhost:8000`.

#### `SF-06` (`P2`) ช่องว่าง Defense-in-Depth ที่เหลือ (`pdfjs-dist` SRI และ HTTP Header `frame-ancestors`)
- **เคสที่เกี่ยวข้อง** `SCR04` | `SEC-12`.
- **Journey และข้อมูลที่กระทบ** การเปิด PDF และ Clickjacking protection ของหน้าเว็บ.
- **ผลกระทบ** ขาด Integrity Verification หาก CDN ถูกแก้ไข และ GitHub Pages ไม่สามารถส่ง `frame-ancestors` ระดับ HTTP header.
- **หลักฐาน** [index.html](file:///f:/Projects/Google-Drive-File-Viewer/index.html#L16), [L511](file:///f:/Projects/Google-Drive-File-Viewer/index.html#L511), [media-lightbox.js](file:///f:/Projects/Google-Drive-File-Viewer/media-lightbox.js#L433-L435) (`EV-02`, `EV-08`, `EV-18`). แก้ฝั่งโค้ดแล้วโดยบีบ CSP เหลือ `pdfjs-dist@4.10.38/build/` และใส่ `sandbox` บน `<iframe id="vidFrame">`.
- **Confidence** High.
- **วิธีแก้ที่เล็กที่สุด** self-host `pdfjs-dist@4.10.38` เพื่อตัด `cdn.jsdelivr.net` ออกจาก CSP และย้ายโฮสต์ที่ตั้ง HTTP header `frame-ancestors 'none'` ได้.
- **Retest ที่วัดผลได้** `index.html` ไม่มี `cdn.jsdelivr.net` ใน `script-src`/`worker-src` และ response header แสดง `frame-ancestors`.

#### `SF-02` (`P3`) ตัวเลือกล้างประวัติส่วนตัวใน `localStorage` สำหรับเครื่องสาธารณะ
- **เคสที่เกี่ยวข้อง** `SCR02` | `SEC-08` (`SEC-10` เปลี่ยนเป็น `Pass` แล้ว).
- **Journey และข้อมูลที่กระทบ** ประวัติ local-first ใน `localStorage` (`gdv_favorites`, `gdv_watched`, `gdv_continue`, `gdv_watch_later`, `gdv_tags_v1`) เมื่อผู้ใช้กดออกจากระบบบนเครื่องที่ใช้ร่วมกัน.
- **ผลกระทบ** ผู้ใช้ถัดไปบนอุปกรณ์เดิมยังเห็นรายชื่อที่บันทึกในเครื่อง แม้แคชสื่อ, ภาพย่อ, sync/tag IDs, และ token จะถูกล้างหมดแล้ว.
- **หลักฐาน** [app-core.js](file:///f:/Projects/Google-Drive-File-Viewer/app-core.js#L259-L275), [L380-L445](file:///f:/Projects/Google-Drive-File-Viewer/app-core.js#L380-L445), [drive-explorer.js](file:///f:/Projects/Google-Drive-File-Viewer/drive-explorer.js#L722-L756) (`EV-03`, `EV-05`, `EV-18`).
- **Confidence** High.
- **วิธีแก้ที่เล็กที่สุด** เพิ่มตัวเลือก "ล้างข้อมูลส่วนตัวในเครื่องนี้ด้วย" เมื่อผู้ใช้กดออกจากระบบเพื่อคงประสบการณ์ local-first บนเครื่องส่วนตัว.
- **Retest ที่วัดผลได้** กดออกพร้อมเลือกตัวเลือกล้างข้อมูลแล้วคีย์ `gdv_favorites`, `gdv_watched`, `gdv_continue`, `gdv_watch_later`, และ `gdv_tags_v1` ถูกลบทั้งหมด.

#### `SF-05` (`P3`) Rate Limit ใน Worker ยังเก็บเฉพาะ Isolate RAM ไม่แชร์ข้าม Edge PoP
- **เคสที่เกี่ยวข้อง** `SCR09` | `SEC-22`.
- **Journey และข้อมูลที่กระทบ** Worker endpoints `/auth/*`, `/telemetry`, และ `/?id=...`.
- **ผลกระทบ** การยิงกระจายหลาย PoP หรือช่วง cold start อาจหลุดผ่าน limit ราย isolate ได้.
- **หลักฐาน** [cloudflare-drive-worker.mjs](file:///f:/Projects/Google-Drive-File-Viewer/cloudflare-drive-worker.mjs#L140-L170), [L688-L706](file:///f:/Projects/Google-Drive-File-Viewer/cloudflare-drive-worker.mjs#L688-L706) (`EV-12`).
- **Confidence** High สำหรับซอร์ส และไม่ทราบว่าตั้ง WAF Rate Limiting บน Cloudflare Dashboard แล้วหรือไม่.
- **วิธีแก้ที่เล็กที่สุด** เปิดใช้ Cloudflare Rate Limiting Rules ระดับ Zone สำหรับ `/auth/*` และ `/?id=...`.
- **Retest ที่วัดผลได้** มีบันทึกกฎ Rate Limiting บน Cloudflare Dashboard และทดสอบยืนยันพฤติกรรม.

#### `SF-07` (`P3`) ขาด Lockfile หรือ SHA-256 Checksum คุมไฟล์ `pdfjs-dist@4.10.38` จาก CDN
- **เคสที่เกี่ยวข้อง** `SCR10` | `SEC-23`, `SEC-24`.
- **Journey และข้อมูลที่กระทบ** Supply-chain verification ของตัวดู PDF.
- **ผลกระทบ** ตรวจสอบความสมบูรณ์และ CVE ของไฟล์ CDN แบบอัตโนมัติซ้ำไม่ได้จนกว่าจะจัดทำ lockfile หรือ self-host checksum.
- **หลักฐาน** [package.json](file:///f:/Projects/Google-Drive-File-Viewer/package.json), [media-lightbox.js](file:///f:/Projects/Google-Drive-File-Viewer/media-lightbox.js#L433-L435) (`EV-08`, `EV-17`).
- **Confidence** High.
- **วิธีแก้ที่เล็กที่สุด** บันทึก SHA-256 checksum ของ `pdf.mjs` และ `pdf.worker.mjs` เมื่อ self-host และเก็บ dated advisory scan report เมื่อได้รับอนุมัติ.
- **Retest ที่วัดผลได้** มีไฟล์ checksum/lockfile และปลดล็อกเคส `SEC-23`.

### 6.2 ข้อค้นพบที่ปิดสมบูรณ์แล้ว (2 รายการ)

- **`SF-01` (Closed ที่ `c431896`, `e29cf46`)** [start.bat](file:///f:/Projects/Google-Drive-File-Viewer/start.bat) ผูก `127.0.0.1` ทั้ง Node และ Python fallback และ [dev_server.js](file:///f:/Projects/Google-Drive-File-Viewer/tools/dev_server.js) มี denylist, `nosniff`, และ graceful shutdown (`EV-13`, `EV-18`).
- **`SF-08` (Closed ที่ `c431896`, `e29cf46`)** [daily-drive-check.yml](file:///f:/Projects/Google-Drive-File-Viewer/.github/workflows/daily-drive-check.yml) จำกัด `permissions`, เพิ่ม `concurrency` และ `timeout-minutes` 20. [daily_drive_check_and_push.py](file:///f:/Projects/Google-Drive-File-Viewer/scripts/daily_drive_check_and_push.py), [check_drive_alive.py](file:///f:/Projects/Google-Drive-File-Viewer/scripts/checks/check_drive_alive.py) และ [check_drive_names.py](file:///f:/Projects/Google-Drive-File-Viewer/scripts/checks/check_drive_names.py) ใช้ `quote()`, `redact_secret()`, exit checks และ atomic writes (`EV-14`, `EV-15`, `EV-16`, `EV-18`).

## 7. ตารางลำดับความสำคัญในการแก้ไข (สำหรับ 6 รายการที่ยังเปิดอยู่)

| Priority | Finding ID | ระดับ | Responsible Role | Effort Rationale | Change Risk | Rollback Strategy |
| ---: | :--- | :---: | :--- | :--- | :--- | :--- |
| 1 | `SF-04` | `P2` | Owner / Ops | เล็ก (ตั้งและบันทึก Restriction บน Cloud Console) | ต่ำ | คง key เก่าแบบ restricted ชั่วคราวระหว่างสลับ |
| 2 | `SF-03` | `P2` | Ops / Frontend Dev | ปานกลาง (deploy `--env production` และแยกโฮสต์ origin) | ต่ำถึงปานกลาง (ตรวจ OAuth redirect URI) | `npx wrangler rollback` / `git revert` |
| 3 | `SF-06` | `P2` | Frontend Dev | ปานกลาง (self-host `pdfjs-dist@4.10.38` และปรับ CSP) | ปานกลาง (ตรวจการเปิด PDF หลังย้าย) | `git revert` |
| 4 | `SF-05` | `P3` | Ops | เล็ก (เปิด Rate Limiting rule ระดับ Zone บน Dashboard) | ต่ำ | ปิด/ปรับ rule บน Dashboard |
| 5 | `SF-07` | `P3` | Maintainer | เล็ก (บันทึก SHA-256 checksum และ advisory report) | ต่ำ | `git revert` |
| 6 | `SF-02` | `P3` | Frontend Dev | เล็ก (เพิ่มตัวเลือกล้างข้อมูลส่วนตัวในเครื่องตอน sign-out) | ต่ำ | `git revert` |

## 8. ข้อเสนอแนะเชิงออกแบบและตัวเลือกเสริม (แยกจากข้อค้นพบ)

- **แยก Origin การโฮสต์** ย้ายจาก subpath บน `https://krgame00.github.io` ไปยัง Custom Domain เฉพาะของแอป (เช่น Cloudflare Pages) เพื่อตัดการแชร์ Web Storage กับ repo อื่นและส่ง HTTP Security Headers (`Content-Security-Policy` พร้อม `frame-ancestors 'none'`, `X-Frame-Options: DENY`, `Referrer-Policy: no-referrer`) ที่ระดับ HTTP Response ได้จริง.
- **ทบทวน `copyVideoToMyDrive`** ตรวจความสอดคล้องของสิทธิ์ OAuth scope หากผู้ใช้กดคัดลอกไฟล์เข้า My Drive ควรขอ incremental scope `drive.file` เฉพาะเมื่อจำเป็น.
- **ขยายขอบเขตสคริปต์ Local Operator** ตรวจทานสคริปต์ `scripts/download/*.ps1`, `scripts/transfer/*.ps1` และ `scripts/monitor/*.ps1` แยกในรอบถัดไป.

## 9. ข้อจำกัดและขั้นตอนตรวจสอบถัดไป

- รายงานนี้เป็น Static Source Review บนฐานคอมมิต `e29cf46` ร่วมกับการแก้ไขใน Working Tree เท่านั้น ไม่ทดแทน Dynamic/Penetration Test และไม่ครอบคลุมการตั้งค่าภายใน Google Cloud Console หรือ Cloudflare Dashboard WAF.
- **ขั้นตอนถัดไป**
  1. เจ้าของโปรเจกต์บันทึกวันที่ตรวจสอบ Referrer/API Restriction ของ `DEFAULT_APIKEY` (`SF-04`) และพิจารณา deploy Worker ด้วย `npx wrangler deploy --env production` (`SF-03`).
  2. แนบรายงาน Advisory ที่มีวันที่ หรืออนุมัติการตรวจ registry สำหรับ `pdfjs-dist@4.10.38` เพื่อปิด `SEC-23` และ `SF-07`.
  3. พิจารณา self-host `pdfjs-dist@4.10.38` หากต้องการเปิด SRI และตัด `cdn.jsdelivr.net` ออกจาก CSP (`SF-06`).
