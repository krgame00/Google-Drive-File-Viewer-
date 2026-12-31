// library-drawer.js — Layer 1 recent folders, My Library drawer, badge counter, and Drive thumbnail probe.
// Depends on: app-state.js (window.GDVCore). Loaded before app-core.js.
(function () {
  "use strict";

  function createLibraryDrawer(deps) {
    const d = deps || {};
    const lsGet = d.lsGet || (k => { try { return localStorage.getItem(k); } catch (_) { return null; } });
    const lsSet = d.lsSet || ((k, v) => { try { localStorage.setItem(k, v); } catch (_) {} });
    const lsRemove = d.lsRemove || (k => { try { localStorage.removeItem(k); } catch (_) {} });
    const lsGetJSON = d.lsGetJSON || ((k, fb) => { try { const v = JSON.parse(lsGet(k) || "null"); return Array.isArray(v) ? v : fb; } catch (_) { return fb; } });
    const escapeHtml = d.escapeHtml || (s => String(s == null ? "" : s));
    const escapeAttr = d.escapeAttr || escapeHtml;
    const authParams = d.authParams || (() => ({ mode: "none", headers: {} }));
    const getApiKey = d.getApiKey || (() => "");
    const getAccessToken = d.getAccessToken || (() => null);
    const getDriveLink = d.getDriveLink || (() => null);
    const getNavStack = d.getNavStack || (() => []);
    const setNavStack = d.setNavStack || (() => {});
    const getMediaThumbs = d.getMediaThumbs || (() => ({}));
    const thumbStorageKey = typeof d.thumbStorageKey === "function" ? d.thumbStorageKey : (id => "gdv_thumb_" + id);
    const renderBreadcrumb = d.renderBreadcrumb || (() => {});
    const listFolder = d.listFolder || (() => {});
    const pushHash = d.pushHash || (() => {});

    // ===== Recent Folders (เก็บ {id, name} — migrate จากรูปเดิมที่เป็น string id) =====
    function loadRecents() {
      return lsGetJSON("gdv_recent", []).map(function (r) {
        if (typeof r === "string") return { id: r, name: null };
        return { id: r && r.id, name: (r && r.name) || null };
      }).filter(function (r) { return r && r.id; });
    }

    function saveRecentFolder(id, name) {
      let recents = loadRecents();
      const prev = recents.find(function (r) { return r.id === id; });
      if (!name && prev && prev.name) name = prev.name; // รักษาชื่อเดิมถ้ารอบนี้ยังไม่รู้ชื่อ
      recents = recents.filter(function (r) { return r.id !== id; });
      recents.unshift({ id: id, name: name || null });
      if (recents.length > 8) recents.pop();
      lsSet("gdv_recent", JSON.stringify(recents));
      renderRecentFolders();
    }

    // ชื่อโฟลเดอร์ root จาก Drive เมื่อยังไม่รู้ (เปิดผ่านฟอร์ม/ลิงก์แชร์) —
    // ถ้าเคยรู้ชื่อแล้ว (อยู่ใน recents) ใช้เลยไม่ยิง API
    function ensureFolderName(id) {
      const known = loadRecents().find(function (r) { return r.id === id; });
      if (known && known.name) { applyFolderName(id, known.name); return; }
      const auth = authParams();
      if (auth.mode === "none") return;
      let url = "https://www.googleapis.com/drive/v3/files/" + encodeURIComponent(id) + "?fields=name";
      if (auth.mode === "key") url += "&key=" + encodeURIComponent(getApiKey());
      fetch(url, { headers: auth.headers || {} })
        .then(function (res) { return res.ok ? res.json() : null; })
        .then(function (data) { if (data && data.name) applyFolderName(id, data.name); })
        .catch(function () {});
    }

    function applyFolderName(id, name) {
      const stack = getNavStack();
      const top = stack[stack.length - 1];
      if (top && top.id === id && top.name === "Drive") {
        top.name = name;
        renderBreadcrumb();
        const h = document.querySelector(".files-header h2");
        if (h) h.textContent = name;
      }
      const recents = loadRecents();
      const r = recents.find(function (x) { return x.id === id; });
      if (r && !r.name) {
        r.name = name;
        lsSet("gdv_recent", JSON.stringify(recents));
        renderRecentFolders();
      }
    }

    function renderRecentFolders() {
      const wrap = document.getElementById("recentFoldersWrap");
      const list = document.getElementById("recentFoldersList");
      if (!wrap || !list) return;
      const recents = loadRecents();
      if (!recents.length) { wrap.style.display = "none"; return; }
      wrap.style.display = "block";
      let html = "";
      recents.forEach(function (r) {
        const label = r.name || ("โฟลเดอร์ (" + r.id.substring(0, 6) + "…)");
        html += '<button type="button" class="recent-item" data-id="' + escapeAttr(r.id) + '" title="' + escapeAttr(label) + '">' +
          '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M22 19a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h5l2 3h9a2 2 0 0 1 2 2z"/></svg>' +
          '<span class="rc-name">' + escapeHtml(label) + '</span></button>';
      });
      list.innerHTML = html;
      list.querySelectorAll(".recent-item").forEach(function (btn) {
        btn.addEventListener("click", function () {
          const id = btn.dataset.id;
          const found = loadRecents().find(function (x) { return x.id === id; });
          const driveLink = getDriveLink();
          if (driveLink) driveLink.value = "https://drive.google.com/drive/folders/" + id;
          setNavStack([{ id: id, name: (found && found.name) || "Drive" }]);
          saveRecentFolder(id, found && found.name);
          listFolder(id);
          pushHash(id);
        });
      });
    }

    // ===== My Library Drawer Functions =====
    function updateMyLibraryBadge() {
      const cwCount = (function () {
        try { return JSON.parse(lsGet("gdv_continue") || "[]").length; } catch (_) { return 0; }
      })();
      const wlCount = (function () {
        try { return JSON.parse(lsGet("gdv_watch_later") || "[]").length; } catch (_) { return 0; }
      })();
      const favCount = (function () {
        try { return JSON.parse(lsGet("gdv_favorites") || "[]").length; } catch (_) { return 0; }
      })();
      const total = cwCount + wlCount + favCount;
      const badge = document.getElementById("myLibraryBadge");
      if (badge) {
        badge.textContent = String(total);
        badge.style.display = total > 0 ? "inline-flex" : "none";
      }
      const totalPill = document.getElementById("myLibraryTotalCount");
      if (totalPill) {
        totalPill.textContent = total + " รายการ";
      }
    }

    let lastDrawerFocus = null;
    function drawerFocusable(container) {
      if (!container || typeof container.querySelectorAll !== "function") return [];
      return Array.from(container.querySelectorAll('a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), summary, [tabindex]:not([tabindex="-1"])')).filter(function (el) {
        if (el.hidden) return false;
        if (el.closest && el.closest('details:not([open])') && (!el.matches || !el.matches('summary'))) return false;
        return el.offsetParent !== null || (typeof el.getClientRects === "function" && el.getClientRects().length > 0);
      });
    }

    function openMyLibraryDrawer() {
      const backdrop = document.getElementById("myLibraryBackdrop");
      const drawer = document.getElementById("myLibraryDrawer");
      lastDrawerFocus = document.activeElement || null;
      if (backdrop) backdrop.classList.add("show");
      if (drawer) {
        drawer.classList.add("show");
        drawer.setAttribute("aria-hidden", "false");
      }
      document.body.classList.add("drawer-open");
      updateMyLibraryBadge();
      const closeBtn = document.getElementById("myLibraryClose");
      const target = closeBtn || drawerFocusable(drawer)[0];
      if (target && typeof target.focus === "function") target.focus();
    }

    function closeMyLibraryDrawer() {
      const backdrop = document.getElementById("myLibraryBackdrop");
      const drawer = document.getElementById("myLibraryDrawer");
      if (backdrop) backdrop.classList.remove("show");
      if (drawer) {
        drawer.classList.remove("show");
        drawer.setAttribute("aria-hidden", "true");
      }
      document.body.classList.remove("drawer-open");
      if (lastDrawerFocus && lastDrawerFocus.isConnected && typeof lastDrawerFocus.focus === "function") {
        lastDrawerFocus.focus();
      }
      lastDrawerFocus = null;
    }

    function initMyLibraryDrawer() {
      const clearRecentBtn = document.getElementById("clearRecentBtn");
      if (clearRecentBtn) {
        clearRecentBtn.addEventListener("click", function () {
          lsRemove("gdv_recent");
          renderRecentFolders();
        });
      }
      const toggle = document.getElementById("myLibraryToggle");
      if (toggle) toggle.addEventListener("click", openMyLibraryDrawer);
      const mb = document.getElementById("mbLibrary");
      if (mb) mb.addEventListener("click", openMyLibraryDrawer);
      const closeBtn = document.getElementById("myLibraryClose");
      if (closeBtn) closeBtn.addEventListener("click", closeMyLibraryDrawer);
      const backdrop = document.getElementById("myLibraryBackdrop");
      if (backdrop) backdrop.addEventListener("click", closeMyLibraryDrawer);
      document.addEventListener("keydown", function (event) {
        const dr = document.getElementById("myLibraryDrawer");
        if (!dr || !dr.classList.contains("show")) return;
        if (event.key === "Escape") {
          closeMyLibraryDrawer();
          return;
        }
        if (event.key === "Tab") {
          const list = drawerFocusable(dr);
          if (!list.length) { event.preventDefault(); return; }
          const first = list[0];
          const last = list[list.length - 1];
          const cur = document.activeElement;
          if (!dr.contains(cur)) {
            event.preventDefault();
            first.focus();
          } else if (event.shiftKey && cur === first) {
            event.preventDefault();
            last.focus();
          } else if (!event.shiftKey && cur === last) {
            event.preventDefault();
            first.focus();
          }
        }
      }, true);
      updateMyLibraryBadge();
    }

    function tryLoadDriveThumbnail(id, imgEl) {
      if (!id || !imgEl || imgEl.dataset.probing) return;
      const auth = authParams();
      // ยังไม่ล็อกอิน — อย่าติด probing ถาวร ให้ re-probe ใหม่เมื่อ render ครั้งหลังหลังล็อกอินแล้ว
      if (auth.mode === "none") return;
      imgEl.dataset.probing = "1";
      const apiKey = getApiKey();
      const accessToken = getAccessToken();
      let url = "https://www.googleapis.com/drive/v3/files/" + encodeURIComponent(id) + "?fields=thumbnailLink&supportsAllDrives=true";
      if (auth.mode === "key" && apiKey) url += "&key=" + encodeURIComponent(apiKey);
      const headers = auth.mode === "bearer" ? { Authorization: "Bearer " + accessToken } : {};
      fetch(url, { headers })
        .then(r => r.ok ? r.json() : null)
        .then(meta => {
          const mediaThumbs = getMediaThumbs();
          if (meta && meta.thumbnailLink && imgEl.isConnected) {
            imgEl.src = meta.thumbnailLink;
            imgEl.style.display = "block";
            imgEl.classList.add("loaded");
            if (imgEl.parentElement) imgEl.parentElement.classList.add("has-thumb");
            if (mediaThumbs) mediaThumbs[id] = meta.thumbnailLink;
            try { localStorage.setItem(thumbStorageKey(id), meta.thumbnailLink); } catch (_) {}
            return null;
          }
          // Drive ไม่ render thumbnail ให้ไฟล์วิดีโอจำนวนมาก — ดึงไบต์ต้นไฟล์ด้วยสิทธิ์ที่มี
          // แล้ว canvas-capture ปกเอง
          if (!meta) return null;
          const mediaUrl = "https://www.googleapis.com/drive/v3/files/" + encodeURIComponent(id) + "?alt=media" + (auth.mode === "key" ? "&key=" + encodeURIComponent(apiKey) : "");
          const mediaHeaders = auth.mode === "bearer" ? { Authorization: "Bearer " + accessToken, Range: "bytes=0-2097151" } : { Range: "bytes=0-2097151" };
          return fetch(mediaUrl, { headers: mediaHeaders })
            .then(r => r.ok && r.status === 206 ? r.blob() : null)
            .then(blob => new Promise(resolve => {
              if (!blob || !blob.size) { resolve(false); return; }
              const v = document.createElement("video");
              v.muted = true; v.preload = "metadata"; v.playsInline = true;
              const objUrl = URL.createObjectURL(blob);
              const finish = ok => {
                URL.revokeObjectURL(objUrl);
                resolve(!!ok);
              };
              v.onerror = () => finish(false);
              v.onloadeddata = () => {
                try {
                  const seekTo = Math.min(1, (v.duration || 1) / 2);
                  v.currentTime = seekTo;
                  v.onseeked = () => {
                    try {
                      const canvas = document.createElement("canvas");
                      canvas.width = 320;
                      canvas.height = Math.max(1, Math.round(320 * (v.videoHeight || 180) / (v.videoWidth || 320)));
                      canvas.getContext("2d").drawImage(v, 0, 0, canvas.width, canvas.height);
                      const dataUrl = canvas.toDataURL("image/jpeg", 0.68);
                      if (dataUrl && dataUrl.length > 100 && imgEl.isConnected) {
                        imgEl.src = dataUrl;
                        imgEl.style.display = "block";
                        imgEl.classList.add("loaded");
                        if (imgEl.parentElement) imgEl.parentElement.classList.add("has-thumb");
                        if (mediaThumbs) mediaThumbs[id] = dataUrl;
                        try { localStorage.setItem(thumbStorageKey(id), dataUrl); } catch (_) {}
                        finish(true);
                      } else finish(false);
                    } catch (_) { finish(false); }
                  };
                } catch (_) { finish(false); }
              };
              v.src = objUrl;
            }));
        })
        .catch(() => {});
    }

    return {
      loadRecents,
      saveRecentFolder,
      ensureFolderName,
      applyFolderName,
      renderRecentFolders,
      updateMyLibraryBadge,
      openMyLibraryDrawer,
      closeMyLibraryDrawer,
      initMyLibraryDrawer,
      tryLoadDriveThumbnail
    };
  }

  const exported = { createLibraryDrawer };
  if (typeof window !== "undefined") window.GDVLibraryDrawer = exported;
  if (typeof module !== "undefined" && module.exports) module.exports = exported;
})();
