const {test}=require('node:test'),assert=require('node:assert/strict');
const worker=import('../cloudflare-drive-worker.mjs');
// Each test uses its own file id: the worker remembers per-file parallel state
// in module scope, so a shared id would leak it across tests.
const request=id=>new Request('https://worker.test/?id='+id,{headers:{Range:'bytes=0-'}});
const form=(action='https://drive.usercontent.google.com/download',id='w1')=>'<form action="'+action+'"><input type="hidden" name="id" value="'+id+'"><input type="hidden" name="confirm" value="t"><input type="hidden" name="uuid" value="confirmation-id"></form>';
test('follows all Google confirmation fields and preserves partial video headers',async()=>{
 const {createDriveWorker}=await worker;const calls=[];
 const app=createDriveWorker(async(url,opts)=>{calls.push({url,opts});return calls.length===1?new Response(form('https://drive.usercontent.google.com/download','w1'),{headers:{'Content-Type':'text/html'}}):new Response('data',{status:206,headers:{'Content-Type':'video/mp4','Content-Range':'bytes 0-3/100','Cross-Origin-Resource-Policy':'same-site','Set-Cookie':'private'}})});
 const res=await app.fetch(request('w1'));assert.equal(res.status,206);assert.equal(res.headers.get('Content-Length'),'4','derive exact length from Content-Range when upstream omits it');assert.equal(await res.text(),'data');
 assert.equal(new URL(calls[1].url).searchParams.get('uuid'),'confirmation-id');assert.equal(calls[1].opts.headers.get('Range'),'bytes=0-8388607');
 assert.equal(res.headers.get('Cross-Origin-Resource-Policy'),'cross-origin');assert.equal(res.headers.get('Content-Range'),'bytes 0-3/100');assert.equal(res.headers.get('Set-Cookie'),null);assert.equal(res.headers.get('Accept-Ranges'),null);
});
test('open-ended start and seek requests are bounded while explicit and suffix ranges are unchanged',async()=>{
 const {createDriveWorker}=await worker;
 for(const [id,input,expected] of [['w2a','bytes=0-','bytes=0-8388607'],['w2b','bytes=12345678-','bytes=12345678-20734285'],['w2c','bytes=0-63','bytes=0-63'],['w2d','bytes=-4096','bytes=-4096']]){
  const start=input==='bytes=12345678-'?12345678:0,contentRange='bytes '+start+'-'+(start+3)+'/99999999';
  let actual;const app=createDriveWorker(async(url,opts)=>{if(actual===undefined)actual=opts.headers.get('Range');return new Response('data',{status:206,headers:{'Content-Type':'video/mp4','Content-Range':contentRange,'Content-Length':'4'}})});
  const res=await app.fetch(new Request('https://worker.test/?id='+id,{headers:{Range:input}}));assert.equal(actual,expected);assert.equal(res.headers.get('Content-Range'),contentRange);assert.equal(await res.text(),'data');
 }
});
test('chunking never changes quota errors into video or advertises a fake full response',async()=>{
 const {createDriveWorker}=await worker;let actual;
 const res=await createDriveWorker(async(url,opts)=>{actual=opts.headers.get('Range');return new Response('downloadQuotaExceeded',{status:403,headers:{'Content-Type':'text/plain'}})}).fetch(request('w3'));
 assert.equal(actual,'bytes=0-1048575');assert.equal(res.status,403);assert.equal(res.headers.get('Content-Range'),null);assert.match(res.headers.get('Content-Type'),/json/);
});
test('quota on open ranges tries 8, 2 and 1 MiB at the same offset and stops after success',async()=>{
 const {createDriveWorker}=await worker;const ranges=[];
 const app=createDriveWorker(async(url,opts)=>{ranges.push(opts.headers.get('Range'));return ranges.length<3?new Response('downloadQuotaExceeded',{status:403}):new Response('data',{status:206,headers:{'Content-Type':'video/mp4','Content-Range':'bytes 100-103/99999999'}})});
 const res=await app.fetch(new Request('https://worker.test/?id=w4',{headers:{Range:'bytes=100-'}}));assert.equal(res.status,206);assert.deepEqual(ranges,['bytes=100-8388707','bytes=100-2097251','bytes=100-1048675','bytes=1048676-9437283']);
});
test('persistent quota stops at three requests and explicit intervals never trigger size retries',async()=>{
 const {createDriveWorker}=await worker;
 for(const [id,range,count] of [['w5a','bytes=0-',3],['w5b','bytes=0-63',1],['w5c','bytes=-64',1]]){let calls=0;
  const res=await createDriveWorker(async()=>{calls++;return new Response('downloadQuotaExceeded',{status:403})}).fetch(new Request('https://worker.test/?id='+id,{headers:{Range:range}}));assert.equal(res.status,403);assert.equal(calls,count);
 }
});
test('cancellation prevents a smaller-range retry after a quota response',async()=>{
 const {createDriveWorker}=await worker;const controller=new AbortController();let calls=0;
 const res=await createDriveWorker(async()=>{calls++;controller.abort();return new Response('downloadQuotaExceeded',{status:403})}).fetch(new Request('https://worker.test/?id=w6',{headers:{Range:'bytes=0-'},signal:controller.signal}));
 assert.equal(calls,1);assert.equal(res.status,403);
});
test('ignored and mismatched bounded ranges are cancelled rather than played as a full download',async()=>{
 const {createDriveWorker}=await worker;
 for(const [status,contentRange] of [[200,null],[206,'bytes 5-8/100'],[206,'bytes 0-9999999/10000000'],[206,'bytes 3-0/100']]){
  let cancelled=false;const body=new ReadableStream({cancel(){cancelled=true}});
  const headers={'Content-Type':'video/mp4'};if(contentRange)headers['Content-Range']=contentRange;
  const res=await createDriveWorker(async()=>new Response(body,{status,headers})).fetch(request('w7'));
  assert.equal(res.status,502);assert.equal((await res.json()).error,'upstreamIgnoredRange');assert(cancelled);
 }
});
test('range conversion keeps large offsets exact and leaves downloads without Range alone',async()=>{
 const {boundedMediaRange}=await worker;assert.equal(boundedMediaRange('bytes=9007199254740993-'),'bytes=9007199254740993-9007199263129600');
 assert.equal(boundedMediaRange(null),null);assert.equal(boundedMediaRange('bytes=0-1,4-5'),'bytes=0-1,4-5');
});

test('public streaming preserves a valid partial interval with unknown total',async()=>{
 const {createDriveWorker}=await worker;
 const res=await createDriveWorker(async()=>new Response('data',{status:206,headers:{'Content-Type':'video/mp4','Content-Range':'bytes 0-3/*'}})).fetch(request('w8'));
 assert.equal(res.status,206);assert.equal(res.headers.get('Content-Range'),'bytes 0-3/*');assert.equal(await res.text(),'data');
});
test('HTML quota and unknown HTML never become MP4 responses',async()=>{
 const {createDriveWorker}=await worker;
 for(const [html,status] of [['Too many users have downloaded this file',403],['<html>Sign in</html>',502]]){
  const res=await createDriveWorker(async()=>new Response(html,{headers:{'Content-Type':'text/html'}})).fetch(request('w9'));assert.equal(res.status,status);assert.match(res.headers.get('Content-Type'),/json/);
 }
});
test('confirmation cannot change the file or send fetches to arbitrary hosts',async()=>{
 const {createDriveWorker}=await worker;
 for(const warning of [form('https://attacker.test/download'),form(undefined,'other-file')]){let calls=0;const res=await createDriveWorker(async()=>{calls++;return new Response(warning,{headers:{'Content-Type':'text/html'}})}).fetch(request('w10'));assert.equal(res.status,502);assert.equal(calls,1)}
});
test('HEAD cancels the body and preserves upstream media type',async()=>{
 const {createDriveWorker}=await worker;let cancelled=false;
 const res=await createDriveWorker(async()=>new Response(new ReadableStream({cancel(){cancelled=true}}),{headers:{'Content-Type':'video/quicktime'}})).fetch(new Request('https://worker.test/?id=w11',{method:'HEAD'}));
 assert(cancelled);assert.equal(await res.text(),'');assert.equal(res.headers.get('Content-Type'),'video/quicktime');
});
test('the read-ahead chunk is served without a second upstream fetch',async()=>{
 const {createDriveWorker}=await worker;const ranges=[];
 const app=createDriveWorker(async(url,opts)=>{
  const range=opts.headers.get('Range');ranges.push(range);
  const m=/^bytes=(\d+)-(\d+)$/.exec(range);
  return new Response(range,{status:206,headers:{'Content-Type':'video/mp4','Content-Range':'bytes '+m[1]+'-'+m[2]+'/999999999'}});
 });
 const first=await app.fetch(request('w12'));
 assert.equal(await first.text(),'bytes=0-8388607');
 assert.deepEqual(ranges,['bytes=0-8388607','bytes=8388608-16777215']);
 const second=await app.fetch(new Request('https://worker.test/?id=w12',{headers:{Range:'bytes=8388608-'}}));
 assert.equal(await second.text(),'bytes=8388608-16777215');
 assert.deepEqual(ranges,['bytes=0-8388607','bytes=8388608-16777215','bytes=16777216-25165823'],'the served chunk came from the prefetch, not a new fetch');
});
test('a seek away from the read-ahead aborts the stale prefetch',async()=>{
 const {createDriveWorker}=await worker;const signals=[];
 const app=createDriveWorker(async(url,opts)=>{
  signals.push(opts.signal);
  const m=/^bytes=(\d+)-(\d+)$/.exec(opts.headers.get('Range'));
  return new Response(opts.headers.get('Range'),{status:206,headers:{'Content-Type':'video/mp4','Content-Range':'bytes '+m[1]+'-'+m[2]+'/999999999999'}});
 });
 await app.fetch(request('w13'));
 assert.equal(signals.length,2);assert.equal(signals[1].aborted,false);
 await app.fetch(new Request('https://worker.test/?id=w13',{headers:{Range:'bytes=999999999-'}}));
 assert.equal(signals[1].aborted,true,'the stale read-ahead was aborted');
 assert.equal(signals.length,4,'the seek fetched its own range and started a new read-ahead');
});
test('a failed read-ahead falls back to a fresh upstream fetch',async()=>{
 const {createDriveWorker}=await worker;let n=0;
 const app=createDriveWorker(async(url,opts)=>{
  n++;
  if(n===2) return Promise.reject(new Error('prefetch dropped'));
  const m=/^bytes=(\d+)-(\d+)$/.exec(opts.headers.get('Range'));
  return new Response(opts.headers.get('Range'),{status:206,headers:{'Content-Type':'video/mp4','Content-Range':'bytes '+m[1]+'-'+m[2]+'/999999999'}});
 });
 const first=await app.fetch(request('w14'));
 assert.equal(await first.text(),'bytes=0-8388607');
 const second=await app.fetch(new Request('https://worker.test/?id=w14',{headers:{Range:'bytes=8388608-'}}));
 assert.equal(second.status,206);assert.equal(await second.text(),'bytes=8388608-16777215');
 assert.equal(n,4,'the dropped prefetch triggered one replacement fetch plus the next read-ahead');
});
test('chunks after a length-bearing answer stream eight parallel sub-intervals in order',async()=>{
 const {createDriveWorker}=await worker;const ranges=[];
 const app=createDriveWorker(async(url,opts)=>{
  const range=opts.headers.get('Range');ranges.push(range);
  const m=/^bytes=(\d+)-(\d+)$/.exec(range);
  const body=new Uint8Array(Number(m[2])-Number(m[1])+1);
  body.fill(Number(m[1])/1048576+1);
  return new Response(body,{status:206,headers:{'Content-Type':'video/mp4','Content-Range':'bytes '+m[1]+'-'+m[2]+'/999999999','Content-Length':String(body.length)}});
 });
 const warmup=await app.fetch(request('w15'));
 assert.equal(await warmup.text().then(t=>t.length),8388608,'the warmup chunk is serial and marks the file parallel-capable');
 assert.deepEqual(ranges,['bytes=0-8388607','bytes=8388608-9437183','bytes=9437184-10485759','bytes=10485760-11534335','bytes=11534336-12582911','bytes=12582912-13631487','bytes=13631488-14680063','bytes=14680064-15728639','bytes=15728640-16777215'],'the warmup prefetches the next chunk in parallel');
 const res=await app.fetch(new Request('https://worker.test/?id=w15',{headers:{Range:'bytes=8388608-'}}));
 assert.equal(res.status,206);
 assert.deepEqual(ranges.slice(1,9),['bytes=8388608-9437183','bytes=9437184-10485759','bytes=10485760-11534335','bytes=11534336-12582911','bytes=12582912-13631487','bytes=13631488-14680063','bytes=14680064-15728639','bytes=15728640-16777215']);
 assert.equal(res.headers.get('Content-Range'),'bytes 8388608-16777215/999999999');
 const text=await res.text();
 assert.equal(text.length,8388608);
 assert.equal(text.charCodeAt(0),9);assert.equal(text.charCodeAt(1048576),10);
 assert.equal(text.charCodeAt(2097152),11);assert.equal(text.charCodeAt(3145728),12);
 assert.equal(ranges.length,17,'the read-ahead prefetches the next chunk as eight parallel sub-intervals');
 assert.deepEqual(ranges.slice(9),['bytes=16777216-17825791','bytes=17825792-18874367','bytes=18874368-19922943','bytes=19922944-20971519','bytes=20971520-22020095','bytes=22020096-23068671','bytes=23068672-24117247','bytes=24117248-25165823']);
});
test('a truncated intermediate sub-interval falls back to a single bounded fetch instead of stitching a byte gap',async()=>{
 const {createDriveWorker}=await worker;const ranges=[];
 const app=createDriveWorker(async(url,opts)=>{
  const range=opts.headers.get('Range');ranges.push(range);
  const m=/^bytes=(\d+)-(\d+)$/.exec(range);
  if(ranges.length===1){const body=new Uint8Array(Number(m[2])-Number(m[1])+1);return new Response(body,{status:206,headers:{'Content-Type':'video/mp4','Content-Range':'bytes '+m[1]+'-'+m[2]+'/999999999999','Content-Length':String(body.length)}});}
  if(ranges.length===6) return new Response('abcd',{status:206,headers:{'Content-Type':'video/mp4','Content-Range':'bytes '+m[1]+'-'+(Number(m[1])+3)+'/999999999999','Content-Length':'4'}});
  if(ranges.length>=7&&ranges.length<=9) return new Response('abcd',{status:206,headers:{'Content-Type':'video/mp4','Content-Range':'bytes '+m[1]+'-'+m[2]+'/999999999999','Content-Length':'4'}});
  return new Response(range,{status:206,headers:{'Content-Type':'video/mp4','Content-Range':'bytes '+m[1]+'-'+m[2]+'/999999999999'}});
 });
 await app.fetch(request('w16'));
 const res=await app.fetch(new Request('https://worker.test/?id=w16',{headers:{Range:'bytes=999999999-'}}));
 assert.equal(res.status,206);
 assert.equal(await res.text(),'bytes=999999999-1008388606','truncated intermediate sub-interval must not be stitched into a corrupted stream');
});

test('open-ended media requests stream past the first 8 MiB in one continuous 206 response',async()=>{
 const {createDriveWorker}=await worker;const ranges=[];const total=8388608+100;
 const app=createDriveWorker(async(url,opts)=>{
  const range=opts.headers.get('Range');ranges.push(range);
  const m=/^bytes=(\d+)-(\d+)$/.exec(range);assert(m,'upstream request should be bounded');
  const start=Number(m[1]),end=Math.min(Number(m[2]),total-1),body=new Uint8Array(end-start+1);
  body.fill(start===0?1:2);
  return new Response(body,{status:206,headers:{'Content-Type':'video/mp4','Content-Range':'bytes '+start+'-'+end+'/'+total,'Content-Length':String(body.length),'Accept-Ranges':'bytes'}});
 });
 const res=await app.fetch(new Request('https://worker.test/?id=w17&continuous=1',{headers:{Range:'bytes=0-'}}));
 assert.equal(res.status,206);
 assert.equal(res.headers.get('Content-Range'),'bytes 0-'+(total-1)+'/'+total);
 assert.equal(res.headers.get('Content-Length'),String(total));
 assert.equal(res.headers.get('Accept-Ranges'),'bytes');
 const body=new Uint8Array(await res.arrayBuffer());
 assert.equal(body.length,total,'body must continue past the initial 8 MiB boundary');
 assert.equal(body[0],1);assert.equal(body[8388608],2);
 assert.equal(ranges.length,9,'initial chunk plus eight parallel continuation ranges');
});

test('worker responses expose revision header via CORS without credentials',async()=>{
 const {createDriveWorker,WORKER_REVISION}=await worker;
 assert.match(WORKER_REVISION,/^2026-\d{2}-\d{2}-r\d+$/);
 const optRes=await createDriveWorker().fetch(new Request('https://worker.test/?id=w17',{method:'OPTIONS'}));
 assert.equal(optRes.status,204);
 assert.equal(optRes.headers.get('X-GDV-Worker-Rev'),WORKER_REVISION);
 assert.match(optRes.headers.get('Access-Control-Expose-Headers'),/X-GDV-Worker-Rev/);
 const getRes=await createDriveWorker(async()=>new Response('data',{status:206,headers:{'Content-Type':'video/mp4','Content-Range':'bytes 0-3/100'}})).fetch(request('w17'));
 assert.equal(getRes.status,206);
 assert.equal(getRes.headers.get('X-GDV-Worker-Rev'),WORKER_REVISION);
});

test('telemetry endpoint accepts POST error summary, logs, and GET serves recent reports in JSON and HTML',async()=>{
 const {createDriveWorker}=await worker;
 const app=createDriveWorker();
 const allowedOrigin='https://krgame00.github.io';
 const adminEnv={TELEMETRY_ADMIN_TOKEN:'admin-secret'};
 const opt=await app.fetch(new Request('https://worker.test/telemetry',{method:'OPTIONS',headers:{Origin:allowedOrigin}}),adminEnv);
 assert.equal(opt.status,204);
 assert.equal(opt.headers.get('Access-Control-Allow-Origin'),allowedOrigin);

 const payload={
  fileId:'testFile123',
  title:'Clip A',
  error:'downloadQuotaExceeded',
  detail:'M4/N3/R0',
  routes:[{route:'worker',outcome:'fail'}],
  env:'Chrome 157 Windows'
 };
 const postRes=await app.fetch(new Request('https://worker.test/telemetry',{
  method:'POST',
  headers:{'Content-Type':'application/json',Origin:allowedOrigin},
  body:JSON.stringify(payload)
 }),adminEnv);
 assert.equal(postRes.status,200);
 assert.equal(postRes.headers.get('Access-Control-Allow-Origin'),allowedOrigin);
 const postJson=await postRes.json();
 assert.equal(postJson.ok,true);
 assert.equal(typeof postJson.stored,'number');

 const getRes=await app.fetch(new Request('https://worker.test/telemetry',{
  headers:{Authorization:'Bearer admin-secret'}
 }),adminEnv);
 assert.equal(getRes.status,200);
 const getJson=await getRes.json();
 assert.equal(getJson.ok,true);
 assert.ok(getJson.reports.length>0);
 const last=getJson.reports[0];
 assert.equal(last.fileId,'testFile123');
 assert.equal(last.error,'downloadQuotaExceeded');
 assert.equal(last.detail,'M4/N3/R0');

 const htmlRes=await app.fetch(new Request('https://worker.test/telemetry?format=html',{
  headers:{Authorization:'Bearer admin-secret'}
 }),adminEnv);
 assert.equal(htmlRes.status,200);
 assert.match(htmlRes.headers.get('Content-Type'),/text\/html/);
 assert.equal(htmlRes.headers.get('Referrer-Policy'),'no-referrer');
 const html=await htmlRes.text();
 assert.ok(html.includes('testFile123'));
 assert.ok(html.includes('downloadQuotaExceeded'));
});
test('tail open-ended request reaching known EOF aborts stale prefetch immediately and avoids parallel split past EOF',async()=>{
 const {createDriveWorker}=await worker;const ranges=[],signals=[];
 const app=createDriveWorker(async(url,opts)=>{
  const range=opts.headers.get('Range');ranges.push(range);signals.push(opts.signal);
  const m=/^bytes=(\d+)-(\d+)$/.exec(range);
  const start=Number(m[1]),end=Math.min(Number(m[2]),19999999);
  const body=new Uint8Array(Math.max(1,end-start+1));
  return new Response(body,{status:206,headers:{'Content-Type':'video/mp4','Content-Range':'bytes '+start+'-'+end+'/20000000','Content-Length':String(body.length)}});
 });
 await app.fetch(request('w18'));
 assert.equal(ranges.length,9,'warmup request plus 8 parallel prefetch sub-intervals');
 const tailRes=await app.fetch(new Request('https://worker.test/?id=w18',{headers:{Range:'bytes=19500000-'}}));
 assert.equal(tailRes.status,206);
 assert.ok(signals.slice(1,9).every(s=>s.aborted),'stale prefetch aborted before tail fetch');
 assert.equal(ranges.length,10,'tail request reaching known EOF uses a single bounded fetch instead of 8 parallel sub-intervals past EOF');
 assert.equal(ranges[9],'bytes=19500000-27888607');
});

test('parallelFiles LRU retains parallel capability when switching between multiple video files',async()=>{
 const {createDriveWorker}=await worker;const ranges=[];
 const app=createDriveWorker(async(url,opts)=>{
  const id=new URL(url).searchParams.get('id');
  const range=opts.headers.get('Range');ranges.push(id+':'+range);
  const m=/^bytes=(\d+)-(\d+)$/.exec(range);
  const start=Number(m[1]),end=Number(m[2]);
  const body=new Uint8Array(4);
  return new Response(body,{status:206,headers:{'Content-Type':'video/mp4','Content-Range':'bytes '+start+'-'+end+'/90000000','Content-Length':'4'}});
 });
 await app.fetch(new Request('https://worker.test/?id=fileA',{headers:{Range:'bytes=0-'}}));
 await app.fetch(new Request('https://worker.test/?id=fileB',{headers:{Range:'bytes=0-'}}));
 ranges.length=0;
 const seekA=await app.fetch(new Request('https://worker.test/?id=fileA',{headers:{Range:'bytes=16777216-'}}));
 assert.equal(seekA.status,206);
 assert.ok(ranges.filter(r=>r.startsWith('fileA:')).length>=8,'fileA still streams in 8 parallel sub-intervals after fileB was opened');
});
test('confirmUrlCache reuses confirmed uuid URL on subsequent range requests without re-fetching HTML warning',async()=>{
 const {createDriveWorker}=await worker;const urls=[];
 const app=createDriveWorker(async(url,opts)=>{
  urls.push(String(url));
  if(!String(url).includes('uuid=')){
   return new Response(form('https://drive.usercontent.google.com/download','wConfirmCache'),{headers:{'Content-Type':'text/html'}});
  }
  const m=/^bytes=(\d+)-(\d+)$/.exec(opts.headers.get('Range'));
  return new Response('abcd',{status:206,headers:{'Content-Type':'video/mp4','Content-Range':'bytes '+m[1]+'-'+m[2]+'/50000000'}});
 });
 const r1=await app.fetch(new Request('https://worker.test/?id=wConfirmCache',{headers:{Range:'bytes=0-3'}}));
 assert.equal(r1.status,206);
 assert.equal(urls.length,2,'first chunk took 2 requests (HTML form + confirmed uuid URL)');
 urls.length=0;
 const r2=await app.fetch(new Request('https://worker.test/?id=wConfirmCache',{headers:{Range:'bytes=4-7'}}));
 assert.equal(r2.status,206);
 assert.equal(urls.length,1,'second chunk took only 1 request using cached uuid URL directly');
 assert.match(urls[0],/uuid=confirmation-id/);
});


// pstack-cors-allowlist-tests
test('CORS allowlist accepts GitHub Pages and localhost origins and echoes Vary: Origin', async () => {
  const {createDriveWorker} = await worker;
  const app = createDriveWorker(async () => new Response('ok', {
    status: 206,
    headers: {'Content-Type': 'video/mp4', 'Content-Range': 'bytes 0-1/10'},
  }));
  for (const origin of ['https://krgame00.github.io', 'http://localhost:8080', 'http://127.0.0.1:5173']) {
    const opt = await app.fetch(new Request('https://worker.test/?id=corsOk1', {method: 'OPTIONS', headers: {Origin: origin}}));
    assert.equal(opt.status, 204);
    assert.equal(opt.headers.get('Access-Control-Allow-Origin'), origin);
    assert.match(opt.headers.get('Vary') || '', /Origin/i);
  }
});

test('CORS allowlist blocks unauthorized browser origins with 403 and no ACAO header', async () => {
  const {createDriveWorker} = await worker;
  let fetched = 0;
  const app = createDriveWorker(async () => { fetched++; return new Response('nope', {status: 200}); });
  const res = await app.fetch(new Request('https://worker.test/?id=corsBad1', {
    headers: {Origin: 'https://evil.example', Range: 'bytes=0-'},
  }));
  assert.equal(res.status, 403);
  assert.equal(res.headers.get('Access-Control-Allow-Origin'), null);
  assert.equal((await res.json()).error, 'forbiddenOrigin');
  assert.equal(fetched, 0, 'blocked origin must never trigger an upstream fetch');
});

test('CORS allowlist respects custom env.ALLOWED_ORIGINS override', async () => {
  const {createDriveWorker} = await worker;
  const app = createDriveWorker(async () => new Response('ok', {
    status: 206,
    headers: {'Content-Type': 'video/mp4', 'Content-Range': 'bytes 0-1/10'},
  }));
  const res = await app.fetch(
    new Request('https://worker.test/?id=corsEnv1', {method: 'OPTIONS', headers: {Origin: 'https://custom.example'}}),
    {ALLOWED_ORIGINS: 'https://custom.example, https://krgame00.github.io'}
  );
  assert.equal(res.status, 204);
  assert.equal(res.headers.get('Access-Control-Allow-Origin'), 'https://custom.example');
});

test('Edge Cache serves repeated bounded 206 chunks with X-GDV-Cache: HIT and zero upstream fetches', async () => {
  const {createDriveWorker} = await worker;
  const store = new Map();
  const pending = [];
  const mockCache = {
    async match(req) {
      const entry = store.get(req.url);
      if (!entry) return undefined;
      return new Response(entry.body, {status: entry.status, headers: entry.headers});
    },
    async put(req, res) {
      const body = await res.arrayBuffer();
      store.set(req.url, {status: res.status, headers: new Headers(res.headers), body});
    },
  };
  let upstreamCalls = 0;
  const app = createDriveWorker(async (url, opts) => {
    upstreamCalls++;
    const range = opts.headers.get('Range');
    const m = /^bytes=(\d+)-(\d+)$/.exec(range);
    return new Response('chunk-' + range, {
      status: 206,
      headers: {'Content-Type': 'video/mp4', 'Content-Range': 'bytes ' + m[1] + '-' + m[2] + '/99999999'},
    });
  }, {cache: mockCache});
  const ctx = {waitUntil(p) { pending.push(p); }};
  const r1 = await app.fetch(new Request('https://worker.test/?id=edgeCache1', {headers: {Range: 'bytes=0-'}}), {}, ctx);
  assert.equal(r1.status, 206);
  assert.equal(r1.headers.get('X-GDV-Cache'), 'MISS');
  assert.equal(await r1.text(), 'chunk-bytes=0-8388607');
  await Promise.all(pending);
  const callsAfterFirst = upstreamCalls;
  const r2 = await app.fetch(new Request('https://worker.test/?id=edgeCache1', {headers: {Range: 'bytes=0-'}}), {}, ctx);
  assert.equal(r2.status, 206);
  assert.equal(r2.headers.get('X-GDV-Cache'), 'HIT');
  assert.equal(await r2.text(), 'chunk-bytes=0-8388607');
  assert.equal(upstreamCalls, callsAfterFirst, 'Edge Cache HIT must not trigger another upstream fetch');
});

test('size query hint activates 8-way parallel streaming immediately on cold-start Chunk 0', async () => {
  const {createDriveWorker} = await worker;
  const ranges = [];
  const app = createDriveWorker(async (url, opts) => {
    const range = opts.headers.get('Range');
    ranges.push(range);
    const m = /^bytes=(\d+)-(\d+)$/.exec(range);
    const len = Number(BigInt(m[2]) - BigInt(m[1]) + 1n);
    return new Response('x'.repeat(Math.min(len, 16)), {
      status: 206,
      headers: {'Content-Type': 'video/mp4', 'Content-Range': 'bytes ' + m[1] + '-' + m[2] + '/50000000', 'Content-Length': String(Math.min(len, 16))},
    });
  });
  const res = await app.fetch(new Request('https://worker.test/?id=coldParallel1&size=50000000', {headers: {Range: 'bytes=0-'}}));
  assert.equal(res.status, 206);
  await res.text();
  const chunk0Subranges = ranges.filter(r => /^bytes=(0|1048576|2097152|3145728|4194304|5242880|6291456|7340032)-/.test(r));
  assert.equal(chunk0Subranges.length, 8, 'cold-start Chunk 0 with size hint should split into 8 parallel sub-intervals');
});

test('OAuth /auth/exchange seals refresh_token with AES-GCM, /auth/refresh decrypts it, and /auth/revoke revokes it', async () => {
  const {createDriveWorker} = await worker;
  const calls = [];
  const app = createDriveWorker(async (url, opts) => {
    calls.push({url, body: opts && opts.body});
    if (String(url).includes('/token')) {
      const params = new URLSearchParams(opts.body);
      if (params.get('grant_type') === 'authorization_code') {
        return new Response(JSON.stringify({access_token: 'acc_initial', expires_in: 3600, refresh_token: 'rt_secret_123'}), {
          status: 200, headers: {'Content-Type': 'application/json'},
        });
      }
      if (params.get('grant_type') === 'refresh_token' && params.get('refresh_token') === 'rt_secret_123') {
        return new Response(JSON.stringify({access_token: 'acc_refreshed', expires_in: 3600}), {
          status: 200, headers: {'Content-Type': 'application/json'},
        });
      }
    }
    if (String(url).includes('/revoke')) return new Response('', {status: 200});
    return new Response('bad', {status: 400});
  });
  const env = {GOOGLE_CLIENT_ID: 'cid-1', GOOGLE_CLIENT_SECRET: 'sec-1', SESSION_SECRET: 'session-sec-1'};
  const authHeaders = {'Content-Type': 'application/json', Origin: 'https://krgame00.github.io'};

  // 1. Exchange code -> sealed sessionToken (never leaks raw refresh_token)
  const exRes = await app.fetch(new Request('https://worker.test/auth/exchange', {
    method: 'POST', headers: authHeaders,
    body: JSON.stringify({code: 'auth-code-1', redirectUri: 'postmessage'}),
  }), env);
  assert.equal(exRes.status, 200);
  assert.equal(exRes.headers.get('Access-Control-Allow-Origin'), 'https://krgame00.github.io');
  const exData = await exRes.json();
  assert.equal(exData.access_token, 'acc_initial');
  assert.match(exData.sessionToken, /^gdv1\./);
  assert.equal(JSON.stringify(exData).includes('rt_secret_123'), false, 'raw refresh_token must never leak to client');

  // 2. Refresh using sealed sessionToken
  const refRes = await app.fetch(new Request('https://worker.test/auth/refresh', {
    method: 'POST', headers: authHeaders,
    body: JSON.stringify({sessionToken: exData.sessionToken}),
  }), env);
  assert.equal(refRes.status, 200);
  assert.equal((await refRes.json()).access_token, 'acc_refreshed');

  // 3. Tampered sessionToken rejected with 401 and zero upstream calls
  const countBeforeTamper = calls.length;
  const badRes = await app.fetch(new Request('https://worker.test/auth/refresh', {
    method: 'POST', headers: authHeaders,
    body: JSON.stringify({sessionToken: exData.sessionToken + 'tamper'}),
  }), env);
  assert.equal(badRes.status, 401);
  assert.equal(calls.length, countBeforeTamper);

  // 4. Revoke decrypts & revokes with Google via POST form body (RFC 7009) without query string token
  const revRes = await app.fetch(new Request('https://worker.test/auth/revoke', {
    method: 'POST', headers: authHeaders,
    body: JSON.stringify({sessionToken: exData.sessionToken}),
  }), env);
  assert.equal(revRes.status, 200);
  const revBody = await revRes.json();
  assert.equal(revBody.ok, true);
  assert.equal(revBody.revoked, true);
  assert.equal(calls.some(c => String(c.url).includes('?token=')), false, 'refresh token must never appear in revoke URL query string');
  assert.ok(calls.some(c => String(c.url) === 'https://oauth2.googleapis.com/revoke' && new URLSearchParams(c.body).get('token') === 'rt_secret_123'));

  // 5. Unconfigured Worker returns 503 authNotConfigured
  const unconfRes = await app.fetch(new Request('https://worker.test/auth/refresh', {
    method: 'POST', headers: authHeaders,
    body: JSON.stringify({sessionToken: exData.sessionToken}),
  }), {});
  assert.equal(unconfRes.status, 503);
  assert.equal((await unconfRes.json()).error, 'authNotConfigured');
});

test('telemetry GET fails closed without token, rejects query tokens, and POST enforces origin, size, and rate limits', async () => {
  const {createDriveWorker} = await worker;
  const app = createDriveWorker(fetch, {telemetryRateLimitMax: 2, telemetryRateLimitWindowMs: 60000});
  const allowedOrigin = 'https://krgame00.github.io';

  const unconfGet = await app.fetch(new Request('https://worker.test/telemetry'), {});
  assert.equal(unconfGet.status, 503);
  assert.equal((await unconfGet.json()).error, 'telemetryAuthNotConfigured');

  const adminEnv = {TELEMETRY_ADMIN_TOKEN: 'secret-admin-tok'};
  const noTokGet = await app.fetch(new Request('https://worker.test/telemetry'), adminEnv);
  assert.equal(noTokGet.status, 401);
  assert.equal((await noTokGet.json()).error, 'unauthorized');

  const queryTokGet = await app.fetch(new Request('https://worker.test/telemetry?token=secret-admin-tok'), adminEnv);
  assert.equal(queryTokGet.status, 401);

  const wrongTokGet = await app.fetch(new Request('https://worker.test/telemetry', {
    headers: {'X-GDV-Telemetry-Token': 'wrong-token'},
  }), adminEnv);
  assert.equal(wrongTokGet.status, 401);

  const headerTokGet = await app.fetch(new Request('https://worker.test/telemetry', {
    headers: {'X-GDV-Telemetry-Token': 'secret-admin-tok'},
  }), adminEnv);
  assert.equal(headerTokGet.status, 200);
  assert.equal(headerTokGet.headers.get('X-Content-Type-Options'), 'nosniff');

  const htmlTokGet = await app.fetch(new Request('https://worker.test/telemetry?format=html', {
    headers: {'X-GDV-Telemetry-Token': 'secret-admin-tok'},
  }), adminEnv);
  assert.equal(htmlTokGet.status, 200);
  assert.equal(htmlTokGet.headers.get('X-Content-Type-Options'), 'nosniff');
  assert.equal(htmlTokGet.headers.get('X-Frame-Options'), 'DENY');
  assert.equal(htmlTokGet.headers.get('Cross-Origin-Resource-Policy'), 'same-origin');
  const htmlCsp = htmlTokGet.headers.get('Content-Security-Policy') || '';
  assert.match(htmlCsp, /default-src 'none'/);
  assert.match(htmlCsp, /frame-ancestors 'none'/);

  const noOriginPost = await app.fetch(new Request('https://worker.test/telemetry', {
    method: 'POST',
    headers: {'Content-Type': 'application/json'},
    body: JSON.stringify({fileId: 'f1'}),
  }), adminEnv);
  assert.equal(noOriginPost.status, 403);
  assert.equal((await noOriginPost.json()).error, 'forbiddenOrigin');

  const bigPost = await app.fetch(new Request('https://worker.test/telemetry', {
    method: 'POST',
    headers: {'Content-Type': 'application/json', Origin: allowedOrigin, 'CF-Connecting-IP': '1.2.3.4'},
    body: JSON.stringify({fileId: 'f1', detail: 'a'.repeat(9000)}),
  }), adminEnv);
  assert.equal(bigPost.status, 413);
  assert.equal((await bigPost.json()).error, 'payloadTooLarge');

  const okPost = await app.fetch(new Request('https://worker.test/telemetry', {
    method: 'POST',
    headers: {'Content-Type': 'application/json', Origin: allowedOrigin, 'CF-Connecting-IP': '1.2.3.4'},
    body: JSON.stringify({fileId: 'f1'}),
  }), adminEnv);
  assert.equal(okPost.status, 200);

  const limitedPost = await app.fetch(new Request('https://worker.test/telemetry', {
    method: 'POST',
    headers: {'Content-Type': 'application/json', Origin: allowedOrigin, 'CF-Connecting-IP': '1.2.3.4'},
    body: JSON.stringify({fileId: 'f1'}),
  }), adminEnv);
  assert.equal(limitedPost.status, 429);
  assert.equal((await limitedPost.json()).error, 'rateLimited');
  assert.ok(Number(limitedPost.headers.get('Retry-After')) >= 1);
});

test('auth endpoints require allowed Origin, fail closed without SESSION_SECRET, and allowlist redirectUri', async () => {
  const {createDriveWorker, isOriginAllowed} = await worker;
  assert.equal(isOriginAllowed(null), false, 'missing Origin is not treated as allowlisted');
  assert.equal(isOriginAllowed(''), false);
  for (const ok of [
    'https://krgame00.github.io',
    'http://localhost',
    'http://localhost:8765',
    'http://127.0.0.1',
    'http://127.0.0.1:3000',
  ]) {
    assert.equal(isOriginAllowed(ok), true, 'expected allowed Origin: ' + ok);
  }
  for (const bad of [
    'http://localhost:80@evil.example',
    'http://127.0.0.1:80@evil.example',
    'http://localhost:8765/path',
    'http://localhost:99999',
    'http://localhost:evil',
    'http://localhost:',
    'http://localhost.evil.example:8765',
    'https://localhost:8765',
  ]) {
    assert.equal(isOriginAllowed(bad), false, 'expected rejected Origin: ' + bad);
  }

  let upstreamCalls = 0;
  const app = createDriveWorker(async () => {
    upstreamCalls++;
    return new Response(JSON.stringify({access_token: 'ok-tok', expires_in: 3600}), {
      status: 200, headers: {'Content-Type': 'application/json'},
    });
  });

  const envFull = {GOOGLE_CLIENT_ID: 'cid-1', GOOGLE_CLIENT_SECRET: 'sec-1', SESSION_SECRET: 'sess-1'};
  for (const ep of ['/auth/exchange', '/auth/refresh', '/auth/revoke']) {
    const res = await app.fetch(new Request('https://worker.test' + ep, {
      method: 'POST',
      headers: {'Content-Type': 'application/json'},
      body: JSON.stringify({code: 'c', sessionToken: 's'}),
    }), envFull);
    assert.equal(res.status, 403, ep + ' must reject missing Origin');
    assert.equal((await res.json()).error, 'forbiddenOrigin');
  }
  const spoofOriginRes = await app.fetch(new Request('https://worker.test/auth/refresh', {
    method: 'POST',
    headers: {'Content-Type': 'application/json', Origin: 'http://localhost:80@evil.example'},
    body: JSON.stringify({sessionToken: 's'}),
  }), envFull);
  assert.equal(spoofOriginRes.status, 403, '/auth/refresh must reject spoofed localhost Origin');
  assert.equal((await spoofOriginRes.json()).error, 'forbiddenOrigin');

  const originHeaders = {'Content-Type': 'application/json', Origin: 'https://krgame00.github.io'};
  const envNoSessionSecret = {GOOGLE_CLIENT_ID: 'cid-1', GOOGLE_CLIENT_SECRET: 'sec-1'};
  for (const ep of ['/auth/exchange', '/auth/refresh']) {
    const res = await app.fetch(new Request('https://worker.test' + ep, {
      method: 'POST',
      headers: originHeaders,
      body: JSON.stringify({code: 'c', sessionToken: 'gdv1.a.b'}),
    }), envNoSessionSecret);
    assert.equal(res.status, 503, ep + ' must fail closed without SESSION_SECRET');
    assert.equal((await res.json()).error, 'authNotConfigured');
  }

  const badRedirect = await app.fetch(new Request('https://worker.test/auth/exchange', {
    method: 'POST',
    headers: originHeaders,
    body: JSON.stringify({code: 'c', redirectUri: 'https://evil.example/cb'}),
  }), envFull);
  assert.equal(badRedirect.status, 400);
  assert.equal((await badRedirect.json()).error, 'invalidRedirectUri');
  assert.equal(upstreamCalls, 0, 'disallowed redirectUri must not hit Google OAuth');

  const okRedirect = await app.fetch(new Request('https://worker.test/auth/exchange', {
    method: 'POST',
    headers: originHeaders,
    body: JSON.stringify({code: 'c', redirectUri: 'https://krgame00.github.io/Google-Drive-File-Viewer-/'}),
  }), envFull);
  assert.equal(okRedirect.status, 200);
  assert.equal(upstreamCalls, 1);

  const okPostmessage = await app.fetch(new Request('https://worker.test/auth/exchange', {
    method: 'POST',
    headers: originHeaders,
    body: JSON.stringify({code: 'c', redirectUri: 'postmessage'}),
  }), envFull);
  assert.equal(okPostmessage.status, 200);
  assert.equal(upstreamCalls, 2);
});

test('public media GET without Origin still succeeds for video tags and VLC', async () => {
  const {createDriveWorker} = await worker;
  const app = createDriveWorker(async () => new Response('data', {
    status: 206,
    headers: {'Content-Type': 'video/mp4', 'Content-Range': 'bytes 0-3/10'},
  }));
  const res = await app.fetch(new Request('https://worker.test/?id=publicNoOrigin1', {
    headers: {Range: 'bytes=0-3'},
  }));
  assert.equal(res.status, 206);
  assert.equal(await res.text(), 'data');
});

test('concurrent streaming keeps per-file read-ahead prefetch isolated across files', async () => {
  const {createDriveWorker} = await worker;
  const fetches = [];
  const app = createDriveWorker(async (url, opts) => {
    const id = new URL(url).searchParams.get('id');
    const range = opts.headers.get('Range');
    fetches.push({id, range, signal: opts.signal});
    const m = /^bytes=(\d+)-(\d+)$/.exec(range);
    return new Response(id + ':' + range, {
      status: 206,
      headers: {'Content-Type': 'video/mp4', 'Content-Range': 'bytes ' + m[1] + '-' + m[2] + '/999999999'},
    });
  });

  const a1 = await app.fetch(new Request('https://worker.test/?id=concurrentA', {headers: {Range: 'bytes=0-'}}));
  assert.equal(await a1.text(), 'concurrentA:bytes=0-8388607');
  const aPrefetch = fetches.find(f => f.id === 'concurrentA' && f.range === 'bytes=8388608-16777215');
  assert.ok(aPrefetch, 'fileA should prefetch chunk 1');
  assert.equal(aPrefetch.signal.aborted, false);

  await app.fetch(new Request('https://worker.test/?id=concurrentB', {headers: {Range: 'bytes=0-'}}));
  await app.fetch(new Request('https://worker.test/?id=concurrentB', {headers: {Range: 'bytes=50000000-'}}));
  assert.equal(aPrefetch.signal.aborted, false, 'fileB streaming and seeking must not abort fileA prefetch');

  const a2 = await app.fetch(new Request('https://worker.test/?id=concurrentA', {headers: {Range: 'bytes=8388608-'}}));
  assert.equal(await a2.text(), 'concurrentA:bytes=8388608-16777215');
  assert.equal(
    fetches.filter(f => f.id === 'concurrentA' && f.range === 'bytes=8388608-16777215').length,
    1,
    'fileA chunk 1 must be served from its preserved prefetch without an extra upstream fetch'
  );
});

test('Worker /auth/status, PKCE codeVerifier, Origin AAD binding, sliding TTL, body cap, rate limit, exact routing, and telemetry route sanitization', async () => {
  const {createDriveWorker, WORKER_REVISION} = await worker;
  let fakeNow = 1700000000000;
  let lastTokenBody = '';
  const app = createDriveWorker(async (url, opts) => {
    if (String(url).includes('/token')) {
      lastTokenBody = String(opts && opts.body || '');
      const params = new URLSearchParams(lastTokenBody);
      if (params.get('grant_type') === 'authorization_code') {
        return new Response(JSON.stringify({access_token: 'pkce_acc_1', expires_in: 3600, refresh_token: 'pkce_rt_1'}), {
          status: 200, headers: {'Content-Type': 'application/json'},
        });
      }
      if (params.get('grant_type') === 'refresh_token') {
        return new Response(JSON.stringify({access_token: 'pkce_acc_2', expires_in: 3600}), {
          status: 200, headers: {'Content-Type': 'application/json'},
        });
      }
    }
    return new Response('', {status: 200});
  }, {
    now: () => fakeNow,
    sessionMaxAgeMs: 10000,
    authMaxBytes: 4096,
    authRateLimitMax: 20,
    authRateLimitWindowMs: 60000,
  });

  const env = {GOOGLE_CLIENT_ID: 'cid-1', GOOGLE_CLIENT_SECRET: 'sec-1', SESSION_SECRET: 'sess-secret-1'};
  const originProd = 'https://krgame00.github.io';
  const originLocal = 'http://localhost:8000';

  // /auth/status configured vs unconfigured + origin check
  const statusNoOrigin = await app.fetch(new Request('https://worker.test/auth/status'), env);
  assert.equal(statusNoOrigin.status, 403);
  const statusUnconf = await app.fetch(new Request('https://worker.test/auth/status', {headers: {Origin: originProd}}), {});
  assert.equal(statusUnconf.status, 200);
  assert.deepEqual(await statusUnconf.json(), {ok: true, configured: false, revision: WORKER_REVISION});
  const statusConf = await app.fetch(new Request('https://worker.test/auth/status', {headers: {Origin: originProd}}), env);
  assert.equal(statusConf.status, 200);
  assert.deepEqual(await statusConf.json(), {ok: true, configured: true, revision: WORKER_REVISION});

  // Exact routing: /x/auth/exchange and /?telemetry must not reach auth or telemetry handlers
  const spoofAuthPath = await app.fetch(new Request('https://worker.test/x/auth/exchange', {method: 'POST', headers: {Origin: originProd}}), env);
  assert.equal(spoofAuthPath.status, 405, 'non-exact auth path must fall through to media handler');
  const spoofTelemetryQuery = await app.fetch(new Request('https://worker.test/?telemetry=1', {method: 'POST', headers: {Origin: originProd}}), env);
  assert.equal(spoofTelemetryQuery.status, 405, 'query param ?telemetry must not route to telemetry handler');

  // Invalid PKCE codeVerifier rejected before calling Google
  const badVerifierRes = await app.fetch(new Request('https://worker.test/auth/exchange', {
    method: 'POST',
    headers: {'Content-Type': 'application/json', Origin: originProd, 'CF-Connecting-IP': '10.0.0.1'},
    body: JSON.stringify({code: 'c1', redirectUri: originProd + '/app/', codeVerifier: 'short'}),
  }), env);
  assert.equal(badVerifierRes.status, 400);
  assert.equal((await badVerifierRes.json()).error, 'invalidCodeVerifier');

  // Valid PKCE codeVerifier forwarded to Google as code_verifier
  const validVerifier = 'a'.repeat(43);
  const exRes = await app.fetch(new Request('https://worker.test/auth/exchange', {
    method: 'POST',
    headers: {'Content-Type': 'application/json', Origin: originProd, 'CF-Connecting-IP': '10.0.0.1'},
    body: JSON.stringify({code: 'c2', redirectUri: originProd + '/app/', codeVerifier: validVerifier}),
  }), env);
  assert.equal(exRes.status, 200);
  assert.equal(new URLSearchParams(lastTokenBody).get('code_verifier'), validVerifier);
  const exData = await exRes.json();
  assert.match(exData.sessionToken, /^gdv1\./);

  // Origin AAD binding: token sealed for originProd fails when replayed from originLocal
  const wrongOriginRes = await app.fetch(new Request('https://worker.test/auth/refresh', {
    method: 'POST',
    headers: {'Content-Type': 'application/json', Origin: originLocal, 'CF-Connecting-IP': '10.0.0.2'},
    body: JSON.stringify({sessionToken: exData.sessionToken}),
  }), env);
  assert.equal(wrongOriginRes.status, 401);
  assert.equal((await wrongOriginRes.json()).error, 'invalidSession');

  // Sliding TTL: refreshing within TTL returns a fresh sessionToken that stays valid past original expiry
  fakeNow += 6000;
  const refRes = await app.fetch(new Request('https://worker.test/auth/refresh', {
    method: 'POST',
    headers: {'Content-Type': 'application/json', Origin: originProd, 'CF-Connecting-IP': '10.0.0.1'},
    body: JSON.stringify({sessionToken: exData.sessionToken}),
  }), env);
  assert.equal(refRes.status, 200);
  const refData = await refRes.json();
  assert.match(refData.sessionToken, /^gdv1\./);
  assert.notEqual(refData.sessionToken, exData.sessionToken);

  fakeNow += 6000; // original token is now 12s old (> 10s TTL), refreshed token is only 6s old
  const expiredRes = await app.fetch(new Request('https://worker.test/auth/refresh', {
    method: 'POST',
    headers: {'Content-Type': 'application/json', Origin: originProd, 'CF-Connecting-IP': '10.0.0.1'},
    body: JSON.stringify({sessionToken: exData.sessionToken}),
  }), env);
  assert.equal(expiredRes.status, 401);

  const renewedRes = await app.fetch(new Request('https://worker.test/auth/refresh', {
    method: 'POST',
    headers: {'Content-Type': 'application/json', Origin: originProd, 'CF-Connecting-IP': '10.0.0.1'},
    body: JSON.stringify({sessionToken: refData.sessionToken}),
  }), env);
  assert.equal(renewedRes.status, 200);

  // Oversized /auth/* body rejected with 413
  const bigAuthRes = await app.fetch(new Request('https://worker.test/auth/refresh', {
    method: 'POST',
    headers: {'Content-Type': 'application/json', Origin: originProd, 'CF-Connecting-IP': '10.0.0.3'},
    body: JSON.stringify({sessionToken: 'x'.repeat(5000)}),
  }), env);
  assert.equal(bigAuthRes.status, 413);
  assert.equal((await bigAuthRes.json()).error, 'payloadTooLarge');

  // Auth rate limit returns 429 with Retry-After
  const limitedApp = createDriveWorker(async () => new Response('', {status: 200}), {
    now: () => fakeNow, authRateLimitMax: 2, authRateLimitWindowMs: 60000,
  });
  for (let i = 0; i < 2; i++) {
    await limitedApp.fetch(new Request('https://worker.test/auth/revoke', {
      method: 'POST',
      headers: {'Content-Type': 'application/json', Origin: originProd, 'CF-Connecting-IP': '9.9.9.9'},
      body: JSON.stringify({sessionToken: 'bad'}),
    }), env);
  }
  const rlRes = await limitedApp.fetch(new Request('https://worker.test/auth/revoke', {
    method: 'POST',
    headers: {'Content-Type': 'application/json', Origin: originProd, 'CF-Connecting-IP': '9.9.9.9'},
    body: JSON.stringify({sessionToken: 'bad'}),
  }), env);
  assert.equal(rlRes.status, 429);
  assert.ok(Number(rlRes.headers.get('Retry-After')) >= 1);

  // Telemetry sanitizes routes array entries (drops primitives/nulls, truncates fields)
  const adminEnv = {TELEMETRY_ADMIN_TOKEN: 'admin-tok-san'};
  const telPost = await app.fetch(new Request('https://worker.test/telemetry', {
    method: 'POST',
    headers: {'Content-Type': 'application/json', Origin: originProd, 'CF-Connecting-IP': '10.0.0.4'},
    body: JSON.stringify({fileId: 'f-san', routes: ['bad-str', null, {t: 1.5, e: 'e'.repeat(40), d: 'd'.repeat(300), extra: 1}]}),
  }), adminEnv);
  assert.equal(telPost.status, 200);
  const telGet = await app.fetch(new Request('https://worker.test/telemetry', {headers: {'X-GDV-Telemetry-Token': 'admin-tok-san'}}), adminEnv);
  const telData = await telGet.json();
  assert.equal(telData.reports[0].routes.length, 1);
  assert.deepEqual(Object.keys(telData.reports[0].routes[0]).sort(), ['d', 'e', 't']);
  assert.equal(telData.reports[0].routes[0].e.length, 24);
  assert.equal(telData.reports[0].routes[0].d.length, 220);
});

test('worker isolates confirmUrlCache/parallelFiles per instance and honors injected clock', async () => {
  const {createDriveWorker} = await worker;
  let fakeNow = 1_700_000_000_000;
  const leakId = 'isoConfirmFile001';
  const w1 = createDriveWorker(async (url) => {
    if (!String(url).includes('uuid=')) {
      return new Response(form('https://drive.usercontent.google.com/download', leakId), {headers: {'Content-Type': 'text/html'}});
    }
    return new Response('abcd', {status: 206, headers: {'Content-Type': 'video/mp4', 'Content-Range': 'bytes 0-3/100', 'Content-Length': '4'}});
  }, {now: () => fakeNow, cache: null, quietLogs: true});
  const r1 = await w1.fetch(new Request('https://worker.test/?id=' + leakId, {headers: {Range: 'bytes=0-3'}}));
  assert.equal(r1.status, 206);
  await r1.arrayBuffer();

  const w2Urls = [];
  const w2 = createDriveWorker(async (url) => {
    w2Urls.push(String(url));
    return new Response('abcd', {status: 206, headers: {'Content-Type': 'video/mp4', 'Content-Range': 'bytes 0-3/100', 'Content-Length': '4'}});
  }, {now: () => fakeNow, cache: null, quietLogs: true});
  const r2 = await w2.fetch(new Request('https://worker.test/?id=' + leakId, {headers: {Range: 'bytes=0-3'}}));
  assert.equal(r2.status, 206);
  await r2.arrayBuffer();
  assert.equal(w2Urls[0].includes('uuid='), false, 'second worker instance must not inherit confirmUrlCache from first');

  const telApp = createDriveWorker(fetch, {now: () => fakeNow, telemetryRateLimitMax: 1, telemetryRateLimitWindowMs: 60000, quietLogs: true});
  const postTel = () => telApp.fetch(new Request('https://worker.test/telemetry', {
    method: 'POST',
    headers: {'Content-Type': 'application/json', Origin: 'https://krgame00.github.io', 'CF-Connecting-IP': '198.51.100.77'},
    body: JSON.stringify({fileId: 't1', error: 'e1'}),
  }), {});
  assert.equal((await postTel()).status, 200);
  assert.equal((await postTel()).status, 429);
  fakeNow += 61000;
  assert.equal((await postTel()).status, 200, 'telemetry rate limit must reset according to injected clock');
});

test('worker OAuth calls enforce AbortSignal timeouts and surface revoke failures cleanly', async () => {
  const {createDriveWorker} = await worker;
  const env = {GOOGLE_CLIENT_ID: 'cid-t', GOOGLE_CLIENT_SECRET: 'sec-t', SESSION_SECRET: 'sess-t'};
  const origin = 'https://krgame00.github.io';
  const signals = [];
  let mode = 'normal';
  const app = createDriveWorker(async (url, opts = {}) => {
    signals.push({url: String(url), hasSignal: Boolean(opts.signal)});
    if (mode === 'hang') {
      return new Promise((_, reject) => {
        opts.signal.addEventListener('abort', () => {
          const e = new Error('aborted');
          e.name = 'AbortError';
          reject(e);
        });
      });
    }
    if (mode === 'revoke500' && String(url).includes('/revoke')) {
      return new Response('err', {status: 500});
    }
    if (String(url).includes('/token')) {
      return new Response(JSON.stringify({access_token: 'at-t', expires_in: 3600, refresh_token: 'rt-t'}), {
        status: 200, headers: {'Content-Type': 'application/json'},
      });
    }
    return new Response('', {status: 200});
  }, {authTimeoutMs: 40, quietLogs: true});

  const exRes = await app.fetch(new Request('https://worker.test/auth/exchange', {
    method: 'POST', headers: {'Content-Type': 'application/json', Origin: origin, 'CF-Connecting-IP': '198.51.100.1'},
    body: JSON.stringify({code: 'c-ok', redirectUri: 'postmessage'}),
  }), env);
  assert.equal(exRes.status, 200);
  const {sessionToken} = await exRes.json();

  mode = 'revoke500';
  const revFail = await app.fetch(new Request('https://worker.test/auth/revoke', {
    method: 'POST', headers: {'Content-Type': 'application/json', Origin: origin, 'CF-Connecting-IP': '198.51.100.2'},
    body: JSON.stringify({sessionToken}),
  }), env);
  assert.equal(revFail.status, 502);
  assert.equal((await revFail.json()).error, 'tokenRevokeFailed');

  mode = 'hang';
  const exTimeout = await app.fetch(new Request('https://worker.test/auth/exchange', {
    method: 'POST', headers: {'Content-Type': 'application/json', Origin: origin, 'CF-Connecting-IP': '198.51.100.3'},
    body: JSON.stringify({code: 'c-slow', redirectUri: 'postmessage'}),
  }), env);
  assert.equal(exTimeout.status, 504);
  assert.equal((await exTimeout.json()).error, 'upstreamTimeout');
  assert.ok(signals.every(s => s.hasSignal), 'every OAuth upstream call must attach AbortSignal');
});

test('worker returns Allow on 405, X-Request-Id everywhere, rate limits media proxy, and caps continuous fan-out', async () => {
  const {createDriveWorker} = await worker;
  const origin = 'https://krgame00.github.io';
  const app = createDriveWorker(async () => new Response('abcd', {
    status: 206, headers: {'Content-Type': 'video/mp4', 'Content-Range': 'bytes 0-3/100', 'Content-Length': '4'},
  }), {mediaRateLimitMax: 2, mediaRateLimitWindowMs: 60000, quietLogs: true});

  const checks = [
    [new Request('https://worker.test/auth/status', {method: 'DELETE', headers: {Origin: origin}}), 'GET, OPTIONS'],
    [new Request('https://worker.test/auth/exchange', {method: 'DELETE', headers: {Origin: origin}}), 'POST, OPTIONS'],
    [new Request('https://worker.test/telemetry', {method: 'DELETE', headers: {Origin: origin}}), 'GET, POST, OPTIONS'],
    [new Request('https://worker.test/?id=abc123', {method: 'DELETE', headers: {Origin: origin}}), 'GET, HEAD, OPTIONS'],
  ];
  for (const [req, allow] of checks) {
    const res = await app.fetch(req, {});
    assert.equal(res.status, 405);
    assert.equal(res.headers.get('Allow'), allow);
    assert.ok(res.headers.get('X-Request-Id'), '405 response must include X-Request-Id');
  }

  for (let i = 0; i < 2; i++) {
    const r = await app.fetch(new Request('https://worker.test/?id=rlMedia' + i, {headers: {Origin: origin, Range: 'bytes=0-3', 'CF-Connecting-IP': '198.51.100.88'}}));
    assert.equal(r.status, 206);
    assert.ok(r.headers.get('X-Request-Id'));
    await r.arrayBuffer();
  }
  const rlRes = await app.fetch(new Request('https://worker.test/?id=rlMedia2', {headers: {Origin: origin, Range: 'bytes=0-3', 'CF-Connecting-IP': '198.51.100.88'}}));
  assert.equal(rlRes.status, 429);
  assert.ok(Number(rlRes.headers.get('Retry-After')) >= 1);

  let active = 0, peak = 0;
  const totalSize = 80 * 1024 * 1024;
  const fanApp = createDriveWorker(async (_url, opts = {}) => {
    active++; if (active > peak) peak = active;
    const m = /^bytes=(\d+)-(\d+)$/.exec(opts.headers.get('Range') || 'bytes=0-0');
    const s = Number(m[1]), e = Number(m[2]), len = e - s + 1;
    await new Promise(r => setTimeout(r, 10));
    active--;
    return new Response(new Uint8Array(Math.min(len, 16)), {
      status: 206, headers: {'Content-Type': 'video/mp4', 'Content-Range': `bytes ${s}-${e}/${totalSize}`, 'Content-Length': String(len)},
    });
  }, {cache: null, quietLogs: true});
  const fanRes = await fanApp.fetch(new Request(`https://worker.test/?id=capFan01&continuous=1&size=${totalSize}`, {headers: {Range: 'bytes=0-'}}));
  assert.equal(fanRes.status, 206);
  if (fanRes.body) await fanRes.body.cancel();
  assert.ok(peak <= 8, 'continuous=1 peak concurrent upstream fetches must be <= 8, got ' + peak);
});
