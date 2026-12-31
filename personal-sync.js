// personal-sync.js — Layer 1 personal library validation, backup/restore, and Drive appDataFolder sync.
// Depends on: app-state.js (window.GDVCore). Loaded before app-core.js.
(function () {
  "use strict";

  const SHARED_SYNC_LOCKS = new Map();
  function withSharedSyncLock(lockName, fn) {
    const runWithQueue = () => {
      const prev = SHARED_SYNC_LOCKS.get(lockName) || Promise.resolve();
      const next = prev.catch(() => {}).then(fn);
      const tracked = next.then(() => {
        if (SHARED_SYNC_LOCKS.get(lockName) === tracked) SHARED_SYNC_LOCKS.delete(lockName);
      }, () => {
        if (SHARED_SYNC_LOCKS.get(lockName) === tracked) SHARED_SYNC_LOCKS.delete(lockName);
      });
      SHARED_SYNC_LOCKS.set(lockName, tracked);
      return next;
    };
    if (typeof navigator !== "undefined" && navigator && navigator.locks && typeof navigator.locks.request === "function") {
      return navigator.locks.request(lockName, runWithQueue);
    }
    return runWithQueue();
  }

  function createPersonalSync(deps) {
    const d = deps || {};
    const lsGet = d.lsGet || (k => { try { return localStorage.getItem(k); } catch (_) { return null; } });
    const lsSet = d.lsSet || ((k, v) => { try { localStorage.setItem(k, v); } catch (_) {} });
    const lsRemove = d.lsRemove || (k => { try { localStorage.removeItem(k); } catch (_) {} });
    const getAccessToken = d.getAccessToken || (() => null);
    const getMediaThumbs = d.getMediaThumbs || (() => ({}));
    const thumbStorageKey = typeof d.thumbStorageKey === "function" ? d.thumbStorageKey : (id => "gdv_thumb_" + id);
    const getDisplayedFolderId = d.getDisplayedFolderId || (() => null);
    const handleFileClick = d.handleFileClick || (() => {});
    const attachPersonalButtons = d.attachPersonalButtons || (() => {});
    const refreshFolderCovers = d.refreshFolderCovers || (() => {});
    const saveVideoPos = d.saveVideoPos || (() => {});
    const SYNC_TIMEOUT_MS = Number(d.syncTimeoutMs) > 0 ? Number(d.syncTimeoutMs) : 15000;
    function syncFetch(url, opts = {}) {
      if (opts && opts.signal) return fetch(url, opts);
      if (typeof AbortController === "function" && typeof setTimeout === "function") {
        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), SYNC_TIMEOUT_MS);
        return fetch(url, { ...opts, signal: controller.signal }).finally(() => clearTimeout(timer));
      }
      return fetch(url, opts);
    }
    function runWithSyncLock(fn) { return withSharedSyncLock("gdv-personal-sync", fn); }
    function persistMergedPersonal(data) {
      const pairs = [
        ["gdv_favorites", data.favorites],
        ["gdv_watched", data.watched],
        ["gdv_continue", data.continueWatching],
        ["gdv_watch_later", data.watchLater],
        ["gdv_hide_covers", data.hideCovers]
      ];
      pairs.forEach(([key, value]) => { try { lsSet(key, JSON.stringify(value)); } catch (_) {} });
    }

    function validatePersonalData(data) {
      if (!data || data.format !== "drive-viewer-personal" || data.version !== 1) throw new Error("รูปแบบไฟล์สำรองไม่รองรับ");
      const validId = id => typeof id === "string" && /^[\w-]{1,200}$/.test(id);
      const list = (key, check, project) => {
        if (!Array.isArray(data[key]) || data[key].length > 10000 || !data[key].every(check)) throw new Error("ข้อมูล " + key + " ไม่ถูกต้อง");
        return data[key].map(project);
      };
      const named = x => x && validId(x.id) && typeof x.name === "string" && x.name.length <= 2000;
      if (typeof data.hideCovers !== "boolean") throw new Error("ค่าปกไม่ถูกต้อง");
      return {
        format: "drive-viewer-personal", version: 1,
        favorites: list("favorites", named, x => ({ id: x.id, name: x.name })),
        watched: list("watched", validId, x => x),
        continueWatching: list("continueWatching", x => named(x) && Number.isFinite(x.position) && x.position > 2 && x.position < 1e9 && (x.duration === undefined || (Number.isFinite(x.duration) && x.duration > 0 && x.duration < 1e9)) && (x.folderId === undefined || validId(x.folderId)), x => {
          const out = { id: x.id, name: x.name, position: Math.floor(x.position), updated: Number.isFinite(x.updated) ? x.updated : 0 };
          if (Number.isFinite(x.duration) && x.duration > 0) out.duration = Math.floor(x.duration);
          if (validId(x.folderId)) out.folderId = x.folderId;
          return out;
        }).slice(0, 30),
        watchLater: list("watchLater", x => named(x) && ["image", "video"].includes(x.kind), x => ({ id: x.id, name: x.name, kind: x.kind })),
        covers: list("covers", x => x && validId(x.id) && validId(x.fileId), x => ({ id: x.id, fileId: x.fileId })),
        hideCovers: data.hideCovers
      };
    }

    function readPersonalData() {
      const read = (key, fallback) => {
        try { const parsed = JSON.parse(lsGet(key) || "null"); return parsed === null || parsed === undefined ? fallback : parsed; } catch (_) { return fallback; }
      };
      const result = { format: "drive-viewer-personal", version: 1, favorites: [], watched: [], continueWatching: [], watchLater: [], covers: [], hideCovers: read("gdv_hide_covers", false) === true };
      const keys = { favorites: "gdv_favorites", watched: "gdv_watched", continueWatching: "gdv_continue", watchLater: "gdv_watch_later", covers: "gdv_covers" };
      Object.entries(keys).forEach(([field, key]) => {
        const value = read(key, []);
        if (!Array.isArray(value)) return;
        result[field] = value.slice(0, 10000).filter(item => {
          try { validatePersonalData({ ...result, [field]: [item] }); return true; } catch (_) { return false; }
        });
      });
      return validatePersonalData(result);
    }

    function mergePersonalData(current, incoming) {
      const merged = { ...incoming };
      ["favorites", "continueWatching", "watchLater", "covers"].forEach(key => {
        merged[key] = [...new Map([...current[key], ...incoming[key]].map(item => [item.id, item])).values()];
      });
      merged.continueWatching.sort((a, b) => (b.updated || 0) - (a.updated || 0));
      merged.continueWatching = merged.continueWatching.slice(0, 30);
      merged.watched = [...new Set([...current.watched, ...incoming.watched])];
      return validatePersonalData(merged);
    }

    // ===== ซิงก์ข้อมูลส่วนตัวข้ามเครื่อง (Google Drive appDataFolder) =====
    // เก็บเป็นไฟล์ JSON ในพื้นที่ส่วนตัวของแอป (มองไม่เห็นใน Drive, ไม่นับโควตาที่ผู้ใช้เห็น)
    // ผสานแบบ union ตาม id — ดูต่อ: เลือกตำแหน่งที่ดูไกลกว่า, ปกทำในเครื่องใดยังอยู่กับเครื่องนั้น
    const PERSONAL_SYNC_NAME = "gdv-personal-sync.json";
    const PERSONAL_SYNC_DELETED_KEY = "gdv_sync_deleted";
    const SYNC_BUCKETS = ["favorites", "watched", "continueWatching", "watchLater"];
    const TOMBSTONE_TTL_MS = 90 * 86400000;
    const validSyncId = id => typeof id === "string" && /^[\w-]{1,200}$/.test(id);
    const removeKey = k => { if (typeof lsRemove === "function") lsRemove(k); else lsSet(k, ""); };
    let personalSyncFileId = lsGet("gdv_sync_file_id") || null;
    let personalSyncPushTimer = null;
    let personalSyncLastPushed = lsGet("gdv_sync_last_push") || "";
    let personalSyncBusy = false;
    let personalSyncLastError = "";

    function sanitizeDeletedMap(raw) {
      const now = Date.now();
      const out = { favorites: {}, watched: {}, continueWatching: {}, watchLater: {} };
      if (!raw || typeof raw !== "object") return out;
      SYNC_BUCKETS.forEach(bucket => {
        const src = raw[bucket];
        if (!src || typeof src !== "object" || Array.isArray(src)) return;
        const entries = Object.entries(src)
          .filter(([id, ts]) => validSyncId(id) && Number.isFinite(ts) && ts > 0 && (now - ts) <= TOMBSTONE_TTL_MS)
          .sort((a, b) => b[1] - a[1])
          .slice(0, 500);
        entries.forEach(([id, ts]) => { out[bucket][id] = ts; });
      });
      return out;
    }

    function readDeletedMap() {
      try { return sanitizeDeletedMap(JSON.parse(lsGet(PERSONAL_SYNC_DELETED_KEY) || "{}")); }
      catch (_) { return sanitizeDeletedMap(null); }
    }

    function writeDeletedMap(map) {
      lsSet(PERSONAL_SYNC_DELETED_KEY, JSON.stringify(sanitizeDeletedMap(map)));
    }

    function mergeDeletedMaps(localMap, remoteMap) {
      const a = sanitizeDeletedMap(localMap);
      const b = sanitizeDeletedMap(remoteMap);
      const out = { favorites: {}, watched: {}, continueWatching: {}, watchLater: {} };
      SYNC_BUCKETS.forEach(bucket => {
        const keys = new Set([...Object.keys(a[bucket]), ...Object.keys(b[bucket])]);
        keys.forEach(id => {
          out[bucket][id] = Math.max(a[bucket][id] || 0, b[bucket][id] || 0);
        });
      });
      return sanitizeDeletedMap(out);
    }

    function recordPersonalDeletion(bucket, id) {
      if (!SYNC_BUCKETS.includes(bucket) || !validSyncId(id)) return;
      const map = readDeletedMap();
      map[bucket][id] = Date.now();
      writeDeletedMap(map);
    }

    function clearPersonalDeletion(bucket, id) {
      if (!SYNC_BUCKETS.includes(bucket) || !validSyncId(id)) return;
      const map = readDeletedMap();
      if (!(id in map[bucket])) return;
      delete map[bucket][id];
      writeDeletedMap(map);
    }

    function personalSyncEnabled() { return !!getAccessToken(); }

    function personalSyncSnapshot() {
      const data = readPersonalData();
      const deleted = readDeletedMap();
      const hasAnyDeleted = SYNC_BUCKETS.some(bucket => Object.keys(deleted[bucket]).length > 0);
      const snap = { format: "gdv-personal-sync", version: 1, updatedAt: Date.now(), favorites: data.favorites, watched: data.watched, continueWatching: data.continueWatching, watchLater: data.watchLater, hideCovers: data.hideCovers };
      if (hasAnyDeleted) snap.deleted = deleted;
      return snap;
    }

    function personalSyncFingerprint(snap) {
      return JSON.stringify({
        favorites: snap.favorites,
        watched: snap.watched,
        continueWatching: snap.continueWatching,
        watchLater: snap.watchLater,
        hideCovers: snap.hideCovers,
        deleted: snap.deleted || {}
      });
    }

    function mergePersonalSyncSnapshot(remote) {
      const local = readPersonalData();
      const localDel = readDeletedMap();
      const remoteDel = sanitizeDeletedMap(remote && remote.deleted);
      const remoteFavs = Array.isArray(remote && remote.favorites) ? remote.favorites : [];
      const remoteWatched = Array.isArray(remote && remote.watched) ? remote.watched : [];
      const remoteContinue = Array.isArray(remote && remote.continueWatching) ? remote.continueWatching : [];
      const remoteWatchLater = Array.isArray(remote && remote.watchLater) ? remote.watchLater : [];

      const remoteFavIds = new Set(remoteFavs.map(item => item && item.id));
      const remoteWatchLaterIds = new Set(remoteWatchLater.map(item => item && item.id));
      const remoteWatchedIds = new Set(remoteWatched);
      const remoteContinueIds = new Set(remoteContinue.map(item => item && item.id));

      const filteredLocal = {
        ...local,
        favorites: local.favorites.filter(item => !(remoteDel.favorites[item.id] && !remoteFavIds.has(item.id))),
        watchLater: local.watchLater.filter(item => !(remoteDel.watchLater[item.id] && !remoteWatchLaterIds.has(item.id))),
        watched: local.watched.filter(id => !(remoteDel.watched[id] && !remoteWatchedIds.has(id))),
        continueWatching: local.continueWatching.filter(item => {
          const delTs = remoteDel.continueWatching[item.id];
          return !(delTs && !remoteContinueIds.has(item.id) && (item.updated || 0) <= delTs);
        })
      };

      const filteredRemoteFavs = remoteFavs.filter(item => !(item && localDel.favorites[item.id]));
      const filteredRemoteWatchLater = remoteWatchLater.filter(item => !(item && localDel.watchLater[item.id]));
      const filteredRemoteWatched = remoteWatched.filter(id => !localDel.watched[id]);
      const filteredRemoteContinue = remoteContinue.filter(item => {
        if (!item) return false;
        const delTs = localDel.continueWatching[item.id];
        return !(delTs && (item.updated || 0) <= delTs);
      });

      const keepFurthest = new Map();
      filteredLocal.continueWatching.concat(filteredRemoteContinue).forEach(item => {
        const prev = keepFurthest.get(item.id);
        if (!prev) { keepFurthest.set(item.id, { ...item }); return; }
        const winner = (item.position || 0) > (prev.position || 0) ? { ...item } : { ...prev };
        const other = (item.position || 0) > (prev.position || 0) ? prev : item;
        if (winner.duration === undefined && other.duration !== undefined) winner.duration = other.duration;
        if (winner.folderId === undefined && other.folderId !== undefined) winner.folderId = other.folderId;
        keepFurthest.set(item.id, winner);
      });

      return mergePersonalData(filteredLocal, {
        format: "drive-viewer-personal", version: 1,
        favorites: filteredRemoteFavs,
        watched: filteredRemoteWatched,
        continueWatching: Array.from(keepFurthest.values()),
        watchLater: filteredRemoteWatchLater,
        covers: [],
        hideCovers: !!(remote && remote.hideCovers) || filteredLocal.hideCovers
      });
    }

    function mergeRemoteDeleted(remote) {
      writeDeletedMap(mergeDeletedMaps(readDeletedMap(), remote && remote.deleted));
    }

    async function personalSyncRemoteFileId() {
      if (personalSyncFileId) return personalSyncFileId;
      const token = getAccessToken();
      const doFetch = typeof syncFetch === "function" ? syncFetch : fetch;
      const url = "https://www.googleapis.com/drive/v3/files?spaces=appDataFolder&q=" + encodeURIComponent("name='" + PERSONAL_SYNC_NAME + "' and trashed=false") + "&fields=files(id,modifiedTime)&orderBy=modifiedTime%20desc&pageSize=10";
      const res = await doFetch(url, { headers: { Authorization: "Bearer " + token } });
      if (!res.ok) throw new Error("syncListFailed:" + res.status);
      const data = await res.json();
      personalSyncFileId = (data.files && data.files[0] && data.files[0].id) || null;
      if (personalSyncFileId) lsSet("gdv_sync_file_id", personalSyncFileId);
      return personalSyncFileId;
    }

    async function createPersonalSyncFile(token) {
      const doFetch = typeof syncFetch === "function" ? syncFetch : fetch;
      const create = await doFetch("https://www.googleapis.com/drive/v3/files?spaces=appDataFolder", {
        method: "POST", headers: { Authorization: "Bearer " + token, "Content-Type": "application/json" },
        body: JSON.stringify({ name: PERSONAL_SYNC_NAME, mimeType: "application/json", parents: ["appDataFolder"] })
      });
      if (!create.ok) throw new Error("syncCreateFailed:" + create.status);
      const fileId = (await create.json()).id;
      personalSyncFileId = fileId; lsSet("gdv_sync_file_id", fileId);
      return fileId;
    }

    async function pushPersonalSync(force) {
      if (!personalSyncEnabled()) return;
      const doLock = typeof runWithSyncLock === "function" ? runWithSyncLock : (fn => fn());
      const doFetch = typeof syncFetch === "function" ? syncFetch : fetch;
      return doLock(async () => {
        if (!personalSyncEnabled()) return;
        let snapObj = personalSyncSnapshot();
        let fingerprint = personalSyncFingerprint(snapObj);
        if (!force && fingerprint === personalSyncLastPushed) return;
        personalSyncBusy = true;
        try {
          const token = getAccessToken();
          let fileId = await personalSyncRemoteFileId();
          let createdNow = false;
          if (!fileId) {
            fileId = await createPersonalSyncFile(token);
            createdNow = true;
          }
          if (!createdNow && fileId) {
            const remoteRes = await doFetch("https://www.googleapis.com/drive/v3/files/" + encodeURIComponent(fileId) + "?alt=media", { headers: { Authorization: "Bearer " + token } });
            if (remoteRes.status === 404) {
              personalSyncFileId = null; removeKey("gdv_sync_file_id");
              fileId = await personalSyncRemoteFileId();
              if (!fileId) { fileId = await createPersonalSyncFile(token); createdNow = true; }
            } else if (remoteRes.ok && typeof remoteRes.json === "function") {
              const remote = await remoteRes.json();
              if (remote && remote.format === "gdv-personal-sync") {
                const merged = mergePersonalSyncSnapshot(remote);
                if (typeof persistMergedPersonal === "function") persistMergedPersonal(merged);
                mergeRemoteDeleted(remote);
                snapObj = personalSyncSnapshot();
                fingerprint = personalSyncFingerprint(snapObj);
              }
            }
          }
          const payload = JSON.stringify(snapObj);
          let upload = await doFetch("https://www.googleapis.com/upload/drive/v3/files/" + encodeURIComponent(fileId) + "?uploadType=media", {
            method: "PATCH", headers: { Authorization: "Bearer " + token, "Content-Type": "application/json" }, body: payload
          });
          if (upload.status === 404) {
            personalSyncFileId = null; removeKey("gdv_sync_file_id");
            fileId = await createPersonalSyncFile(token);
            upload = await doFetch("https://www.googleapis.com/upload/drive/v3/files/" + encodeURIComponent(fileId) + "?uploadType=media", {
              method: "PATCH", headers: { Authorization: "Bearer " + token, "Content-Type": "application/json" }, body: payload
            });
          }
          if (!upload.ok) throw new Error("syncPushFailed:" + upload.status);
          personalSyncLastPushed = fingerprint; lsSet("gdv_sync_last_push", fingerprint);
          lsSet("gdv_sync_last", String(Date.now())); personalSyncLastError = "";
        } catch (err) { personalSyncLastError = (err && err.message) ? err.message : "push"; } finally { personalSyncBusy = false; renderPersonalSyncStatus(); }
      });
    }

    function schedulePersonalSyncPush() {
      if (!personalSyncEnabled()) return;
      if (personalSyncPushTimer) clearTimeout(personalSyncPushTimer);
      personalSyncPushTimer = setTimeout(function () { personalSyncPushTimer = null; pushPersonalSync(false).catch(function () {}); }, 4000);
    }

    async function pullPersonalSync() {
      if (!personalSyncEnabled()) return;
      const doLock = typeof runWithSyncLock === "function" ? runWithSyncLock : (fn => fn());
      const doFetch = typeof syncFetch === "function" ? syncFetch : fetch;
      return doLock(async () => {
        if (!personalSyncEnabled()) return;
        personalSyncBusy = true;
        try {
          const token = getAccessToken();
          let fileId = await personalSyncRemoteFileId();
          if (!fileId) return;
          let res = await doFetch("https://www.googleapis.com/drive/v3/files/" + encodeURIComponent(fileId) + "?alt=media", { headers: { Authorization: "Bearer " + token } });
          if (res.status === 404) {
            personalSyncFileId = null; removeKey("gdv_sync_file_id");
            fileId = await personalSyncRemoteFileId();
            if (!fileId) { personalSyncLastError = ""; return; }
            res = await doFetch("https://www.googleapis.com/drive/v3/files/" + encodeURIComponent(fileId) + "?alt=media", { headers: { Authorization: "Bearer " + token } });
          }
          if (!res.ok) throw new Error("syncPullFailed:" + res.status);
          const remote = await res.json();
          if (!remote || remote.format !== "gdv-personal-sync") return;
          const before = JSON.stringify(readPersonalData());
          const merged = mergePersonalSyncSnapshot(remote);
          applyPersonalData(merged);
          mergeRemoteDeleted(remote);
          renderPersonalLibrary();
          if (JSON.stringify(readPersonalData()) !== before) schedulePersonalSyncPush();
          lsSet("gdv_sync_last", String(Date.now())); personalSyncLastError = "";
        } catch (err) { personalSyncLastError = (err && err.message) ? err.message : "pull"; } finally { personalSyncBusy = false; renderPersonalSyncStatus(); }
      });
    }

    function renderPersonalSyncStatus() {
      const el = typeof document !== "undefined" && document.getElementById ? document.getElementById("gdvSyncStatus") : null;
      if (!el) return;
      if (!getAccessToken()) { el.textContent = "ซิงก์ข้ามเครื่อง: ลงชื่อเข้าใช้ Google ก่อน"; return; }
      const last = Number(lsGet("gdv_sync_last") || 0);
      if (personalSyncLastError) {
        el.textContent = /:401$/.test(personalSyncLastError)
          ? "ซิงก์ข้ามเครื่องไม่สำเร็จ (เซสชันหมดอายุ) — ลงชื่อเข้าใช้ใหม่แล้วลองอีกครั้ง"
          : "ซิงก์ข้ามเครื่องไม่สำเร็จ — กดซิงก์อีกครั้งเพื่อลองใหม่";
        return;
      }
      el.textContent = last ? "ซิงก์ข้ามเครื่องล่าสุด: " + new Date(last).toLocaleTimeString("th-TH", { hour: "2-digit", minute: "2-digit" })
        : "ซิงก์ข้ามเครื่อง: พร้อมใช้ — กดซิงก์เพื่ออัปโหลดครั้งแรก";
    }

    let personalSyncPullAt = 0;
    function schedulePersonalSyncPull() {
      if (!personalSyncEnabled()) return;
      if (Date.now() - personalSyncPullAt < 30000) return;
      personalSyncPullAt = Date.now();
      setTimeout(function () { pullPersonalSync().catch(function () {}); }, 1500);
    }

    function resetSyncState() {
      if (personalSyncPushTimer) { clearTimeout(personalSyncPushTimer); personalSyncPushTimer = null; }
      personalSyncFileId = null;
      personalSyncLastPushed = "";
      personalSyncLastError = "";
      personalSyncPullAt = 0;
      removeKey("gdv_sync_file_id");
      removeKey("gdv_sync_last_push");
      removeKey("gdv_sync_last");
      renderPersonalSyncStatus();
    }

    function applyPersonalData(input) {
      const data = validatePersonalData(input);
      const values = { gdv_favorites: data.favorites, gdv_watched: data.watched, gdv_continue: data.continueWatching, gdv_watch_later: data.watchLater, gdv_covers: data.covers, gdv_hide_covers: data.hideCovers };
      const previous = Object.keys(values).map(key => [key, localStorage.getItem(key)]);
      try {
        Object.entries(values).forEach(([key, value]) => localStorage.setItem(key, JSON.stringify(value)));
      } catch (error) {
        previous.forEach(([key, value]) => { try { if (value === null) localStorage.removeItem(key); else localStorage.setItem(key, value); } catch (_) {} });
        throw error;
      }
    }

    function updatePersonalData(change) {
      try {
        const data = readPersonalData();
        const beforeIds = {};
        SYNC_BUCKETS.forEach(bucket => {
          beforeIds[bucket] = new Set((data[bucket] || []).map(item => typeof item === "string" ? item : item.id));
        });
        change(data);
        applyPersonalData(data);
        SYNC_BUCKETS.forEach(bucket => {
          const afterIds = new Set((data[bucket] || []).map(item => typeof item === "string" ? item : item.id));
          beforeIds[bucket].forEach(id => { if (!afterIds.has(id)) recordPersonalDeletion(bucket, id); });
          afterIds.forEach(id => { if (!beforeIds[bucket].has(id)) clearPersonalDeletion(bucket, id); });
        });
        schedulePersonalSyncPush();
        return true;
      }
      catch (_) { alert("บันทึกไม่ได้ พื้นที่เก็บข้อมูลอาจเต็มหรือถูกปิดใช้งาน"); return false; }
    }

    function renderPersonalLibrary() {
      let section = document.getElementById("personalLibrary");
      const drawerMount = document.getElementById("myLibraryContent");
      if (!section) {
        section = document.createElement("section");
        section.id = "personalLibrary";
        section.className = "favorite-folders";
        if (drawerMount) drawerMount.appendChild(section);
        else document.getElementById("browserCard").before(section);
      } else if (drawerMount && section.parentElement !== drawerMount) {
        drawerMount.appendChild(section);
      }
      const settingsOpen = !!section.querySelector("details[open]");
      const data = readPersonalData();
      document.documentElement.classList.toggle("hide-folder-covers", data.hideCovers);
      section.innerHTML = '<h3>ดูภายหลัง</h3><p>เก็บรูปและวิดีโอไว้เปิดภายหลังในเบราว์เซอร์นี้</p><div class="later-items"></div><details><summary>สำรองข้อมูลและตั้งค่าปก</summary><div class="personal-tools"></div></details>';
      section.querySelector("details").open = settingsOpen;
      const items = section.querySelector(".later-items");
      if (!data.watchLater.length) {
        const emptyMsg = document.createElement("p");
        emptyMsg.className = "muted";
        emptyMsg.textContent = "กด + ดูภายหลัง บนรูปหรือวิดีโอเพื่อเพิ่มรายการ";
        items.appendChild(emptyMsg);
      } else {
        items.classList.add("resume-grid");
      }
      const mediaThumbs = getMediaThumbs();
      data.watchLater.forEach(item => {
        const row = document.createElement("div"); row.className = "favorite-folder resume-card";
        const open = document.createElement("button"); open.type = "button"; open.className = "resume-btn";
        const isVid = item.kind === "video";
        const icon = isVid ? "▶" : "🖼";
        const kindLabel = isVid ? "🎬 วิดีโอ" : "🖼 รูปภาพ";
        const safeName = (item.name || "").replace(/[<>&"]/g, s => ({ "<": "&lt;", ">": "&gt;", "&": "&amp;", '"': "&quot;" }[s]));

        const cachedThumb = (function () {
          if (mediaThumbs && mediaThumbs[item.id]) return mediaThumbs[item.id];
          try { return localStorage.getItem(thumbStorageKey(item.id)); } catch (_) { return null; }
        })();
        const thumbUrl = cachedThumb || ("https://drive.google.com/thumbnail?id=" + encodeURIComponent(item.id) + "&sz=w320");
        const safeThumbUrl = (/^(?:https?:\/\/|data:image\/)/i.test(String(thumbUrl || "").trim()) ? String(thumbUrl).trim() : "").replace(/[<>&"']/g, c => ({ "<": "&lt;", ">": "&gt;", "&": "&amp;", '"': "&quot;", "'": "&#39;" }[c]));
        const safeId = String(item.id || "").replace(/[^\w-]/g, "");

        open.innerHTML = `
            <div class="resume-thumb-box ${isVid ? "is-video" : "is-img"}${cachedThumb ? " has-thumb" : ""}" aria-hidden="true">
              <img class="resume-thumb-img${cachedThumb ? " loaded" : ""}" data-thumb-id="${safeId}" src="${safeThumbUrl}" alt="" referrerpolicy="no-referrer" />
              <span class="resume-play-glyph">${icon}</span>
            </div>
            <div class="resume-info">
              <span class="resume-title" title="${safeName}">${safeName}</span>
              <span class="resume-time-tag">${kindLabel}</span>
            </div>
          `;
        const thumbImg = open.querySelector ? open.querySelector(".resume-thumb-img") : null;
        if (thumbImg && thumbImg.addEventListener) {
          const markLoaded = () => {
            thumbImg.classList.add("loaded");
            if (thumbImg.parentElement) thumbImg.parentElement.classList.add("has-thumb");
          };
          thumbImg.addEventListener("load", markLoaded);
          thumbImg.addEventListener("error", () => {
            thumbImg.style.display = "none";
            if (thumbImg.parentElement) thumbImg.parentElement.classList.remove("has-thumb");
            if (window.tryLoadDriveThumbnail) window.tryLoadDriveThumbnail(safeId, thumbImg);
          });
          if (thumbImg.complete && thumbImg.naturalWidth > 0) markLoaded();
        }
        open.onclick = () => {
          if (window.closeMyLibraryDrawer) window.closeMyLibraryDrawer();
          handleFileClick(item.id, item.kind, item.name);
        };
        const remove = document.createElement("button"); remove.type = "button"; remove.className = "favorite-remove-btn"; remove.textContent = "×";
        remove.setAttribute("aria-label", "ลบ " + item.name + " จากดูภายหลัง");
        remove.onclick = (e) => {
          e.stopPropagation();
          if (updatePersonalData(state => { state.watchLater = state.watchLater.filter(x => x.id !== item.id); })) { renderPersonalLibrary(); attachPersonalButtons(); }
        };
        row.append(open, remove); items.appendChild(row);
      });
      if (window.updateMyLibraryBadge) window.updateMyLibraryBadge();
      const tools = section.querySelector(".personal-tools");
      const makeButton = (label, action) => { const b = document.createElement("button"); b.type = "button"; b.className = "btn-ghost"; b.textContent = label; b.onclick = action; tools.appendChild(b); return b; };
      makeButton("ส่งออกข้อมูลส่วนตัว", () => {
        saveVideoPos();
        const blob = new Blob([JSON.stringify(readPersonalData(), null, 2)], { type: "application/json" });
        const url = URL.createObjectURL(blob); const link = document.createElement("a");
        link.href = url; link.download = "drive-viewer-personal-" + new Date().toISOString().slice(0, 10) + ".json";
        document.body.appendChild(link); link.click(); link.remove(); setTimeout(() => URL.revokeObjectURL(url), 10000);
      });
      const file = document.createElement("input"); file.type = "file"; file.accept = ".json,application/json"; file.hidden = true; tools.appendChild(file);
      makeButton("นำเข้าข้อมูลส่วนตัว", () => file.click());
      const status = document.createElement("p"); status.setAttribute("role", "status"); tools.appendChild(status);
      let pending = null;
      const apply = makeButton("รวมข้อมูลจากไฟล์นี้", () => {
        if (!pending) return;
        try { applyPersonalData(mergePersonalData(readPersonalData(), pending)); location.reload(); }
        catch (_) { status.textContent = "นำเข้าไม่สำเร็จ ตรวจพื้นที่เก็บข้อมูลแล้วลองใหม่"; }
      });
      apply.hidden = true;
      let importRequest = 0;
      file.onchange = async () => {
        const request = ++importRequest;
        pending = null; apply.hidden = true;
        const selected = file.files[0]; if (!selected) return;
        try {
          if (selected.size > 2 * 1024 * 1024) throw new Error("ไฟล์ใหญ่เกิน 2 MB");
          const parsed = validatePersonalData(JSON.parse(await selected.text()));
          if (request !== importRequest) return;
          pending = parsed;
          status.textContent = "พร้อมรวม: โปรด " + pending.favorites.length + " · ดูแล้ว " + pending.watched.length + " · ดูต่อ " + pending.continueWatching.length + " · ดูภายหลัง " + pending.watchLater.length + " · ปก " + pending.covers.length + " (ค่าจากไฟล์ใช้แทนรายการที่ซ้ำ)";
          apply.hidden = false;
        } catch (error) { if (request === importRequest) status.textContent = "อ่านไฟล์ไม่ได้: " + error.message; }
        file.value = "";
      };
      const label = document.createElement("label");
      const hidden = document.createElement("input"); hidden.type = "checkbox"; hidden.checked = data.hideCovers;
      hidden.onchange = () => {
        if (updatePersonalData(state => { state.hideCovers = hidden.checked; })) { refreshFolderCovers(); renderPersonalLibrary(); }
        else hidden.checked = !hidden.checked;
      };
      label.append(hidden, " ซ่อนปกโฟลเดอร์ทั้งหมด"); tools.appendChild(label);
      makeButton("ใช้ปกอัตโนมัติสำหรับโฟลเดอร์ที่เปิดอยู่", () => {
        const displayedFolderId = getDisplayedFolderId();
        if (!displayedFolderId) { status.textContent = "เปิดโฟลเดอร์ก่อนเปลี่ยนปก"; return; }
        if (updatePersonalData(state => { state.covers = state.covers.filter(x => x.id !== displayedFolderId); })) { refreshFolderCovers(); attachPersonalButtons(); status.textContent = "เปลี่ยนเป็นปกอัตโนมัติแล้ว"; }
      });
      const syncStatus = document.createElement("p"); syncStatus.id = "gdvSyncStatus"; syncStatus.setAttribute("role", "status"); tools.appendChild(syncStatus);
      makeButton("ซิงก์ข้ามเครื่องเดี๋ยวนี้", () => { pullPersonalSync().then(() => pushPersonalSync(true)).catch(function () {}); });
      renderPersonalSyncStatus();
      const help = document.createElement("p"); help.textContent = "เลือกปกได้จากปุ่ม ใช้เป็นปกโฟลเดอร์ บนรูปภายในโฟลเดอร์ · ไฟล์สำรองไม่รวม API key หรือข้อมูลเข้าสู่ระบบ"; tools.appendChild(help);
    }

    return {
      validatePersonalData,
      readPersonalData,
      mergePersonalData,
      applyPersonalData,
      personalSyncSnapshot,
      mergePersonalSyncSnapshot,
      pushPersonalSync,
      pullPersonalSync,
      schedulePersonalSyncPush,
      schedulePersonalSyncPull,
      recordPersonalDeletion,
      clearPersonalDeletion,
      resetSyncState,
      renderPersonalSyncStatus,
      updatePersonalData,
      renderPersonalLibrary
    };
  }

  const exported = { createPersonalSync };
  if (typeof window !== "undefined") window.GDVPersonalSync = exported;
  if (typeof module !== "undefined" && module.exports) module.exports = exported;
})();
