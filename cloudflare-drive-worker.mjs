// Public files only. Never forward an account token or Google cookies.
export const WORKER_REVISION = '2026-12-31-r6';
const SESSION_MAX_AGE_MS = 90 * 24 * 60 * 60 * 1000;
const DEFAULT_AUTH_RATE_LIMIT_MAX = 30;
const DEFAULT_AUTH_RATE_LIMIT_WINDOW_MS = 60000;
const DEFAULT_AUTH_MAX_BYTES = 4096;
const DEFAULT_AUTH_TIMEOUT_MS = 10000;
const DEFAULT_MEDIA_RATE_LIMIT_MAX = 120;
const DEFAULT_MEDIA_RATE_LIMIT_WINDOW_MS = 60000;
const AUTH_PATHS = new Set(['/auth/status', '/auth/exchange', '/auth/refresh', '/auth/revoke']);
export const DEFAULT_ALLOWED_ORIGINS = [
  'https://krgame00.github.io',
  'http://localhost',
  'http://127.0.0.1',
];
const EDGE_CACHE_TTL_SECONDS = 14400; // 4 hours for immutable public Drive chunks
const BASE_CORS = {
  'Access-Control-Allow-Methods': 'GET, HEAD, OPTIONS, POST',
  'Access-Control-Allow-Headers': 'Range, Content-Type, Authorization, X-GDV-Telemetry-Token',
  'Access-Control-Expose-Headers': 'Content-Range, Content-Length, Accept-Ranges, X-GDV-Worker-Rev, X-GDV-Cache, X-Request-Id',
  'Cross-Origin-Resource-Policy': 'cross-origin',
  'Cache-Control': 'no-store',
  'X-GDV-Worker-Rev': WORKER_REVISION,
};
const cors = {
  'Access-Control-Allow-Origin': '*',
  ...BASE_CORS,
};
export function parseAllowedOrigins(raw) {
  if (Array.isArray(raw)) return raw.map(s => String(s || '').trim()).filter(Boolean);
  if (typeof raw === 'string' && raw.trim()) {
    return raw.split(',').map(s => s.trim()).filter(Boolean);
  }
  return DEFAULT_ALLOWED_ORIGINS;
}
export function isOriginAllowed(origin, allowedOrigins = DEFAULT_ALLOWED_ORIGINS) {
  if (typeof origin !== 'string' || !origin) return false;
  let parsed = null;
  let parsedChecked = false;
  for (const entry of allowedOrigins) {
    if (entry === '*' || origin === entry) return true;
    if (entry === 'http://localhost' || entry === 'http://127.0.0.1') {
      if (!parsedChecked) {
        parsedChecked = true;
        try {
          const u = new URL(origin);
          if (u.origin === origin) parsed = u;
        } catch (_) {}
      }
      if (parsed && parsed.protocol === 'http:' && ('http://' + parsed.hostname) === entry && parsed.port) {
        return true;
      }
    }
  }
  return false;
}
function isRedirectUriAllowed(redirectUri, allowedOrigins = DEFAULT_ALLOWED_ORIGINS) {
  if (redirectUri === 'postmessage') return true;
  try {
    const parsed = new URL(redirectUri);
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') return false;
    const explicitAllowed = allowedOrigins.filter(entry => entry !== '*');
    return isOriginAllowed(parsed.origin, explicitAllowed);
  } catch (_) {
    return false;
  }
}
function applyOriginCors(response, origin) {
  if (!origin) return response;
  const headers = new Headers(response.headers);
  headers.set('Access-Control-Allow-Origin', origin);
  headers.append('Vary', 'Origin');
  return new Response(response.body, {status: response.status, statusText: response.statusText, headers});
}
function edgeCacheKey(id, boundedRange) {
  return new Request('https://gdv-edge-cache.internal/chunk/' + encodeURIComponent(id) + '/' + encodeURIComponent(boundedRange));
}
function toBase64Url(bytes) {
  let bin = '';
  for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}
function fromBase64Url(str) {
  const padded = str.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((str.length + 3) % 4);
  const bin = atob(padded);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}
async function getWebCrypto() {
  if (typeof crypto !== 'undefined' && crypto && crypto.subtle) return crypto;
  const mod = await import('node:crypto');
  return mod.webcrypto;
}
async function deriveSessionKey(secret) {
  const wc = await getWebCrypto();
  const digest = await wc.subtle.digest('SHA-256', new TextEncoder().encode('gdv-session-v1:' + secret));
  return wc.subtle.importKey('raw', digest, {name: 'AES-GCM'}, false, ['encrypt', 'decrypt']);
}
async function sealSessionToken(refreshToken, secret, origin = '', now = Date.now) {
  const wc = await getWebCrypto();
  const key = await deriveSessionKey(secret);
  const iv = wc.getRandomValues(new Uint8Array(12));
  const aad = new TextEncoder().encode('gdv1:' + String(origin || ''));
  const plain = new TextEncoder().encode(JSON.stringify({rt: refreshToken, iat: now()}));
  const cipher = new Uint8Array(await wc.subtle.encrypt({name: 'AES-GCM', iv, additionalData: aad}, key, plain));
  return 'gdv1.' + toBase64Url(iv) + '.' + toBase64Url(cipher);
}
async function unsealSessionToken(token, secret, origin = '', maxAgeMs = SESSION_MAX_AGE_MS, now = Date.now) {
  if (typeof token !== 'string' || !token.startsWith('gdv1.')) return null;
  const parts = token.split('.');
  if (parts.length !== 3) return null;
  try {
    const wc = await getWebCrypto();
    const key = await deriveSessionKey(secret);
    const iv = fromBase64Url(parts[1]);
    const cipher = fromBase64Url(parts[2]);
    const aad = new TextEncoder().encode('gdv1:' + String(origin || ''));
    const plain = await wc.subtle.decrypt({name: 'AES-GCM', iv, additionalData: aad}, key, cipher);
    const parsed = JSON.parse(new TextDecoder().decode(plain));
    if (!parsed || typeof parsed.rt !== 'string' || !parsed.rt.length) return null;
    if (!Number.isFinite(parsed.iat) || parsed.iat <= 0) return null;
    const age = now() - parsed.iat;
    if (age < -60000 || age > maxAgeMs) return null;
    return parsed.rt;
  } catch (_) {
    return null;
  }
}
async function timingSafeTokenEqual(a, b) {
  if (typeof a !== 'string' || typeof b !== 'string' || !a || !b) return false;
  const wc = await getWebCrypto();
  const enc = new TextEncoder();
  const [da, db] = await Promise.all([
    wc.subtle.digest('SHA-256', enc.encode(a)),
    wc.subtle.digest('SHA-256', enc.encode(b)),
  ]);
  const ba = new Uint8Array(da);
  const bb = new Uint8Array(db);
  let diff = 0;
  for (let i = 0; i < ba.length; i++) diff |= ba[i] ^ bb[i];
  return diff === 0;
}
function checkRateLimit(request, state, useOriginFallback = false) {
  const now = state.now();
  const windowMs = state.rateLimitWindowMs;
  const maxRequests = state.rateLimitMax;
  if (state.rateLimits.size > 500) {
    for (const [key, entry] of state.rateLimits) {
      if (now >= entry.resetAt) state.rateLimits.delete(key);
    }
    while (state.rateLimits.size > 500) {
      state.rateLimits.delete(state.rateLimits.keys().next().value);
    }
  }
  const clientKey = request.headers.get('CF-Connecting-IP')
    || (useOriginFallback ? request.headers.get('Origin') : '')
    || 'anon';
  let bucket = state.rateLimits.get(clientKey);
  if (!bucket || now >= bucket.resetAt) {
    bucket = {count: 0, resetAt: now + windowMs};
    state.rateLimits.set(clientKey, bucket);
  }
  bucket.count += 1;
  if (bucket.count > maxRequests) {
    return Math.max(1, Math.ceil((bucket.resetAt - now) / 1000));
  }
  return 0;
}
function checkAuthRateLimit(request, state) {
  return checkRateLimit(request, state, false);
}
async function fetchWithTimeout(fetchImpl, url, init, timeoutMs) {
  const controller = new AbortController();
  let timedOut = false;
  const timer = setTimeout(() => {
    timedOut = true;
    controller.abort();
  }, timeoutMs);
  try {
    return await fetchImpl(url, {...init, signal: controller.signal});
  } catch (err) {
    if (timedOut || (err && err.name === 'AbortError')) {
      const timeoutErr = new Error('upstreamTimeout');
      timeoutErr.isTimeout = true;
      throw timeoutErr;
    }
    throw err;
  } finally {
    clearTimeout(timer);
  }
}
async function handleAuth(request, env, fetchImpl, allowedOrigins = DEFAULT_ALLOWED_ORIGINS, authState = null, origin = '') {
  if (request.method === 'OPTIONS') return new Response(null, {status: 204, headers: BASE_CORS});
  const pathname = new URL(request.url).pathname;
  const clientId = env && env.GOOGLE_CLIENT_ID;
  const clientSecret = env && env.GOOGLE_CLIENT_SECRET;
  const sealSecret = env && env.SESSION_SECRET;
  const configured = Boolean(clientId && clientSecret && sealSecret);
  if (pathname === '/auth/status') {
    if (request.method !== 'GET') return privateJsonError(405, 'methodNotAllowed', {'Allow': 'GET, OPTIONS'});
    return privateJson(200, {ok: true, configured, revision: WORKER_REVISION});
  }
  if (!AUTH_PATHS.has(pathname)) return privateJsonError(404, 'unknownAuthEndpoint');
  if (request.method !== 'POST') return privateJsonError(405, 'methodNotAllowed', {'Allow': 'POST, OPTIONS'});
  const state = authState || {
    rateLimits: new Map(),
    rateLimitMax: DEFAULT_AUTH_RATE_LIMIT_MAX,
    rateLimitWindowMs: DEFAULT_AUTH_RATE_LIMIT_WINDOW_MS,
    maxBytes: DEFAULT_AUTH_MAX_BYTES,
    sessionMaxAgeMs: SESSION_MAX_AGE_MS,
    authTimeoutMs: DEFAULT_AUTH_TIMEOUT_MS,
    now: Date.now,
  };
  const timeoutMs = Number(state.authTimeoutMs) > 0 ? Number(state.authTimeoutMs) : DEFAULT_AUTH_TIMEOUT_MS;
  const retryAfterSec = checkAuthRateLimit(request, state);
  if (retryAfterSec > 0) {
    return privateJsonError(429, 'rateLimited', {'Retry-After': String(retryAfterSec)});
  }
  if (!configured) return privateJsonError(503, 'authNotConfigured');
  const declaredLength = request.headers.get('Content-Length');
  if (declaredLength !== null && Number.isFinite(Number(declaredLength)) && Number(declaredLength) > state.maxBytes) {
    return privateJsonError(413, 'payloadTooLarge');
  }
  let raw = '';
  try { raw = await request.text(); } catch (_) { return privateJsonError(400, 'malformedJson'); }
  if (new TextEncoder().encode(raw).byteLength > state.maxBytes) {
    return privateJsonError(413, 'payloadTooLarge');
  }
  let body = null;
  try { body = JSON.parse(raw); } catch (_) { return privateJsonError(400, 'malformedJson'); }

  if (pathname === '/auth/exchange') {
    const code = body && typeof body.code === 'string' ? body.code.trim() : '';
    const redirectUri = body && typeof body.redirectUri === 'string' && body.redirectUri.trim() ? body.redirectUri.trim() : 'postmessage';
    const rawVerifier = body && body.codeVerifier;
    if (!code) return privateJsonError(400, 'missingAuthCode');
    if (!isRedirectUriAllowed(redirectUri, allowedOrigins)) return privateJsonError(400, 'invalidRedirectUri');
    const params = new URLSearchParams({
      code,
      client_id: clientId,
      client_secret: clientSecret,
      redirect_uri: redirectUri,
      grant_type: 'authorization_code',
    });
    if (rawVerifier !== undefined && rawVerifier !== null && rawVerifier !== '') {
      if (typeof rawVerifier !== 'string' || !/^[A-Za-z0-9._~-]{43,128}$/.test(rawVerifier)) {
        return privateJsonError(400, 'invalidCodeVerifier');
      }
      params.set('code_verifier', rawVerifier);
    }
    let tokenRes;
    try {
      tokenRes = await fetchWithTimeout(fetchImpl, 'https://oauth2.googleapis.com/token', {
        method: 'POST',
        headers: {'Content-Type': 'application/x-www-form-urlencoded'},
        body: params.toString(),
      }, timeoutMs);
    } catch (err) {
      return privateJsonError(err && err.isTimeout ? 504 : 502, err && err.isTimeout ? 'upstreamTimeout' : 'upstreamAuthError');
    }
    const data = await tokenRes.json().catch(() => ({}));
    if (!tokenRes.ok || !data.access_token) {
      return privateJsonError(tokenRes.status === 400 ? 401 : 502, data.error || 'tokenExchangeFailed');
    }
    const sessionToken = data.refresh_token ? await sealSessionToken(data.refresh_token, sealSecret, origin, state.now) : null;
    return privateJson(200, {
      ok: true,
      access_token: data.access_token,
      expires_in: Number(data.expires_in) || 3600,
      sessionToken,
    });
  }

  if (pathname === '/auth/refresh') {
    const refreshToken = await unsealSessionToken(body && body.sessionToken, sealSecret, origin, state.sessionMaxAgeMs, state.now);
    if (!refreshToken) return privateJsonError(401, 'invalidSession');
    const params = new URLSearchParams({
      refresh_token: refreshToken,
      client_id: clientId,
      client_secret: clientSecret,
      grant_type: 'refresh_token',
    });
    let tokenRes;
    try {
      tokenRes = await fetchWithTimeout(fetchImpl, 'https://oauth2.googleapis.com/token', {
        method: 'POST',
        headers: {'Content-Type': 'application/x-www-form-urlencoded'},
        body: params.toString(),
      }, timeoutMs);
    } catch (err) {
      return privateJsonError(err && err.isTimeout ? 504 : 502, err && err.isTimeout ? 'upstreamTimeout' : 'upstreamAuthError');
    }
    const data = await tokenRes.json().catch(() => ({}));
    if (!tokenRes.ok || !data.access_token) {
      return privateJsonError(tokenRes.status === 400 || tokenRes.status === 401 ? 401 : 502, data.error || 'tokenRefreshFailed');
    }
    const nextSession = await sealSessionToken(data.refresh_token || refreshToken, sealSecret, origin, state.now);
    return privateJson(200, {
      ok: true,
      access_token: data.access_token,
      expires_in: Number(data.expires_in) || 3600,
      sessionToken: nextSession,
    });
  }

  if (pathname === '/auth/revoke') {
    const refreshToken = await unsealSessionToken(body && body.sessionToken, sealSecret, origin, Infinity, state.now);
    if (!refreshToken) return privateJson(200, {ok: true, revoked: false});
    let revokeRes;
    try {
      revokeRes = await fetchWithTimeout(fetchImpl, 'https://oauth2.googleapis.com/revoke', {
        method: 'POST',
        headers: {'Content-Type': 'application/x-www-form-urlencoded'},
        body: new URLSearchParams({token: refreshToken}).toString(),
      }, timeoutMs);
    } catch (err) {
      return privateJsonError(err && err.isTimeout ? 504 : 502, err && err.isTimeout ? 'upstreamTimeout' : 'tokenRevokeFailed');
    }
    if (revokeRes && (revokeRes.ok || revokeRes.status === 400)) {
      return privateJson(200, {ok: true, revoked: true});
    }
    return privateJsonError(502, 'tokenRevokeFailed');
  }

  return privateJsonError(404, 'unknownAuthEndpoint');
}
const privateJsonError = (status, reason, extraHeaders = {}) => new Response(JSON.stringify({error: reason}), {
  status,
  headers: {...BASE_CORS, 'Content-Type': 'application/json; charset=utf-8', ...extraHeaders},
});
const privateJson = (status, data, extraHeaders = {}) => new Response(JSON.stringify(data), {
  status,
  headers: {...BASE_CORS, 'Content-Type': 'application/json; charset=utf-8', ...extraHeaders},
});
const jsonError = (status, reason, extraHeaders = {}) => new Response(JSON.stringify({error: reason}), {
  status, headers: {...cors, 'Content-Type': 'application/json; charset=utf-8', ...extraHeaders},
});
const MEDIA_CHUNK_BYTES = 8388608;
export function boundedMediaRange(range, chunkBytes = MEDIA_CHUNK_BYTES) {
  const open = range && range.match(/^bytes=(\d{1,20})-$/i);
  if (!open) return range;
  const start = BigInt(open[1]);
  return 'bytes=' + start + '-' + (start + BigInt(chunkBytes) - 1n);
}
function createMediaState(now = Date.now, options = {}) {
  return {
    parallelOk: null,
    parallelTotal: null,
    parallelFiles: new Map(),
    confirmUrlCache: new Map(),
    rateLimits: new Map(),
    rateLimitMax: Number(options.mediaRateLimitMax) > 0 ? Number(options.mediaRateLimitMax) : DEFAULT_MEDIA_RATE_LIMIT_MAX,
    rateLimitWindowMs: Number(options.mediaRateLimitWindowMs) > 0 ? Number(options.mediaRateLimitWindowMs) : DEFAULT_MEDIA_RATE_LIMIT_WINDOW_MS,
    now,
  };
}
function rememberParallelFile(mediaState, id, total) {
  mediaState.parallelOk = id;
  mediaState.parallelTotal = total;
  if (mediaState.parallelFiles.has(id)) mediaState.parallelFiles.delete(id);
  mediaState.parallelFiles.set(id, total);
  if (mediaState.parallelFiles.size > 10) mediaState.parallelFiles.delete(mediaState.parallelFiles.keys().next().value);
}
function getCachedConfirmUrl(mediaState, id) {
  const entry = mediaState.confirmUrlCache.get(id);
  if (!entry) return null;
  if (mediaState.now() - entry.at > 600000) { mediaState.confirmUrlCache.delete(id); return null; }
  return entry.url;
}
function setCachedConfirmUrl(mediaState, id, url) {
  if (mediaState.confirmUrlCache.has(id)) mediaState.confirmUrlCache.delete(id);
  mediaState.confirmUrlCache.set(id, {url: url, at: mediaState.now()});
  if (mediaState.confirmUrlCache.size > 20) mediaState.confirmUrlCache.delete(mediaState.confirmUrlCache.keys().next().value);
}
async function fetchParallelChunk(id, start, end, signal, fetchImpl, mediaState) {
  // Split one bounded interval into eight sub-intervals fetched in parallel
  // through the confirmation flow and stream them in order; returns
  // {res, servedRange} or null to fall back to a single connection.
  const total = end - start + 1n;
  if (total < 8n) return null;
  const part = total / 8n;
  const ranges = [];
  for (let i = 0n; i < 8n; i++) {
    const s = start + i * part;
    ranges.push([s, i === 7n ? end : s + part - 1n]);
  }
  const outcomes = await Promise.all(ranges.map(function (pair) {
    return fetchMediaChunk(id, 'bytes=' + pair[0] + '-' + pair[1], signal, fetchImpl, mediaState).catch(function () { return null; });
  }));
  for (let i = 0; i < outcomes.length; i++) {
    const outcome = outcomes[i];
    const res = outcome && outcome.res;
    const actual = res && res.status === 206 ? (res.headers.get('Content-Range') || '').match(/^bytes (\d+)-(\d+)\/(\d+|\*)$/i) : null;
    const actualStart = actual ? BigInt(actual[1]) : -1n;
    const actualEnd = actual ? BigInt(actual[2]) : -1n;
    if (!actual || actualStart !== ranges[i][0] || actualEnd < actualStart || actualEnd > ranges[i][1] || (i < ranges.length - 1 && actualEnd !== ranges[i][1])) {
      for (const outcome2 of outcomes) if (outcome2 && outcome2.res && outcome2.res.body) outcome2.res.body.cancel().catch(function () {});
      return null;
    }
  }
  let delivered = 0n, known = true, fileTotal = null;
  for (const outcome of outcomes) {
    const length = Number(outcome.res.headers.get('Content-Length'));
    if (Number.isFinite(length) && length >= 0) delivered += BigInt(length); else known = false;
    const headerTotal = (outcome.res.headers.get('Content-Range') || '').match(/^bytes \d+-\d+\/(\d+|\*)$/i);
    if (headerTotal && headerTotal[1] !== '*') fileTotal = BigInt(headerTotal[1]);
  }
  if (!known || delivered === 0n) { for (const outcome of outcomes) if (outcome.res && outcome.res.body) outcome.res.body.cancel().catch(function () {}); return null; }
  const type = outcomes[outcomes.length - 1].res.headers.get('Content-Type') || 'application/octet-stream';
  const stop = start + delivered - 1n;
  const compositeRange = 'bytes ' + start + '-' + stop + '/' + (fileTotal !== null && fileTotal > stop ? fileTotal.toString() : '*');
  const readers = outcomes.map(function (outcome) { return outcome.res.body.getReader(); });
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
  const headers = new Headers(cors);
  headers.set('Content-Type', type);
  headers.set('Content-Range', compositeRange);
  headers.set('Content-Length', delivered.toString());
  return {res: new Response(stream, {status: 206, headers: headers}), servedRange: 'bytes=' + start + '-' + stop};
}
const attrs = tag => Object.fromEntries([...tag.matchAll(/([\w-]+)\s*=\s*["']([^"']*)["']/g)]
  .map(m => [m[1].toLowerCase(), m[2].replace(/&amp;/g, '&')]));
function confirmationUrl(html, id) {
  const form = html.match(/<form\b[^>]*>[\s\S]*?<\/form>/i);
  if (!form) return null;
  const action = attrs(form[0].slice(0, form[0].indexOf('>') + 1)).action;
  if (!action) return null;
  const url = new URL(action, 'https://drive.google.com');
  if (url.protocol !== 'https:' || !['drive.google.com', 'drive.usercontent.google.com'].includes(url.hostname)
      || !['/uc', '/download'].includes(url.pathname)) return null;
  for (const tag of form[0].matchAll(/<input\b[^>]*>/gi)) {
    const a = attrs(tag[0]);
    if (a.type === 'hidden' && ['id', 'export', 'confirm', 'uuid'].includes(a.name)) url.searchParams.set(a.name, a.value || '');
  }
  return url.searchParams.get('id') === id && url.searchParams.has('confirm') ? url.href : null;
}
async function readWarning(body) {
  if (!body) return '';
  const reader = body.getReader(), decoder = new TextDecoder();
  let text = '', size = 0;
  try {
    while (true) {
      const chunk = await reader.read();
      if (chunk.done) return text + decoder.decode();
      size += chunk.value.byteLength;
      if (size > 65536) throw new Error('warningTooLarge');
      text += decoder.decode(chunk.value, {stream: true});
    }
  } finally { await reader.cancel().catch(() => {}); }
}
async function fetchMediaChunk(id, range, signal, fetchImpl, mediaState) {
  // Walk Google's confirmation flow for one bounded interval. Returns
  // {res, servedRange} on success or {error, status?} on failure.
  let boundedRange = boundedMediaRange(range), rangeRetries = 0;
  const headers = new Headers();
  if (boundedRange) headers.set('Range', boundedRange);
  const seen = new Set();
  const baseUrl = 'https://drive.usercontent.google.com/download?id=' + encodeURIComponent(id) + '&export=download&confirm=t';
  let url = getCachedConfirmUrl(mediaState, id) || baseUrl;
  for (let step = 0; step < 3; step++) {
    if (seen.has(url)) return {error: 'confirmationFailed'};
    seen.add(url);
    const res = await fetchImpl(url, {method: 'GET', headers, redirect: 'follow', signal});
    const type = res.headers.get('Content-Type') || '';
    if (!res.ok || /text\/html/i.test(type)) {
      if (url !== baseUrl) mediaState.confirmUrlCache.delete(id);
      const warning = await readWarning(res.body);
      if (/downloadQuotaExceeded|too many users|quota exceeded/i.test(warning)) {
        if (boundedRange !== range && rangeRetries < 2 && !signal.aborted) {
          boundedRange = boundedMediaRange(range, rangeRetries++ === 0 ? 2097152 : 1048576);
          headers.set('Range', boundedRange);
          // Each smaller interval gets its own bounded confirmation sequence.
          seen.clear(); step = -1;
          url = getCachedConfirmUrl(mediaState, id) || baseUrl;
          continue;
        }
        return {error: 'downloadQuotaExceeded', status: 403};
      }
      if (!res.ok) return {error: 'upstreamRejected', status: res.status};
      const next = confirmationUrl(warning, id);
      if (!next) {
        if (url !== baseUrl && !seen.has(baseUrl)) { url = baseUrl; continue; }
        return {error: 'upstreamReturnedHtml'};
      }
      setCachedConfirmUrl(mediaState, id, next);
      url = next; continue;
    }
    if (!/^(video\/|audio\/|application\/octet-stream(?:;|$))/i.test(type)) {
      if (res.body) await res.body.cancel();
      return {error: 'unsupportedContentType'};
    }
    return {res, servedRange: boundedRange};
  }
  return {error: 'confirmationFailed'};
}
async function createContinuousMediaResponse(id, firstResult, fileSize, signal, fetchImpl, useParallel, abortController, mediaState) {
  const first = firstResult.res;
  const firstRange = (first.headers.get('Content-Range') || '').match(/^bytes (\d+)-(\d+)\/(\d+)$/i);
  const served = (firstResult.servedRange || '').match(/^bytes=(\d+)-(\d+)$/);
  if (first.status !== 206 || !firstRange || !served) return null;
  const start = BigInt(firstRange[1]), firstEnd = BigInt(firstRange[2]), total = BigInt(firstRange[3]);
  if (start !== BigInt(served[1]) || firstEnd < start || total !== fileSize || firstEnd >= total) return null;
  let current = first;
  let currentEnd = firstEnd;
  let reader = current.body ? current.body.getReader() : null;
  let nextStart = firstEnd + 1n;
  // Cap upstream fan-out at 8 concurrent fetches (1 x 8 parallel, or 2 sequential).
  const PIPELINE = useParallel ? 1 : 2;
  const queue = [];
  function fillQueue() {
    while (queue.length < PIPELINE && nextStart < total) {
      const offset = nextStart;
      const end = offset + BigInt(MEDIA_CHUNK_BYTES) - 1n < total - 1n ? offset + BigInt(MEDIA_CHUNK_BYTES) - 1n : total - 1n;
      nextStart = end + 1n;
      queue.push({start: offset, end: end, promise: (useParallel ? fetchParallelChunk(id, offset, end, signal, fetchImpl, mediaState) : Promise.resolve(null))
        .then(function (outcome) {
          if (outcome && outcome.res) return outcome;
          return fetchMediaChunk(id, 'bytes=' + offset + '-', signal, fetchImpl, mediaState);
        }).catch(function () { return null; })});
    }
  }
  fillQueue();
  const stream = new ReadableStream({
    async pull(controller) {
      try {
        while (true) {
          if (signal.aborted) throw new DOMException('The operation was aborted', 'AbortError');
          if (reader) {
            const part = await reader.read();
            if (!part.done) { controller.enqueue(part.value); return; }
            reader = null;
          }
          fillQueue();
          if (!queue.length) { controller.close(); return; }
          const item = queue.shift();
          const outcome = await item.promise;
          if (!outcome || !outcome.res || outcome.res.status !== 206) throw new Error('mediaContinuationFailed');
          const match = (outcome.res.headers.get('Content-Range') || '').match(/^bytes (\d+)-(\d+)\/(\d+|\*)$/i);
          if (!match || BigInt(match[1]) !== item.start || BigInt(match[2]) < item.start || BigInt(match[2]) >= total || (match[3] !== '*' && BigInt(match[3]) !== total)) {
            if (outcome.res.body) await outcome.res.body.cancel().catch(() => {});
            throw new Error('mediaContinuationRangeMismatch');
          }
          current = outcome.res;
          currentEnd = BigInt(match[2]);
          reader = current.body ? current.body.getReader() : null;
          if (!reader) continue;
        }
      } catch (error) {
        controller.error(error);
      }
    },
    cancel() {
      if (abortController) abortController.abort();
      try { if (reader) reader.cancel().catch(() => {}); } catch (_) {}
      for (const item of queue) {
        item.promise.then(function (o) { if (o && o.res && o.res.body) o.res.body.cancel().catch(function () {}); }).catch(function () {});
      }
      queue.length = 0;
    }
  });
  const headers = new Headers(cors);
  headers.set('Content-Type', first.headers.get('Content-Type') || 'video/mp4');
  headers.set('Content-Range', 'bytes ' + start + '-' + (total - 1n) + '/' + total);
  headers.set('Content-Length', (total - start).toString());
  headers.set('Accept-Ranges', 'bytes');
  return new Response(stream, {status: 206, headers});
}
const MAX_TELEMETRY = 50;
const DEFAULT_TELEMETRY_RATE_LIMIT_MAX = 20;
const DEFAULT_TELEMETRY_RATE_LIMIT_WINDOW_MS = 60000;
const DEFAULT_TELEMETRY_MAX_BYTES = 8192;

function escapeHtml(str) {
  return String(str || '').replace(/[&<>"']/g, function (c) {
    return {'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'}[c];
  });
}

function checkTelemetryRateLimit(request, state) {
  return checkRateLimit(request, state, true);
}

function extractTelemetryToken(request) {
  const auth = request.headers.get('Authorization') || '';
  const bearer = /^Bearer\s+(.+)$/i.exec(auth);
  if (bearer && bearer[1].trim()) return bearer[1].trim();
  const headerToken = request.headers.get('X-GDV-Telemetry-Token');
  return headerToken && headerToken.trim() ? headerToken.trim() : '';
}

async function handleTelemetry(request, env, state) {
  if (request.method === 'OPTIONS') return new Response(null, {status: 204, headers: BASE_CORS});
  const url = new URL(request.url);
  if (request.method === 'POST') {
    const retryAfterSec = checkTelemetryRateLimit(request, state);
    if (retryAfterSec > 0) {
      return privateJsonError(429, 'rateLimited', {'Retry-After': String(retryAfterSec)});
    }
    const declaredLength = request.headers.get('Content-Length');
    if (declaredLength !== null && Number.isFinite(Number(declaredLength)) && Number(declaredLength) > state.maxBytes) {
      return privateJsonError(413, 'payloadTooLarge');
    }
    let raw = '';
    try { raw = await request.text(); } catch (_) { return privateJsonError(400, 'malformedJson'); }
    if (new TextEncoder().encode(raw).byteLength > state.maxBytes) {
      return privateJsonError(413, 'payloadTooLarge');
    }
    let body = null;
    try { body = JSON.parse(raw); } catch (_) { return privateJsonError(400, 'malformedJson'); }
    if (!body || typeof body !== 'object') return privateJsonError(400, 'invalidTelemetryPayload');
    const safeRoutes = Array.isArray(body.routes)
      ? body.routes
          .filter(r => r && typeof r === 'object' && !Array.isArray(r))
          .slice(0, 12)
          .map(r => ({
            t: Number.isFinite(Number(r.t)) ? Number(r.t) : 0,
            e: String(r.e || '').slice(0, 24),
            d: String(r.d || '').slice(0, 220),
          }))
      : [];
    const entry = {
      receivedAt: new Date().toISOString(),
      fileId: String(body.fileId || '').slice(0, 100),
      title: String(body.title || '').slice(0, 200),
      error: String(body.error || '').slice(0, 200),
      detail: String(body.detail || '').slice(0, 200),
      routes: safeRoutes,
      env: String(body.env || '').slice(0, 300),
      timestamp: String(body.timestamp || '').slice(0, 40)
    };
    state.recentTelemetry.unshift(entry);
    if (state.recentTelemetry.length > MAX_TELEMETRY) state.recentTelemetry.pop();
    try {
      console.log('[GDV-TELEMETRY]', JSON.stringify({
        fileId: entry.fileId,
        error: entry.error,
        detail: entry.detail,
        time: entry.receivedAt
      }));
    } catch (_) {}
    return privateJson(200, {ok: true, stored: state.recentTelemetry.length});
  }
  if (request.method === 'GET') {
    const expectedToken = env && typeof env.TELEMETRY_ADMIN_TOKEN === 'string' ? env.TELEMETRY_ADMIN_TOKEN.trim() : '';
    if (!expectedToken) return privateJsonError(503, 'telemetryAuthNotConfigured');
    const providedToken = extractTelemetryToken(request);
    if (!(await timingSafeTokenEqual(providedToken, expectedToken))) {
      return privateJsonError(401, 'unauthorized', {'WWW-Authenticate': 'Bearer realm="telemetry"'});
    }
    const accept = request.headers.get('Accept') || '';
    if (url.searchParams.get('format') === 'html' || (accept.includes('text/html') && !url.searchParams.has('format'))) {
      const rows = state.recentTelemetry.map(function (r, i) {
        return '<tr><td>' + (i + 1) + '</td><td>' + escapeHtml(r.receivedAt) + '</td><td><code>' + escapeHtml(r.fileId) + '</code></td><td>' + escapeHtml(r.title) + '</td><td><strong style="color:#f7768e">' + escapeHtml(r.error) + '</strong> ' + (r.detail ? '(' + escapeHtml(r.detail) + ')' : '') + '</td><td>' + escapeHtml(r.env) + '</td></tr>';
      }).join('');
      const html = '<!DOCTYPE html><html lang="th"><head><meta charset="utf-8"><title>GDV Video Telemetry</title><meta name="viewport" content="width=device-width,initial-scale=1"><style>body{font-family:system-ui,-apple-system,sans-serif;margin:24px;background:#1a1b26;color:#c0caf5}h1{font-size:18px;color:#7aa2f7}table{width:100%;border-collapse:collapse;font-size:13px;margin-top:16px}th,td{padding:8px 12px;border:1px solid #414868;text-align:left}th{background:#24283b;color:#bb9af7}tr:hover{background:#24283b}code{background:#24283b;padding:2px 6px;border-radius:4px;color:#7dcfff}</style></head><body><h1>GDV Video Telemetry — รายงานข้อผิดพลาด (' + state.recentTelemetry.length + '/' + MAX_TELEMETRY + ')</h1>' + (state.recentTelemetry.length ? '<table><thead><tr><th>#</th><th>เวลาบันทึก</th><th>File ID</th><th>ชื่อไฟล์</th><th>ข้อผิดพลาด</th><th>สภาพแวดล้อม</th></tr></thead><tbody>' + rows + '</tbody></table>' : '<p style="color:#565f89;margin-top:16px">ยังไม่มีรายงานข้อผิดพลาด</p>') + '</body></html>';
      return new Response(html, {
        status: 200,
        headers: {
          ...BASE_CORS,
          'Cross-Origin-Resource-Policy': 'same-origin',
          'Referrer-Policy': 'no-referrer',
          'X-Content-Type-Options': 'nosniff',
          'X-Frame-Options': 'DENY',
          'Content-Security-Policy': "default-src 'none'; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'",
          'Content-Type': 'text/html; charset=utf-8'
        }
      });
    }
    return privateJson(200, {ok: true, total: state.recentTelemetry.length, reports: state.recentTelemetry}, {'Referrer-Policy': 'no-referrer', 'X-Content-Type-Options': 'nosniff'});
  }
  return privateJsonError(405, 'methodNotAllowed', {'Allow': 'GET, POST, OPTIONS'});
}

export function createDriveWorker(fetchImpl = fetch, options = {}) {
  const clock = typeof options.now === 'function' ? options.now : Date.now;
  const authState = {
    rateLimits: new Map(),
    rateLimitMax: Number(options.authRateLimitMax) > 0 ? Number(options.authRateLimitMax) : DEFAULT_AUTH_RATE_LIMIT_MAX,
    rateLimitWindowMs: Number(options.authRateLimitWindowMs) > 0 ? Number(options.authRateLimitWindowMs) : DEFAULT_AUTH_RATE_LIMIT_WINDOW_MS,
    maxBytes: Number(options.authMaxBytes) > 0 ? Number(options.authMaxBytes) : DEFAULT_AUTH_MAX_BYTES,
    sessionMaxAgeMs: Number(options.sessionMaxAgeMs) > 0 ? Number(options.sessionMaxAgeMs) : SESSION_MAX_AGE_MS,
    authTimeoutMs: Number(options.authTimeoutMs) > 0 ? Number(options.authTimeoutMs) : DEFAULT_AUTH_TIMEOUT_MS,
    now: clock,
  };
  const telemetryState = {
    recentTelemetry: [],
    rateLimits: new Map(),
    rateLimitMax: Number(options.telemetryRateLimitMax) > 0 ? Number(options.telemetryRateLimitMax) : DEFAULT_TELEMETRY_RATE_LIMIT_MAX,
    rateLimitWindowMs: Number(options.telemetryRateLimitWindowMs) > 0 ? Number(options.telemetryRateLimitWindowMs) : DEFAULT_TELEMETRY_RATE_LIMIT_WINDOW_MS,
    maxBytes: Number(options.telemetryMaxBytes) > 0 ? Number(options.telemetryMaxBytes) : DEFAULT_TELEMETRY_MAX_BYTES,
    now: clock,
  };
  const mediaState = createMediaState(clock, options);
  const MAX_AHEAD_FILES = 16;
  const aheadByFile = new Map();
  function abortAheadFor(fileId) {
    const entry = aheadByFile.get(fileId);
    if (!entry) return;
    aheadByFile.delete(fileId);
    if (entry.timer) clearTimeout(entry.timer);
    entry.controller.abort();
    if (entry.promise) {
      entry.promise.then(function (o) {
        if (o && o.res && o.res.body) o.res.body.cancel().catch(function () {});
      }).catch(function () {});
    }
  }
  const resolveEdgeCache = () => {
    if (options && 'cache' in options) return options.cache;
    return (typeof caches !== 'undefined' && caches && caches.default) ? caches.default : null;
  };
  async function handleRequest(request, env, ctx, allowedOrigins = DEFAULT_ALLOWED_ORIGINS, origin = '') {
    const url = new URL(request.url);
    if (AUTH_PATHS.has(url.pathname)) {
      return handleAuth(request, env, fetchImpl, allowedOrigins, authState, origin);
    }
    if (url.pathname === '/telemetry') {
      return handleTelemetry(request, env, telemetryState);
    }
    if (request.method === 'OPTIONS') return new Response(null, {status: 204, headers: cors});
    if (!['GET', 'HEAD'].includes(request.method)) return jsonError(405, 'methodNotAllowed', {'Allow': 'GET, HEAD, OPTIONS'});
    const id = url.searchParams.get('id');
    if (!id || !/^[\w-]{1,200}$/.test(id)) return jsonError(400, 'invalidFileId');
    const mediaRetryAfter = checkRateLimit(request, mediaState, false);
    if (mediaRetryAfter > 0) return jsonError(429, 'rateLimited', {'Retry-After': String(mediaRetryAfter)});
    const range = request.headers.get('Range');
    const abort = new AbortController();
    const cancel = () => abort.abort();
    request.signal.addEventListener('abort', cancel, {once: true});
    if (request.signal.aborted) cancel();
    // 60s ต่อคำขอ: ช่วง 8 MiB ต้องการเพียง ~1.1 Mbps ต่อการเชื่อมต่อจึงจะทันบนเน็ตมือถือช้า ๆ
    const timeout = setTimeout(cancel, 60000);
    try {
      // Pre-seed parallel capability on cold start when caller supplies known file size > 1 chunk.
      const sizeParam = url.searchParams.get('size');
      if (sizeParam && /^\d{1,20}$/.test(sizeParam)) {
        const hintedTotal = BigInt(sizeParam);
        if (hintedTotal > BigInt(MEDIA_CHUNK_BYTES) && !mediaState.parallelFiles.has(id)) {
          rememberParallelFile(mediaState, id, hintedTotal);
        }
      }
      // Check Cloudflare Edge Cache (caches.default) for bounded public chunks before hitting Google Drive.
      const edgeCache = resolveEdgeCache();
      let cacheStatus = null;
      let result = null;
      const boundedStr = boundedMediaRange(range) || '';
      const requestedBound = /^bytes=(\d+)-(\d+)$/.exec(boundedStr);
      if (request.method === 'GET' && edgeCache && requestedBound) {
        try {
          const edgeHit = await edgeCache.match(edgeCacheKey(id, boundedStr));
          if (edgeHit && edgeHit.status === 206 && edgeHit.body) {
            result = {res: edgeHit, servedRange: boundedStr};
            cacheStatus = 'HIT';
          }
        } catch (_) {}
      }
      // A chunk prefetched for the previous request of this file may already cover this one.
      const pendingAhead = aheadByFile.get(id);
      if (!result && request.method === 'GET' && pendingAhead) {
        if (requestedBound && pendingAhead.start === BigInt(requestedBound[1])) {
          aheadByFile.delete(id);
          if (pendingAhead.timer) clearTimeout(pendingAhead.timer);
          try {
            const cached = await pendingAhead.promise;
            if (cached && cached.res) result = cached;
          } catch (_) {}
        } else {
          // Abort stale prefetch for this file only before starting a seek or tail fetch.
          abortAheadFor(id);
        }
      }
      const canParallel = mediaState.parallelOk === id || mediaState.parallelFiles.has(id);
      const knownTotal = mediaState.parallelFiles.has(id) ? mediaState.parallelFiles.get(id) : (mediaState.parallelOk === id ? mediaState.parallelTotal : null);
      const reachesKnownEnd = canParallel && knownTotal !== null && requestedBound && BigInt(requestedBound[2]) >= knownTotal;
      if (!result && request.method === 'GET' && requestedBound && boundedMediaRange(range) !== range && canParallel && !reachesKnownEnd) {
        result = await fetchParallelChunk(id, BigInt(requestedBound[1]), BigInt(requestedBound[2]), abort.signal, fetchImpl, mediaState);
      }
      if (!result) result = await fetchMediaChunk(id, range, abort.signal, fetchImpl, mediaState);
      if (result.error) return jsonError(result.status || 502, result.error);
      const res = result.res, servedRange = result.servedRange;
      // A source that reports usable lengths can be fetched in parallel from
      // the next interval on; lengthless answers keep the single connection.
      if (res.status === 206 && res.headers.get('Content-Length')) {
        const totalMatch = (res.headers.get('Content-Range') || '').match(/^bytes \d+-\d+\/(\d+|\*)$/i);
        rememberParallelFile(mediaState, id, totalMatch && totalMatch[1] !== '*' ? BigInt(totalMatch[1]) : (mediaState.parallelFiles.get(id) || null));
      }
      // A capped request must return a partial 206, never a full-file 200.
      // A readable interval header must match the request; when Google hides
      // Content-Range from scripts (CORS exposure) the 206 itself certifies
      // the interval, so pass it through. Quota errors stay intact above.
      if (servedRange !== range) {
        const actual = (res.headers.get('Content-Range') || '').match(/^bytes (\d+)-(\d+)\/(\d+|\*)$/i);
        const requested = servedRange.match(/^bytes=(\d+)-(\d+)$/);
        if (res.status !== 206 || (actual && (BigInt(actual[1]) !== BigInt(requested[1])
            || BigInt(actual[2]) < BigInt(actual[1]) || BigInt(actual[2]) > BigInt(requested[2])
            || (actual[3] !== '*' && BigInt(actual[3]) <= BigInt(actual[2]))))) {
          if (res.body) await res.body.cancel();
          return jsonError(502, 'upstreamIgnoredRange');
        }
      }
      // Native media elements may not issue another Range request after the
      // first capped response. For open-ended requests, keep one 206 response
      // alive and stream subsequent chunks until EOF instead of ending at 8 MiB.
      const openEnded = range && range.match(/^bytes=(\d+)-$/i);
      const totalMatch = (res.headers.get('Content-Range') || '').match(/^bytes \d+-\d+\/(\d+)$/i);
      if (request.method === 'GET' && new URL(request.url).searchParams.get('continuous') === '1' && openEnded && totalMatch) {
        abortAheadFor(id);
        const total = BigInt(totalMatch[1]);
        const first = (res.headers.get('Content-Range') || '').match(/^bytes (\d+)-(\d+)\/(\d+)$/i);
        if (first && BigInt(first[1]) === BigInt(openEnded[1]) && BigInt(first[2]) < total) {
          const continuousCanParallel = mediaState.parallelOk === id || mediaState.parallelFiles.has(id);
          const continuous = await createContinuousMediaResponse(id, result, total, abort.signal, fetchImpl, continuousCanParallel, abort, mediaState);
          if (continuous) return continuous;
        }
      }
      // Keep the next chunk in flight per file so concurrent viewers never
      // cancel each other's prefetch. A seek aborts only that file's stale prefetch.
      const servedBound = /^bytes=(\d+)-(\d+)$/.exec(servedRange);
      const servedTotal = (res.headers.get('Content-Range') || '').match(/^bytes \d+-\d+\/(\d+|\*)$/i);
      const atFileEnd = servedTotal && servedTotal[1] !== '*' && requestedBound && BigInt(servedTotal[1]) <= BigInt(servedBound[2]) + 1n;
      if (request.method === 'GET' && servedBound && servedRange !== range && !atFileEnd && !request.signal.aborted) {
        const nextStart = BigInt(servedBound[2]) + 1n;
        const existingAhead = aheadByFile.get(id);
        if (existingAhead && existingAhead.start !== nextStart) {
          abortAheadFor(id);
        }
        if (!aheadByFile.has(id)) {
          if (aheadByFile.size >= MAX_AHEAD_FILES) {
            abortAheadFor(aheadByFile.keys().next().value);
          }
          const controller = new AbortController();
          const entry = {id: id, start: nextStart, controller: controller, timer: null, promise: null};
          const nextEnd = nextStart + BigInt(MEDIA_CHUNK_BYTES) - 1n;
          const activeParallel = mediaState.parallelOk === id || mediaState.parallelFiles.has(id);
          const activeTotal = mediaState.parallelFiles.has(id) ? mediaState.parallelFiles.get(id) : (mediaState.parallelOk === id ? mediaState.parallelTotal : null);
          const nextReachesEnd = activeTotal !== null && nextEnd >= activeTotal;
          aheadByFile.set(id, entry);
          entry.timer = setTimeout(function () {
            if (aheadByFile.get(id) === entry) {
              aheadByFile.delete(id);
              controller.abort();
            }
          }, 60000);
          entry.promise = (activeParallel && !nextReachesEnd
            ? fetchParallelChunk(id, nextStart, nextEnd, controller.signal, fetchImpl, mediaState)
            : fetchMediaChunk(id, 'bytes=' + nextStart + '-' + nextEnd, controller.signal, fetchImpl, mediaState)
          ).then(function (outcome) {
            if (entry.timer) clearTimeout(entry.timer);
            return outcome;
          }).catch(function () {
            if (entry.timer) clearTimeout(entry.timer);
            return null;
          });
        }
      }
      const output = new Headers(cors);
      for (const name of ['Content-Type', 'Content-Length', 'Content-Range', 'Accept-Ranges']) {
        const value = res.headers.get(name); if (value) output.set(name, value);
      }
      // Some upstream responses omit Content-Length even for a valid 206.
      // When Content-Range gives an exact interval, publish its exact byte
      // count so native media loaders can recognize the end of this response.
      if (res.status === 206 && !output.has('Content-Length')) {
        const interval = (output.get('Content-Range') || '').match(/^bytes (\d+)-(\d+)\/(\d+|\*)$/i);
        if (interval) output.set('Content-Length', (BigInt(interval[2]) - BigInt(interval[1]) + 1n).toString());
      }
      let responseBody = request.method === 'HEAD' ? null : res.body;
      if (request.method === 'GET' && edgeCache && servedBound && res.status === 206) {
        if (cacheStatus === 'HIT') {
          output.set('X-GDV-Cache', 'HIT');
        } else if (responseBody && typeof responseBody.tee === 'function') {
          output.set('X-GDV-Cache', 'MISS');
          const [clientBranch, cacheBranch] = responseBody.tee();
          responseBody = clientBranch;
          const cacheHeaders = new Headers(output);
          cacheHeaders.set('Cache-Control', 'public, max-age=' + EDGE_CACHE_TTL_SECONDS);
          const putPromise = edgeCache.put(
            edgeCacheKey(id, servedRange),
            new Response(cacheBranch, {status: 206, headers: cacheHeaders})
          ).catch(() => {});
          if (ctx && typeof ctx.waitUntil === 'function') ctx.waitUntil(putPromise);
        }
      }
      // Keep real type and range status; do not relabel HTML or fake range support.
      if (request.method === 'HEAD' && res.body) await res.body.cancel();
      return new Response(responseBody, {status: res.status, headers: output});
    } catch (_) { return jsonError(502, 'streamFetchFailed'); }
    finally {
      clearTimeout(timeout);
      // Leave the cancellation listener on while the successful body is streaming.
      if (abort.signal.aborted) request.signal.removeEventListener('abort', cancel);
    }
  }
  return {async fetch(request, env, ctx) {
    const startMs = Date.now();
    const requestId = (typeof crypto !== 'undefined' && crypto && typeof crypto.randomUUID === 'function')
      ? crypto.randomUUID()
      : 'req-' + startMs.toString(36) + '-' + Math.random().toString(36).slice(2, 10);
    const origin = request.headers.get('Origin');
    const allowedOrigins = parseAllowedOrigins((env && env.ALLOWED_ORIGINS) || options.allowedOrigins);
    const url = new URL(request.url);
    const isAuthPath = AUTH_PATHS.has(url.pathname);
    const isTelemetryPath = url.pathname === '/telemetry';
    const routeLabel = isAuthPath ? url.pathname : (isTelemetryPath ? '/telemetry' : '/media');
    const finalize = (res) => {
      const headers = new Headers(res.headers);
      headers.set('X-Request-Id', requestId);
      const out = new Response(res.body, {status: res.status, statusText: res.statusText, headers});
      if (!options.quietLogs && (isAuthPath || out.status >= 400)) {
        try {
          console.log('[GDV-REQ]', JSON.stringify({
            reqId: requestId,
            route: routeLabel,
            method: request.method,
            status: out.status,
            durationMs: Math.max(0, Date.now() - startMs),
          }));
        } catch (_) {}
      }
      return out;
    };
    const requiresOrigin = isAuthPath || (isTelemetryPath && request.method !== 'GET');
    if (requiresOrigin ? (!origin || !isOriginAllowed(origin, allowedOrigins)) : (origin && !isOriginAllowed(origin, allowedOrigins))) {
      return finalize(new Response(JSON.stringify({error: 'forbiddenOrigin'}), {
        status: 403,
        headers: {...BASE_CORS, 'Vary': 'Origin', 'Content-Type': 'application/json; charset=utf-8'},
      }));
    }
    const response = await handleRequest(request, env, ctx, allowedOrigins, origin || '');
    return finalize(applyOriginCors(response, origin));
  }};
}
export default createDriveWorker();
