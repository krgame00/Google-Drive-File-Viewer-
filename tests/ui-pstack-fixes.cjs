// [REFACTOR-AUDIT: video-player.js slicing]
// Slices/checks in video-player.js & index.html:
//   - checks index.html script tag list: 'video-player.js' (line ~62)
//   - checks video-player.js shortcuts & UI bindings: vidCount, SPEED_STEPS, KeyS, KeyJ, KeyL (lines ~74-82)
// Phase impact:
//   - When new modular script tags are added to index.html in Phases 1-6, add them to the deferred scripts list here.
//   - Keyboard shortcut wiring stays in video-player.js core across all phases.

const {test} = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const rootDir = path.resolve(__dirname, '..');

test('styles.css defines every static CSS custom property referenced via var(--...)', () => {
  const css = fs.readFileSync(path.join(rootDir, 'styles.css'), 'utf8');
  const defined = new Set();
  for (const m of css.matchAll(/(--[a-zA-Z0-9_-]+)\s*:/g)) defined.add(m[1]);
  const runtimeInjected = new Set(['--video-aspect', '--preview-width', '--preview-height', '--preview-scale']);
  const missing = [];
  for (const m of css.matchAll(/var\((--[a-zA-Z0-9_-]+)(?:\s*,|\))/g)) {
    const name = m[1];
    if (!defined.has(name) && !runtimeInjected.has(name)) missing.push(name);
  }
  assert.deepEqual([...new Set(missing)], [], 'every static CSS var() must be defined in styles.css');
});

test('styles.css defines opaque drawer background without undefined --bg-card', () => {
  const css = fs.readFileSync(path.join(rootDir, 'styles.css'), 'utf8');
  assert.equal(css.includes('var(--bg-card)'), false, 'undefined --bg-card makes drawer transparent');
  assert.match(css, /\.drawer-panel\s*\{[^}]*background:\s*var\(--bg-elevated\)/s);
  assert.match(css, /\.drawer-header\s*\{[^}]*background:\s*var\(--bg-elevated\)/s);
});

test('styles.css includes Thai font fallback on all monospace UI rules', () => {
  const css = fs.readFileSync(path.join(rootDir, 'styles.css'), 'utf8');
  for (const selector of ['.coll-head', '.coll-id', '.coll-pagi-info', '.guide-step code']) {
    const escaped = selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const re = new RegExp(escaped + '\\s*\\{[^}]*font-family:[^;]*Noto Sans Thai', 's');
    assert.match(css, re, selector + ' must include Noto Sans Thai fallback');
  }
});

test('styles.css renders vector SVG mask icons for #vidMinimize and #vidFullscreen', () => {
  const css = fs.readFileSync(path.join(rootDir, 'styles.css'), 'utf8');
  assert.match(css, /#vidMinimize::before\s*\{[^}]*mask-image:\s*url\("data:image\/svg\+xml/s);
  assert.match(css, /\.video-modal\.minimized\s+#vidMinimize::before\s*\{[^}]*mask-image:\s*url\("data:image\/svg\+xml/s);
  assert.match(css, /#vidFullscreen::before\s*\{[^}]*mask-image:\s*url\("data:image\/svg\+xml/s);
  assert.match(css, /#vidFullscreen\[aria-pressed="true"\]::before\s*\{[^}]*mask-image:\s*url\("data:image\/svg\+xml/s);
});

test('index.html loads Google Fonts non-blocking, defers all 8 app scripts, bumps ?v=, and wires player controls', () => {
  const html = fs.readFileSync(path.join(rootDir, 'index.html'), 'utf8');
  assert.match(html, /rel="preload"\s+as="style"\s+href="https:\/\/fonts\.googleapis\.com\/css2/);
  assert.match(html, /href="styles\.css\?v=\d{8}-r\d+"/);
  assert.match(html, /id="vidCount"/);
  assert.match(html, /id="vidSpeed"/);
  assert.match(html, /id="vidTagToggle"/);
  assert.equal(html.includes('id="vidMinimizeBlob" hidden>↘'), true, '#vidMinimizeBlob must not use obscure 🗗 glyph');
  assert.match(html, /data-active-view/);
  assert.equal(/<script\b[^>]*>\s*\(function/.test(html), false, 'index.html must not keep inline sync script');
  const navShell = fs.readFileSync(path.join(rootDir, 'nav-shell.js'), 'utf8');
  assert.match(navShell, /window\.GDVSetActiveView = setActiveView;/);
  assert.match(navShell, /addEventListener\("popstate", syncViewFromHash\)/);
  assert.match(html, /id="linkInputCard"/);
  for (const script of [
    'video-cache.js',
    'stream-protocol.js',
    'nav-shell.js',
    'app-state.js',
    'personal-sync.js',
    'library-drawer.js',
    'app-core.js',
    'video-runners.js',
    'video-codec.js',
    'video-seek-preview.js',
    'video-trace.js',
    'video-library.js',
    'video-preview-layout.js',
    'video-player.js',
    'drive-explorer.js',
    'media-lightbox.js',
    'collections-alive.js',
    'collection-viewer.js',
  ]) {
    const re = new RegExp('<script[ \\t]+src="' + script.replace(/[.]/g, '[.]') + '[^"]*"[ \\t]+defer></script>');
    assert.match(html, re, script + ' must use defer to avoid blocking HTML parse');
  }
});

test('video-player.js wires #vidCount clip counter, #vidSpeed toggle, and S / J / L shortcuts', () => {
  const src = fs.readFileSync(path.join(rootDir, 'video-player.js'), 'utf8');
  for (const expr of [
    "app.document.getElementById('vidCount')",
    'const SPEED_STEPS = [1, 1.5, 2];',
    "ev.code === 'KeyS'",
    "ev.code === 'KeyJ' || ev.code === 'KeyL'",
  ]) {
    assert.equal(src.includes(expr), true, 'video-player.js must contain ' + expr);
  }
});

test('collection-viewer.js wires in-player quick-tag shortcut (KeyT / Shift+KeyT), ⋯ popover, and recoEsc escaping', () => {
  const src = fs.readFileSync(path.join(rootDir, 'collection-viewer.js'), 'utf8');
  for (const expr of [
    'safeHttpUrl(c.url)', 'safeHttpUrl(c.mega_url)', 'safeHttpUrl(c.od_url)', 'safeHttpUrl(c.mf_url)',
    'recoEsc(safeDriveUrl)', 'recoEsc(safeMegaUrl)', 'recoEsc(safeOdUrl)', 'recoEsc(safeMfUrl)',
    'recoEsc(c.title)', 'recoEsc(c.desc)', 'recoEsc(c.id)',
    'window.GDVCollectionTag', 'ev.code === "KeyT"', 'ev.shiftKey && window.GDVVideo'
  ]) {
    assert.equal(src.includes(expr), true, 'collection-viewer.js must contain ' + expr);
  }
  assert.equal(src.includes("card.querySelector('.coll-more-links')"), true, 'checkLink should mount inside .coll-more-links popover');
});

test('styles.css implements View Switcher, cinema player header, speed/tag styles, and deduplicates mobile bars', () => {
  const css = fs.readFileSync(path.join(rootDir, 'styles.css'), 'utf8');
  assert.match(css, /#pageShell\[data-active-view="collections"\]/);
  assert.match(css, /#pageShell\[data-active-view="browser"\]/);
  assert.match(css, /\.video-modal:not\(\.minimized\)\s+\.video-box\s+\.title-overlay\s*\{[^}]*order:\s*-1;/s);
  assert.match(css, /\.vid-speed-btn\[data-fast="true"\]/);
  assert.match(css, /\.title-overlay\s+\.menu-panel\s*\{[^}]*top:\s*calc\(100% \+ 8px\);\s*bottom:\s*auto;/s);
  assert.match(css, /\.video-modal\s+\.video-title\s*\{[^}]*color:\s*#f7f8f8;/s);
  assert.match(css, /#vidTagToggle\[aria-pressed="true"\]/);
  assert.match(css, /#mobileBar #mbHome,\s*#mobileBar #mbLibrary,\s*#mobileBar #mbSearch\s*\{\s*display:\s*none;/s);
});

test('drive-explorer.js wires permanent Worker session refresh, revoke, and 30-minute cover cache TTL', () => {
  const src = fs.readFileSync(path.join(rootDir, 'drive-explorer.js'), 'utf8');
  assert.match(src, /expires:\s*Date\.now\(\)\s*\+\s*1800000/);
  assert.equal(src.includes("const WORKER_SESSION_KEY = 'gdv_auth_session';"), true);
  assert.equal(src.includes('/auth/exchange'), true);
  assert.equal(src.includes('/auth/refresh'), true);
  assert.equal(src.includes('/auth/revoke'), true);
});

test('drive-explorer.js findFolderCover falls back to 1-level subfolders with supportsAllDrives and sets no-referrer', async () => {
  const src = fs.readFileSync(path.join(rootDir, 'drive-explorer.js'), 'utf8');
  assert.equal(src.includes('img.referrerPolicy = "no-referrer";'), true);
  assert.equal(src.includes('&supportsAllDrives=true&includeItemsFromAllDrives=true'), true);
  const explorerPath = require.resolve(path.join(rootDir, 'drive-explorer.js'));
  const prevWin = global.window;
  try {
    const urls = [];
    const bridge = {
      readPersonalData: () => ({ covers: [], hideCovers: false }),
      accessToken: null,
      apiKey: 'k',
      AbortSignal,
      fetch: async (url) => {
        urls.push(String(url));
        if (urls.length === 1) return { ok: true, json: async () => ({ files: [] }) };
        if (urls.length === 2) return { ok: true, json: async () => ({ files: [{ id: 'subFolder1' }] }) };
        return { ok: true, json: async () => ({ files: [{ mimeType: 'image/jpeg', thumbnailLink: 'https://example.test/sub-cover.jpg' }] }) };
      }
    };
    global.window = { GDVExplorerApi: bridge };
    delete require.cache[explorerPath];
    const api = require(explorerPath);
    const cover = await api.findFolderCover('month7Folder');
    assert.deepEqual(cover, { url: 'https://example.test/sub-cover.jpg', video: false });
    assert.ok(urls[2].includes('subFolder1'));
  } finally {
    if (prevWin === undefined) delete global.window;
    else global.window = prevWin;
  }
});

test('drive-stream-sw.js boundedMediaRange uses BigInt for exact large byte offsets', () => {
  const src = fs.readFileSync(path.join(rootDir, 'drive-stream-sw.js'), 'utf8');
  const match = src.match(/const MEDIA_CHUNK_BYTES = \d+;[\s\S]*?function boundedMediaRange\([\s\S]*?\n\}/);
  assert.ok(match, 'boundedMediaRange definition should exist in drive-stream-sw.js');
  const ctx = {};
  vm.runInNewContext(match[0] + '; this.boundedMediaRange = boundedMediaRange;', ctx);
  assert.equal(ctx.boundedMediaRange('bytes=0-'), 'bytes=0-16777215');
  assert.equal(
    ctx.boundedMediaRange('bytes=9007199254740993-'),
    'bytes=9007199254740993-9007199271518208',
    'large byte offset above Number.MAX_SAFE_INTEGER must remain exact'
  );
  assert.equal(ctx.boundedMediaRange('bytes=0-63'), 'bytes=0-63');
});

test('manifest.webmanifest and index.html PWA tags ship valid PNG icons, GitHub Pages paths, and safe iOS status bar', () => {
  const manifestPath = path.join(rootDir, 'manifest.webmanifest');
  const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
  assert.equal(manifest.id, './');
  assert.equal(manifest.start_url, './index.html');
  assert.equal(manifest.scope, './');
  assert.equal(manifest.display, 'standalone');
  assert.ok(Array.isArray(manifest.icons) && manifest.icons.length >= 2);

  const pngIcon = manifest.icons.find((i) => i.src === 'gdfv-drive-logo-512.png');
  assert.ok(pngIcon, 'manifest must declare raster PNG icon gdfv-drive-logo-512.png');
  assert.equal(pngIcon.type, 'image/png');
  assert.equal(pngIcon.sizes, '512x512');
  assert.equal(pngIcon.purpose, 'any');
  const pngPath = path.join(rootDir, pngIcon.src);
  assert.equal(fs.existsSync(pngPath), true, 'gdfv-drive-logo-512.png must exist on disk');
  const pngBuf = fs.readFileSync(pngPath);
  assert.equal(pngBuf.readUInt32BE(16), 512, 'PNG width must be 512');
  assert.equal(pngBuf.readUInt32BE(20), 512, 'PNG height must be 512');

  const svgIcon = manifest.icons.find((i) => i.src === 'favicon.svg');
  assert.ok(svgIcon, 'manifest should retain favicon.svg');
  assert.equal(fs.existsSync(path.join(rootDir, svgIcon.src)), true);
  assert.equal(String(svgIcon.purpose || '').includes('maskable'), false, 'non-square transparent favicon.svg must not claim maskable');

  const html = fs.readFileSync(path.join(rootDir, 'index.html'), 'utf8');
  assert.match(html, /<link\s+rel="apple-touch-icon"\s+href="gdfv-drive-logo-512\.png"\s*\/>/);
  assert.match(html, /<link\s+rel="manifest"\s+href="manifest\.webmanifest\?v=\d{8}-r\d+"\s*\/>/);
  assert.match(html, /<meta\s+name="apple-mobile-web-app-status-bar-style"\s+content="black"\s*\/>/);
  assert.equal(html.includes('content="black-translucent"'), false, 'avoid black-translucent overlap without body safe-area-inset-top');
  assert.match(html, /src="app-core\.js\?v=\d{8}-r\d+"/);
  assert.match(html, /src="video-library\.js\?v=\d{8}-r\d+"/);
  assert.match(html, /src="drive-explorer\.js\?v=\d{8}-r\d+"/);
  assert.match(html, /src="media-lightbox\.js\?v=\d{8}-r\d+"/);
  assert.match(html, /src="collections-(?:data|alive)\.js\?v=\d{8}-r\d+"/);
});

test('styles.css Solid Explorer shortcuts & search bar enforce framing, font-family, mobile 16px input, touch targets, and focus-visible', () => {
  const css = fs.readFileSync(path.join(rootDir, 'styles.css'), 'utf8');
  assert.match(css, /\.drive-shortcuts\s*\{[^}]*margin-bottom:\s*14px;[^}]*border:\s*1px solid var\(--border\);[^}]*border-radius:\s*var\(--radius-sm\);/s);
  const inputRule = css.match(/\.drive-global-search\s+input\s*\{([^}]*)\}/);
  assert.ok(inputRule, '.drive-global-search input rule must exist');
  assert.match(inputRule[1], /font-family:\s*inherit;/, '#globalDriveSearch input must inherit Thai/UI font');
  assert.equal(/outline:\s*none/.test(inputRule[1]), false, '.drive-global-search input must not strip :focus-visible outline');
  assert.match(css, /\.drive-global-search\s+input:focus-visible\s*\{[^}]*outline:\s*2px solid var\(--accent\);/s);
  const mobileBlock = css.match(/@media\s*\(max-width:\s*680px\)\s*\{[^@]*\.drive-shortcuts[\s\S]*$/);
  assert.ok(mobileBlock, 'Solid Explorer mobile rules must use @media (max-width: 680px)');
  assert.match(mobileBlock[0], /\.drive-shortcuts-pills\s*\{[^}]*scrollbar-width:\s*none;/s);
  assert.match(mobileBlock[0], /\.drive-global-search\s+input\s*\{[^}]*min-height:\s*40px;[^}]*font-size:\s*16px;/s);
  assert.match(mobileBlock[0], /\.drive-shortcut-btn\s*\{[^}]*min-height:\s*40px;/s);
  assert.match(mobileBlock[0], /\.drive-global-search\s+button\s*\{[^}]*min-height:\s*40px;/s);
});

test('nav-shell.js switches views, tracks #/f/ hash navigation, and binds / shortcut', () => {
  const code = fs.readFileSync(path.join(rootDir, 'nav-shell.js'), 'utf8');
  const makeBtn = (name) => {
    const classes = new Set();
    return {
      name,
      classList: { toggle: (cls, force) => { if (force) classes.add(cls); else classes.delete(cls); } },
      hasClass: (cls) => classes.has(cls),
    };
  };
  const railBtns = { home: makeBtn('home'), collections: makeBtn('collections'), browser: makeBtn('browser') };
  const tabBtns = { home: makeBtn('home'), collections: makeBtn('collections'), browser: makeBtn('browser') };
  const listeners = { doc: {}, win: {}, topSearch: {}, collSearch: {}, tabs: {} };
  const scrolls = [];
  let searchFocused = 0;
  let collSearchFocused = 0;
  let searchSelected = 0;
  let activeViewAttr = '';
  let collInputDispatches = 0;
  let openClicks = 0;
  const topSearch = {
    value: '',
    addEventListener(ev, fn) { listeners.topSearch[ev] = fn; },
    focus() { searchFocused++; },
    select() { searchSelected++; }
  };
  const collSearch = {
    value: '',
    addEventListener(ev, fn) { listeners.collSearch[ev] = fn; },
    dispatchEvent(ev) { if (ev && ev.type === 'input') collInputDispatches++; },
    focus() { collSearchFocused++; }
  };
  const driveLink = { value: '' };
  const openBtn = { click() { openClicks++; } };
  const collectionsCard = { scrollIntoView() {} };
  const shell = { setAttribute(k, v) { if (k === 'data-active-view') activeViewAttr = v; } };
  const rail = {
    querySelector(sel) {
      const m = /data-rail-section="([^"]+)"/.exec(sel);
      return m ? railBtns[m[1]] || null : null;
    },
    addEventListener(ev, fn) { listeners.tabs[ev] = fn; }
  };
  const tabs = {
    querySelector(sel) {
      const m = /data-rail-section="([^"]+)"/.exec(sel);
      return m ? tabBtns[m[1]] || null : null;
    },
    addEventListener(ev, fn) { listeners.tabs[ev] = fn; }
  };
  const fontLink = { rel: 'preload' };
  const els = { pageRail: rail, mobileTabs: tabs, pageShell: shell, topSearch, collSearch, driveLink, openBtn, collectionsCard, googleFontsPreload: fontLink };
  const win = {
    addEventListener(ev, fn) { listeners.win[ev] = fn; },
    scrollTo(x, y) { scrolls.push([x, y]); }
  };
  const loc = { hash: '#/f/abc' };
  const doc = {
    getElementById(id) { return els[id] || null; },
    addEventListener(ev, fn) { listeners.doc[ev] = fn; }
  };
  const ctx = { window: win, document: doc, location: loc, URL, Event: function (t) { this.type = t; } };
  vm.createContext(ctx);
  vm.runInContext(code, ctx);

  assert.equal(activeViewAttr, 'browser', 'initial #/f/ hash selects browser view');
  assert.equal(fontLink.rel, 'stylesheet', 'nav-shell promotes preloaded Google Fonts link to stylesheet');
  assert.equal(railBtns.browser.hasClass('on'), true);
  assert.equal(tabBtns.browser.hasClass('on'), true);

  loc.hash = '';
  listeners.win.hashchange();
  assert.equal(activeViewAttr, 'collections', 'leaving #/f/ hash switches back to collections');
  assert.equal(scrolls.length, 1);

  win.GDVSetActiveView('home', true);
  assert.equal(activeViewAttr, 'home', 'GDVSetActiveView switches active view');
  assert.equal(railBtns.home.hasClass('on'), true);
  assert.equal(railBtns.collections.hasClass('on'), false);

  let prevented = false;
  listeners.doc.keydown({ key: '/', target: { tagName: 'DIV' }, preventDefault() { prevented = true; } });
  assert.equal(prevented, true);
  assert.equal(searchFocused, 1);
  assert.equal(searchSelected, 1);

  let slashInInputPrevented = false;
  listeners.doc.keydown({ key: '/', target: { tagName: 'INPUT' }, preventDefault() { slashInInputPrevented = true; } });
  assert.equal(slashInInputPrevented, false, '/ must not hijack typing inside an input');
  assert.equal(searchFocused, 1);

  let cmdKPrevented = false;
  listeners.doc.keydown({ key: 'k', ctrlKey: true, target: { tagName: 'INPUT' }, preventDefault() { cmdKPrevented = true; } });
  assert.equal(cmdKPrevented, true, 'Ctrl+K focuses topSearch even from inside an input');
  assert.equal(searchFocused, 2);
  assert.equal(searchSelected, 2);

  // Regular search keyword still mirrors to #collSearch
  topSearch.value = 'test';
  listeners.topSearch.input();
  assert.equal(collSearch.value, 'test');
  assert.equal(collInputDispatches, 1);

  // Pasting a Google Drive URL must not mirror into #collSearch, and Enter routes to #driveLink + #openBtn
  collSearch.value = '';
  collInputDispatches = 0;
  const driveUrl = 'https://drive.google.com/drive/folders/folder123';
  topSearch.value = driveUrl;
  listeners.topSearch.input();
  assert.equal(collSearch.value, '', 'Drive URL must not pollute #collSearch');
  assert.equal(collInputDispatches, 0);

  let enterPrevented = false;
  listeners.topSearch.keydown({ key: 'Enter', preventDefault() { enterPrevented = true; } });
  assert.equal(enterPrevented, true);
  assert.equal(driveLink.value, driveUrl);
  assert.equal(topSearch.value, '', 'topSearch clears after forwarding Drive URL');
  assert.equal(activeViewAttr, 'browser');
  assert.equal(openClicks, 1);

  // Spoofed URL containing drive.google.com in path must stay in collections search
  topSearch.value = 'https://evil.example/drive.google.com/folders/x';
  listeners.topSearch.keydown({ key: 'Enter', preventDefault() {} });
  assert.equal(openClicks, 1, 'spoofed URL must not trigger #openBtn');
  assert.equal(activeViewAttr, 'collections');

  // Tapping #tabsSearchBtn from browser view switches back to collections and focuses #collSearch
  win.GDVSetActiveView('browser', false);
  assert.equal(activeViewAttr, 'browser');
  listeners.tabs.click({ target: { closest: (sel) => sel === '.mt-btn' ? { id: 'tabsSearchBtn' } : null } });
  assert.equal(activeViewAttr, 'collections', '#tabsSearchBtn switches out of browser view');
  assert.equal(collSearchFocused, 1, '#tabsSearchBtn focuses #collSearch');
});

test('styles.css mobile <=560px prevents #collSort collapse, .coll-row2 clipping, and video .chrome-top overflow', () => {
  const css = fs.readFileSync(path.join(rootDir, 'styles.css'), 'utf8');
  const html = fs.readFileSync(path.join(rootDir, 'index.html'), 'utf8');
  assert.match(html, /<label class="coll-sort"><span class="coll-sort-label">เรียงตาม<\/span> <select id="collSort" aria-label="เรียงตาม">/);
  const collMobile = css.match(/@media \(max-width: 560px\)\s*\{\s*\.coll-toolbar\s*\{[\s\S]*?\n    \}/);
  assert.ok(collMobile, 'mobile collection toolbar media block must exist');
  assert.equal(/\.coll-sort\s*\{[^}]*font-size:\s*0/.test(collMobile[0]), false, '.coll-sort must not set font-size:0 that leaks into #collSort');
  assert.match(collMobile[0], /\.coll-sort-label\s*\{[^}]*clip:rect\(0,0,0,0\)/);
  assert.match(collMobile[0], /#collSort\s*\{[^}]*font-size:12\.5px;/);
  assert.match(collMobile[0], /\.coll-row2\s*\{[^}]*flex-wrap:wrap;[^}]*overflow:visible;/);
  const chromeMobile = css.match(/@media \(max-width: 560px\)\s*\{\s*\.video-modal:not\(\.minimized\) \.video-box \.chrome-top\s*\{[\s\S]*?\n\}/);
  assert.ok(chromeMobile, 'mobile video chrome media block must exist');
  assert.match(chromeMobile[0], /flex-wrap:\s*wrap;/);
  assert.match(chromeMobile[0], /\.chrome-btn\s*\{[^}]*width:\s*31px;/s);
  assert.match(chromeMobile[0], /\.chrome-top \.media-nav\s*\{[^}]*width:\s*28px;/s);
  assert.match(chromeMobile[0], /\.vid-speed-btn\s*\{[^}]*margin-left:\s*auto;/s);
});

test('styles.css Portrait Theater Mode is desktop-scoped, wraps controls, and fits short viewports', () => {
  const css = fs.readFileSync(path.join(rootDir, 'styles.css'), 'utf8');
  const portraitBlock = css.match(/@media \(min-width: 681px\)\s*\{\s*\.video-modal:not\(\.minimized\) \.video-box:not\(:fullscreen\):not\(\.pseudo-fullscreen\):has\(\.ratio\[data-orientation="portrait"\]\)[\s\S]*?\n    \}/);
  assert.ok(portraitBlock, 'Portrait Theater Mode must be scoped inside @media (min-width: 681px)');
  assert.match(portraitBlock[0], /max-width:\s*clamp\(480px,\s*44vw,\s*560px\);/);
  assert.match(portraitBlock[0], /\.chrome-top\s*\{[^}]*flex-wrap:\s*wrap;/s);
  const allHasPortrait = css.match(/\.video-box:not\(:fullscreen\):not\(\.pseudo-fullscreen\):has\(\.ratio\[data-orientation="portrait"\]\)/g) || [];
  const scopedHasPortrait = portraitBlock[0].match(/\.video-box:not\(:fullscreen\):not\(\.pseudo-fullscreen\):has\(\.ratio\[data-orientation="portrait"\]\)/g) || [];
  assert.equal(allHasPortrait.length, scopedHasPortrait.length, 'no unscoped Portrait Theater rule may override mobile <=560px');
  assert.match(css, /\.video-box \.ratio\[data-orientation="portrait"\]\s*\{[^}]*max-height:\s*min\(calc\(94dvh - 124px\),\s*820px\);/s);
});

test('collection-viewer.js includes game content chip inside CONTENT_CHIPS', () => {
  const src = fs.readFileSync(path.join(rootDir, 'collection-viewer.js'), 'utf8');
  assert.match(src, /const CONTENT_CHIPS\s*=\s*\[[\s\S]*?\{value:"game",\s*label:"เกม"\}/);
});

test('size sorting keeps unknown sizes last, formats card size badges, and bumps cache buster', () => {
  const vm = require('node:vm');
  const html = fs.readFileSync(path.join(rootDir, 'index.html'), 'utf8');
  const src = fs.readFileSync(path.join(rootDir, 'collection-viewer.js'), 'utf8');
  assert.ok(html.includes('<option value="size-desc">ขนาดไฟล์ (ใหญ่→เล็ก)</option>'));
  assert.ok(html.includes('<option value="size-asc">ขนาดไฟล์ (เล็ก→ใหญ่)</option>'));
  assert.ok(html.includes('collections-alive.js?v=20261229-r3'));
  assert.ok(html.includes('collection-viewer.js?v=20261229-r2'));

  const cmpStart = src.indexOf('function cmpSize(');
  const fmtStart = src.indexOf('function fmtCollSize(');
  const sortLine = src.indexOf('filtered.sort(', fmtStart);
  assert.ok(cmpStart >= 0 && fmtStart > cmpStart && sortLine > fmtStart, 'cmpSize and fmtCollSize must exist');
  const ctx = {};
  vm.createContext(ctx);
  vm.runInContext(src.slice(cmpStart, sortLine), ctx);

  const sample = [{ id: 'big', size: 36725311307 }, { id: 'none', size: null }, { id: 'small', size: 71532734 }, { id: 'zero', size: 0 }];
  const desc = sample.slice().sort((a, b) => ctx.cmpSize(a, b, false)).map(x => x.id);
  const asc = sample.slice().sort((a, b) => ctx.cmpSize(a, b, true)).map(x => x.id);
  assert.deepEqual(desc.slice(0, 2), ['big', 'small'], 'size-desc places known sizes largest first before unknown');
  assert.deepEqual(asc.slice(0, 2), ['small', 'big'], 'size-asc places known sizes smallest first before unknown');
  assert.equal(ctx.fmtCollSize(71532734), '68.2 MB');
  assert.equal(ctx.fmtCollSize(36725311307), '34.2 GB');
  assert.ok(src.includes('coll-size-badge'), 'collection cards render size badge');
});
