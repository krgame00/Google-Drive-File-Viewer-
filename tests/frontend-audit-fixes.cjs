const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const http = require('node:http');
const zlib = require('node:zlib');

const root = path.join(__dirname, '..');
const html = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
const css = fs.readFileSync(path.join(root, 'styles.css'), 'utf8');
const manifest = JSON.parse(fs.readFileSync(path.join(root, 'manifest.webmanifest'), 'utf8'));
const navShell = fs.readFileSync(path.join(root, 'nav-shell.js'), 'utf8');
const appCore = fs.readFileSync(path.join(root, 'app-core.js'), 'utf8');
const collViewer = fs.readFileSync(path.join(root, 'collection-viewer.js'), 'utf8');
const personalSync = fs.readFileSync(path.join(root, 'personal-sync.js'), 'utf8');
const libraryDrawer = fs.readFileSync(path.join(root, 'library-drawer.js'), 'utf8');
const { createDevServer } = require(path.join(root, 'tools', 'dev_server.js'));

test('index.html exposes landmarks, h1, skip link, button railLogo, empty toast live region, dialog roles, and SEO meta', () => {
  assert.match(html, /<a class="skip-link" href="#pageMain">/);
  assert.match(html, /<main class="page-main" id="pageMain">/);
  assert.match(html, /<h1 class="sr-only">Google Drive File Viewer<\/h1>/);
  assert.match(html, /<button type="button" class="rail-logo" id="railLogo"/);
  assert.match(html, /<div class="toast" id="toast" role="status" aria-live="polite" aria-atomic="true"><\/div>/);
  assert.match(html, /<div class="lightbox" id="lightbox" role="dialog" aria-modal="true" aria-labelledby="lbTitle"/);
  assert.match(html, /<div class="video-modal" id="videoModal" role="dialog" aria-modal="true" aria-labelledby="vidTitle"/);
  assert.match(html, /<video id="vidPlayer" controls controlsList="nofullscreen"/);
  assert.match(html, /<meta name="description"/);
  assert.match(html, /<link rel="canonical"/);
  assert.match(html, /property="og:title"/);
  assert.equal(/<div class="home-shelves" id="homeShelves" hidden>/.test(html), false, '#homeShelves starts visible-empty to reserve CLS height');
  assert.match(html, /<div class="rail-foot"[^>]*>v20261231<\/div>/);
});

test('styles.css fixes .state-box > svg, duplicate spin, print rules, light contrast, z-index tokens, and mobile kbd hiding', () => {
  assert.match(css, /\.state-box > svg\s*\{/);
  assert.equal((css.match(/@keyframes\s+spin/g) || []).length, 1, 'duplicate @keyframes spin removed');
  assert.match(css, /@media print\s*\{/);
  assert.match(css, /--z-drawer:\s*999;/);
  assert.match(css, /--success:\s*#047857;/);
  assert.match(css, /--badge-warn-text:\s*#92400e;/);
  assert.match(css, /--danger:\s*#b91c1c;/);
  assert.match(css, /\.top-search-kbd\s*\{\s*display:\s*none;/);
});

test('manifest.webmanifest matches index.html theme-color #0b0c0f', () => {
  const htmlTheme = (html.match(/name="theme-color" content="([^"]+)"/) || [])[1];
  assert.equal(htmlTheme, '#0b0c0f');
  assert.equal(manifest.theme_color, htmlTheme);
  assert.equal(manifest.background_color, htmlTheme);
});

test('JS modules defer mirror sync, guard smooth-scroll for reduced motion, use <p> in empty watch-later, and manage drawer focus', () => {
  assert.match(navShell, /syncTopFromCollDeferred/);
  assert.match(navShell, /prefers-reduced-motion: reduce/);
  assert.match(appCore, /scrollBehaviorPref/);
  assert.match(appCore, /showLinkError\(false\)/);
  assert.match(collViewer, /function scrollBehavior\(\)/);
  assert.match(collViewer, /<h2 class="shelf-month">/);
  assert.match(personalSync, /createElement\("p"\)/);
  assert.match(libraryDrawer, /drawerFocusable/);
  assert.match(libraryDrawer, /lastDrawerFocus/);
});

test('dev_server.js serves gzip for compressible assets when requested', async () => {
  const server = createDevServer(root);
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address();
  try {
    const res = await new Promise((resolve, reject) => {
      const req = http.request({ host: '127.0.0.1', port, path: '/styles.css', headers: { 'Accept-Encoding': 'gzip' } }, r => {
        const chunks = [];
        r.on('data', c => chunks.push(c));
        r.on('end', () => resolve({ status: r.statusCode, headers: r.headers, body: Buffer.concat(chunks) }));
      });
      req.on('error', reject);
      req.end();
    });
    assert.equal(res.status, 200);
    assert.equal(res.headers['content-encoding'], 'gzip');
    const inflated = zlib.gunzipSync(res.body).toString('utf8');
    assert.match(inflated, /--z-drawer:/);
    assert.ok(res.body.length < inflated.length * 0.4, 'gzip significantly compresses styles.css');
  } finally {
    server.close();
  }
});
