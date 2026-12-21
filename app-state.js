// app-state.js — Layer 0 shared pure utilities, safe storage, media cache, and state factories.
// Loaded before personal-sync.js, library-drawer.js, and app-core.js.
(function () {
  "use strict";

  // ===== Safe localStorage (กันพังใน private mode / พื้นที่เต็ม) =====
  function lsGet(key) {
    try { return localStorage.getItem(key); } catch (_) { return null; }
  }

  function lsSet(key, val) {
    try { localStorage.setItem(key, val); } catch (_) {}
  }

  function lsRemove(key) {
    try { localStorage.removeItem(key); } catch (_) {}
  }

  function lsGetJSON(key, fallback) {
    try {
      const v = JSON.parse(lsGet(key) || "null");
      return Array.isArray(v) ? v : fallback;
    } catch (_) { return fallback; }
  }

  // จำกัดจำนวน gdv_vpos_* ใน localStorage
  function pruneVpos(maxKeys) {
    try {
      const keys = [];
      for (let i = 0; i < localStorage.length; i++) {
        const k = localStorage.key(i);
        if (k && k.indexOf("gdv_vpos_") === 0) keys.push(k);
      }
      for (let i = 0; i < keys.length - maxKeys; i++) {
        lsRemove(keys[i]);
      }
    } catch (_) {}
  }

  // ===== Media cache (Cache Storage — ดูซ้ำได้ทันที; ใช้ไม่ได้ก็ข้ามเงียบ ๆ) =====
  const MEDIA_CACHE = "gdv-media-v1";

  function cacheGet(key) {
    return Promise.resolve().then(function () {
      if (typeof window === "undefined" || !("caches" in window)) return null;
      return caches.open(MEDIA_CACHE)
        .then(function (c) { return c.match(key); })
        .catch(function () { return null; });
    });
  }

  function cachePut(key, blob) {
    if (typeof window === "undefined" || !("caches" in window)) return;
    caches.open(MEDIA_CACHE).then(function (c) {
      c.put(key, new Response(blob));
      // กันแคชบวมเกิน: เกิน 300 รายการล้างทั้งก้อนเริ่มใหม่
      c.keys().then(function (keys) {
        if (keys.length > 300) caches.delete(MEDIA_CACHE);
      }).catch(function () {});
    }).catch(function () {});
  }

  // XHR ดึง blob → Promise (พร้อม progress callback)
  function xhrBlob(url, headers, onprogress) {
    return new Promise(function (resolve, reject) {
      const xhr = new XMLHttpRequest();
      xhr.open("GET", url, true);
      xhr.responseType = "blob";
      Object.keys(headers || {}).forEach(function (h) { xhr.setRequestHeader(h, headers[h]); });
      if (onprogress) xhr.onprogress = onprogress;
      xhr.onload = function () { xhr.status === 200 ? resolve(xhr.response) : reject(new Error("HTTP " + xhr.status)); };
      xhr.onerror = function () { reject(new Error("network")); };
      xhr.send();
    });
  }

  async function getBlobCached(key, url, headers, onprogress) {
    const hit = await cacheGet(key);
    if (hit) return await hit.blob();
    const blob = await xhrBlob(url, headers, onprogress);
    cachePut(key, blob);
    return blob;
  }

  // ===== Escape & formatting helpers =====
  function escapeHtml(s) {
    return String(s == null ? "" : s)
      .replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;").replace(/'/g, "&#39;");
  }

  function escapeAttr(s) { return escapeHtml(s); }

  function formatSize(bytes) {
    if (!bytes) return "";
    const n = Number(bytes);
    if (!isFinite(n)) return "";
    if (n < 1024) return n + " B";
    if (n < 1024 * 1024) return (n / 1024).toFixed(1) + " KB";
    if (n < 1024 * 1024 * 1024) return (n / 1024 / 1024).toFixed(1) + " MB";
    return (n / 1024 / 1024 / 1024).toFixed(1) + " GB";
  }

  // ===== File info helpers =====
  let _dtf = null;
  try { _dtf = new Intl.DateTimeFormat("th-TH", { day: "numeric", month: "short", year: "2-digit" }); } catch (_) {}

  function formatDateTh(iso) {
    if (!iso) return "";
    const d = new Date(iso);
    if (isNaN(d.getTime())) return "";
    try { return _dtf ? _dtf.format(d) : d.toLocaleDateString(); } catch (_) { return ""; }
  }

  function squirtFile(name) {
    const n = (name || "").toLowerCase();
    return /squirt|squirting|shiofuki|潮吹|น้ำพุ่ง|พุ่ง/.test(n);
  }

  function fileExt(name) {
    const s = String(name || "");
    const i = s.lastIndexOf(".");
    if (i <= 0 || i === s.length - 1) return "";
    return s.slice(i + 1).toLowerCase().slice(0, 5);
  }

  // ลิงก์ภาพย่อของ Drive → ขอไซซ์ใหญ่ขึ้น (=s1600) สำหรับดูใน lightbox
  function cdnLargeUrl(link) {
    if (!link) return null;
    return link.replace(/=s\d+(-[a-z]+)*/i, "=s1600").replace(/=w\d+-h\d+(-[a-z]+)*/i, "=s1600");
  }

  // จับคู่นามสกุล/mime → ชนิดไอคอน (pdf/word/excel/ppt/audio/archive/text)
  function fileIconKind(name, mime) {
    const ext = fileExt(name);
    if (mime && mime.indexOf("audio/") === 0) return "audio";
    if (ext === "pdf" || String(mime || "").toLowerCase().split(";")[0].trim() === "application/pdf") return "pdf";
    if (["doc", "docx", "odt", "rtf"].indexOf(ext) >= 0) return "word";
    if (["xls", "xlsx", "csv", "ods"].indexOf(ext) >= 0) return "excel";
    if (["ppt", "pptx", "odp"].indexOf(ext) >= 0) return "ppt";
    if (["zip", "rar", "7z", "tar", "gz", "iso"].indexOf(ext) >= 0) return "archive";
    if (["txt", "md", "json", "xml", "js", "ts", "py", "html", "css", "srt", "vtt", "apk"].indexOf(ext) >= 0) return "text";
    return "file";
  }

  // ชนิดไฟล์สำหรับชิปกรอง (folder/image/video/audio/doc/other)
  function fileTypeOf(f) {
    if (f.mimeType === "application/vnd.google-apps.folder") return "folder";
    if (f.mimeType && f.mimeType.indexOf("video/") === 0) return "video";
    if (f.mimeType && f.mimeType.indexOf("image/") === 0) return "image";
    if (f.mimeType && f.mimeType.indexOf("audio/") === 0) return "audio";
    if (["pdf", "word", "excel", "ppt", "text"].indexOf(fileIconKind(f.name, f.mimeType)) >= 0) return "doc";
    return "other";
  }

  // ===== Generic icons (แยกสี/รูปตามชนิดไฟล์จริง) =====
  function genericIconSvg(kind) {
    const doc = '<path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><polyline points="14 2 14 8 20 8"/>';
    const icons = {
      folder:  { c: "#b45309", s: '<path d="M22 19a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h5l2 3h9a2 2 0 0 1 2 2z"/>' },
      video:   { c: "#6b7280", s: '<polygon points="23 7 16 12 23 17 23 7"/><rect x="1" y="5" width="15" height="14" rx="2"/>' },
      image:   { c: "#6b7280", s: '<rect x="3" y="3" width="18" height="18" rx="2"/><circle cx="8.5" cy="8.5" r="1.5"/><polyline points="21 15 16 10 5 21"/>' },
      pdf:     { c: "#dc2626", s: doc + '<line x1="8" y1="13" x2="16" y2="13"/><line x1="8" y1="17" x2="13" y2="17"/>' },
      word:    { c: "#2563eb", s: doc + '<polyline points="7.5 12.5 9 17.5 10.5 13.5 12 17.5 13.5 12.5"/>' },
      excel:   { c: "#059669", s: doc + '<line x1="8" y1="12" x2="8" y2="18"/><line x1="14" y1="12" x2="14" y2="18"/><line x1="8" y1="15" x2="14" y2="15"/>' },
      ppt:     { c: "#ea580c", s: doc + '<rect x="8" y="12" width="8" height="6" rx="1"/><line x1="12" y1="9" x2="12" y2="12"/>' },
      audio:   { c: "#7c3aed", s: '<path d="M9 18V5l12-2v13"/><circle cx="6" cy="18" r="3"/><circle cx="18" cy="16" r="3"/>' },
      archive: { c: "#ca8a04", s: doc + '<path d="M12 11v3"/><circle cx="12" cy="17" r="0.5"/><line x1="10" y1="13" x2="14" y2="13"/>' },
      text:    { c: "#6b7280", s: doc + '<line x1="8" y1="9" x2="12" y2="9"/><line x1="8" y1="13" x2="16" y2="13"/><line x1="8" y1="17" x2="14" y2="17"/>' },
      file:    { c: "#6b7280", s: doc }
    };
    const ic = icons[kind] || icons.file;
    return '<svg class="icon-svg" viewBox="0 0 24 24" fill="none" stroke="' + ic.c +
      '" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round">' + ic.s + '</svg>';
  }

  const MEDIA_STREAM_FAIL_MSG = 'เบราว์เซอร์เล่นสตรีมนี้ไม่สำเร็จ (อาจจากเครือข่ายหรือรูปแบบไฟล์) กดลองเล่นใหม่ เปิดในแท็บใหม่ ↗ เพื่อดาวน์โหลด หรือใช้พรีวิว Google';

  function createVideoState() {
    return {
      mediaSession: 0,
      videoAttempt: 0,
      videoAttemptTimer: null,
      videoSlowTimer: null,
      vidCurrentId: null,
      currentVideoUrl: null,
      videoStatus: 'closed',
      videoResumePos: 0,
      streamWorkerReady: null,
      failedVideoAttempt: null,
      previewAspect: null,
      videoBlobTransfer: null,
      mediaPreviousOverflow: ''
    };
  }

  const core = {
    MEDIA_CACHE,
    MEDIA_STREAM_FAIL_MSG,
    lsGet,
    lsSet,
    lsRemove,
    lsGetJSON,
    pruneVpos,
    cacheGet,
    cachePut,
    xhrBlob,
    getBlobCached,
    escapeHtml,
    escapeAttr,
    formatSize,
    formatDateTh,
    squirtFile,
    fileExt,
    cdnLargeUrl,
    fileIconKind,
    fileTypeOf,
    genericIconSvg,
    createVideoState
  };

  if (typeof window !== "undefined") window.GDVCore = core;
  if (typeof module !== "undefined" && module.exports) module.exports = core;
})();
