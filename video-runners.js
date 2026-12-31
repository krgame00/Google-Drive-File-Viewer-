// video-runners.js — Stream & Download Runners for Google Drive File Viewer
// Contains:
//   - TIMEOUTS, WORKER_URL, EXPECTED_WORKER_REV
//   - createPublicStreamRunner (public proxy, direct usercontent, api key)
//   - createVideoBlobRunner (whole-file blob download, parallel chunks, OPFS)
//   - createVideoSourceRunner (video src setter, canplay/error listeners, timeout)

(function () {
"use strict";

const TIMEOUTS = Object.freeze({
  cacheRaceMs: 350,
  bufferingMs: 2000,
  vlcHintMs: 3500,
  workerRegisterMs: 12000,
  probeMs: 8000,
  genericMs: 12000,
  slowMs: 15000,
  bearerMs: 60000,
  workerMs: 65000,
  blobPlaybackMs: 120000,
});

const WORKER_URL = 'https://google-drive-file-viewer.missnlpp9.workers.dev/';
const EXPECTED_WORKER_REV = '2026-12-31-r6';

// Live scope: test stubs (deps) win, then module fallbacks, then globals.
function createScope(deps, fallbacks) {
  return new Proxy({}, {
    get(t, key) {
      if (deps && key in deps) return deps[key];
      if (fallbacks && key in fallbacks) return fallbacks[key];
      return globalThis[key];
    },
    set(t, key, value) {
      if (deps) deps[key] = value;
      return true;
    }
  });
}

function createPublicStreamRunner(deps, fallbacks) {
  const s = createScope(deps, fallbacks);
  // Deps-only test invocations omit the fallbacks, so default the trace to a no-op.
  const traceVideoEvent = (deps && typeof deps.traceVideoEvent === 'function') ? deps.traceVideoEvent
    : (fallbacks && typeof fallbacks.traceVideoEvent === 'function') ? fallbacks.traceVideoEvent
    : function () {};

  return function tryPublicStream(id, onFail, googleOnly = false) {
    s.revokeCurrentVideo();
    // Public download sources may not expose CORS headers.
    s.vidPlayer.removeAttribute('crossorigin');
    s.vidPlayer.style.display = "block";
    const session = s.mediaSession;
    const active = function () { return session === s.mediaSession && id === s.vidCurrentId && s.videoModal.classList.contains('show'); };
    // Public proxy only; no account credentials are sent to Cloudflare.
    const notes = [];
    let publicError = null;
    const note = function (label, reason, diagnostic) {
      notes.push(label + ': ' + (reason === 'timeout' ? 'หมดเวลา' : diagnostic || reason));
      traceVideoEvent('fail', label + ': ' + (reason === 'timeout' ? 'หมดเวลา' : diagnostic || reason));
    };
    const fail = function () {
      if (onFail) { onFail(notes); return; }
      const routeNotes = notes.length ? ' (' + notes.join(' · ') + ')' : '';
      s.showStreamFailure('แหล่งสตรีมสาธารณะเล่นไฟล์นี้ไม่ได้ ลองเชื่อมต่อ Google โหลดทั้งไฟล์ หรือเลือกใช้พรีวิว Google' + routeNotes);
      if (publicError) { s.setVideoStatus('error', publicError + routeNotes); return; }
      const failSession = s.mediaSession, attempt = s.videoAttempt;
      s.probePublicStreamError(id).then(function (message) {
        if (!message || failSession !== s.mediaSession || attempt !== s.videoAttempt || id !== s.vidCurrentId || !s.videoModal.classList.contains('show')) return;
        s.setVideoStatus('error', message + routeNotes);
      });
    };
    const sources = [];
    if (!googleOnly) {
      const metaObj = typeof s.fileMetaOf === 'function' ? s.fileMetaOf(id) : null;
      const metaSize = Number(metaObj && metaObj.size) || 0;
      const sizeHint = metaSize > 8388608 ? '&size=' + metaSize : '';
      sources.push({route:'worker', label:'worker', url: WORKER_URL + '?id=' + encodeURIComponent(id) + '&continuous=1' + sizeHint});
    }
    sources.push({route:'usercontent', label:'ลิงก์ตรง', url:'https://drive.usercontent.google.com/download?id=' + encodeURIComponent(id) + '&export=download&confirm=t'});
    if (s.apiKey) sources.push({route:'key', label:'API key', url:'https://www.googleapis.com/drive/v3/files/' + encodeURIComponent(id) + '?alt=media&key=' + s.apiKey});
    else notes.push('API key: ไม่ได้ตั้งค่า');
    const preferred = s.preferredPlaybackRoute(id);
    if (s.routeCooldown) {
      const mode = s.accessToken ? 'signedin' : 'public';
      for (let i = sources.length - 1; i >= 0; i--) {
        if (s.routeCooldown.blocked(id, mode, sources[i].route)) {
          notes.push(sources[i].label + ': เพิ่งเล่นไม่สำเร็จ กดลองเล่นใหม่เพื่อลองอีกครั้ง');
          sources.splice(i, 1);
        }
      }
    }
    const orderedSources = s.prioritizePlaybackSource(sources, preferred);
    function next() {
      if (!active()) return;
      const source = orderedSources.shift();
      if (!source) { fail(); return; }
      const play = function () {
        if (!active()) return;
        // The Worker may need most of its 60s upstream budget to fetch an 8 MiB range.
        // Do not let the player abandon that request at the generic 12s source timeout.
        const timeoutMs = source.route === 'worker' ? TIMEOUTS.workerMs : TIMEOUTS.genericMs;
        s.tryVideoSrc(source.url, function (reason, diagnostic) { note(source.label, reason, diagnostic); next(); }, timeoutMs, source.route);
      };
      if (source.route !== 'key') { play(); return; }
      // Bounded API probe skips confirmed permission/quota failures before creating a player request.
      const probeAttempt = s.videoAttempt;
      s.probePublicStreamError(id).then(function (message) {
        if (!active() || probeAttempt !== s.videoAttempt) return;
        if (message) {
          publicError = message;
          if (s.routeCooldown) s.routeCooldown.fail(id, s.accessToken ? 'signedin' : 'public', source.route);
          note(source.label, 'upstream', message);
          next();
        } else {
          play();
        }
      });
    }
    next();
  };
}

function createVideoBlobRunner(deps, fallbacks) {
  const s = createScope(deps, fallbacks);

  return function loadVideoAsBlob(id, onGiveUp, priorNotes) {
    // ทางแก้เมื่อเบราว์เซอร์ (เช่น Brave) บล็อก fetch ข้ามโดเมนจาก service worker:
    // หน้าเว็บดึงไฟล์เต็มเป็น blob ด้วย Bearer เอง พร้อมเริ่มเล่นส่วนต้นทันทีที่พร้อม (ดูระหว่างโหลดทั้งไฟล์)
    // onGiveUp = เรียกเมื่อขั้นโหลดทั้งไฟล์ล้มทุกทาง เพื่อให้ผู้เรียกวินิจฉัยต่อได้
    // priorNotes = บันทึกการลองแหล่งก่อนหน้า แนบไปกับข้อความล้มเพื่อให้เห็นภาพรวม
    const prior = priorNotes && priorNotes.length ? ' การลองสำรองก่อนหน้า: ' + priorNotes.join(' · ') : '';
    if (!id || id !== s.vidCurrentId || !s.videoModal.classList.contains('show')) return;
    const auth = s.authParams();
    if (auth.mode === 'none' && !(Number(s.fileMetaOf(id) && s.fileMetaOf(id).size) > 0)) {
      s.showStreamFailure('ต้องลงชื่อเข้าใช้หรือตั้งค่า API key ก่อนจึงจะโหลดทั้งไฟล์ได้' + prior);
      if (onGiveUp) onGiveUp();
      return;
    }
    s.cancelVideoBlobTransfer();
    s.cancelVideoAttempt();
    const AbortCtor = s.AbortController;
    const transfer = s.videoBlobTransfer = {
      id: id,
      session: s.mediaSession,
      startedAt: Date.now(),
      controller: new AbortCtor(),
      previewStarted: false,
      previewUrl: null,
      previewChunks: 0,
      waitingForMore: false,
      finished: false,
      resumeTime: 0,
      wasPaused: false,
      lastLoaded: 0,
      lastTotal: 0
    };
    const cacheScope = typeof s.videoCacheScope === 'function' ? s.videoCacheScope() : null;
    const cacheMeta = s.fileMetaOf(id);
    const active = function () { return s.videoBlobTransfer === transfer && transfer.session === s.mediaSession && id === s.vidCurrentId && s.videoModal.classList.contains('show'); };
    const revokePreviewUrl = function () {
      const urlApi = s.URL;
      if (transfer.previewUrl && urlApi && typeof urlApi.revokeObjectURL === 'function') {
        try { urlApi.revokeObjectURL(transfer.previewUrl); } catch (_) {}
      }
      transfer.previewUrl = null;
    };
    const resetProgressivePreview = function () {
      revokePreviewUrl();
      if (transfer.previewStarted) {
        transfer.previewStarted = false;
        transfer.previewChunks = 0;
        transfer.waitingForMore = false;
        s.vidPlayer.oncanplay = null;
        s.vidPlayer.onerror = null;
        s.vidPlayer.onended = null;
        s.vidPlayer.onloadedmetadata = null;
        s.vidPlayer.ontimeupdate = null;
        s.vidPlayer.pause();
        s.vidPlayer.removeAttribute('src');
        s.vidPlayer.load();
        s.vidPlayer.style.display = 'none';
      }
    };
    const isPlayableStreamHeader = function (head) {
      if (!head || head.length < 4) return false;
      const webm = head[0] === 26 && head[1] === 69 && head[2] === 223 && head[3] === 163;
      if (webm) return true;
      const mp4 = head.length >= 8 && head[4] === 102 && head[5] === 116 && head[6] === 121 && head[7] === 112;
      if (mp4 && typeof s.readMp4CodecInfo === 'function') {
        const info = s.readMp4CodecInfo(head);
        return !!(info && info.playable);
      }
      return false;
    };
    const doc = s.document;
    const btn = doc.getElementById('vidBlob');
    const cancel = doc.getElementById('vidCancelBlob');
    const minBlob = doc.getElementById('vidMinimizeBlob');
    const turboBtn = doc.getElementById('vidTurboBlob');
    if (btn) btn.disabled = true;
    if (cancel) cancel.hidden = false;
    if (minBlob) minBlob.hidden = false;
    if (turboBtn) { turboBtn.hidden = false; s.updateTurboUI(); }
    s.vidPlayer.pause(); s.vidPlayer.removeAttribute('src'); s.vidPlayer.load(); s.vidPlayer.style.display = 'none';
    s.vidFrame.src = 'about:blank'; s.vidFrame.style.display = 'none'; s.vidFrame.removeAttribute('data-video-preview');
    s.previewAspect = null; s.vidPlayer.playerAspect = null; s.applyVideoAspect();
    s.setVideoStatus('loading', 'กำลังโหลดทั้งไฟล์แทนการสตรีม (ใช้เน็ตตามขนาดไฟล์)…');
    s.renderVideoBlobProgress(0, 0);
    const directUrl = 'https://www.googleapis.com/drive/v3/files/' + encodeURIComponent(id) + '?alt=media' + (auth.mode === 'key' ? '&key=' + encodeURIComponent(s.apiKey) : '');
    const directHeaders = auth.mode === 'bearer' ? { Authorization: 'Bearer ' + s.accessToken } : {};
    const directRoute = auth.mode === 'bearer' ? 'bearer' : 'key';
    const directBlocked = !!(s.routeCooldown && s.routeCooldown.blocked(id, s.accessToken ? 'signedin' : 'public', directRoute));
    const turbo = s.isDownloadTurboEnabled();
    const directConcurrency = turbo ? 8 : 4;
    const workerConcurrency = turbo ? 8 : 4;
    const directSource = {
      note: turbo ? ' (⚡ สปีดสูงสุด 8 ท่อ)' : '',
      url: directUrl,
      headers: directHeaders,
      rangeOpts: {chunk: 8388608, limit: directConcurrency, retries: 2, priority: 'high'}
    };
    const workerSource = {
      note: ' (ผ่านเซิร์ฟเวอร์สำรอง' + (turbo ? ' 8 ท่อ' : ' 4 ท่อ') + ')',
      url: WORKER_URL + '?id=' + encodeURIComponent(id) + '&continuous=1',
      headers: {},
      rangeOpts: {chunk: 4194304, limit: workerConcurrency, retries: 3, priority: 'high'}
    };
    // หากแหล่งตรงเพิ่งติดโควตา ให้ข้ามไปเริ่มดึงผ่าน Worker ทันทีโดยไม่ต้องรอติด 403 ซ้ำ
    const sources = auth.mode === 'none' ? [workerSource] : (directBlocked ? [workerSource, directSource] : [directSource, workerSource]);
    const progressBlob = function (loaded, total, pipes) {
      transfer.lastLoaded = loaded;
      transfer.lastTotal = total;
      if (active()) s.renderVideoBlobProgress(loaded, total, pipes);
    };
    const mountProgressiveSlice = function (sliceParts, sliceCount, mimeType, hasMoreGetter) {
      if (!active() || transfer.finished || sliceCount <= transfer.previewChunks) return;
      if (transfer.previewStarted) {
        const cur = Number(s.vidPlayer.currentTime);
        if (Number.isFinite(cur) && cur > 0) transfer.resumeTime = cur;
      }
      const BlobCtor = s.Blob;
      const urlApi = s.URL;
      const partialBlob = new BlobCtor(sliceParts, {type: mimeType || 'video/mp4'});
      const prevUrl = transfer.previewUrl;
      const nextPreviewUrl = urlApi.createObjectURL(partialBlob);
      transfer.previewUrl = nextPreviewUrl;
      transfer.previewChunks = sliceCount;
      transfer.previewStarted = true;
      transfer.waitingForMore = false;
      if (prevUrl && urlApi && typeof urlApi.revokeObjectURL === 'function') {
        try { urlApi.revokeObjectURL(prevUrl); } catch (_) {}
      }
      s.vidPlayer.removeAttribute('crossorigin');
      s.vidPlayer.removeAttribute('poster');
      s.vidPlayer.style.display = 'block';
      if (transfer.lastLoaded > 0) s.renderVideoBlobProgress(transfer.lastLoaded, transfer.lastTotal);
      const advanceIfMore = function () {
        if (!active() || transfer.finished || transfer.previewUrl !== nextPreviewUrl) return;
        const cur = Number(s.vidPlayer.currentTime);
        if (Number.isFinite(cur) && cur > 0) transfer.resumeTime = cur;
        if (!hasMoreGetter()) {
          transfer.waitingForMore = true;
          if (s.vidLoading && s.vidLoading.classList) s.vidLoading.classList.add('show');
        }
      };
      s.vidPlayer.onloadedmetadata = function () {
        if (!active() || transfer.finished || transfer.previewUrl !== nextPreviewUrl) return;
        try { s.applyNativeVideoAspect(); } catch (_) {}
      };
      s.vidPlayer.oncanplay = function () {
        if (!active() || transfer.finished || transfer.previewUrl !== nextPreviewUrl) return;
        try { s.applyNativeVideoAspect(); } catch (_) {}
        if (s.vidLoading && s.vidLoading.classList) s.vidLoading.classList.remove('show');
        const fallbackResume = typeof s.videoResumePos !== 'undefined' ? Number(s.videoResumePos) || 0 : 0;
        const targetTime = transfer.resumeTime > 0 ? transfer.resumeTime : fallbackResume;
        if (targetTime > 0) {
          try { s.vidPlayer.currentTime = targetTime; } catch (_) {}
          transfer.resumeTime = 0;
        }
        if (!transfer.wasPaused && typeof s.vidPlayer.play === 'function') {
          Promise.resolve(s.vidPlayer.play()).catch(function () {});
        }
      };
      s.vidPlayer.ontimeupdate = function () {
        if (!active() || transfer.finished || transfer.previewUrl !== nextPreviewUrl) return;
        const cur = Number(s.vidPlayer.currentTime);
        if (Number.isFinite(cur) && cur > 0) transfer.resumeTime = cur;
        if (s.vidPlayer.buffered && s.vidPlayer.buffered.length > 0) {
          try {
            const bufEnd = s.vidPlayer.buffered.end(s.vidPlayer.buffered.length - 1);
            if (bufEnd > 0 && cur >= bufEnd - 1.2) {
              transfer.wasPaused = !!s.vidPlayer.paused;
              hasMoreGetter();
            }
          } catch (_) {}
        }
      };
      s.vidPlayer.onended = advanceIfMore;
      s.vidPlayer.onerror = advanceIfMore;
      s.vidPlayer.preload = 'auto';
      s.vidPlayer.src = nextPreviewUrl;
    };
    const loadSingle = function () {
      resetProgressivePreview();
      let singleStreamable = null;
      const onSingleChunk = function (chunks, loaded, total, mimeType) {
        if (!active() || transfer.finished || (total > 0 && loaded >= total)) return;
        if (singleStreamable === null && loaded >= 65536) {
          const cap = Math.min(loaded, 1048576);
          const head = new Uint8Array(cap);
          let offset = 0;
          for (let i = 0; i < chunks.length && offset < cap; i++) {
            const part = chunks[i];
            const take = Math.min(part.byteLength, cap - offset);
            head.set(part.subarray(0, take), offset);
            offset += take;
          }
          singleStreamable = isPlayableStreamHeader(head);
        }
        if (singleStreamable && loaded >= 2097152 && (!transfer.previewStarted || transfer.waitingForMore)) {
          mountProgressiveSlice(chunks.slice(), chunks.length, mimeType, function () {
            if (chunks.length > transfer.previewChunks) {
              mountProgressiveSlice(chunks.slice(), chunks.length, mimeType, function () { return false; });
              return true;
            }
            return false;
          });
        }
      };
      return s.fetch(directUrl, { headers: directHeaders, signal: transfer.controller.signal })
        .then(function (res) {
          if (!active()) { transfer.controller.abort(); const error = new Error('Cancelled'); error.name = 'AbortError'; throw error; }
          if (!res.ok) throw new Error('HTTP ' + res.status);
          return s.readVideoBlobResponse(res, transfer.controller.signal, progressBlob, onSingleChunk);
        });
    };
    const size = Number(s.fileMetaOf(id).size);
    const attemptParallel = function (source) {
      // เบราว์เซอร์ที่รองรับ OPFS จะเขียนทุกช่วงลงดิสก์ระหว่างโหลด แล้วเล่นจากไฟล์บนดิสก์
      // พร้อมเปิดเล่นส่วนต้น (Contiguous Prefix Blob) ทันทีที่ส่วนหัวพร้อม โดยไม่ต้องรอโหลดครบ 100%
      resetProgressivePreview();
      const MAX_PREVIEW_CHUNKS = 16;
      const prefixParts = [];
      let contiguousCount = 0;
      let completedCount = 0;
      let streamablePrefix = null;
      let detectedMime = 'video/mp4';
      const tryMountPrefix = function () {
        if (!active() || transfer.finished || !streamablePrefix || contiguousCount < 1) return false;
        if (contiguousCount <= transfer.previewChunks) return false;
        mountProgressiveSlice(prefixParts.slice(0, contiguousCount), contiguousCount, detectedMime, tryMountPrefix);
        return true;
      };
      const handleChunkReady = function (index, start, chunk, totalChunks, mimeType) {
        completedCount++;
        if (mimeType) detectedMime = mimeType;
        if (index < MAX_PREVIEW_CHUNKS) {
          prefixParts[index] = chunk;
          while (contiguousCount < MAX_PREVIEW_CHUNKS && prefixParts[contiguousCount]) {
            contiguousCount++;
          }
        }
        if (completedCount >= totalChunks) return;
        if (index === 0 && streamablePrefix === null && chunk && typeof chunk.slice === 'function') {
          streamablePrefix = false;
          Promise.resolve(chunk.slice(0, Math.min(chunk.size || 0, 1048576)).arrayBuffer()).then(function (buf) {
            if (!active() || transfer.finished || completedCount >= totalChunks) return;
            streamablePrefix = isPlayableStreamHeader(new Uint8Array(buf));
            if (streamablePrefix) tryMountPrefix();
          }).catch(function () {});
        } else if (streamablePrefix === true && (!transfer.previewStarted || transfer.waitingForMore)) {
          tryMountPrefix();
        }
      };
      const rangeOpts = Object.assign({}, source.rangeOpts, {onChunkReady: handleChunkReady});
      return s.openVideoTempWriter().then(function (temp) {
        const assembled = s.readVideoBlobRanges(source.url, source.headers, size, transfer.controller.signal, progressBlob,
          temp ? function (index, start, chunk) { return temp.write(chunk, start); } : null, rangeOpts);
        return temp
          ? assembled.then(function () {
              // Do not commit a completed temp file after the player was closed or switched to another file.
              if (transfer.controller.signal.aborted || !active()) {
                const error = new Error('Cancelled'); error.name = 'AbortError'; throw error;
              }
              return temp.done();
            })
            .catch(function (err) { return Promise.resolve(temp.stop()).catch(function () {}).then(function () { throw err; }); })
          : assembled;
      });
    };
    const load = size > 2 * 8388608 ? function () {
      let index = 0;
      const tryNext = function () {
        if (!active()) return Promise.reject(Object.assign(new Error('Cancelled'), {name: 'AbortError'}));
        if (index >= sources.length) return loadSingle();
        const source = sources[index++];
        s.setVideoStatus('loading', 'กำลังโหลดทั้งไฟล์แทนการสตรีม (ใช้เน็ตตามขนาดไฟล์)' + source.note + '…');
        s.renderVideoBlobProgress(0, 0);
        return attemptParallel(source).catch(function (err) {
          if ((err && err.name === 'AbortError') || transfer.controller.signal.aborted || !active()) throw err;
          return tryNext();
        });
      };
      return tryNext();
    } : loadSingle;
    return load().then(async function (blob) {
        transfer.finished = true;
        if (!active()) { revokePreviewUrl(); return; }
        if (transfer.previewStarted) {
          const liveTime = Number(s.vidPlayer.currentTime);
          const nextResume = Number.isFinite(liveTime) && liveTime > 0 ? liveTime : (transfer.resumeTime > 0 ? transfer.resumeTime : 0);
          if (nextResume > 0) {
            s.videoResumePos = nextResume;
          }
        }
        revokePreviewUrl();
        const nextUrl = s.URL.createObjectURL(blob);
        s.videoBlobTransfer = null;
        if (cancel) cancel.hidden = true;
        const minBlobEnd = doc.getElementById('vidMinimizeBlob');
        if (minBlobEnd) minBlobEnd.hidden = true;
        const turboBtnEnd = doc.getElementById('vidTurboBlob');
        if (turboBtnEnd) turboBtnEnd.hidden = true;
        if (btn) btn.disabled = false;
        s.revokeCurrentVideo();
        s.currentVideoUrl = nextUrl;
        s.vidPlayer.removeAttribute('crossorigin');
        s.vidPlayer.style.display = 'block';
        s.tryVideoSrc(s.currentVideoUrl, function () { s.showStreamFailure('โหลดทั้งไฟล์แล้วแต่ยังเล่นไม่ได้ — ไฟล์อาจอยู่ในรูปแบบที่เบราว์เซอร์นี้ไม่รองรับ' + s.describeCodecSupport(s.deviceCodecSupport()) + prior); if (onGiveUp) onGiveUp(); }, TIMEOUTS.blobPlaybackMs);
        s.setVideoStatus('loading', 'โหลดทั้งไฟล์ครบแล้ว กำลังเตรียมเครื่องเล่น…');
        if (s.videoCache && cacheScope) {
          try {
            await s.videoCache.put(id, blob, cacheMeta, cacheScope);
            if (typeof s.refreshVideoCacheUI === 'function') s.refreshVideoCacheUI();
          } catch (_) {}
        }
      })
      .catch(function (err) {
        transfer.finished = true;
        if (!active()) { revokePreviewUrl(); return; }
        resetProgressivePreview();
        s.videoBlobTransfer = null;
        if (cancel) cancel.hidden = true;
        const minBlob2 = doc.getElementById('vidMinimizeBlob');
        if (minBlob2) minBlob2.hidden = true;
        const turboBtn2 = doc.getElementById('vidTurboBlob');
        if (turboBtn2) turboBtn2.hidden = true;
        if (err && err.name === 'AbortError') { if (btn) btn.disabled = false; return; }
        const blobFailMsg = err && err.message ? err.message : 'ลองใหม่อีกครั้ง';
        const blobHint = !s.accessToken && /40[13]/.test(blobFailMsg) ? ' — ลองล็อกอิน Google ก่อนแล้วกดใหม่ (ไฟล์ส่วนตัว หรือ Google จำกัดโควตาการดาวน์โหลดของคนไม่ล็อกอิน)' : '';
        s.setVideoStatus('error', 'โหลดทั้งไฟล์ไม่สำเร็จ (' + blobFailMsg + ')' + blobHint + prior);
        if (btn) btn.disabled = false;
        if (onGiveUp) onGiveUp();
      });
  };
}

function createVideoSourceRunner(deps, fallbacks) {
  const s = createScope(deps, fallbacks);
  // Deps-only test invocations omit the fallbacks, so default the trace to a no-op.
  const traceVideoEvent = (deps && typeof deps.traceVideoEvent === 'function') ? deps.traceVideoEvent
    : (fallbacks && typeof fallbacks.traceVideoEvent === 'function') ? fallbacks.traceVideoEvent
    : function () {};

  let vlcHintTimer = null;
  function clearVlcHintTimer() {
    if (vlcHintTimer === null) return;
    const win = s.window;
    const clearFn = (win && typeof win.clearTimeout === 'function') ? win.clearTimeout.bind(win)
      : (typeof s.clearTimeout === 'function' ? s.clearTimeout : null);
    if (clearFn) clearFn(vlcHintTimer);
    vlcHintTimer = null;
  }

  return function tryVideoSrc(url, onFail, timeoutMs = TIMEOUTS.genericMs, route = null) {
    clearVlcHintTimer();
    s.cancelVideoBlobTransfer();
    s.cancelVideoAttempt();
    s.vidPlayer.playerAspect = null;
    s.applyVideoAspect();
    const session = s.mediaSession;
    const attempt = s.videoAttempt;
    const playbackId = s.vidCurrentId;
    if (route && s.routeCooldown) {
      const reportFailure = onFail, mode = s.accessToken ? 'signedin' : 'public';
      onFail = function (reason, diagnostic) { s.routeCooldown.fail(playbackId, mode, route); reportFailure(reason, diagnostic); };
    }

    if (url && url.searchParams) url.searchParams.set('attempt', String(attempt));
    const UrlCtor = s.URL;
    s.vidPlayer.playbackRoute = route ? {id: s.vidCurrentId, session: session, mode: s.accessToken ? 'signedin' : 'public', route: route, url: new UrlCtor(String(url), s.location.href).href} : null;
    traceVideoEvent('route', (route || 'src') + ' เริ่ม (หมดเวลา ' + Math.round(timeoutMs / 1000) + ' วิ)');

    let done = false;
    s.vidPlayer.onloadedmetadata = function () {
      if (done || session !== s.mediaSession || attempt !== s.videoAttempt) return;
      s.applyNativeVideoAspect();
    };

    const setTimeoutFn = s.setTimeout;
    s.videoAttemptTimer = setTimeoutFn(function () {
      if (!done && session === s.mediaSession && attempt === s.videoAttempt) {
        done = true; clearVlcHintTimer(); s.cancelVideoAttempt(); s.failedVideoAttempt = attempt;
        traceVideoEvent('fail', (route || 'src') + ' หมดเวลา');
        onFail('timeout');
      }
    }, timeoutMs);

    // โหลดช้ากว่าปกติ — แจ้งเตือนหลัง 15 วินาที แต่ยังรอต่อถึงเพดานที่ตั้งไว้
    s.videoSlowTimer = setTimeoutFn(function () {
      if (!done && session === s.mediaSession && attempt === s.videoAttempt) {
        s.setVideoStatus('loading', 'โหลดนานกว่าปกติ กำลังพยายามต่อ…');
        const slowActions = s.document && s.document.getElementById ? s.document.getElementById('vidSlowActions') : null;
        if (slowActions) slowActions.style.display = 'flex';
      }
    }, TIMEOUTS.slowMs);

    // สำหรับเบราว์เซอร์จริง (มือถือ/เน็ตช้า) — แสดงทางลัด VLC / พรีวิว Google หลังหมุน 3.5 วินาที
    const win = s.window;
    if (win && win.setTimeout) {
      vlcHintTimer = win.setTimeout(function () {
        vlcHintTimer = null;
        if (!done && session === s.mediaSession && attempt === s.videoAttempt && (s.videoStatus === 'loading' || s.videoStatus === 'connecting')) {
          const slowActions = s.document && s.document.getElementById ? s.document.getElementById('vidSlowActions') : null;
          if (slowActions) slowActions.style.display = 'flex';
          s.setVideoStatus('loading', 'กำลังเตรียมข้อมูลวิดีโอ… หากหมุนนาน สามารถกด “เปิดใน VLC” หรือ “พรีวิว Google” ได้ทันที');
        }
      }, TIMEOUTS.vlcHintMs);
    }

    s.vidPlayer.onerror = function () {
      if (done || session !== s.mediaSession || attempt !== s.videoAttempt) return;
      const diagnostic = 'M' + (Number(s.vidPlayer.error && s.vidPlayer.error.code) || 0) + '/N' + (Number(s.vidPlayer.networkState) || 0) + '/R' + (Number(s.vidPlayer.readyState) || 0);
      done = true; clearVlcHintTimer(); s.cancelVideoAttempt(); s.failedVideoAttempt = attempt;
      traceVideoEvent('fail', (route || 'src') + ' media ' + diagnostic);
      onFail('media', diagnostic);
    };

    s.vidPlayer.oncanplay = function () {
      if (done || session !== s.mediaSession || attempt !== s.videoAttempt) return;
      s.applyNativeVideoAspect();
      done = true;
      clearVlcHintTimer();
      s.cancelVideoAttempt();

      // Startup succeeded; retain a separate handler for failures while watching.
      const runningAttempt = s.videoAttempt;
      s.vidPlayer.onerror = function () {
        if (session !== s.mediaSession || runningAttempt !== s.videoAttempt || playbackId !== s.vidCurrentId || !s.videoModal.classList.contains('show') || s.vidPlayer.style.display === 'none') return;
        const time = Number(s.vidPlayer.currentTime);
        if (Number.isFinite(time) && time > 2 && !s.vidPlayer.ended) { s.videoResumePos = time; s.saveVideoPos(); }
        const code = Number(s.vidPlayer.error && s.vidPlayer.error.code) || 0;
        const diagnostic = 'M' + code + '/N' + (Number(s.vidPlayer.networkState) || 0) + '/R' + (Number(s.vidPlayer.readyState) || 0);
        if (s.videoStatus !== 'error') {
          s.setVideoStatus('error', code === 2
            ? 'รับข้อมูลวิดีโอระหว่างเล่นไม่สำเร็จ กดลองใหม่เพื่อดูต่อจากตำแหน่งเดิม'
            : code === 3 ? 'เบราว์เซอร์ถอดรหัสข้อมูลวิดีโอระหว่างเล่นไม่สำเร็จ กดลองใหม่หรือใช้พรีวิว Google'
            : 'เครื่องเล่นหยุดระหว่างดู กดลองใหม่เพื่อดูต่อ หรือใช้พรีวิว Google');
        }
        s.cancelVideoAttempt(); s.failedVideoAttempt = runningAttempt;
        onFail('media', diagnostic);
      };

      s.setVideoStatus('playing');

      // กลับไปตำแหน่งที่เคยดูค้างไว้ (ถ้ามี)
      if (s.videoResumePos > 0) {
        try { s.vidPlayer.currentTime = s.videoResumePos; } catch (_) {}
      }

      s.vidPlayer.play().catch(function () {});
    };

    s.setVideoStatus('loading');
    s.vidPlayer.preload = 'auto';
    s.vidPlayer.src = url;
  };
}

const videoRunners = {
  TIMEOUTS,
  WORKER_URL,
  EXPECTED_WORKER_REV,
  createPublicStreamRunner,
  createVideoBlobRunner,
  createVideoSourceRunner
};

if (typeof window !== 'undefined') {
  window.GDVVideoRunners = videoRunners;
}

if (typeof module !== 'undefined' && module.exports) {
  module.exports = videoRunners;
}
})();
