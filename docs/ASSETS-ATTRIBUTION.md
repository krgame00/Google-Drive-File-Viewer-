# Assets Attribution & Licensing Notes

บันทึกแหล่งที่มาและการใช้งานไฟล์ภาพและไอคอนในโปรเจกต์.

| ไฟล์ / แหล่ง | การใช้งาน | แหล่งที่มา / สิทธิ์ |
| --- | --- | --- |
| `favicon.svg` | favicon ของหน้าเว็บและ PWA | SVG รูปทรงสามเหลี่ยมสไตล์ Drive + ปุ่มเล่นที่สร้างในรีโปนี้ (ใช้โลโก้สามสีเชิงสัญลักษณ์สำหรับเครื่องมือส่วนตัว) |
| `gdfv-drive-logo-512.png` | `apple-touch-icon` และ PWA icon `512×512` | PNG ที่ส่งออกจากชุดไอคอนของโปรเจกต์ |
| Inline UI SVGs | ปุ่มนำทาง, ค้นหา, ย่อ/เต็มจอ และ empty state | SVG เส้นเรียบมาตรฐาน Feather/Lucide-style 24×24 ที่เขียน inline ใน `index.html`, `styles.css` และ JS โมดูล (ไม่ดึง CDN ภายนอก) |
| Google Fonts (`Inter`, `Noto Sans Thai`) | ฟอนต์หลัก (fallback เป็น `system-ui`) | โหลดผ่าน `fonts.googleapis.com` ภายใต้ SIL Open Font License (OFL) |
| `gdfv-logo-512.png` | ไม่มีการอ้างอิงในโค้ด (untracked ในเครื่อง) | เก็บแยกในเครื่องผู้ใช้ ไม่ถูกติดตามโดย Git |
