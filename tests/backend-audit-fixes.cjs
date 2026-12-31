const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const http = require('node:http');
const path = require('node:path');
const vm = require('node:vm');
const { spawn } = require('node:child_process');

const ROOT = path.join(__dirname, '..');
const { createPersonalSync } = require(path.join(ROOT, 'personal-sync.js'));
const { atomicWriteFileSync } = require(path.join(ROOT, 'tools', 'collection_data.js'));

test('personal-sync serializes concurrent pushes without creating duplicate files and merges before overwrite', async () => {
  const prevFetch = global.fetch;
  try {
    const files = [];
    const contents = new Map();
    let seq = 1;
    const seenSignals = [];
    global.fetch = async (url, opts = {}) => {
      const u = String(url);
      const method = opts.method || 'GET';
      seenSignals.push(Boolean(opts.signal));
      if (method === 'GET' && u.includes('spaces=appDataFolder')) {
        return new Response(JSON.stringify({ files: files.map(f => ({ id: f.id, modifiedTime: '2026-12-31T00:00:00Z' })) }), { status: 200 });
      }
      if (method === 'POST' && u.includes('spaces=appDataFolder')) {
        await new Promise(r => setTimeout(r, 15));
        const id = 'sync-file-' + (seq++);
        files.push({ id });
        contents.set(id, null);
        return new Response(JSON.stringify({ id }), { status: 200 });
      }
      if (method === 'GET' && u.includes('alt=media')) {
        const fid = decodeURIComponent(/\/files\/([^?]+)/.exec(u)[1]);
        return new Response(JSON.stringify(contents.get(fid) || {}), { status: 200 });
      }
      if (method === 'PATCH' && u.includes('uploadType=media')) {
        const fid = decodeURIComponent(/\/files\/([^?]+)/.exec(u)[1]);
        contents.set(fid, JSON.parse(opts.body));
        return new Response(JSON.stringify({ id: fid }), { status: 200 });
      }
      return new Response('not found', { status: 404 });
    };

    const makeStore = (init) => {
      const m = new Map(Object.entries(init));
      return { lsGet: k => (m.has(k) ? m.get(k) : null), lsSet: (k, v) => m.set(k, String(v)), lsRemove: k => m.delete(k) };
    };
    const tabA = createPersonalSync({ ...makeStore({ gdv_favorites: JSON.stringify([{ id: 'favA', name: 'A' }]) }), getAccessToken: () => 'tok', renderPersonalLibrary: () => {} });
    const tabB = createPersonalSync({ ...makeStore({ gdv_favorites: JSON.stringify([{ id: 'favB', name: 'B' }]) }), getAccessToken: () => 'tok', renderPersonalLibrary: () => {} });
    await Promise.all([tabA.pushPersonalSync(true), tabB.pushPersonalSync(true)]);

    assert.equal(files.length, 1, 'concurrent empty-remote pushes must create only one sync file');
    const favIds = (contents.get(files[0].id).favorites || []).map(x => x.id).sort();
    assert.deepEqual(favIds, ['favA', 'favB'], 'pull-before-push merge must preserve updates from both tabs');
    assert.ok(seenSignals.every(Boolean), 'every personal-sync fetch must attach timeout AbortSignal');
  } finally {
    global.fetch = prevFetch;
  }
});

test('collection-viewer tagPushMerged lists before creating, validates Thai BE dates, and tie-breaks deterministically', async () => {
  const viewerSrc = fs.readFileSync(path.join(ROOT, 'collection-viewer.js'), 'utf8');

  // 1. tagPushMerged lists before POST when tagFileId is null
  const tagStart = viewerSrc.indexOf('var tagPushInFlight=null;');
  const tagEnd = viewerSrc.indexOf('function tagSchedulePush(');
  let listCalls = 0, postCalls = 0, patchedId = null;
  const tagFn = new Function('fetch', 'localStorage', 'tagOverrides', 'tagFileId', 'TAG_NAME', 'TAG_FILE_LS', 'clearTagFileId', viewerSrc.slice(tagStart, tagEnd) + '; return tagPushMerged;')(
    async (url, opts = {}) => {
      const u = String(url);
      if ((opts.method || 'GET') === 'POST') { postCalls++; return new Response(JSON.stringify({ id: 'dup' }), { status: 200 }); }
      if (u.includes('uploadType=media')) { patchedId = /\/files\/([^?]+)/.exec(u)[1]; return new Response('{}', { status: 200 }); }
      listCalls++;
      return new Response(JSON.stringify({ files: [{ id: 'existing-tags-id' }] }), { status: 200 });
    },
    { setItem() {} },
    { a: { s: 1, t: 1 } },
    null,
    'gdv-tags.json',
    'gdv_tags_fileid',
    () => {}
  );
  assert.equal(await tagFn('tok'), true);
  assert.equal(listCalls, 1, 'tagPushMerged must query existing remote file before POST');
  assert.equal(postCalls, 0, 'tagPushMerged must reuse existing remote file instead of creating duplicate');
  assert.equal(patchedId, 'existing-tags-id');

  // 2. dateKey validates real calendar leap years and century rollover
  const dkStart = viewerSrc.indexOf('function dateKey(d){');
  const dkEnd = viewerSrc.indexOf('\n  }', dkStart) + 4;
  const dkCtx = {};
  vm.createContext(dkCtx);
  vm.runInContext(viewerSrc.slice(dkStart, dkEnd), dkCtx);
  assert.equal(dkCtx.dateKey('29.2.67'), 25670229, '2024 leap year 29 Feb is valid');
  assert.equal(dkCtx.dateKey('29.2.69'), 0, '2026 non-leap year 29 Feb must be rejected');
  assert.ok(dkCtx.dateKey('1.1.00') > dkCtx.dateKey('31.12.99'), 'century rollover 2600 must sort newer than 2599');

  // 3. filtered.sort produces identical order on forward and reversed tied fixtures
  const sortLine = viewerSrc.split(/\r?\n/).find(l => l.trim().startsWith('filtered.sort(function(a,b){'));
  assert.ok(sortLine, 'filtered.sort line exists');
  const makeBase = () => Array.from({ length: 8 }, (_, i) => ({
    id: 'item-' + String(i + 1).padStart(2, '0'),
    dead: false, date: '15.8.69', size: 1000, title: 'คลิป', category: ['hd1080']
  }));
  const runSort = (arr) => {
    const ctx = {
      filtered: arr.slice(), sortMode: 'newest', activeSource: 'all',
      sourceTier: () => 2, qualityRank: () => 3, cmpSize: () => 0, dateKey: dkCtx.dateKey
    };
    vm.createContext(ctx);
    vm.runInContext(sortLine, ctx);
    return ctx.filtered.map(x => x.id);
  };
  assert.deepEqual(runSort(makeBase()), runSort(makeBase().reverse()), 'tied items must sort deterministically by id');

  // 4. Polling timer has cleanup handler
  assert.match(viewerSrc, /clearInterval\(tagPollTimer\)/);
  assert.match(viewerSrc, /document\.hidden/);
});

test('drive-stream-sw uses BigInt range math and per-file aheadByFile prefetch map', () => {
  const swSrc = fs.readFileSync(path.join(ROOT, 'drive-stream-sw.js'), 'utf8');
  assert.match(swSrc, /const aheadByFile = new Map\(\);/);
  assert.match(swSrc, /BigInt\(requestedBound\[1\]\)/);
  assert.doesNotMatch(swSrc, /let ahead = null;/);
  assert.match(swSrc, /const bStart = BigInt\(start\);/);
});

test('dev_server sets nosniff and shuts down gracefully on SIGTERM', async () => {
  const { EventEmitter } = require('node:events');
  const { attachGracefulShutdown } = require(path.join(ROOT, 'tools', 'dev_server.js'));

  // Unit-verify signal handler closes server cleanly and exits 0 (POSIX & Windows).
  const fakeProc = new EventEmitter();
  let closeCalls = 0;
  const exitCodes = [];
  const fakeServer = { close(cb) { closeCalls++; cb(); } };
  attachGracefulShutdown(fakeServer, fakeProc, code => exitCodes.push(code));
  fakeProc.emit('SIGTERM');
  fakeProc.emit('SIGINT'); // duplicate signal must be ignored once shutting down
  assert.equal(closeCalls, 1, 'server.close must be invoked once on shutdown');
  assert.deepEqual(exitCodes, [0], 'graceful shutdown must exit 0 after server.close');

  const port = 19100 + Math.floor(Math.random() * 400);
  const child = spawn(process.execPath, [path.join(ROOT, 'tools', 'dev_server.js'), String(port)], { stdio: ['ignore', 'pipe', 'pipe'] });
  await new Promise((resolve, reject) => {
    const t = setTimeout(() => reject(new Error('start timeout')), 4000);
    child.stdout.on('data', d => { if (String(d).includes('Server running')) { clearTimeout(t); resolve(); } });
    child.on('exit', c => { clearTimeout(t); reject(new Error('exited early ' + c)); });
  });
  const res = await new Promise((resolve, reject) => {
    http.get({ host: '127.0.0.1', port, path: '/index.html' }, r => { r.resume(); resolve(r); }).on('error', reject);
  });
  assert.equal(res.statusCode, 200);
  assert.equal(res.headers['x-content-type-options'], 'nosniff');
  child.kill('SIGTERM');
  const exit = await new Promise(resolve => child.on('exit', (code, sig) => resolve({ code, sig })));
  if (process.platform !== 'win32') {
    assert.equal(exit.code, 0, 'dev_server must exit 0 gracefully on SIGTERM');
  }
});

test('manifests, IaC, CI guards, atomic helper, and operations runbook exist', () => {
  assert.equal(typeof atomicWriteFileSync, 'function');
  const pkg = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8'));
  assert.equal(pkg.private, true);
  assert.ok(fs.existsSync(path.join(ROOT, 'requirements.txt')));
  const wrangler = fs.readFileSync(path.join(ROOT, 'wrangler.toml'), 'utf8');
  assert.match(wrangler, /main\s*=\s*"cloudflare-drive-worker\.mjs"/);
  const yml = fs.readFileSync(path.join(ROOT, '.github', 'workflows', 'daily-drive-check.yml'), 'utf8');
  assert.match(yml, /concurrency:\s*\r?\n\s*group:\s*daily-drive-check/);
  assert.match(yml, /timeout-minutes:\s*20/);
  assert.ok(fs.existsSync(path.join(ROOT, 'docs', 'operations-runbook.md')));
});
