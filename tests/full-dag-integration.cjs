// Full-DAG Integration Tests (no Proxy bridge, zero network, boots real index.html scripts).
// Covers confirmed audit findings F-01 through F-09 and F-12 end-to-end.
'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const http = require('node:http');
const path = require('node:path');
const vm = require('node:vm');

const ROOT = path.resolve(__dirname, '..');
const indexHtml = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
const { resolveSafePath, createDevServer } = require(path.join(ROOT, 'tools', 'dev_server.js'));

function extractLocalScripts(html) {
  const re = /<script\s+src="([^"]+)"/g;
  const out = [];
  let m;
  while ((m = re.exec(html)) !== null) {
    const src = m[1];
    if (!/^https?:\/\//i.test(src)) {
      const [file, query] = src.split('?');
      out.push({ file, query: query || '' });
    }
  }
  return out;
}

function makeStorage(backing) {
  const store = backing || new Map();
  return {
    _map: store,
    getItem(k) { return store.has(k) ? store.get(k) : null; },
    setItem(k, v) { store.set(String(k), String(v)); },
    removeItem(k) { store.delete(String(k)); },
    clear() { store.clear(); },
    key(i) { return Array.from(store.keys())[i] ?? null; },
    get length() { return store.size; }
  };
}

function makeEl(id, tag = 'div') {
  const listeners = {};
  const attrs = {};
  const classes = new Set();
  const children = [];
  const el = {
    id,
    tagName: tag.toUpperCase(),
    style: { setProperty(k, v) { this[k] = v; }, removeProperty(k) { delete this[k]; } },
    dataset: {},
    attrs,
    listeners,
    children,
    hidden: false,
    disabled: false,
    checked: false,
    open: false,
    textContent: '',
    value: '',
    src: '',
    href: '',
    currentTime: 0,
    duration: 0,
    videoWidth: 0,
    videoHeight: 0,
    paused: true,
    ended: false,
    readyState: 0,
    networkState: 0,
    clientWidth: 800,
    clientHeight: 600,
    offsetParent: {},
    focusedCount: 0,
    classList: {
      add(...cs) { cs.forEach(c => classes.add(c)); },
      remove(...cs) { cs.forEach(c => classes.delete(c)); },
      toggle(c, f) { const on = f === undefined ? !classes.has(c) : !!f; if (on) classes.add(c); else classes.delete(c); return on; },
      contains(c) { return classes.has(c); }
    },
    setAttribute(k, v) { attrs[k] = String(v); },
    getAttribute(k) { return k in attrs ? attrs[k] : null; },
    removeAttribute(k) { delete attrs[k]; },
    addEventListener(type, fn) { (listeners[type] = listeners[type] || []).push(fn); },
    removeEventListener(type, fn) { if (listeners[type]) listeners[type] = listeners[type].filter(f => f !== fn); },
    dispatchEvent(ev) { (listeners[ev.type] || []).forEach(fn => fn(ev)); return true; },
    click() {
      if (typeof el.onclick === 'function') el.onclick({ stopPropagation() {}, preventDefault() {}, target: el });
      (listeners.click || []).forEach(fn => fn({ stopPropagation() {}, preventDefault() {}, target: el }));
    },
    appendChild(ch) { if (ch && typeof ch === 'object') { ch.parentElement = el; ch.parentNode = el; children.push(ch); } return ch; },
    append(...nodes) { nodes.forEach(n => el.appendChild(n)); },
    prepend(ch) { if (ch && typeof ch === 'object') { ch.parentElement = el; ch.parentNode = el; children.unshift(ch); } return ch; },
    before() {},
    after() {},
    remove() {},
    replaceWith() {},
    insertAdjacentHTML() {},
    insertAdjacentElement() {},
    contains(node) { return node === el || children.includes(node); },
    hasChildNodes() { return children.length > 0; },
    cloneNode() { return makeEl(id, tag); },
    querySelector(sel) {
      if (sel === 'details[open]') return null;
      if (sel === '.video-box') return makeEl('videoBox');
      if (sel.startsWith('[data-rail-section="')) {
        const m = sel.match(/"([^"]+)"/);
        return makeEl('rail_' + m[1], 'button');
      }
      return makeEl('q_' + sel);
    },
    querySelectorAll() { return []; },
    closest(sel) {
      if (sel === '.mt-btn' && el._isMtBtn) return el;
      if (sel === '.rail-btn' && el._isRailBtn) return el;
      return null;
    },
    focus() { el.focusedCount++; },
    blur() {},
    select() {},
    scrollIntoView() {},
    getBoundingClientRect() { return { width: 800, height: 600, top: 0, left: 0 }; },
    pause() { el.paused = true; },
    load() {},
    play() { el.paused = false; return Promise.resolve(); },
    canPlayType() { return 'probably'; }
  };
  let _innerHTML = '';
  Object.defineProperty(el, 'innerHTML', {
    get() { return _innerHTML; },
    set(v) {
      _innerHTML = String(v);
      if (v === '') children.length = 0;
    }
  });
  return el;
}

function bootRealApp({ lsBacking, ssBacking, fetchImpl, hash = '' } = {}) {
  const ls = makeStorage(lsBacking);
  const ss = makeStorage(ssBacking);
  const els = {};
  const swListeners = {};
  const docListeners = {};
  const winListeners = {};
  const swPosted = [];
  const cacheDeletes = [];
  const fetchCalls = [];
  const createdBlobs = [];
  const timers = [];
  const scripts = extractLocalScripts(indexHtml);
  const playerScript = scripts.find(s => s.file === 'video-player.js');
  const swVerMatch = fs.readFileSync(path.join(ROOT, playerScript.file), 'utf8').match(/SW_SCRIPT_REV = '([^']+)'/);
  const swScriptUrl = 'https://example.test/drive-stream-sw.js?v=' + (swVerMatch ? swVerMatch[1] : 'test');

  const getEl = (id) => {
    if (!els[id]) els[id] = makeEl(id);
    return els[id];
  };
  getEl('pageShell').setAttribute('data-active-view', 'home');
  getEl('videoCacheLimit').value = '2';
  getEl('vidFrame').parentElement = makeEl('ratio');
  getEl('tabsSearchBtn')._isMtBtn = true;

  const controller = {
    scriptURL: swScriptUrl,
    postMessage(msg, ports) {
      swPosted.push({ msg, hasPort: !!(ports && ports.length) });
      if (ports && ports[0]) {
        if (msg.type === 'drive-stream-head-stats') {
          ports[0].postMessage({ type: 'drive-stream-head-stats-result', requestId: msg.requestId, supported: true, bytes: 2048, count: 1 });
        } else if (msg.type === 'drive-stream-heads-clear') {
          ports[0].postMessage({ type: 'drive-stream-heads-clear-result', requestId: msg.requestId, cleared: true });
        }
      }
    }
  };

  const cacheStores = new Map();
  const mockCaches = {
    async open(name) {
      if (!cacheStores.has(name)) cacheStores.set(name, new Map());
      const st = cacheStores.get(name);
      return {
        async match(k) { return st.get(String(k)); },
        async put(k, v) { st.set(String(k), v); },
        async delete(k) { return st.delete(String(k)); },
        async keys() { return Array.from(st.keys()).map(u => ({ url: u })); }
      };
    },
    async delete(name) {
      cacheDeletes.push(name);
      return cacheStores.delete(name);
    }
  };

  const mockFetch = async (url, opts) => {
    fetchCalls.push({ url: String(url), method: (opts && opts.method) || 'GET', body: opts && opts.body });
    if (fetchImpl) return fetchImpl(String(url), opts);
    return { ok: false, status: 404, headers: { get() { return null; } }, json: async () => ({}) };
  };

  const mockXhr = function () {
    this.open = (method, url) => { this._url = url; this._method = method; };
    this.setRequestHeader = () => {};
    this.send = () => {
      fetchCalls.push({ url: String(this._url), method: 'XHR:' + this._method });
      this.status = 200;
      this.response = new Blob(['%PDF-1.4 fake'], { type: 'application/pdf' });
      if (this.onload) this.onload();
    };
  };

  const loc = {
    href: 'https://example.test/index.html' + hash,
    origin: 'https://example.test',
    pathname: '/index.html',
    search: '',
    hash,
    protocol: 'https:',
    host: 'example.test',
    hostname: 'example.test',
    assign() {},
    replace() {},
    reload() {}
  };

  function FakeImage() {}

  const ctx = {
    console,
    URL: Object.assign(URL, {
      createObjectURL(b) { const u = 'blob:synthetic-' + (createdBlobs.length + 1); createdBlobs.push({ u, b }); return u; },
      revokeObjectURL() {}
    }),
    URLSearchParams, Blob, Response, Request, Headers, AbortController, MessageChannel, Image: FakeImage,
    Promise, Date, Math, JSON, Number, String, Boolean, Object, Array, Set, Map, Error, TypeError, SyntaxError, ReferenceError, TextEncoder, btoa, atob,
    Intl, isNaN, isFinite, parseInt, parseFloat, encodeURIComponent, decodeURIComponent,
    XMLHttpRequest: mockXhr,
    Event: function (type) { this.type = type; },
    CustomEvent: function (type, init) { this.type = type; this.detail = init && init.detail; },
    setTimeout(fn, ms) { const id = timers.length + 1; timers.push({ id, fn, ms, cleared: false }); return id; },
    clearTimeout(id) { const t = timers.find(x => x.id === id); if (t) t.cleared = true; },
    setInterval() { return 0; },
    clearInterval() {},
    localStorage: ls,
    sessionStorage: ss,
    caches: mockCaches,
    isSecureContext: true,
    navigator: {
      serviceWorker: {
        addEventListener(type, fn) { (swListeners[type] = swListeners[type] || []).push(fn); },
        removeEventListener() {},
        getRegistrations: async () => [],
        get controller() { return controller; }
      },
      onLine: true,
      clipboard: { writeText: async () => {} },
      userAgent: 'FullDagTest/1.0'
    },
    location: loc,
    history: {
      state: null,
      pushState(s, _, u) { this.state = s; if (typeof u === 'string' && u.startsWith('#')) loc.hash = u; },
      replaceState(s, _, u) { this.state = s; if (typeof u === 'string' && u.startsWith('#')) loc.hash = u; },
      back() {}
    },
    document: {
      title: '',
      scripts: [],
      head: makeEl('head', 'head'),
      body: makeEl('body', 'body'),
      documentElement: makeEl('html', 'html'),
      getElementById: getEl,
      querySelector() { return null; },
      querySelectorAll() { return []; },
      createElement(tag) { return makeEl('dyn_' + tag, tag); },
      addEventListener(type, fn) { (docListeners[type] = docListeners[type] || []).push(fn); },
      removeEventListener() {},
      exitFullscreen: () => Promise.resolve(),
      fullscreenElement: null
    },
    addEventListener(type, fn) { (winListeners[type] = winListeners[type] || []).push(fn); },
    removeEventListener() {},
    matchMedia() { return { matches: false, addEventListener() {}, removeEventListener() {} }; },
    fetch: mockFetch,
    requestAnimationFrame(cb) { cb(0); return 0; },
    cancelAnimationFrame() {},
    scrollTo() {},
    alert() {},
    confirm() { return false; },
    prompt() { return null; },
    open() { return null; },
    google: { accounts: { oauth2: { initTokenClient() { return { requestAccessToken() {} }; }, revoke() {} } } }
  };
  ctx.window = ctx;
  ctx.self = ctx;
  ctx.globalThis = ctx;
  vm.createContext(ctx);

  for (const s of scripts) {
    const code = fs.readFileSync(path.join(ROOT, s.file), 'utf8');
    vm.runInContext(code, ctx, { filename: s.file });
  }
  return { ctx, els, ls, ss, swListeners, docListeners, winListeners, swPosted, cacheDeletes, fetchCalls, timers, swScriptUrl };
}

test('F-01: sign-out closes video/lightbox, deletes media + head caches, and wipes account sync/tag/thumb keys', async () => {
  const lsBacking = new Map([
    ['gdv_sync_file_id', 'sync-1'],
    ['gdv_sync_last_push', '{}'],
    ['gdv_sync_last', '12345'],
    ['gdv_tags_fileid', 'tags-1'],
    ['gdv_thumb_abc', 'https://example.test/t.jpg'],
    ['gdv_auth_remember', 'cid']
  ]);
  const env = bootRealApp({ lsBacking });
  env.ctx.window.GDVExplorerApi.accessToken = 'fake-token';
  env.ctx.window.GDVExplorerApi.tokenExpiry = Date.now() + 3600000;
  env.ctx.window.GDVExplorerApi.userProfile = { email: 'user@example.test', name: 'User' };
  env.ctx.window.GDVExplorerApi.mediaThumbs.abc = 'https://example.test/t.jpg';
  env.els.videoModal.classList.add('show');
  env.els.lightbox.classList.add('show');

  env.els.authBtn.click();
  await new Promise(r => setImmediate(r));

  assert.equal(env.ctx.window.GDVExplorerApi.accessToken, null);
  assert.equal(env.els.videoModal.classList.contains('show'), false, 'videoModal must close on sign-out');
  assert.equal(env.els.lightbox.classList.contains('show'), false, 'lightbox must close on sign-out');
  assert.ok(env.cacheDeletes.includes('gdv-media-v1'), 'gdv-media-v1 must be deleted');
  assert.ok(env.cacheDeletes.includes('gdv-completed-videos-v1'), 'gdv-completed-videos-v1 must be deleted');
  assert.ok(env.swPosted.some(p => p.msg.type === 'drive-stream-heads-clear'), 'SW head cache clear requested');
  for (const k of ['gdv_sync_file_id', 'gdv_sync_last_push', 'gdv_sync_last', 'gdv_tags_fileid', 'gdv_thumb_abc', 'gdv_auth_remember']) {
    assert.equal(env.ls._map.has(k), false, k + ' must be cleared on sign-out');
  }
  assert.equal(env.els.toast.textContent, 'ออกจากระบบแล้ว');
});

test('F-02: GDVVideoApi exposes videoCacheLimit, playlist, headCacheStats, headCacheClear, and Image', async () => {
  const env = bootRealApp();
  const api = env.ctx.window.GDVVideoApi;
  const vid = env.ctx.window.GDVVideo;

  assert.equal(typeof api.videoCacheLimit, 'function');
  assert.equal(typeof api.playlist, 'function');
  assert.equal(typeof api.headCacheStats, 'function');
  assert.equal(typeof api.headCacheClear, 'function');
  assert.equal(typeof api.Image, 'function');

  env.ctx.window.GDVExplorerApi.accessToken = 'fake-access-token';
  env.ctx.window.GDVExplorerApi.tokenExpiry = Date.now() + 3600000;
  env.ctx.window.GDVExplorerApi.userProfile = { email: 'audit@example.test', name: 'Audit' };
  env.els.videoModal.classList.add('show');
  vid.vidCurrentId = 'vid-123';

  let reply = null;
  for (const fn of env.swListeners.message || []) {
    fn({
      source: { scriptURL: env.swScriptUrl },
      data: { type: 'drive-stream-token', id: 'vid-123' },
      ports: [{ postMessage(m) { reply = m; } }]
    });
  }
  assert.equal(reply.heads, true, 'SW token reply enables head cache when budget > 0');
  env.ls.setItem('gdv_video_cache_gb', '0');
  for (const fn of env.swListeners.message || []) {
    fn({
      source: { scriptURL: env.swScriptUrl },
      data: { type: 'drive-stream-token', id: 'vid-123' },
      ports: [{ postMessage(m) { reply = m; } }]
    });
  }
  assert.equal(reply.heads, false, 'SW token reply disables head cache when budget is 0');
  env.ls.setItem('gdv_video_cache_gb', '2');

  const stats = await vid.headCache.stats();
  assert.equal(stats.supported, true);
  assert.equal(stats.bytes, 2048);
  assert.equal(stats.count, 1);
  const cleared = await vid.headCache.clear();
  assert.equal(cleared, true);

  env.ctx.window.GDVLightboxApi.media.mediaList = () => [
    { id: 'vid-123', name: 'Clip 1' },
    { id: 'vid-456', name: 'Clip 2' },
    { id: 'vid-789', name: 'Clip 3' }
  ];
  vid.internals.setVideoStatus('playing');
  assert.equal(env.els.vidCount.hidden, false);
  assert.equal(env.els.vidCount.textContent, '1 / 3');

  env.swPosted.length = 0;
  (env.els.vidPlayer.listeners.ended || []).forEach(fn => fn());
  assert.equal(env.swPosted.filter(p => p.msg.type === 'drive-stream-prefetch').length, 1);
});

test('F-03: orientationchange with open videoModal runs without ReferenceError', () => {
  const env = bootRealApp();
  env.els.videoModal.classList.add('show');
  assert.doesNotThrow(() => {
    (env.winListeners.orientationchange || []).forEach(fn => fn());
  });
});

test('F-04: #mbUp pops navStack and #tabsSearchBtn switches from browser view to collections', () => {
  const env = bootRealApp();
  env.ctx.window.GDVExplorerApi.navStack = [
    { id: 'rootFolder', name: 'Root' },
    { id: 'childFolder', name: 'Child' }
  ];
  assert.equal((env.els.mbUp.listeners.click || []).length, 1, '#mbUp must have click listener');
  env.els.mbUp.click();
  assert.equal(env.ctx.window.GDVExplorerApi.navStack.length, 1);
  assert.equal(env.ctx.window.GDVExplorerApi.navStack[0].id, 'rootFolder');

  env.ctx.window.GDVSetActiveView('browser', false);
  (env.els.mobileTabs.listeners.click || []).forEach(fn => fn({ target: env.els.tabsSearchBtn }));
  assert.equal(env.els.pageShell.getAttribute('data-active-view'), 'collections');
  assert.ok(env.els.collSearch.focusedCount >= 1);
});

test('F-05: fallbackPdfToDrive opens Drive /preview under default API key auth with zero alt=media calls', async () => {
  const env = bootRealApp();
  env.fetchCalls.length = 0;
  env.ctx.window.GDVLightboxApi.media.fallbackPdfToDrive('pdf-file-99', 'test.pdf');
  await new Promise(r => setImmediate(r));
  assert.equal(env.fetchCalls.length, 0);
  assert.equal(env.els.vidFrame.src, 'https://drive.google.com/file/d/pdf-file-99/preview');
});

test('F-06: watched and saveVideoPos trigger personal sync push', () => {
  const env = bootRealApp();
  env.ctx.window.GDVExplorerApi.accessToken = 'tok-sync';
  const beforeTimers = env.timers.length;
  env.ctx.window.GDVVideo.watched.toggle('clip-A');
  assert.ok(env.timers.length > beforeTimers, 'toggleWatchedVideo schedules sync push');

  const midTimers = env.timers.length;
  env.ctx.window.GDVVideo.vidCurrentId = 'clip-B';
  env.els.vidPlayer.style.display = 'block';
  env.els.vidPlayer.currentTime = 120;
  env.els.vidPlayer.duration = 3600;
  env.els.vidPlayer.ended = false;
  env.ctx.window.GDVVideo.internals.saveVideoPos();
  assert.ok(env.timers.length > midTimers, 'saveVideoPos schedules sync push');
});

test('F-07: GDVCollectionTag reads vidCurrentId, dead chunk rebuilds chips, and __SHARED_DRIVE__ hash round-trips', async () => {
  const env = bootRealApp();
  env.ctx.window.GDVVideo.vidCurrentId = '1M1PXC0lh8UnMy5K09aeIHL2EbyrcC6fl';
  const active = env.ctx.window.GDVCollectionTag.resolveActive();
  assert.ok(active && active.id, 'GDVCollectionTag resolves open video via vidCurrentId');

  const explorer = env.ctx.window.GDVExplorerApi.explorer;
  explorer.pushHash('__SHARED_DRIVE__:0ABCdef123456');
  assert.equal(explorer.currentHashId(), '__SHARED_DRIVE__:0ABCdef123456');

  // Verify dead chunk merge triggers chip rebuild via #collShowDead toggle
  const beforeCount = env.els.collChips.children.length;
  assert.ok(beforeCount > 0, 'initial chips rendered before dead merge');
  const deadItem = { id: 'dead-unique-1', title: 'Dead Item', date: '31.12.99', url: '', dead: true };
  env.ctx.window.XBEP_COLLECTION_DEAD = [deadItem];
  env.els.collShowDead.checked = true;
  (env.els.collShowDead.listeners.change || []).forEach(fn => fn());
  await new Promise(r => setImmediate(r));
  assert.equal(env.els.collChips.children.length, beforeCount + 1, 'merging dead items adds new date chip');
  assert.ok(env.els.collChips.children.some(ch => ch.dataset && ch.dataset.date === '31.12.99'), 'dead-only date chip 31.12.99 rendered');

  // Initial hash opens synchronously via GDVExplorerOpenInitialHash
  const hashEnv = bootRealApp({ hash: '#/f/__SHARED_DRIVE__:0ABCdef123456' });
  assert.equal(hashEnv.ctx.window.GDVExplorerApi.navStack.length, 1);
  assert.equal(hashEnv.ctx.window.GDVExplorerApi.navStack[0].id, '__SHARED_DRIVE__:0ABCdef123456');
});

test('F-08: saveVideoPos persists real duration/folderId, cwHero shows real % or hides %, and Turbo labels match 8/4', async () => {
  const env = bootRealApp();
  env.ctx.window.GDVExplorerApi.navStack = [{ id: 'realFolder99', name: 'Event' }];
  env.ctx.window.GDVVideo.vidCurrentId = 'clip-long';
  env.els.vidPlayer.style.display = 'block';
  env.els.vidPlayer.currentTime = 120;
  env.els.vidPlayer.duration = 3600;
  env.els.vidPlayer.ended = false;
  env.els.vidTitle.textContent = 'Long Clip';
  env.ctx.window.GDVVideo.internals.saveVideoPos();

  const saved = JSON.parse(env.ls.getItem('gdv_continue'));
  assert.equal(saved[0].duration, 3600);
  assert.equal(saved[0].folderId, 'realFolder99');

  function collectText(el) {
    if (!el) return '';
    return String(el.textContent || '') + ' ' + String(el.innerHTML || '') + ' ' + (el.children || []).map(collectText).join(' ');
  }

  env.ctx.window.GDVVideo.refreshLibrary();
  const heroText = collectText(env.els.cwHero);
  assert.ok(heroText.includes('ความคืบหน้า 3%'), '120/3600 must render 3%, got ' + heroText);

  // Unknown duration must not invent a synthetic percentage
  env.ls.setItem('gdv_continue', JSON.stringify([{ id: 'clip-nodur', name: 'No Dur', position: 120, updated: 1 }]));
  env.ctx.window.GDVVideo.refreshLibrary();
  const noDurText = collectText(env.els.cwHero);
  assert.equal(noDurText.includes('%'), false, 'missing duration must not show synthetic %');

  // Turbo UI text matches 8/4 pipes
  env.ctx.window.GDVVideo.toggleTurbo(); // default true -> false
  assert.match(env.els.vidTurboBlob.textContent, /4 ท่อ/);
  env.ctx.window.GDVVideo.toggleTurbo(); // false -> true
  assert.match(env.els.vidTurboBlob.textContent, /8 ท่อ/);
  assert.match(env.els.toast.textContent, /8 ท่อ/);
  assert.match(indexHtml, /⚡ สปีดสูงสุด \(8 ท่อ\)/);

  // Worker fallback concurrency respects Turbo off (4 pipes, not hardcoded 8)
  const observedLimits = [];
  const blobRunner = env.ctx.window.GDVVideo.internals.createVideoBlobRunner({
    vidCurrentId: 'turbo-worker-test',
    mediaSession: 1,
    videoModal: { classList: { contains: () => true } },
    vidPlayer: makeEl('wp'),
    vidFrame: makeEl('wf'),
    document: { getElementById: () => null },
    AbortController,
    Blob,
    URL: { createObjectURL: () => 'blob:ok', revokeObjectURL() {} },
    authParams: () => ({ mode: 'none' }),
    fileMetaOf: () => ({ size: 40 * 1048576 }),
    isDownloadTurboEnabled: () => false,
    updateTurboUI() {},
    cancelVideoBlobTransfer() {},
    cancelVideoAttempt() {},
    applyVideoAspect() {},
    setVideoStatus() {},
    renderVideoBlobProgress() {},
    showStreamFailure() {},
    revokeCurrentVideo() {},
    tryVideoSrc() {},
    openVideoTempWriter: async () => null,
    readVideoBlobRanges: async (_u, _h, _s, _sig, _p, _w, opts) => {
      observedLimits.push(opts && opts.limit);
      throw new Error('stop');
    },
    fetch: async () => { throw new Error('stop'); }
  });
  blobRunner('turbo-worker-test');
  await new Promise(r => setImmediate(r));
  assert.deepEqual(observedLimits, [4], 'workerSource must use 4 concurrent pipes when Turbo is disabled');
});

test('F-09: tools/dev_server.js serves valid MIME types and blocks path traversal', async () => {
  assert.equal(resolveSafePath(ROOT, '/../README.md').forbidden, true);
  assert.equal(resolveSafePath(ROOT, '/%E0%A4%A'), null);
  for (const blocked of [
    '/.git/config',
    '/.env',
    '/.env.local',
    '/gemini-chatbot/.env',
    '/index.html.bak',
    '/scripts/config.local.json',
    '/foo/../.git/HEAD',
    '/..\\README.md',
    '/reports/drive_alive_report.json',
  ]) {
    assert.equal(resolveSafePath(ROOT, blocked).forbidden, true, 'expected forbidden: ' + blocked);
  }

  const startBat = fs.readFileSync(path.join(ROOT, 'start.bat'), 'utf8');
  const devServerPos = startBat.indexOf('dev_server.js');
  const httpServerPos = startBat.indexOf('http.server');
  assert.ok(devServerPos > 0 && httpServerPos > devServerPos, 'start.bat must prefer dev_server.js over python http.server');
  for (const line of startBat.split(/\r?\n/).filter(l => /http\.server/i.test(l))) {
    assert.match(line, /--bind\s+127\.0\.0\.1/, 'start.bat http.server must bind 127.0.0.1: ' + line);
  }

  const server = createDevServer(ROOT);
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address();
  const get = p => new Promise((resolve, reject) => {
    http.get({ host: '127.0.0.1', port, path: p }, res => {
      res.resume();
      res.on('end', () => resolve({ status: res.statusCode, type: res.headers['content-type'] }));
    }).on('error', reject);
  });
  try {
    const html = await get('/index.html');
    assert.equal(html.status, 200);
    assert.match(html.type, /^text\/html/);
    const js = await get('/app-core.js?v=1');
    assert.equal(js.status, 200);
    assert.match(js.type, /javascript/);
    const css = await get('/styles.css');
    assert.equal(css.status, 200);
    assert.match(css.type, /^text\/css/);
    const trav = await get('/../README.md');
    assert.equal(trav.status, 403);
    const gitCfg = await get('/.git/config');
    assert.equal(gitCfg.status, 403);
    const envFile = await get('/gemini-chatbot/.env');
    assert.equal(envFile.status, 403);
  } finally {
    await new Promise(resolve => server.close(resolve));
  }
});

test('F-12: renderApiError escapes mirror hrefs and drops non-http(s) URLs', () => {
  const env = bootRealApp();
  env.ctx.window.GDVExplorerApi.XBEP_COLLECTION = [
    {
      id: 'esc-folder',
      mega_url: 'https://mega.nz/file/abc" onclick="alert(1)',
      mega_dead: false,
      od_url: 'javascript:alert(1)',
      mf_url: 'https://www.mediafire.com/file/xyz&a=1'
    }
  ];
  env.ctx.window.GDVExplorerApi.explorer.renderApiError({ status: 404, message: 'Not found' }, 'esc-folder');
  const html = env.els.filesWrap.innerHTML;
  assert.equal(html.includes('onclick="alert(1)"'), false, 'attribute quote must be escaped');
  assert.equal(html.includes('javascript:alert(1)'), false, 'javascript: URL must be dropped');
  assert.ok(html.includes('&quot; onclick=&quot;alert(1)'), 'escaped quote preserved safely');
  assert.ok(html.includes('xyz&amp;a=1'), 'ampersand escaped in href');
});

test('F-13: origCacheKey/thumbStorageKey isolate accounts and switchGoogleAccount clears local caches (GIS + PKCE)', async () => {
  const lsBacking = new Map([
    ['gdv_sync_file_id', 'sync-old'],
    ['gdv_sync_last_push', '{}'],
    ['gdv_sync_last', '99'],
    ['gdv_tags_fileid', 'tags-old'],
    ['gdv_thumb_pub1', 'https://example.test/pub.jpg'],
    ['gdv_thumb_acct_alice%40example.test_f1', 'https://example.test/alice.jpg']
  ]);
  const env = bootRealApp({ lsBacking });
  const expApi = env.ctx.window.GDVExplorerApi;
  const lbApi = env.ctx.window.GDVLightboxApi;
  const cid = expApi.clientId;

  // Signed-out keys stay public and backwards-compatible.
  assert.equal(expApi.thumbStorageKey('f1'), 'gdv_thumb_f1');
  assert.equal(lbApi.origCacheKey('f1'), '/gdv/orig/public/f1@');

  // Signed-in without profile uses auth namespace.
  expApi.accessToken = 'tok-a';
  expApi.tokenExpiry = Date.now() + 3600000;
  expApi.userProfile = null;
  assert.equal(expApi.thumbStorageKey('f1'), 'gdv_thumb_auth_f1');
  assert.equal(lbApi.origCacheKey('f1'), '/gdv/orig/auth/f1@');

  // Signed-in Account A vs Account B produce distinct keys.
  expApi.userProfile = { email: 'Alice@Example.test', name: 'Alice' };
  assert.equal(expApi.thumbStorageKey('f1'), 'gdv_thumb_acct_alice%40example.test_f1');
  assert.equal(lbApi.origCacheKey('f1'), '/gdv/orig/acct/alice%40example.test/f1@');

  expApi.userProfile = { email: 'bob@example.test', name: 'Bob' };
  assert.equal(expApi.thumbStorageKey('f1'), 'gdv_thumb_acct_bob%40example.test_f1');
  assert.equal(lbApi.origCacheKey('f1'), '/gdv/orig/acct/bob%40example.test/f1@');

  // GIS fallback switch path clears all caches, thumbs, sync IDs, sessionStorage, and closes modals.
  expApi.userProfile = { email: 'alice@example.test', name: 'Alice' };
  expApi.mediaThumbs.f1 = 'https://example.test/alice.jpg';
  env.ss.setItem('gdv_token_' + cid, 'tok-a');
  env.ss.setItem('gdv_token_exp_' + cid, String(Date.now() + 3600000));
  env.ss.setItem('gdv_profile_' + cid, JSON.stringify({ email: 'alice@example.test' }));
  env.els.videoModal.classList.add('show');
  env.els.lightbox.classList.add('show');

  let gisPrompt = null;
  expApi.tokenClient = { requestAccessToken(opts) { gisPrompt = opts && opts.prompt; } };
  expApi.tokenResolver = null;
  // Disable Worker PKCE readiness check so GIS fallback runs deterministically.
  env.ctx.fetch = async () => ({ ok: false, status: 503, json: async () => ({}) });
  const switchPromise = expApi.explorer.switchGoogleAccount();
  await new Promise(r => setTimeout(r, 20));
  expApi.explorer.finishTokenRequest(null);
  await switchPromise;

  assert.equal(gisPrompt, 'select_account', 'GIS fallback prompts select_account');
  assert.equal(expApi.accessToken, null, 'GIS switch clears previous accessToken');
  assert.equal(env.els.videoModal.classList.contains('show'), false, 'GIS switch closes videoModal');
  assert.equal(env.els.lightbox.classList.contains('show'), false, 'GIS switch closes lightbox');
  assert.ok(env.cacheDeletes.includes('gdv-media-v1'), 'GIS switch deletes gdv-media-v1');
  assert.ok(env.cacheDeletes.includes('gdv-completed-videos-v1'), 'GIS switch deletes completed video cache');
  assert.ok(env.swPosted.some(p => p.msg.type === 'drive-stream-heads-clear'), 'GIS switch clears SW head cache');
  for (const k of ['gdv_sync_file_id', 'gdv_sync_last_push', 'gdv_sync_last', 'gdv_tags_fileid', 'gdv_thumb_pub1', 'gdv_thumb_acct_alice%40example.test_f1']) {
    assert.equal(env.ls._map.has(k), false, k + ' must be cleared on GIS account switch');
  }
  assert.equal(Object.keys(expApi.mediaThumbs).length, 0, 'mediaThumbs cleared on GIS account switch');
  assert.equal(env.ss.getItem('gdv_token_' + cid), null, 'sessionStorage token cleared on GIS account switch');
  assert.equal(env.ss.getItem('gdv_profile_' + cid), null, 'sessionStorage profile cleared on GIS account switch');

  // Worker PKCE switch path also clears account caches right before redirect.
  const pkceEnv = bootRealApp({
    lsBacking: new Map([
      ['gdv_sync_file_id', 'sync-pkce'],
      ['gdv_tags_fileid', 'tags-pkce'],
      ['gdv_thumb_acct_alice%40example.test_p1', 'https://example.test/p1.jpg']
    ]),
    fetchImpl: async (url) => {
      if (String(url).includes('/auth/status')) {
        return { ok: true, status: 200, json: async () => ({ configured: true }) };
      }
      return { ok: true, status: 200, json: async () => ({ ok: true }) };
    }
  });
  const pExp = pkceEnv.ctx.window.GDVExplorerApi;
  const pCid = pExp.clientId;
  pExp.accessToken = 'tok-pkce';
  pExp.tokenExpiry = Date.now() + 3600000;
  pExp.userProfile = { email: 'alice@example.test', name: 'Alice' };
  pExp.mediaThumbs.p1 = 'https://example.test/p1.jpg';
  pkceEnv.ss.setItem('gdv_token_' + pCid, 'tok-pkce');
  pkceEnv.els.lightbox.classList.add('show');
  let assignedUrl = '';
  pkceEnv.ctx.location.assign = (url) => { assignedUrl = url; };
  pkceEnv.ctx.crypto = require('node:crypto').webcrypto;
  pExp.explorer.switchGoogleAccount();
  await new Promise(r => setTimeout(r, 30));

  assert.ok(assignedUrl.startsWith('https://accounts.google.com/o/oauth2/v2/auth'), 'PKCE switch redirects to Google auth');
  assert.equal(pExp.accessToken, null, 'PKCE switch clears previous accessToken');
  assert.equal(pkceEnv.els.lightbox.classList.contains('show'), false, 'PKCE switch closes lightbox');
  assert.ok(pkceEnv.cacheDeletes.includes('gdv-media-v1'), 'PKCE switch deletes gdv-media-v1');
  for (const k of ['gdv_sync_file_id', 'gdv_tags_fileid', 'gdv_thumb_acct_alice%40example.test_p1']) {
    assert.equal(pkceEnv.ls._map.has(k), false, k + ' must be cleared on PKCE account switch');
  }
  assert.equal(pkceEnv.ss.getItem('gdv_token_' + pCid), null, 'sessionStorage token cleared on PKCE account switch');
});
