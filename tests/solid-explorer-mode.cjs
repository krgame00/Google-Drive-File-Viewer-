const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const rootDir = path.join(__dirname, '..');
const { loadDriveExplorerApi } = require('./helpers/load-drive-explorer-api.cjs');
const { createVideoLibrary } = require('../video-library.js');

const mediaModulePath = require.resolve(path.join(rootDir, 'media-lightbox.js'));
const appCoreSrc = fs.readFileSync(path.join(rootDir, 'app-core.js'), 'utf8');

function parseFileCardHtml(chunkHtml) {
  const cards = [];
  const parts = String(chunkHtml || '').split('<div class="file-card"');
  for (let i = 1; i < parts.length; i++) {
    const seg = parts[i];
    const gt = seg.indexOf('>');
    if (gt < 0) continue;
    const attrsStr = seg.slice(0, gt);
    const inner = seg.slice(gt + 1);
    const getAttr = (name) => {
      const am = new RegExp(name + '="([^"]*)"').exec(attrsStr);
      return am ? am[1]
        .replace(/&quot;/g, '"')
        .replace(/&#39;/g, "'")
        .replace(/&lt;/g, '<')
        .replace(/&gt;/g, '>')
        .replace(/&amp;/g, '&') : '';
    };
    const metaContent = makeMiniEl('div', 'file-meta-content');
    const dlMatch = /data-dl-id="([^"]*)"[^>]*data-dl-kind="([^"]*)"/.exec(inner);
    const dlBtn = makeMiniEl('button', 'dl-btn');
    dlBtn.dataset.dlId = dlMatch ? dlMatch[1] : getAttr('data-id');
    dlBtn.dataset.dlKind = dlMatch ? dlMatch[2] : getAttr('data-kind');
    const card = makeMiniEl('div', 'file-card');
    card.dataset.id = getAttr('data-id');
    card.dataset.kind = getAttr('data-kind');
    card.dataset.type = getAttr('data-type');
    card.dataset.mime = getAttr('data-mime');
    card.dataset.name = getAttr('data-name');
    card.dataset.size = getAttr('data-size');
    card.dataset.date = getAttr('data-date');
    card._metaContent = metaContent;
    card._dlBtn = dlBtn;
    card._innerHtml = inner;
    card.children.push(metaContent, dlBtn);
    cards.push(card);
  }
  return cards;
}

function makeMiniEl(tag, className = '', id = '') {
  const classes = new Set(className ? className.split(/\s+/).filter(Boolean) : []);
  const listeners = {};
  const attrs = {};
  const el = {
    tagName: String(tag || 'div').toUpperCase(),
    id,
    get className() { return Array.from(classes).join(' '); },
    set className(v) {
      classes.clear();
      String(v || '').split(/\s+/).filter(Boolean).forEach(c => classes.add(c));
    },
    type: '',
    value: '',
    disabled: false,
    hidden: false,
    textContent: '',
    title: '',
    style: {},
    dataset: {},
    attrs,
    listeners,
    children: [],
    offsetParent: {},
    isConnected: true,
    _innerHTML: '',
    get innerHTML() { return this._innerHTML; },
    set innerHTML(v) {
      this._innerHTML = String(v);
      if (v === '') this.children = [];
    },
    classList: {
      add(c) { classes.add(c); },
      remove(c) { classes.delete(c); },
      contains(c) { return classes.has(c); },
      toggle(c, force) {
        const next = force === undefined ? !classes.has(c) : !!force;
        if (next) classes.add(c); else classes.delete(c);
        return next;
      }
    },
    setAttribute(k, v) { attrs[k] = String(v); },
    getAttribute(k) { return attrs[k] ?? null; },
    removeAttribute(k) { delete attrs[k]; },
    addEventListener(type, fn) { (listeners[type] = listeners[type] || []).push(fn); },
    removeEventListener(type, fn) {
      if (listeners[type]) listeners[type] = listeners[type].filter(x => x !== fn);
    },
    dispatchEvent(ev) {
      const list = listeners[ev && ev.type] || [];
      list.forEach(fn => fn(ev));
      return true;
    },
    click() {
      if (this.disabled) return;
      if (typeof this.onclick === 'function') this.onclick({ stopPropagation() {}, preventDefault() {} });
      (listeners.click || []).forEach(fn => fn({ stopPropagation() {}, preventDefault() {} }));
    },
    focus() {},
    scrollIntoView() {},
    remove() {
      this.isConnected = false;
      this._removed = true;
      if (this._parent && Array.isArray(this._parent.children)) {
        this._parent.children = this._parent.children.filter(c => c !== this);
      }
    },
    appendChild(child) {
      if (child._parent && Array.isArray(child._parent.children)) {
        child._parent.children = child._parent.children.filter(c => c !== child);
      }
      child._parent = this;
      this.children.push(child);
      return child;
    },
    append(...nodes) { nodes.forEach(n => this.appendChild(n)); },
    insertAdjacentHTML(_pos, html) {
      this._innerHTML += html;
      const parsed = parseFileCardHtml(html);
      parsed.forEach(c => { c._parent = this; this.children.push(c); });
    },
    querySelector(sel) {
      if (sel === '.file-meta-content') return this._metaContent || null;
      if (sel === '.thumb-img') return null;
      if (sel === '.watched-toggle') {
        const list = this.querySelectorAll(sel);
        return list[0] || null;
      }
      return null;
    },
    querySelectorAll(sel) {
      const walk = (node, out = []) => {
        for (const ch of (node.children || [])) {
          if (ch._removed) continue;
          out.push(ch);
          walk(ch, out);
        }
        return out;
      };
      const all = walk(this);
      if (sel === '.file-card') return all.filter(n => n.classList.contains('file-card'));
      if (sel === '.file-card:not([data-bound])') return all.filter(n => n.classList.contains('file-card') && !n.dataset.bound);
      if (sel === '.dl-btn:not([data-bound])') return all.filter(n => n.classList.contains('dl-btn') && !n.dataset.bound);
      if (sel === '.file-card[data-kind="video"]') return all.filter(n => n.classList.contains('file-card') && n.dataset.kind === 'video');
      if (sel === '.file-card[data-kind="video"], .file-card[data-kind="image"]') {
        return all.filter(n => n.classList.contains('file-card') && (n.dataset.kind === 'video' || n.dataset.kind === 'image'));
      }
      if (sel === '.personal-file-actions') return all.filter(n => n.classList.contains('personal-file-actions'));
      if (sel === '.watched-toggle') return all.filter(n => n.classList.contains('watched-toggle'));
      if (sel === '.drive-shortcut-btn') return all.filter(n => n.classList.contains('drive-shortcut-btn'));
      if (sel === '.filter-chip') return all.filter(n => n.classList.contains('filter-chip'));
      if (sel === '.crumb') return all.filter(n => n.classList.contains('crumb'));
      if (sel === '[data-folder-cover]') return [];
      return [];
    }
  };
  return el;
}

function createExplorerHarness(opts = {}) {
  const ls = new Map(Object.entries(opts.ls || {}));
  const els = {};
  const getEl = (id) => els[id] || null;

  const filesWrap = makeMiniEl('div', '', 'filesWrap');
  const breadcrumb = makeMiniEl('div', '', 'breadcrumb');
  const browserCard = makeMiniEl('div', '', 'browserCard');
  const collectionsCard = makeMiniEl('div', '', 'collectionsCard');
  const driveLink = makeMiniEl('input', '', 'driveLink');
  const authBtn = makeMiniEl('button', '', 'authBtn');
  const mbSearch = makeMiniEl('button', '', 'mbSearch');
  const driveShortcuts = makeMiniEl('div', 'drive-shortcuts', 'driveShortcuts');
  const shortcutBtns = ['__MY_DRIVE__', '__SHARED_WITH_ME__', '__RECENT__', '__STARRED__'].map(root => {
    const b = makeMiniEl('button', 'drive-shortcut-btn');
    b.dataset.driveRoot = root;
    driveShortcuts.appendChild(b);
    return b;
  });

  Object.assign(els, {
    filesWrap, breadcrumb, browserCard, collectionsCard, driveLink, authBtn, mbSearch, driveShortcuts
  });

  // Wire filesWrap.innerHTML to populate interactive sub-elements rendered by renderFiles / renderLoading / renderNeedOAuthForDrive
  let renderGridCount = 0;
  const origInnerHtmlDesc = Object.getOwnPropertyDescriptor(filesWrap, 'innerHTML');
  Object.defineProperty(filesWrap, 'innerHTML', {
    get() { return origInnerHtmlDesc.get.call(this); },
    set(val) {
      origInnerHtmlDesc.set.call(this, val);
      delete els.filesGrid;
      delete els.loadMoreWrap;
      delete els.loadMoreBtn;
      delete els.loadMoreHint;
      delete els.fileSearch;
      delete els.searchClear;
      delete els.filesCount;
      delete els.sortBtn;
      delete els.sortLabel;
      delete els.viewGrid;
      delete els.viewList;
      delete els.densityBtn;
      delete els.densityLabel;
      delete els.filterChips;
      delete els.loadingProgressCount;
      delete els.virtualSignInBtn;
      delete els.folderZipInfo;
      if (val.includes('id="loadingProgressCount"')) {
        els.loadingProgressCount = makeMiniEl('span', '', 'loadingProgressCount');
      }
      if (val.includes('id="virtualSignInBtn"')) {
        els.virtualSignInBtn = makeMiniEl('button', '', 'virtualSignInBtn');
      }
      if (val.includes('id="folderZipInfo"')) {
        els.folderZipInfo = makeMiniEl('button', '', 'folderZipInfo');
      }
      if (val.includes('id="filesGrid"')) {
        const grid = makeMiniEl('div', 'files-grid', 'filesGrid');
        const origInsert = grid.insertAdjacentHTML.bind(grid);
        grid.insertAdjacentHTML = function (pos, chunkHtml) {
          renderGridCount++;
          return origInsert(pos, chunkHtml);
        };
        const origGridSet = Object.getOwnPropertyDescriptor(grid, 'innerHTML').set;
        const origGridGet = Object.getOwnPropertyDescriptor(grid, 'innerHTML').get;
        Object.defineProperty(grid, 'innerHTML', {
          get() { return origGridGet.call(this); },
          set(v) { origGridSet.call(this, v); }
        });
        filesWrap.appendChild(grid);
        els.filesGrid = grid;
        els.loadMoreWrap = makeMiniEl('div', 'load-more-wrap', 'loadMoreWrap');
        els.loadMoreBtn = makeMiniEl('button', 'load-more-btn', 'loadMoreBtn');
        els.loadMoreHint = makeMiniEl('div', 'load-more-hint', 'loadMoreHint');
        els.fileSearch = makeMiniEl('input', '', 'fileSearch');
        els.searchClear = makeMiniEl('button', '', 'searchClear');
        els.filesCount = makeMiniEl('span', '', 'filesCount');
        els.sortBtn = makeMiniEl('button', '', 'sortBtn');
        els.sortLabel = makeMiniEl('span', '', 'sortLabel');
        els.viewGrid = makeMiniEl('button', '', 'viewGrid');
        els.viewList = makeMiniEl('button', '', 'viewList');
        els.densityBtn = makeMiniEl('button', '', 'densityBtn');
        els.densityLabel = makeMiniEl('span', '', 'densityLabel');
        els.filterChips = makeMiniEl('div', 'filter-chips', 'filterChips');
        const chipRe = /data-filter="([^"]+)"/g;
        let cm;
        while ((cm = chipRe.exec(val)) !== null) {
          const chip = makeMiniEl('button', 'filter-chip');
          chip.dataset.filter = cm[1];
          els.filterChips.appendChild(chip);
        }
      }
    }
  });

  const observers = [];
  class MockIntersectionObserver {
    constructor(cb) {
      this.cb = cb;
      this.observed = new Set();
      this.disconnected = false;
      observers.push(this);
    }
    observe(target) { this.observed.add(target); }
    unobserve(target) { this.observed.delete(target); }
    disconnect() { this.disconnected = true; this.observed.clear(); }
    trigger(target, isIntersecting = true) {
      if (this.disconnected) return;
      this.cb([{ target, isIntersecting }]);
    }
  }

  const historyCalls = [];
  const loc = {
    pathname: '/index.html',
    search: '',
    hash: opts.initialHash || ''
  };
  const hist = {
    state: null,
    pushState(state, _title, url) {
      this.state = state;
      if (typeof url === 'string' && url.startsWith('#')) loc.hash = url;
      else loc.hash = '';
      historyCalls.push({ op: 'push', state, url });
    },
    replaceState(state, _title, url) {
      this.state = state;
      if (typeof url === 'string' && url.includes('#')) loc.hash = url.slice(url.indexOf('#'));
      else loc.hash = '';
      historyCalls.push({ op: 'replace', state, url });
    },
    back() {}
  };

  const doc = {
    body: { classList: makeMiniEl('body').classList },
    getElementById: getEl,
    createElement: (tag) => makeMiniEl(tag),
    querySelector: () => null,
    querySelectorAll: () => []
  };

  const localStorageStub = {
    getItem(k) { return ls.has(k) ? ls.get(k) : null; },
    setItem(k, v) { ls.set(k, String(v)); },
    removeItem(k) { ls.delete(k); }
  };

  const escapeHtml = s => String(s == null ? '' : s)
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;').replace(/'/g, '&#39;');

  const fileTypeOf = f => {
    if (f.mimeType === 'application/vnd.google-apps.folder') return 'folder';
    if (f.mimeType && f.mimeType.startsWith('image/')) return 'image';
    if (f.mimeType && f.mimeType.startsWith('video/')) return 'video';
    if (f.mimeType && f.mimeType.startsWith('audio/')) return 'audio';
    if (f.mimeType === 'application/pdf' || /\.pdf$/i.test(f.name || '')) return 'pdf';
    return 'doc';
  };

  const bridge = {
    explorer: null,
    accessToken: opts.accessToken ?? null,
    apiKey: opts.apiKey ?? '',
    clientId: opts.clientId ?? 'test-client-id',
    tokenExpiry: opts.accessToken ? Date.now() + 3600000 : 0,
    tokenClient: null,
    tokenResolver: null,
    userProfile: null,
    authRestoreAttempted: false,
    authGestureHooked: false,
    navStack: [],
    driveLink,
    displayedFolderId: null,
    folderPositions: new Map(),
    folderRequest: 0,
    folderAbort: null,
    currentFolderId: null,
    allFiles: [],
    visibleFiles: null,
    mediaThumbs: {},
    folderCoverQueue: [],
    folderCoverActive: 0,
    pdfInLightbox: false,
    vidCurrentId: null,
    breadcrumb,
    filesWrap,
    mobileBar: null,
    mbSearch,
    folderCoverCache: new Map(),
    folderCoverObserved: new Set(),
    folderCoverObserver: null,
    lsGet: k => (ls.has(k) ? ls.get(k) : null),
    lsSet: (k, v) => { ls.set(k, String(v)); },
    escapeHtml,
    escapeAttr: escapeHtml,
    formatSize: n => `${n} B`,
    formatDateTh: () => '1 ม.ค.',
    fileTypeOf,
    fileExt: name => (String(name || '').includes('.') ? String(name).split('.').pop() : ''),
    fileIconKind: () => 'file',
    genericIconSvg: () => '<svg></svg>',
    showToast() {},
    squirtFile: () => false,
    readPersonalData: () => ({ covers: [], watchLater: [], hideCovers: false }),
    attachPersonalButtons: opts.attachPersonalButtons || (() => {}),
    attachWatchedButtons: opts.attachWatchedButtons || (() => {}),
    openLightbox() {},
    openDocument() {},
    openVideo() {},
    stepPdfPage() {},
    mediaList: () => [],
    navigateMedia() {},
    ensureFolderName() {},
    renderNeedAuth() { filesWrap.innerHTML = '<div class="need-auth">need auth</div>'; },
    document: doc,
    location: loc,
    history: hist,
    localStorage: localStorageStub,
    IntersectionObserver: MockIntersectionObserver,
    requestAnimationFrame: cb => cb(),
    fetch: opts.fetch || (async () => ({ ok: true, json: async () => ({ files: [] }) })),
    window: { scrollTo() {}, open() {}, dispatchEvent() {} }
  };

  const explorer = loadDriveExplorerApi(bridge);
  return {
    explorer,
    bridge,
    els,
    ls,
    loc,
    hist,
    historyCalls,
    observers,
    shortcutBtns,
    doc,
    localStorageStub,
    getRenderGridCount: () => renderGridCount,
    resetRenderGridCount: () => { renderGridCount = 0; }
  };
}

function loadMediaLightboxWithBridge(bridge) {
  const prevWin = global.window;
  const prevDoc = global.document;
  try {
    global.window = bridge.window || { GDVLightboxApi: bridge };
    global.window.GDVLightboxApi = bridge;
    if (bridge.document) global.document = bridge.document;
    delete require.cache[mediaModulePath];
    return require(mediaModulePath);
  } finally {
    if (prevWin === undefined) delete global.window;
    else global.window = prevWin;
    if (prevDoc === undefined) delete global.document;
    else global.document = prevDoc;
  }
}

test('[Critical #1] Real authParams() bearer mode works for all 5 virtual roots and blocks key-only/none modes', async () => {
  const fetchedUrls = [];
  const h = createExplorerHarness({
    accessToken: null,
    apiKey: 'public-api-key',
    fetch: async (url) => {
      fetchedUrls.push(url);
      return { ok: true, json: async () => ({ files: [{ id: 'f1', name: 'A.mp4', mimeType: 'video/mp4' }] }) };
    }
  });

  // Key-only mode MUST prompt OAuth and hit 0 API endpoints for every virtual root
  assert.deepEqual(h.explorer.authParams(), { mode: 'key' });
  for (const vid of ['__MY_DRIVE__', '__SHARED_WITH_ME__', '__RECENT__', '__STARRED__', '__SEARCH__:naruto']) {
    h.bridge.navStack = [{ id: vid, name: vid }];
    await h.explorer.listFolder(vid, vid);
    assert.ok(h.els.filesWrap.innerHTML.includes('id="virtualSignInBtn"'), `${vid} must render OAuth prompt in key-only mode`);
  }
  assert.equal(fetchedUrls.length, 0, 'key-only mode must never call Drive API for virtual roots');

  // Real OAuth sign-in: authParams() returns mode: "bearer" (NOT "oauth")
  h.bridge.accessToken = 'real-oauth-bearer-token';
  const auth = h.explorer.authParams();
  assert.equal(auth.mode, 'bearer');
  assert.equal(auth.headers.Authorization, 'Bearer real-oauth-bearer-token');

  h.bridge.navStack = [{ id: '__MY_DRIVE__', name: 'My Drive' }];
  await h.explorer.listFolder('__MY_DRIVE__', 'My Drive');
  assert.ok(fetchedUrls[0].includes(encodeURIComponent("'root' in parents and trashed=false")));
  assert.ok(fetchedUrls[0].includes('supportsAllDrives=true&includeItemsFromAllDrives=true'));

  h.bridge.navStack = [{ id: '__SHARED_WITH_ME__', name: 'แชร์กับฉัน' }];
  await h.explorer.listFolder('__SHARED_WITH_ME__', 'แชร์กับฉัน');
  assert.ok(fetchedUrls[1].includes(encodeURIComponent('sharedWithMe=true and trashed=false')));

  h.bridge.navStack = [{ id: '__RECENT__', name: 'ไฟล์ล่าสุด' }];
  await h.explorer.listFolder('__RECENT__', 'ไฟล์ล่าสุด');
  assert.ok(fetchedUrls[2].includes('pageSize=200'));
  assert.ok(fetchedUrls[2].includes(encodeURIComponent('viewedByMeTime desc,modifiedTime desc')));
  assert.ok(fetchedUrls[2].includes('viewedByMeTime'));

  h.bridge.navStack = [{ id: '__STARRED__', name: 'ติดดาว' }];
  await h.explorer.listFolder('__STARRED__', 'ติดดาว');
  assert.ok(fetchedUrls[3].includes(encodeURIComponent('starred=true and trashed=false')));

  h.bridge.navStack = [{ id: '__SEARCH__:clip\'s\\test', name: 'ค้นหา' }];
  await h.explorer.listFolder('__SEARCH__:clip\'s\\test', 'ค้นหา');
  assert.ok(fetchedUrls[4].includes(encodeURIComponent("name contains 'clip\\'s\\\\test' and trashed=false")));
  assert.ok(fetchedUrls[4].includes('pageSize=500'));
});

test('Multi-page pagination passes pageToken, updates progress counter, caps maxItems, and rejects empty search', async () => {
  const urls = [];
  let page = 0;
  const h = createExplorerHarness({
    accessToken: 'tok',
    fetch: async (url) => {
      urls.push(url);
      page++;
      if (url.includes('pageSize=200')) {
        // __RECENT__ capped at 200 even when nextPageToken is present
        return {
          ok: true,
          json: async () => ({
            files: Array.from({ length: 200 }, (_, i) => ({ id: 'r' + i, name: `R${i}.mp4`, mimeType: 'video/mp4' })),
            nextPageToken: 'should-not-fetch'
          })
        };
      }
      if (page === 1) {
        return {
          ok: true,
          json: async () => ({
            files: Array.from({ length: 1000 }, (_, i) => ({ id: 'a' + i, name: `A${i}.jpg`, mimeType: 'image/jpeg' })),
            nextPageToken: 'p2'
          })
        };
      }
      return {
        ok: true,
        json: async () => ({
          files: Array.from({ length: 350 }, (_, i) => ({ id: 'b' + i, name: `B${i}.jpg`, mimeType: 'image/jpeg' }))
        })
      };
    }
  });

  // Empty search must NEVER fire Drive API request
  h.bridge.navStack = [{ id: '__SEARCH__:   ', name: 'ค้นหา' }];
  await h.explorer.listFolder('__SEARCH__:   ', 'ค้นหา');
  assert.equal(urls.length, 0, 'empty search must not issue Drive API fetch');

  // 2-page normal folder pagination
  h.bridge.navStack = [{ id: 'folder123', name: 'Big Folder' }];
  await h.explorer.listFolder('folder123', 'Big Folder');
  assert.equal(urls.length, 2);
  assert.ok(urls[1].includes('pageToken=p2'), 'page 2 URL must include pageToken=p2');
  assert.equal(h.bridge.allFiles.length, 1350);

  // __RECENT__ stops after 200 items even if nextPageToken remains
  const beforeRecent = urls.length;
  h.bridge.navStack = [{ id: '__RECENT__', name: 'ไฟล์ล่าสุด' }];
  await h.explorer.listFolder('__RECENT__', 'ไฟล์ล่าสุด');
  assert.equal(urls.length, beforeRecent + 1, '__RECENT__ must stop at maxItems=200 without fetching page 2');
  assert.equal(h.bridge.allFiles.length, 200);
});

test('[Critical #2] Chunked attachWatchedButtons and attachPersonalButtons are idempotent without duplicating buttons or leaking observers', () => {
  const prevIO = global.IntersectionObserver;
  const createdObservers = [];
  class TrackingIO {
    constructor(cb) {
      this.cb = cb;
      this.observed = [];
      this.disconnected = false;
      createdObservers.push(this);
    }
    observe(t) { this.observed.push(t); }
    unobserve() {}
    disconnect() { this.disconnected = true; }
  }
  global.IntersectionObserver = TrackingIO;

  try {
    const fw = makeMiniEl('div', '', 'filesWrap');
    const doc = {
      getElementById: (id) => (id === 'filesWrap' ? fw : null),
      createElement: (tag) => makeMiniEl(tag)
    };
    const ls = new Map();
    const lib = createVideoLibrary({
      document: doc,
      filesWrap: fw,
      lsGet: k => ls.get(k) || null,
      lsSet: (k, v) => ls.set(k, String(v)),
      lsRemove: k => ls.delete(k)
    }, { warmVideoStream: () => {} });

    const makeCard = (id, kind) => {
      const c = makeMiniEl('div', 'file-card');
      c.dataset.id = id;
      c.dataset.kind = kind;
      c.dataset.name = `${id}.mp4`;
      const meta = makeMiniEl('div', 'file-meta-content');
      c._metaContent = meta;
      c.appendChild(meta);
      return c;
    };

    // Chunk 1: 3 videos + 1 image
    const v1 = makeCard('v1', 'video');
    const v2 = makeCard('v2', 'video');
    const v3 = makeCard('v3', 'video');
    const img1 = makeCard('img1', 'image');
    fw.append(v1, v2, v3, img1);

    lib.attachWatchedButtons();
    assert.equal(v1._metaContent.children.filter(n => n.className === 'watched-toggle').length, 1);
    assert.equal(v1.listeners.touchstart.length, 1);
    assert.equal(createdObservers.length, 1);

    // Chunk 2 appended: 2 more videos
    const v4 = makeCard('v4', 'video');
    const v5 = makeCard('v5', 'video');
    fw.append(v4, v5);

    lib.attachWatchedButtons();
    assert.equal(v1._metaContent.children.filter(n => n.className === 'watched-toggle').length, 1, 'chunk 1 video must NOT receive duplicate watched button');
    assert.equal(v1.listeners.touchstart.length, 1, 'chunk 1 video must NOT receive duplicate warm listeners');
    assert.equal(v4._metaContent.children.filter(n => n.className === 'watched-toggle').length, 1, 'chunk 2 video receives watched button');
    assert.equal(createdObservers.length, 1, 'chunk 2 reuses existing observer instead of leaking a second one');

    // Incremental attachPersonalButtons on media-lightbox.js
    let removedCount = 0;
    const personalBridge = {
      filesWrap: fw,
      navStack: [{ id: 'realFolder123', name: 'Real Folder' }],
      document: doc,
      window: {},
      mediaThumbs: {},
      readPersonalData: () => ({ watchLater: [], covers: [] }),
      updatePersonalData: () => true,
      renderPersonalLibrary() {},
      refreshFolderCovers() {}
    };
    const mediaApi = loadMediaLightboxWithBridge(personalBridge);
    mediaApi.attachPersonalButtons(true);
    const v1ActionsFirst = v1._metaContent.children.find(n => n.className === 'personal-file-actions');
    assert.ok(v1ActionsFirst, 'chunk 1 gets personal actions');
    const origRemove = v1ActionsFirst.remove.bind(v1ActionsFirst);
    v1ActionsFirst.remove = () => { removedCount++; origRemove(); };

    // Chunk 3 appended: 1 image
    const img2 = makeCard('img2', 'image');
    fw.appendChild(img2);
    mediaApi.attachPersonalButtons(true);
    assert.equal(removedCount, 0, 'incremental attachPersonalButtons(true) must NOT tear down previous chunks');
    assert.equal(v1._metaContent.children.filter(n => n.className === 'personal-file-actions').length, 1);
    assert.equal(img2._metaContent.children.filter(n => n.className === 'personal-file-actions').length, 1);
    // Real folder image gets "ใช้เป็นปกโฟลเดอร์" button (2 buttons total: watchLater + cover)
    assert.equal(img2._metaContent.children.find(n => n.className === 'personal-file-actions').children.length, 2);

    // Virtual root: attachPersonalButtons MUST omit "ใช้เป็นปกโฟลเดอร์" (only 1 button: watchLater)
    personalBridge.navStack = [{ id: '__RECENT__', name: 'ไฟล์ล่าสุด' }];
    mediaApi.attachPersonalButtons(false);
    const img2VirtualActions = img2._metaContent.children.filter(n => !n._removed && n.className === 'personal-file-actions')[0];
    assert.equal(img2VirtualActions.children.length, 1, 'virtual root must NOT expose set-folder-cover button');
    assert.match(img2VirtualActions.children[0].textContent, /ดูภายหลัง/);
  } finally {
    global.IntersectionObserver = prevIO;
  }
});

test('[Critical #3] #/f/__SEARCH__: hash encoding/decoding preserves special chars & Thai across drive-explorer and app-core boot', () => {
  const h = createExplorerHarness({ accessToken: 'tok' });
  const rawQuery = 'อนิเมะ #1 100% clip\'s';
  const virtualId = '__SEARCH__:' + rawQuery;

  h.explorer.pushHash(virtualId);
  assert.ok(h.loc.hash.startsWith('#/f/__SEARCH__:'));
  assert.ok(!h.loc.hash.includes('#1'), 'raw # in query must be percent-encoded in hash');
  assert.equal(h.explorer.currentHashId(), virtualId, 'pushHash -> currentHashId round-trips special chars & Thai');

  // Externally percent-encoded colon (#/f/__SEARCH__%3A...) must also decode cleanly
  h.loc.hash = '#/f/__SEARCH__%3A' + encodeURIComponent(rawQuery);
  assert.equal(h.explorer.currentHashId(), virtualId);

  // Empty search hash returns null
  h.loc.hash = '#/f/__SEARCH__:';
  assert.equal(h.explorer.currentHashId(), null);
  h.loc.hash = '#/f/__SEARCH__:%20%20';
  assert.equal(h.explorer.currentHashId(), null);

  // goUp() returning to a __SEARCH__: root encodes the hash properly
  h.bridge.navStack = [{ id: virtualId, name: 'ค้นหา' }, { id: 'sub1', name: 'Sub' }];
  h.explorer.goUp();
  assert.equal(h.explorer.currentHashId(), virtualId, 'goUp() preserves encoded __SEARCH__: hash');

  // Real app-core.js initial boot with #/f/__SEARCH__:<encoded> must NOT truncate to "__SEARCH__"
  const pushed = [];
  const applied = [];
  const scheduled = [];
  const makeStubEl = (id) => {
    const e = makeMiniEl('div', '', id);
    e.closest = () => null;
    e.prepend = () => {};
    e.after = () => {};
    e.before = () => {};
    e.replaceWith = () => {};
    e.contains = () => false;
    e.hasChildNodes = () => false;
    e.cloneNode = () => makeStubEl(id);
    e.blur = () => {};
    e.open = false;
    e.querySelector = (sel) => makeStubEl(String(sel));
    e.getBoundingClientRect = () => ({ width: 0, height: 0, top: 0, left: 0 });
    return e;
  };
  const stubEls = {};
  const ctx = {
    console, URL, URLSearchParams, Blob, AbortController, Promise, Date, Math, JSON, Number, String, Boolean, Object, Array, Error, TypeError,
    isNaN, parseInt, parseFloat, encodeURIComponent, decodeURIComponent,
    setTimeout(cb, ms) { scheduled.push({ cb, ms }); return scheduled.length; },
    clearTimeout() {},
    setInterval() { return 0; },
    clearInterval() {},
    localStorage: { getItem() { return null; }, setItem() {}, removeItem() {}, clear() {}, key() { return null; }, get length() { return 0; } },
    sessionStorage: { getItem() { return null; }, setItem() {}, removeItem() {}, clear() {}, key() { return null; }, get length() { return 0; } },
    navigator: { serviceWorker: { addEventListener() {}, getRegistrations: async () => [], get controller() { return null; } }, onLine: true, clipboard: { writeText: async () => {} } },
    location: {
      href: 'https://example.test/index.html#/f/__SEARCH__:' + encodeURIComponent(rawQuery),
      origin: 'https://example.test',
      pathname: '/index.html',
      search: '',
      hash: '#/f/__SEARCH__:' + encodeURIComponent(rawQuery),
      protocol: 'https:',
      host: 'example.test',
      hostname: 'example.test',
      assign() {},
      replace() {}
    },
    history: {
      pushState(st, _t, url) { pushed.push({ st, url }); },
      replaceState() {},
      back() {}
    },
    document: {
      title: '',
      body: makeStubEl('body'),
      documentElement: makeStubEl('html'),
      getElementById(id) { return stubEls[id] || (stubEls[id] = makeStubEl(id)); },
      querySelector() { return null; },
      querySelectorAll() { return []; },
      createElement: makeStubEl,
      addEventListener() {},
      removeEventListener() {},
      exitFullscreen() { return Promise.resolve(); },
      fullscreenElement: null,
      createEvent() { return { initEvent() {} }; }
    },
    window: null,
    addEventListener() {},
    removeEventListener() {},
    matchMedia() { return { matches: false, addEventListener() {}, removeEventListener() {} }; },
    fetch() { return Promise.resolve({ ok: false, status: 0, headers: { get() { return null; } }, json: async () => ({}) }); },
    requestAnimationFrame(cb) { cb(Date.now()); return 0; },
    cancelAnimationFrame() {},
    getSelection() { return { removeAllRanges() {}, addRange() {} }; },
    CustomEvent: function (type, init) { this.type = type; this.detail = init && init.detail; },
    google: { accounts: { oauth2: { initTokenClient() { return { requestAccessToken() {} }; } }, id: { initialize() {}, renderButton() {} } } },
    gapi: {},
    alert() {}, confirm() { return false; }, prompt() { return null; }, open() { return null; }
  };
  ctx.window = ctx;
  ctx.self = ctx;
  ctx.globalThis = ctx;
  vm.createContext(ctx);
  for (const dep of ['app-state.js', 'personal-sync.js', 'library-drawer.js']) {
    vm.runInContext(fs.readFileSync(path.join(rootDir, dep), 'utf8'), ctx, { filename: dep });
  }
  vm.runInContext(appCoreSrc, ctx, { filename: 'app-core.js' });
  ctx.window.GDVExplorerApi.explorer = {
    applyHash(id) { applied.push(id); },
    currentHashId() { return virtualId; }
  };
  assert.equal(typeof ctx.window.GDVExplorerOpenInitialHash, 'function', 'app-core publishes GDVExplorerOpenInitialHash');
  ctx.window.GDVExplorerOpenInitialHash(ctx.window.GDVExplorerApi.explorer.currentHashId());
  assert.deepEqual(applied, [virtualId], 'app-core initial boot preserves full __SEARCH__:<query> without truncating at colon');
  assert.equal(pushed[0].url, '#/f/__SEARCH__:' + encodeURIComponent(rawQuery));
});

test('[Important #4] renderNeedOAuthForDrive retries virtual folder after sign-in and uses #authBtn fallback', async () => {
  const driveFetches = [];
  const h = createExplorerHarness({
    accessToken: null,
    apiKey: 'key-only',
    fetch: async (url) => {
      if (String(url).includes('/drive/v3/files')) driveFetches.push(url);
      return { ok: true, json: async () => ({ files: [{ id: 'm1', name: 'Doc.pdf', mimeType: 'application/pdf' }] }) };
    }
  });

  // Wire fake tokenClient so ensureToken(false) resolves when Google callback fires
  h.bridge.tokenClient = {
    requestAccessToken() {
      // Simulate user finishing sign-in
      h.explorer.finishTokenRequest({ access_token: 'fresh-bearer-tok', expires_in: 3600 });
    }
  };
  h.bridge.userInfo = makeMiniEl('div');
  h.bridge.authBtnText = makeMiniEl('span');

  h.bridge.navStack = [{ id: '__MY_DRIVE__', name: 'My Drive' }];
  await h.explorer.listFolder('__MY_DRIVE__', 'My Drive');
  assert.equal(driveFetches.length, 0);
  const signBtn = h.els.virtualSignInBtn;
  assert.ok(signBtn, 'virtualSignInBtn rendered');

  signBtn.click();
  await new Promise(r => setImmediate(r));
  await new Promise(r => setImmediate(r));
  assert.equal(driveFetches.length, 1, 'clicking virtualSignInBtn automatically reloads __MY_DRIVE__ after sign-in');
  assert.ok(driveFetches[0].includes(encodeURIComponent("'root' in parents and trashed=false")));

  // Verify fallback button ID in source is #authBtn (not nonexistent #signInBtn)
  const driveSrc = fs.readFileSync(path.join(rootDir, 'drive-explorer.js'), 'utf8');
  assert.ok(!driveSrc.includes('getElementById("signInBtn")'), 'must not reference nonexistent #signInBtn');
  assert.ok(driveSrc.includes('getElementById("authBtn")'), 'fallback must reference real #authBtn');
});

test('[Important #5, #6 & Minor #8, #10] Progressive chunking (125 items): single initial render, full mediaList >80, persistent sort after filter/scroll, __RECENT__ order, persistThumbs 120 vs 121, goHome cleanup', () => {
  // 1. persistThumbs boundary: 120 writes to localStorage; 121 skips localStorage writes while keeping mediaThumbs
  const h120 = createExplorerHarness({ accessToken: 'tok' });
  h120.bridge.navStack = [{ id: 'f120', name: 'Folder 120' }];
  const files120 = Array.from({ length: 120 }, (_, i) => ({
    id: 'id' + i, name: `Img ${i + 1}.jpg`, mimeType: 'image/jpeg', thumbnailLink: `https://img.test/${i}`, size: String((i + 1) * 100)
  }));
  h120.explorer.renderFiles(files120);
  assert.equal(h120.ls.get('gdv_thumb_auth_id0'), 'https://img.test/0', '120 files persists thumbnails in localStorage');
  assert.equal(h120.ls.get('gdv_thumb_auth_id119'), 'https://img.test/119');
  assert.equal(h120.bridge.mediaThumbs.id119, 'https://img.test/119');

  const h125 = createExplorerHarness({ accessToken: 'tok' });
  h125.bridge.navStack = [{ id: 'f125', name: 'Folder 125' }];
  const files125 = Array.from({ length: 125 }, (_, i) => ({
    id: 'vid' + i,
    name: `Video ${String(125 - i).padStart(3, '0')}.mp4`,
    mimeType: 'video/mp4',
    thumbnailLink: `https://img.test/v${i}`,
    size: String((i + 1) * 1000),
    modifiedTime: `2026-01-${String((i % 28) + 1).padStart(2, '0')}T00:00:00Z`
  }));
  h125.explorer.renderFiles(files125);

  assert.equal(h125.ls.get('gdv_thumb_auth_vid0'), undefined, '125 (>120) files must NOT write gdv_thumb_* to localStorage');
  assert.equal(h125.bridge.mediaThumbs.vid0, 'https://img.test/v0', 'in-memory mediaThumbs still populated for 125 files');

  // Single initial render (NOT double/triple render!)
  assert.equal(h125.getRenderGridCount(), 1, 'initial render must insert chunk 1 exactly once (no double render)');
  assert.equal(h125.els.filesGrid.children.length, 80, 'only first 80 cards rendered initially');
  assert.equal(h125.bridge.visibleFiles.length, 125, 'visibleFiles holds all 125 sorted items');

  // Verify mediaList() sees ALL 125 videos even while only 80 cards are in DOM!
  const mediaApi = loadMediaLightboxWithBridge({
    filesWrap: h125.els.filesWrap,
    visibleFiles: h125.bridge.visibleFiles,
    navStack: h125.bridge.navStack,
    document: h125.doc,
    window: {}
  });
  const fullVideos = mediaApi.mediaList('video');
  assert.equal(fullVideos.length, 125, 'mediaList("video") must expose all 125 videos past chunk 1');
  assert.equal(fullVideos[0].name, 'Video 001.mp4', 'initial sort is applied BEFORE chunk 1 render');
  assert.equal(fullVideos[124].name, 'Video 125.mp4');

  // Scroll / load more appends remaining 45 cards and disconnects loadMoreObserver
  const activeObs = h125.observers[h125.observers.length - 1];
  assert.ok(activeObs && !activeObs.disconnected, 'loadMoreObserver active while chunks remain');
  h125.els.loadMoreBtn.click();
  assert.equal(h125.els.filesGrid.children.length, 125, 'loadMoreBtn appends remaining 45 cards');
  assert.equal(activeObs.disconnected, true, 'loadMoreObserver disconnected once all items are rendered');
  assert.equal(h125.els.loadMoreWrap.style.display, 'none');

  // Sort by size AFTER all 125 items are rendered (workingList.length === renderedCount), then filter & clear -> must KEEP size sort!
  h125.els.sortBtn.click(); // name -> size (desc)
  assert.equal(h125.els.sortLabel.textContent, 'ขนาด');
  assert.equal(h125.bridge.visibleFiles[0].id, 'vid124', 'largest file first after size sort');

  h125.els.fileSearch.value = 'Video 00';
  h125.els.fileSearch.dispatchEvent({ type: 'input' });
  assert.ok(h125.bridge.visibleFiles.length < 20);
  h125.els.fileSearch.value = '';
  h125.els.fileSearch.dispatchEvent({ type: 'input' });
  assert.equal(h125.bridge.visibleFiles.length, 125);
  assert.equal(h125.bridge.visibleFiles[0].id, 'vid124', 'clearing filter preserves size sort order');

  // __RECENT__ preserves Drive recency order on initial render even when gdv_sort === "name"
  const hRecent = createExplorerHarness({ accessToken: 'tok', ls: { gdv_sort: 'name' } });
  hRecent.bridge.navStack = [{ id: '__RECENT__', name: 'ไฟล์ล่าสุด' }];
  const recentFiles = [
    { id: 'r1', name: 'Zebra.mp4', mimeType: 'video/mp4', viewedByMeTime: '2026-12-06T12:00:00Z' },
    { id: 'r2', name: 'Alpha.mp4', mimeType: 'video/mp4', viewedByMeTime: '2026-12-05T12:00:00Z' }
  ];
  hRecent.explorer.renderFiles(recentFiles);
  assert.equal(hRecent.els.sortLabel.textContent, 'ล่าสุด', '__RECENT__ shows recency sort label');
  assert.equal(hRecent.els.filesGrid.children[0].dataset.id, 'r1', '__RECENT__ preserves API recency order instead of overwriting with name sort');

  // goHome() clears active shortcut pill, disconnects observer, and switches view to collections
  const viewCalls = [];
  hRecent.bridge.window.GDVSetActiveView = (view, scroll) => { viewCalls.push([view, scroll]); };
  hRecent.shortcutBtns[2].classList.add('active');
  assert.equal(hRecent.shortcutBtns[2].classList.contains('active'), true);
  hRecent.explorer.goHome();
  assert.equal(hRecent.shortcutBtns[2].classList.contains('active'), false, 'goHome() clears active shortcut pill');
  assert.equal(hRecent.bridge.visibleFiles, null, 'goHome() clears visibleFiles');
  assert.deepEqual(viewCalls, [['collections', true]], 'goHome() switches active view back to collections');
  hRecent.explorer.goHome(true);
  assert.deepEqual(viewCalls, [['collections', true]], 'goHome(true) lets history handler decide view without forcing collections');
});

test('[Important #7] Virtual roots guard breadcrumb favorite, #folderZipInfo, renderApiError, and folderRecovery URLs', () => {
  const h = createExplorerHarness({ accessToken: 'tok' });

  // Virtual root __SEARCH__:anime
  h.bridge.navStack = [{ id: '__SEARCH__:anime 2026', name: 'ค้นหาทั้งไดรฟ์: anime 2026' }];
  h.explorer.renderFiles([{ id: 'f1', name: 'A.mp4', mimeType: 'video/mp4' }]);

  // Breadcrumb MUST NOT append favorite button on virtual root
  assert.equal(h.els.breadcrumb.children.length, 0, 'breadcrumb hides ☆ favorite button on virtual roots');
  // #folderZipInfo MUST NOT be rendered on virtual root
  assert.equal(h.els.folderZipInfo, undefined, '#folderZipInfo omitted on virtual roots');

  // Empty search recovery link must point to drive/search?q=..., NOT /drive/folders/__SEARCH__...
  h.explorer.renderFiles([]);
  assert.ok(!h.els.filesWrap.innerHTML.includes('/drive/folders/__SEARCH__'), 'folderRecovery must never emit broken /drive/folders/__SEARCH__ URL');
  assert.ok(h.els.filesWrap.innerHTML.includes('https://drive.google.com/drive/search?q=anime%202026'));

  // renderApiError on __MY_DRIVE__ links to /drive/my-drive, NOT /drive/folders/__MY_DRIVE__
  h.bridge.navStack = [{ id: '__MY_DRIVE__', name: 'My Drive' }];
  h.explorer.renderApiError({ status: 500, message: 'Server error' }, '__MY_DRIVE__');
  assert.ok(!h.els.filesWrap.innerHTML.includes('/drive/folders/__MY_DRIVE__'), 'renderApiError must never emit broken /drive/folders/__MY_DRIVE__ URL');
  assert.ok(h.els.filesWrap.innerHTML.includes('https://drive.google.com/drive/my-drive'));

  // Real Drive folder STILL gets breadcrumb favorite button and #folderZipInfo
  h.bridge.navStack = [{ id: 'realDriveFolderId12345', name: 'Real Folder' }];
  h.explorer.renderFiles([{ id: 'f1', name: 'A.mp4', mimeType: 'video/mp4' }]);
  assert.equal(h.els.breadcrumb.children.length, 1, 'real Drive folder renders ☆ favorite button');
  assert.ok(h.els.folderZipInfo, 'real Drive folder renders #folderZipInfo');
});

test('[Verifier regressions] mediaList ignores hidden filesWrap or empty DOM with stale visibleFiles; renderLoading flex order; listFolder disconnects loadMoreObserver on early return', async () => {
  // 1. mediaList() must return [] when filesWrap is hidden (offsetParent === null, e.g. Collections tab active)
  const h = createExplorerHarness({ accessToken: null, apiKey: 'key-only' });
  h.bridge.navStack = [{ id: 'bigFolder', name: 'Big Folder' }];
  const files125 = Array.from({ length: 125 }, (_, i) => ({
    id: 'img' + i, name: `Photo ${i}.jpg`, mimeType: 'image/jpeg'
  }));
  h.explorer.renderFiles(files125);
  assert.equal(h.els.filesGrid.children.length, 80);
  assert.equal(h.bridge.visibleFiles.length, 125);

  const mediaApi = loadMediaLightboxWithBridge({
    filesWrap: h.els.filesWrap,
    visibleFiles: h.bridge.visibleFiles,
    navStack: h.bridge.navStack,
    document: h.doc,
    window: {}
  });
  assert.equal(mediaApi.mediaList('image').length, 125, 'visible chunked folder exposes all 125 images');

  // Hide #browserCard / filesWrap -> offsetParent becomes null
  h.els.filesWrap.offsetParent = null;
  assert.deepEqual(mediaApi.mediaList('image'), [], 'hidden filesWrap must NOT leak visibleFiles from inactive browser view');
  h.els.filesWrap.offsetParent = {};

  // Empty DOM (cards.length === 0) with stale populated visibleFiles must NOT leak items
  const emptyWrap = makeMiniEl('div', '', 'filesWrap');
  const staleMediaApi = loadMediaLightboxWithBridge({
    filesWrap: emptyWrap,
    visibleFiles: files125,
    navStack: [],
    document: h.doc,
    window: {}
  });
  assert.deepEqual(staleMediaApi.mediaList('image'), [], 'empty DOM cards.length === 0 must NOT leak stale visibleFiles');

  // 2. renderLoading() keeps .folder-spinner first inside .folder-loading-header and wraps title + #loadingProgressCount together
  h.explorer.renderLoading('Test Folder');
  const loadingHtml = h.els.filesWrap.innerHTML;
  const headerIdx = loadingHtml.indexOf('<div class="folder-loading-header">');
  const spinnerIdx = loadingHtml.indexOf('<span class="folder-spinner"', headerIdx);
  const progressIdx = loadingHtml.indexOf('id="loadingProgressCount"', headerIdx);
  assert.ok(headerIdx >= 0 && spinnerIdx > headerIdx, '.folder-spinner must appear inside .folder-loading-header');
  assert.ok(progressIdx > spinnerIdx, '#loadingProgressCount must appear AFTER .folder-spinner (inside title wrapper), not before spinner');
  assert.ok(loadingHtml.slice(headerIdx, spinnerIdx).trim() === '<div class="folder-loading-header">', '.folder-spinner must be the first flex child of .folder-loading-header');

  // 3. listFolder() disconnects previous loadMoreObserver even on early return (e.g. key-only OAuth gate)
  h.explorer.renderFiles(files125);
  const prevObs = h.observers[h.observers.length - 1];
  assert.equal(prevObs.disconnected, false, 'observer active for 125-item folder');
  await h.explorer.listFolder('__MY_DRIVE__', 'My Drive');
  assert.equal(prevObs.disconnected, true, 'listFolder() disconnects previous activeLoadMoreObserver before early return');
});

test('[Solid Explorer v2] HD thumbnail upgrade (=s1200/=s480), 5-min RAM folder cache + refresh, and auto-discovered Shared Drives', async () => {
  const fetchedUrls = [];
  const h = createExplorerHarness({
    accessToken: 'tok_v2_test_123456',
    fetch: async (url) => {
      fetchedUrls.push(String(url));
      if (String(url).includes('/drive/v3/drives')) {
        return {
          ok: true,
          json: async () => ({ drives: [{ id: 'sd_team_1', name: 'Team Archive' }] })
        };
      }
      return {
        ok: true,
        json: async () => ({
          files: [
            {
              id: 'img1',
              name: 'Photo 1.jpg',
              mimeType: 'image/jpeg',
              thumbnailLink: 'https://lh3.googleusercontent.com/abc123=s220',
              size: '2048'
            }
          ]
        })
      };
    }
  });

  // 1. HD thumbnail upgrade (=s220 -> =s480 / =s1200; non-=s220 untouched)
  assert.equal(h.explorer.upgradeDriveThumbUrl('https://lh3.googleusercontent.com/abc=s220', 480), 'https://lh3.googleusercontent.com/abc=s480');
  assert.equal(h.explorer.upgradeDriveThumbUrl('https://lh3.googleusercontent.com/abc=s220', 1200), 'https://lh3.googleusercontent.com/abc=s1200');
  assert.equal(h.explorer.upgradeDriveThumbUrl('https://img.test/plain.jpg', 1200), 'https://img.test/plain.jpg');
  assert.equal(h.explorer.FOLDER_RAM_CACHE_TTL_MS, 300000);

  // 2. 5-min RAM folder cache: 1st call fetches, 2nd call hits RAM cache (0 extra fetch), forceRefresh re-fetches
  h.bridge.navStack = [{ id: 'folder_v2', name: 'V2 Folder' }];
  await h.explorer.listFolder('folder_v2', 'V2 Folder');
  assert.equal(fetchedUrls.length, 1, 'initial folder load calls Drive API once');
  assert.equal(h.bridge.mediaThumbs.img1, 'https://lh3.googleusercontent.com/abc123=s1200', 'mediaThumbs stores =s1200 HD thumbnail');
  assert.ok(h.els.filesGrid.innerHTML.includes('=s480'), 'grid card renders =s480 thumbnail');
  assert.ok(h.els.filesWrap.innerHTML.includes('id="refreshFolderBtn"'), 'toolbar renders #refreshFolderBtn');

  await h.explorer.listFolder('folder_v2', 'V2 Folder');
  assert.equal(fetchedUrls.length, 1, 'second load within 5-min TTL serves from RAM cache without extra fetch');

  await h.explorer.listFolder('folder_v2', 'V2 Folder', { forceRefresh: true });
  assert.equal(fetchedUrls.length, 2, 'forceRefresh bypasses RAM cache and reloads from Drive API');

  h.explorer.invalidateFolderCache('folder_v2');
  await h.explorer.listFolder('folder_v2', 'V2 Folder');
  assert.equal(fetchedUrls.length, 3, 'invalidateFolderCache clears cached entry');

  // 3. Auto-discovered Shared Drives (/drive/v3/drives) & __SHARED_DRIVE__:<id> virtual root
  const drives = await h.explorer.loadSharedDrives(true);
  assert.equal(drives.length, 1);
  assert.equal(drives[0].id, 'sd_team_1');
  assert.equal(h.explorer.isVirtualFolderId('__SHARED_DRIVE__:sd_team_1'), true);

  h.bridge.navStack = [{ id: '__SHARED_DRIVE__:sd_team_1', name: 'Team Archive' }];
  await h.explorer.listFolder('__SHARED_DRIVE__:sd_team_1', 'Team Archive');
  const sdFetch = fetchedUrls[fetchedUrls.length - 1];
  assert.ok(sdFetch.includes('corpora=drive&driveId=sd_team_1'), 'Shared Drive query includes corpora=drive and driveId');
  assert.ok(sdFetch.includes(encodeURIComponent("'sd_team_1' in parents and trashed=false")), 'Shared Drive query lists root of driveId');
});

test('[Tracks 2/3/4] Folder total size + cache indicator, mobile breadcrumb auto-scroll, and collection quality sort', async () => {
  const h = createExplorerHarness({
    accessToken: 'tok_t234_test',
    fetch: async () => ({
      ok: true,
      json: async () => ({
        files: [
          { id: 'f1', name: 'Clip A.mp4', mimeType: 'video/mp4', size: '1048576' },
          { id: 'f2', name: 'Clip B.mp4', mimeType: 'video/mp4', size: '2097152' }
        ]
      })
    })
  });
  h.els.breadcrumb.scrollWidth = 420;
  h.els.breadcrumb.scrollLeft = 0;

  h.bridge.navStack = [{ id: 'root', name: 'Root' }, { id: 'sub', name: 'Deep Folder' }];
  await h.explorer.listFolder('sub', 'Deep Folder');
  assert.ok(h.els.filesWrap.innerHTML.includes('3145728 B'), 'filesCount shows total folder size');
  assert.equal(h.els.filesWrap.innerHTML.includes('⚡ แคช'), false, 'fresh fetch does not show cache badge');
  assert.equal(h.els.breadcrumb.scrollLeft, 420, 'renderBreadcrumb auto-scrolls horizontally to deepest active folder');

  // 2nd load hits 5-min RAM cache and shows ⚡ แคช
  await h.explorer.listFolder('sub', 'Deep Folder');
  assert.ok(h.els.filesWrap.innerHTML.includes('⚡ แคช'), 'RAM cache hit displays ⚡ แคช indicator in #filesCount');

  // forceRefresh clears ⚡ แคช
  await h.explorer.listFolder('sub', 'Deep Folder', { forceRefresh: true });
  assert.equal(h.els.filesWrap.innerHTML.includes('⚡ แคช'), false, 'forceRefresh clears ⚡ แคช indicator');

  // Track 3: #collSort supports quality sort in index.html & collection-viewer.js
  const html = fs.readFileSync(path.join(rootDir, 'index.html'), 'utf8');
  const collJs = fs.readFileSync(path.join(rootDir, 'collection-viewer.js'), 'utf8');
  assert.match(html, /<option value="quality">คุณภาพสูงสุด<\/option>/);
  assert.ok(collJs.includes('function qualityRank(item)'), 'collection-viewer.js defines qualityRank for quality sort');
  assert.ok(collJs.includes('sortMode==="quality"'), 'collection-viewer.js handles sortMode==="quality"');
});

test('[Collection Split] collections-alive.js + collections-dead.js partition collections-data.js cleanly and lazy-load on #collShowDead', () => {
  const fullSrc = fs.readFileSync(path.join(rootDir, 'collections-data.js'), 'utf8');
  const aliveSrc = fs.readFileSync(path.join(rootDir, 'collections-alive.js'), 'utf8');
  const deadSrc = fs.readFileSync(path.join(rootDir, 'collections-dead.js'), 'utf8');
  const collJs = fs.readFileSync(path.join(rootDir, 'collection-viewer.js'), 'utf8');

  const fullArr = JSON.parse(fullSrc.match(/const XBEP_COLLECTION = (\[.*\]);/s)[1]);
  const aliveArr = JSON.parse(aliveSrc.match(/const XBEP_COLLECTION = (\[.*\]);/s)[1]);
  const deadArr = JSON.parse(deadSrc.match(/window\.XBEP_COLLECTION_DEAD = (\[.*\]);/s)[1]);

  assert.equal(aliveArr.length + deadArr.length, fullArr.length, 'alive + dead partition must equal full collection count');
  assert.ok(aliveSrc.includes('const COLL_TOTAL_COUNT = ' + fullArr.length + ';'));
  assert.ok(aliveSrc.includes('const COLL_DEAD_COUNT = ' + deadArr.length + ';'));
  assert.ok(deadArr.every(c => c.dead && !(c.mega_url && !c.mega_dead) && !c.od_url && !c.mf_url), 'collections-dead.js must contain only pure-dead items');
  assert.ok(collJs.includes('function ensureDeadLoaded()'), 'collection-viewer.js must define ensureDeadLoaded()');
  assert.ok(collJs.includes('collections-dead.js'), 'collection-viewer.js must lazy-load collections-dead.js');
});
