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
  assert.ok(heroThumb.innerHTML.includes("window.tryLoadDriveThumbnail('abc123alert1',this)"), 'hero onerror keeps only safe Drive ID characters');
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
