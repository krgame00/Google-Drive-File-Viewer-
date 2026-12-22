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
});
