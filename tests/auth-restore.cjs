const fs=require('node:fs'),path=require('node:path'),vm=require('node:vm'),assert=require('node:assert/strict'),crypto=require('node:crypto');
// Auth functions live in drive-explorer.js; sign-out event wiring lives in app-core.js.
const driveSource=fs.readFileSync(path.join(__dirname,'..','drive-explorer.js'),'utf8');
const html=fs.readFileSync(path.join(__dirname,'..','app-core.js'),'utf8');
function fn(name){const start=driveSource.indexOf('      function '+name+'(');assert(start>=0,name);return driveSource.slice(start,driveSource.indexOf('\n      }',start)+8)}
const store=new Map(),sessionStore=new Map(),requests=[];let config;
const ctx={clientId:'client',accessToken:null,tokenExpiry:0,userProfile:null,tokenClient:null,tokenResolver:null,authRestoreAttempted:false,authGestureHooked:false,Date,URLSearchParams,crypto:crypto.webcrypto,
AUTH_SCOPE:driveSource.match(/const AUTH_SCOPE = "([^"]+)"/)[1],
document:{addEventListener(t,f){ctx.__gesture=f;}},
location:{origin:'https://x.github.io',pathname:'/app/',hash:'',replace(url){ctx.__redirect=url;}},
history:{replaceState(...a){ctx.__replaceState=a;}},
sessionStorage:{getItem:k=>sessionStore.has(k)?sessionStore.get(k):null,setItem:(k,v)=>sessionStore.set(k,String(v)),removeItem:k=>sessionStore.delete(k)},
lsGet:k=>store.get(k),lsSet:(k,v)=>store.set(k,v),lsRemove:k=>store.delete(k),waitForGis:cb=>cb(),fetchUserProfile(){},refreshAuthUI(){},
google:{accounts:{oauth2:{initTokenClient(c){config=c;return {requestAccessToken:o=>requests.push(o)}}}}}};
ctx.app=ctx;
vm.createContext(ctx);for(const name of ['authSessionFlag','authSessionSetFlag','authSessionClearFlag','buildSilentAuthUrl','consumeAuthFragment','finishTokenRequest','initTokenClient','ensureToken'])vm.runInContext(fn(name),ctx);
// One vm initTokenClient() call simulates one page load: memory-only auth state resets,
// while the URL and the sessionStorage attempt flags survive like they do in a browser.
function freshLoad(){ctx.accessToken=null;ctx.tokenExpiry=0;ctx.userProfile=null;ctx.tokenResolver=null;ctx.authRestoreAttempted=false;ctx.authGestureHooked=false;ctx.__redirect=undefined;ctx.__replaceState=undefined;ctx.__gesture=undefined;sessionStore.delete('gdv_token_'+ctx.clientId);sessionStore.delete('gdv_token_exp_'+ctx.clientId);sessionStore.delete('gdv_profile_'+ctx.clientId);}
(async()=>{
ctx.initTokenClient();assert.equal(requests.length,0,'first visit does not prompt');assert.equal(ctx.__redirect,undefined,'first visit does not redirect');
// Remembered boot must reconnect with ZERO clicks: a full-page prompt=none redirect that no
// browser can gesture-block — never the load-time popup Chromium refuses to open.
store.set('gdv_auth_remember','client');ctx.initTokenClient();
assert.equal(requests.length,0,'boot restore must not open a GIS popup');
const bootUrl=ctx.__redirect;
assert.equal(typeof bootUrl,'string','remembered boot performs a full-page silent redirect');
assert.ok(bootUrl.startsWith('https://accounts.google.com/o/oauth2/v2/auth'),'redirect targets the Google auth endpoint');
assert.ok(bootUrl.includes('response_type=token&prompt=none'),'silent implicit-flow params');
assert.ok(bootUrl.includes('include_granted_scopes=true'),'include_granted_scopes=true');
assert.ok(bootUrl.includes('client_id='+encodeURIComponent(ctx.clientId)),'client_id is encoded in the redirect URL');
assert.ok(bootUrl.includes('scope='+encodeURIComponent(ctx.AUTH_SCOPE)),'scope matches the shared AUTH_SCOPE const');
assert.ok(bootUrl.includes('redirect_uri='+encodeURIComponent('https://x.github.io/app/')),'redirect_uri is the app page itself');
assert.equal((driveSource.match(/googleapis\.com\/auth\/drive\.readonly/g)||[]).length,1,'the scope literal lives only in the AUTH_SCOPE const');
const savedNonce=sessionStore.get('gdv_silent_state');
assert.ok(/^[0-9a-f]{24}$/.test(savedNonce),'a 24-hex state nonce is minted via CSPRNG');
assert.ok(bootUrl.includes('state='+savedNonce),'the stored nonce rides in the redirect URL');
assert.equal(sessionStore.get('gdv_silent_hash'),'','the pre-redirect app hash is saved for restoration');
config.error_callback({type:'popup_failed_to_open'});assert.equal(ctx.accessToken,null);
// Popup at page load is gesture-blocked in every browser — the reconnect must
// retry from the FIRST user interaction (one-time gesture hook, never a loop).
assert.equal(typeof ctx.__gesture,'function','a one-time gesture reconnect hook is registered');
ctx.__gesture();assert.equal(requests.length,1);assert.equal(requests[0].prompt,'','gesture reconnect is silent-if-granted');
ctx.initTokenClient();assert.equal(requests.length,1,'re-init must not register a second gesture hook');assert.equal(ctx.__redirect,bootUrl,'re-init must not fire a second silent redirect');assert.equal(sessionStore.get('gdv_silent_state'),savedNonce,'the attempt nonce is minted once per attempt');
const pending=ctx.ensureToken();assert.equal(requests.at(-1).prompt,'');config.callback({access_token:'temporary',expires_in:3600});assert.equal(await pending,'temporary');assert.equal(store.get('gdv_auth_remember'),'client');assert(![...store.values()].includes('temporary'));
const before= requests.length;
const renewed=ctx.ensureToken(true);
assert.equal(requests.length,before+1,'401 retry must request a fresh token even before local expiry');
assert.equal(ctx.accessToken,null,'rejected token must not remain usable');
config.callback({access_token:'renewed',expires_in:3600});assert.equal(await renewed,'renewed');
ctx.tokenExpiry=0;const denied=ctx.ensureToken();config.callback({error:'access_denied'});assert.equal(await denied,null);assert.equal(ctx.accessToken,null);assert.equal(ctx.tokenResolver,null);

// Fragment intake: Google answered the silent redirect. The token applies from the URL
// fragment alone — no popup, no second redirect — and the #/ deep link that was open when
// the redirect started is restored in the same history cleanup.
freshLoad();
ctx.location.hash='#/f/abc';
ctx.initTokenClient();
const fragNonce=sessionStore.get('gdv_silent_state');
assert.notEqual(fragNonce,savedNonce,'each attempt mints a fresh state nonce');
assert.equal(typeof ctx.__redirect,'string','a fresh load re-arms the silent redirect');
const rearmUrl=ctx.__redirect,rFrag=requests.length;
ctx.location.hash='#access_token=tok123&expires_in=3600&state='+fragNonce;
ctx.initTokenClient();
assert.equal(ctx.accessToken,'tok123','fragment token applied without any click');
assert(![...store.values()].includes('tok123'),'token stays memory-only through the fragment path');
assert.equal(store.get('gdv_auth_remember'),'client','remember flag set on a granted silent flow');
assert.equal(ctx.__redirect,rearmUrl,'no second redirect after a granted fragment');
assert.equal(requests.length,rFrag,'fragment intake never opens a popup');
assert.equal(sessionStore.has('gdv_silent_state'),false,'state flag consumed');
assert.equal(sessionStore.has('gdv_silent_hash'),false,'hash flag consumed');
assert.equal(ctx.__replaceState[2],'/app/#/f/abc','OAuth fragment cleaned and the saved #/ deep link restored in one replaceState');

// Error intake: Google refused the silent reconnect (login_required). The answer is consumed,
// nothing is granted, and this load must NOT redirect again — the attempt flag read before
// consumeAuthFragment is what breaks what would otherwise be an infinite redirect loop.
freshLoad();
ctx.location.hash='';
ctx.initTokenClient();
const errNonce=sessionStore.get('gdv_silent_state');
freshLoad();
ctx.location.hash='#error=login_required&state='+errNonce;
const rErr=requests.length;
ctx.initTokenClient();
assert.equal(ctx.accessToken,null,'error fragment grants nothing');
assert.equal(sessionStore.has('gdv_silent_state'),false,'error intake consumes the state flag');
assert.equal(sessionStore.has('gdv_silent_hash'),false,'error intake consumes the hash flag');
assert.equal(ctx.__redirect,undefined,'failed silent attempt must not re-redirect on this load (loop guard)');
assert.equal(requests.length,rErr,'and no popup on the error path');
assert.equal(ctx.__replaceState[2],'/app/','error fragment cleaned');
assert.equal(typeof ctx.__gesture,'function','gesture reconnect hook still registered after an error intake');
// Lost response: the redirect started but Google's answer never landed in the URL. The pending
// attempt flag blocks a second redirect on this load (loop guard), the first click reconnects
// via the popup hook, and that success clears the stale flags so later loads go silent again.
freshLoad();
ctx.location.hash='';
ctx.initTokenClient();
const lostNonce=sessionStore.get('gdv_silent_state');
assert.ok(lostNonce,'attempt flags saved before the lost response');
freshLoad();
const rLost=requests.length;
ctx.initTokenClient();
assert.equal(ctx.__redirect,undefined,'pending silent attempt blocks a new redirect on this load');
assert.equal(requests.length,rLost,'and no popup either');
assert.equal(ctx.authRestoreAttempted,true,'page marked attempted so the reconnect button stays');
assert.equal(sessionStore.get('gdv_silent_state'),lostNonce,'the guard leaves the pending flags alone');
ctx.__gesture();
config.callback({access_token:'recovered',expires_in:3600});
assert.equal(ctx.accessToken,'recovered','first click reconnects via the silent-if-granted popup');
assert.equal(sessionStore.has('gdv_silent_state'),false,'a successful reconnect clears the stale pending state flag');
assert.equal(sessionStore.has('gdv_silent_hash'),false,'a successful reconnect clears the stale pending hash flag');
assert(![...store.values()].includes('recovered'),'recovered token stays memory-only');
freshLoad();
ctx.location.hash='';
ctx.initTokenClient();
assert.equal(typeof ctx.__redirect,'string','silent redirect re-armed after a successful recovery');
assert.notEqual(sessionStore.get('gdv_silent_state'),lostNonce,'the new attempt mints a fresh nonce');
// Stale/foreign OAuth fragment with no saved nonce: cleaned, grants nothing, stays put on a
// load that already attempted the silent reconnect.
freshLoad();
ctx.authRestoreAttempted=true;
sessionStore.delete('gdv_silent_state');sessionStore.delete('gdv_silent_hash');
ctx.location.hash='#access_token=x';
const rStale=requests.length,urlStale=ctx.__redirect;
ctx.initTokenClient();
assert.equal(ctx.accessToken,null,'stale fragment grants nothing');
assert.equal(ctx.__replaceState[2],'/app/','stale fragment cleaned');
assert.equal(ctx.__redirect,urlStale,'stale fragment must not trigger a redirect');
assert.equal(requests.length,rStale,'and no popup');

// Nonce minting requires CSPRNG: crypto.getRandomValues mints the state nonce, and missing crypto fails closed.
ctx.crypto={getRandomValues(arr){for(let i=0;i<arr.length;i++)arr[i]=(i*7+3)&255;}};
const cryptoUrl=ctx.buildSilentAuthUrl();
assert.ok(cryptoUrl.includes('state=030a11181f262d343b424950'),'crypto.getRandomValues mints the state nonce');
delete ctx.crypto;
sessionStore.delete('gdv_silent_state');
sessionStore.delete('gdv_silent_hash');
assert.equal(ctx.buildSilentAuthUrl(),null,'missing CSPRNG must fail closed instead of using Math.random');
assert.equal(sessionStore.has('gdv_silent_state'),false,'failed nonce minting must not write gdv_silent_state');
assert.equal(sessionStore.has('gdv_silent_hash'),false,'failed nonce minting must not write gdv_silent_hash');
ctx.crypto=crypto.webcrypto;

// GIS-delayed/blocked: fragment intake and silent redirect must NOT wait for external GIS script load.
freshLoad();
sessionStore.delete('gdv_silent_state');
sessionStore.delete('gdv_silent_hash');
let gisBlockedCalled = false;
ctx.waitForGis = () => { gisBlockedCalled = true; /* never executes cb synchronously */ };
store.set('gdv_auth_remember','client');
ctx.initTokenClient();
assert.equal(typeof ctx.__redirect,'string','silent redirect initiates immediately without waiting for GIS script');
const blockedNonce = sessionStore.get('gdv_silent_state');
freshLoad();
ctx.location.hash = '#access_token=instant_tok&expires_in=3600&state=' + blockedNonce;
ctx.initTokenClient();
assert.equal(ctx.accessToken,'instant_tok','fragment token applied instantly without waiting for GIS script');
assert.equal(ctx.__replaceState[2],'/app/','fragment cleaned instantly even if GIS script is delayed or blocked');
ctx.waitForGis = cb => cb(); // restore original helper

// Session restore on page refresh (F5):
// When a valid token exists in sessionStorage, initTokenClient() restores accessToken and profile
// immediately without triggering a full-page redirect or opening a popup.
freshLoad();
sessionStore.set('gdv_token_' + ctx.clientId, 'session_valid_token');
sessionStore.set('gdv_token_exp_' + ctx.clientId, String(Date.now() + 3600000));
sessionStore.set('gdv_profile_' + ctx.clientId, JSON.stringify({ name: 'Tester', email: 'test@example.com' }));
ctx.initTokenClient();
assert.equal(ctx.accessToken, 'session_valid_token', 'page refresh restores valid token from sessionStorage');
assert.equal(ctx.userProfile && ctx.userProfile.email, 'test@example.com', 'page refresh restores cached userProfile');
assert.equal(ctx.__redirect, undefined, 'no redirect when session token is active');
assert.equal(ctx.authRestoreAttempted, true, 'auth marked as restored');

// When session token in sessionStorage is expired:
freshLoad();
sessionStore.set('gdv_token_' + ctx.clientId, 'expired_token');
sessionStore.set('gdv_token_exp_' + ctx.clientId, String(Date.now() - 5000));
ctx.initTokenClient();
assert.equal(ctx.accessToken, null, 'expired session token is discarded');
assert.equal(typeof ctx.__redirect, 'string', 'expired token triggers silent redirect re-arm');

// Bug 6a: เมื่อกดออกจากระบบ (Sign out) ต้องปิด Lightbox (ถ้าเปิดรูป/PDF ส่วนตัวค้างอยู่) และล้าง MEDIA_CACHE (gdv-media-v1) ด้วย
const signOutStart = html.indexOf('      function clearAccountLocalCaches()');
const signOutEnd = html.indexOf('      // ===== Extract ID =====', signOutStart);
assert(signOutStart >= 0 && signOutEnd > signOutStart, 'authBtn click listener exists');
let authClickHandler = null, lightboxClosed = 0, videoClosed = 0;
const deletedCaches = [];
const sessionStoreSignOut = new Map([
  ['gdv_token_client', 'private-token'],
  ['gdv_token_exp_client', '9999999999999'],
  ['gdv_profile_client', '{"name":"Tester"}']
]);
const signOutCtx = {
  clientId: 'client',
  MEDIA_CACHE: 'gdv-media-v1',
  authBtn: { addEventListener(ev, fn) { if (ev === 'click') authClickHandler = fn; } },
  accessToken: 'private-token',
  tokenExpiry: Date.now() + 3600000,
  userProfile: { email: 'user@example.com' },
  window: { google: { accounts: { oauth2: { revoke() {} } } } },
  google: { accounts: { oauth2: { revoke() {} } } },
  videoCache: { clear() { return Promise.resolve(); } },
  refreshVideoCacheUI() {},
  caches: { delete(name) { deletedCaches.push(name); return Promise.resolve(true); } },
  localStorage: { length: 0, key() { return null; } },
  mediaThumbs: {},
  folderCoverCache: new Map(),
  sessionStorage: { removeItem: k => sessionStoreSignOut.delete(k) },
  lsRemove(k) { store.delete(k); },
  videoModal: { classList: { contains: c => c === 'show' } },
  lightbox: { classList: { contains: c => c === 'show' } },
  closeVideo() { videoClosed++; },
  closeLightbox() { lightboxClosed++; },
  refreshAuthUI() {},
  showToast() {}
};
vm.createContext(signOutCtx);
vm.runInContext(html.slice(signOutStart, signOutEnd), signOutCtx);
authClickHandler();
assert.equal(signOutCtx.accessToken, null, 'accessToken cleared on sign out');
assert.equal(videoClosed, 1, 'videoModal closed on sign out');
assert.equal(lightboxClosed, 1, 'lightbox closed on sign out so private image/PDF is not left on screen');
assert.deepEqual(deletedCaches, ['gdv-media-v1'], 'MEDIA_CACHE deleted on sign out so private cached blobs do not persist');
assert.equal(sessionStoreSignOut.size, 0, 'sessionStorage token and profile wiped on sign out');

// Worker auto-refresh retry backoff and 401 gdv-auth notification
const { loadDriveExplorerApi } = require('./helpers/load-drive-explorer-api.cjs');
const prevSetTimeout = global.setTimeout;
const prevClearTimeout = global.clearTimeout;
const prevCustomEvent = global.CustomEvent;
try {
  let nextTimerId = 1;
  const timers = new Map();
  const authEvents = [];
  const workerStore = new Map([['gdv_auth_session', 'sealed-tok-1']]);
  const workerSession = new Map();
  let fetchResponder = async () => ({ status: 503, ok: false, headers: { get: () => null } });

  global.setTimeout = (fn, ms) => {
    const id = nextTimerId++;
    timers.set(id, { fn, ms });
    return id;
  };
  global.clearTimeout = (id) => { timers.delete(id); };
  global.CustomEvent = function (type, init) { this.type = type; this.detail = init && init.detail; };

  const workerWin = {
    dispatchEvent(ev) { authEvents.push(ev); }
  };
  const workerBridge = {
    window: workerWin,
    clientId: 'cid-worker',
    accessToken: 'existing-tok',
    tokenExpiry: Date.now() + 3600000,
    userProfile: { email: 'user@example.com' },
    tokenClient: null,
    tokenResolver: null,
    userInfo: { innerHTML: '' },
    authBtnText: { textContent: '' },
    escapeHtml: (s) => String(s || ''),
    escapeAttr: (s) => String(s || ''),
    lsGet: (k) => workerStore.get(k),
    lsSet: (k, v) => workerStore.set(k, v),
    lsRemove: (k) => workerStore.delete(k),
    sessionStorage: {
      getItem: (k) => workerSession.has(k) ? workerSession.get(k) : null,
      setItem: (k, v) => workerSession.set(k, String(v)),
      removeItem: (k) => workerSession.delete(k)
    },
    fetch: (url, ...rest) => String(url).includes('/userinfo')
      ? Promise.resolve({ ok: false, status: 404 })
      : fetchResponder(url, ...rest)
  };
  const workerApi = loadDriveExplorerApi(workerBridge);

  // 503 keeps session and schedules 15s retry
  assert.equal(await workerApi.refreshWorkerSession(), null);
  assert.equal(workerStore.get('gdv_auth_session'), 'sealed-tok-1', 'transient 503 must keep gdv_auth_session');
  assert.equal(timers.size, 1, '503 schedules a retry timer');
  let [t1Id, t1] = [...timers.entries()][0];
  assert.equal(t1.ms, 15000, 'first retry waits 15s');

  // 429 with Retry-After honors server backoff and keeps session
  timers.delete(t1Id);
  fetchResponder = async () => ({ status: 429, ok: false, headers: { get: (h) => h === 'Retry-After' ? '45' : null } });
  assert.equal(await workerApi.refreshWorkerSession(), null);
  assert.equal(workerStore.get('gdv_auth_session'), 'sealed-tok-1', '429 must keep gdv_auth_session');
  assert.equal(timers.size, 1, '429 schedules a retry timer');
  let [t2Id, t2] = [...timers.entries()][0];
  assert.equal(t2.ms, 45000, 'Retry-After=45s honored');

  // Network throw keeps session and backs off further
  timers.delete(t2Id);
  fetchResponder = async () => { throw new Error('offline'); };
  assert.equal(await workerApi.refreshWorkerSession(), null);
  assert.equal(workerStore.get('gdv_auth_session'), 'sealed-tok-1', 'network failure must keep gdv_auth_session');
  assert.equal(timers.size, 1, 'network failure schedules retry');
  let [t3Id, t3] = [...timers.entries()][0];
  assert.equal(t3.ms, 60000, 'third consecutive failure backs off to 60s');

  // Success resets failure count and schedules normal auto-refresh
  timers.delete(t3Id);
  fetchResponder = async () => ({
    status: 200,
    ok: true,
    json: async () => ({ access_token: 'fresh-tok', expires_in: 3600, sessionToken: 'sealed-tok-2' })
  });
  assert.equal(await workerApi.refreshWorkerSession(), 'fresh-tok');
  assert.equal(workerStore.get('gdv_auth_session'), 'sealed-tok-2', 'rotated sessionToken persisted');
  assert.equal(workerBridge.accessToken, 'fresh-tok');
  assert.equal(workerBridge.authBtnText.textContent, 'ออกจากระบบ', '200 updates auth UI to signed in');
  assert.equal(timers.size, 1);
  assert.equal([...timers.values()][0].ms, 3300000, 'normal auto-refresh scheduled for expires_in - 300s');

  // Failure after success restarts backoff at 15s (proving failure counter reset)
  timers.clear();
  fetchResponder = async () => ({ status: 500, ok: false, headers: { get: () => null } });
  assert.equal(await workerApi.refreshWorkerSession(), null);
  assert.equal([...timers.values()][0].ms, 15000, 'failure counter reset after successful refresh');

  // 401 wipes session, clears auth state, emits gdv-auth signedIn:false, and cancels retry timers
  authEvents.length = 0;
  fetchResponder = async () => ({ status: 401, ok: false, headers: { get: () => null } });
  assert.equal(await workerApi.refreshWorkerSession(), null);
  assert.equal(workerStore.has('gdv_auth_session'), false, '401 removes gdv_auth_session');
  assert.equal(workerBridge.accessToken, null, '401 clears accessToken');
  assert.equal(timers.size, 0, '401 must not schedule retry timer');
  assert.notEqual(workerBridge.authBtnText.textContent, 'ออกจากระบบ', '401 updates auth UI to signed out');
  assert.equal(authEvents.length, 1, '401 dispatches gdv-auth event');
  assert.equal(authEvents[0].type, 'gdv-auth');
  assert.equal(authEvents[0].detail.signedIn, false);
} finally {
  global.setTimeout = prevSetTimeout;
  global.clearTimeout = prevClearTimeout;
  if (prevCustomEvent === undefined) delete global.CustomEvent; else global.CustomEvent = prevCustomEvent;
}

// PKCE Redirect Authorization Code flow: buildAuthCodeUrl, consumeAuthCodeCallback,
// ensureToken redirect/fallback, and visibilitychange silent refresh.
{
  const nodeCrypto = require('node:crypto');
  const pkceStore = new Map();
  const pkceSession = new Map();
  const pkceToasts = [];
  const docListeners = new Map();
  let assignedUrl = null;
  let replacedStateArgs = null;
  let gisPopupCalls = 0;
  let statusConfigured = true;
  let exchangeCalls = [];
  let refreshCalls = 0;
  const pkceLoc = {
    origin: 'https://krgame00.github.io',
    pathname: '/Google-Drive-File-Viewer-/',
    search: '',
    hash: '#/f/folder123',
    assign(url) { assignedUrl = url; },
    replace(url) { assignedUrl = url; }
  };
  const pkceBridge = {
    window: { dispatchEvent() {} },
    document: {
      visibilityState: 'visible',
      getElementById: () => null,
      addEventListener(type, fn) { docListeners.set(type, fn); }
    },
    location: pkceLoc,
    history: { replaceState(...args) { replacedStateArgs = args; } },
    crypto: nodeCrypto.webcrypto,
    clientId: 'cid-pkce',
    accessToken: null,
    tokenExpiry: 0,
    userProfile: null,
    authRestoreAttempted: false,
    authGestureHooked: false,
    tokenClient: { requestAccessToken() { gisPopupCalls++; } },
    tokenResolver: null,
    userInfo: { innerHTML: '' },
    authBtnText: { textContent: '' },
    escapeHtml: (s) => String(s || ''),
    escapeAttr: (s) => String(s || ''),
    showToast: (m) => pkceToasts.push(m),
    lsGet: (k) => pkceStore.get(k),
    lsSet: (k, v) => pkceStore.set(k, v),
    lsRemove: (k) => pkceStore.delete(k),
    sessionStorage: {
      getItem: (k) => pkceSession.has(k) ? pkceSession.get(k) : null,
      setItem: (k, v) => pkceSession.set(k, String(v)),
      removeItem: (k) => pkceSession.delete(k)
    },
    fetch: async (url, opts) => {
      const u = String(url);
      if (u.endsWith('/auth/status')) {
        return { ok: true, status: 200, json: async () => ({ ok: true, configured: statusConfigured }) };
      }
      if (u.endsWith('/auth/exchange')) {
        exchangeCalls.push(JSON.parse(opts.body));
        return {
          ok: true,
          status: 200,
          json: async () => ({ ok: true, access_token: 'pkce-live-tok', expires_in: 3600, sessionToken: 'gdv1.sealed.pkce' })
        };
      }
      if (u.endsWith('/auth/refresh')) {
        refreshCalls++;
        return {
          ok: true,
          status: 200,
          json: async () => ({ ok: true, access_token: 'pkce-vis-tok', expires_in: 3600, sessionToken: 'gdv1.sealed.vis' })
        };
      }
      return { ok: false, status: 404, json: async () => ({}) };
    }
  };
  const realSetTimeout = global.setTimeout;
  const realClearTimeout = global.clearTimeout;
  global.setTimeout = () => 1;
  global.clearTimeout = () => {};
  try {
  const pkceApi = loadDriveExplorerApi(pkceBridge);

  // 1. buildAuthCodeUrl creates valid S256 challenge & saves state/verifier/hash/redirect
  const authUrlStr = await pkceApi.buildAuthCodeUrl();
  assert.ok(typeof authUrlStr === 'string' && authUrlStr.startsWith('https://accounts.google.com/o/oauth2/v2/auth?'));
  const authUrl = new URL(authUrlStr);
  assert.equal(authUrl.searchParams.get('response_type'), 'code');
  assert.equal(authUrl.searchParams.get('access_type'), 'offline');
  assert.equal(authUrl.searchParams.get('prompt'), 'consent');
  assert.equal(authUrl.searchParams.get('code_challenge_method'), 'S256');
  const savedVerifier = pkceSession.get('gdv_pkce_verifier');
  const expectedChallenge = nodeCrypto.createHash('sha256').update(savedVerifier).digest('base64url');
  assert.equal(authUrl.searchParams.get('code_challenge'), expectedChallenge, 'S256 code_challenge matches SHA-256 of verifier');
  assert.equal(authUrl.searchParams.get('state'), pkceSession.get('gdv_pkce_state'));
  assert.equal(pkceSession.get('gdv_pkce_hash'), '#/f/folder123');
  assert.equal(pkceSession.get('gdv_pkce_redirect'), 'https://krgame00.github.io/Google-Drive-File-Viewer-/');

  // 2. buildAuthCodeUrl fails closed without WebCrypto
  const noCryptoApi = loadDriveExplorerApi(Object.assign({}, pkceBridge, { crypto: null }));
  const prevCrypto = globalThis.crypto;
  try {
    Object.defineProperty(globalThis, 'crypto', { value: undefined, configurable: true });
    assert.equal(await noCryptoApi.buildAuthCodeUrl(), null, 'buildAuthCodeUrl must return null without WebCrypto');
  } finally {
    Object.defineProperty(globalThis, 'crypto', { value: prevCrypto, configurable: true });
  }

  // 3. consumeAuthCodeCallback rejects mismatched state and cleans URL
  const realState = pkceSession.get('gdv_pkce_state');
  pkceLoc.search = '?code=badcode&state=wrong-state&keep=yes';
  assert.equal(pkceApi.consumeAuthCodeCallback(), false, 'mismatched state must be ignored');
  assert.equal(exchangeCalls.length, 0);
  assert.equal(replacedStateArgs[2], '/Google-Drive-File-Viewer-/?keep=yes#/f/folder123', 'unrelated query and hash preserved');

  // 4. consumeAuthCodeCallback exchanges valid code + verifier, saves sessionToken, sets accessToken
  pkceSession.set('gdv_pkce_state', realState);
  pkceSession.set('gdv_pkce_verifier', savedVerifier);
  pkceSession.set('gdv_pkce_hash', '#/f/folder123');
  pkceSession.set('gdv_pkce_redirect', 'https://krgame00.github.io/Google-Drive-File-Viewer-/');
  pkceLoc.search = '?code=good-auth-code&state=' + realState + '&scope=foo&keep=1';
  assert.equal(pkceApi.consumeAuthCodeCallback(), true);
  await new Promise(r => setImmediate(r));
  await new Promise(r => setImmediate(r));
  assert.equal(exchangeCalls.length, 1);
  assert.deepEqual(exchangeCalls[0], {
    code: 'good-auth-code',
    codeVerifier: savedVerifier,
    redirectUri: 'https://krgame00.github.io/Google-Drive-File-Viewer-/'
  });
  assert.equal(pkceStore.get('gdv_auth_session'), 'gdv1.sealed.pkce');
  assert.equal(pkceBridge.accessToken, 'pkce-live-tok');
  assert.equal(replacedStateArgs[2], '/Google-Drive-File-Viewer-/?keep=1#/f/folder123');
  assert.equal(pkceSession.has('gdv_pkce_verifier'), false, 'verifier cleared after exchange');

  // 5. ensureToken redirects via loc.assign when /auth/status configured: true
  const redirStore = new Map();
  const redirSession = new Map();
  let redirAssigned = null;
  let redirGisCalls = 0;
  statusConfigured = true;
  const redirApi = loadDriveExplorerApi(Object.assign({}, pkceBridge, {
    accessToken: null,
    tokenExpiry: 0,
    location: { origin: 'https://krgame00.github.io', pathname: '/Google-Drive-File-Viewer-/', search: '', hash: '', assign(u) { redirAssigned = u; } },
    tokenClient: { requestAccessToken() { redirGisCalls++; } },
    lsGet: (k) => redirStore.get(k),
    lsSet: (k, v) => redirStore.set(k, v),
    lsRemove: (k) => redirStore.delete(k),
    sessionStorage: {
      getItem: (k) => redirSession.has(k) ? redirSession.get(k) : null,
      setItem: (k, v) => redirSession.set(k, String(v)),
      removeItem: (k) => redirSession.delete(k)
    }
  }));
  redirApi.ensureToken(false);
  await new Promise(r => realSetTimeout(r, 20));
  assert.ok(typeof redirAssigned === 'string' && redirAssigned.includes('code_challenge_method=S256'), 'configured worker triggers PKCE redirect');
  assert.equal(redirGisCalls, 0);

  // 6. ensureToken falls back to GIS popup when /auth/status configured: false
  statusConfigured = false;
  let fbAssigned = null;
  let fbGisCalls = 0;
  const fbApi = loadDriveExplorerApi(Object.assign({}, pkceBridge, {
    accessToken: null,
    tokenExpiry: 0,
    location: { origin: 'https://krgame00.github.io', pathname: '/Google-Drive-File-Viewer-/', search: '', hash: '', assign(u) { fbAssigned = u; } },
    tokenClient: { requestAccessToken() { fbGisCalls++; } },
    lsGet: (k) => redirStore.get(k),
    lsSet: (k, v) => redirStore.set(k, v),
    lsRemove: (k) => redirStore.delete(k),
    sessionStorage: {
      getItem: (k) => redirSession.has(k) ? redirSession.get(k) : null,
      setItem: (k, v) => redirSession.set(k, String(v)),
      removeItem: (k) => redirSession.delete(k)
    }
  }));
  fbApi.ensureToken(false);
  await new Promise(r => realSetTimeout(r, 20));
  assert.equal(fbAssigned, null, 'unconfigured worker must not redirect to PKCE auth URL');
  assert.equal(fbGisCalls, 1, 'unconfigured worker falls back to GIS tokenClient');

  // 7. visibilitychange silently refreshes expired token when gdv_auth_session exists
  docListeners.clear();
  pkceBridge.accessToken = 'pkce-live-tok';
  pkceBridge.tokenExpiry = Date.now() + 3600000;
  pkceLoc.search = '';
  pkceApi.initTokenClient();
  const visHandler = docListeners.get('visibilitychange');
  assert.equal(typeof visHandler, 'function', 'visibilitychange listener registered');
  pkceBridge.tokenExpiry = Date.now() - 1000;
  pkceBridge.accessToken = null;
  const beforeVis = refreshCalls;
  visHandler();
  await new Promise(r => setImmediate(r));
  await new Promise(r => setImmediate(r));
  assert.equal(refreshCalls, beforeVis + 1, 'visibilitychange triggers silent refreshWorkerSession');
  assert.equal(pkceBridge.accessToken, 'pkce-vis-tok');
  } finally {
    global.setTimeout = realSetTimeout;
    global.clearTimeout = realClearTimeout;
  }
}

console.log('PASS silent redirect boot, fragment intake, loop guard, popup fallback, reuse consent, memory-only token and error cleanup');
})().catch(e=>{console.error(e);process.exitCode=1});
