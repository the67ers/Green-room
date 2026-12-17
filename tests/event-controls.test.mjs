import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { readFile, readdir } from 'node:fs/promises';
const require = createRequire(import.meta.url);
const workerRequire = createRequire(require.resolve('wrangler/package.json'));
const { Miniflare } = workerRequire('miniflare');
const { build } = workerRequire('esbuild');
const bundle = await build({entryPoints:['tests/api.worker.ts'],bundle:true,write:false,format:'esm',platform:'neutral',external:['cloudflare:workers']});
const mf = new Miniflare({modules:true,script:bundle.outputFiles[0].text,compatibilityDate:'2026-05-15',bindings:{ADMIN_PASSWORD:'local-test-password'},d1Databases:{DB:'event-controls-test'}});
try{
  const db=await mf.getD1Database('DB');
  for(const name of (await readdir('drizzle')).filter(n=>n.endsWith('.sql')).sort()){
    const sql=await readFile('drizzle/'+name,'utf8');
    await db.batch(sql.split('--> statement-breakpoint').map(s=>db.prepare(s.trim())));
  }
  const call=(path,method='GET',data,cookie='',origin='https://event.test')=>mf.dispatchFetch('https://event.test'+path,{method,headers:{Origin:origin,Cookie:cookie,...(data?{'content-type':'application/json'}:{})},...(data?{body:JSON.stringify(data)}:{})});
  async function login(username,password){
    const r=await call('/api/admin','POST',{username,password});assert.equal(r.status,200);return r.headers.get('set-cookie').split(';')[0];
  }
  const root=await login('admin','local-test-password'),root2=await login('admin','local-test-password');
  assert.equal((await call('/api/accounts','POST',{username:'TestPlayer',chessUsername:'TestPlayer',password:'player-password',role:'viewer'},root)).status,201);
  const player=await login('TestPlayer','player-password');
  const endpoint='/api/event-controls',get=async cookie=>(await (await call(endpoint,'GET',undefined,cookie)).json()),action=(body,cookie=root,origin)=>call(endpoint,'POST',body,cookie,origin),ok=async(body,cookie)=>{const r=await action(body,cookie);assert.equal(r.status,200);return r.json();};
  assert.equal((await call(endpoint)).status,401);
  const initial=await get(root);
  assert.equal(initial.announcement,null);assert.equal(initial.timer,null);
  assert.equal(initial.announcementRevision,0);assert.equal(initial.timerRevision,0);
  const announcement={action:'announce',revision:0,message:'  Round 1 begins now.  '};
  assert.equal((await action(announcement,'')).status,401);
  assert.equal((await action(announcement,player)).status,403);
  assert.equal((await action(announcement,root,'https://other.example')).status,403);
  assert.equal((await action({...announcement,message:' '})).status,400);
  assert.equal((await action({...announcement,message:'x'.repeat(601)})).status,400);
  const concurrent=await Promise.all([action(announcement),action({...announcement,message:'Round 1 begins now.'},root2)]);
  assert.deepEqual(concurrent.map(r=>r.status).sort(),[200,409]);
  let state=await get(player);assert.equal(state.announcement.message,'Round 1 begins now.');assert.equal(state.announcementRevision,1);
  const originalId=state.announcement.id;
  const start={action:'start',revision:0,label:'Round 1',durationSeconds:90};
  for(const invalid of [{durationSeconds:0},{durationSeconds:86401},{durationSeconds:1.5},{label:' '},{label:'x'.repeat(81)}])assert.equal((await action({...start,...invalid})).status,400);
  assert.equal((await action(start,player)).status,403);
  state=await ok(start);assert.equal(state.timer.durationMs,90000);assert.equal(state.timer.remainingMs,90000);assert.ok(state.timer.endsAt>state.serverNow);
  assert.equal(state.announcement.id,originalId);
  const contestantState=await get(player);assert.deepEqual(contestantState.timer,state.timer);
  assert.equal((await action({...start,revision:state.timerRevision})).status,409);
  const paused=await ok({action:'pause',revision:state.timerRevision});assert.equal(paused.timer.endsAt,null);assert.ok(paused.timer.remainingMs>0&&paused.timer.remainingMs<=90000);
  assert.equal((await action({action:'resume',revision:state.timerRevision},root2)).status,409);
  await new Promise(resolve=>setTimeout(resolve,100));
  assert.equal((await get(player)).timer.remainingMs,paused.timer.remainingMs);
  const resumed=await ok({action:'resume',revision:paused.timerRevision});assert.ok(resumed.timer.endsAt>resumed.serverNow);
  const reset=await ok({action:'reset',revision:resumed.timerRevision});assert.equal(reset.timer.remainingMs,90000);assert.equal(reset.timer.endsAt,null);
  const restarted=await ok({action:'resume',revision:reset.timerRevision});
  assert.equal(restarted.timer.durationMs,90000);
  // Expiration is a derived, server-authoritative state; no cron is necessary.
  const expired={...restarted.timer,endsAt:Date.now()-1000};
  await db.prepare('UPDATE live_event_controls SET payload=? WHERE kind=?').bind(JSON.stringify(expired),'timer').run();
  assert.equal((await action({action:'pause',revision:restarted.timerRevision})).status,409);
  const next=await ok({...start,revision:restarted.timerRevision,label:'Break',durationSeconds:300});
  assert.equal(next.timer.durationMs,300000);
  const replacement=await ok({action:'announce',revision:next.announcementRevision,message:'Break time.'});
  assert.notEqual(replacement.announcement.id,originalId);assert.equal(replacement.timer.endsAt,next.timer.endsAt);
  const cleared=await ok({action:'clearAnnouncement',revision:replacement.announcementRevision});
  assert.equal(cleared.announcement,null);assert.equal(cleared.timer.label,'Break');
  assert.equal((await action({action:'clearTimer',revision:cleared.timerRevision},player)).status,403);
  assert.equal((await ok({action:'clearTimer',revision:cleared.timerRevision})).timer,null);
  assert.equal((await get(player)).timer,null);
  console.log('PASS: live announcements and timer permissions, input validation, concurrent admin protection, independent revisions, pause/resume/reset, expiry, and clearing.');
}finally{await mf.dispose();}
