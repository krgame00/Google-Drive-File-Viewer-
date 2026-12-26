const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
const coreJs=fs.readFileSync(path.join(__dirname,'..','personal-sync.js'),'utf8');
const start=coreJs.indexOf('    function validatePersonalData(');
const end=coreJs.indexOf('    function updatePersonalData(');
assert(start>=0&&end>start,'personal data + sync block extracted');
function makeEnv(store){
  const ctx={lsGet:k=>(k in store?store[k]:null),lsSet:(k,v)=>{store[k]=String(v);},getAccessToken:()=>null};
  vm.createContext(ctx);vm.runInContext(coreJs.slice(start,end),ctx);
  return ctx;
}
const localStore={
 gdv_favorites:JSON.stringify([{id:'fav1',name:'Fav'}]),
 gdv_continue:JSON.stringify([{id:'v1',name:'V1',position:100,updated:100}]),
 gdv_watch_later:JSON.stringify([{id:'w1',name:'W1',kind:'video'}]),
 gdv_watched:JSON.stringify(['v1']),
 gdv_covers:JSON.stringify([{id:'fold1',fileId:'c1'}]),
 gdv_hide_covers:'false'
};
const merged=makeEnv({...localStore}).mergePersonalSyncSnapshot({
 format:'gdv-personal-sync',version:1,updatedAt:Date.now(),
 favorites:[{id:'fav2',name:'Fav2'}],watched:['v2'],
 continueWatching:[{id:'v1',name:'V1',position:300,updated:200},{id:'v2',name:'V2',position:50,updated:300}],
 watchLater:[{id:'w2',name:'W2',kind:'image'}],hideCovers:true
});
assert.equal(merged.favorites.length,2,'favorites union by id');
assert.equal(merged.continueWatching.find(x=>x.id==='v1').position,300,'furthest watch position wins');
assert(merged.continueWatching.some(x=>x.id==='v2'),'remote continue entries merge in');
assert.equal(merged.watched.length,2,'watched union');
assert.equal(merged.watchLater.length,2,'watch later union by id');
assert.equal(merged.hideCovers,true,'hideCovers is OR-ed');
assert.equal(merged.covers.length,1,'local covers are preserved (not synced in v1)');

const merged2=makeEnv({...localStore}).mergePersonalSyncSnapshot({format:'gdv-personal-sync',version:1,updatedAt:1});
assert.equal(merged2.favorites.length,1,'empty remote keeps local favorites');
assert.equal(merged2.continueWatching[0].position,100,'empty remote keeps local progress');
assert.equal(merged2.hideCovers,false,'empty remote keeps local hideCovers');

const merged3=makeEnv({...localStore}).mergePersonalSyncSnapshot({format:'gdv-personal-sync',version:1,continueWatching:[{id:'v1',name:'V1',position:20,updated:999}]});
assert.equal(merged3.continueWatching.find(x=>x.id==='v1').position,100,'smaller remote position does not rewind progress');

const merged4=makeEnv({...localStore}).mergePersonalSyncSnapshot({});
assert.equal(merged4.continueWatching.length,1,'malformed remote is treated as empty');

// snapshot shape used for upload
const snapCtx=makeEnv({...localStore});
const snap=snapCtx.personalSyncSnapshot();
assert.equal(snap.format,'gdv-personal-sync');assert.equal(snap.version,1);
assert.equal(snap.watchLater.length,1);assert.equal(typeof snap.updatedAt,'number');
assert.equal(snap.covers,undefined,'covers are excluded from the sync payload');

// Full factory checks: dedup ignores updatedAt, tombstones stop resurrection, 404 resets stale fileId
const { createPersonalSync } = require('../personal-sync.js');
(async () => {
  const prevFetch = global.fetch;
  try {
    const store = new Map([
      ['gdv_favorites', JSON.stringify([{ id: 'fav1', name: 'Fav' }])],
      ['gdv_watch_later', JSON.stringify([{ id: 'w1', name: 'W1', kind: 'video' }])],
      ['gdv_watched', JSON.stringify(['v1'])],
      ['gdv_continue', JSON.stringify([])],
      ['gdv_hide_covers', 'false'],
      ['gdv_sync_file_id', 'stale-file-404']
    ]);
    const patchCalls = [];
    const postCalls = [];
    let forcePatch404 = true;
    global.fetch = async (url, opts = {}) => {
      const u = String(url);
      const method = opts.method || 'GET';
      if (method === 'PATCH') {
        patchCalls.push({ url: u, body: JSON.parse(opts.body) });
        if (forcePatch404 && u.includes('stale-file-404')) {
          forcePatch404 = false;
          return { ok: false, status: 404, json: async () => ({}) };
        }
        return { ok: true, status: 200, json: async () => ({}) };
      }
      if (method === 'POST') {
        postCalls.push(u);
        return { ok: true, status: 200, json: async () => ({ id: 'fresh-sync-id' }) };
      }
      if (u.includes('alt=media')) {
        return {
          ok: true, status: 200,
          json: async () => ({
            format: 'gdv-personal-sync', version: 1, updatedAt: Date.now(),
            favorites: [{ id: 'fav1', name: 'Fav' }],
            watched: ['v1'],
            continueWatching: [],
            watchLater: [{ id: 'w1', name: 'W1', kind: 'video' }],
            hideCovers: false
          })
        };
      }
      return { ok: true, status: 200, json: async () => ({ files: [{ id: 'fresh-sync-id' }] }) };
    };
    const sync = createPersonalSync({
      lsGet: k => store.has(k) ? store.get(k) : null,
      lsSet: (k, v) => store.set(k, String(v)),
      lsRemove: k => store.delete(k),
      getAccessToken: () => 'tok-sync'
    });
    // 1. 404 recovery on push creates a fresh file and succeeds
    await sync.pushPersonalSync(false);
    assert.equal(postCalls.length, 1, '404 PATCH clears stale fileId and creates a new sync file');
    assert.equal(store.get('gdv_sync_file_id'), 'fresh-sync-id');
    assert.equal(patchCalls.length, 2, 'initial 404 attempt plus retry onto new file');

    // 2. Unchanged snapshot dedups even though updatedAt advances
    await new Promise(r => setTimeout(r, 5));
    await sync.pushPersonalSync(false);
    assert.equal(patchCalls.length, 2, 'unchanged payload must not re-upload when only updatedAt differs');

    // 3. Deletion tombstone prevents watchLater resurrection on pull
    sync.recordPersonalDeletion('watchLater', 'w1');
    store.set('gdv_watch_later', '[]');
    const mergedAfterDelete = sync.mergePersonalSyncSnapshot({
      format: 'gdv-personal-sync', version: 1, updatedAt: Date.now(),
      favorites: [{ id: 'fav1', name: 'Fav' }],
      watched: ['v1'],
      continueWatching: [],
      watchLater: [{ id: 'w1', name: 'W1', kind: 'video' }],
      hideCovers: false
    });
    assert.equal(mergedAfterDelete.watchLater.length, 0, 'locally deleted item must not resurrect on merge');

    // 4. resetSyncState clears stored sync pointers
    sync.resetSyncState();
    assert.equal(store.has('gdv_sync_file_id'), false);
    assert.equal(store.has('gdv_sync_last_push'), false);
    console.log('PASS personal sync merge, dedup, tombstone, and 404 recovery');
  } finally {
    global.fetch = prevFetch;
  }
})();
