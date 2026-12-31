# Design Tokens (Google Drive File Viewer)

เอกสารสรุปตัวแปรดีไซน์กลางใน `styles.css` และ `manifest.webmanifest` เพื่อให้สลับธีมและจัดชั้นซ้อนทับได้สม่ำเสมอ.

## สีพื้นผิวและตัวอักษร

| Token | Dark (`:root`) | Light (`html[data-theme="light"]`) |
| --- | --- | --- |
| `--bg` | `#0b0c0f` | `#f7f8fa` |
| `--bg-elevated` | `#13161d` | `#ffffff` |
| `--rail-bg` | `#0e1015` | `#ffffff` |
| `--tabs-bg` | `#11141b` | `#f3f4f6` |
| `--text` | `#eef0f6` | `#181a1f` |
| `--text-strong` | `#ffffff` | `#0b0d11` |
| `--muted` | `#8b93a7` | `#4b5563` |
| `--accent` | `#2563eb` | `#2563eb` |
| `--success` | `#10b981` | `#047857` |
| `--danger` | `#f87171` | `#b91c1c` |
| `--badge-warn-text` | `#fbbf24` | `#92400e` |

`manifest.webmanifest` ใช้ `theme_color` และ `background_color` เป็น `#0b0c0f` ตรงกับ `<meta name="theme-color">` ใน `index.html`.

## ชั้นซ้อนทับ (`z-index`)

- `--z-sticky: 20` แถบหัว sticky ภายในโมดูล.
- `--z-popover: 40` เมนู popovers และ dropdowns (`coll-drawer-panel`, `title-overlay`).
- `--z-bar: 89` แถบแท็บมือถือ `#mobileTabs` และ `#mobileBar`.
- `--z-modal: 100` `#lightbox` และ `#videoModal`.
- `--z-toast: 200` `#toast`.
- `--z-drawer: 999` `#myLibraryDrawer` (backdrop ใช้ `calc(var(--z-drawer) - 1)`).

## Breakpoints หลัก

- `<= 420px` จัดปุ่ม header เป็น 4 ช่องเท่ากันเพื่อกันปุ่มตกบรรทัดโดดเดี่ยว.
- `<= 560px` ย้ายเครื่องมือคลังเข้า `#collMenuPanel` และ `#collRow2`.
- `<= 680px` มุมมองมือถือ (การ์ด 1 คอลัมน์, bottom sheet drawer).
- `<= 899px` ซ่อน sidebar `#pageRail`, แสดง `#mobileTabs`, ซ่อนคีย์ลัด `/` บน `#topSearch`.
