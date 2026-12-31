// Only handles media requests. No offline cache and no persisted credentials.
// The wire contract and the head-cache key derivation live in stream-protocol.js
// (shared with the page); a failed import aborts the update so the old SW keeps
// serving — version tolerance is fail-closed, never half-updated.
'use strict';
if (typeof importScripts === 'function') importScripts('stream-protocol.js?v=20261104-r1');
if (typeof GDVStreamProtocol === 'undefined') throw new Error('drive-stream-sw requires stream-protocol.js');
self.addEventListener('install', event => event.waitUntil(self.skipWaiting()));
self.addEventListener('activate', event => event.waitUntil(self.clients.claim()));
self.addEventListener('fetch', event => {
  const url = new URL(event.request.url);
  const endpoint = new URL('__drive_stream', self.registration.scope);
  if (url.origin === endpoint.origin && url.pathname === endpoint.pathname) {
    event.respondWith(streamFile(event, url.searchParams.get('id'), url.searchParams.get('attempt')));
  }
});

function failure(status) {
  return new Response('Video stream unavailable', {status, headers: {
    'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store'
  }});
}

const MEDIA_CHUNK_BYTES = 16777216;
function boundedMediaRange(range, chunkBytes = MEDIA_CHUNK_BYTES) {
  const open = range && range.match(/^bytes=(\d{1,20})-$/i);
  if (!open) return range;
  const start = BigInt(open[1]);
  return 'bytes=' + start + '-' + (start + BigInt(chunkBytes) - 1n);
}
// Prefetched next chunk per file (LRU up to 8 files); lost if the worker restarts.
const MAX_AHEAD_FILES = 8;
const aheadByFile = new Map();
function abortAheadFor(fileId) {
  const entry = aheadByFile.get(fileId);
  if (!entry) return;
  aheadByFile.delete(fileId);
  if (entry.guard) clearTimeout(entry.guard);
  entry.controller.abort();
  if (entry.promise) {
    entry.promise.then(function (res) {
      if (res && res.body) res.body.cancel().catch(function () {});
    }).catch(function () {});
  }
}
// Set by a page control message when the media element rejected a served
// response that a plain token fetch proved fine — skip the head cache then.
const HEAD_BYPASS_TTL_MS = 600000;
const HEAD_BYPASS_MAX_FILES = 64;
const headServeBlockedByFile = new Map();
let headServeBlockedAllUntil = 0;
function isHeadServeBlocked(id) {
  const now = Date.now();
  if (now < headServeBlockedAllUntil) return true;
  if (!id || !headServeBlockedByFile.has(id)) return false;
  if (now < headServeBlockedByFile.get(id)) return true;
  headServeBlockedByFile.delete(id);
  return false;
}
function blockHeadServe(id) {
  const until = Date.now() + HEAD_BYPASS_TTL_MS;
  if (typeof id === 'string' && /^[\w-]{1,200}$/.test(id)) {
    if (headServeBlockedByFile.has(id)) headServeBlockedByFile.delete(id);
    headServeBlockedByFile.set(id, until);
    if (headServeBlockedByFile.size > HEAD_BYPASS_MAX_FILES) {
      headServeBlockedByFile.delete(headServeBlockedByFile.keys().next().value);
    }
    return;
  }
  headServeBlockedAllUntil = until;
}
// Files whose source answered with a usable length stream in parallel (LRU up to 10 files).
let parallelOk = null;
let parallelTotal = null;
const parallelFiles = new Map();
function rememberParallelFile(id, total) {
  parallelOk = id;
  parallelTotal = total;
  if (parallelFiles.has(id)) parallelFiles.delete(id);
  parallelFiles.set(id, total);
  if (parallelFiles.size > 10) parallelFiles.delete(parallelFiles.keys().next().value);
}
async function fetchParallelChunk(id, start, end, token, signal) {
  // Split one bounded interval into four sub-intervals fetched in parallel
  // using BigInt arithmetic so offsets above 2^53 stay exact.
  const bStart = BigInt(start);
  const bEnd = BigInt(end);
  const total = bEnd - bStart + 1n;
  if (total < 4n) return null;
  const part = total / 4n;
  const ranges = [];
  for (let i = 0n; i < 4n; i++) {
    const s = bStart + i * part;
    ranges.push([s, i === 3n ? bEnd : s + part - 1n]);
  }
  let responses;
  try {
    responses = await Promise.all(ranges.map(function (pair) {
      return fetch('https://www.googleapis.com/drive/v3/files/' + encodeURIComponent(id) + '?alt=media', {
        method: 'GET', credentials: 'omit', cache: 'no-store', redirect: 'error', signal: signal,
        headers: new Headers({Authorization: 'Bearer ' + token, Range: 'bytes=' + pair[0] + '-' + pair[1]})
      });
    }));
  } catch (_) { return null; }
  for (let i = 0; i < responses.length; i++) {
    const res = responses[i];
    const actual = res.ok && res.status === 206 ? (res.headers.get('Content-Range') || '').match(/^bytes (\d+)-(\d+)\/(\d+|\*)$/i) : null;
    const actualStart = actual ? BigInt(actual[1]) : -1n;
    const actualEnd = actual ? BigInt(actual[2]) : -1n;
    if (!actual || actualStart !== ranges[i][0] || actualEnd < actualStart || actualEnd > ranges[i][1] || (i < ranges.length - 1 && actualEnd !== ranges[i][1])) {
      for (const other of responses) if (other.body) other.body.cancel().catch(function () {});
      return null;
    }
  }
  let delivered = 0n, known = true, fileTotal = null;
  for (const res of responses) {
    const lengthHeader = res.headers.get('Content-Length');
    if (lengthHeader !== null && /^\d+$/.test(lengthHeader.trim())) delivered += BigInt(lengthHeader.trim());
    else known = false;
    const headerTotal = (res.headers.get('Content-Range') || '').match(/^bytes \d+-\d+\/(\d+|\*)$/i);
    if (headerTotal && headerTotal[1] !== '*') fileTotal = BigInt(headerTotal[1]);
  }
  if (!known || delivered === 0n) { for (const res of responses) if (res.body) res.body.cancel().catch(function () {}); return null; }
  const type = responses[responses.length - 1].headers.get('Content-Type') || 'application/octet-stream';
  const stop = bStart + delivered - 1n;
  const compositeRange = 'bytes ' + bStart + '-' + stop + '/' + (fileTotal !== null && fileTotal > stop ? fileTotal.toString() : '*');
  const readers = responses.map(function (res) { return res.body.getReader(); });
  let index = 0;
  const stream = new ReadableStream({
    async pull(controller) {
      while (index < readers.length) {
        const chunk = await readers[index].read();
        if (chunk.done) { index++; continue; }
        controller.enqueue(chunk.value);
        return;
      }
      controller.close();
    },
    cancel() { for (const reader of readers) reader.cancel().catch(function () {}); }
  });
  const headers = new Headers({'Cache-Control': 'no-store', 'Content-Type': type, 'Content-Range': compositeRange, 'Accept-Ranges': 'bytes', 'Content-Length': delivered.toString()});
  return new Response(stream, {status: 206, headers: headers});
}

// Head-start cache: the opening chunk of each streamed file, so re-opens and
// seeks back into the first seconds start from disk instead of Google. This
// worker is the cache's SOLE writer AND sole sweeper — the page only asks via
// protocol messages and never enumerates it, so no second key derivation exists
// to drift (the head-payload-wipe bug class is unrepresentable by ownership).
const HEAD_BUDGET_BYTES = 536870912;
const HEAD_MAX_ENTRIES = 32;
const HEAD_TTL_MS = 30 * 86400000;
async function readHead(id, ctx) {
  try {
    const cache = await caches.open(GDVStreamProtocol.HEAD_CACHE_NAME);
    const key = GDVStreamProtocol.headCacheUrl(ctx.scope, id, self.registration.scope);
    const metaRes = await cache.match(key + '/meta');
    const payloadRes = await cache.match(key);
    if (!metaRes || !payloadRes) {
      // Ghost self-heal: a meta without its payload counts in stats but serves
      // nothing; delete the pair so stats stay truthful.
      if (metaRes && !payloadRes) { await cache.delete(key); await cache.delete(key + '/meta'); }
      return null;
    }
    const record = await metaRes.json();
    const stale = !record || !Number.isFinite(record.size) || record.size <= 0
      || (Number(ctx.size) > 0 && String(record.total || '') !== String(ctx.size))
      || (ctx.modifiedTime && record.modifiedTime && ctx.modifiedTime !== record.modifiedTime)
      || (Date.now() - Number(record.at) > HEAD_TTL_MS);
    if (stale) { await cache.delete(key); await cache.delete(key + '/meta'); return null; }
    const blob = await payloadRes.blob();
    if (!blob.size) { await cache.delete(key); await cache.delete(key + '/meta'); return null; }
    // LRU by use: refresh the timestamp of records not touched for a minute so
    // frequently served heads survive trim; recent ones skip the write.
    if (Date.now() - Number(record.at) > 60000) {
      record.at = Date.now();
      await cache.put(key + '/meta', new Response(JSON.stringify(record), {headers: {'Content-Type': 'application/json'}}));
    }
    return {blob: blob, total: String(record.total || ''), type: String(record.type || '')};
  } catch (_) { return null; }
}
async function writeHead(id, ctx, bodySource, info) {
  try {
    const blob = bodySource instanceof Blob ? bodySource : await new Response(bodySource).blob();
    if (!blob.size) return false;
    const cache = await caches.open(GDVStreamProtocol.HEAD_CACHE_NAME);
    const key = GDVStreamProtocol.headCacheUrl(ctx.scope, id, self.registration.scope);
    const meta = {key: GDVStreamProtocol.headCacheKey(ctx.scope, id), size: blob.size, modifiedTime: ctx.modifiedTime || '', total: String(info.total || ''), type: String(info.type || ''), at: Date.now()};
    await cache.put(key, new Response(blob));
    await cache.put(key + '/meta', new Response(JSON.stringify(meta), {headers: {'Content-Type': 'application/json'}}));
    await trimHeads(cache);
    return true;
  } catch (_) { return false; }
}
async function trimHeads(cache) {
  try {
    const keys = await cache.keys();
    const metaUrls = [], records = [];
    for (const request of keys) {
      if (!request.url.endsWith('/meta')) continue;
      const payloadUrl = request.url.slice(0, -'/meta'.length);
      try {
        const res = await cache.match(request);
        const record = await res.json();
        if (record && record.key && Number.isFinite(record.size) && record.size > 0) { records.push(record); metaUrls.push(payloadUrl); }
        else { await cache.delete(request); await cache.delete(payloadUrl); }
      } catch (_) { await cache.delete(request); await cache.delete(payloadUrl); }
    }
    const payloadUrls = new Set(metaUrls);
    for (const request of keys) {
      if (!request.url.endsWith('/meta') && !payloadUrls.has(request.url)) await cache.delete(request);
    }
    const entries = records.map((record, i) => ({at: Number(record.at) || 0, payload: metaUrls[i], meta: metaUrls[i] + '/meta', size: record.size})).sort((a, b) => a.at - b.at);
    let total = entries.reduce((sum, entry) => sum + entry.size, 0);
    let count = entries.length;
    for (const entry of entries) {
      if (total <= HEAD_BUDGET_BYTES && count <= HEAD_MAX_ENTRIES) break;
      await cache.delete(entry.payload);
      await cache.delete(entry.meta);
      total -= entry.size;
      count--;
    }
  } catch (_) {}
}
function serveHeadRange(head, requestedBound) {
  const reqStart = BigInt(requestedBound[1]);
  const reqEnd = BigInt(requestedBound[2]);
  const headEnd = BigInt(head.blob.size - 1);
  if (reqEnd < reqStart || reqStart > headEnd) return null;
  const sliceEnd = reqEnd < headEnd ? reqEnd : headEnd;
  const total = /^\d+$/.test(head.total) && BigInt(head.total) > sliceEnd ? head.total : '*';
  const type = head.type || 'video/mp4';
  const headers = new Headers({
    'Cache-Control': 'no-store', 'Content-Type': type,
    'Content-Range': 'bytes ' + reqStart + '-' + sliceEnd + '/' + total,
    'Accept-Ranges': 'bytes', 'Content-Length': (sliceEnd - reqStart + 1n).toString()
  });
  const body = head.blob.slice(Number(reqStart), Number(sliceEnd + 1n), type);
  return {sliceEnd: sliceEnd.toString(), response: new Response(body, {status: 206, headers: headers})};
}
function scheduleAheadChunk(id, token, nextStart) {
  const bStart = BigInt(nextStart);
  const existing = aheadByFile.get(id);
  if (existing && existing.start !== bStart) abortAheadFor(id);
  if (aheadByFile.has(id)) return;
  if (aheadByFile.size >= MAX_AHEAD_FILES) {
    abortAheadFor(aheadByFile.keys().next().value);
  }
  const controller = new AbortController();
  const entry = {id: id, start: bStart, controller: controller, guard: null, promise: null};
  aheadByFile.set(id, entry);
  entry.guard = setTimeout(function () {
    if (aheadByFile.get(id) === entry) { aheadByFile.delete(id); controller.abort(); }
  }, 120000);
  const end = bStart + BigInt(MEDIA_CHUNK_BYTES) - 1n;
  const activeParallel = parallelOk === id || parallelFiles.has(id);
  const activeTotal = parallelFiles.has(id) ? parallelFiles.get(id) : (parallelOk === id ? parallelTotal : null);
  const nextReachesEnd = activeTotal !== null && end >= activeTotal;
  entry.promise = (activeParallel && !nextReachesEnd
    ? fetchParallelChunk(id, bStart, end, token, controller.signal)
    : fetch('https://www.googleapis.com/drive/v3/files/' + encodeURIComponent(id) + '?alt=media', {
        method: 'GET', credentials: 'omit', cache: 'no-store', redirect: 'error', signal: controller.signal,
        headers: new Headers({Authorization: 'Bearer ' + token, Range: 'bytes=' + bStart + '-' + end})
      })
  ).then(function (res) { clearTimeout(entry.guard); return res; }, function () { clearTimeout(entry.guard); return null; });
}

function requestToken(clients, id) {
  // The page may attach stream metadata (scope/size/modifiedTime/heads) to the
  // token reply so the worker can validate and serve the cached head chunk.
  return new Promise(resolve => {
    let settled = false, pending = clients.length;
    const ports = [];
    const finish = data => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      for (const port of ports) port.close();
      const token = data && typeof data.token === 'string' && data.token.length ? data.token : null;
      resolve(token ? {
        token: token,
        scope: data && typeof data.scope === 'string' && data.scope.length <= 200 ? data.scope : null,
        size: data ? Number(data.size) || 0 : 0,
        modifiedTime: data && typeof data.modifiedTime === 'string' ? data.modifiedTime.slice(0, 100) : '',
        heads: !!(data && data.heads === true)
      } : null);
    };
    const timer = setTimeout(() => finish(null), 3000);
    // A non-playing tab answers null; wait for the playing tab's valid token.
    for (const client of clients) {
      const channel = new MessageChannel();
      ports.push(channel.port1);
      let answered = false;
      const reply = data => {
        if (answered || settled) return;
        answered = true;
        const normalized = GDVStreamProtocol.normalizeTokenReply(data);
        if (normalized) finish(normalized);
        else if (--pending === 0) finish(null);
      };
      channel.port1.onmessage = event => reply(event.data);
      try { client.postMessage({type: 'drive-stream-token', id}, [channel.port2]); }
      catch (_) { channel.port2.close(); reply(null); }
    }
    if (!clients.length) finish(null);
  });
}

async function streamFile(event, id, attempt) {
  const request = event.request;
  if (!['GET', 'HEAD'].includes(request.method)) return failure(405);
  if (!id || !/^[\w-]{1,200}$/.test(id)) return failure(400);
  try {
    // Media element requests can arrive without a clientId (observed on Brave),
    // so ask every in-scope window client; the page only answers for the file
    // it is currently playing, which keeps the handshake scoped.
    const targets = [];
    const primary = event.clientId && await self.clients.get(event.clientId);
    if (primary && primary.url.startsWith(self.registration.scope)) targets.push(primary);
    if (!targets.length) {
      const all = await self.clients.matchAll({type: 'window', includeUncontrolled: true});
      for (const c of all) if (c.url.startsWith(self.registration.scope)) targets.push(c);
    }
    if (!targets.length) return failure(401);
    const reporter = targets[0];
    const reply = await requestToken(targets, id);
    if (!reply || !reply.token) {
      reporter.postMessage(GDVStreamProtocol.streamError({id, status: 401, attempt, reason: 'noToken'}));
      return failure(401);
    }
    const token = reply.token;
    // With page-vouched metadata the worker can serve the opening chunk from
    // the head cache; without it everything behaves exactly as before.
    const headCtx = reply.heads && reply.scope ? {scope: reply.scope, size: reply.size, modifiedTime: reply.modifiedTime} : null;
    const headers = new Headers({Authorization: 'Bearer ' + token});
    const range = request.headers.get('Range');
    let boundedRange = boundedMediaRange(range);
    if (boundedRange) headers.set('Range', boundedRange);
    // A chunk prefetched for this file during the previous request may already cover this one.
    let upstream = null;
    const requestedBound = /^bytes=(\d+)-(\d+)$/.exec(boundedRange || '');
    const pendingAhead = aheadByFile.get(id);
    if (request.method === 'GET' && pendingAhead) {
      if (requestedBound && pendingAhead.start === BigInt(requestedBound[1])) {
        aheadByFile.delete(id);
        if (pendingAhead.guard) clearTimeout(pendingAhead.guard);
        try {
          const cached = await pendingAhead.promise;
          if (cached && cached.ok) upstream = cached;
          else if (cached && cached.body) await cached.body.cancel();
        } catch (_) {}
      } else {
        abortAheadFor(id);
      }
    }
    // Re-open or seek into the opening chunk: serve from the head cache and
    // warm the next chunk so playback continues without waiting on Google.
    if (!upstream && request.method === 'GET' && headCtx && requestedBound && !isHeadServeBlocked(id)) {
      const head = await readHead(id, headCtx);
      if (head) {
        const served = serveHeadRange(head, requestedBound);
        if (served) {
          const headEnd = BigInt(served.sliceEnd);
          const headTotal = /^\d+$/.test(head.total) ? BigInt(head.total) : null;
          if (!request.signal.aborted && (headTotal === null || headEnd + 1n < headTotal)) scheduleAheadChunk(id, token, headEnd + 1n);
          try { reporter.postMessage({type:'drive-stream-debug', path:'head-cache', status:served.response.status, range:served.response.headers.get('Content-Range'), length:served.response.headers.get('Content-Length'), headTotal:String(head.total), headBytes:String(head.blob ? head.blob.size : '')}); } catch (_) {}
          return served.response;
        }
        try { reporter.postMessage({type:'drive-stream-debug', path:'head-cache-miss'}); } catch (_) {}
      }
    }
    const canParallel = parallelOk === id || parallelFiles.has(id);
    const knownTotal = parallelFiles.has(id) ? parallelFiles.get(id) : (parallelOk === id ? parallelTotal : null);
    const reachesKnownEnd = canParallel && knownTotal !== null && requestedBound && BigInt(requestedBound[2]) >= knownTotal;
    if (!upstream) {
      if (request.method === 'GET' && requestedBound && boundedRange !== range && canParallel && !reachesKnownEnd) {
        upstream = await fetchParallelChunk(id, BigInt(requestedBound[1]), BigInt(requestedBound[2]), token, request.signal);
      }
      if (!upstream) {
        for (let retry = 0; retry < 3; retry++) {
          try { upstream = await fetch('https://www.googleapis.com/drive/v3/files/' + encodeURIComponent(id) + '?alt=media', {
            method: request.method, headers, credentials: 'omit', cache: 'no-store',
            redirect: 'error', signal: request.signal
          }); } catch (_) {
            if (!request.signal.aborted) reporter.postMessage(GDVStreamProtocol.streamError({id, status: 502, reason: 'streamFetchFailed', attempt}));
            return failure(502);
          }
          if (!upstream.ok) {
            let reason='';
            try { const body=await upstream.json(); reason=body.error?.errors?.[0]?.reason || ''; } catch (_) {}
            if (upstream.status === 403 && reason === 'downloadQuotaExceeded' && boundedRange !== range && retry < 2 && !request.signal.aborted) {
              boundedRange = boundedMediaRange(range, retry === 0 ? 2097152 : 1048576);
              headers.set('Range', boundedRange);
              continue;
            }
            reporter.postMessage(GDVStreamProtocol.streamError({id, status: upstream.status, reason, attempt}));
            return failure(upstream.status);
          }
          break;
        }
      }
    }
    // A source that reports usable lengths can be fetched in parallel from
    // the next interval on; lengthless answers keep the single connection.
    if (upstream && upstream.status === 206 && upstream.headers.get('Content-Length')) {
      const totalMatch = (upstream.headers.get('Content-Range') || '').match(/^bytes \d+-\d+\/(\d+|\*)$/i);
      rememberParallelFile(id, totalMatch && totalMatch[1] !== '*' ? BigInt(totalMatch[1]) : (parallelFiles.get(id) || null));
    }
    const type = upstream.headers.get('Content-Type') || '';
    if (!/^(video\/|audio\/|application\/octet-stream(?:;|$))/i.test(type)) {
      if (upstream.body) await upstream.body.cancel();
      return failure(502);
    }
    if (boundedRange !== range) {
      const actual = (upstream.headers.get('Content-Range') || '').match(/^bytes (\d+)-(\d+)\/(\d+|\*)$/i);
      const requested = boundedRange.match(/^bytes=(\d+)-(\d+)$/);
      // A 206 certifies the bounded interval; some responses hide Content-Range
      // from scripts (CORS exposure), so an unreadable header passes through.
      const rangeFailure = upstream.status !== 206 ? 'status' : !actual ? null
        : BigInt(actual[1]) !== BigInt(requested[1]) ? 'start'
        : BigInt(actual[2]) < BigInt(actual[1]) || BigInt(actual[2]) > BigInt(requested[2]) ? 'end'
        : actual[3] !== '*' && BigInt(actual[3]) <= BigInt(actual[2]) ? 'total' : null;
      if (rangeFailure) {
        if (upstream.body) await upstream.body.cancel();
        reporter.postMessage(GDVStreamProtocol.streamError({id, status: 502, reason: 'streamRangeUnsupported', attempt, rangeFailure, upstreamStatus: upstream.status}));
        return failure(502);
      }
    }
    // Persist the opening chunk while it streams: one tee branch keeps feeding
    // the player, the other drains into the head cache in the background.
    if (request.method === 'GET' && headCtx && upstream.status === 206 && requestedBound && BigInt(requestedBound[1]) === 0n && upstream.body) {
      const branches = upstream.body.tee();
      const upstreamTotal = (upstream.headers.get('Content-Range') || '').match(/^bytes \d+-\d+\/(\d+|\*)$/i);
      const headType = upstream.headers.get('Content-Type') || '';
      const cacheWrite = writeHead(id, headCtx, branches[1], {total: upstreamTotal && upstreamTotal[1] !== '*' ? upstreamTotal[1] : '', type: headType});
      if (event.waitUntil) event.waitUntil(cacheWrite);
      upstream = new Response(branches[0], {status: upstream.status, headers: upstream.headers});
    }
    // Keep the next chunk in flight so the following media request starts
    // without waiting for a fresh upstream connection. A seek aborts the stale
    // prefetch; a failed one simply falls back to the normal fetch above.
    const servedBound = /^bytes=(\d+)-(\d+)$/.exec(boundedRange || '');
    const servedTotal = (upstream.headers.get('Content-Range') || '').match(/^bytes \d+-\d+\/(\d+|\*)$/i);
    const atFileEnd = servedTotal && servedTotal[1] !== '*' && servedBound && BigInt(servedTotal[1]) <= BigInt(servedBound[2]) + 1n;
    if (request.method === 'GET' && servedBound && boundedRange !== range && !atFileEnd && !request.signal.aborted) {
      scheduleAheadChunk(id, token, BigInt(servedBound[2]) + 1n);
    }
    const responseHeaders = new Headers({'Cache-Control': 'no-store', 'Content-Type': type});
    for (const name of ['Content-Length', 'Content-Range', 'Accept-Ranges']) {
      const value = upstream.headers.get(name);
      if (value) responseHeaders.set(name, value);
    }
    try { reporter.postMessage({type:'drive-stream-debug', path:'upstream', status:upstream.status, range:responseHeaders.get('Content-Range'), length:responseHeaders.get('Content-Length'), type:type}); } catch (_) {}
    return new Response(request.method === 'HEAD' ? null : upstream.body, {
      status: upstream.status, headers: responseHeaders
    });
  } catch (_) {
    return failure(502);
  }
}

// The page can grant a one-file prefetch (its own token, its own scope) so the
// opening chunk of the next episode is already on disk before playback starts.
const prefetchInFlight = new Set();
// Head-cache stats for the settings card: the SW is the sole sweeper, so stats
// double as a ghost-meta cleanup. Payload URLs derive by stripping '/meta' from
// the meta URL itself — no second key derivation.
async function headStoreStats() {
  try {
    const cache = await caches.open(GDVStreamProtocol.HEAD_CACHE_NAME);
    const keys = await cache.keys();
    let bytes = 0, count = 0;
    for (const request of keys) {
      if (!request.url.endsWith('/meta')) continue;
      try {
        const record = await (await cache.match(request)).json();
        if (!record || !Number.isFinite(record.size) || record.size <= 0) continue;
        const payload = await cache.match(request.url.slice(0, -'/meta'.length));
        if (!payload) { await cache.delete(request); continue; }
        bytes += record.size;
        count++;
      } catch (_) { await cache.delete(request); }
    }
    return {bytes: bytes, count: count};
  } catch (_) { return null; }
}
function isTrustedMessageSource(source) {
  if (!source || typeof source.url !== 'string') return false;
  try {
    const scope = self.registration && self.registration.scope;
    if (!scope) return false;
    const srcUrl = new URL(source.url);
    const scopeUrl = new URL(scope);
    const scopePath = scopeUrl.pathname.endsWith('/') ? scopeUrl.pathname : scopeUrl.pathname + '/';
    return srcUrl.origin === scopeUrl.origin &&
      (srcUrl.pathname === scopeUrl.pathname || srcUrl.pathname.startsWith(scopePath));
  } catch (_) {
    return false;
  }
}
self.addEventListener('message', event => {
  if (!isTrustedMessageSource(event.source)) return;
  const data = event.data;
  if (!data) return;
  const port = event.ports && event.ports[0];
  // Settings-card admin: the page asks; the worker answers and cleans up.
  if (data.type === 'drive-stream-head-stats' || data.type === 'drive-stream-heads-clear') {
    const requestId = typeof data.requestId === 'string' || typeof data.requestId === 'number' ? data.requestId : '';
    if (!requestId) return;
    const job = (async () => {
      if (data.type === 'drive-stream-head-stats') {
        const stats = await headStoreStats();
        return stats ? GDVStreamProtocol.headStatsResult(requestId, stats.bytes, stats.count) : GDVStreamProtocol.headStatsResult(requestId, 0, 0);
      }
      let cleared = false;
      try { cleared = await caches.delete(GDVStreamProtocol.HEAD_CACHE_NAME); } catch (_) { cleared = false; }
      return GDVStreamProtocol.headClearResult(requestId, cleared);
    })();
    if (event.waitUntil) event.waitUntil(job.catch(() => {}));
    if (port) job.then(reply => { try { port.postMessage(reply); } catch (_) {} }).catch(() => {});
    return;
  }
  if (data.type === 'drive-stream-bypass-head') {
    blockHeadServe(data.id);
    return;
  }
  const grant = GDVStreamProtocol.parsePrefetchGrant(data);
  if (!grant) return;
  const { id, token, scope, size, modifiedTime } = grant;
  if (prefetchInFlight.has(id)) {
    if (port) try { port.postMessage(GDVStreamProtocol.prefetchResult(false, 'inflight')); } catch (_) {}
    return;
  }
  const controller = new AbortController();
  const guard = setTimeout(() => controller.abort(), 45000);
  prefetchInFlight.add(id);
  const job = (async () => {
    try {
      if (await readHead(id, {scope: scope, size: size, modifiedTime: modifiedTime})) return true;
      let res = null;
      try { res = await fetchParallelChunk(id, 0, MEDIA_CHUNK_BYTES - 1, token, controller.signal); } catch (_) { res = null; }
      if (!res || !res.ok) {
        res = await fetch('https://www.googleapis.com/drive/v3/files/' + encodeURIComponent(id) + '?alt=media', {
          method: 'GET', credentials: 'omit', cache: 'no-store', redirect: 'error', signal: controller.signal,
          headers: new Headers({Authorization: 'Bearer ' + token, Range: 'bytes=0-' + (MEDIA_CHUNK_BYTES - 1)})
        });
      }
      if (!res || res.status !== 206 || !res.body) {
        if (res && res.body) { try { await res.body.cancel(); } catch (_) {} }
        return false;
      }
      const contentRange = (res.headers.get('Content-Range') || '').match(/^bytes \d+-\d+\/(\d+|\*)$/i);
      const type = res.headers.get('Content-Type') || '';
      if (!contentRange || !/^(video\/|audio\/|application\/octet-stream(?:;|$))/i.test(type)) {
        try { await res.body.cancel(); } catch (_) {}
        return false;
      }
      return await writeHead(id, {scope: scope, modifiedTime: modifiedTime}, res.body, {total: contentRange[1] !== '*' ? contentRange[1] : '', type: type});
    } catch (_) {
      return false;
    } finally {
      clearTimeout(guard);
      prefetchInFlight.delete(id);
    }
  })();
  if (event.waitUntil) event.waitUntil(job.catch(() => {}));
  if (port) job.then(ok => { try { port.postMessage(GDVStreamProtocol.prefetchResult(!!ok)); } catch (_) {} }).catch(() => {});
});
