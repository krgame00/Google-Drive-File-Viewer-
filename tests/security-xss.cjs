const { test } = require('node:test');
const assert = require('node:assert/strict');
const { createVideoLibrary } = require('../video-library.js');

function makeMockEl(tag) {
  return {
    tagName: String(tag || 'div').toUpperCase(),
    className: '',
    type: '',
    title: '',
    textContent: '',
    innerHTML: '',
    hidden: false,
    children: [],
    attrs: {},
    setAttribute(k, v) { this.attrs[k] = String(v); },
    getAttribute(k) { return this.attrs[k] ?? null; },
    append(...nodes) { this.children.push(...nodes); },
    appendChild(node) { this.children.push(node); return node; }
  };
}

test('video-library sanitizes malicious thumbnail URLs, file IDs, and avoids double-escaped tooltips', () => {
  const els = {
    cwHero: makeMockEl('div'),
    cwShelf: makeMockEl('div'),
    continueSection: makeMockEl('section')
  };
  const doc = {
    getElementById(id) { return els[id] || null; },
    createElement(tag) { return makeMockEl(tag); }
  };
  const badId = "abc123');alert(1);//";
  const badName = 'A & B "Clip" <img src=x onerror=alert(1)>';
  const app = {
    document: doc,
    window: {},
    mediaThumbs: {
      [badId]: 'javascript:alert(1)" onerror="alert(2)',
      'valid_id-2': 'https://lh3.googleusercontent.com/thumb.jpg?a=1&b=2'
    },
    lsGet: () => null,
    lsSet: () => {},
    lsRemove: () => {}
  };

  const lib = createVideoLibrary(app, { getOpenVideo: () => () => {} });
  const items = [
    { id: badId, name: badName, position: 30, duration: 120, updatedAt: Date.now() },
    { id: 'valid_id-2', name: 'Tom & Jerry', position: 45, duration: 120, updatedAt: Date.now() - 1000 }
  ];

  lib.renderCwHero(items);
  const heroThumb = els.cwHero.children[0];
  const heroInfo = els.cwHero.children[1];
  const heroTitle = heroInfo.children[1];

  assert.ok(!heroThumb.innerHTML.includes('javascript:'), 'hero thumb must strip javascript: URLs');
  assert.ok(!heroThumb.innerHTML.includes("alert(1)"), 'hero onerror must strip injection from file id');
  assert.ok(heroThumb.innerHTML.includes('data-thumb-id="abc123alert1"'), 'hero thumbnail keeps only safe Drive ID characters');
  assert.equal(/\bon(?:load|error)=/i.test(heroThumb.innerHTML), false, 'hero thumbnail must not emit inline onload/onerror handlers');
  assert.equal(heroTitle.title, badName, 'hero DOM .title property must not be double-escaped');

  lib.renderCwShelf(items);
  const shelfRow = els.cwShelf.children[1];
  const card0 = shelfRow.children[0];
  const card1 = shelfRow.children[1];

  assert.ok(!card0.innerHTML.includes('javascript:'), 'shelf card must strip javascript: URLs');
  assert.ok(!card0.innerHTML.includes('<img src=x'), 'shelf card must escape HTML in video name');
  assert.equal(card1.title, 'Tom & Jerry', 'shelf DOM .title property must not be double-escaped');
  assert.ok(card1.innerHTML.includes('https://lh3.googleusercontent.com/thumb.jpg?a=1&amp;b=2'), 'shelf preserves valid https thumb URL with attribute escaping');
});

test('drive-explorer renderFavoriteFolders sanitizes cached thumbnails and escapes folder names', () => {
  const { loadDriveExplorerApi } = require('./helpers/load-drive-explorer-api.cjs');
  const prevDoc = global.document;
  const prevLS = global.localStorage;
  try {
    const section = makeMockEl('section');
    const drawerMount = makeMockEl('div');
    const lsMap = new Map([
      ['gdv_thumb_badCover1', 'javascript:alert(1)" onerror="alert(2)'],
      ['gdv_thumb_goodCover2', 'https://lh3.googleusercontent.com/fav.jpg?x=1&y="2"']
    ]);
    global.document = {
      getElementById(id) {
        if (id === 'favoriteFolders') return section;
        if (id === 'myLibraryContent') return drawerMount;
        return null;
      },
      createElement(tag) { return makeMockEl(tag); }
    };
    global.localStorage = {
      getItem: (k) => lsMap.has(k) ? lsMap.get(k) : null,
      setItem: (k, v) => lsMap.set(k, String(v)),
      removeItem: (k) => lsMap.delete(k)
    };
    const favorites = [
      { id: 'fav1', name: "Bob's <Folder> & \"Stuff\"" },
      { id: 'fav2', name: 'Safe Folder' }
    ];
    const api = loadDriveExplorerApi({
      lsGet: (k) => k === 'gdv_favorites' ? JSON.stringify(favorites) : null,
      readPersonalData: () => ({
        covers: [
          { id: 'fav1', fileId: 'badCover1' },
          { id: 'fav2', fileId: 'goodCover2' }
        ],
        hideCovers: false
      }),
      mediaThumbs: {}
    });
    api.renderFavoriteFolders();
    const grid = section.children[0];
    const btn0 = grid.children[0].children[0];
    const btn1 = grid.children[1].children[0];

    assert.ok(!btn0.innerHTML.includes('javascript:'), 'favorite thumb must strip javascript: URLs');
    assert.ok(!btn0.innerHTML.includes('onerror="alert(2)'), 'favorite thumb must not break out of src attribute');
    assert.ok(btn0.innerHTML.includes('https://drive.google.com/thumbnail?id=badCover1&amp;sz=w320'), 'malicious cachedThumb falls back safely to encoded Drive thumbnail');
    assert.ok(btn0.innerHTML.includes("Bob&#39;s &lt;Folder&gt; &amp; &quot;Stuff&quot;"), 'folder name escapes quotes and angle brackets');
    assert.ok(btn0.innerHTML.includes('referrerpolicy="no-referrer"'), 'favorite thumb sets referrerpolicy=no-referrer');

    assert.ok(btn1.innerHTML.includes('src="https://lh3.googleusercontent.com/fav.jpg?x=1&amp;y=&quot;2&quot;"'), 'valid cachedThumb is attribute-escaped');
    assert.ok(btn1.innerHTML.includes('referrerpolicy="no-referrer"'), 'valid favorite thumb sets referrerpolicy=no-referrer');
  } finally {
    if (prevDoc === undefined) delete global.document; else global.document = prevDoc;
    if (prevLS === undefined) delete global.localStorage; else global.localStorage = prevLS;
  }
});

test('video-library attaches DOM error listener to trigger tryLoadDriveThumbnail without inline handlers', () => {
  const probed = [];
  const heroListeners = {};
  const heroImg = {
    style: {},
    classList: { add() {}, remove() {} },
    parentElement: { classList: { add() {}, remove() {} } },
    addEventListener(type, fn) { heroListeners[type] = fn; }
  };
  const els = { cwHero: makeMockEl('div') };
  const doc = {
    getElementById(id) { return els[id] || null; },
    createElement(tag) {
      const el = makeMockEl(tag);
      el.querySelector = (sel) => sel === '.cw-hero-img' ? heroImg : null;
      return el;
    }
  };
  const app = {
    document: doc,
    window: { tryLoadDriveThumbnail(id, node) { probed.push([id, node]); } },
    mediaThumbs: {},
    lsGet: () => null,
    lsSet: () => {},
    lsRemove: () => {}
  };
  const lib = createVideoLibrary(app, { getOpenVideo: () => () => {} });
  lib.renderCwHero([{ id: "abc123');alert(1);//", name: 'Clip', position: 10, duration: 100 }]);
  assert.equal(typeof heroListeners.error, 'function', 'hero thumbnail binds DOM error listener');
  heroListeners.error();
  assert.equal(heroImg.style.display, 'none');
  assert.deepEqual(probed, [['abc123alert1', heroImg]]);
});

test('CSP meta, zero inline event handlers, and SHA-pinned GitHub Actions are enforced', () => {
  const fs = require('node:fs');
  const path = require('node:path');
  const rootDir = path.resolve(__dirname, '..');
  const html = fs.readFileSync(path.join(rootDir, 'index.html'), 'utf8');
  const cspMatch = html.match(/<meta\s+http-equiv="Content-Security-Policy"\s+content="([^"]+)"/i);
  assert.ok(cspMatch, 'index.html must declare Content-Security-Policy meta tag');
  const csp = cspMatch[1];
  const scriptSrc = (csp.match(/script-src\s+([^;]+)/i) || [])[1] || '';
  assert.equal(scriptSrc.includes("'unsafe-inline'"), false, 'CSP script-src must not allow unsafe-inline');
  assert.equal(scriptSrc.includes("'unsafe-eval'"), false, 'CSP script-src must not allow unsafe-eval');
  assert.match(csp, /object-src\s+'none'/i);
  assert.equal(/frame-ancestors/i.test(csp), false, 'meta CSP must omit frame-ancestors to avoid ignored-directive warnings');
  for (const directive of ['script-src', 'connect-src', 'worker-src']) {
    const dirVal = (csp.match(new RegExp(directive + '\\s+([^;]+)', 'i')) || [])[1] || '';
    assert.ok(dirVal.includes('https://cdn.jsdelivr.net/npm/pdfjs-dist@4.10.38/build/'), directive + ' must pin pdfjs-dist@4.10.38/build/');
    assert.equal(/https:\/\/cdn\.jsdelivr\.net(?:\s|;|$)/.test(dirVal), false, directive + ' must not allow bare https://cdn.jsdelivr.net');
  }
  const vidFrameMatch = html.match(/<iframe\s+[^>]*id="vidFrame"[^>]*>/i);
  assert.ok(vidFrameMatch, 'index.html must include #vidFrame iframe');
  const sandboxMatch = vidFrameMatch[0].match(/\bsandbox="([^"]+)"/i);
  assert.ok(sandboxMatch, '#vidFrame must declare sandbox attribute');
  assert.ok(sandboxMatch[1].includes('allow-scripts') && sandboxMatch[1].includes('allow-same-origin'), '#vidFrame sandbox keeps required Drive preview flags');
  assert.equal(sandboxMatch[1].includes('allow-top-navigation'), false, '#vidFrame sandbox must block top-level navigation');
  assert.equal(sandboxMatch[1].includes('allow-modals'), false, '#vidFrame sandbox must block modals');
  assert.equal(sandboxMatch[1].includes('allow-downloads'), false, '#vidFrame sandbox must block downloads');

  const explorerSrc = fs.readFileSync(path.join(rootDir, 'drive-explorer.js'), 'utf8');
  const silentFnStart = explorerSrc.indexOf('function buildSilentAuthUrl()');
  assert.ok(silentFnStart >= 0, 'drive-explorer.js must define buildSilentAuthUrl');
  const silentFnBody = explorerSrc.slice(silentFnStart, explorerSrc.indexOf('\n      }', silentFnStart) + 8);
  assert.equal(silentFnBody.includes('Math.random'), false, 'buildSilentAuthUrl must not use Math.random fallback');

  for (const file of ['index.html', 'collection-viewer.js', 'drive-explorer.js', 'personal-sync.js', 'video-library.js']) {
    const src = fs.readFileSync(path.join(rootDir, file), 'utf8');
    assert.equal(/\bon(?:load|error|click|change|input|submit)=/i.test(src), false, file + ' must not contain inline event handlers');
  }

  for (const wf of ['.github/workflows/tests.yml', '.github/workflows/daily-drive-check.yml']) {
    const yml = fs.readFileSync(path.join(rootDir, wf), 'utf8');
    const usesMatches = [...yml.matchAll(/uses:\s*actions\/([^\s]+)/g)];
    assert.ok(usesMatches.length >= 2, wf + ' should declare GitHub Actions steps');
    for (const m of usesMatches) {
      assert.match(m[1], /^[^@]+@[0-9a-f]{40}$/, wf + ' must pin actions/' + m[1] + ' to a 40-char commit SHA');
    }
  }
  const testsYml = fs.readFileSync(path.join(rootDir, '.github/workflows/tests.yml'), 'utf8');
  assert.match(testsYml, /node\s+tools\/health_check\.js/, 'tests.yml must run node tools/health_check.js');

  const gitignore = fs.readFileSync(path.join(rootDir, '.gitignore'), 'utf8').split(/\r?\n/).map(l => l.trim());
  assert.ok(gitignore.includes('.env'), '.gitignore must ignore .env');
  assert.ok(gitignore.includes('.env.*'), '.gitignore must ignore .env.*');
});

test('SF-06: drive-explorer rejects non-https avatar, encodes dl-btn IDs with noopener, and escapes Drive q=', () => {
  const { loadDriveExplorerApi } = require('./helpers/load-drive-explorer-api.cjs');
  const userInfo = makeMockEl('div');
  const authBtnText = makeMockEl('span');
  const esc = (s) => String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
  const api = loadDriveExplorerApi({
    userInfo,
    authBtnText,
    userProfile: { picture: 'javascript:alert(1)', name: 'Alice', email: 'a@example.test' },
    escapeHtml: esc,
    escapeAttr: esc,
    lsGet: () => null,
    lsSet: () => {}
  });
  api.refreshAuthUI(true);
  assert.equal(userInfo.innerHTML.includes('<img'), false, 'non-https profile picture must be omitted');
  assert.equal(userInfo.innerHTML.includes('javascript:'), false);

  const api2 = loadDriveExplorerApi({
    userInfo,
    authBtnText,
    userProfile: { picture: 'https://lh3.googleusercontent.com/a.jpg', name: 'Alice', email: 'a@example.test' },
    escapeHtml: esc,
    escapeAttr: esc,
    lsGet: () => null,
    lsSet: () => {}
  });
  api2.refreshAuthUI(true);
  assert.ok(userInfo.innerHTML.includes('src="https://lh3.googleusercontent.com/a.jpg"'));
  assert.ok(userInfo.innerHTML.includes('referrerpolicy="no-referrer"'));

  const fs = require('node:fs');
  const path = require('node:path');
  const rootDir = path.resolve(__dirname, '..');
  const explorerSrc = fs.readFileSync(path.join(rootDir, 'drive-explorer.js'), 'utf8');
  assert.ok(explorerSrc.includes('encodeURIComponent(id), "_blank", "noopener,noreferrer"'), 'dl-btn must encode id and pass noopener,noreferrer');
  assert.ok(explorerSrc.includes("const safeFolderId = String(folderId || \"\").replace(/\\\\/g, \"\\\\\\\\\").replace(/'/g, \"\\\\'\");"), 'listFolder must escape folderId in Drive q=');
  assert.ok(explorerSrc.includes('"&key=" + encodeURIComponent(app.apiKey)'), 'listFolder must encode apiKey');

  const collSrc = fs.readFileSync(path.join(rootDir, 'collection-viewer.js'), 'utf8');
  assert.ok(collSrc.includes("btn.innerHTML = '<span>'+recoEsc(c.label)+'</span>"), 'collection-viewer chips must escape c.label');
  assert.ok(collSrc.includes('function safeHttpUrl(u)'), 'collection-viewer must define safeHttpUrl');
  assert.ok(collSrc.includes("window.open(alt,'_blank','noopener,noreferrer')"), 'openRandomItem must pass noopener,noreferrer');
  assert.ok(collSrc.includes("var safeFolderId = String(folderId || \"\").replace(/\\\\/g, \"\\\\\\\\\").replace(/'/g, \"\\\\'\");"), 'recoListVideos must escape folderId');

  const videoSrc = fs.readFileSync(path.join(rootDir, 'video-player.js'), 'utf8');
  assert.ok(videoSrc.includes('"https://drive.google.com/file/d/" + encodeURIComponent(id) + "/view"'), 'openVideo must encode id in vidOpenTab.href');
  assert.ok(videoSrc.includes('"https://drive.google.com/file/d/" + encodeURIComponent(id) + "/preview"'), 'enterPreview must encode id in vidFrame.src');
});

test('SF-06: media-lightbox encodes IDs and routes HTML/SVG away from same-origin blob iframe', () => {
  const fs = require('node:fs');
  const path = require('node:path');
  const vm = require('node:vm');
  const src = fs.readFileSync(path.resolve(__dirname, '..', 'media-lightbox.js'), 'utf8');

  function makeApp() {
    const els = {
      lbImg: Object.assign(makeMockEl('img'), { dataset: {}, style: {} }),
      lbOrig: Object.assign(makeMockEl('button'), { style: {}, classList: { add() {}, remove() {} } }),
      vidFrame: Object.assign(makeMockEl('iframe'), { src: '', style: {} }),
      vidPlayer: Object.assign(makeMockEl('video'), { style: {}, pause() {}, removeAttribute() {} }),
      vidLoading: Object.assign(makeMockEl('div'), { classList: { add() {}, remove() {} } }),
      vidLoadingText: makeMockEl('span'),
      vidProgressBar: { style: {} },
      vidTitle: makeMockEl('div'),
      vidOpenTab: { href: '' },
      lightbox: Object.assign(makeMockEl('div'), { classList: { contains: () => false, add() {}, remove() {} }, removeAttribute() {} }),
      videoModal: Object.assign(makeMockEl('div'), { classList: { contains: () => false, add() {}, remove() {} }, removeAttribute() {} }),
    };
    const app = Object.assign({
      apiKey: 'k&x=1',
      accessToken: 'tok',
      mediaSession: 1,
      media: null,
      document: { body: { style: {} }, getElementById: (id) => els[id] || null },
      window: {},
      URL: { createObjectURL: () => 'blob:mock', revokeObjectURL: () => {} },
      authParams: () => ({ mode: 'key' }),
      origCacheKey: (id) => '/gdv/orig/' + id,
      showToast: () => {},
      closeVideo: () => {},
      resetMediaPlayback: () => {},
      getBlobCached: () => Promise.resolve({}),
    }, els);
    return app;
  }

  const app = makeApp();
  let capturedUrl = '';
  const fallbacks = [];
  app.getBlobCached = (_key, url) => { capturedUrl = url; return Promise.resolve({}); };
  const ctx = { window: { GDVLightboxApi: app }, document: app.document, URL: app.URL, console, setTimeout, clearTimeout, Date };
  vm.runInNewContext(src, ctx);

  app.lbImg.dataset.fid = 'a&b/c';
  app.media.loadOriginalImage('a&b/c');
  assert.ok(capturedUrl.includes('files/a%26b%2Fc?alt=media&key=k%26x%3D1'), 'loadOriginalImage must encode id and apiKey');

  app.media.fallbackImage('a&b/c');
  assert.equal(app.lbImg.src, 'https://drive.google.com/uc?export=view&id=a%26b%2Fc&key=k%26x%3D1');

  app.media.fallbackDocIframe('a&b/c');
  assert.equal(app.vidFrame.src, 'https://drive.google.com/file/d/a%26b%2Fc/preview');

  capturedUrl = '';
  app.media.openDocument('html-1', 'evil.html', 'text/html', false);
  assert.equal(capturedUrl, '', 'HTML documents must not fetch into same-origin blob iframe');
  assert.equal(app.vidFrame.src, 'https://drive.google.com/file/d/html-1/preview');

  app.media.openDocument('svg-1', 'icon.svg', 'image/svg+xml', false);
  assert.equal(capturedUrl, '', 'SVG documents must not fetch into same-origin blob iframe');
  assert.equal(app.vidFrame.src, 'https://drive.google.com/file/d/svg-1/preview');

  app.media.openDocument('txt-1', 'notes.txt', 'text/plain', false);
  assert.ok(capturedUrl.includes('files/txt-1?alt=media&key=k%26x%3D1'), 'non-active text docs keep existing blob preview path');
  assert.equal(app.vidOpenTab.href, 'https://drive.google.com/file/d/txt-1/view');
  void fallbacks;
});

test('SF-02: drive-explorer scopes favorite folder thumbnails by signed-in account email', () => {
  const { loadDriveExplorerApi } = require('./helpers/load-drive-explorer-api.cjs');
  const prevDoc = global.document;
  const prevLS = global.localStorage;
  try {
    const lsMap = new Map([
      ['gdv_thumb_acct_alice%40example.test_cover1', 'https://lh3.googleusercontent.com/alice.jpg'],
      ['gdv_thumb_acct_bob%40example.test_cover1', 'https://lh3.googleusercontent.com/bob.jpg']
    ]);
    global.document = {
      getElementById(id) {
        if (id === 'favoriteFolders') return section;
        if (id === 'myLibraryContent') return drawerMount;
        return null;
      },
      createElement(tag) { return makeMockEl(tag); }
    };
    global.localStorage = {
      getItem: (k) => lsMap.has(k) ? lsMap.get(k) : null,
      setItem: (k, v) => lsMap.set(k, String(v)),
      removeItem: (k) => lsMap.delete(k)
    };
    const favorites = [{ id: 'fav1', name: 'Shared Fav' }];

    let section = makeMockEl('section');
    let drawerMount = makeMockEl('div');
    const apiAlice = loadDriveExplorerApi({
      accessToken: 'tok-alice',
      userProfile: { email: 'Alice@Example.test' },
      lsGet: (k) => k === 'gdv_favorites' ? JSON.stringify(favorites) : null,
      readPersonalData: () => ({ covers: [{ id: 'fav1', fileId: 'cover1' }], hideCovers: false }),
      mediaThumbs: {}
    });
    apiAlice.renderFavoriteFolders();
    assert.ok(section.children[0].children[0].children[0].innerHTML.includes('https://lh3.googleusercontent.com/alice.jpg'));

    section = makeMockEl('section');
    const apiBob = loadDriveExplorerApi({
      accessToken: 'tok-bob',
      userProfile: { email: 'bob@example.test' },
      lsGet: (k) => k === 'gdv_favorites' ? JSON.stringify(favorites) : null,
      readPersonalData: () => ({ covers: [{ id: 'fav1', fileId: 'cover1' }], hideCovers: false }),
      mediaThumbs: {}
    });
    apiBob.renderFavoriteFolders();
    assert.ok(section.children[0].children[0].children[0].innerHTML.includes('https://lh3.googleusercontent.com/bob.jpg'));
  } finally {
    if (prevDoc === undefined) delete global.document; else global.document = prevDoc;
    if (prevLS === undefined) delete global.localStorage; else global.localStorage = prevLS;
  }
});
