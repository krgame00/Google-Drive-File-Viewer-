# คู่มือปฏิบัติการและการกู้คืนระบบ (Operations & Recovery Runbook)

เอกสารนี้กำหนดเป้าหมาย RPO/RTO แหล่งสำรองข้อมูล ขั้นตอน Deploy/Rollback Cloudflare Worker การหมุนเวียนความลับ (Secret Rotation) และรายการซ้อมกู้คืนสำหรับ `Google-Drive-File-Viewer`.

## 1. เป้าหมาย RPO และ RTO

| ระบบ | แหล่งข้อมูลหลัก | แหล่งสำรอง | RPO เป้าหมาย | RTO เป้าหมาย |
| :--- | :--- | :--- | :--- | :--- |
| GitHub Pages & ข้อมูลคลัง (`collections-*.js`, `collections_merged.json`) | GitHub `main` branch | Git history (`fetch-depth: 0`) | 24 ชั่วโมง (ตามรอบ `daily-drive-check.yml`) | 15 นาที (revert commit และ push) |
| Cloudflare Worker (`google-drive-file-viewer`) | `cloudflare-drive-worker.mjs` + `wrangler.toml` | Cloudflare deployment history + Git | 0 (stateless proxy/auth broker) | 5 นาที (`npx wrangler rollback`) |
| ข้อมูลส่วนตัวและแท็กผู้ใช้ (`gdv-personal-sync.json`, `gdv-tags.json`) | Google Drive `appDataFolder` ของผู้ใช้ | ไฟล์ Export JSON ด้วยตนเอง + `localStorage` | ขึ้นกับรอบ sync/export ของผู้ใช้ | ทันทีหลัง Sign-in หรือ Import JSON |
| Worker Telemetry (`recentTelemetry`) | Isolate RAM (50 entries) | Cloudflare Workers Logs (หากเปิดใช้) | Best-effort (volatile) | ไม่จำเป็นต่อการให้บริการหลัก |

## 2. ขั้นตอน Deploy และ Rollback Cloudflare Worker

1. ตรวจสอบโค้ดและสัญญาในเครื่องก่อนเผยแพร่ (`npm test`, `npm run health`, `npm run check`).
2. ยืนยันว่า `WORKER_REVISION` ใน `cloudflare-drive-worker.mjs` ตรงกับ `EXPECTED_WORKER_REV` ใน `video-runners.js`.
3. Deploy ด้วย Wrangler (`npx wrangler deploy`) โดยใช้ไฟล์ `wrangler.toml` ที่รากโปรเจกต์.
4. ตรวจสอบหลัง Deploy ด้วย `GET /auth/status` พร้อม header `Origin: https://krgame00.github.io` แล้วยืนยันว่า `revision` และ `X-GDV-Worker-Rev` ตรงรุ่น และมี `X-Request-Id`.
5. กรณีพบปัญหาให้ Rollback ทันทีด้วย `npx wrangler rollback` (หรือเลือก deployment ก่อนหน้าใน Cloudflare Dashboard) แล้วบันทึกสาเหตุใน commit log.

## 3. การหมุนเวียนความลับ (Secret Rotation)

| ชื่อความลับ | ที่เก็บ | ขั้นตอนหมุนเวียน | ผลกระทบ |
| :--- | :--- | :--- | :--- |
| `GDRIVE_API_KEY` | GitHub Actions secret + Google Cloud Console | สร้าง Key ใหม่ จำกัด HTTP referrer + Drive API อัปเดต secret และ revoke Key เดิม | งาน `daily-drive-check.yml` รอบถัดไปใช้ Key ใหม่ทันที |
| `GOOGLE_CLIENT_SECRET` | Cloudflare Worker secret (`wrangler secret put`) | เพิ่ม secret ใหม่ใน Google Cloud Console อัปเดตใน Cloudflare ทดสอบ `/auth/exchange` แล้วลบ secret เดิม | ไม่กระทบ access token ที่ยังใช้งานอยู่ |
| `SESSION_SECRET` | Cloudflare Worker secret (`wrangler secret put`) | สุ่มค่าความยาว >= 32 bytes อัปเดตด้วย `npx wrangler secret put SESSION_SECRET` | `sessionToken` เดิมทั้งหมดถอดรหัสไม่ได้ ผู้ใช้จะลงชื่อเข้าใช้ใหม่ 1 ครั้ง |
| `TELEMETRY_ADMIN_TOKEN` | Cloudflare Worker secret (`wrangler secret put`) | สุ่ม token ใหม่และอัปเดต secret | Token เก่าถูกปฏิเสธด้วย `401` ทันที |

## 4. รายการซ้อมกู้คืน (Restore Drill Checklist)

ให้บันทึกวันที่ ผู้ดำเนินการ และผลลัพธ์ทุกครั้งที่ซ้อม (อย่างน้อยไตรมาสละ 1 ครั้ง):

- [ ] **Catalog Rollback**: ทดลอง `git show <prev>:collections-data.js` และรัน `node tools/collection_data.js check` กับ `python -B tools/reconcile_reports.py` ใน branch ทดสอบ.
- [ ] **Worker Rollback**: ตรวจรายชื่อ deployment ด้วย `npx wrangler deployments list` และทดสอบยืนยันการคืนรุ่นเก่าในสภาพแวดล้อมทดสอบ.
- [ ] **User Backup Restore**: Import ไฟล์ `tests/personal-import-fixture.json` บนเบราว์เซอร์ทดสอบและตรวจว่าข้อมูลแสดงครบโดยไม่มี error.
- [ ] **Secret Check**: ตรวจ `git ls-files` และ CI logs ว่าไม่มีค่า secret/token รั่วไหล.
