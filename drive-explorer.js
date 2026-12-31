// drive-explorer.js — Drive Explorer IIFE
// Depends on: collections-data.js (XBEP_COLLECTION), window.GDVVideoApi (video helpers)
// Depends on: window.GDVExplorerApi (the explicit boundary to the main app)
//
// Bridge contract: all shared state/helpers are accessed explicitly through
// `app` (window.GDVExplorerApi) under strict mode. The main app therefore
// owns the state and exposes it as live accessors:
//
//   accessors (get/set)   accessToken, apiKey, clientId, tokenExpiry, tokenClient,
//                         tokenResolver, userProfile, authRestoreAttempted, authGestureHooked,
//                         navStack, driveLink, displayedFolderId, folderPositions,
//                         folderRequest, folderAbort, currentFolderId, allFiles,
//                         visibleFiles, mediaThumbs, folderCoverQueue, folderCoverActive,
//                         pdfInLightbox, vidCurrentId
//   read-only values      clientIdInput, clientIdDot, clientIdStatus, clientIdText,
//                         apiKeyInput, keyDot, keyStatus, keyStatusText,
//                         settingsHint, authBtnText, userInfo, breadcrumb, filesWrap,
//                         mobileBar, mbSearch, folderCoverCache, folderCoverObserved,
//                         folderCoverObserver, google
//   helpers (functions)   lsGet, lsSet, lsRemove, escapeHtml, escapeAttr, formatSize,
//                         formatDateTh, fileTypeOf, fileExt, fileIconKind,
//                         genericIconSvg, showToast, squirtFile, readPersonalData,
//                         attachPersonalButtons, attachWatchedButtons, openLightbox,
//                         openDocument, openVideo, stepPdfPage, mediaList,
//                         navigateMedia, ensureFolderName, renderNeedAuth
//
// The module publishes its top-level functions back on window.GDVExplorerApi.explorer
// so the main app can call them after this script has run. All shared state/helpers
// flow explicitly through `app` (window.GDVExplorerApi) under strict mode.
(function () {
  "use strict";
  const app = window.GDVExplorerApi;
  if (!app) throw new Error("Drive explorer requires GDVExplorerApi");

  let activeLoadMoreObserver = null;

  // สตริง scope เดียวที่ทั้ง GIS token client และ silent redirect URL ใช้ร่วมกัน
  // (สองจุดนี้ห้ามต่างกัน ไม่งั้น Google จะถือเป็น scope ใหม่และโชว์หน้า consent)
  const AUTH_SCOPE = "https://www.googleapis.com/auth/drive.readonly https://www.googleapis.com/auth/userinfo.email https://www.googleapis.com/auth/userinfo.profile https://www.googleapis.com/auth/drive.appdata";

  // Solid Explorer v2 module-scoped state & pure helpers
  const FOLDER_RAM_CACHE_TTL_MS = 300000; // 5 minutes (Solid Explorer FileSystemCache)
  const FOLDER_RAM_CACHE_MAX = 50;
  const folderRamCache = new Map();
  const SHARED_DRIVES_TTL_MS = 300000;
  let sharedDrivesCache = null;

  function upgradeDriveThumbUrl(url, size) {
    if (!url || typeof url !== "string") return url || "";
    const target = Number(size) > 0 ? Math.round(Number(size)) : 480;
    return url.replace(/=s220(?=(?:$|[?&-]))/, "=s" + target);
  }

  function sanitizeThumbUrl(url) {
    const s = String(url || "").trim();
    if (!/^(?:https?:\/\/|data:image\/)/i.test(s)) return "";
    return s.replace(/[<>&"']/g, c => ({ "<": "&lt;", ">": "&gt;", "&": "&amp;", '"': "&quot;", "'": "&#39;" }[c]));
  }

  function invalidateFolderCache(folderId) {
    if (!folderId) {
      folderRamCache.clear();
      return;
    }
    const suffix = "::" + String(folderId);
    Array.from(folderRamCache.keys()).forEach(function (k) {
      if (k.endsWith(suffix)) folderRamCache.delete(k);
    });
  }

      function thumbKey(id) {
        if (typeof app.thumbStorageKey === "function") return app.thumbStorageKey(id);
        const safeId = String(id || "");
        if (!app.accessToken) return "gdv_thumb_" + safeId;
        const email = app.userProfile && app.userProfile.email ? String(app.userProfile.email).trim().toLowerCase() : "";
        return email
          ? ("gdv_thumb_acct_" + encodeURIComponent(email) + "_" + safeId)
          : ("gdv_thumb_auth_" + safeId);
      }

      function refreshClientIdStatus() {
        const isSet = !!app.clientId;
        app.clientIdDot.classList.toggle("set", isSet);
        app.clientIdStatus.classList.toggle("text-set", isSet);
        app.clientIdText.textContent = isSet ? "Client ID พร้อมใช้งาน ✓" : "ยังไม่ได้ตั้ง Client ID";
        app.clientIdInput.value = app.clientId;
        refreshSettingsHint();
        initTokenClient();
      }

      function refreshKeyStatus() {
        const isSet = !!app.apiKey;
        app.keyDot.classList.toggle("set", isSet);
        app.keyStatus.classList.toggle("text-set", isSet);
        app.keyStatusText.textContent = isSet ? "API Key พร้อมใช้งาน ✓" : "ยังไม่ได้ตั้ง API Key";
        app.apiKeyInput.value = app.apiKey;
        refreshSettingsHint();
      }

      function refreshSettingsHint() {
        const ok = !!app.clientId && !!app.apiKey;
        app.settingsHint.textContent = ok ? "ตั้งค่าไว้แล้ว ✓ (คลิกเพื่อแก้ไข)" : "ตั้งค่ายังไม่ครบ — คลิกเพื่อตั้งค่า";
        app.settingsHint.style.color = ok ? "var(--success)" : "var(--danger)";
      }

      function waitForGis(cb) {
        const win = app.window || (typeof window !== "undefined" ? window : null);
        const setTimer = app.setTimeout || setTimeout;
        let waited = 0;
        (function poll() {
          const g = app.google || (win && win.google) || (typeof google !== "undefined" ? google : null);
          if (g && g.accounts && g.accounts.oauth2) { cb(); return; }
          if (waited >= 15000) { app.showToast("โหลด Google Sign-In ไม่สำเร็จ — ตรวจอินเทอร์เน็ตหรือสคริปต์ถูกบล็อก"); return; }
          waited += 200;
          setTimer(poll, 200);
        })();
      }

      function authSessionFlag(key) {
        try {
          const store = app.sessionStorage || (typeof sessionStorage !== "undefined" ? sessionStorage : null);
          if (store && store.getItem) return store.getItem(key);
        } catch (_) {}
        return null;
      }

      function authSessionSetFlag(key, val) {
        try {
          const store = app.sessionStorage || (typeof sessionStorage !== "undefined" ? sessionStorage : null);
          if (store && store.setItem) store.setItem(key, val);
        } catch (_) {}
      }

      function authSessionClearFlag(key) {
        try {
          const store = app.sessionStorage || (typeof sessionStorage !== "undefined" ? sessionStorage : null);
          if (store && store.removeItem) store.removeItem(key);
        } catch (_) {}
      }

      function buildSilentAuthUrl() {
        const loc = app.location || (typeof location !== "undefined" ? location : null);
        if (!loc || !loc.origin || !loc.pathname) return null;
        const cryptoApi = app.crypto || (typeof crypto !== "undefined" ? crypto : null);
        if (!cryptoApi || typeof cryptoApi.getRandomValues !== "function") return null;
        const bytes = new Uint8Array(12);
        cryptoApi.getRandomValues(bytes);
        const nonce = Array.from(bytes).map(function (b) { return b.toString(16).padStart(2, "0"); }).join("");
        authSessionSetFlag('gdv_silent_state', nonce);
        authSessionSetFlag('gdv_silent_hash', loc.hash || '');
        // implicit flow แบบ full-page: เบราว์เซอร์ไม่บล็อกเพราะไม่ใช่ popup จึงทำงานได้โดยไม่ต้องมี gesture
        return "https://accounts.google.com/o/oauth2/v2/auth?response_type=token&prompt=none" +
          "&client_id=" + encodeURIComponent(app.clientId) +
          "&redirect_uri=" + encodeURIComponent(loc.origin + loc.pathname) +
          "&scope=" + encodeURIComponent(AUTH_SCOPE) +
          "&include_granted_scopes=true" +
          "&state=" + nonce;
      }

      function consumeAuthFragment() {
        const loc = app.location || (typeof location !== "undefined" ? location : null);
        const hist = app.history || (typeof history !== "undefined" ? history : null);
        if (!loc || !loc.hash) return false;
        const frag = loc.hash;
        // app hash (#/f/...) ไม่มีรูปแบบ OAuth response ต้องไม่ถูกแตะ
        if (frag.indexOf("access_token=") < 0 && frag.indexOf("error=") < 0) return false;
        const params = new URLSearchParams(frag.replace(/^#/, ""));
        const savedState = authSessionFlag('gdv_silent_state');
        if (!savedState || params.get("state") !== savedState) {
          // fragment เก่าหรือแปลกปลอม (state ไม่ตรง) → ล้างทิ้ง ไม่กิน token เป็นของเรา
          try { if (hist && hist.replaceState) hist.replaceState(null, "", loc.pathname + (loc.search || "")); } catch (_) {}
          return false;
        }
        const savedHash = authSessionFlag('gdv_silent_hash');
        authSessionClearFlag('gdv_silent_state');
        authSessionClearFlag('gdv_silent_hash');
        const token = params.get("access_token");
        finishTokenRequest(token ? { access_token: token, expires_in: Number(params.get("expires_in")) || undefined } : null);
        // replaceState ครั้งเดียว: ล้าง OAuth fragment ออก และคืน deep link (#/...) ที่เปิดค้างไว้
        // พร้อมกัน เพื่อไม่ให้ fragment รูปแบบ Google ค้างใน URL จนรีโหลดแล้ว parse ซ้ำ
        if (hist && hist.replaceState) {
          const restore = savedHash && savedHash.charAt(0) === "#" && savedHash.charAt(1) === "/";
          try { hist.replaceState(null, "", loc.pathname + (loc.search || "") + (restore ? savedHash : "")); } catch (_) {}
        }
        return !!token;
      }

      function finishTokenRequest(resp) {
        const win = app.window || (typeof window !== "undefined" ? window : null);
        const CustomEv = app.CustomEvent || (typeof CustomEvent !== "undefined" ? CustomEvent : null);
        if (resp && !resp.error && resp.access_token) {
          app.accessToken = resp.access_token;
          app.tokenExpiry = (app.Date || Date).now() + (resp.expires_in || 3600) * 1000;
          app.lsSet('gdv_auth_remember', app.clientId);
          if (app.clientId) {
            authSessionSetFlag('gdv_token_' + app.clientId, app.accessToken);
            authSessionSetFlag('gdv_token_exp_' + app.clientId, String(app.tokenExpiry));
          }
          // ได้ token จากช่องทางอื่น (popup/gesture) เมื่อมี state เงียบค้างจากรอบก่อน → ล้างทิ้ง
          // ไม่งั้นรีโหลดถัดไปโดน loop guard ข้าม redirect เงียบตลอด ทั้งที่เชื่อมต่อสำเร็จแล้ว
          authSessionClearFlag('gdv_silent_state');
          authSessionClearFlag('gdv_silent_hash');
          fetchUserProfile();
        } else {
          app.accessToken = null;
          app.tokenExpiry = 0;
          app.userProfile = null;
          if (app.clientId) {
            authSessionClearFlag('gdv_token_' + app.clientId);
            authSessionClearFlag('gdv_token_exp_' + app.clientId);
            authSessionClearFlag('gdv_profile_' + app.clientId);
          }
        }
        refreshAuthUI(!!app.accessToken);
        try { if (win && win.dispatchEvent && CustomEv) win.dispatchEvent(new CustomEv("gdv-auth", { detail: { signedIn: !!app.accessToken } })); } catch (_) {}
        const resolve = app.tokenResolver;
        app.tokenResolver = null;
        if (resolve) resolve(app.accessToken);
      }

      const WORKER_AUTH_BASE = 'https://google-drive-file-viewer.missnlpp9.workers.dev';
      const WORKER_SESSION_KEY = 'gdv_auth_session';
      const WORKER_RETRY_BASE_MS = 15000;
      const WORKER_RETRY_MAX_MS = 300000;
      let workerRefreshTimer = null;
      let workerRefreshFailures = 0;
      let workerAuthReadyPromise = null;
      let authVisibilityHooked = false;

      function base64UrlEncode(bytes) {
        let bin = '';
        for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
        return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
      }

      function checkWorkerAuthReady(force) {
        const fetchFn = app.fetch || (typeof fetch === 'function' ? fetch : null);
        if (typeof fetchFn !== 'function') return Promise.resolve(false);
        if (!force && workerAuthReadyPromise) return workerAuthReadyPromise;
        const setTimer = app.setTimeout || setTimeout;
        const clearTimer = app.clearTimeout || clearTimeout;
        const AbortCtrl = app.AbortController || (typeof AbortController === 'function' ? AbortController : null);
        const controller = AbortCtrl ? new AbortCtrl() : null;
        let timer = null;
        if (controller) {
          timer = setTimer(function () { try { controller.abort(); } catch (_) {} }, 2500);
        }
        workerAuthReadyPromise = fetchFn(WORKER_AUTH_BASE + '/auth/status', {
          method: 'GET',
          cache: 'no-store',
          signal: controller ? controller.signal : undefined
        }).then(function (res) {
          if (!res || !res.ok) return false;
          return res.json().then(function (data) {
            return !!(data && data.configured === true);
          }).catch(function () { return false; });
        }).catch(function () {
          return false;
        }).then(function (ok) {
          if (timer) clearTimer(timer);
          return ok;
        });
        return workerAuthReadyPromise;
      }

      async function buildAuthCodeUrl(opts) {
        const loc = app.location || (typeof location !== 'undefined' ? location : null);
        if (!app.clientId || !loc || !loc.origin || !loc.pathname) return null;
        const cryptoApi = app.crypto || (typeof crypto !== 'undefined' ? crypto : null);
        if (!cryptoApi || typeof cryptoApi.getRandomValues !== 'function' || !cryptoApi.subtle || typeof cryptoApi.subtle.digest !== 'function') {
          return null;
        }
        const verifierBytes = new Uint8Array(32);
        cryptoApi.getRandomValues(verifierBytes);
        const codeVerifier = base64UrlEncode(verifierBytes);
        const digest = new Uint8Array(await cryptoApi.subtle.digest('SHA-256', new TextEncoder().encode(codeVerifier)));
        const codeChallenge = base64UrlEncode(digest);
        const stateBytes = new Uint8Array(16);
        cryptoApi.getRandomValues(stateBytes);
        const state = Array.from(stateBytes).map(function (b) { return b.toString(16).padStart(2, '0'); }).join('');
        const redirectUri = loc.origin + loc.pathname;
        const prompt = (opts && opts.prompt) ? String(opts.prompt) : 'consent';
        authSessionSetFlag('gdv_pkce_state', state);
        authSessionSetFlag('gdv_pkce_verifier', codeVerifier);
        authSessionSetFlag('gdv_pkce_hash', loc.hash || '');
        authSessionSetFlag('gdv_pkce_redirect', redirectUri);
        return 'https://accounts.google.com/o/oauth2/v2/auth?response_type=code' +
          '&access_type=offline' +
          '&prompt=' + encodeURIComponent(prompt) +
          '&include_granted_scopes=true' +
          '&client_id=' + encodeURIComponent(app.clientId) +
          '&redirect_uri=' + encodeURIComponent(redirectUri) +
          '&scope=' + encodeURIComponent(AUTH_SCOPE) +
          '&state=' + encodeURIComponent(state) +
          '&code_challenge=' + encodeURIComponent(codeChallenge) +
          '&code_challenge_method=S256';
      }

      function consumeAuthCodeCallback() {
        const loc = app.location || (typeof location !== 'undefined' ? location : null);
        const hist = app.history || (typeof history !== 'undefined' ? history : null);
        const fetchFn = app.fetch || (typeof fetch === 'function' ? fetch : null);
        if (!loc || !loc.search) return false;
        if (loc.search.indexOf('code=') < 0 && loc.search.indexOf('error=') < 0) return false;
        const params = new URLSearchParams(loc.search);
        const savedState = authSessionFlag('gdv_pkce_state');
        if (!savedState) return false;
        const savedVerifier = authSessionFlag('gdv_pkce_verifier');
        const savedHash = authSessionFlag('gdv_pkce_hash');
        const savedRedirect = authSessionFlag('gdv_pkce_redirect');
        const code = params.get('code');
        const err = params.get('error');
        const state = params.get('state');
        authSessionClearFlag('gdv_pkce_state');
        authSessionClearFlag('gdv_pkce_verifier');
        authSessionClearFlag('gdv_pkce_hash');
        authSessionClearFlag('gdv_pkce_redirect');
        ['code', 'state', 'scope', 'authuser', 'prompt', 'error', 'hd'].forEach(function (k) { params.delete(k); });
        const remainingQuery = params.toString();
        const restoreHash = savedHash && savedHash.charAt(0) === '#' && savedHash.charAt(1) === '/' ? savedHash : '';
        if (hist && hist.replaceState) {
          try {
            hist.replaceState(null, '', loc.pathname + (remainingQuery ? '?' + remainingQuery : '') + restoreHash);
          } catch (_) {}
        }
        if (state !== savedState) return false;
        app.authRestoreAttempted = true;
        authSessionClearFlag('gdv_silent_state');
        authSessionClearFlag('gdv_silent_hash');
        if (err || !code || !savedVerifier || typeof fetchFn !== 'function') {
          finishTokenRequest(null);
          return true;
        }
        const redirectUri = savedRedirect || (loc.origin + loc.pathname);
        fetchFn(WORKER_AUTH_BASE + '/auth/exchange', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ code: code, codeVerifier: savedVerifier, redirectUri: redirectUri }),
          cache: 'no-store'
        }).then(function (res) {
          if (!res || !res.ok) return null;
          return res.json().catch(function () { return null; });
        }).then(function (data) {
          if (data && data.access_token) {
            if (data.sessionToken) app.lsSet(WORKER_SESSION_KEY, data.sessionToken);
            workerRefreshFailures = 0;
            finishTokenRequest({ access_token: data.access_token, expires_in: data.expires_in || 3600 });
            scheduleWorkerAutoRefresh(data.expires_in || 3600);
            if (typeof app.showToast === 'function') app.showToast('ลงชื่อเข้าใช้สำเร็จ (เชื่อมต่อถาวรแล้ว)!');
            return;
          }
          finishTokenRequest(null);
          if (typeof app.showToast === 'function') app.showToast('ลงชื่อเข้าใช้ไม่สำเร็จ กรุณาลองใหม่');
        }).catch(function () {
          finishTokenRequest(null);
          if (typeof app.showToast === 'function') app.showToast('ลงชื่อเข้าใช้ไม่สำเร็จ กรุณาลองใหม่');
        });
        return true;
      }

      function registerAuthVisibilityHook() {
        const doc = app.document || (typeof document !== 'undefined' ? document : null);
        if (authVisibilityHooked || !doc || typeof doc.addEventListener !== 'function') return;
        authVisibilityHooked = true;
        doc.addEventListener('visibilitychange', function () {
          if (doc.visibilityState !== 'visible') return;
          if (!app.lsGet(WORKER_SESSION_KEY)) return;
          const now = (app.Date || Date).now();
          if (!app.accessToken || now >= app.tokenExpiry - 300000) {
            refreshWorkerSession();
          }
        });
      }

      function scheduleWorkerAutoRefresh(expiresInSec) {
        const setTimer = app.setTimeout || setTimeout;
        const clearTimer = app.clearTimeout || clearTimeout;
        const fetchFn = app.fetch || (typeof fetch === 'function' ? fetch : null);
        if (workerRefreshTimer) { clearTimer(workerRefreshTimer); workerRefreshTimer = null; }
        if (!app.lsGet(WORKER_SESSION_KEY) || typeof fetchFn !== 'function') return;
        const waitMs = Math.max(60000, ((Number(expiresInSec) || 3600) - 300) * 1000);
        workerRefreshTimer = setTimer(function () {
          workerRefreshTimer = null;
          refreshWorkerSession();
        }, waitMs);
      }

      function scheduleWorkerRetryRefresh(overrideDelayMs) {
        const setTimer = app.setTimeout || setTimeout;
        const clearTimer = app.clearTimeout || clearTimeout;
        const fetchFn = app.fetch || (typeof fetch === 'function' ? fetch : null);
        if (workerRefreshTimer) { clearTimer(workerRefreshTimer); workerRefreshTimer = null; }
        if (!app.lsGet(WORKER_SESSION_KEY) || typeof fetchFn !== 'function') return;
        workerRefreshFailures += 1;
        const exp = Math.min(workerRefreshFailures - 1, 5);
        const computedMs = Math.min(WORKER_RETRY_MAX_MS, WORKER_RETRY_BASE_MS * Math.pow(2, exp));
        const waitMs = (Number.isFinite(overrideDelayMs) && overrideDelayMs > 0)
          ? Math.max(computedMs, Math.min(WORKER_RETRY_MAX_MS, Math.max(WORKER_RETRY_BASE_MS, overrideDelayMs)))
          : computedMs;
        workerRefreshTimer = setTimer(function () {
          workerRefreshTimer = null;
          refreshWorkerSession();
        }, waitMs);
      }

      async function refreshWorkerSession() {
        const clearTimer = app.clearTimeout || clearTimeout;
        const fetchFn = app.fetch || (typeof fetch === 'function' ? fetch : null);
        const sessionToken = app.lsGet(WORKER_SESSION_KEY);
        if (!sessionToken || typeof fetchFn !== 'function') return null;
        try {
          const res = await fetchFn(WORKER_AUTH_BASE + '/auth/refresh', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ sessionToken: sessionToken }),
            cache: 'no-store'
          });
          if (res.status === 401) {
            if (workerRefreshTimer) { clearTimer(workerRefreshTimer); workerRefreshTimer = null; }
            workerRefreshFailures = 0;
            if (typeof app.lsRemove === 'function') app.lsRemove(WORKER_SESSION_KEY);
            finishTokenRequest(null);
            return null;
          }
          if (!res.ok) {
            const retryAfterMs = res.headers && typeof res.headers.get === 'function'
              ? Number(res.headers.get('Retry-After')) * 1000
              : NaN;
            scheduleWorkerRetryRefresh(retryAfterMs);
            return null;
          }
          const data = await res.json();
          if (data && data.sessionToken) app.lsSet(WORKER_SESSION_KEY, data.sessionToken);
          if (data && data.access_token) {
            workerRefreshFailures = 0;
            finishTokenRequest({ access_token: data.access_token, expires_in: data.expires_in || 3600 });
            scheduleWorkerAutoRefresh(data.expires_in || 3600);
            return data.access_token;
          }
          scheduleWorkerRetryRefresh();
        } catch (_) {
          scheduleWorkerRetryRefresh();
        }
        return null;
      }

      function revokeWorkerSession() {
        const clearTimer = app.clearTimeout || clearTimeout;
        const fetchFn = app.fetch || (typeof fetch === 'function' ? fetch : null);
        if (workerRefreshTimer) { clearTimer(workerRefreshTimer); workerRefreshTimer = null; }
        workerRefreshFailures = 0;
        const sessionToken = app.lsGet(WORKER_SESSION_KEY);
        if (typeof app.lsRemove === 'function') app.lsRemove(WORKER_SESSION_KEY);
        if (sessionToken && typeof fetchFn === 'function') {
          fetchFn(WORKER_AUTH_BASE + '/auth/revoke', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ sessionToken: sessionToken }),
            cache: 'no-store'
          }).catch(function () {});
        }
      }

      function signInWithWorkerCode() {
        return new Promise(function (resolve) {
          // Google's popup code flow (initCodeClient with ux_mode: 'popup') forwards the popup to accounts.google.com/gsi/transform.
          // In Brave, Chrome with 3rd-party cookie blocking, and any browser with ad blockers (e.g. uBlock Origin),
          // cross-origin postMessage is blocked, causing gsi/transform to crash into a permanent blank white screen.
          // By default, fallback immediately (0ms) to standard GIS tokenClient (initTokenClient)
          // which does NOT use gsi/transform and logs in cleanly across 100% of browsers.
          // Explicit opt-in via ?code_flow=1 is supported for environments that test Worker OAuth code exchange.
          const loc = app.location || (typeof location !== 'undefined' ? location : null);
          const win = app.window || (typeof window !== 'undefined' ? window : null);
          const g = app.google || (win && win.google) || (typeof google !== 'undefined' ? google : null);
          const fetchFn = app.fetch || (typeof fetch === 'function' ? fetch : null);
          const setTimer = app.setTimeout || setTimeout;
          const clearTimer = app.clearTimeout || clearTimeout;
          const allowPopupCode = loc && loc.search && loc.search.includes('code_flow=1');
          if (!allowPopupCode) {
            resolve({ fallback: true });
            return;
          }
          if (typeof fetchFn !== 'function' || !g || !g.accounts || !g.accounts.oauth2 || typeof g.accounts.oauth2.initCodeClient !== 'function') {
            resolve({ fallback: true });
            return;
          }
          let settled = false;
          let watchdog = null;
          function done(res) {
            if (settled) return;
            settled = true;
            if (watchdog) clearTimer(watchdog);
            resolve(res);
          }
          watchdog = setTimer(function () {
            done({ fallback: true });
          }, 6000);
          try {
            const codeClient = g.accounts.oauth2.initCodeClient({
              client_id: app.clientId,
              scope: AUTH_SCOPE,
              ux_mode: 'popup',
              access_type: 'offline',
              prompt: 'consent',
              callback: async function (resp) {
                if (!resp || resp.error || !resp.code) { done({ token: null }); return; }
                try {
                  const ex = await fetchFn(WORKER_AUTH_BASE + '/auth/exchange', {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({ code: resp.code, redirectUri: 'postmessage' }),
                    cache: 'no-store'
                  });
                  if (ex.status === 503) { done({ fallback: true }); return; }
                  if (!ex.ok) { done({ token: null }); return; }
                  const data = await ex.json();
                  if (data && data.sessionToken) app.lsSet(WORKER_SESSION_KEY, data.sessionToken);
                  if (data && data.access_token) {
                    finishTokenRequest({ access_token: data.access_token, expires_in: data.expires_in || 3600 });
                    scheduleWorkerAutoRefresh(data.expires_in || 3600);
                    done({ token: data.access_token });
                    return;
                  }
                } catch (_) {}
                done({ token: null });
              },
              error_callback: function () { done({ fallback: true }); }
            });
            codeClient.requestCode();
          } catch (_) {
            done({ fallback: true });
          }
        });
      }

      function initTokenClient() {
        if (!app.clientId) return;
        const doc = app.document || (typeof document !== "undefined" ? document : null);
        const loc = app.location || (typeof location !== "undefined" ? location : null);
        const win = app.window || (typeof window !== "undefined" ? window : null);
        const CustomEv = app.CustomEvent || (typeof CustomEvent !== "undefined" ? CustomEvent : null);
        const fetchFn = app.fetch || (typeof fetch === 'function' ? fetch : null);

        // ฟื้นฟู token จาก sessionStorage (กรณีผู้ใช้กด F5 / refresh ในแท็บเดิม)
        // เพื่อไม่ต้องโหลดหน้าใหม่ ไม่ต้องเด้ง redirect และไม่หลุดออกจากระบบ
        if (!app.accessToken) {
          const savedTok = authSessionFlag('gdv_token_' + app.clientId);
          const savedExp = Number(authSessionFlag('gdv_token_exp_' + app.clientId)) || 0;
          if (savedTok && (app.Date || Date).now() < savedExp - 30000) {
            app.accessToken = savedTok;
            app.tokenExpiry = savedExp;
            app.authRestoreAttempted = true;
            const savedProfileStr = authSessionFlag('gdv_profile_' + app.clientId);
            if (savedProfileStr) {
              try { app.userProfile = JSON.parse(savedProfileStr); } catch (_) {}
            }
            fetchUserProfile();
            refreshAuthUI(true);
            if (app.lsGet('gdv_auth_session') && typeof scheduleWorkerAutoRefresh === 'function') {
              const remainSec = Math.floor((savedExp - (app.Date || Date).now()) / 1000);
              scheduleWorkerAutoRefresh(remainSec > 0 ? remainSec : 360);
            }
            try { if (win && win.dispatchEvent && CustomEv) win.dispatchEvent(new CustomEv("gdv-auth", { detail: { signedIn: true } })); } catch (_) {}
          }
        }

        const codeOk = (typeof consumeAuthCodeCallback === 'function') ? consumeAuthCodeCallback() : false;

        // ต้องอ่านธง "พยายามเชื่อมต่อเงียบค้างอยู่" ก่อน consumeAuthFragment
        // เพราะถ้า Google ตอบ error กลับมา มันจะกิน flag ทิ้ง — เราจำเป็นต้องรู้ว่ารอบนี้
        // เพิ่งกลับมาจากความพยายามเงียบ เพื่อห้าม redirect ซ้ำจนกลายเป็นลูป
        const pendingSilent = authSessionFlag('gdv_silent_state');

        const fragOk = codeOk ? false : consumeAuthFragment();

        if (!app.authRestoreAttempted && !app.accessToken && !codeOk && !fragOk && typeof fetchFn === 'function' && app.lsGet('gdv_auth_session')) {
          app.authRestoreAttempted = true;
          refreshWorkerSession();
        } else if (!app.authRestoreAttempted && !app.accessToken && !codeOk && !fragOk && app.lsGet('gdv_auth_remember') === app.clientId) {
          app.authRestoreAttempted = true;
          // รอบก่อนยังไม่ได้คำตอบ (state ค้างใน sessionStorage) → ห้ามยิง redirect ซ้ำ
          // ให้ปุ่ม reconnect หรือคลิกแรกด้านล่างรับงานต่อ
          if (!pendingSilent) {
            const url = buildSilentAuthUrl();
            // full-page redirect ไม่ต้องอาศัย user gesture เหมือน popup ที่ Chromium บล็อกตอนโหลดหน้า
            try { if (url && loc) loc.replace(url); }
            catch (_) { finishTokenRequest(null); }
          }
        }

        if (!app.accessToken && typeof fetchFn === 'function' && typeof checkWorkerAuthReady === 'function') {
          checkWorkerAuthReady();
        }
        if (typeof registerAuthVisibilityHook === 'function') registerAuthVisibilityHook();

        waitForGis(function () {
          const g = app.google || (win && win.google) || (typeof google !== 'undefined' ? google : null);
          app.tokenClient = g.accounts.oauth2.initTokenClient({
            client_id: app.clientId,
            scope: AUTH_SCOPE,
            callback: finishTokenRequest,
            error_callback: function () { finishTokenRequest(null); }
          });
          refreshAuthUI(!!app.accessToken);

          // คลิกแรกของหน้า = user gesture → popup อนุญาต → เชื่อมต่อเงียบ ๆ กลับมาเอง
          // จำกัดหนึ่งครั้งต่อหน้า (authGestureHooked) และเฉพาะผู้ใช้ที่เคยจำการเชื่อมต่อไว้
          if (!app.authGestureHooked && doc && doc.addEventListener) {
            app.authGestureHooked = true;
            doc.addEventListener("pointerdown", function () {
              if (app.accessToken || !app.tokenClient) return;
              if (app.lsGet('gdv_auth_remember') !== app.clientId) return;
              try { app.tokenClient.requestAccessToken({prompt: ''}); }
              catch (_) { finishTokenRequest(null); }
            }, { once: true });
          }
        });
      }

      function ensureToken(forceRefresh) {
        return new Promise(function (resolve) {
          const loc = app.location || (typeof location !== 'undefined' ? location : null);
          const win = app.window || (typeof window !== 'undefined' ? window : null);
          const g = app.google || (win && win.google) || (typeof google !== 'undefined' ? google : null);
          const fetchFn = app.fetch || (typeof fetch === 'function' ? fetch : null);
          if (forceRefresh) {
            app.accessToken = null;
            app.tokenExpiry = 0;
            app.userProfile = null;
            if (app.clientId) {
              authSessionClearFlag('gdv_token_' + app.clientId);
              authSessionClearFlag('gdv_token_exp_' + app.clientId);
              authSessionClearFlag('gdv_profile_' + app.clientId);
            }
            refreshAuthUI(false);
          }
          if (app.accessToken && (app.Date || Date).now() < app.tokenExpiry - 60000) { resolve(app.accessToken); return; }
          const startGisTokenFlow = function () {
            const allowPopupCode = loc && loc.search && loc.search.includes('code_flow=1');
            if (allowPopupCode && typeof fetchFn === 'function' && !forceRefresh && g && g.accounts && g.accounts.oauth2 && typeof g.accounts.oauth2.initCodeClient === 'function') {
              signInWithWorkerCode().then(function (out) {
                if (out && out.token) { resolve(out.token); return; }
                if (out && out.fallback) {
                  if (app.tokenClient) {
                    app.tokenResolver = resolve;
                    const remembered = app.lsGet('gdv_auth_remember') === app.clientId;
                    try { app.tokenClient.requestAccessToken({prompt: app.accessToken || remembered ? '' : 'consent'}); }
                    catch (_) { finishTokenRequest(null); }
                    return;
                  }
                  waitForGis(function () {
                    if (app.tokenClient) {
                      app.tokenResolver = resolve;
                      const remembered = app.lsGet('gdv_auth_remember') === app.clientId;
                      try { app.tokenClient.requestAccessToken({prompt: app.accessToken || remembered ? '' : 'consent'}); }
                      catch (_) { finishTokenRequest(null); }
                    } else {
                      resolve(null);
                    }
                  });
                  return;
                }
                resolve(null);
              });
              return;
            }
            if (!app.tokenClient) {
              waitForGis(function () {
                if (app.tokenClient && !app.tokenResolver) {
                  app.tokenResolver = resolve;
                  const remembered = app.lsGet('gdv_auth_remember') === app.clientId;
                  try { app.tokenClient.requestAccessToken({prompt: app.accessToken || remembered ? '' : 'consent'}); }
                  catch (_) { finishTokenRequest(null); }
                } else {
                  resolve(null);
                }
              });
              return;
            }
            if (app.tokenResolver) { resolve(null); return; }
            app.tokenResolver = resolve;
            const remembered = app.lsGet('gdv_auth_remember') === app.clientId;
            try { app.tokenClient.requestAccessToken({prompt: app.accessToken || remembered ? '' : 'consent'}); }
            catch (_) { finishTokenRequest(null); }
          };

          if (typeof fetchFn === 'function' && app.lsGet('gdv_auth_session')) {
            refreshWorkerSession().then(function (tok) {
              if (tok) { resolve(tok); return; }
              if (typeof checkWorkerAuthReady === 'function' && typeof buildAuthCodeUrl === 'function' && loc && typeof loc.assign === 'function') {
                checkWorkerAuthReady().then(function (ready) {
                  if (!ready) { startGisTokenFlow(); return; }
                  buildAuthCodeUrl({ prompt: 'consent' }).then(function (url) {
                    if (!url) { startGisTokenFlow(); return; }
                    if (typeof app.showToast === 'function') app.showToast('กำลังพาไปหน้าลงชื่อเข้าใช้ Google…');
                    try { loc.assign(url); } catch (_) { startGisTokenFlow(); }
                  }).catch(startGisTokenFlow);
                }).catch(startGisTokenFlow);
                return;
              }
              startGisTokenFlow();
            });
            return;
          }

          if (typeof fetchFn === 'function' && typeof checkWorkerAuthReady === 'function' && typeof buildAuthCodeUrl === 'function' && loc && typeof loc.assign === 'function') {
            checkWorkerAuthReady().then(function (ready) {
              if (!ready) { startGisTokenFlow(); return; }
              buildAuthCodeUrl({ prompt: 'consent' }).then(function (url) {
                if (!url) { startGisTokenFlow(); return; }
                if (typeof app.showToast === 'function') app.showToast('กำลังพาไปหน้าลงชื่อเข้าใช้ Google…');
                try { loc.assign(url); } catch (_) { startGisTokenFlow(); }
              }).catch(startGisTokenFlow);
            }).catch(startGisTokenFlow);
            return;
          }

          startGisTokenFlow();
        });
      }

      function switchGoogleAccount() {
        // เปิดหน้าเลือกบัญชีของ Google แล้วคืน token ของบัญชีที่เลือก (null ถ้าถูกยกเลิก)
        const loc = app.location || (typeof location !== 'undefined' ? location : null);
        const fetchFn = app.fetch || (typeof fetch === 'function' ? fetch : null);
        return new Promise(function (resolve) {
          const fallbackGis = function () {
            if (!app.tokenClient || app.tokenResolver) { resolve(null); return; }
            if (typeof app.clearAccountLocalCaches === "function") app.clearAccountLocalCaches();
            if (typeof invalidateFolderCache === "function") invalidateFolderCache();
            app.accessToken = null; app.tokenExpiry = 0; app.userProfile = null;
            app.tokenResolver = resolve;
            try { app.tokenClient.requestAccessToken({prompt: "select_account"}); }
            catch (_) { finishTokenRequest(null); }
          };
          if (typeof fetchFn === 'function' && typeof checkWorkerAuthReady === 'function' && typeof buildAuthCodeUrl === 'function' && loc && typeof loc.assign === 'function') {
            checkWorkerAuthReady().then(function (ready) {
              if (!ready) { fallbackGis(); return; }
              revokeWorkerSession();
              buildAuthCodeUrl({ prompt: 'select_account consent' }).then(function (url) {
                if (!url) { fallbackGis(); return; }
                if (typeof app.clearAccountLocalCaches === "function") app.clearAccountLocalCaches();
                if (typeof invalidateFolderCache === "function") invalidateFolderCache();
                app.accessToken = null; app.tokenExpiry = 0; app.userProfile = null;
                if (typeof app.showToast === 'function') app.showToast('กำลังพาไปเลือกบัญชี Google…');
                try { loc.assign(url); } catch (_) { fallbackGis(); }
              }).catch(fallbackGis);
            }).catch(fallbackGis);
            return;
          }
          fallbackGis();
        });
      }

      async function fetchUserProfile() {
        const fetchFn = app.fetch || (typeof fetch === "function" ? fetch : null);
        if (!app.accessToken || typeof fetchFn !== "function") return;
        const profileToken = app.accessToken;
        try {
          const res = await fetchFn("https://www.googleapis.com/oauth2/v3/userinfo", {
            headers: { Authorization: "Bearer " + app.accessToken }
          });
          if (res.ok) {
            const profile = await res.json();
            if (app.accessToken === profileToken) {
              app.userProfile = profile;
              if (app.clientId) {
                authSessionSetFlag('gdv_profile_' + app.clientId, JSON.stringify(profile));
              }
              refreshAuthUI(true);
            }
          }
        } catch (_) {}
      }

      function refreshAuthUI(signedIn) {
        const doc = app.document || (typeof document !== "undefined" ? document : null);
        if (signedIn && app.userProfile) {
          const rawPic = String(app.userProfile.picture || "").trim();
          const picHtml = /^https:\/\//i.test(rawPic)
            ? '<img src="' + app.escapeAttr(rawPic) + '" alt="" referrerpolicy="no-referrer" />'
            : '';
          app.userInfo.innerHTML =
            picHtml +
            '<div class="user-text">' +
              '<div class="user-name">' + app.escapeHtml(app.userProfile.name || "ผู้ใช้") + '</div>' +
              '<div class="user-email">' + app.escapeHtml(app.userProfile.email || "") + '</div>' +
            '</div>';
          app.authBtnText.textContent = "ออกจากระบบ";
        } else if (signedIn) {
          app.userInfo.innerHTML = '<span class="auth-placeholder">ลงชื่อเข้าใช้แล้ว ✓</span>';
          app.authBtnText.textContent = "ออกจากระบบ";
        } else {
          const remembered = app.lsGet('gdv_auth_remember') === app.clientId;
          app.userInfo.innerHTML = '<span class="auth-placeholder">' + (remembered ? 'จำการเชื่อมต่อ Google ไว้แล้ว · กดเชื่อมต่ออีกครั้งหากเบราว์เซอร์ไม่อนุญาตให้อัตโนมัติ' : 'ยังไม่ได้ลงชื่อเข้าใช้ Google') + '</span>';
          app.authBtnText.textContent = remembered ? "เชื่อมต่อ Google อีกครั้ง" : "ลงชื่อเข้าใช้ Google";
        }
        if (signedIn && app.accessToken) {
          if (doc && doc.getElementById("driveShortcuts") && typeof loadSharedDrives === "function") {
            loadSharedDrives(false).catch(function () {});
          }
        } else {
          if (typeof invalidateFolderCache === "function") invalidateFolderCache();
          if (typeof clearSharedDrivesUI === "function") clearSharedDrivesUI();
        }
      }

      function extractId(raw) {
        if (!raw) return null;
        // ลบช่องว่าง/นิวไลน์/แท็บทั้งหมดก่อน parse (กันลิงก์จาก Messenger/LINE ที่มีช่องว่างแทรก)
        const url = String(raw).replace(/\s+/g, "").trim();
        if (!url) return null;
        let m = url.match(/\/drive\/folders\/([a-zA-Z0-9_-]{20,})/); if (m) return m[1];
        m = url.match(/\/d\/([a-zA-Z0-9_-]{20,})/); if (m) return m[1];
        m = url.match(/[?&#]id=([a-zA-Z0-9_-]{20,})/); if (m) return m[1];
        if (!/\s/.test(url) && /^[a-zA-Z0-9_-]{20,}$/.test(url)) return url;
        return null;
      }

      function authParams() {
        if (app.accessToken) return { mode: "bearer", headers: { Authorization: "Bearer " + app.accessToken } };
        if (app.apiKey) return { mode: "key" };
        return { mode: "none" };
      }

      async function openFolderAndReveal(folderId, folderName) {
        await listFolder(folderId, folderName);
      }

      function saveFolderPosition() {
        if (!app.displayedFolderId) return;
        const doc = app.document || (typeof document !== "undefined" ? document : null);
        const win = app.window || (typeof window !== "undefined" ? window : null);
        const search = doc ? doc.getElementById("fileSearch") : null;
        app.folderPositions.set(app.displayedFolderId, { y: win ? win.scrollY : 0, query: search ? search.value : "" });
      }

      function loadFavoriteFolders() {
        try {
          const data = JSON.parse(app.lsGet("gdv_favorites") || "[]");
          return Array.isArray(data) ? data.filter(x => x && typeof x.id === "string" && /^[\w-]+$/.test(x.id) && typeof x.name === "string") : [];
        } catch (_) { return []; }
      }

      function renderFavoriteFolders() {
        const doc = app.document || document;
        const win = app.window || (typeof window !== "undefined" ? window : null);
        const ls = app.localStorage || (typeof localStorage !== "undefined" ? localStorage : null);
        let section = doc.getElementById("favoriteFolders");
        const drawerMount = doc.getElementById("myLibraryContent");
        if (!section) {
          section = doc.createElement("section");
          section.id = "favoriteFolders";
          section.className = "favorite-folders";
          if (drawerMount) drawerMount.appendChild(section);
          else doc.getElementById("browserCard").before(section);
        } else if (drawerMount && section.parentElement !== drawerMount) {
          drawerMount.appendChild(section);
        }
        section.innerHTML = '<h3>★ รายการโปรด</h3><p>บันทึกในเบราว์เซอร์นี้ · เปิดโฟลเดอร์แล้วกด ☆ เพื่อเพิ่ม</p>';
        const favs = loadFavoriteFolders();
        if (!favs.length) {
          if (win && win.updateMyLibraryBadge) win.updateMyLibraryBadge();
          return;
        }
        const grid = doc.createElement("div");
        grid.className = "resume-grid";
        favs.forEach(item => {
          const row = doc.createElement("div");
          row.className = "favorite-folder resume-card";
          const open = doc.createElement("button");
          open.type = "button";
          open.className = "resume-btn";
          const safeName = (item.name || "").replace(/[<>&"']/g, s => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;', '"': '&quot;', "'": '&#39;' }[s]));
          const savedCover = app.readPersonalData().covers.find(x => x.id === item.id);
          const coverFileId = savedCover ? savedCover.fileId : null;
          const rawCachedThumb = coverFileId ? (function () {
            if (app.mediaThumbs && app.mediaThumbs[coverFileId]) return app.mediaThumbs[coverFileId];
            try { return ls ? ls.getItem(thumbKey(coverFileId)) : null; } catch (_) { return null; }
          })() : null;
          const safeThumbUrl = coverFileId
            ? (sanitizeThumbUrl(rawCachedThumb) || sanitizeThumbUrl("https://drive.google.com/thumbnail?id=" + encodeURIComponent(coverFileId) + "&sz=w320"))
            : "";

          open.innerHTML = `
            <div class="resume-thumb-box is-folder${safeThumbUrl ? ' has-thumb' : ''}" aria-hidden="true">
              ${safeThumbUrl ? `<img class="resume-thumb-img loaded" src="${safeThumbUrl}" alt="" loading="lazy" referrerpolicy="no-referrer" />` : ''}
              <span class="resume-play-glyph">📁</span>
            </div>
            <div class="resume-info">
              <span class="resume-title" title="${safeName}">${safeName}</span>
              <span class="resume-time-tag">★ โฟลเดอร์โปรด</span>
            </div>
          `;
          const favImg = open.querySelector ? open.querySelector(".resume-thumb-img") : null;
          if (favImg && favImg.addEventListener) {
            favImg.addEventListener("error", function () {
              favImg.style.display = "none";
              if (favImg.parentElement && favImg.parentElement.classList) favImg.parentElement.classList.remove("has-thumb");
            });
          }
          open.onclick = () => {
            if (win && win.closeMyLibraryDrawer) win.closeMyLibraryDrawer();
            app.navStack = [{ id: item.id, name: item.name }];
            pushHash(item.id);
            openFolderAndReveal(item.id, item.name);
          };
          const remove = doc.createElement("button");
          remove.type = "button";
          remove.className = "favorite-remove-btn";
          remove.textContent = "×";
          remove.setAttribute("aria-label", "ลบ " + item.name + " จากรายการโปรด");
          remove.onclick = (e) => {
            e.stopPropagation();
            app.lsSet("gdv_favorites", JSON.stringify(loadFavoriteFolders().filter(x => x.id !== item.id)));
            if (typeof app.recordPersonalDeletion === "function") app.recordPersonalDeletion("favorites", item.id);
            if (typeof app.schedulePersonalSyncPush === "function") app.schedulePersonalSyncPush();
            renderFavoriteFolders();
            renderBreadcrumb();
          };
          row.append(open, remove);
          grid.appendChild(row);
        });
        section.appendChild(grid);
        if (win && win.updateMyLibraryBadge) win.updateMyLibraryBadge();
      }

      function showFolderCoverStatus(target, failed) {
        if (!target.isConnected) return;
        const doc = app.document || document;
        const previous = target.querySelector(".cover-status");
        if (previous) previous.remove();
        const status = doc.createElement(failed ? "button" : "span");
        status.className = "cover-status";
        status.textContent = failed ? "โหลดปกไม่สำเร็จ · ลองใหม่" : "ไม่มีภาพตัวอย่าง";
        if (failed) {
          status.type = "button";
          status.onclick = event => {
            event.stopPropagation();
            status.remove();
            app.folderCoverQueue.push(target);
            drainFolderCovers();
          };
        }
        target.appendChild(status);
      }

      // The static signal factory needs Safari 16+/Firefox 100+; build the same thing by hand.
      function abortSignalTimeout(ms) {
        const AbortCtrl = app.AbortController || AbortController;
        const setTimer = app.setTimeout || setTimeout;
        const c = new AbortCtrl();
        setTimer(() => c.abort(), ms);
        return c.signal;
      }

      function folderCacheKey(folderId, auth) {
        const mode = (auth && auth.mode) || "none";
        const tokTail = (mode === "bearer" && typeof app.accessToken === "string" && app.accessToken)
          ? app.accessToken.slice(-12)
          : mode;
        return tokTail + "::" + String(folderId || "");
      }

      async function findFolderCover(folderId) {
        const fetchFn = app.fetch || fetch;
        const auth = authParams();
        if (auth.mode === "none") return null;
        const signal = abortSignalTimeout(12000);
        const selected = app.readPersonalData().covers.find(item => item.id === folderId);
        if (selected) {
          let url = "https://www.googleapis.com/drive/v3/files/" + encodeURIComponent(selected.fileId) + "?fields=thumbnailLink,mimeType";
          if (auth.mode === "key") url += "&key=" + encodeURIComponent(app.apiKey);
          const response = await fetchFn(url, { headers: auth.headers || {}, signal });
          if (!response.ok) throw new Error("Selected cover unavailable");
          const file = await response.json();
          if (!file.thumbnailLink) throw new Error("Selected cover has no thumbnail");
          return { url: typeof upgradeDriveThumbUrl === "function" ? upgradeDriveThumbUrl(file.thumbnailLink, 1200) : file.thumbnailLink, video: false };
        }
        let pageToken = "";
        // Bound API work; only inspect media directly inside this folder.
        const driveFlags = "&supportsAllDrives=true&includeItemsFromAllDrives=true";
        for (let page = 0; page < 3; page++) {
          const query = "'" + folderId.replace(/'/g, "\\'") + "' in parents and trashed=false and (mimeType contains 'image/' or mimeType contains 'video/')";
          let url = "https://www.googleapis.com/drive/v3/files?q=" + encodeURIComponent(query) +
            "&orderBy=name&pageSize=100&fields=files(thumbnailLink,mimeType),nextPageToken" + driveFlags;
          if (pageToken) url += "&pageToken=" + encodeURIComponent(pageToken);
          if (auth.mode === "key") url += "&key=" + encodeURIComponent(app.apiKey);
          const response = await fetchFn(url, { headers: auth.headers || {}, signal });
          if (!response.ok) throw new Error("Folder cover unavailable");
          const data = await response.json();
          const file = (data && data.files || []).find(f => f.thumbnailLink);
          if (file) return { url: typeof upgradeDriveThumbUrl === "function" ? upgradeDriveThumbUrl(file.thumbnailLink, 1200) : file.thumbnailLink, video: file.mimeType.startsWith("video/") };
          pageToken = data && data.nextPageToken;
          if (!pageToken) break;
        }
        // Fallback: inspect up to 4 immediate subfolders when media lives one level deeper (e.g. Month 7 event folders).
        try {
          const subQuery = "'" + folderId.replace(/'/g, "\\'") + "' in parents and trashed=false and mimeType='application/vnd.google-apps.folder'";
          let subUrl = "https://www.googleapis.com/drive/v3/files?q=" + encodeURIComponent(subQuery) +
            "&orderBy=name&pageSize=4&fields=files(id)" + driveFlags;
          if (auth.mode === "key") subUrl += "&key=" + encodeURIComponent(app.apiKey);
          const subRes = await fetchFn(subUrl, { headers: auth.headers || {}, signal });
          if (subRes && subRes.ok) {
            const subData = await subRes.json().catch(() => null);
            const subs = (subData && subData.files) || [];
            for (const sub of subs) {
              if (!sub || !sub.id) continue;
              const innerQ = "'" + String(sub.id).replace(/'/g, "\\'") + "' in parents and trashed=false and (mimeType contains 'image/' or mimeType contains 'video/')";
              let innerUrl = "https://www.googleapis.com/drive/v3/files?q=" + encodeURIComponent(innerQ) +
                "&orderBy=name&pageSize=20&fields=files(thumbnailLink,mimeType)" + driveFlags;
              if (auth.mode === "key") innerUrl += "&key=" + encodeURIComponent(app.apiKey);
              const innerRes = await fetchFn(innerUrl, { headers: auth.headers || {}, signal });
              if (!innerRes || !innerRes.ok) continue;
              const innerData = await innerRes.json().catch(() => null);
              const innerFile = ((innerData && innerData.files) || []).find(f => f.thumbnailLink);
              if (innerFile) return { url: typeof upgradeDriveThumbUrl === "function" ? upgradeDriveThumbUrl(innerFile.thumbnailLink, 1200) : innerFile.thumbnailLink, video: innerFile.mimeType.startsWith("video/") };
            }
          }
        } catch (_) {}
        return null;
      }

      function observeFolderCovers(root) {
        app.folderCoverObserved.forEach(el => {
          if (!el.isConnected) {
            app.folderCoverObserver.unobserve(el);
            app.folderCoverObserved.delete(el);
          }
        });
        root.querySelectorAll("[data-folder-cover]").forEach(el => {
          if (el.dataset.coverObserved) return;
          el.dataset.coverObserved = "1";
          if (app.folderCoverObserver) {
            app.folderCoverObserved.add(el);
            app.folderCoverObserver.observe(el);
          } else app.folderCoverQueue.push(el);
        });
        drainFolderCovers();
      }

      function drainFolderCovers() {
        const doc = app.document || (typeof document !== "undefined" ? document : null);
        while (app.folderCoverActive < 3 && app.folderCoverQueue.length) {
          const target = app.folderCoverQueue.shift();
          if (!target.isConnected || app.readPersonalData().hideCovers) continue;
          const coverVersion = target.dataset.coverVersion;
          app.folderCoverActive++;
          const id = target.dataset.folderCover;
          const key = (app.accessToken || app.apiKey) + ":" + id;
          let cached = app.folderCoverCache.get(key);
          if (!cached || cached.expires < Date.now()) {
            cached = { expires: Date.now() + 1800000, value: findFolderCover(id) };
            app.folderCoverCache.set(key, cached);
            if (app.folderCoverCache.size > 600) app.folderCoverCache.delete(app.folderCoverCache.keys().next().value);
          }
          cached.value.then(cover => {
            if (!target.isConnected || target.dataset.coverVersion !== coverVersion || app.readPersonalData().hideCovers) return;
            if (!cover) { showFolderCoverStatus(target, false); return; }
            const img = doc.createElement("img");
            img.className = "thumb-img";
            img.alt = "";
            img.decoding = "async";
            img.referrerPolicy = "no-referrer";
            img.onload = () => {
              if (!target.isConnected || target.dataset.coverVersion !== coverVersion || app.readPersonalData().hideCovers) return;
              target.appendChild(img);
              if (cover.video) {
                const badge = doc.createElement("span");
                badge.className = "folder-video-badge";
                badge.textContent = "▶";
                badge.title = "ปกจากวิดีโอ";
                target.appendChild(badge);
              }
            };
            img.onerror = () => { app.folderCoverCache.delete(key); if (target.dataset.coverVersion === coverVersion && !app.readPersonalData().hideCovers) showFolderCoverStatus(target, true); };
            img.src = cover.url;
          }).catch(() => { app.folderCoverCache.delete(key); if (target.dataset.coverVersion === coverVersion && !app.readPersonalData().hideCovers) showFolderCoverStatus(target, true); }).finally(() => {
            app.folderCoverActive--;
            drainFolderCovers();
          });
        }
      }

      async function listFolder(folderId, folderName, options) {
        const doc = app.document || document;
        const win = app.window || (typeof window !== "undefined" ? window : null);
        const fetchFn = app.fetch || fetch;
        const AbortCtrl = app.AbortController || AbortController;
        const EvCtor = app.Event || Event;
        const raf = app.requestAnimationFrame || requestAnimationFrame;
        const setTimer = app.setTimeout || setTimeout;
        const clearTimer = app.clearTimeout || clearTimeout;
        saveFolderPosition();
        const linkErrEl = doc && typeof doc.getElementById === "function" ? doc.getElementById("linkError") : null;
        if (linkErrEl && linkErrEl.classList) linkErrEl.classList.remove("show");
        app.displayedFolderId = null;
        if ('visibleFiles' in app) app.visibleFiles = null;
        if (typeof activeLoadMoreObserver !== "undefined" && activeLoadMoreObserver) {
          try { activeLoadMoreObserver.disconnect(); } catch (_) {}
          activeLoadMoreObserver = null;
        }
        const request = ++app.folderRequest;
        if (app.folderAbort) app.folderAbort.abort();
        const controller = app.folderAbort = new AbortCtrl();
        renderBreadcrumb();
        if (typeof updateDriveShortcutActive === "function") updateDriveShortcutActive(folderId);

        const isSearch = typeof folderId === "string" && folderId.indexOf("__SEARCH__:") === 0;
        const isSharedDrive = typeof folderId === "string" && folderId.indexOf("__SHARED_DRIVE__:") === 0;
        const isVirtual = typeof folderId === "string" && (
          folderId === "__MY_DRIVE__" ||
          folderId === "__SHARED_WITH_ME__" ||
          folderId === "__RECENT__" ||
          folderId === "__STARRED__" ||
          isSearch ||
          isSharedDrive
        );

        if (isSearch && !folderId.slice("__SEARCH__:".length).trim()) {
          if (typeof renderFiles === "function") renderFiles([]);
          app.displayedFolderId = folderId;
          return;
        }

        const auth = authParams();
        if (auth.mode === "none" || (isVirtual && auth.mode !== "bearer")) {
          if (isVirtual && typeof renderNeedOAuthForDrive === "function") {
            renderNeedOAuthForDrive(folderName || folderId, folderId);
          } else if (typeof app.renderNeedAuth === "function") {
            app.renderNeedAuth();
          }
          return;
        }

        const forceRefresh = !!(options && options.forceRefresh);
        const cacheKey = (typeof folderCacheKey === "function") ? folderCacheKey(folderId, auth) : null;
        if (!forceRefresh && cacheKey && typeof folderRamCache !== "undefined") {
          const cachedEntry = folderRamCache.get(cacheKey);
          if (cachedEntry && cachedEntry.expiresAt > Date.now()) {
            renderFiles(cachedEntry.files, { fromCache: true });
            app.displayedFolderId = folderId;
            const saved = app.folderPositions.get(folderId);
            const search = doc.getElementById("fileSearch");
            if (saved && search && saved.query && search.value !== saved.query) {
              search.value = saved.query;
              search.dispatchEvent(new EvCtor("input"));
            }
            raf(() => {
              if (request !== app.folderRequest) return;
              if (saved && win) win.scrollTo({ top: saved.y, behavior: "instant" });
              else doc.getElementById("browserCard").scrollIntoView({ block: "start", behavior: "instant" });
            });
            return;
          }
          if (cachedEntry) folderRamCache.delete(cacheKey);
        }

        renderLoading(folderName);
        let timeout = null;
        const resetPageTimeout = () => {
          if (timeout) clearTimer(timeout);
          timeout = setTimer(() => controller.abort(), 30000);
        };
        resetPageTimeout();

        try {
          let collected = [];
          let pageToken = null;
          let maxItems = Infinity;
          const safeFolderId = String(folderId || "").replace(/\\/g, "\\\\").replace(/'/g, "\\'");
          let query = "'" + safeFolderId + "' in parents and trashed=false";
          let orderBy = "folder,name";

          if (folderId === "__MY_DRIVE__") {
            query = "'root' in parents and trashed=false";
            orderBy = "folder,name";
          } else if (folderId === "__SHARED_WITH_ME__") {
            query = "sharedWithMe=true and trashed=false";
            orderBy = "folder,name";
          } else if (folderId === "__RECENT__") {
            query = "trashed=false and mimeType != 'application/vnd.google-apps.folder'";
            orderBy = "viewedByMeTime desc,modifiedTime desc";
            maxItems = 200;
          } else if (folderId === "__STARRED__") {
            query = "starred=true and trashed=false";
            orderBy = "folder,name";
          } else if (isSearch) {
            const rawQ = folderId.slice("__SEARCH__:".length).trim();
            const safeQ = rawQ.replace(/\\/g, "\\\\").replace(/'/g, "\\'");
            query = "name contains '" + safeQ + "' and trashed=false";
            orderBy = "folder,name";
            maxItems = 500;
          } else if (isSharedDrive) {
            const sdId = folderId.slice("__SHARED_DRIVE__:".length).trim().replace(/\\/g, "\\\\").replace(/'/g, "\\'");
            query = "'" + sdId + "' in parents and trashed=false";
            orderBy = "folder,name";
          }

          while (true) {
            resetPageTimeout();
            const pageSize = maxItems < 1000 ? Math.min(maxItems - collected.length, 1000) : 1000;
            let url = "https://www.googleapis.com/drive/v3/files?q=" +
              encodeURIComponent(query) +
              "&orderBy=" + encodeURIComponent(orderBy) +
              "&pageSize=" + pageSize +
              "&supportsAllDrives=true&includeItemsFromAllDrives=true" +
              (isSharedDrive ? ("&corpora=drive&driveId=" + encodeURIComponent(folderId.slice("__SHARED_DRIVE__:".length).trim())) : "") +
              "&fields=files(id,name,mimeType,thumbnailLink,iconLink,modifiedTime,viewedByMeTime,size,videoMediaMetadata(width,height)),nextPageToken";
            if (pageToken) url += "&pageToken=" + encodeURIComponent(pageToken);
            if (auth.mode === "key") url += "&key=" + encodeURIComponent(app.apiKey);

            const res = await fetchFn(url, { headers: auth.headers || {}, signal: controller.signal });
            if (!res.ok) {
              const err = await res.json().catch(() => ({}));
              const failure = new Error(err.error?.message || ("HTTP " + res.status));
              failure.status = res.status;
              failure.reason = (err.error && err.error.errors && err.error.errors[0] && err.error.errors[0].reason) || "";
              throw failure;
            }
            const data = await res.json();
            if (request !== app.folderRequest) return;
            collected = collected.concat(data.files || []);
            const progEl = doc.getElementById("loadingProgressCount");
            if (progEl && collected.length) {
              progEl.textContent = "พบแล้ว " + collected.length.toLocaleString("th-TH") + " รายการ กำลังโหลดต่อ…";
            }
            pageToken = data.nextPageToken;
            if (!pageToken || collected.length >= maxItems) break;
          }

          if (request === app.folderRequest) {
            if (cacheKey && typeof folderRamCache !== "undefined") {
              if (folderRamCache.size >= (typeof FOLDER_RAM_CACHE_MAX === "number" ? FOLDER_RAM_CACHE_MAX : 50)) {
                const oldestKey = folderRamCache.keys().next().value;
                if (oldestKey !== undefined) folderRamCache.delete(oldestKey);
              }
              folderRamCache.set(cacheKey, {
                files: collected,
                expiresAt: Date.now() + (typeof FOLDER_RAM_CACHE_TTL_MS === "number" ? FOLDER_RAM_CACHE_TTL_MS : 300000)
              });
            }
            renderFiles(collected);
            app.displayedFolderId = folderId;
            const saved = app.folderPositions.get(folderId);
            const search = doc.getElementById("fileSearch");
            if (saved && search && saved.query && search.value !== saved.query) {
              search.value = saved.query;
              search.dispatchEvent(new EvCtor("input"));
            }
            raf(() => {
              if (request !== app.folderRequest) return;
              if (saved && win) win.scrollTo({ top: saved.y, behavior: "instant" });
              else doc.getElementById("browserCard").scrollIntoView({ block: "start", behavior: "instant" });
            });
          }
        } catch (e) {
          if (request !== app.folderRequest) return;
          renderApiError(e, folderId);
        } finally {
          if (timeout) clearTimer(timeout);
        }
      }

      function renderLoading(targetName) {
        let cards = "";
        for (let i = 0; i < 8; i++) {
          cards += '<div class="sk-card"><div class="sk-thumb"></div><div class="sk-line"></div><div class="sk-line short"></div></div>';
        }
        const current = app.navStack[app.navStack.length - 1];
        const name = targetName || (current ? current.name : "โฟลเดอร์");
        app.filesWrap.innerHTML =
          '<div class="folder-loading-box" role="status">' +
            '<div class="folder-loading-header">' +
              '<span class="folder-spinner" aria-hidden="true"></span>' +
              '<div>' +
                '<span>กำลังเปิดโฟลเดอร์: <strong style="color:var(--text-strong);">' + app.escapeHtml(name) + '</strong>…</span>' +
                '<span id="loadingProgressCount" style="display:block;font-size:.78rem;color:var(--muted);margin-top:2px;"></span>' +
              '</div>' +
            '</div>' +
            '<div class="sk-grid" aria-hidden="true">' + cards + '</div>' +
          '</div>';
      }

      function classifyApiError(code, reason, signedIn) {
        if ((code >= 500 && code <= 599) || reason === "backendError") return "server";
        if (code === 429) return "quota";
        if (code === 404) return "notfound";
        if (code === 401) return signedIn ? "session" : "signedout";
        if (code === 403) {
          if (/(rateLimit|QuotaExceeded|dailyLimit|quota|sharingRateLimit)/i.test(reason || "")) return "quota";
          return signedIn ? "permission" : "signedout";
        }
        return "network";
      }

      function renderApiError(errorObj, folderId) {
        const doc = app.document || document;
        const nav = app.navigator || (typeof navigator !== "undefined" ? navigator : null);
        const coll = app.XBEP_COLLECTION || (typeof XBEP_COLLECTION !== "undefined" ? XBEP_COLLECTION : null);
        const code = errorObj ? errorObj.status : null;
        const reason = errorObj ? (errorObj.reason || "") : "";
        const isAbort = errorObj && (errorObj.name === "AbortError" || (errorObj.message && errorObj.message.includes("aborted")));
        const isOffline = nav && !nav.onLine;
        const signedIn = !!app.accessToken;

        let errCategory = classifyApiError(code, reason, signedIn);
        let badgeText = "📡 เครือข่าย / สัญญาณขัดข้อง";
        let titleText = "เชื่อมต่อไม่สำเร็จ หรือคำขอหมดเวลา";
        let descText = isAbort
          ? "โหลดนานเกิน 30 วินาที หรือถูกยกเลิกเนื่องจากสัญญาณช้า กรุณากดลองใหม่อีกครั้ง"
          : isOffline
            ? "อุปกรณ์ของคุณออฟไลน์อยู่ กรุณาตรวจสอบการเชื่อมต่ออินเทอร์เน็ต"
            : (errorObj && errorObj.message) ? app.escapeHtml(errorObj.message) : "ไม่สามารถติดต่อ Google Drive API ได้ กรุณากดลองใหม่อีกครั้ง";

        if (errCategory === "signedout") {
          badgeText = "🔑 ยังไม่ได้ลงชื่อเข้าใช้";
          titleText = "ลงชื่อเข้าใช้ก่อนถึงจะเปิดโฟลเดอร์นี้ได้";
          descText = "ตอนนี้แอปทำงานในโหมดสาธารณะ (ยังไม่ได้ลงชื่อเข้าใช้) จึงเห็นได้เฉพาะโฟลเดอร์สาธารณะ — โฟลเดอร์ที่เจ้าของแชร์ให้บัญชีเฉพาะจะขึ้นว่าไม่มีสิทธิ์เสมอ ลงชื่อเข้าใช้ด้วยบัญชี Google ที่มีสิทธิ์ แล้วกดลองใหม่";
        } else if (errCategory === "session") {
          badgeText = "⏳ การลงชื่อเข้าใช้หมดอายุ";
          titleText = "ลงชื่อเข้าใช้อีกครั้งเพื่อใช้งานต่อ";
          descText = "การยืนยันกับ Google หมดอายุไปแล้ว ลงชื่อเข้าใช้ใหม่ด้วยบัญชีที่มีสิทธิ์เข้าถึงโฟลเดอร์นี้ แล้วกดลองใหม่";
        } else if (errCategory === "server") {
          badgeText = "🛠️ Google Drive ขัดข้องชั่วคราว";
          titleText = "เซิร์ฟเวอร์ Google ยังไม่สามารถตอบคำขอได้";
          descText = "กรุณารอสักครู่แล้วกดลองใหม่ หากยังไม่สำเร็จ ให้ลองเปิดใน Google Drive โดยตรง";
        } else if (errCategory === "quota") {
          badgeText = "⏳ โควตา API เต็มชั่วคราว";
          titleText = "มีคำขอมากเกินไปชั่วคราว (ไม่ใช่ปัญหาสิทธิ์)";
          descText = "Google Drive API จำกัดจำนวนคำขอชั่วคราว กรุณารอสักครู่ (10-30 วินาที) แล้วกดปุ่มลองใหม่";
        } else if (errCategory === "permission") {
          badgeText = "🔒 ไม่มีสิทธิ์เข้าถึง (Access Denied)";
          titleText = "บัญชีที่ล็อกอินอยู่ยังไม่มีสิทธิ์ดูโฟลเดอร์นี้";
          descText = "เจ้าของโฟลเดอร์ยังไม่ได้แชร์กับบัญชีที่ล็อกอินอยู่ — กด 'เปิดใน Drive' เพื่อขอสิทธิ์จากเจ้าของ หรือสลับไปบัญชี Google ที่มีสิทธิ์ แล้วกดลองใหม่";
        } else if (errCategory === "notfound") {
          badgeText = "🗑️ ไม่พบโฟลเดอร์ (404 Not Found)";
          titleText = "ไม่พบโฟลเดอร์ หรือลิงก์เสีย";
          descText = "โฟลเดอร์นี้อาจถูกลบ ย้าย หรือลิงก์หมดอายุไปแล้ว คุณสามารถลองตรวจสอบลิงก์สำรอง หรือกลับไปยังหน้าคลัง";
        }

        const current = app.navStack[app.navStack.length - 1];
        const activeId = folderId || (current ? current.id : null);

        // ตรวจสอบว่าคอลเลกชันปัจจุบันมีลิงก์สำรอง (MEGA / OD / MF) หรือไม่
        let altLinksHtml = "";
        if (activeId && coll) {
          const item = coll.find(x => x.id === activeId);
          if (item) {
            const alts = [];
            const safeMirrorUrl = u => (/^https?:\/\//i.test(String(u || "").trim()) ? app.escapeAttr(String(u).trim()) : "");
            const megaHref = (item.mega_url && !item.mega_dead) ? safeMirrorUrl(item.mega_url) : "";
            const odHref = item.od_url ? safeMirrorUrl(item.od_url) : "";
            const mfHref = item.mf_url ? safeMirrorUrl(item.mf_url) : "";
            if (megaHref) alts.push('<a class="btn-ghost btn-mega" href="' + megaHref + '" target="_blank" rel="noopener" style="padding:6px 12px;font-size:0.82rem;text-decoration:none;">เปิด MEGA ↗</a>');
            if (odHref) alts.push('<a class="btn-ghost btn-od" href="' + odHref + '" target="_blank" rel="noopener" style="padding:6px 12px;font-size:0.82rem;text-decoration:none;">เปิด OneDrive ↗</a>');
            if (mfHref) alts.push('<a class="btn-ghost btn-mf" href="' + mfHref + '" target="_blank" rel="noopener" style="padding:6px 12px;font-size:0.82rem;text-decoration:none;">เปิด MediaFire ↗</a>');
            if (alts.length) {
              altLinksHtml = '<div style="margin-top:14px;padding-top:12px;border-top:1px solid var(--border-soft);display:flex;align-items:center;justify-content:center;gap:8px;flex-wrap:wrap;"><span style="font-size:0.78rem;color:var(--muted);">มีลิงก์สำรอง:</span> ' + alts.join(" ") + '</div>';
            }
          }
        }

        const driveDirectUrl = activeId
          ? (typeof driveFolderWebUrl === "function" ? driveFolderWebUrl(activeId) : ("https://drive.google.com/drive/folders/" + encodeURIComponent(activeId)))
          : "";
        const driveDirectLink = driveDirectUrl
          ? '<a class="btn-ghost" href="' + app.escapeAttr(driveDirectUrl) + '" target="_blank" rel="noopener" style="min-height:40px;padding:8px 14px;display:inline-flex;align-items:center;gap:5px;text-decoration:none;"><span>เปิดใน Drive ↗</span></a>'
          : '';

        const retryCurrentFolder = function () {
          const cur = app.navStack[app.navStack.length - 1];
          if (cur) openFolderAndReveal(cur.id, cur.name);
        };
        const needAuthBtn = errCategory === "signedout" || errCategory === "session";
        const refreshBtnSvg = '<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M21.5 2v6h-6M21.34 15.57a10 10 0 1 1-.57-8.38l5.67-5.67"/></svg>';
        const authBtnSvg = '<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2"/><circle cx="12" cy="7" r="4"/></svg>';
        const switchBtnSvg = '<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M16 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2"/><circle cx="8.5" cy="7" r="4"/><line x1="20" y1="8" x2="20" y2="14"/><line x1="23" y1="11" x2="17" y2="11"/></svg>';
        const primaryBtnHtml = needAuthBtn
          ? '<button type="button" class="btn-primary" id="errSignIn" style="min-height:40px;padding:8px 18px;display:inline-flex;align-items:center;gap:6px;">' + authBtnSvg + '<span>ลงชื่อเข้าใช้และลองใหม่</span></button>'
          : '<button type="button" class="btn-primary" id="retryFolder" style="min-height:40px;padding:8px 18px;display:inline-flex;align-items:center;gap:6px;">' + refreshBtnSvg + '<span>ลองใหม่</span></button>';
        const switchAccountBtnHtml = errCategory === "permission"
          ? '<button type="button" class="btn-ghost" id="errSwitchAccount" style="min-height:40px;padding:8px 14px;display:inline-flex;align-items:center;gap:6px;">' + switchBtnSvg + '<span>สลับบัญชี Google</span></button>'
          : '';

        app.filesWrap.innerHTML =
          '<div class="state-box error-state ' + errCategory + '" style="max-width:540px;margin:24px auto;text-align:center;">' +
            '<div class="err-badge" style="display:inline-block;padding:3px 10px;font-size:0.75rem;border-radius:20px;margin-bottom:12px;font-weight:600;">' + badgeText + '</div>' +
            '<h3 style="margin-bottom:8px;font-size:1.1rem;color:var(--text-strong);">' + titleText + '</h3>' +
            '<p style="color:var(--muted);font-size:0.86rem;line-height:1.5;margin-bottom:18px;">' + descText + '</p>' +
            '<div style="display:flex;align-items:center;justify-content:center;gap:8px;flex-wrap:wrap;">' +
              primaryBtnHtml +
              driveDirectLink +
              switchAccountBtnHtml +
              '<button type="button" class="btn-ghost" id="errBackHome" style="min-height:40px;padding:8px 14px;">กลับคลัง</button>' +
            '</div>' +
            altLinksHtml +
          '</div>';

        const retryBtn = doc.getElementById("retryFolder");
        if (retryBtn) {
          retryBtn.addEventListener("click", retryCurrentFolder);
        }
        const signInBtn = doc.getElementById("errSignIn");
        if (signInBtn) {
          signInBtn.addEventListener("click", function () {
            signInBtn.disabled = true;
            ensureToken(code === 401).then(function (t) { if (t) retryCurrentFolder(); else signInBtn.disabled = false; });
          });
        }
        const switchAccountBtn = doc.getElementById("errSwitchAccount");
        if (switchAccountBtn) {
          switchAccountBtn.addEventListener("click", function () {
            switchAccountBtn.disabled = true;
            switchGoogleAccount().then(function (t) { if (t) retryCurrentFolder(); else switchAccountBtn.disabled = false; });
          });
        }
        const homeBtn = doc.getElementById("errBackHome");
        if (homeBtn) {
          homeBtn.addEventListener("click", goHome);
        }
      }

      function folderRecovery() {
        // ปุ่มกู้คืนสำหรับ state-box "ไม่พบไฟล์ที่เข้าถึงได้" (โฟลเดอร์ว่าง/ไฟล์ข้างในไม่มีสิทธิ์)
        const cur = app.navStack[app.navStack.length - 1];
        const driveDirectUrl = cur && cur.id
          ? (typeof driveFolderWebUrl === "function" ? driveFolderWebUrl(cur.id) : ("https://drive.google.com/drive/folders/" + encodeURIComponent(cur.id)))
          : "";
        const driveDirectLink = driveDirectUrl
          ? '<a class="btn-ghost" href="' + app.escapeAttr(driveDirectUrl) + '" target="_blank" rel="noopener" style="min-height:36px;padding:7px 12px;display:inline-flex;align-items:center;gap:5px;text-decoration:none;"><span>เปิดใน Drive ↗</span></a>'
          : '';
        return '<div style="display:flex;align-items:center;justify-content:center;gap:8px;flex-wrap:wrap;margin-top:14px;">' +
                 '<button type="button" class="btn-primary" id="emptyBackHome" style="min-height:36px;padding:7px 14px;">กลับคลัง</button>' +
                 driveDirectLink +
               '</div>';
      }

      function renderFiles(files, renderOpts) {
        const doc = app.document || document;
        const win = app.window || (typeof window !== "undefined" ? window : null);
        const ls = app.localStorage || (typeof localStorage !== "undefined" ? localStorage : null);
        const IO = app.IntersectionObserver || (typeof IntersectionObserver !== "undefined" ? IntersectionObserver : null);
        if (activeLoadMoreObserver) {
          try { activeLoadMoreObserver.disconnect(); } catch (_) {}
          activeLoadMoreObserver = null;
        }

        renderBreadcrumb();

        app.allFiles = files; // เก็บไว้สำหรับค้นหา/สลับ media

        app.mediaThumbs = {};

        const persistThumbs = files.length <= 120;
        files.forEach(function (f) {
          if (f.thumbnailLink) {
            const hiResThumb = upgradeDriveThumbUrl(f.thumbnailLink, 1200);
            app.mediaThumbs[f.id] = hiResThumb;
            if (persistThumbs && ls) {
              try { ls.setItem(thumbKey(f.id), hiResThumb); } catch (_) {}
            }
          }
        });

        if (!files.length) {
          if ('visibleFiles' in app) app.visibleFiles = [];
          const curEmpty = app.navStack[app.navStack.length - 1];
          const isSearchEmpty = curEmpty && typeof curEmpty.id === "string" && curEmpty.id.indexOf("__SEARCH__:") === 0;
          const emptyTitle = isSearchEmpty ? "ไม่พบไฟล์ที่ตรงกับคำค้นหา" : "ไม่พบไฟล์ที่เข้าถึงได้";
          const emptyDesc = isSearchEmpty
            ? "ลองเปลี่ยนคำค้นหา หรือตรวจสอบว่ามีไฟล์ชื่อดังกล่าวใน Google Drive ของคุณ"
            : "โฟลเดอร์อาจว่าง หรือบัญชีปัจจุบันไม่มีสิทธิ์ดูไฟล์ภายใน ลองเปิดใน Google Drive หรือลงชื่อเข้าใช้บัญชีที่มีสิทธิ์";

          app.filesWrap.innerHTML =
            '<div class="state-box">' +
              '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M22 19a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h5l2 3h9a2 2 0 0 1 2 2z"/></svg>' +
              '<h3>' + emptyTitle + '</h3><p>' + emptyDesc + '</p>' + folderRecovery() +
            '</div>';

          const emptyBackBtn = doc.getElementById("emptyBackHome");
          if (emptyBackBtn) emptyBackBtn.addEventListener("click", goHome);

          return;
        }

        const folderCount = files.filter(f => f.mimeType === "application/vnd.google-apps.folder").length;
        const fileCount = files.length - folderCount;
        const totalBytes = files.reduce(function (sum, f) {
          if (!f || f.mimeType === "application/vnd.google-apps.folder") return sum;
          const n = Number(f.size);
          return sum + (Number.isFinite(n) && n > 0 ? n : 0);
        }, 0);
        const sizePart = totalBytes > 0 && typeof app.formatSize === "function" ? (" · " + app.formatSize(totalBytes)) : "";
        const cachePart = (renderOpts && renderOpts.fromCache) ? " · ⚡ แคช" : "";

        app.currentFolderId = app.navStack.length ? app.navStack[app.navStack.length - 1].id : null;
        const isVirtualCurrent = isVirtualFolderId(app.currentFolderId);
        const isRecentRoot = app.currentFolderId === "__RECENT__";

        // ===== ชิปกรองชนิดไฟล์ (แสดงเฉพาะประเภทที่มีจริง) =====
        const FILTERS = [
          { key: "all", label: "ทั้งหมด" },
          { key: "folder", label: "โฟลเดอร์" },
          { key: "image", label: "รูป" },
          { key: "video", label: "วิดีโอ" },
          { key: "audio", label: "เสียง" },
          { key: "doc", label: "เอกสาร" }
        ];

        const typeCounts = { all: files.length };
        files.forEach(function (f) {
          const t = app.fileTypeOf(f);
          typeCounts[t] = (typeCounts[t] || 0) + 1;
        });

        let chipsHtml = "";
        FILTERS.forEach(function (flt) {
          const n = typeCounts[flt.key] || 0;
          if (flt.key !== "all" && !n) return;
          chipsHtml += '<button type="button" class="filter-chip' + (flt.key === "all" ? " active" : "") + '" data-filter="' + flt.key + '">' + flt.label + ' <span>' + n + '</span></button>';
        });

        let html = '<div class="files-header">' +
          '<div>' +
            '<h2 style="margin: 0; padding-bottom: 2px;">' + app.escapeHtml(app.navStack[app.navStack.length - 1].name) + '</h2>' +
            '<span class="files-count" id="filesCount">' + folderCount + ' โฟลเดอร์ · ' + fileCount + ' ไฟล์' + sizePart + cachePart + '</span>' +
          '</div>' +
          '<div class="search-wrap">' +
            '<input type="text" id="fileSearch" placeholder="ค้นหาในโฟลเดอร์นี้…" aria-label="ค้นหาเฉพาะโฟลเดอร์นี้ ไม่รวมโฟลเดอร์ย่อย" autocomplete="off" />' +
            '<small class="search-scope">เฉพาะโฟลเดอร์นี้ ไม่รวมโฟลเดอร์ย่อย</small>' +
            '<button type="button" class="search-clear" id="searchClear" title="ล้างค้นหา" style="display:none;">&times;</button>' +
          '</div>' +
          '<div class="view-toggle" id="viewToggle">' +
            '<button type="button" id="sortBtn" class="" title="จัดเรียง: ชื่อไฟล์">' +
              '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><line x1="4" y1="6" x2="20" y2="6"/><line x1="4" y1="12" x2="14" y2="12"/><line x1="4" y1="18" x2="10" y2="18"/></svg>' +
              '<span id="sortLabel">ชื่อ</span>' +
            '</button>' +
            '<button type="button" id="viewGrid" class="active" title="ตาราง">' +
              '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="3" width="7" height="7"/><rect x="14" y="3" width="7" height="7"/><rect x="14" y="14" width="7" height="7"/><rect x="3" y="14" width="7" height="7"/></svg>' +
            '</button>' +
            '<button type="button" id="viewList" title="รายการ">' +
              '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><line x1="8" y1="6" x2="21" y2="6"/><line x1="8" y1="12" x2="21" y2="12"/><line x1="8" y1="18" x2="21" y2="18"/><line x1="3" y1="6" x2="3.01" y2="6"/><line x1="3" y1="12" x2="3.01" y2="12"/><line x1="3" y1="18" x2="3.01" y2="18"/></svg>' +
            '</button>' +
            '<button type="button" id="densityBtn" class="" title="ขนาดการ์ด: ปกติ">' +
              '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="4" width="5" height="16" rx="1"/><rect x="9.5" y="4" width="5" height="16" rx="1"/><rect x="16" y="4" width="5" height="16" rx="1"/></svg>' +
              '<span id="densityLabel">ปกติ</span>' +
            '</button>' +
            '<button type="button" id="refreshFolderBtn" class="" title="รีเฟรชโฟลเดอร์นี้ (โหลดใหม่จาก Drive)" aria-label="รีเฟรชโฟลเดอร์นี้">' +
              '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M21 2v6h-6"/><path d="M3 12a9 9 0 0 1 15-6.7L21 8"/><path d="M3 22v-6h6"/><path d="M21 12a9 9 0 0 1-15 6.7L3 16"/></svg>' +
            '</button>' +
          '</div>' +
          (isVirtualCurrent ? '' : (
            '<button type="button" class="btn-primary btn-sm" id="folderZipInfo" title="ดูขนาดไฟล์ก่อนเปิด Google Drive เพื่อดาวน์โหลด ZIP" style="display: flex; align-items: center; gap: 4px;">' +
              '<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 3v12m0 0l-4-4m4 4l4-4"/><path d="M4 17v2a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-2"/></svg>' +
              'ดาวน์โหลด ZIP' +
            '</button>'
          )) +
        '</div>' +
        (Object.keys(typeCounts).length > 2 ? '<div class="filter-chips" id="filterChips">' + chipsHtml + '</div>' : '') +
        '<div class="files-grid" id="filesGrid"></div>' +
        '<div class="load-more-wrap" id="loadMoreWrap" style="display:none"><button type="button" class="btn-ghost btn-sm load-more-btn" id="loadMoreBtn">โหลดเพิ่ม</button><div class="load-more-hint" id="loadMoreHint"></div></div>';

        app.filesWrap.innerHTML = html;
        if (app.mbSearch) app.mbSearch.disabled = false; // มีไฟล์แล้ว → ปุ่มค้นหาแถบล่างใช้ได้

        const CHUNK_SIZE = 80;
        let workingList = files.slice();
        let renderedCount = 0;
        let loadMoreObserver = null;
        const gridRoot = doc.getElementById("filesGrid");
        const loadMoreWrap = doc.getElementById("loadMoreWrap");
        const loadMoreBtn = doc.getElementById("loadMoreBtn");
        const loadMoreHint = doc.getElementById("loadMoreHint");

        function disconnectLoadMoreObserver() {
          if (loadMoreObserver) {
            try { loadMoreObserver.disconnect(); } catch (_) {}
            if (activeLoadMoreObserver === loadMoreObserver) activeLoadMoreObserver = null;
            loadMoreObserver = null;
          }
        }

        function ensureLoadMoreObserver() {
          if (!IO || !loadMoreWrap) return;
          if (renderedCount >= workingList.length) {
            disconnectLoadMoreObserver();
            return;
          }
          if (loadMoreObserver) return;
          loadMoreObserver = new IO(function (entries) {
            if (entries.some(function (en) { return en.isIntersecting; })) {
              appendNextChunk();
            }
          }, { rootMargin: "320px 0px" });
          activeLoadMoreObserver = loadMoreObserver;
          loadMoreObserver.observe(loadMoreWrap);
        }

        function buildFileCardHtml(f, idx) {
          const isFolder = f.mimeType === "application/vnd.google-apps.folder";
          const isVideo  = f.mimeType && f.mimeType.startsWith("video/");
          const isImage  = f.mimeType && f.mimeType.startsWith("image/");
          const kind = isFolder ? "folder" : isVideo ? "video" : isImage ? "image" : "file";
          const iconKind = kind === "file" ? app.fileIconKind(f.name, f.mimeType) : kind;
          const dataType = app.fileTypeOf(f);
          let thumbHtml = app.genericIconSvg(iconKind);
          if (f.thumbnailLink && !isFolder) {
            const cardThumb = sanitizeThumbUrl(upgradeDriveThumbUrl(f.thumbnailLink, 480));
            if (cardThumb) thumbHtml += '<img class="thumb-img" src="' + cardThumb + '" alt="" loading="lazy" referrerpolicy="no-referrer" />';
          }
          const ext = app.fileExt(f.name);
          const badgeText = isFolder ? "Folder" : kind !== "file" ? kind : iconKind === "pdf" ? "PDF" : (ext || "file");
          const subBits = [];
          if (isFolder) subBits.push("โฟลเดอร์");
          else if (f.size) subBits.push(app.formatSize(f.size));
          const dateTxt = app.formatDateTh(f.modifiedTime);
          if (dateTxt) subBits.push(dateTxt);
          const subText = subBits.join(" · ");
          const playOverlay = isVideo ? '<div class="play-overlay"><svg viewBox="0 0 24 24" fill="currentColor"><path d="M8 5v14l11-7z"/></svg></div>' : "";
          const delay = Math.min((idx % CHUNK_SIZE) * 0.015, 0.24);
          return (
            '<div class="file-card" data-id="' + app.escapeAttr(f.id) + '" data-kind="' + kind + '" data-type="' + dataType + '" data-mime="' + app.escapeAttr(f.mimeType || '') + '" data-name="' + app.escapeAttr(f.name) + '" data-size="' + (f.size || '') + '" data-date="' + app.escapeAttr(f.modifiedTime || '') + '" style="animation-delay:' + delay + 's">' +
              '<div class="file-thumb"' + (isFolder ? ' data-folder-cover="' + app.escapeAttr(f.id) + '"' : '') + '>' +
                '<span class="thumb-badge ' + kind + '">' + app.escapeHtml(badgeText) + '</span>' +
                (app.squirtFile(f.name) ? '<span class="squirt-badge" title="น้ำพุ่ง Squirting (จับจากชื่อไฟล์)">💦</span>' : '') +
                thumbHtml + playOverlay +
              '</div>' +
              '<div class="file-meta">' +
                '<div class="file-meta-content">' +
                  '<div class="file-name" title="' + app.escapeAttr(f.name) + '">' + app.escapeHtml(f.name) + '</div>' +
                  '<div class="file-sub">' + app.escapeHtml(subText) + '</div>' +
                '</div>' +
                '<button type="button" class="dl-btn" title="' + (isFolder ? 'เปิดโฟลเดอร์ใน Google Drive' : 'ดาวน์โหลดไฟล์') + '" data-dl-id="' + app.escapeAttr(f.id) + '" data-dl-kind="' + kind + '">' +
                  (isFolder ?
                    '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6"/><polyline points="15 3 21 3 21 9"/><line x1="10" y1="14" x2="21" y2="3"/></svg>' :
                    '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="7 10 12 15 17 10"/><line x1="12" y1="15" x2="12" y2="3"/></svg>') +
                '</button>' +
              '</div>' +
            '</div>'
          );
        }

        function bindChunkHandlers(container) {
          container.querySelectorAll(".thumb-img:not([data-bound])").forEach(function (img) {
            img.dataset.bound = "1";
            img.addEventListener("error", function () { img.style.display = "none"; });
          });
          container.querySelectorAll(".file-card:not([data-bound])").forEach(function (card) {
            card.dataset.bound = "1";
            card.addEventListener("click", function () {
              handleFileClick(card.dataset.id, card.dataset.kind, card.dataset.name, card.dataset.mime);
            });
          });
          container.querySelectorAll(".dl-btn:not([data-bound])").forEach(function (btn) {
            btn.dataset.bound = "1";
            btn.addEventListener("click", function (e) {
              e.stopPropagation();
              const id = btn.dataset.dlId;
              const kind = btn.dataset.dlKind;
              if (kind === "folder") {
                if (win && win.open) win.open("https://drive.google.com/drive/folders/" + encodeURIComponent(id), "_blank", "noopener,noreferrer");
              } else {
                if (win && win.open) win.open("https://drive.google.com/uc?export=download&id=" + encodeURIComponent(id), "_blank", "noopener,noreferrer");
              }
            });
          });
        }

        function updateLoadMoreUI() {
          const remaining = workingList.length - renderedCount;
          if (remaining > 0) {
            if (loadMoreWrap) loadMoreWrap.style.display = "flex";
            if (loadMoreBtn) loadMoreBtn.textContent = "โหลดเพิ่มอีก " + Math.min(CHUNK_SIZE, remaining) + " รายการ";
            if (loadMoreHint) loadMoreHint.textContent = "แสดงแล้ว " + renderedCount.toLocaleString("th-TH") + " / " + workingList.length.toLocaleString("th-TH") + " รายการ";
            ensureLoadMoreObserver();
          } else {
            if (loadMoreWrap) loadMoreWrap.style.display = "none";
            disconnectLoadMoreObserver();
          }
        }

        function appendNextChunk() {
          if (!gridRoot || renderedCount >= workingList.length) {
            updateLoadMoreUI();
            return;
          }
          const slice = workingList.slice(renderedCount, renderedCount + CHUNK_SIZE);
          let chunkHtml = "";
          slice.forEach(function (f, i) {
            chunkHtml += buildFileCardHtml(f, renderedCount + i);
          });
          renderedCount += slice.length;
          gridRoot.insertAdjacentHTML("beforeend", chunkHtml);
          bindChunkHandlers(gridRoot);
          if (typeof app.attachWatchedButtons === "function") app.attachWatchedButtons();
          if (typeof app.attachPersonalButtons === "function") app.attachPersonalButtons(true);
          if (typeof observeFolderCovers === "function") observeFolderCovers(gridRoot);
          updateLoadMoreUI();
        }

        function resetProgressiveGrid(newList) {
          workingList = newList;
          if ('visibleFiles' in app) app.visibleFiles = workingList;
          renderedCount = 0;
          if (gridRoot) gridRoot.innerHTML = "";
          appendNextChunk();
        }

        if (loadMoreBtn) {
          loadMoreBtn.addEventListener("click", appendNextChunk);
        }

                // ===== Search + ตัวกรองชนิดไฟล์ (filter ไฟล์ที่โหลดแล้ว) =====
                const searchInput = doc.getElementById("fileSearch");
                const searchClear = doc.getElementById("searchClear");
                const filesCountEl = doc.getElementById("filesCount");
                let activeType = "all";

                function applyFilter() {
                  const q = searchInput.value.trim().normalize("NFC").toLowerCase();
                  const cards = app.filesWrap.querySelectorAll(".file-card");
                  let shown = 0;
                  cards.forEach(function (card) {
                    const name = (card.dataset.name || "").normalize("NFC").toLowerCase();
                    const matchText = !q || name.indexOf(q) !== -1;
                    const matchType = activeType === "all" || card.dataset.type === activeType;
                    const match = matchText && matchType;
                    card.style.display = match ? "" : "none";
                    if (match) shown++;
                  });
                  if (searchClear) searchClear.style.display = q ? "block" : "none";
                  if (filesCountEl) {
                    filesCountEl.textContent = shown + " จาก " + cards.length + " รายการ" + (q ? " (ค้นหา: \"" + searchInput.value.trim() + "\")" : "");
                  }
                }

                function filterFilesByCriteria(list, q) {
                  return list.filter(function (f) {
                    const name = (f.name || "").normalize("NFC").toLowerCase();
                    const matchText = !q || name.indexOf(q) !== -1;
                    const matchType = activeType === "all" || app.fileTypeOf(f) === activeType;
                    return matchText && matchType;
                  });
                }

                function applyProgressiveFilter() {
                  const q = searchInput ? searchInput.value.trim().normalize("NFC").toLowerCase() : "";
                  const filtered = filterFilesByCriteria(files, q);
                  if (files.length <= CHUNK_SIZE && renderedCount >= files.length) {
                    workingList = filtered;
                    if ('visibleFiles' in app) app.visibleFiles = workingList;
                    applyFilter();
                    return;
                  }
                  resetProgressiveGrid(filtered);
                  if (searchClear) searchClear.style.display = q ? "block" : "none";
                  if (filesCountEl) {
                    filesCountEl.textContent = filtered.length.toLocaleString("th-TH") + " จาก " + files.length.toLocaleString("th-TH") + " รายการ" + (q ? " (ค้นหา: \"" + searchInput.value.trim() + "\")" : "");
                  }
                }
                if (searchInput) {
                  searchInput.addEventListener("input", applyProgressiveFilter);
                  if (searchClear) searchClear.addEventListener("click", function () { searchInput.value = ""; applyProgressiveFilter(); searchInput.focus(); });
                }
                const chipsWrap = doc.getElementById("filterChips");
                if (chipsWrap) chipsWrap.querySelectorAll(".filter-chip").forEach(function (chip) {
                  chip.addEventListener("click", function () {
                    activeType = chip.dataset.filter;
                    chipsWrap.querySelectorAll(".filter-chip").forEach(function (c) { c.classList.toggle("active", c === chip); });
                    applyProgressiveFilter();
                  });
                });

                // ===== View toggle (grid / list) =====
                const gridBtn = doc.getElementById("viewGrid");
                const listBtn = doc.getElementById("viewList");
                const gridEl = doc.getElementById("filesGrid");

                function setView(mode) {
                  if (!gridEl) return;
                  const isList = mode === "list";
                  gridEl.classList.toggle("list-view", isList);
                  if (gridBtn) gridBtn.classList.toggle("active", !isList);
                  if (listBtn) listBtn.classList.toggle("active", isList);
                  app.lsSet("gdv_view", mode);
                }
                if (gridBtn) gridBtn.addEventListener("click", function () { setView("grid"); });
                if (listBtn) listBtn.addEventListener("click", function () { setView("list"); });
                setView(app.lsGet("gdv_view") === "list" ? "list" : "grid");

                // ===== Sort (ชื่อ/ขนาด/วันที่/ชนิด) =====
                let sortKey = app.lsGet("gdv_sort") || "name";
                const sortBtn = doc.getElementById("sortBtn");
                const sortLabel = doc.getElementById("sortLabel");
                const SORT_OPTIONS = [
                  { key: "name", label: "ชื่อ" },
                  { key: "size", label: "ขนาด" },
                  { key: "date", label: "วันที่" },
                  { key: "kind", label: "ชนิด" }
                ];

                function naturalCompare(a, b) {
                  // เรียงตัวเลขในชื่อแบบธรรมชาติ: "ไฟล์ 2" มาก่อน "ไฟล์ 10" (ไม่ใช่ 1, 10, 2)
                  return String(a).localeCompare(String(b), "th", { numeric: true });
                }

                function cmpSort(a, b) {
                  // โฟลเดอร์มาก่อนเสมอ
                  const af = a.mimeType === "application/vnd.google-apps.folder" ? 0 : 1;
                  const bf = b.mimeType === "application/vnd.google-apps.folder" ? 0 : 1;
                  if (af !== bf) return af - bf;
                  let va, vb;
                  if (sortKey === "size") { va = Number(a.size) || 0; vb = Number(b.size) || 0; return vb - va; }
                  if (sortKey === "date") { va = String(a.modifiedTime || ""); vb = String(b.modifiedTime || ""); return va < vb ? 1 : va > vb ? -1 : 0; }
                  if (sortKey === "kind") { va = a.mimeType || ""; vb = b.mimeType || ""; return va < vb ? -1 : va > vb ? 1 : 0; }
                  // name: เรียงไทย/อังกฤษ case-insensitive + ตัวเลขแบบธรรมชาติ (1, 2, 10 ไม่ใช่ 1, 10, 2)
                  va = String(a.name || "").toLowerCase(); vb = String(b.name || "").toLowerCase();
                  return naturalCompare(va, vb);
                }

                function applySort() {
                  const grid = (app.document || document).getElementById("filesGrid");
                  if (!grid) return;
                  const cards = Array.prototype.slice.call(grid.querySelectorAll(".file-card"));
                  cards.sort(function (ca, cb) {
                    const a = { id: ca.dataset.id, name: ca.dataset.name, mimeType: ca.dataset.mime || (ca.dataset.kind === "folder" ? "application/vnd.google-apps.folder" : ca.dataset.type || ca.dataset.kind || ""), size: ca.dataset.size, modifiedTime: ca.dataset.date };
                    const b = { id: cb.dataset.id, name: cb.dataset.name, mimeType: cb.dataset.mime || (cb.dataset.kind === "folder" ? "application/vnd.google-apps.folder" : cb.dataset.type || cb.dataset.kind || ""), size: cb.dataset.size, modifiedTime: cb.dataset.date };
                    return cmpSort(a, b);
                  });
                  cards.forEach(function (card) { grid.appendChild(card); });
                  if (sortLabel) sortLabel.textContent = (SORT_OPTIONS.find(function (o) { return o.key === sortKey; }) || {}).label || "ชื่อ";
                }

                function applyProgressiveSort() {
                  files.sort(cmpSort);
                  if (typeof workingList !== "undefined") {
                    workingList.sort(cmpSort);
                    if ('visibleFiles' in app) app.visibleFiles = workingList;
                    if (workingList.length > renderedCount || files.length > CHUNK_SIZE) {
                      resetProgressiveGrid(workingList);
                      const lbl = (SORT_OPTIONS.find(function (o) { return o.key === sortKey; }) || {}).label || "ชื่อ";
                      if (sortLabel) sortLabel.textContent = lbl;
                      if (sortBtn) sortBtn.title = "จัดเรียง: " + lbl;
                      return;
                    }
                  }
                  applySort();
                }

                function cycleSort() {
                  const idx = SORT_OPTIONS.findIndex(function (o) { return o.key === sortKey; });
                  sortKey = SORT_OPTIONS[(idx + 1) % SORT_OPTIONS.length].key;
                  app.lsSet("gdv_sort", sortKey);
                  applyProgressiveSort();
                }
                if (sortBtn) sortBtn.addEventListener("click", cycleSort);

                // ===== Density (ขนาดการ์ด: เล็ก/ปกติ/ใหญ่) =====
                let density = app.lsGet("gdv_density") || "md";
                const densityBtn = doc.getElementById("densityBtn");
                const densityLabel = doc.getElementById("densityLabel");
                const DENSITY_OPTIONS = [
                  { key: "sm", label: "เล็ก" },
                  { key: "md", label: "ปกติ" },
                  { key: "lg", label: "ใหญ่" }
                ];

                function applyDensity() {
                  if (!gridEl) return;
                  gridEl.classList.toggle("density-sm", density === "sm");
                  gridEl.classList.toggle("density-lg", density === "lg");
                  const opt = DENSITY_OPTIONS.find(function (o) { return o.key === density; }) || {};
                  if (densityLabel) densityLabel.textContent = opt.label || "ปกติ";
                  if (densityBtn) densityBtn.title = "ขนาดการ์ด: " + (opt.label || "ปกติ");
                }

                function cycleDensity() {
                  const idx = DENSITY_OPTIONS.findIndex(function (o) { return o.key === density; });
                  density = DENSITY_OPTIONS[(idx + 1) % DENSITY_OPTIONS.length].key;
                  app.lsSet("gdv_density", density);
                  applyDensity();
                }
                if (densityBtn) densityBtn.addEventListener("click", cycleDensity);

                const refreshFolderBtn = doc.getElementById("refreshFolderBtn");
                if (refreshFolderBtn) {
                  refreshFolderBtn.addEventListener("click", function () {
                    const cur = app.navStack[app.navStack.length - 1];
                    if (!cur || !cur.id) return;
                    invalidateFolderCache(cur.id);
                    listFolder(cur.id, cur.name, { forceRefresh: true });
                  });
                }

                applyDensity();

                // Prepare initial sorted + filtered list BEFORE first chunk render (no double/triple render)
                if (!isRecentRoot) {
                  files.sort(cmpSort);
                  const initialSortLabel = (SORT_OPTIONS.find(function (o) { return o.key === sortKey; }) || {}).label || "ชื่อ";
                  if (sortLabel) sortLabel.textContent = initialSortLabel;
                  if (sortBtn) sortBtn.title = "จัดเรียง: " + initialSortLabel;
                } else {
                  if (sortLabel) sortLabel.textContent = "ล่าสุด";
                  if (sortBtn) sortBtn.title = "จัดเรียง: ล่าสุด";
                }

                const savedPos = (app.folderPositions && typeof app.folderPositions.get === "function" && app.currentFolderId)
                  ? app.folderPositions.get(app.currentFolderId)
                  : null;
                if (savedPos && savedPos.query && searchInput) {
                  searchInput.value = savedPos.query;
                  const savedQ = savedPos.query.trim().normalize("NFC").toLowerCase();
                  workingList = filterFilesByCriteria(files, savedQ);
                  if (searchClear) searchClear.style.display = savedQ ? "block" : "none";
                  if (filesCountEl) {
                    filesCountEl.textContent = workingList.length.toLocaleString("th-TH") + " จาก " + files.length.toLocaleString("th-TH") + " รายการ" + (savedQ ? " (ค้นหา: \"" + searchInput.value.trim() + "\")" : "");
                  }
                } else {
                  workingList = files.slice();
                }
                if ('visibleFiles' in app) app.visibleFiles = workingList;

                // Single initial progressive render (first 80 items immediately, rest stream on scroll)
                appendNextChunk();

                // ---------- Media nav (lightbox) ----------
                function navigateLightbox(dir) { if (app.pdfInLightbox && (!app.filesWrap || app.mediaList("image").length <= 1)) { app.stepPdfPage(dir, false); return; } app.navigateMedia("image", dir); }

                const lbPrevBtn = doc.getElementById("lbPrev");
                const lbNextBtn = doc.getElementById("lbNext");

                if (lbPrevBtn) { lbPrevBtn.onclick = function () { navigateLightbox(-1); }; }
                if (lbNextBtn) { lbNextBtn.onclick = function () { navigateLightbox(1); }; }
      }

      function handleFileClick(id, kind, name, mimeType) {
        const doc = app.document || document;
        const ls = app.localStorage || (typeof localStorage !== "undefined" ? localStorage : null);
        if (kind === "folder") {
          app.navStack.push({ id: id, name: name });
          openFolderAndReveal(id);
          pushHash(id); // update URL ให้ bookmark/back ได้
        } else if (kind === "image") {
          app.openLightbox(id);
        } else if (kind === "video") {
          let clickedCard = null;
          if (doc && typeof doc.querySelector === "function") {
            try {
              const safeSelId = String(id || "").replace(/\\/g, "\\\\").replace(/"/g, '\\"');
              clickedCard = doc.querySelector('.file-card[data-id="' + safeSelId + '"]');
            } catch (_) { clickedCard = null; }
          }
          const clickedThumb = clickedCard ? clickedCard.querySelector(".thumb-img")?.src : null;
          if (clickedThumb) {
            if (ls) { try { ls.setItem(thumbKey(id), clickedThumb); } catch (_) {} }
            if (app.mediaThumbs) app.mediaThumbs[id] = clickedThumb;
          }
          app.openVideo(id, name);
        } else {
          const fileMeta = app.allFiles.find(function (file) { return file.id === id; });
          app.openDocument(id, name, mimeType || (fileMeta && fileMeta.mimeType));
        }
      }

      const VIRTUAL_ROOT_LABELS = {
        "__MY_DRIVE__": "My Drive (ไดรฟ์ของฉัน)",
        "__SHARED_WITH_ME__": "แชร์กับฉัน",
        "__RECENT__": "ไฟล์ล่าสุด",
        "__STARRED__": "ติดดาว"
      };

      function isVirtualFolderId(id) {
        return typeof id === "string" && (
          !!VIRTUAL_ROOT_LABELS[id] ||
          id.indexOf("__SEARCH__:") === 0 ||
          id.indexOf("__SHARED_DRIVE__:") === 0
        );
      }

      function virtualLabelFor(id) {
        if (VIRTUAL_ROOT_LABELS[id]) return VIRTUAL_ROOT_LABELS[id];
        if (typeof id === "string" && id.indexOf("__SEARCH__:") === 0) {
          return "ค้นหาทั้งไดรฟ์: " + id.slice("__SEARCH__:".length);
        }
        if (typeof id === "string" && id.indexOf("__SHARED_DRIVE__:") === 0) {
          const sdId = id.slice("__SHARED_DRIVE__:".length).trim();
          const hit = sharedDrivesCache && Array.isArray(sharedDrivesCache.drives)
            ? sharedDrivesCache.drives.find(function (d) { return d && d.id === sdId; })
            : null;
          return (hit && hit.name) ? hit.name : "Shared Drive";
        }
        return "Drive";
      }

      function driveFolderWebUrl(id) {
        if (!id) return "";
        if (id === "__MY_DRIVE__") return "https://drive.google.com/drive/my-drive";
        if (id === "__SHARED_WITH_ME__") return "https://drive.google.com/drive/shared-with-me";
        if (id === "__RECENT__") return "https://drive.google.com/drive/recent";
        if (id === "__STARRED__") return "https://drive.google.com/drive/starred";
        if (typeof id === "string" && id.indexOf("__SEARCH__:") === 0) {
          const q = id.slice("__SEARCH__:".length).trim();
          return q ? ("https://drive.google.com/drive/search?q=" + encodeURIComponent(q)) : "https://drive.google.com/drive/my-drive";
        }
        if (typeof id === "string" && id.indexOf("__SHARED_DRIVE__:") === 0) {
          const sdId = id.slice("__SHARED_DRIVE__:".length).trim();
          return sdId ? ("https://drive.google.com/drive/folders/" + encodeURIComponent(sdId)) : "https://drive.google.com/drive/shared-drives";
        }
        return "https://drive.google.com/drive/folders/" + encodeURIComponent(id);
      }

      function clearSharedDrivesUI() {
        sharedDrivesCache = null;
        const doc = app.document || (typeof document !== "undefined" ? document : null);
        if (!doc) return;
        const wrap = doc.getElementById("driveShortcuts");
        if (!wrap || typeof wrap.querySelectorAll !== "function") return;
        wrap.querySelectorAll('.drive-shortcut-btn[data-shared-drive="1"]').forEach(function (el) {
          if (typeof el.remove === "function") el.remove();
        });
      }

      function renderSharedDrivePills(drives) {
        const doc = app.document || (typeof document !== "undefined" ? document : null);
        if (!doc) return;
        const wrap = doc.getElementById("driveShortcuts");
        if (!wrap || typeof wrap.querySelector !== "function") return;
        const pills = wrap.querySelector(".drive-shortcuts-pills");
        if (!pills) return;
        if (typeof pills.querySelectorAll === "function") {
          pills.querySelectorAll('.drive-shortcut-btn[data-shared-drive="1"]').forEach(function (el) {
            if (typeof el.remove === "function") el.remove();
          });
        }
        const list = Array.isArray(drives) ? drives : [];
        const cur = app.navStack && app.navStack.length ? app.navStack[app.navStack.length - 1] : null;
        list.forEach(function (d) {
          if (!d || !d.id || !d.name) return;
          const rootId = "__SHARED_DRIVE__:" + d.id;
          const btn = doc.createElement("button");
          btn.type = "button";
          btn.className = "drive-shortcut-btn" + (cur && cur.id === rootId ? " active" : "");
          btn.dataset.driveRoot = rootId;
          btn.dataset.sharedDrive = "1";
          btn.title = "Shared Drive: " + d.name;
          btn.innerHTML =
            '<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="2" y="4" width="20" height="7" rx="2"/><rect x="2" y="13" width="20" height="7" rx="2"/><circle cx="6" cy="7.5" r="1"/><circle cx="6" cy="16.5" r="1"/></svg>' +
            '<span>' + app.escapeHtml(d.name) + '</span>';
          btn.addEventListener("click", function () {
            openVirtualDriveRoot(rootId, d.name);
          });
          pills.appendChild(btn);
        });
      }

      async function loadSharedDrives(forceRefresh) {
        const fetchFn = app.fetch || (typeof fetch === "function" ? fetch : null);
        const auth = authParams();
        if (auth.mode !== "bearer" || !app.accessToken) {
          clearSharedDrivesUI();
          return [];
        }
        if (!forceRefresh && sharedDrivesCache && sharedDrivesCache.token === app.accessToken && ((app.Date || Date).now() - sharedDrivesCache.fetchedAt) < SHARED_DRIVES_TTL_MS) {
          renderSharedDrivePills(sharedDrivesCache.drives);
          return sharedDrivesCache.drives;
        }
        if (typeof fetchFn !== "function") return [];
        try {
          const res = await fetchFn("https://www.googleapis.com/drive/v3/drives?pageSize=50&fields=drives(id,name)", {
            headers: auth.headers || {}
          });
          if (!res || !res.ok) return [];
          const data = await res.json().catch(function () { return {}; });
          const drives = Array.isArray(data && data.drives)
            ? data.drives.filter(function (d) { return d && d.id && d.name; })
            : [];
          sharedDrivesCache = { token: app.accessToken, drives: drives, fetchedAt: (app.Date || Date).now() };
          renderSharedDrivePills(drives);
          return drives;
        } catch (_) {
          return [];
        }
      }

      function encodeHashId(id) {
        if (typeof id === "string" && id.indexOf("__SEARCH__:") === 0) {
          return "__SEARCH__:" + encodeURIComponent(id.slice("__SEARCH__:".length));
        }
        if (typeof id === "string" && id.indexOf("__SHARED_DRIVE__:") === 0) {
          return "__SHARED_DRIVE__:" + encodeURIComponent(id.slice("__SHARED_DRIVE__:".length));
        }
        return id;
      }

      function updateDriveShortcutActive(activeId) {
        const doc = app.document || (typeof document !== "undefined" ? document : null);
        const wrap = doc ? doc.getElementById("driveShortcuts") : null;
        if (!wrap) return;
        wrap.querySelectorAll(".drive-shortcut-btn").forEach(function (btn) {
          btn.classList.toggle("active", !!activeId && btn.dataset.driveRoot === activeId);
        });
      }

      function renderNeedOAuthForDrive(label, targetId) {
        const doc = app.document || document;
        app.filesWrap.innerHTML =
          '<div class="state-box">' +
            '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="11" width="18" height="11" rx="2" ry="2"/><path d="M7 11V7a5 5 0 0 1 10 0v4"/></svg>' +
            '<h3>ต้องลงชื่อเข้าใช้ Google เพื่อเปิด ' + app.escapeHtml(label || "ไดรฟ์ของคุณ") + '</h3>' +
            '<p>การดูไฟล์ส่วนตัว My Drive, แชร์กับฉัน, ล่าสุด หรือค้นหาทั้งไดรฟ์ ต้องเชื่อมต่อบัญชี Google ของคุณก่อน (ปลอดภัย ไม่ต้องเปิดแชร์โฟลเดอร์เป็นสาธารณะ)</p>' +
            '<button type="button" class="btn-primary btn-sm" id="virtualSignInBtn" style="margin-top:10px;border-radius:999px;padding:7px 18px;">ลงชื่อเข้าใช้ Google</button>' +
          '</div>';
        const signBtn = doc.getElementById("virtualSignInBtn");
        if (signBtn) {
          signBtn.addEventListener("click", function () {
            if (typeof ensureToken === "function") {
              signBtn.disabled = true;
              Promise.resolve(ensureToken(false)).then(function (tok) {
                if (tok) {
                  const cur = app.navStack[app.navStack.length - 1];
                  const retryId = targetId || (cur && cur.id);
                  const retryName = label || (cur && cur.name);
                  if (retryId) openFolderAndReveal(retryId, retryName);
                } else {
                  signBtn.disabled = false;
                }
              }).catch(function () {
                signBtn.disabled = false;
              });
            } else {
              const headerSignIn = doc.getElementById("authBtn");
              if (headerSignIn) headerSignIn.click();
            }
          });
        }
      }

      function openVirtualDriveRoot(virtualId, customLabel) {
        if (typeof virtualId !== "string" || !isVirtualFolderId(virtualId)) return;
        let normalizedId = virtualId;
        if (virtualId.indexOf("__SEARCH__:") === 0) {
          const q = virtualId.slice("__SEARCH__:".length).trim();
          if (!q) return;
          normalizedId = "__SEARCH__:" + q;
        }
        const label = customLabel || virtualLabelFor(normalizedId);
        app.navStack = [{ id: normalizedId, name: label }];
        pushHash(normalizedId);
        openFolderAndReveal(normalizedId, label);
      }

      function bindDriveShortcuts() {
        const doc = app.document || (typeof document !== "undefined" ? document : null);
        if (!doc) return;
        const wrap = doc.getElementById("driveShortcuts");
        if (!wrap || wrap.dataset.bound === "1") return;
        wrap.dataset.bound = "1";
        wrap.querySelectorAll(".drive-shortcut-btn").forEach(function (btn) {
          btn.addEventListener("click", function () {
            const rootId = btn.dataset.driveRoot;
            if (rootId) openVirtualDriveRoot(rootId);
          });
        });
        const form = doc.getElementById("globalDriveSearchForm");
        const input = doc.getElementById("globalDriveSearch");
        if (form && input) {
          form.addEventListener("submit", function (e) {
            e.preventDefault();
            const q = input.value.trim();
            if (!q) return;
            openVirtualDriveRoot("__SEARCH__:" + q);
          });
        }
      }

      function renderBreadcrumb() {
        const doc = app.document || document;
        if (!app.navStack.length) {
          app.breadcrumb.classList.remove("show");
          if (app.mobileBar) { app.mobileBar.classList.remove("show"); app.mobileBar.setAttribute("aria-hidden", "true"); }
          doc.body.classList.remove("has-mobile-bar");
          return;
        }

        app.breadcrumb.classList.add("show");
        const canGoUp = app.navStack.length > 1;

        // อัปเดตแถบลัดล่างจอ (มือถือ)
        if (app.mobileBar) {
          app.mobileBar.classList.add("show");
          app.mobileBar.setAttribute("aria-hidden", "false");
          const mbUp = doc.getElementById("mbUp");
          if (mbUp) {
            mbUp.disabled = !canGoUp;
            mbUp.style.opacity = canGoUp ? "1" : "0.35";
          }
        }
        doc.body.classList.add("has-mobile-bar");

        let html = "";
        const chevron = '<span class="crumb-sep" aria-hidden="true"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polyline points="9 18 15 12 9 6"/></svg></span>';

        app.navStack.forEach(function (item, i) {
          if (i > 0) html += chevron;
          const isCurrent = i === app.navStack.length - 1;
          const cls = isCurrent ? "crumb current" : "crumb";
          const titleAttr = app.escapeHtml(item.name || "");
          html += '<button type="button" class="' + cls + '" data-idx="' + i + '" title="' + titleAttr + '">' +
                  (isCurrent ? '<svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="2" style="display:inline-block;vertical-align:-1px;margin-right:4px;"><path d="M22 19a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h5l2 3h9a2 2 0 0 1 2 2z"/></svg>' : '') +
                  app.escapeHtml(item.name || "โฟลเดอร์") +
                  '</button>';
        });

        html += '<span class="breadcrumb-actions">' +
                  '<button type="button" class="btn-ghost btn-sm" id="bcBack" title="ย้อนกลับ (ประวัติการเปิด)">' +
                    '<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polyline points="15 18 9 12 15 6"/></svg>' +
                    '<span>ย้อนกลับ</span>' +
                  '</button>' +
                  '<button type="button" class="btn-ghost btn-sm" id="bcUp" title="' + (canGoUp ? 'ขึ้นไปยังโฟลเดอร์ชั้นก่อนหน้า' : 'อยู่ที่โฟลเดอร์บนสุดแล้ว') + '"' + (canGoUp ? '' : ' disabled') + '>' +
                    '<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polyline points="18 15 12 9 6 15"/></svg>' +
                    '<span>ขึ้นหนึ่งระดับ</span>' +
                  '</button>' +
                  '<button type="button" class="btn-ghost btn-sm" id="bcHome" title="ออกจากโฟลเดอร์และกลับไปยังคลังคอลเลกชัน">' +
                    '<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 9l9-7 9 7v11a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/><polyline points="9 22 9 12 15 12 15 22"/></svg>' +
                    '<span>กลับคลัง</span>' +
                  '</button>' +
                '</span>';

        app.breadcrumb.innerHTML = html;
        const current = app.navStack[app.navStack.length - 1];
        if (current && !isVirtualFolderId(current.id)) {
          const favorite = doc.createElement("button");
          favorite.type = "button";
          favorite.className = "btn-ghost btn-sm";
          const isFavorite = loadFavoriteFolders().some(x => x.id === current.id);
          favorite.textContent = isFavorite ? "★ บันทึกแล้ว" : "☆ เพิ่มรายการโปรด";
          favorite.setAttribute("aria-pressed", String(isFavorite));
          favorite.onclick = () => {
            const items = loadFavoriteFolders().filter(x => x.id !== current.id);
            if (!isFavorite) {
              items.unshift({ id: current.id, name: current.name || "Drive" });
              if (typeof app.clearPersonalDeletion === "function") app.clearPersonalDeletion("favorites", current.id);
            } else {
              if (typeof app.recordPersonalDeletion === "function") app.recordPersonalDeletion("favorites", current.id);
            }
            app.lsSet("gdv_favorites", JSON.stringify(items));
            if (typeof app.schedulePersonalSyncPush === "function") app.schedulePersonalSyncPush();
            renderFavoriteFolders();
            renderBreadcrumb();
          };
          app.breadcrumb.appendChild(favorite);
        }

        app.breadcrumb.querySelectorAll(".crumb").forEach(function (btn) {
          btn.addEventListener("click", function () {
            const idx = parseInt(btn.dataset.idx, 10);
            if (idx === app.navStack.length - 1) return;
            app.navStack = app.navStack.slice(0, idx + 1);
            const target = app.navStack[app.navStack.length - 1];
            pushHash(target.id);
            openFolderAndReveal(target.id, target.name);
          });
        });

        const bcUp = doc.getElementById("bcUp");
        if (bcUp && canGoUp) bcUp.addEventListener("click", goUp);

        const bcHome = doc.getElementById("bcHome");
        if (bcHome) bcHome.addEventListener("click", goHome);

        const bcBack = doc.getElementById("bcBack");
        if (bcBack) bcBack.addEventListener("click", function () { smartBack(); });

        if (typeof app.breadcrumb.scrollWidth === "number") {
          app.breadcrumb.scrollLeft = app.breadcrumb.scrollWidth;
        }
      }

      function goUp() {
        const hist = app.history || (typeof history !== "undefined" ? history : null);
        if (app.navStack.length < 2) { goHome(); return; }
        app.navStack.pop();
        const parent = app.navStack[app.navStack.length - 1];
        if (hist && hist.pushState) hist.pushState({ fid: parent.id }, "", "#/f/" + encodeHashId(parent.id));
        openFolderAndReveal(parent.id, parent.name);
      }

      function goHome(fromHistory) {
        const doc = app.document || document;
        const hist = app.history || (typeof history !== "undefined" ? history : null);
        const loc = app.location || (typeof location !== "undefined" ? location : null);
        const win = app.window || (typeof window !== "undefined" ? window : null);
        saveFolderPosition();
        const linkErrEl = doc && typeof doc.getElementById === "function" ? doc.getElementById("linkError") : null;
        if (linkErrEl && linkErrEl.classList) linkErrEl.classList.remove("show");
        app.displayedFolderId = null;
        if ('visibleFiles' in app) app.visibleFiles = null;
        if (activeLoadMoreObserver) {
          try { activeLoadMoreObserver.disconnect(); } catch (_) {}
          activeLoadMoreObserver = null;
        }
        ++app.folderRequest;
        if (app.folderAbort) app.folderAbort.abort();
        app.navStack = [];
        if (typeof updateDriveShortcutActive === "function") updateDriveShortcutActive(null);
        app.filesWrap.innerHTML =
          '<div class="state-box">' +
            '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M22 19a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h5l2 3h9a2 2 0 0 1 2 2z"/></svg>' +
            '<h3>ยังไม่ได้เปิดโฟลเดอร์</h3><p>วางลิงก์ Google Drive ข้างบนแล้วกด "เปิด" หรือเลือกจากคลังด้านล่าง</p>' +
          '</div>';
        app.breadcrumb.classList.remove("show");
        if (app.mobileBar) { app.mobileBar.classList.remove("show"); app.mobileBar.setAttribute("aria-hidden", "true"); }
        doc.body.classList.remove("has-mobile-bar");
        if (app.mbSearch) app.mbSearch.disabled = true;
        if (fromHistory !== true && hist && hist.pushState && loc) { try { hist.pushState(null, "", loc.pathname + loc.search); } catch(_) {} }
        if (fromHistory !== true && win && typeof win.GDVSetActiveView === "function") win.GDVSetActiveView("collections", true);
        const collCard = doc.getElementById("collectionsCard");
        if (collCard) collCard.scrollIntoView({ block: "start" });
      }

      function currentHashId() {
        const loc = app.location || (typeof location !== "undefined" ? location : null);
        const h = (loc && loc.hash) || "";
        let rawSearch = null;
        if (h.indexOf("#/f/__SEARCH__:") === 0) {
          rawSearch = h.slice("#/f/__SEARCH__:".length);
        } else if (h.indexOf("#/f/__SEARCH__%3A") === 0 || h.indexOf("#/f/__SEARCH__%3a") === 0) {
          rawSearch = h.slice("#/f/__SEARCH__%3A".length);
        }
        if (rawSearch !== null) {
          let decoded;
          try { decoded = decodeURIComponent(rawSearch); } catch (_) { decoded = rawSearch; }
          decoded = decoded.trim();
          return decoded ? "__SEARCH__:" + decoded : null;
        }
        let rawShared = null;
        if (h.indexOf("#/f/__SHARED_DRIVE__:") === 0) {
          rawShared = h.slice("#/f/__SHARED_DRIVE__:".length);
        } else if (h.indexOf("#/f/__SHARED_DRIVE__%3A") === 0 || h.indexOf("#/f/__SHARED_DRIVE__%3a") === 0) {
          rawShared = h.slice("#/f/__SHARED_DRIVE__%3A".length);
        }
        if (rawShared !== null) {
          let decodedSd;
          try { decodedSd = decodeURIComponent(rawShared); } catch (_) { decodedSd = rawShared; }
          const sdMatch = decodedSd.trim().match(/^([a-zA-Z0-9_-]+)/);
          return sdMatch ? "__SHARED_DRIVE__:" + sdMatch[1] : null;
        }
        const m = h.match(/^#\/f\/([a-zA-Z0-9_-]+)/);
        return m ? m[1] : null;
      }

      function applyHash(id) {
        if (!id) return;
        if (isVirtualFolderId(id)) {
          if (id.indexOf("__SEARCH__:") === 0) {
            const q = id.slice("__SEARCH__:".length).trim();
            if (!q) return;
            id = "__SEARCH__:" + q;
          }
          const label = virtualLabelFor(id);
          app.navStack = [{ id: id, name: label }];
          listFolder(id, label);
          return;
        }
        app.driveLink.value = "https://drive.google.com/drive/folders/" + id;
        app.navStack = [{ id: id, name: "Drive" }];
        listFolder(id);
        app.ensureFolderName(id);
      }

      function smartBack() {
        const hist = app.history || (typeof history !== "undefined" ? history : null);
        const loc = app.location || (typeof location !== "undefined" ? location : null);
        const st = hist && hist.state;
        if (st && st.fid) {
          try { hist.back(); return; } catch (_) {}
        }
        if (app.navStack.length > 1) { goUp(); return; }
        goHome();
        if (hist && hist.replaceState && loc) { try { hist.replaceState(null, "", loc.pathname + loc.search); } catch (_) {} }
      }

      function pushHash(id) {
        const hist = app.history || (typeof history !== "undefined" ? history : null);
        const loc = app.location || (typeof location !== "undefined" ? location : null);
        const win = app.window || (typeof window !== "undefined" ? window : null);
        const encoded = encodeHashId(id);
        try {
          if (hist && hist.pushState) hist.pushState({ fid: id }, "", "#/f/" + encoded);
          else if (loc) loc.hash = "#/f/" + encoded;
        } catch (_) {
          if (loc) loc.hash = "#/f/" + encoded;
        }
        if (win && typeof win.GDVSetActiveView === "function") win.GDVSetActiveView("browser", true);
      }

  // Publish the extracted API back to the main app (bridge direction: module -> app).
  app.explorer = {
    refreshClientIdStatus,
    refreshKeyStatus,
    refreshSettingsHint,
    waitForGis,
    finishTokenRequest,
    initTokenClient,
    ensureToken,
    switchGoogleAccount,
    refreshWorkerSession,
    revokeWorkerSession,
    checkWorkerAuthReady,
    buildAuthCodeUrl,
    consumeAuthCodeCallback,
    fetchUserProfile,
    refreshAuthUI,
    extractId,
    authParams,
    openFolderAndReveal,
    saveFolderPosition,
    loadFavoriteFolders,
    renderFavoriteFolders,
    showFolderCoverStatus,
    findFolderCover,
    observeFolderCovers,
    drainFolderCovers,
    listFolder,
    renderLoading,
    classifyApiError,
    renderApiError,
    folderRecovery,
    renderFiles,
    handleFileClick,
    renderBreadcrumb,
    goUp,
    goHome,
    currentHashId,
    applyHash,
    smartBack,
    pushHash,
    openVirtualDriveRoot,
    isVirtualFolderId,
    bindDriveShortcuts,
    upgradeDriveThumbUrl,
    invalidateFolderCache,
    loadSharedDrives,
    FOLDER_RAM_CACHE_TTL_MS
  };

  // The main app IIFE runs before this script, so the explorer-dependent part of
  // its startup ran against a bridge with no explorer API yet and was skipped
  // (it guards on `window.GDVExplorerApi.explorer`). Replay that work now that
  // the API exists: settings status, the favourite-folders sidebar, and the
  // deep-link hash read. Everything else in the app's startup is unaffected.
  if (typeof module !== "undefined" && module.exports) {
    // Node tests import the real module API and supply the bridge state; skip
    // browser-only startup effects (DOM rendering and initial hash navigation).
    module.exports = app.explorer;
  } else {
    refreshClientIdStatus();
    refreshKeyStatus();
    renderFavoriteFolders();
    bindDriveShortcuts();
    if (window.GDVExplorerOpenInitialHash) window.GDVExplorerOpenInitialHash(currentHashId());
  }
})();
