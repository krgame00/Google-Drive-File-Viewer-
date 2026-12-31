// media-lightbox.js — Lightbox, image gestures, and PDF/document viewer.
// Depends on: window.GDVLightboxApi (live state/helpers), loaded after drive-explorer.js.
// Classic script on purpose: no bundler/build step; PDF.js is loaded through dynamic import().
(function () {
  "use strict";
  const app = window.GDVLightboxApi;
  if (!app) throw new Error("Media lightbox requires GDVLightboxApi");

  function mediaList(kind) {
    const out = [];
    if (app.filesWrap && app.filesWrap.offsetParent === null) return out;
    const cards = app.filesWrap ? app.filesWrap.querySelectorAll(".file-card") : [];
    if (Array.isArray(app.visibleFiles) && cards.length > 0 && app.visibleFiles.length > cards.length) {
      app.visibleFiles.forEach(function (f) {
        if (!f || !f.id) return;
        const isVideo = !!(f.mimeType && f.mimeType.startsWith("video/"));
        const isImage = !!(f.mimeType && f.mimeType.startsWith("image/"));
        const isPdf = f.mimeType === "application/pdf" || /\.pdf$/i.test(f.name || "");
        if (kind === "image" && (isImage || isPdf)) out.push({ id: f.id, name: f.name, kind: isImage ? "image" : "pdf" });
        else if (kind === "video" && isVideo) out.push({ id: f.id, name: f.name });
      });
      return out;
    }
    cards.forEach(function (card) {
      if (card.offsetParent === null) return; // ข้ามการ์ดที่ถูกค้นหา/กรองซ่อนไว้
      const k = card.dataset.kind;
      if (kind === "image" && (k === "image" || card.dataset.type === "pdf" || /\.pdf$/i.test(card.dataset.name || ""))) out.push({ id: card.dataset.id, name: card.dataset.name, kind: k === "image" ? "image" : "pdf" });
      else if (kind === "video" && k === "video") out.push({ id: card.dataset.id, name: card.dataset.name });
    });
    return out;
  }

  function navigateMedia(kind, dir) {
    const list = mediaList(kind);
    if (!list.length) return;
    if (app.currentMediaIndex < 0 || app.currentMediaKind !== kind) {
      // หา index ปัจจุบันจากรายการที่แสดง (เรียกครั้งแรกหรือสลับชนิด)
      const cur = list.findIndex(function (item) { return item.id === (kind === "image" ? app.lbImg.dataset.fid : app.vidCurrentId); });
      app.currentMediaIndex = cur >= 0 ? cur : 0;
      app.currentMediaKind = kind;
    }
    app.currentMediaIndex = (app.currentMediaIndex + dir + list.length) % list.length;
    const item = list[app.currentMediaIndex];
    if (kind === "image") {
      if (item.kind === "pdf") openPdfDocument(item.id, item.name, "application/pdf");
      else openLightbox(item.id);
    } else {
      app.openVideo(item.id, item.name);
    }
  }

  let lastLightboxFocus = null;
  function lightboxFocusable(container) {
    if (!container || typeof container.querySelectorAll !== "function") return [];
    return Array.from(container.querySelectorAll('a[href], button:not([disabled]), [tabindex]:not([tabindex="-1"])')).filter(function (el) {
      if (el.hidden) return false;
      return el.offsetParent !== null || (typeof el.getClientRects === "function" && el.getClientRects().length > 0);
    });
  }

  function openLightbox(id, forceOriginal) {
    const doc = app.document || document;
    if (app.videoModal.classList.contains("show")) app.closeVideo();
    if (app.pdfInLightbox) closeLightbox();
    resetPdfViewer();
    lastLightboxFocus = doc.activeElement || null;
    app.lbImg.style.display = "";
    app.lbImg.dataset.fid = id; // จำเป็น: media nav ใช้ชี้หา index
    // reset index ให้ตรงกับภาพที่เปิด (กัน nav ผิด)
    app.currentMediaIndex = -1;
    app.currentMediaKind = "image";
    app.lightbox.classList.add("show");
    doc.body.style.overflow = "hidden";
    app.lightbox.setAttribute("aria-hidden", "false");
    const lbCloseEl = doc.getElementById && doc.getElementById("lbClose");
    if (lbCloseEl && typeof lbCloseEl.focus === "function") lbCloseEl.focus();
    app.lbImg.src = "";
    resetImageView();
    setImageControlsVisible(true);
    cancelImageTap();
    updateLbCount();
    if (app.lbOrig) { app.lbOrig.classList.remove("show"); app.lbOrig.disabled = false; app.lbOrig.textContent = "ดูต้นฉบับ"; }

    // มีลิงก์ภาพย่อ (และไม่ได้กดขอต้นฉบับ) → โหลดจาก CDN ของ Google ทันที
    const cdn = !forceOriginal && app.cdnLargeUrl(app.mediaThumbs[id]);
    if (cdn) {
      app.lbImg.onload = function () { app.lbImg.onload = null; prefetchNextImage(); };
      app.lbImg.onerror = function () { app.lbImg.onerror = null; loadOriginalImage(id); };
      app.lbImg.src = cdn;
      if (app.lbOrig) app.lbOrig.classList.add("show");
      return;
    }
    loadOriginalImage(id);
  }

  function loadOriginalImage(id) {
    const urlApi = app.URL || URL;
    if (app.lbOrig) { app.lbOrig.disabled = true; app.lbOrig.textContent = "กำลังโหลดต้นฉบับ…"; }
    const auth = app.authParams();
    if (auth.mode === "none") { fallbackImage(id); return; }
    const url = "https://www.googleapis.com/drive/v3/files/" + encodeURIComponent(id) + "?alt=media" +
      (auth.mode === "key" ? "&key=" + encodeURIComponent(app.apiKey) : "");
    const headers = auth.mode === "bearer" ? { Authorization: "Bearer " + app.accessToken } : {};
    app.getBlobCached(app.origCacheKey(id), url, headers, null)
      .then(function (blob) {
        if (app.lbImg.dataset.fid !== id) return; // ผู้ใช้เปลี่ยนรูปไปแล้ว
        if (app.lbImg._blobUrl) urlApi.revokeObjectURL(app.lbImg._blobUrl);
        app.lbImg._blobUrl = urlApi.createObjectURL(blob);
        app.lbImg.src = app.lbImg._blobUrl;
        if (app.lbOrig) app.lbOrig.classList.remove("show");
      })
      .catch(function () {
        if (app.lbImg.dataset.fid !== id) return;
        if (app.lbOrig) { app.lbOrig.disabled = false; app.lbOrig.textContent = "ดูต้นฉบับ"; }
        fallbackImage(id);
      });
  }

  function prefetchNextImage() {
    const ImageCtor = app.Image || Image;
    const list = mediaList("image");
    if (list.length < 2) return;
    const cur = list.findIndex(function (item) { return item.id === app.lbImg.dataset.fid; });
    const next = list[(cur + 1 + list.length) % list.length];
    const cdn = next && app.cdnLargeUrl(app.mediaThumbs[next.id]);
    if (cdn) { const im = new ImageCtor(); im.src = cdn; }
  }

  function fallbackImage(id) {
    app.lbImg.onerror = function () { app.showToast("โหลดรูปไม่ได้"); };
    app.lbImg.src = "https://drive.google.com/uc?export=view&id=" + encodeURIComponent(id) +
      (app.apiKey ? "&key=" + encodeURIComponent(app.apiKey) : "");
  }

  function toggleLightboxFullscreen() {
    const doc = app.document || document;
    if (!doc.fullscreenElement) {
      if (app.lightbox.requestFullscreen) app.lightbox.requestFullscreen().catch(() => {});
      else if (app.lightbox.webkitRequestFullscreen) app.lightbox.webkitRequestFullscreen();
      else if (app.lightbox.classList.contains("pseudo-fullscreen")) app.lightbox.classList.remove("pseudo-fullscreen");
      else app.lightbox.classList.add("pseudo-fullscreen");
    } else {
      if (doc.exitFullscreen) doc.exitFullscreen().catch(() => {});
      app.lightbox.classList.remove("pseudo-fullscreen");
    }
  }

  function closeLightbox() {
    const doc = app.document || document;
    const urlApi = app.URL || URL;
    const closingPdf = app.pdfInLightbox;
    app.lightbox.classList.remove("show");
    app.lightbox.setAttribute("aria-hidden", "true");
    app.lbImg.src = "";
    app.lbImg.style.display = "";
    resetPdfViewer();
    revokeCurrentDoc();
    if (closingPdf) app.mediaSession++;
    resetImageView();
    cancelImageTap();
    const lbTitleEl = doc.getElementById("lbTitle");
    if (lbTitleEl) lbTitleEl.textContent = "";
    if (app.lbImg._blobUrl) { urlApi.revokeObjectURL(app.lbImg._blobUrl); app.lbImg._blobUrl = null; }
    doc.body.style.overflow = "";
    if (doc.fullscreenElement && doc.exitFullscreen) {
      doc.exitFullscreen().catch(() => {});
    }
    app.lightbox.classList.remove("pseudo-fullscreen");
    if (lastLightboxFocus && lastLightboxFocus.isConnected && typeof lastLightboxFocus.focus === "function") {
      lastLightboxFocus.focus();
    }
    lastLightboxFocus = null;
  }

  function updateLbCount() {
    const doc = app.document || document;
    const el = doc.getElementById("lbCount");
    if (!el) return;
    const list = mediaList("image");
    if (!list.length) { el.textContent = ""; return; }
    const idx = list.findIndex(function (item) { return item.id === app.lbImg.dataset.fid; });
    el.textContent = (idx >= 0 ? idx + 1 : "-") + " / " + list.length;
    const titleEl = doc.getElementById("lbTitle");
    if (titleEl) {
      const item = (idx >= 0 ? list[idx] : null) || (Array.isArray(app.allFiles) && app.allFiles.find(function (f) { return f.id === app.lbImg.dataset.fid; }));
      titleEl.textContent = (item && item.name) || "";
    }
  }

  function clampImageScale(v) {
    v = Number(v); if (!isFinite(v)) return 1;
    return Math.min(4, Math.max(1, v));
  }

  function clampImagePan(state, w, h) {
    const s = clampImageScale(state.scale);
    const mx = Math.max(0, (w || 0) * (s - 1) / 2), my = Math.max(0, (h || 0) * (s - 1) / 2);
    return { scale: s, x: Math.min(mx, Math.max(-mx, state.x || 0)) || 0, y: Math.min(my, Math.max(-my, state.y || 0)) || 0 };
  }

  function applyImageView() {
    const surface = app.pdfInLightbox ? app.pdfCanvas : app.lbImg;
    surface.style.transform = 'translate(' + app.imageView.x + 'px,' + app.imageView.y + 'px) scale(' + app.imageView.scale + ')';
  }

  function resetImageView() {
    app.imageView = { scale: 1, x: 0, y: 0 };
    applyImageView();
    return { scale: app.imageView.scale, x: app.imageView.x, y: app.imageView.y };
  }

  function imageGestureMode(pointerCount, scale) {
    if (pointerCount >= 2) return 'pinch';
    return scale > 1 ? 'pan' : 'swipe';
  }

  function swipeNavigateFor(dx, dy, threshold) {
    threshold = threshold || 48;
    if (Math.abs(dx) > threshold && Math.abs(dx) > Math.abs(dy) * 1.5) return dx < 0 ? 1 : -1;
    return 0;
  }

  function swipeNavigateVerticalFor(dy, dx, threshold) {
    threshold = threshold || 40;
    if (Math.abs(dy) > threshold && Math.abs(dy) > Math.abs(dx) * 1.2) return dy < 0 ? 1 : -1;
    return 0;
  }

  function setImageControlsVisible(visible) {
    const doc = app.document || document;
    const controls = doc.querySelectorAll ? doc.querySelectorAll('.lightbox .lb-ui') : [];
    const focusEl = doc.activeElement;
    if (!visible && focusEl && focusEl.classList && focusEl.classList.contains('lb-ui')) return false;
    for (const el of controls) {
      el.classList.toggle('lb-ui-hidden', !visible);
      el.setAttribute('aria-hidden', visible ? 'false' : 'true');
    }
    app.imageControlsVisible = !!visible;
    return true;
  }

  function cancelImageTap() {
    if (app.imgTapTimer !== null) {
      const clearTimer = app.clearTimeout || clearTimeout;
      clearTimer(app.imgTapTimer);
      app.imgTapTimer = null;
    }
  }

  function handleImageTap(x, y, moved) {
    if (moved) return 'none';
    const now = (app.Date || Date).now();
    if (now - app.imgLastTapTime < 300 && Math.abs(x - app.imgLastTapX) < 40 && Math.abs(y - app.imgLastTapY) < 40) {
      cancelImageTap();
      app.imgLastTapTime = 0;
      const surface = app.pdfInLightbox ? app.pdfCanvas : app.lbImg;
      if (app.imageView.scale > 1.01) { resetImageView(); } else { app.imageView = clampImagePan({ scale: 2, x: 0, y: 0 }, surface.clientWidth, surface.clientHeight); applyImageView(); }
      setImageControlsVisible(true);
      return 'zoom';
    }
    app.imgLastTapTime = now; app.imgLastTapX = x; app.imgLastTapY = y;
    cancelImageTap();
    const setTimer = app.setTimeout || setTimeout;
    app.imgTapTimer = setTimer(function () { app.imgTapTimer = null; setImageControlsVisible(!app.imageControlsVisible); }, 280);
    return 'single';
  }

  function attachPersonalButtons(incremental) {
    const doc = app.document || document;
    const win = app.window || (typeof window !== "undefined" ? window : null);
    const data = app.readPersonalData();
    const isIncremental = incremental === true;
    if (!isIncremental) {
      app.filesWrap.querySelectorAll(".personal-file-actions").forEach(el => el.remove());
    }
    const folderId = app.navStack.length ? app.navStack[app.navStack.length - 1].id : null;
    const explorerApi = win && win.GDVExplorerApi && win.GDVExplorerApi.explorer;
    const isVirtualFolder = !!folderId && (
      (explorerApi && typeof explorerApi.isVirtualFolderId === "function")
        ? explorerApi.isVirtualFolderId(folderId)
        : (folderId === "__MY_DRIVE__" || folderId === "__SHARED_WITH_ME__" || folderId === "__RECENT__" || folderId === "__STARRED__" || (typeof folderId === "string" && folderId.indexOf("__SEARCH__:") === 0))
    );
    app.filesWrap.querySelectorAll('.file-card[data-kind="video"], .file-card[data-kind="image"]').forEach(card => {
      if (isIncremental && card.dataset && card.dataset.personalBound === "1") return;
      if (card.dataset) card.dataset.personalBound = "1";
      const actions = doc.createElement("div"); actions.className = "personal-file-actions";
      const later = doc.createElement("button"); later.type = "button"; later.className = "watched-toggle";
      const saved = data.watchLater.some(x => x.id === card.dataset.id);
      later.textContent = saved ? "✓ ดูภายหลัง" : "+ ดูภายหลัง"; later.setAttribute("aria-pressed", String(saved));
      later.onclick = event => {
        event.stopPropagation();
        const thumbImg = card.querySelector(".thumb-img");
        if (thumbImg && thumbImg.src) {
          const thumbKey = typeof app.thumbStorageKey === "function" ? app.thumbStorageKey(card.dataset.id) : ("gdv_thumb_" + card.dataset.id);
          try { localStorage.setItem(thumbKey, thumbImg.src); } catch (_) {}
          if (app.mediaThumbs) app.mediaThumbs[card.dataset.id] = thumbImg.src;
        }
        if (app.updatePersonalData(state => {
          state.watchLater = state.watchLater.filter(x => x.id !== card.dataset.id);
          if (!saved) state.watchLater.unshift({ id: card.dataset.id, name: card.dataset.name, kind: card.dataset.kind });
        })) { app.renderPersonalLibrary(); attachPersonalButtons(); }
      };
      actions.appendChild(later);
      if (card.dataset.kind === "image" && folderId && !isVirtualFolder) {
        const cover = doc.createElement("button"); cover.type = "button"; cover.className = "watched-toggle";
        const selected = data.covers.some(x => x.id === folderId && x.fileId === card.dataset.id);
        cover.textContent = selected ? "✓ ปกโฟลเดอร์นี้" : "ใช้เป็นปกโฟลเดอร์";
        cover.setAttribute("aria-pressed", String(selected));
        cover.onclick = event => {
          event.stopPropagation(); if (!folderId) return;
          if (app.updatePersonalData(state => { state.covers = state.covers.filter(x => x.id !== folderId); state.covers.push({ id: folderId, fileId: card.dataset.id }); })) { app.refreshFolderCovers(); attachPersonalButtons(); }
        };
        actions.appendChild(cover);
      }
      card.querySelector(".file-meta-content").appendChild(actions);
    });
  }

  function fallbackIframe(id) {
    const win = app.window || (typeof window !== "undefined" ? window : null);
    const v = win && win.GDVVideo;
    if (v && typeof v.enterPreview === 'function') { v.enterPreview(id); return; }
    if (!app.videoModal.classList.contains("show") || app.vidCurrentId !== id) return;
    app.cancelVideoBlobTransfer();
    app.cancelVideoAttempt();
    app.vidPlayer.oncanplay = null;
    app.vidPlayer.onerror = null;
    app.vidPlayer.pause();
    app.vidPlayer.removeAttribute("src");
    app.vidPlayer.load();
    app.vidPlayer.style.display = "none";
    app.configurePreviewFullscreen();
    app.vidFrame.setAttribute('data-video-preview', 'true');
    app.vidFrame.style.display = "block";
    app.applyPreviewAspect(id);
    app.fitVideoPreview();
    app.setVideoStatus('preview', 'พรีวิว Google ใช้บัญชีแยกจากเว็บนี้ บนมือถือให้ใช้ปุ่ม “เต็มจอ” ด้านบน · หากขึ้นกำลังประมวลผลหรือดูไม่ได้ กด “โหลดทั้งไฟล์แทน” หรือ “เปิดใน VLC / แอปนอก” ด้านล่าง');
    app.vidFrame.src = "https://drive.google.com/file/d/" + encodeURIComponent(id) + "/preview";
  }

  function resetPdfViewer() {
    app.pdfRenderVersion++;
    if (app.pdfRenderTask) { try { app.pdfRenderTask.cancel(); } catch (_) {} app.pdfRenderTask = null; }
    if (app.pdfDocument) { try { Promise.resolve(app.pdfDocument.destroy()).catch(function () {}); } catch (_) {} app.pdfDocument = null; }
    if (app.pdfStage) app.pdfStage.hidden = true;
    if (app.pdfControls) app.pdfControls.hidden = true;
    if (app.pdfCanvas) { app.pdfCanvas.width = 0; app.pdfCanvas.height = 0; app.pdfCanvas.style.transform = ''; }
    if (app.pdfLoading) app.pdfLoading.hidden = false;
    if (app.lightbox) app.lightbox.removeAttribute('data-viewer');
    if (app.lbPrev) app.lbPrev.disabled = false;
    if (app.lbNext) app.lbNext.disabled = false;
    app.pdfInLightbox = false;
    if ('pdfScrollToBottomOnRender' in app) app.pdfScrollToBottomOnRender = false;
    if (typeof updatePdfFitButtonState === 'function') updatePdfFitButtonState();
  }

  function updatePdfFitButtonState() {
    const doc = app.document || document;
    const btn = doc.getElementById('pdfFit');
    if (!btn) return;
    const isWidth = app.pdfFitMode === 'width';
    btn.textContent = isWidth ? 'พอดีกว้าง' : 'พอดีหน้า';
    btn.setAttribute('aria-label', isWidth ? 'พอดีกว้าง (เลื่อนหน้าแนวตั้ง)' : 'พอดีหน้า (เต็มจอ)');
    btn.title = isWidth ? 'พอดีกว้าง (เลื่อนแนวตั้ง) · กดเพื่อสลับเป็นพอดีหน้า (คีย์บอร์ด: W)' : 'พอดีหน้า · กดเพื่อสลับเป็นพอดีกว้างเลื่อนดู (คีย์บอร์ด: W)';
    btn.setAttribute('aria-pressed', isWidth ? 'true' : 'false');
  }

  function togglePdfFitMode() {
    app.pdfFitMode = (app.pdfFitMode === 'width') ? 'page' : 'width';
    updatePdfFitButtonState();
    resetImageView();
    if (app.pdfStage) app.pdfStage.scrollTop = 0;
    renderPdfPage();
    return app.pdfFitMode;
  }

  function handlePdfWheel(e) {
    if (!app.pdfInLightbox || !app.pdfDocument || !app.pdfDocument.numPages) return false;
    if (app.imageView.scale > 1.05) return false;
    const dy = e && e.deltaY ? e.deltaY : 0;
    const dx = e && e.deltaX ? e.deltaX : 0;
    const now = (app.Date || Date).now();
    if (typeof app.lastPdfWheelTime !== 'number') app.lastPdfWheelTime = 0;

    if (Math.abs(dx) > Math.abs(dy) * 1.5 && Math.abs(dx) > 20) {
      if (now - app.lastPdfWheelTime < 260) {
        if (e && e.preventDefault) e.preventDefault();
        return false;
      }
      app.lastPdfWheelTime = now;
      if (e && e.preventDefault) e.preventDefault();
      return stepPdfPage(dx > 0 ? 1 : -1, false);
    }

    if (Math.abs(dy) < 15) return false;

    if (app.pdfFitMode === 'page') {
      if (now - app.lastPdfWheelTime < 260) {
        if (e && e.preventDefault) e.preventDefault();
        return false;
      }
      app.lastPdfWheelTime = now;
      if (e && e.preventDefault) e.preventDefault();
      return stepPdfPage(dy > 0 ? 1 : -1, false);
    }

    if (app.pdfStage) {
      const atBottom = app.pdfStage.scrollTop + app.pdfStage.clientHeight >= app.pdfStage.scrollHeight - 6;
      const atTop = app.pdfStage.scrollTop <= 4;
      if (dy > 0 && atBottom) {
        if (now - app.lastPdfWheelTime < 260) {
          if (e && e.preventDefault) e.preventDefault();
          return false;
        }
        app.lastPdfWheelTime = now;
        if (e && e.preventDefault) e.preventDefault();
        return stepPdfPage(1, false);
      }
      if (dy < 0 && atTop) {
        if (now - app.lastPdfWheelTime < 260) {
          if (e && e.preventDefault) e.preventDefault();
          return false;
        }
        app.lastPdfWheelTime = now;
        if (e && e.preventDefault) e.preventDefault();
        return stepPdfPage(-1, false);
      }
    }
    return false;
  }

  function loadPdfLibrary() {
    if (!app.pdfLibraryPromise) {
      app.pdfLibraryPromise = import('https://cdn.jsdelivr.net/npm/pdfjs-dist@4.10.38/build/pdf.mjs')
        .then(function (pdfjs) {
          pdfjs.GlobalWorkerOptions.workerSrc = 'https://cdn.jsdelivr.net/npm/pdfjs-dist@4.10.38/build/pdf.worker.mjs';
          return pdfjs;
        })
        .catch(function (error) { app.pdfLibraryPromise = null; throw error; });
    }
    return app.pdfLibraryPromise;
  }

  function updatePdfNavState() {
    const doc = app.document || document;
    const total = app.pdfDocument && app.pdfDocument.numPages ? app.pdfDocument.numPages : 0;
    if (app.pdfPageCount) app.pdfPageCount.textContent = total ? (app.pdfPageNumber + ' / ' + total) : '…';
    const prevBtn = doc.getElementById('pdfPrev');
    const nextBtn = doc.getElementById('pdfNext');
    const atStart = !total || app.pdfPageNumber <= 1;
    const atEnd = !total || app.pdfPageNumber >= total;
    const hasSiblingMedia = app.pdfInLightbox && app.filesWrap && mediaList('image').length > 1;
    if (prevBtn) prevBtn.disabled = atStart && !hasSiblingMedia;
    if (nextBtn) nextBtn.disabled = atEnd && !hasSiblingMedia;
    if (app.pdfInLightbox) {
      if (app.lbPrev) app.lbPrev.disabled = atStart && !hasSiblingMedia;
      if (app.lbNext) app.lbNext.disabled = atEnd && !hasSiblingMedia;
    }
  }

  function stepPdfPage(dir, allowMediaFallback) {
    if (!app.pdfInLightbox) return false;
    if (app.pdfDocument && app.pdfDocument.numPages) {
      const nextPage = app.pdfPageNumber + dir;
      if (nextPage >= 1 && nextPage <= app.pdfDocument.numPages) {
        app.pdfPageNumber = nextPage;
        if (app.pdfStage) {
          if (dir < 0 && app.pdfFitMode === 'width') {
            if ('pdfScrollToBottomOnRender' in app) app.pdfScrollToBottomOnRender = true;
          } else {
            app.pdfStage.scrollTop = 0;
          }
        }
        resetImageView();
        updatePdfNavState();
        renderPdfPage();
        return true;
      }
    }
    if (allowMediaFallback && app.filesWrap && mediaList('image').length > 1) {
      navigateMedia('image', dir);
      return true;
    }
    return false;
  }

  async function renderPdfPage() {
    const win = app.window || window;
    const log = app.console || console;
    if (!app.pdfDocument || !app.pdfStage || app.pdfStage.hidden) return;
    const renderVersion = ++app.pdfRenderVersion;
    const targetPage = app.pdfPageNumber;
    updatePdfNavState();
    while (app.pdfRenderTask) {
      const prevTask = app.pdfRenderTask;
      try { prevTask.cancel(); } catch (_) {}
      try { await prevTask.promise; } catch (_) {}
      if (app.pdfRenderTask === prevTask) app.pdfRenderTask = null;
      if (renderVersion !== app.pdfRenderVersion || !app.pdfDocument || !app.pdfStage || app.pdfStage.hidden) return;
    }
    let renderTask = null;
    try {
      const page = await app.pdfDocument.getPage(targetPage);
      while (app.pdfRenderTask) {
        const prevTask = app.pdfRenderTask;
        try { prevTask.cancel(); } catch (_) {}
        try { await prevTask.promise; } catch (_) {}
        if (app.pdfRenderTask === prevTask) app.pdfRenderTask = null;
      }
      if (renderVersion !== app.pdfRenderVersion || !app.pdfDocument || !app.pdfStage || app.pdfStage.hidden) return;
      const baseViewport = page.getViewport({ scale: 1 });
      const stageStyle = win.getComputedStyle(app.pdfStage);
      const width = Math.max(1, app.pdfStage.clientWidth - parseFloat(stageStyle.paddingLeft) - parseFloat(stageStyle.paddingRight));
      const height = Math.max(1, app.pdfStage.clientHeight - parseFloat(stageStyle.paddingTop) - parseFloat(stageStyle.paddingBottom));
      const fitScale = app.pdfFitMode === 'page'
        ? Math.min(width / baseViewport.width, height / baseViewport.height)
        : width / baseViewport.width;
      const scale = app.pdfFitMode ? fitScale : app.pdfScale;
      const cssViewport = page.getViewport({ scale: scale });
      const maxPixels = 12 * 1024 * 1024;
      const pixelRatio = Math.max(0.5, Math.min(2, win.devicePixelRatio || 1, Math.sqrt(maxPixels / (cssViewport.width * cssViewport.height))));
      const renderViewport = page.getViewport({ scale: scale * pixelRatio });
      app.pdfCanvas.width = Math.ceil(renderViewport.width);
      app.pdfCanvas.height = Math.ceil(renderViewport.height);
      app.pdfCanvas.style.width = cssViewport.width + 'px';
      app.pdfCanvas.style.height = cssViewport.height + 'px';
      const context = app.pdfCanvas.getContext('2d', { alpha: false });
      context.fillStyle = '#fff';
      context.fillRect(0, 0, app.pdfCanvas.width, app.pdfCanvas.height);
      renderTask = page.render({ canvasContext: context, viewport: renderViewport });
      app.pdfRenderTask = renderTask;
      await renderTask.promise;
      if (renderVersion === app.pdfRenderVersion) {
        updatePdfNavState();
        if (app.pdfScrollToBottomOnRender && app.pdfStage) {
          app.pdfScrollToBottomOnRender = false;
          app.pdfStage.scrollTop = Math.max(0, app.pdfStage.scrollHeight - app.pdfStage.clientHeight);
        }
      }
    } catch (error) {
      if (renderVersion !== app.pdfRenderVersion) return;
      if (error && (error.name === 'RenderingCancelledException' || /cancelled|multiple render/i.test(error.message || ''))) return;
      log.warn('PDF page render failed', error);
      if (app.pdfInLightbox && app.lightbox.classList.contains('show') && targetPage === 1 && !app.pdfCanvas.width) {
        fallbackPdfToDrive(app.lbImg.dataset.fid, app.vidTitle.textContent);
      }
    } finally {
      if (renderTask && app.pdfRenderTask === renderTask) app.pdfRenderTask = null;
    }
  }

  async function openPdfBlob(blob, id, session) {
    const log = app.console || console;
    app.pdfInLightbox = true;
    app.lightbox.dataset.viewer = 'pdf';
    app.lbImg.style.display = 'none';
    app.pdfStage.hidden = false;
    app.pdfControls.hidden = false;
    app.pdfPageNumber = 1;
    app.pdfFitMode = 'page';
    if (typeof updatePdfFitButtonState === 'function') updatePdfFitButtonState();
    pdfLoadingState(true, 'กำลังเตรียมหน้า PDF…');
    try {
      const pdfjs = await loadPdfLibrary();
      if (session !== app.mediaSession || !app.lightbox.classList.contains('show')) return;
      const docSource = blob && typeof blob.arrayBuffer === 'function' ? { data: await blob.arrayBuffer() } : { url: app.currentDocUrl };
      if (session !== app.mediaSession || !app.lightbox.classList.contains('show')) return;
      const loadingTask = pdfjs.getDocument(docSource);
      const loadedDocument = await loadingTask.promise;
      if (session !== app.mediaSession || !app.lightbox.classList.contains('show')) { Promise.resolve(loadedDocument.destroy()).catch(function () {}); return; }
      app.pdfDocument = loadedDocument;
      updatePdfNavState();
      pdfLoadingState(false);
      await renderPdfPage();
    } catch (error) {
      if (session !== app.mediaSession || !app.lightbox.classList.contains('show')) return;
      log.warn('PDF.js viewer unavailable; falling back to Google preview', error);
      fallbackPdfToDrive(id, app.vidTitle.textContent);
    }
  }

  function pdfLoadingState(loading, message) {
    if (loading) {
      app.pdfLoadingText.textContent = message || 'กำลังโหลด PDF…';
      app.pdfLoading.hidden = false;
    } else {
      app.pdfLoading.hidden = true;
    }
  }

  function fitPdfScale(page) {
    const win = app.window || window;
    const viewport = page.getViewport({ scale: 1 });
    const style = win.getComputedStyle(app.pdfStage);
    const width = app.pdfStage.clientWidth - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight);
    const height = app.pdfStage.clientHeight - parseFloat(style.paddingTop) - parseFloat(style.paddingBottom);
    return Math.min(Math.max(1, width) / viewport.width, Math.max(1, height) / viewport.height);
  }

  function zoomPdf(multiplier) {
    if (!app.pdfDocument) return;
    app.pdfDocument.getPage(app.pdfPageNumber).then(function (page) {
      const baseScale = app.pdfFitMode ? fitPdfScale(page) : app.pdfScale;
      app.pdfScale = Math.min(4, Math.max(0.25, baseScale * multiplier));
      app.pdfFitMode = null;
      if (typeof updatePdfFitButtonState === 'function') updatePdfFitButtonState();
      resetImageView();
      renderPdfPage();
    });
  }

  function fallbackPdfToDrive(id, name) {
    if (app.lightbox.classList.contains('show')) closeLightbox();
    openDocument(id, name, 'application/pdf', true);
  }

  function openPdfDocument(id, name, mimeType) {
    const doc = app.document || document;
    const urlApi = app.URL || URL;
    if (app.videoModal.classList.contains('show')) app.closeVideo();
    if (app.lightbox.classList.contains('show')) closeLightbox();
    app.mediaPreviousOverflow = doc.body.style.overflow;
    app.resetMediaPlayback();
    const session = app.mediaSession;
    const auth = app.authParams();
    app.vidTitle.textContent = name || 'PDF';
    const lbTitleEl = doc.getElementById('lbTitle');
    if (lbTitleEl) lbTitleEl.textContent = name || 'PDF';
    app.vidOpenTab.href = 'https://drive.google.com/file/d/' + encodeURIComponent(id) + '/view';
    app.currentMediaIndex = -1;
    app.currentMediaKind = 'pdf';
    app.lbImg.dataset.fid = id;
    app.lbImg.style.display = 'none';
    app.lbImg.src = '';
    setImageControlsVisible(true);
    cancelImageTap();
    resetImageView();
    app.pdfStage.hidden = false;
    app.pdfControls.hidden = false;
    app.pdfInLightbox = true;
    app.lightbox.dataset.viewer = 'pdf';
    app.lightbox.classList.add('show');
    app.lightbox.setAttribute('aria-hidden', 'false');
    doc.body.style.overflow = 'hidden';
    app.pdfPageNumber = 1;
    app.pdfFitMode = 'page';
    if (typeof updatePdfFitButtonState === 'function') updatePdfFitButtonState();
    pdfLoadingState(true, 'กำลังโหลด PDF…');
    updatePdfNavState();
    updateLbCount();
    if (auth.mode === 'none') { fallbackPdfToDrive(id, name); return; }
    const url = 'https://www.googleapis.com/drive/v3/files/' + encodeURIComponent(id) + '?alt=media' + (auth.mode === 'key' ? '&key=' + encodeURIComponent(app.apiKey) : '');
    const headers = auth.mode === 'bearer' ? { Authorization: 'Bearer ' + app.accessToken } : {};
    app.getBlobCached(app.origCacheKey(id), url, headers, function (event) {
      if (session !== app.mediaSession || !event.lengthComputable) return;
      pdfLoadingState(true, 'กำลังโหลด PDF… ' + Math.round(event.loaded / event.total * 100) + '%');
    }).then(function (blob) {
      if (session !== app.mediaSession || !app.lightbox.classList.contains('show')) return;
      revokeCurrentDoc();
      app.currentDocUrl = urlApi.createObjectURL(blob);
      openPdfBlob(blob, id, session);
    }).catch(function () {
      if (session !== app.mediaSession || !app.lightbox.classList.contains('show')) return;
      fallbackPdfToDrive(id, name);
    });
  }

  function revokeCurrentDoc() {
    const urlApi = app.URL || URL;
    if (app.currentDocUrl) {
      urlApi.revokeObjectURL(app.currentDocUrl);
      app.currentDocUrl = null;
    }
  }

  function openDocument(id, name, mimeType, forceDrivePreview) {
    const doc = app.document || document;
    const win = app.window || (typeof window !== "undefined" ? window : null);
    const urlApi = app.URL || URL;
    const isPdf = !forceDrivePreview && (String(mimeType || '').toLowerCase().split(';')[0].trim() === 'application/pdf' || /\.pdf$/i.test(name || ''));
    if (isPdf) { openPdfDocument(id, name, mimeType); return; }
    if (app.lightbox.classList.contains("show")) closeLightbox();
    const video = win && (win.GDVVideo || (win.GDVVideoApi && win.GDVVideoApi.video));
    if (video && typeof video.suspend === 'function') {
      video.suspend();
    } else {
      if (!app.videoModal.classList.contains("show")) app.mediaPreviousOverflow = doc.body.style.overflow;
      app.resetMediaPlayback();
      app.vidCurrentId = null;
    }
    app.vidFrame.setAttribute('allow', 'autoplay; encrypted-media; fullscreen');
    app.vidFrame.setAttribute('allowfullscreen', '');
    const session = app.mediaSession;
    app.lbImg.dataset.fid = id;
    app.currentMediaIndex = -1;
    app.currentMediaKind = "pdf";
    doc.body.style.overflow = "hidden";
    app.vidTitle.textContent = name || "เอกสาร";
    app.vidOpenTab.href = "https://drive.google.com/file/d/" + encodeURIComponent(id) + "/view";
    app.vidPlayer.pause();
    app.vidPlayer.removeAttribute("src");
    app.vidPlayer.style.display = "none";
    app.vidLoading.classList.remove("show");
    app.vidFrame.style.display = "block";
    revokeCurrentDoc();

    // ใช้ blob + iframe เปิดเอกสารผ่าน alt=media เฉพาะกรณีไม่ได้บังคับพรีวิวและไม่ใช่ไฟล์ Office/Google Docs/HTML/SVG
    const normalizedMime = String(mimeType || "").toLowerCase().split(";")[0].trim();
    const isActiveWebContent =
      normalizedMime === "text/html" ||
      normalizedMime === "application/xhtml+xml" ||
      normalizedMime === "image/svg+xml" ||
      /\.(?:x?html?|svg)$/i.test(name || "");
    const isOfficeOrGoogleDoc =
      normalizedMime.indexOf("application/vnd.openxmlformats-officedocument.") === 0 ||
      normalizedMime.indexOf("application/vnd.google-apps.") === 0 ||
      normalizedMime === "application/msword" ||
      normalizedMime === "application/vnd.ms-excel" ||
      normalizedMime === "application/vnd.ms-powerpoint" ||
      /\.(?:docx?|xlsx?|pptx?)$/i.test(name || "");
    const auth = app.authParams();
    if (!forceDrivePreview && !isOfficeOrGoogleDoc && !isActiveWebContent && auth.mode !== "none") {
      const url = "https://www.googleapis.com/drive/v3/files/" + encodeURIComponent(id) + "?alt=media" +
        (auth.mode === "key" ? "&key=" + encodeURIComponent(app.apiKey) : "");
      const headers = auth.mode === "bearer" ? { Authorization: "Bearer " + app.accessToken } : {};
      app.vidLoading.classList.add("show");
      app.vidLoadingText.textContent = "กำลังโหลดเอกสาร…";
      app.vidProgressBar.style.width = "0%";
      app.getBlobCached(app.origCacheKey(id), url, headers,
        function (e) {
          if (session !== app.mediaSession) return;
          if (e.lengthComputable) {
            app.vidProgressBar.style.width = Math.round(e.loaded / e.total * 100) + "%";
            app.vidLoadingText.textContent = "กำลังโหลดเอกสาร… " + Math.round(e.loaded / e.total * 100) + "%";
          }
        })
        .then(function (blob) {
          if (session !== app.mediaSession) return;
          app.vidLoading.classList.remove("show");
          revokeCurrentDoc();
          app.currentDocUrl = urlApi.createObjectURL(blob);
          app.vidFrame.src = app.currentDocUrl;
        })
        .catch(function () { if (session !== app.mediaSession) return; app.vidLoading.classList.remove("show"); fallbackDocIframe(id); });
    } else {
      fallbackDocIframe(id);
    }
    app.videoModal.classList.add("show");
    app.videoModal.setAttribute("aria-hidden", "false");
  }

  function fallbackDocIframe(id) {
    app.vidLoading.classList.remove("show");
    resetPdfViewer();
    app.vidFrame.style.display = "block";
    revokeCurrentDoc();
    app.vidFrame.src = "https://drive.google.com/file/d/" + encodeURIComponent(id) + "/preview";
  }

  app.media = {
    mediaList,
    navigateMedia,
    openLightbox,
    loadOriginalImage,
    prefetchNextImage,
    fallbackImage,
    toggleLightboxFullscreen,
    closeLightbox,
    updateLbCount,
    clampImageScale,
    clampImagePan,
    applyImageView,
    resetImageView,
    imageGestureMode,
    swipeNavigateFor,
    swipeNavigateVerticalFor,
    setImageControlsVisible,
    cancelImageTap,
    handleImageTap,
    attachPersonalButtons,
    fallbackIframe,
    resetPdfViewer,
    updatePdfFitButtonState,
    togglePdfFitMode,
    handlePdfWheel,
    loadPdfLibrary,
    updatePdfNavState,
    stepPdfPage,
    renderPdfPage,
    openPdfBlob,
    pdfLoadingState,
    fitPdfScale,
    zoomPdf,
    fallbackPdfToDrive,
    openPdfDocument,
    revokeCurrentDoc,
    openDocument,
    fallbackDocIframe
  };

  const lbDoc = app.document || (typeof document !== "undefined" ? document : null);
  if (lbDoc && typeof lbDoc.addEventListener === "function") {
    lbDoc.addEventListener("keydown", function (ev) {
      if (ev.key !== "Tab" || !app.lightbox || !app.lightbox.classList || !app.lightbox.classList.contains("show")) return;
      const list = lightboxFocusable(app.lightbox);
      if (!list.length) { ev.preventDefault(); return; }
      const first = list[0], last = list[list.length - 1], cur = lbDoc.activeElement;
      if (!app.lightbox.contains(cur)) { ev.preventDefault(); first.focus(); }
      else if (ev.shiftKey && cur === first) { ev.preventDefault(); last.focus(); }
      else if (!ev.shiftKey && cur === last) { ev.preventDefault(); first.focus(); }
    }, true);
  }

  // Keep the production browser script classic/no-bundler, while allowing Node
  // tests to require this module directly and inspect its public API.
  if (typeof module !== "undefined" && module.exports) module.exports = app.media;
})();
