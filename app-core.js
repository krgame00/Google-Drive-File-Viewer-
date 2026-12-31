// app-core.js — Layer 2 application coordinator, event wiring, and explicit flat GDV*Api bridges.
// Loaded after app-state.js, personal-sync.js, library-drawer.js and before feature modules.


    (function () {

      "use strict";

      const core = window.GDVCore;
      if (!core) throw new Error("app-core requires GDVCore (app-state.js)");
      const {
        MEDIA_CACHE,
        MEDIA_STREAM_FAIL_MSG,
        lsGet,
        lsSet,
        lsRemove,
        lsGetJSON,
        pruneVpos,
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
      } = core;



      // ===== DOM =====

      const clientIdInput   = document.getElementById("clientId");

      const saveClientIdBtn = document.getElementById("saveClientIdBtn");

      const clientIdStatus  = document.getElementById("clientIdStatus");

      const clientIdDot     = document.getElementById("clientIdDot");

      const clientIdText    = document.getElementById("clientIdStatusText");

      const apiKeyInput     = document.getElementById("apiKey");

      const saveKeyBtn      = document.getElementById("saveKeyBtn");

      const keyStatus       = document.getElementById("keyStatus");

      const keyDot          = document.getElementById("keyDot");

      const keyStatusText   = document.getElementById("keyStatusText");

      const authBtn         = document.getElementById("authBtn");

      const authBtnText     = document.getElementById("authBtnText");

      const settingsHint    = document.getElementById("settingsHint");

      const userInfo        = document.getElementById("userInfo");

      const viewerForm      = document.getElementById("viewerForm");

            const driveLink       = document.getElementById("driveLink");



            // ===== Theme toggle (สว่าง / มืด) =====

            const themeToggle     = document.getElementById("themeToggle");

            const themeIcon       = document.getElementById("themeIcon");

            const themeLabel      = document.getElementById("themeLabel");

            function applyTheme(theme) {

              const isLight = theme === "light";

              document.documentElement.setAttribute("data-theme", isLight ? "light" : "dark");

              lsSet("gdv_theme", theme);

              if (themeIcon) {

                themeIcon.innerHTML = isLight

                  ? '<circle cx="12" cy="12" r="4"/><path d="M12 2v2m0 16v2M4.93 4.93l1.41 1.41m11.32 11.32l1.41 1.41M2 12h2m16 0h2M4.93 19.07l1.41-1.41M17.66 6.34l1.41-1.41"/>'

                  : '<path d="M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79z"/>';

              }

              if (themeLabel) themeLabel.textContent = isLight ? "สว่าง" : "มืด";

            }

            let savedTheme = "dark";

            try { savedTheme = localStorage.getItem("gdv_theme") || (window.matchMedia && window.matchMedia("(prefers-color-scheme: light)").matches ? "light" : "dark"); } catch (_) {}

            applyTheme(savedTheme);

            if (themeToggle) themeToggle.addEventListener("click", function () {

              const isLight = document.documentElement.getAttribute("data-theme") === "light";

              applyTheme(isLight ? "dark" : "light");

            });

      const linkError       = document.getElementById("linkError");

      const breadcrumb      = document.getElementById("breadcrumb");

      const filesWrap       = document.getElementById("filesWrap");

      const toast           = document.getElementById("toast");

      const lightbox        = document.getElementById("lightbox");

      const lbImg           = document.getElementById("lbImg");

      const lbClose         = document.getElementById("lbClose");

      const videoModal      = document.getElementById("videoModal");

      const vidPlayer       = document.getElementById("vidPlayer");

      const vidFrame        = document.getElementById("vidFrame");

      const vidLoading      = document.getElementById("vidLoading");

      const vidProgressBar  = document.getElementById("vidProgressBar");

      const vidLoadingText  = document.getElementById("vidLoadingText");

      const vidTitle        = document.getElementById("vidTitle");

      const vidOpenTab      = document.getElementById("vidOpenTab");

      const vidClose        = document.getElementById("vidClose");

      const pdfStage        = document.getElementById("pdfStage");
      const pdfCanvas       = document.getElementById("pdfCanvas");
      const pdfControls     = document.getElementById("pdfControls");
      const pdfPageCount    = document.getElementById("pdfPageCount");
      const pdfLoading      = document.getElementById("pdfLoading");
      const pdfLoadingText  = document.getElementById("pdfLoadingText");

      const lbPrev          = document.getElementById("lbPrev");

      const lbNext          = document.getElementById("lbNext");

      const lbOrig          = document.getElementById("lbOrig");

      const vidPrev         = document.getElementById("vidPrev");

      const vidNext         = document.getElementById("vidNext");

      const mobileBar       = document.getElementById("mobileBar");

      const mbBack          = document.getElementById("mbBack");

      const mbUp            = document.getElementById("mbUp");

      const mbHome          = document.getElementById("mbHome");

      const mbSearch        = document.getElementById("mbSearch");



      // ===== State =====

      // ★ ค่า default ฝังในโค้ด — ใช้ได้ทันทีโดยไม่ต้องใส่

      //   (ถ้าเคยบันทึกใน localStorage จะใช้ค่านั้นก่อน)

      const DEFAULT_CLIENTID = "264440467830-5ouk3t1j4mv10f0go5hnga7dmkcarc6p.apps.googleusercontent.com";

      const DEFAULT_APIKEY   = "AIzaSyBytkL4FtZuSfo_XMnZYujrcgrud6NqF9g";



      const LS_CLIENTID = "gdv_clientid";

      const LS_APIKEY   = "gdv_apikey";

      let clientId = lsGet(LS_CLIENTID) || DEFAULT_CLIENTID;

      let apiKey   = lsGet(LS_APIKEY)   || DEFAULT_APIKEY;



      let accessToken = null;   // OAuth access token (ในหน่วยความจำ + tab-scoped sessionStorage restore; refresh token ถูกเข้ารหัสที่ Worker)

      let tokenExpiry = 0;

      let tokenClient = null;   // GIS token client

      let tokenResolver = null; // callback ค้างไว้สำหรับ requestAccessToken

      let userProfile = null;   // { name, email, picture }



      let navStack = [];

      let currentDocUrl = null;   // blob URL เอกสารปัจจุบัน เก็บไว้ revoke

      let pdfDocument = null;
      let pdfRenderTask = null;
      let pdfLibraryPromise = null;
      let pdfPageNumber = 1;
      let pdfScale = 1;
      let pdfFitMode = 'page';
      let pdfRenderVersion = 0;
      let pdfInLightbox = false;
      let lastPdfWheelTime = 0;
      let pdfScrollToBottomOnRender = false;

      let allFiles = [];          // ไฟล์ทั้งหมดในโฟลเดอร์ปัจจุบัน (สำหรับค้นหา/สลับ media)

      let visibleFiles = null;    // รายการไฟล์ที่ผ่านการกรอง/จัดเรียงปัจจุบัน (รองรับ progressive chunk rendering)

      let currentFolderId = null; // id โฟลเดอร์ที่กำลังแสดง

      let mediaThumbs = {};       // id → thumbnailLink (โหลดภาพย่อ CDN เร็วใน lightbox)



      // ===== Toast / Error helpers =====

      function showToast(msg) {

        toast.textContent = msg;

        toast.classList.add("show");

        clearTimeout(showToast._t);

        showToast._t = setTimeout(() => toast.classList.remove("show"), 2200);

      }

      function scrollBehaviorPref() {
        return (typeof window !== "undefined" && window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches) ? "auto" : "smooth";
      }

      function showLinkError(show) { linkError.classList.toggle("show", show); }

      function fileMetaOf(id) {
        return allFiles.find(function (f) { return f.id === id; }) || {};
      }

      function thumbStorageKey(id) {
        const safeId = String(id || "");
        if (!accessToken) return "gdv_thumb_" + safeId;
        const email = userProfile && userProfile.email ? String(userProfile.email).trim().toLowerCase() : "";
        return email
          ? ("gdv_thumb_acct_" + encodeURIComponent(email) + "_" + safeId)
          : ("gdv_thumb_auth_" + safeId);
      }

      // คีย์แคชต้องเป็น path สัมพัทธ์ (ห้ามขึ้นต้น "xxx:" — URL parser ตีความเป็น scheme แล้ว Request พัง)
      function origCacheKey(id) {
        const scope = !accessToken
          ? "public"
          : (userProfile && userProfile.email
            ? ("acct/" + encodeURIComponent(String(userProfile.email).trim().toLowerCase()))
            : "auth");
        return "/gdv/orig/" + scope + "/" + encodeURIComponent(String(id || "")) + "@" + encodeURIComponent(fileMetaOf(id).modifiedTime || "");
      }

      // ===== Status displays =====

      function refreshClientIdStatus(...args) {
        const api = window.GDVExplorerApi && window.GDVExplorerApi.explorer;
        if (!api || typeof api.refreshClientIdStatus !== "function") return undefined;
        return api.refreshClientIdStatus(...args);
      }

      function refreshKeyStatus(...args) {
        const api = window.GDVExplorerApi && window.GDVExplorerApi.explorer;
        if (!api || typeof api.refreshKeyStatus !== "function") return undefined;
        return api.refreshKeyStatus(...args);
      }

      function refreshSettingsHint(...args) {
        const api = window.GDVExplorerApi && window.GDVExplorerApi.explorer;
        if (!api || typeof api.refreshSettingsHint !== "function") return undefined;
        return api.refreshSettingsHint(...args);
      }



      // ===== Save buttons =====

      saveClientIdBtn.addEventListener("click", function () {

        const val = clientIdInput.value.trim();

        if (!val) { showToast("กรุณาวาง Client ID ก่อน"); return; }

        clientId = val;

        lsSet(LS_CLIENTID, val);

        refreshClientIdStatus();

        showToast("บันทึก Client ID แล้ว!");

      });

      saveKeyBtn.addEventListener("click", function () {

        const val = apiKeyInput.value.trim();

        if (!val) { showToast("กรุณาวาง API Key ก่อน"); return; }

        apiKey = val;

        lsSet(LS_APIKEY, val);

        refreshKeyStatus();

        showToast("บันทึก API Key แล้ว!");

      });



      // ===== OAuth (Google Identity Services) =====

      // รอ GIS โหลดเสร็จแล้ว init token client (เพดาน ~15 วิ กันรอเงียบไม่รู้จบ)

      function waitForGis(...args) {
        const api = window.GDVExplorerApi && window.GDVExplorerApi.explorer;
        if (!api || typeof api.waitForGis !== "function") return undefined;
        return api.waitForGis(...args);
      }



      let authRestoreAttempted = false;
      let authGestureHooked = false;
      function finishTokenRequest(...args) {
        const api = window.GDVExplorerApi && window.GDVExplorerApi.explorer;
        if (!api || typeof api.finishTokenRequest !== "function") return undefined;
        return api.finishTokenRequest(...args);
      }

      function initTokenClient(...args) {
        const api = window.GDVExplorerApi && window.GDVExplorerApi.explorer;
        if (!api || typeof api.initTokenClient !== "function") return undefined;
        return api.initTokenClient(...args);
      }

      function ensureToken(...args) {
        const api = window.GDVExplorerApi && window.GDVExplorerApi.explorer;
        if (!api || typeof api.ensureToken !== "function") return Promise.resolve(null);
        return api.ensureToken(...args);
      }

      function switchGoogleAccount(...args) {
        const api = window.GDVExplorerApi && window.GDVExplorerApi.explorer;
        if (!api || typeof api.switchGoogleAccount !== "function") return undefined;
        return api.switchGoogleAccount(...args);
      }

      function fetchUserProfile(...args) {
        const api = window.GDVExplorerApi && window.GDVExplorerApi.explorer;
        if (!api || typeof api.fetchUserProfile !== "function") return Promise.resolve(null);
        return api.fetchUserProfile(...args);
      }



      function refreshAuthUI(...args) {
        const api = window.GDVExplorerApi && window.GDVExplorerApi.explorer;
        if (!api || typeof api.refreshAuthUI !== "function") return undefined;
        return api.refreshAuthUI(...args);
      }



      function clearAccountLocalCaches() {
        const clearTasks = [];
        if (videoCache) clearTasks.push(videoCache.clear());
        if (typeof headCacheClear === "function") clearTasks.push(headCacheClear());
        if (clearTasks.length) Promise.all(clearTasks).then(refreshVideoCacheUI).catch(function () {});
        if (typeof resetPersonalSyncState === "function") resetPersonalSyncState();
        lsRemove('gdv_sync_file_id');
        lsRemove('gdv_sync_last_push');
        lsRemove('gdv_sync_last');
        lsRemove('gdv_tags_fileid');
        if (typeof localStorage !== "undefined" && localStorage && typeof localStorage.length === "number") {
          try {
            const thumbKeys = [];
            for (let i = 0; i < localStorage.length; i++) {
              const k = localStorage.key(i);
              if (k && k.indexOf("gdv_thumb_") === 0) thumbKeys.push(k);
            }
            thumbKeys.forEach(function (k) { lsRemove(k); });
          } catch (_) {}
        }
        if (typeof mediaThumbs === "object" && mediaThumbs) {
          Object.keys(mediaThumbs).forEach(function (k) { delete mediaThumbs[k]; });
        }
        if (folderCoverCache && typeof folderCoverCache.clear === "function") folderCoverCache.clear();
        if (window.GDVExplorerApi && window.GDVExplorerApi.explorer && typeof window.GDVExplorerApi.explorer.invalidateFolderCache === "function") {
          window.GDVExplorerApi.explorer.invalidateFolderCache();
        }
        if (clientId) {
          try { sessionStorage.removeItem('gdv_token_' + clientId); } catch (_) {}
          try { sessionStorage.removeItem('gdv_token_exp_' + clientId); } catch (_) {}
          try { sessionStorage.removeItem('gdv_profile_' + clientId); } catch (_) {}
        }
        if (typeof caches !== "undefined" && caches && caches.delete) Promise.resolve(caches.delete(MEDIA_CACHE)).catch(function () {});
        if (videoModal.classList.contains("show")) closeVideo();
        if (lightbox.classList.contains("show")) closeLightbox();
      }

      authBtn.addEventListener("click", function () {

        if (accessToken) {

          // Sign out

          if (window.google && google.accounts && google.accounts.oauth2) {

            google.accounts.oauth2.revoke(accessToken, function () {});

          }

          accessToken = null; tokenExpiry = 0; userProfile = null;
          lsRemove('gdv_auth_remember');
          clearAccountLocalCaches();
          if (window.GDVExplorerApi && window.GDVExplorerApi.explorer && typeof window.GDVExplorerApi.explorer.revokeWorkerSession === "function") {
            window.GDVExplorerApi.explorer.revokeWorkerSession();
          }
          if (window.GDVExplorerApi && window.GDVExplorerApi.explorer && typeof window.GDVExplorerApi.explorer.finishTokenRequest === "function") {
            window.GDVExplorerApi.explorer.finishTokenRequest(null);
          }

          refreshAuthUI(false);
          try {
            if (typeof window !== "undefined" && window.dispatchEvent && typeof CustomEvent === "function") {
              window.dispatchEvent(new CustomEvent("gdv-auth", { detail: { signedIn: false } }));
            }
          } catch (_) {}

          showToast("ออกจากระบบแล้ว");

        } else {

          if (!clientId) {

            showToast("กรุณาตั้ง Client ID ก่อน");

            clientIdInput.focus();

            return;

          }

          ensureToken().then(function (token) {

            if (token) showToast("ลงชื่อเข้าใช้สำเร็จ!");

            else showToast("ลงชื่อเข้าใช้ไม่สำเร็จ");

          });

        }

      });



      // ===== Extract ID =====

      function extractId(...args) {
        const api = window.GDVExplorerApi && window.GDVExplorerApi.explorer;
        if (!api || typeof api.extractId !== "function") return null;
        return api.extractId(...args);
      }



      // ===== Auth header builder =====

      // คืน { headers } ถ้ามี token; คืน { keyParam } ถ้ามีแค่ apiKey

      function authParams(...args) {
        const api = window.GDVExplorerApi && window.GDVExplorerApi.explorer;
        if (!api || typeof api.authParams !== "function") return { mode: "none" };
        return api.authParams(...args);
      }

      document.addEventListener('click', function(event) {
        if(!event.target.closest('#folderZipInfo')) return;
        const files=allFiles.filter(f=>f.mimeType!=='application/vnd.google-apps.folder');
        const bytes=files.reduce((sum,f)=>sum+(Number(f.size)||0),0);
        const unknown=files.filter(f=>!f.size).length;
        const folder=navStack[navStack.length-1];
        if(!folder) return;
        const explorerApi=window.GDVExplorerApi&&window.GDVExplorerApi.explorer;
        const isVirtual=(explorerApi&&typeof explorerApi.isVirtualFolderId==='function')
          ?explorerApi.isVirtualFolderId(folder.id)
          :(typeof folder.id==='string'&&(folder.id==='__MY_DRIVE__'||folder.id==='__SHARED_WITH_ME__'||folder.id==='__RECENT__'||folder.id==='__STARRED__'||folder.id.indexOf('__SEARCH__:')===0));
        if(isVirtual){
          showToast('มุมมองนี้ไม่รองรับการดาวน์โหลดทั้งโฟลเดอร์เป็น ZIP กรุณาเปิดเข้าไปในโฟลเดอร์ย่อยก่อน');
          return;
        }
        if(confirm('ไฟล์ในโฟลเดอร์นี้ '+files.length+' ไฟล์ · ขนาดที่ทราบ '+formatSize(bytes)+'\nไม่รวมโฟลเดอร์ย่อย'+(unknown?' และมี '+unknown+' ไฟล์ที่ไม่ทราบขนาด':'')+'\nเปิด Google Drive แล้วเลือกดาวน์โหลดได้ ความคืบหน้าและการยกเลิกจัดการใน Google Drive/เบราว์เซอร์')) {
          window.open('https://drive.google.com/drive/folders/'+encodeURIComponent(folder.id),'_blank','noopener');
        }
      });



      // ===== Drive API: list folder (พร้อม pagination ดึงครบทุกหน้า & Concurrency Guard) =====

      function openFolderAndReveal(...args) {
        const api = window.GDVExplorerApi && window.GDVExplorerApi.explorer;
        if (!api || typeof api.openFolderAndReveal !== "function") return Promise.resolve(null);
        return api.openFolderAndReveal(...args);
      }

      const folderPositions = new Map();
      let displayedFolderId = null;
      if ("scrollRestoration" in history) history.scrollRestoration = "manual";

      function saveFolderPosition(...args) {
        const api = window.GDVExplorerApi && window.GDVExplorerApi.explorer;
        if (!api || typeof api.saveFolderPosition !== "function") return undefined;
        return api.saveFolderPosition(...args);
      }

      function loadFavoriteFolders(...args) {
        const api = window.GDVExplorerApi && window.GDVExplorerApi.explorer;
        if (!api || typeof api.loadFavoriteFolders !== "function") return undefined;
        return api.loadFavoriteFolders(...args);
      }

      function renderFavoriteFolders(...args) {
        const api = window.GDVExplorerApi && window.GDVExplorerApi.explorer;
        if (!api || typeof api.renderFavoriteFolders !== "function") return undefined;
        return api.renderFavoriteFolders(...args);
      }

      function showFolderCoverStatus(...args) {
        const api = window.GDVExplorerApi && window.GDVExplorerApi.explorer;
        if (!api || typeof api.showFolderCoverStatus !== "function") return undefined;
        return api.showFolderCoverStatus(...args);
      }

      let folderRequest = 0, folderAbort = null;
      const folderCoverCache = new Map();
      const folderCoverQueue = [];
      let folderCoverActive = 0;
      const folderCoverObserved = new Set();
      const folderCoverObserver = typeof IntersectionObserver === "function" ? new IntersectionObserver(entries => {
        entries.forEach(entry => {
          if (!entry.isIntersecting) return;
          folderCoverObserver.unobserve(entry.target);
          folderCoverObserved.delete(entry.target);
          folderCoverQueue.push(entry.target);
        });
        drainFolderCovers();
      }, { rootMargin: "200px" }) : null;

      function findFolderCover(...args) {
        const api = window.GDVExplorerApi && window.GDVExplorerApi.explorer;
        if (!api || typeof api.findFolderCover !== "function") return undefined;
        return api.findFolderCover(...args);
      }

      function observeFolderCovers(...args) {
        const api = window.GDVExplorerApi && window.GDVExplorerApi.explorer;
        if (!api || typeof api.observeFolderCovers !== "function") return undefined;
        return api.observeFolderCovers(...args);
      }

      function drainFolderCovers(...args) {
        const api = window.GDVExplorerApi && window.GDVExplorerApi.explorer;
        if (!api || typeof api.drainFolderCovers !== "function") return undefined;
        return api.drainFolderCovers(...args);
      }

      function listFolder(...args) {
        const api = window.GDVExplorerApi && window.GDVExplorerApi.explorer;
        if (!api || typeof api.listFolder !== "function") return Promise.resolve(null);
        return api.listFolder(...args);
      }

      function renderLoading(...args) {
        const api = window.GDVExplorerApi && window.GDVExplorerApi.explorer;
        if (!api || typeof api.renderLoading !== "function") return undefined;
        return api.renderLoading(...args);
      }

      function classifyApiError(...args) {
        const api = window.GDVExplorerApi && window.GDVExplorerApi.explorer;
        if (!api || typeof api.classifyApiError !== "function") return undefined;
        return api.classifyApiError(...args);
      }

      function renderApiError(...args) {
        const api = window.GDVExplorerApi && window.GDVExplorerApi.explorer;
        if (!api || typeof api.renderApiError !== "function") return undefined;
        return api.renderApiError(...args);
      }

      function folderRecovery(...args) {
        const api = window.GDVExplorerApi && window.GDVExplorerApi.explorer;
        if (!api || typeof api.folderRecovery !== "function") return undefined;
        return api.folderRecovery(...args);
      }

      function renderFiles(...args) {
        const api = window.GDVExplorerApi && window.GDVExplorerApi.explorer;
        if (!api || typeof api.renderFiles !== "function") return undefined;
        return api.renderFiles(...args);
      }



              // ===== Media series navigation =====

              // หาไฟล์ media (image/video) ทั้งหมดในโฟลเดอร์ปัจจุบัน เรียงตามลำดับที่แสดง

              function mediaList(...args) {
        const api = window.GDVLightboxApi && window.GDVLightboxApi.media;
        if (!api || typeof api.mediaList !== "function") { return []; }
        return api.mediaList(...args);
      }

              let currentMediaIndex = -1;

              let currentMediaKind = null;

              function navigateMedia(...args) {
        const api = window.GDVLightboxApi && window.GDVLightboxApi.media;
        if (!api || typeof api.navigateMedia !== "function") { return undefined; }
        return api.navigateMedia(...args);
      }



      function handleFileClick(...args) {
        const api = window.GDVExplorerApi && window.GDVExplorerApi.explorer;
        if (!api || typeof api.handleFileClick !== "function") return undefined;
        return api.handleFileClick(...args);
      }



      // ===== Breadcrumb & Navigation Controls =====

      function renderBreadcrumb(...args) {
        const api = window.GDVExplorerApi && window.GDVExplorerApi.explorer;
        if (!api || typeof api.renderBreadcrumb !== "function") return undefined;
        return api.renderBreadcrumb(...args);
      }

      function goUp(...args) {
        const api = window.GDVExplorerApi && window.GDVExplorerApi.explorer;
        if (!api || typeof api.goUp !== "function") return undefined;
        return api.goUp(...args);
      }

      function goHome(...args) {
        const api = window.GDVExplorerApi && window.GDVExplorerApi.explorer;
        if (!api || typeof api.goHome !== "function") return undefined;
        return api.goHome(...args);
      }

      function openLightbox(...args) {
        const api = window.GDVLightboxApi && window.GDVLightboxApi.media;
        if (!api || typeof api.openLightbox !== "function") { return undefined; }
        return api.openLightbox(...args);
      }



      // โหลดไฟล์ต้นฉบับผ่าน Drive API (blob + แคช ดูซ้ำได้ทันที)

      function loadOriginalImage(...args) {
        const api = window.GDVLightboxApi && window.GDVLightboxApi.media;
        if (!api || typeof api.loadOriginalImage !== "function") { return undefined; }
        return api.loadOriginalImage(...args);
      }



      // ดึงภาพย่อรูปถัดไปมารอล่วงหน้า (เบา — เป็นไฟล์ย่อจาก CDN)

      function prefetchNextImage(...args) {
        const api = window.GDVLightboxApi && window.GDVLightboxApi.media;
        if (!api || typeof api.prefetchNextImage !== "function") { return undefined; }
        return api.prefetchNextImage(...args);
      }

      function fallbackImage(...args) {
        const api = window.GDVLightboxApi && window.GDVLightboxApi.media;
        if (!api || typeof api.fallbackImage !== "function") { return undefined; }
        return api.fallbackImage(...args);
      }

      function toggleLightboxFullscreen(...args) {
        const api = window.GDVLightboxApi && window.GDVLightboxApi.media;
        if (!api || typeof api.toggleLightboxFullscreen !== "function") { return undefined; }
        return api.toggleLightboxFullscreen(...args);
      }

      function closeLightbox(...args) {
        const api = window.GDVLightboxApi && window.GDVLightboxApi.media;
        if (!api || typeof api.closeLightbox !== "function") { return undefined; }
        return api.closeLightbox(...args);
      }

      lbClose.addEventListener("click", closeLightbox);
      const lbFsBtn = document.getElementById("lbFullscreen");
      if (lbFsBtn) lbFsBtn.addEventListener("click", toggleLightboxFullscreen);
      lightbox.addEventListener("click", function (e) { if (e.target === lightbox && !imgDownOnImage) closeLightbox(); imgDownOnImage = false; });

      if (lbOrig) lbOrig.addEventListener("click", function () { loadOriginalImage(lbImg.dataset.fid); });



      // ตัวนับรูป "3 / 25"

      function updateLbCount(...args) {
        const api = window.GDVLightboxApi && window.GDVLightboxApi.media;
        if (!api || typeof api.updateLbCount !== "function") { return undefined; }
        return api.updateLbCount(...args);
      }

      // ===== ตัวดูภาพ: ซูมสองนิ้ว ลากภาพ ปัดเปลี่ยนภาพ (Pointer Events) =====

      let imageView = { scale: 1, x: 0, y: 0 };

      function clampImageScale(...args) {
        const api = window.GDVLightboxApi && window.GDVLightboxApi.media;
        if (!api || typeof api.clampImageScale !== "function") { const value = Number(args[0]); return Number.isFinite(value) ? Math.min(4, Math.max(1, value)) : 1; }
        return api.clampImageScale(...args);
      }

      function clampImagePan(...args) {
        const api = window.GDVLightboxApi && window.GDVLightboxApi.media;
        if (!api || typeof api.clampImagePan !== "function") { return undefined; }
        return api.clampImagePan(...args);
      }

      function applyImageView(...args) {
        const api = window.GDVLightboxApi && window.GDVLightboxApi.media;
        if (!api || typeof api.applyImageView !== "function") { return undefined; }
        return api.applyImageView(...args);
      }

      function resetImageView(...args) {
        const api = window.GDVLightboxApi && window.GDVLightboxApi.media;
        if (!api || typeof api.resetImageView !== "function") { return undefined; }
        return api.resetImageView(...args);
      }

      function imageGestureMode(...args) {
        const api = window.GDVLightboxApi && window.GDVLightboxApi.media;
        if (!api || typeof api.imageGestureMode !== "function") { return 'swipe'; }
        return api.imageGestureMode(...args);
      }

      function swipeNavigateFor(...args) {
        const api = window.GDVLightboxApi && window.GDVLightboxApi.media;
        if (!api || typeof api.swipeNavigateFor !== "function") { return 0; }
        return api.swipeNavigateFor(...args);
      }

      let imageControlsVisible = true;
      let imgTapTimer = null;
      let imgLastTapTime = 0, imgLastTapX = 0, imgLastTapY = 0;
      function setImageControlsVisible(...args) {
        const api = window.GDVLightboxApi && window.GDVLightboxApi.media;
        if (!api || typeof api.setImageControlsVisible !== "function") { return undefined; }
        return api.setImageControlsVisible(...args);
      }
      function cancelImageTap(...args) {
        const api = window.GDVLightboxApi && window.GDVLightboxApi.media;
        if (!api || typeof api.cancelImageTap !== "function") { return undefined; }
        return api.cancelImageTap(...args);
      }
      function handleImageTap(...args) {
        const api = window.GDVLightboxApi && window.GDVLightboxApi.media;
        if (!api || typeof api.handleImageTap !== "function") { return undefined; }
        return api.handleImageTap(...args);
      }
      function swipeNavigateVerticalFor(...args) {
        const api = window.GDVLightboxApi && window.GDVLightboxApi.media;
        if (!api || typeof api.swipeNavigateVerticalFor !== "function") { return 0; }
        return api.swipeNavigateVerticalFor(...args);
      }

      const imgPointers = new Map();
      let imgGesture = null;
      let imgDownOnImage = false;

      lightbox.addEventListener('pointerdown', function (e) {
        if (e.target !== lbImg && !(pdfInLightbox && (e.target === pdfCanvas || e.target === pdfStage))) return; // ปุ่ม/พื้นหลังใช้พฤติกรรมเดิม
        imgDownOnImage = true;
        imgPointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
        if (imgPointers.size >= 2) {
          const pts = Array.from(imgPointers.values());
          const d = Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y) || 1;
          imgGesture = { mode: 'pinch', startDist: d, startScale: imageView.scale, midX: (pts[0].x + pts[1].x) / 2, midY: (pts[0].y + pts[1].y) / 2, panX: imageView.x, panY: imageView.y };
        } else {
          imgGesture = {
            mode: imageGestureMode(1, imageView.scale),
            startX: e.clientX,
            startY: e.clientY,
            panX: imageView.x,
            panY: imageView.y,
            startScrollTop: (pdfStage && pdfInLightbox) ? pdfStage.scrollTop : 0
          };
        }
        try { lightbox.setPointerCapture(e.pointerId); } catch (_) {}
      });

      lightbox.addEventListener('pointermove', function (e) {
        if (!imgPointers.has(e.pointerId) || !imgGesture) return;
        imgPointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
        const surface = pdfInLightbox ? pdfCanvas : lbImg;
        const vw = surface.clientWidth || window.innerWidth, vh = surface.clientHeight || window.innerHeight;
        if (imgGesture.mode === 'pinch' && imgPointers.size >= 2) {
          const pts = Array.from(imgPointers.values());
          const d = Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y) || 1;
          const mx = (pts[0].x + pts[1].x) / 2, my = (pts[0].y + pts[1].y) / 2;
          const scale = clampImageScale(imgGesture.startScale * d / imgGesture.startDist);
          const k = scale / imgGesture.startScale;
          imageView = clampImagePan({ scale: scale, x: mx - (imgGesture.midX - imgGesture.panX) * k, y: my - (imgGesture.midY - imgGesture.panY) * k }, vw, vh);
          applyImageView();
        } else if (imgGesture.mode === 'pan' && imgPointers.size === 1) {
          const dx = e.clientX - imgGesture.startX, dy = e.clientY - imgGesture.startY;
          imageView = clampImagePan({ scale: imageView.scale, x: imgGesture.panX + dx, y: imgGesture.panY + dy }, vw, vh);
          applyImageView();
        } else if (pdfInLightbox && pdfFitMode === 'width' && imgGesture.mode === 'swipe' && imgPointers.size === 1) {
          const dy = e.clientY - imgGesture.startY;
          if (pdfStage) pdfStage.scrollTop = imgGesture.startScrollTop - dy;
        }
      });

      lightbox.addEventListener('pointerup', function (e) {
        if (!imgPointers.has(e.pointerId)) return;
        imgPointers.delete(e.pointerId);
        if (imgGesture && imgGesture.mode === 'swipe') {
          const dx = e.clientX - imgGesture.startX, dy = e.clientY - imgGesture.startY;
          const moved = Math.abs(dx) + Math.abs(dy) >= 8;
          let dir = moved ? swipeNavigateFor(dx, dy) : 0;
          if (!dir && pdfInLightbox && moved) {
            const vDir = swipeNavigateVerticalFor(dy, dx);
            if (vDir) {
              if (pdfFitMode === 'page') {
                stepPdfPage(vDir, false);
              } else if (pdfStage) {
                const atBottom = pdfStage.scrollTop + pdfStage.clientHeight >= pdfStage.scrollHeight - 8;
                const atTop = pdfStage.scrollTop <= 6;
                if (vDir > 0 && atBottom) stepPdfPage(1, false);
                else if (vDir < 0 && atTop) stepPdfPage(-1, false);
              }
            }
          } else if (dir && pdfInLightbox) {
            stepPdfPage(dir, true);
          } else if (dir) navigateMedia('image', dir);
          handleImageTap(e.clientX, e.clientY, moved);
        }
        imgGesture = null;
      });
      lightbox.addEventListener('pointercancel', function (e) {
        imgPointers.delete(e.pointerId);
        imgGesture = null;
        cancelImageTap();
      });
      const lbResetBtn = document.getElementById('lbReset');
      if (lbResetBtn) lbResetBtn.addEventListener('click', function () {
        if (pdfInLightbox) { pdfFitMode = 'page'; resetImageView(); renderPdfPage(); }
        else resetImageView();
      });
      window.addEventListener('orientationchange', function () {
        if (lightbox.classList.contains('show')) {
          if (pdfInLightbox) { pdfFitMode = 'page'; resetImageView(); renderPdfPage(); }
          else resetImageView();
        }
        if (videoModal.classList.contains('show')) {
          const videoMod = getVideoModule();
          if (videoMod && videoMod.internals && typeof videoMod.internals.applyVideoAspect === 'function') {
            videoMod.internals.applyVideoAspect();
          }
          requestAnimationFrame(fitVideoPreview);
        }
      });



      // ===== Video Modal =====

      // ★ bypass "limit hit": direct streaming ผ่าน Drive API (alt=media) + direct download URL

      // Playback state is owned by createVideoCenter in video-player.js (Slice 2b).
      // GDVVideoHost published for video center (Slice 3)
      window.GDVVideoHost = {
        token: () => accessToken,
        tokenExpiry: () => tokenExpiry,
        authMode: () => accessToken ? 'signedin' : 'public',
        ensureToken: (force) => ensureToken(force),
        cacheScope: () => videoCacheScope(),
        cacheLimit: () => videoCacheLimit(),
        headCacheStats,
        headCacheClear,
        get Image() { return typeof Image !== "undefined" ? Image : undefined; },
        fileMeta: (id) => fileMetaOf(id),
        ls: {
          get: (k) => lsGet(k),
          set: (k, v) => lsSet(k, v),
          remove: (k) => lsRemove(k)
        },
        toast: (msg) => showToast(msg),
        closeLightbox: () => {
          const api = window.GDVLightboxApi && window.GDVLightboxApi.media;
          if (api && typeof api.closeLightbox === 'function') api.closeLightbox();
          else if (lightbox && lightbox.classList.contains('show')) lightbox.classList.remove('show');
        },
        playlist: (kind) => {
          const api = window.GDVLightboxApi && window.GDVLightboxApi.media;
          return api && typeof api.mediaList === 'function' ? api.mediaList(kind) : [];
        }
      };
      function getVideoModule() {
        return (window.GDVVideoApi && window.GDVVideoApi.video) || window.GDVVideo || null;
      }
      const _videoStateFallback = createVideoState();
      function readVideoState(key) {
        const v = getVideoModule();
        return v ? v[key] : _videoStateFallback[key];
      }
      function writeVideoState(key, value) {
        const v = getVideoModule();
        if (v) v[key] = value;
        else _videoStateFallback[key] = value;
      }
      const currentVideoId = () => readVideoState("vidCurrentId");
      const currentMediaSession = () => readVideoState("mediaSession");
      const currentVideoStatus = () => readVideoState("videoStatus");
      const routeCooldown = window.GDVVideoCache ? window.GDVVideoCache.createRouteCooldown() : null;
      const videoCache = window.GDVVideoCache ? window.GDVVideoCache.createVideoCache({limit: videoCacheLimit}) : null;
      // หัวคลิป (16 MiB แรกของคลิปที่สตรีม) — SW เป็นผู้เขียนและผู้กวาดคนเดียว
      // หน้าเว็บถามสถิติ/สั่งล้างผ่าน message เท่านั้น ห้าม enumerate แคชของ SW เอง
      // (เดิม list() ของหน้ากวาด payload ของ SW ทิ้งทุกครั้งที่โหลดหน้า — head cache อยู่ไม่ข้ามรีเฟรช)
      let headStatsSeq = 0;
      function headStoreCall(buildMessage, parseReply) {
        return new Promise(function (resolve) {
          const sw = navigator.serviceWorker;
          if (!window.GDVStreamProtocol || !sw || !sw.controller) return resolve(null);
          const requestId = 'heads-' + Date.now() + '-' + (++headStatsSeq);
          let channel;
          const timer = setTimeout(function () { if (channel) channel.port1.onmessage = null; resolve(null); }, 3000);
          try {
            channel = new MessageChannel();
            channel.port1.onmessage = function (event) {
              const reply = parseReply(event.data, requestId);
              if (!reply) return;
              clearTimeout(timer);
              channel.port1.onmessage = null;
              resolve(reply);
            };
            sw.controller.postMessage(buildMessage(requestId), [channel.port2]);
          } catch (_) { clearTimeout(timer); resolve(null); }
        });
      }
      function headCacheStats() {
        if (!window.GDVStreamProtocol) return Promise.resolve({supported: false, bytes: 0, count: 0});
        return headStoreCall(window.GDVStreamProtocol.headStatsRequest, window.GDVStreamProtocol.parseHeadStatsReply)
          .then(function (reply) { return reply && reply.supported ? {supported: true, bytes: reply.bytes, count: reply.count} : {supported: false, bytes: 0, count: 0}; })
          .catch(function () { return {supported: false, bytes: 0, count: 0}; });
      }
      function headCacheClear() {
        if (!window.GDVStreamProtocol) return Promise.resolve(false);
        return headStoreCall(window.GDVStreamProtocol.headClearRequest, window.GDVStreamProtocol.parseHeadClearReply)
          .then(function (reply) {
            if (reply && reply.cleared) return true;
            // by-name delete เฉพาะเมื่อ "ไม่มี controller จริง ๆ" (โหมด public หรือ SW หาย) —
            // ถ้ามี controller แต่ตอบไม่ทัน/ตอบ fail (SW เก่า) ห้ามลบแคชที่อาจยังสมบูรณ์ ให้ผู้ใช้ลองใหม่
            const sw = navigator.serviceWorker;
            if (window.caches && (!sw || !sw.controller)) { try { return caches.delete(window.GDVStreamProtocol.HEAD_CACHE_NAME); } catch (_) { return false; } }
            return false;
          })
          .catch(function () { return false; });
      }
      document.getElementById('videoCacheLimit').addEventListener('change', function (event) {
        lsSet('gdv_video_cache_gb', event.target.value);
        if (videoCache) videoCache.trim().then(refreshVideoCacheUI);
      });
      document.getElementById('clearVideoCache').addEventListener('click', function () {
        const button = this;
        if (!videoCache) return;
        button.disabled = true;
        Promise.all([videoCache.clear(), headCacheClear()]).then(function (results) {
          refreshVideoCacheUI();
          showToast(results[0] ? 'ล้างคลิปที่เก็บไว้แล้ว' : 'ล้างคลิปไม่สำเร็จ ลองอีกครั้ง');
        }).finally(function () { button.disabled = false; });
      });
      refreshVideoCacheUI();
      function videoCacheLimit() {
        const setting = lsGet('gdv_video_cache_gb');
        return (['0','1','2','5'].includes(setting) ? Number(setting) : 2) * 1073741824;
      }
      function videoCacheScope() {
        if (!accessToken) return 'public';
        return userProfile && userProfile.email ? 'account:' + userProfile.email : null;
      }
      function clearRetryRoutes() {
        if (routeCooldown && currentVideoId()) routeCooldown.clear(currentVideoId(), accessToken ? 'signedin' : 'public');
      }
      function refreshVideoCacheUI() {
        const select = document.getElementById('videoCacheLimit');
        const status = document.getElementById('videoCacheStatus');
        if (!select || !status) return;
        select.value = String(videoCacheLimit() / 1073741824);
        if (!videoCache || !videoCache.supported) { select.disabled = true; document.getElementById('clearVideoCache').disabled = true; status.textContent = 'เบราว์เซอร์นี้เก็บคลิปไว้เปิดซ้ำไม่ได้'; return; }
        return Promise.all([videoCache.stats(), headCacheStats()]).then(function (results) {
          const stats = results[0], heads = results[1];
          status.textContent = stats.count + ' คลิป' + (heads.supported && heads.count ? ' + หัวคลิป ' + heads.count + ' ไฟล์' : '') + ' · ' + (formatSize(stats.bytes + (heads.supported ? heads.bytes : 0)) || '0 B') + ' / ' + select.value + ' GB';
        });
      }
      const fitVideoPreview = (...args) => {
        const v = getVideoModule();
        return v && v.internals ? v.internals.fitVideoPreview(...args) : undefined;
      };
      const saveVideoPos = (...args) => {
        const v = getVideoModule();
        return v && v.internals ? v.internals.saveVideoPos(...args) : undefined;
      };

      // ===== Personal library & cloud sync (delegated to personal-sync.js) =====
      if (!window.GDVPersonalSync || typeof window.GDVPersonalSync.createPersonalSync !== "function") {
        throw new Error("app-core requires GDVPersonalSync (personal-sync.js)");
      }
      const personalSync = window.GDVPersonalSync.createPersonalSync({
        lsGet,
        lsSet,
        lsRemove,
        getAccessToken: () => accessToken,
        getMediaThumbs: () => mediaThumbs,
        thumbStorageKey,
        getDisplayedFolderId: () => displayedFolderId,
        handleFileClick,
        attachPersonalButtons,
        refreshFolderCovers,
        saveVideoPos
      });
      const {
        readPersonalData,
        updatePersonalData,
        renderPersonalLibrary,
        schedulePersonalSyncPush,
        schedulePersonalSyncPull,
        recordPersonalDeletion,
        clearPersonalDeletion,
        resetSyncState: resetPersonalSyncState
      } = personalSync;

      function attachPersonalButtons(...args) {
        const api = window.GDVLightboxApi && window.GDVLightboxApi.media;
        if (!api || typeof api.attachPersonalButtons !== "function") { return undefined; }
        return api.attachPersonalButtons(...args);
      }

      function refreshFolderCovers() {
        document.documentElement.classList.toggle("hide-folder-covers", readPersonalData().hideCovers);
        folderCoverCache.clear();
        document.querySelectorAll("[data-folder-cover]").forEach(target => {
          target.dataset.coverVersion = String(Number(target.dataset.coverVersion || 0) + 1);
          target.querySelectorAll(".thumb-img, .folder-video-badge, .cover-status").forEach(el => el.remove());
          delete target.dataset.coverObserved;
        });
        observeFolderCovers(document);
      }

            // เมื่อเล่นจบ (ended) → auto-advance มีเจ้าของเดียวคือ Next-Up countdown-with-prefetch
            // ใน video-player.js (listener ตัวนี้ถูกถอดออก — นโยบาย immediate-advance เดิมเปิด
            // ตอนถัดไปทันทีโดยไม่มีทางเลือก และเคยซ้ำซ้อนกับ listener ของ player)



      // Fallback: ใช้ iframe preview (อาจติดโควต้า แต่อย่างน้อยพอใช้)

      function fallbackIframe(...args) {
        const api = window.GDVLightboxApi && window.GDVLightboxApi.media;
        if (!api || typeof api.fallbackIframe !== "function") { return undefined; }
        return api.fallbackIframe(...args);
      }




      function resetPdfViewer(...args) {
        const api = window.GDVLightboxApi && window.GDVLightboxApi.media;
        if (!api || typeof api.resetPdfViewer !== "function") { return undefined; }
        return api.resetPdfViewer(...args);
      }

      function loadPdfLibrary(...args) {
        const api = window.GDVLightboxApi && window.GDVLightboxApi.media;
        if (!api || typeof api.loadPdfLibrary !== "function") { return Promise.resolve(undefined); }
        return api.loadPdfLibrary(...args);
      }

      function updatePdfNavState(...args) {
        const api = window.GDVLightboxApi && window.GDVLightboxApi.media;
        if (!api || typeof api.updatePdfNavState !== "function") { return undefined; }
        return api.updatePdfNavState(...args);
      }

      function stepPdfPage(...args) {
        const api = window.GDVLightboxApi && window.GDVLightboxApi.media;
        if (!api || typeof api.stepPdfPage !== "function") { return undefined; }
        return api.stepPdfPage(...args);
      }

      function renderPdfPage(...args) {
        const api = window.GDVLightboxApi && window.GDVLightboxApi.media;
        if (!api || typeof api.renderPdfPage !== "function") { return Promise.resolve(undefined); }
        return api.renderPdfPage(...args);
      }

      function openPdfBlob(...args) {
        const api = window.GDVLightboxApi && window.GDVLightboxApi.media;
        if (!api || typeof api.openPdfBlob !== "function") { return Promise.resolve(undefined); }
        return api.openPdfBlob(...args);
      }

      function pdfLoadingState(...args) {
        const api = window.GDVLightboxApi && window.GDVLightboxApi.media;
        if (!api || typeof api.pdfLoadingState !== "function") { return undefined; }
        return api.pdfLoadingState(...args);
      }

      function fitPdfScale(...args) {
        const api = window.GDVLightboxApi && window.GDVLightboxApi.media;
        if (!api || typeof api.fitPdfScale !== "function") { return undefined; }
        return api.fitPdfScale(...args);
      }
      function zoomPdf(...args) {
        const api = window.GDVLightboxApi && window.GDVLightboxApi.media;
        if (!api || typeof api.zoomPdf !== "function") { return undefined; }
        return api.zoomPdf(...args);
      }
      function togglePdfFitMode(...args) {
        const api = window.GDVLightboxApi && window.GDVLightboxApi.media;
        if (!api || typeof api.togglePdfFitMode !== "function") { return undefined; }
        return api.togglePdfFitMode(...args);
      }
      function updatePdfFitButtonState(...args) {
        const api = window.GDVLightboxApi && window.GDVLightboxApi.media;
        if (!api || typeof api.updatePdfFitButtonState !== "function") { return undefined; }
        return api.updatePdfFitButtonState(...args);
      }
      function handlePdfWheel(...args) {
        const api = window.GDVLightboxApi && window.GDVLightboxApi.media;
        if (!api || typeof api.handlePdfWheel !== "function") { return false; }
        return api.handlePdfWheel(...args);
      }
      document.getElementById('pdfPrev').addEventListener('click', function () {
        stepPdfPage(-1, true);
      });
      document.getElementById('pdfNext').addEventListener('click', function () {
        stepPdfPage(1, true);
      });
      document.getElementById('pdfZoomIn').addEventListener('click', function () { zoomPdf(1.2); });
      document.getElementById('pdfZoomOut').addEventListener('click', function () { zoomPdf(1 / 1.2); });
      document.getElementById('pdfFit').addEventListener('click', function () { togglePdfFitMode(); });
      window.addEventListener('resize', function () { if (pdfDocument && pdfFitMode) renderPdfPage(); }, { passive: true });
      if (pdfStage) {
        pdfStage.addEventListener('wheel', function (e) {
          if (pdfInLightbox) handlePdfWheel(e);
        }, { passive: false });
      }

      function fallbackPdfToDrive(...args) {
        const api = window.GDVLightboxApi && window.GDVLightboxApi.media;
        if (!api || typeof api.fallbackPdfToDrive !== "function") { return undefined; }
        return api.fallbackPdfToDrive(...args);
      }

      function openPdfDocument(...args) {
        const api = window.GDVLightboxApi && window.GDVLightboxApi.media;
        if (!api || typeof api.openPdfDocument !== "function") { return undefined; }
        return api.openPdfDocument(...args);
      }

      function revokeCurrentDoc(...args) {
        const api = window.GDVLightboxApi && window.GDVLightboxApi.media;
        if (!api || typeof api.revokeCurrentDoc !== "function") { return undefined; }
        return api.revokeCurrentDoc(...args);
      }

      const closeVideo = (...args) => window.GDVVideoApi && window.GDVVideoApi.video ? window.GDVVideoApi.video.close(...args) : undefined;



      function openDocument(...args) {
        const api = window.GDVLightboxApi && window.GDVLightboxApi.media;
        if (!api || typeof api.openDocument !== "function") { return undefined; }
        return api.openDocument(...args);
      }

      function fallbackDocIframe(...args) {
        const api = window.GDVLightboxApi && window.GDVLightboxApi.media;
        if (!api || typeof api.fallbackDocIframe !== "function") { return undefined; }
        return api.fallbackDocIframe(...args);
      }



      // ===== Esc key + ลูกศรเปลี่ยนรูป =====

      document.addEventListener("keydown", function (e) {
        if (lightbox.classList.contains("show")) {
          if (pdfInLightbox) {
            if (e.shiftKey && e.key === 'ArrowLeft') { navigateMedia('image', -1); return; }
            if (e.shiftKey && e.key === 'ArrowRight') { navigateMedia('image', 1); return; }
            if (e.key === 'ArrowLeft') { stepPdfPage(-1, true); return; }
            if (e.key === 'ArrowRight') { stepPdfPage(1, true); return; }
            if (e.key === 'PageUp') { stepPdfPage(-1, false); return; }
            if (e.key === 'PageDown') { stepPdfPage(1, false); return; }
            if (e.key === '+' || e.key === '=') { zoomPdf(1.2); return; }
            if (e.key === '-') { zoomPdf(1 / 1.2); return; }
            if (e.key === 'r' || e.key === 'R' || e.key === '0') { pdfFitMode = 'page'; resetImageView(); updatePdfFitButtonState(); renderPdfPage(); return; }
            if (e.key === 'w' || e.key === 'W') { togglePdfFitMode(); return; }
            if (e.key === 'ArrowDown') {
              if (pdfFitMode === 'page') { stepPdfPage(1, false); return; }
              if (pdfStage) {
                const atBottom = pdfStage.scrollTop + pdfStage.clientHeight >= pdfStage.scrollHeight - 8;
                if (atBottom) { stepPdfPage(1, false); return; }
                pdfStage.scrollTop += 80;
                return;
              }
            }
            if (e.key === 'ArrowUp') {
              if (pdfFitMode === 'page') { stepPdfPage(-1, false); return; }
              if (pdfStage) {
                const atTop = pdfStage.scrollTop <= 6;
                if (atTop) { stepPdfPage(-1, false); return; }
                pdfStage.scrollTop -= 80;
                return;
              }
            }
            if (e.key === ' ' || e.code === 'Space') {
              e.preventDefault();
              const dir = e.shiftKey ? -1 : 1;
              if (pdfFitMode === 'page') { stepPdfPage(dir, false); return; }
              if (pdfStage) {
                const pageDelta = Math.max(100, pdfStage.clientHeight * 0.8);
                if (dir > 0) {
                  const atBottom = pdfStage.scrollTop + pdfStage.clientHeight >= pdfStage.scrollHeight - 8;
                  if (atBottom) { stepPdfPage(1, false); return; }
                  pdfStage.scrollTop += pageDelta;
                } else {
                  const atTop = pdfStage.scrollTop <= 6;
                  if (atTop) { stepPdfPage(-1, false); return; }
                  pdfStage.scrollTop -= pageDelta;
                }
                return;
              }
            }
          }
          if (e.key === "ArrowLeft") { navigateMedia("image", -1); return; }
          if (e.key === "ArrowRight") { navigateMedia("image", 1); return; }
          if (e.key === "f" || e.key === "F") { toggleLightboxFullscreen(); return; }
          if (e.key === "r" || e.key === "R" || e.key === "0") { resetImageView(); return; }
        }
        if (videoModal.classList.contains("show")) {
          const videoMod = getVideoModule();
          if (!currentVideoId() && (e.key === "ArrowLeft" || e.key === "ArrowRight")) { navigateMedia("image", e.key === "ArrowLeft" ? -1 : 1); return; }
          if (e.shiftKey && e.key === "ArrowLeft") { if (videoMod) videoMod.onNav(-1); return; }
          if (e.shiftKey && e.key === "ArrowRight") { if (videoMod) videoMod.onNav(1); return; }
        }
        if (e.key !== "Escape") return;

        if (lightbox.classList.contains("show")) closeLightbox();

        if (videoModal.classList.contains("show")) {
          const videoMod = getVideoModule();
          if (videoMod && typeof videoMod.escape === "function") {
            videoMod.escape();
            return;
          }
          closeVideo();
        }

      });



      // ===== Mobile bottom bar: ย้อนกลับ / หน้าหลัก / ค้นหา =====

      if (mbBack) mbBack.addEventListener("click", function () { smartBack(); });

      if (mbUp) mbUp.addEventListener("click", function () { goUp(); });

      if (mbHome) mbHome.addEventListener("click", goHome);

      if (mbSearch) mbSearch.addEventListener("click", function () {

        const s = document.getElementById("fileSearch");

        if (!s) { showToast("ยังไม่มีไฟล์ให้ค้นหา"); return; }

        s.focus();

        s.scrollIntoView({ behavior: scrollBehaviorPref(), block: "center" });

      });



      // ===== Form submit =====

      viewerForm.addEventListener("submit", function (e) {

        e.preventDefault();

        showLinkError(false);

        const id = extractId(driveLink.value);

        if (!id) { showLinkError(true); driveLink.focus(); return; }

        if (!clientId && !apiKey) {

          showToast("กรุณาตั้ง Client ID หรือ API Key ก่อน");

          window.scrollTo({ top: 0, behavior: scrollBehaviorPref() });

          return;

        }

        navStack = [{ id: id, name: "Drive" }];

                saveRecentFolder(id);

                listFolder(id);

                pushHash(id); // URL ตามโฟลเดอร์ที่เปิด

                ensureFolderName(id);

              });

              driveLink.addEventListener("input", function () {

                if (linkError.classList.contains("show")) showLinkError(false);

              });



      // ===== ปุ่ม "วาง" — อ่านคลิปบอร์ดแล้วเปิดทันที =====

      const pasteBtn = document.getElementById("pasteBtn");

      if (pasteBtn) pasteBtn.addEventListener("click", function () {

        if (navigator.clipboard && navigator.clipboard.readText) {

          navigator.clipboard.readText().then(function (text) {

            const t = (text || "").trim();

            if (!t) { showToast("คลิปบอร์ดว่างเปล่า"); return; }

            driveLink.value = t;

            viewerForm.dispatchEvent(new Event("submit", { cancelable: true }));

          }).catch(function () {

            showToast("เบราว์เซอร์ไม่อนุญาตให้อ่านคลิปบอร์ด — กดค้างที่ช่องกรอกเพื่อวางเอง");

          });

        } else {

          showToast("เบราว์เซอร์ไม่รองรับ — กดค้างที่ช่องกรอกเพื่อวางเอง");

        }

      });



      // ===== Recent Folders & My Library Drawer (delegated to library-drawer.js) =====
      if (!window.GDVLibraryDrawer || typeof window.GDVLibraryDrawer.createLibraryDrawer !== "function") {
        throw new Error("app-core requires GDVLibraryDrawer (library-drawer.js)");
      }
      const libraryDrawer = window.GDVLibraryDrawer.createLibraryDrawer({
        lsGet,
        lsSet,
        lsRemove,
        lsGetJSON,
        escapeHtml,
        escapeAttr,
        authParams,
        getApiKey: () => apiKey,
        getAccessToken: () => accessToken,
        getDriveLink: () => driveLink,
        getNavStack: () => navStack,
        setNavStack: (next) => { navStack = next; },
        getMediaThumbs: () => mediaThumbs,
        thumbStorageKey,
        renderBreadcrumb,
        listFolder,
        pushHash
      });
      const {
        saveRecentFolder,
        ensureFolderName,
        renderRecentFolders,
        updateMyLibraryBadge,
        openMyLibraryDrawer,
        closeMyLibraryDrawer,
        initMyLibraryDrawer,
        tryLoadDriveThumbnail
      } = libraryDrawer;

      window.openMyLibraryDrawer = openMyLibraryDrawer;
      window.closeMyLibraryDrawer = closeMyLibraryDrawer;
      window.updateMyLibraryBadge = updateMyLibraryBadge;
      window.tryLoadDriveThumbnail = tryLoadDriveThumbnail;

      // ===== Init =====

      refreshClientIdStatus();

      refreshKeyStatus();

      renderRecentFolders();
      initMyLibraryDrawer();
      renderFavoriteFolders();
      {
        const videoMod = getVideoModule();
        if (videoMod && typeof videoMod.refreshLibrary === "function") videoMod.refreshLibrary();
      }

      renderPersonalLibrary();
      updateMyLibraryBadge();
      driveLink.focus();











      // ===== Deep link / hash routing (#/f/<folderId>) =====

      // เปิดโฟลเดอร์จาก URL ได้ + กดปุ่มกลับเบราว์เซอร์ย้อนโฟลเดอร์ได้ (history)

      function currentHashId(...args) {
        const api = window.GDVExplorerApi && window.GDVExplorerApi.explorer;
        if (api && typeof api.currentHashId === "function") return api.currentHashId(...args);
        const h = location.hash || "";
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

      function applyHash(...args) {
        if (typeof showLinkError === "function") showLinkError(false);
        const api = window.GDVExplorerApi && window.GDVExplorerApi.explorer;
        if (!api || typeof api.applyHash !== "function") return undefined;
        return api.applyHash(...args);
      }

      window.addEventListener("popstate", function () {

        const id = currentHashId();

        if (id) applyHash(id); else goHome(true);

      });

      // ถ้ามี hash เริ่มต้น (เช่น กดแชร์ลิงก์/refresh) ให้ drive-explorer เรียกเปิดทันทีที่โหลดเสร็จ

      let initialHashOpened = false;
      window.GDVExplorerOpenInitialHash = function (initialHashId) {
        if (initialHashOpened || !initialHashId) return;
        initialHashOpened = true;
        try {
          const encodedInitial = initialHashId.indexOf("__SEARCH__:") === 0
            ? "__SEARCH__:" + encodeURIComponent(initialHashId.slice("__SEARCH__:".length))
            : initialHashId.indexOf("__SHARED_DRIVE__:") === 0
              ? "__SHARED_DRIVE__:" + encodeURIComponent(initialHashId.slice("__SHARED_DRIVE__:".length))
              : initialHashId;
          history.replaceState({ fid: null }, "", location.pathname + location.search);
          history.pushState({ fid: initialHashId }, "", "#/f/" + encodedInitial);
        } catch (_) {}
        applyHash(initialHashId);
      };



      // ย้อนกลับอย่างฉลาด: มีประวัติในแอป → ย้อนปกติ / ไม่มี → กลับหน้าหลักแทนการออกจากเว็บ

      function smartBack(...args) {
        const api = window.GDVExplorerApi && window.GDVExplorerApi.explorer;
        if (!api || typeof api.smartBack !== "function") return undefined;
        return api.smartBack(...args);
      }



      // อัปเดต hash ตอนเปิดโฟลเดอร์ (ใช้ใน handleFileClick/breadcrumb/form) เพื่อ bookmark/ย้อนกลับ

      function pushHash(...args) {
        const api = window.GDVExplorerApi && window.GDVExplorerApi.explorer;
        if (!api || typeof api.pushHash !== "function") return undefined;
        return api.pushHash(...args);
      }

      window.GDVVideoApi = {
        // Live view of the main-app state owned by app-core.
        // Getters/setters keep the explicit `app` (window.GDVVideoApi) bridge live.
        get accessToken() { return accessToken; },
        set accessToken(value) { accessToken = value; if (value && typeof schedulePersonalSyncPull === "function") schedulePersonalSyncPull(); },
        get apiKey() { return apiKey; },
        set apiKey(value) { apiKey = value; },
        get tokenExpiry() { return tokenExpiry; },
        set tokenExpiry(value) { tokenExpiry = value; },
        get mediaSession() { return readVideoState("mediaSession"); },
        set mediaSession(value) { writeVideoState("mediaSession", value); },
        get videoAttempt() { return readVideoState("videoAttempt"); },
        set videoAttempt(value) { writeVideoState("videoAttempt", value); },
        get videoAttemptTimer() { return readVideoState("videoAttemptTimer"); },
        set videoAttemptTimer(value) { writeVideoState("videoAttemptTimer", value); },
        get videoSlowTimer() { return readVideoState("videoSlowTimer"); },
        set videoSlowTimer(value) { writeVideoState("videoSlowTimer", value); },
        get vidCurrentId() { return readVideoState("vidCurrentId"); },
        set vidCurrentId(value) { writeVideoState("vidCurrentId", value); },
        get currentVideoUrl() { return readVideoState("currentVideoUrl"); },
        set currentVideoUrl(value) { writeVideoState("currentVideoUrl", value); },
        get videoStatus() { return readVideoState("videoStatus"); },
        set videoStatus(value) { writeVideoState("videoStatus", value); },
        get videoResumePos() { return readVideoState("videoResumePos"); },
        set videoResumePos(value) { writeVideoState("videoResumePos", value); },
        get streamWorkerReady() { return readVideoState("streamWorkerReady"); },
        set streamWorkerReady(value) { writeVideoState("streamWorkerReady", value); },
        get failedVideoAttempt() { return readVideoState("failedVideoAttempt"); },
        set failedVideoAttempt(value) { writeVideoState("failedVideoAttempt", value); },
        get previewAspect() { return readVideoState("previewAspect"); },
        set previewAspect(value) { writeVideoState("previewAspect", value); },
        get videoBlobTransfer() { return readVideoState("videoBlobTransfer"); },
        set videoBlobTransfer(value) { writeVideoState("videoBlobTransfer", value); },
        get mediaPreviousOverflow() { return readVideoState("mediaPreviousOverflow"); },
        set mediaPreviousOverflow(value) { writeVideoState("mediaPreviousOverflow", value); },
        get currentMediaIndex() { return currentMediaIndex; },
        set currentMediaIndex(value) { currentMediaIndex = value; },
        get currentMediaKind() { return currentMediaKind; },
        set currentMediaKind(value) { currentMediaKind = value; },
        get mediaThumbs() { return mediaThumbs; },
        get Image() { return typeof Image !== "undefined" ? Image : undefined; },
        get navStack() { return navStack; },
        get currentFolderId() { return currentFolderId; },
        get videoCache() { return videoCache; },
        get routeCooldown() { return routeCooldown; },
        get MEDIA_STREAM_FAIL_MSG() { return MEDIA_STREAM_FAIL_MSG; },
        get videoModal() { return videoModal; },
        get vidPlayer() { return vidPlayer; },
        get vidFrame() { return vidFrame; },
        get vidLoading() { return vidLoading; },
        get vidLoadingText() { return vidLoadingText; },
        get vidTitle() { return vidTitle; },
        get vidOpenTab() { return vidOpenTab; },
        get vidProgressBar() { return vidProgressBar; },
        get lightbox() { return lightbox; },
        get filesWrap() { return filesWrap; },
        get document() { return document; },
        get location() { return location; },
        // bind กลับเข้า global — เรียกแบบ app.fetch(...) ใน strict mode จะได้ this=Window ไม่งั้น Illegal invocation
        get fetch() { return fetch.bind(globalThis); },
        get setTimeout() { return setTimeout.bind(globalThis); },
        get clearTimeout() { return clearTimeout.bind(globalThis); },
        get navigator() { return navigator; },
        get window() { return window; },
        get Date() { return Date; },
        lsGet,
        lsSet,
        lsRemove,
        fileMetaOf,
        formatSize,
        authParams,
        classifyApiError,
        closeLightbox,
        showToast,
        refreshVideoCacheUI,
        videoCacheLimit,
        videoCacheScope,
        headCacheStats,
        headCacheClear,
        thumbStorageKey,
        playlist: (kind) => mediaList(kind),
        schedulePersonalSyncPush,
        recordPersonalDeletion,
        clearPersonalDeletion,
        resetPdfViewer,
        revokeCurrentDoc,
        pruneVpos,
        fallbackIframe,
        ensureToken,
        openFolderById: function (fid) {
          if (!fid) return false;
          navStack = [{ id: fid, name: "Drive" }];
          pushHash(fid);
          openFolderAndReveal(fid);
          ensureFolderName(fid);
          return true;
        },
        openCollectionItemById: function (id) {
          const collApi = window.GDVCollectionApi;
          return !!(collApi && typeof collApi.openItemById === "function" && collApi.openItemById(id));
        }
      };

      window.GDVExplorerApi = {
        // The main IIFE owns the live state; drive-explorer.js owns the explorer functions.
        explorer: null,
        get accessToken() { return accessToken; },
        set accessToken(value) { accessToken = value; if (value && typeof schedulePersonalSyncPull === "function") schedulePersonalSyncPull(); },
        get apiKey() { return apiKey; },
        set apiKey(value) { apiKey = value; },
        get clientId() { return clientId; },
        set clientId(value) { clientId = value; },
        get tokenExpiry() { return tokenExpiry; },
        set tokenExpiry(value) { tokenExpiry = value; },
        get tokenClient() { return tokenClient; },
        set tokenClient(value) { tokenClient = value; },
        get tokenResolver() { return tokenResolver; },
        set tokenResolver(value) { tokenResolver = value; },
        get userProfile() { return userProfile; },
        set userProfile(value) { userProfile = value; },
        get authRestoreAttempted() { return authRestoreAttempted; },
        set authRestoreAttempted(value) { authRestoreAttempted = value; },
        get authGestureHooked() { return authGestureHooked; },
        set authGestureHooked(value) { authGestureHooked = value; },
        get navStack() { return navStack; },
        set navStack(value) { navStack = value; },
        get driveLink() { return driveLink; },
        get displayedFolderId() { return displayedFolderId; },
        set displayedFolderId(value) { displayedFolderId = value; },
        get folderPositions() { return folderPositions; },
        get folderRequest() { return folderRequest; },
        set folderRequest(value) { folderRequest = value; },
        get folderAbort() { return folderAbort; },
        set folderAbort(value) { folderAbort = value; },
        get currentFolderId() { return currentFolderId; },
        set currentFolderId(value) { currentFolderId = value; },
        get allFiles() { return allFiles; },
        set allFiles(value) { allFiles = value; },
        get visibleFiles() { return visibleFiles; },
        set visibleFiles(value) { visibleFiles = value; },
        get mediaThumbs() { return mediaThumbs; },
        get Image() { return typeof Image !== "undefined" ? Image : undefined; },
        set mediaThumbs(value) { mediaThumbs = value; },
        get folderCoverQueue() { return folderCoverQueue; },
        set folderCoverQueue(value) { folderCoverQueue = value; },
        get folderCoverActive() { return folderCoverActive; },
        set folderCoverActive(value) { folderCoverActive = value; },
        get pdfInLightbox() { return pdfInLightbox; },
        set pdfInLightbox(value) { pdfInLightbox = value; },
        get vidCurrentId() { return readVideoState("vidCurrentId"); },
        set vidCurrentId(value) { writeVideoState("vidCurrentId", value); },
        get clientIdInput() { return clientIdInput; },
        get clientIdDot() { return clientIdDot; },
        get clientIdStatus() { return clientIdStatus; },
        get clientIdText() { return clientIdText; },
        get apiKeyInput() { return apiKeyInput; },
        get keyDot() { return keyDot; },
        get keyStatus() { return keyStatus; },
        get keyStatusText() { return keyStatusText; },
        get settingsHint() { return settingsHint; },
        get authBtnText() { return authBtnText; },
        get userInfo() { return userInfo; },
        get breadcrumb() { return breadcrumb; },
        get filesWrap() { return filesWrap; },
        get mobileBar() { return mobileBar; },
        get mbSearch() { return mbSearch; },
        get folderCoverCache() { return folderCoverCache; },
        get folderCoverObserved() { return folderCoverObserved; },
        get folderCoverObserver() { return folderCoverObserver; },
        get google() { return window.google; },
        lsGet,
        lsSet,
        lsRemove,
        thumbStorageKey,
        clearAccountLocalCaches,
        escapeHtml,
        escapeAttr,
        formatSize,
        formatDateTh,
        fileTypeOf,
        fileExt,
        fileIconKind,
        genericIconSvg,
        showToast,
        squirtFile,
        readPersonalData,
        schedulePersonalSyncPush,
        recordPersonalDeletion,
        clearPersonalDeletion,
        attachPersonalButtons,
        get attachWatchedButtons() {
          const v = getVideoModule();
          return v ? ((v.watched && v.watched.attach) || (v.internals && v.internals.attachWatchedButtons)) : undefined;
        },
        openLightbox,
        openDocument,
        openVideo: (id, name) => {
          const v = getVideoModule();
          return v ? v.open(id, name) : undefined;
        },
        stepPdfPage,
        mediaList,
        navigateMedia,
        ensureFolderName,
        renderNeedAuth: function () {
          filesWrap.innerHTML = '<div class="state-box"><h3>ต้องตั้งค่าการเชื่อมต่อก่อน</h3><p>กรุณาลงชื่อเข้าใช้ Google หรือกำหนด API Key ก่อนเปิดโฟลเดอร์</p></div>';
        }
      };

      // Explicit flat bridge for media-lightbox.js (no prototype inheritance from GDVVideoApi).
      window.GDVLightboxApi = {
        media: null,
        get accessToken() { return accessToken; },
        set accessToken(value) { accessToken = value; if (value && typeof schedulePersonalSyncPull === "function") schedulePersonalSyncPull(); },
        get apiKey() { return apiKey; },
        set apiKey(value) { apiKey = value; },
        get currentMediaIndex() { return currentMediaIndex; },
        set currentMediaIndex(value) { currentMediaIndex = value; },
        get currentMediaKind() { return currentMediaKind; },
        set currentMediaKind(value) { currentMediaKind = value; },
        get mediaSession() { return readVideoState("mediaSession"); },
        set mediaSession(value) { writeVideoState("mediaSession", value); },
        get vidCurrentId() { return readVideoState("vidCurrentId"); },
        set vidCurrentId(value) { writeVideoState("vidCurrentId", value); },
        get mediaPreviousOverflow() { return readVideoState("mediaPreviousOverflow"); },
        set mediaPreviousOverflow(value) { writeVideoState("mediaPreviousOverflow", value); },
        get allFiles() { return allFiles; },
        set allFiles(value) { allFiles = value; },
        get visibleFiles() { return visibleFiles; },
        set visibleFiles(value) { visibleFiles = value; },
        get mediaThumbs() { return mediaThumbs; },
        set mediaThumbs(value) { mediaThumbs = value; },
        get navStack() { return navStack; },
        set navStack(value) { navStack = value; },
        get pdfInLightbox() { return pdfInLightbox; },
        set pdfInLightbox(value) { pdfInLightbox = value; },
        get pdfDocument() { return pdfDocument; },
        set pdfDocument(value) { pdfDocument = value; },
        get pdfRenderTask() { return pdfRenderTask; },
        set pdfRenderTask(value) { pdfRenderTask = value; },
        get pdfLibraryPromise() { return pdfLibraryPromise; },
        set pdfLibraryPromise(value) { pdfLibraryPromise = value; },
        get pdfPageNumber() { return pdfPageNumber; },
        set pdfPageNumber(value) { pdfPageNumber = value; },
        get pdfScale() { return pdfScale; },
        set pdfScale(value) { pdfScale = value; },
        get pdfFitMode() { return pdfFitMode; },
        set pdfFitMode(value) { pdfFitMode = value; },
        get lastPdfWheelTime() { return lastPdfWheelTime; },
        set lastPdfWheelTime(value) { lastPdfWheelTime = value; },
        get pdfScrollToBottomOnRender() { return pdfScrollToBottomOnRender; },
        set pdfScrollToBottomOnRender(value) { pdfScrollToBottomOnRender = value; },
        get pdfRenderVersion() { return pdfRenderVersion; },
        set pdfRenderVersion(value) { pdfRenderVersion = value; },
        get currentDocUrl() { return currentDocUrl; },
        set currentDocUrl(value) { currentDocUrl = value; },
        get imageView() { return imageView; },
        set imageView(value) { imageView = value; },
        get imageControlsVisible() { return imageControlsVisible; },
        set imageControlsVisible(value) { imageControlsVisible = value; },
        get imgTapTimer() { return imgTapTimer; },
        set imgTapTimer(value) { imgTapTimer = value; },
        get imgLastTapTime() { return imgLastTapTime; },
        set imgLastTapTime(value) { imgLastTapTime = value; },
        get imgLastTapX() { return imgLastTapX; },
        set imgLastTapX(value) { imgLastTapX = value; },
        get imgLastTapY() { return imgLastTapY; },
        set imgLastTapY(value) { imgLastTapY = value; },
        get lightbox() { return lightbox; },
        get filesWrap() { return filesWrap; },
        get lbImg() { return lbImg; },
        get lbOrig() { return lbOrig; },
        get lbPrev() { return lbPrev; },
        get lbNext() { return lbNext; },
        get pdfStage() { return pdfStage; },
        get pdfCanvas() { return pdfCanvas; },
        get pdfControls() { return pdfControls; },
        get pdfPageCount() { return pdfPageCount; },
        get pdfLoading() { return pdfLoading; },
        get pdfLoadingText() { return pdfLoadingText; },
        get videoModal() { return videoModal; },
        get vidPlayer() { return vidPlayer; },
        get vidFrame() { return vidFrame; },
        get vidLoading() { return vidLoading; },
        get vidLoadingText() { return vidLoadingText; },
        get vidTitle() { return vidTitle; },
        get vidOpenTab() { return vidOpenTab; },
        get vidProgressBar() { return vidProgressBar; },
        get document() { return document; },
        get window() { return window; },
        get Date() { return Date; },
        get URL() { return URL; },
        get Image() { return typeof Image !== "undefined" ? Image : undefined; },
        get console() { return console; },
        get setTimeout() { return setTimeout.bind(globalThis); },
        get clearTimeout() { return clearTimeout.bind(globalThis); },
        authParams,
        showToast,
        getBlobCached,
        origCacheKey,
        thumbStorageKey,
        cdnLargeUrl,
        readPersonalData,
        updatePersonalData,
        renderPersonalLibrary,
        refreshFolderCovers,
        get setVideoStatus() { const v = getVideoModule(); return v && v.internals ? v.internals.setVideoStatus : undefined; },
        get cancelVideoAttempt() { const v = getVideoModule(); return v && v.internals ? v.internals.cancelVideoAttempt : undefined; },
        get resetMediaPlayback() { const v = getVideoModule(); return v && v.internals ? v.internals.resetMediaPlayback : undefined; },
        get openVideo() { const v = getVideoModule(); return v ? v.open : undefined; },
        get fitVideoPreview() { const v = getVideoModule(); return v && v.internals ? v.internals.fitVideoPreview : undefined; },
        get applyPreviewAspect() { const v = getVideoModule(); return v && v.internals ? v.internals.applyPreviewAspect : undefined; },
        get configurePreviewFullscreen() { const v = getVideoModule(); return v && v.internals ? v.internals.configurePreviewFullscreen : undefined; },
        get cancelVideoBlobTransfer() { const v = getVideoModule(); return v ? v.cancelBlob : undefined; },
        get closeVideo() { const v = getVideoModule(); return v ? v.close : undefined; }
      };

      window.GDVCollectionApi = {
        get driveLink() { return driveLink; },
        get navStack() { return navStack; },
        set navStack(value) { navStack = value; },
        get accessToken() { return accessToken; },
        get apiKey() { return apiKey; },
        extractId,
        handleFileClick,
        pushHash,
        openFolderAndReveal,
        genericIconSvg,
        observeFolderCovers,
        ensureToken,
        authParams,
        lsGet,
        lsSet,
        showToast
      };

    })();
