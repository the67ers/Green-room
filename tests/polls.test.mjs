import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { readFile, readdir } from 'node:fs/promises';

const require = createRequire(import.meta.url);
const workerRequire = createRequire(require.resolve('wrangler/package.json'));
const { Miniflare } = workerRequire('miniflare');
const { build } = workerRequire('esbuild');
const bundle = await build({entryPoints:['tests/api.worker.ts'],bundle:true,write:false,format:'esm',platform:'neutral',external:['cloudflare:workers']});
const mf = new Miniflare({modules:true,script:bundle.outputFiles[0].text,compatibilityDate:'2026-05-15',bindings:{ADMIN_PASSWORD:'local-test-password'},d1Databases:{DB:'poll-test'}});
try {
  const db = await mf.getD1Database('DB');
  for (const name of (await readdir('drizzle')).filter(n => n.endsWith('.sql')).sort()) {
    const sql = await readFile('drizzle/'+name, 'utf8');
    await db.batch(sql.split('--> statement-breakpoint').map(statement => db.prepare(statement.trim())));
  }
  const call = (path, method='GET', data, cookie='', origin='https://poll.test') => mf.dispatchFetch('https://poll.test'+path, {
    method, headers: {Origin:origin, Cookie:cookie, ...(data?{'content-type':'application/json'}:{})},
    ...(data?{body:JSON.stringify(data)}:{})
  });
  async function login(username) {
    const response=await call('/api/admin','POST',{username,password:username==='admin'?'local-test-password':'player-password'});
    assert.equal(response.status,200);
    return response.headers.get('set-cookie').split(';')[0];
  }
  const root=await login('admin');
  for (const username of ['TestAlpha','TestBeta']) {
    assert.equal((await call('/api/accounts','POST',{username,chessUsername:username,password:'player-password',role:'viewer'},root)).status,201);
  }
  const alpha=await login('TestAlpha'),beta=await login('TestBeta'),alphaSecondSession=await login('TestAlpha');
  const get=async cookie=>(await (await call('/api/polls','GET',undefined,cookie)).json()).poll;
  const action=(body,cookie=root)=>call('/api/polls','POST',body,cookie);
  const launch={action:'create',question:'  Start now?  ',options:[' Yes ','No'],durationSeconds:60};
  assert.equal(await get(root),null);
  assert.equal((await action(launch,'')).status,401);
  assert.equal((await action(launch,alpha)).status,403);
  assert.equal((await call('/api/polls','POST',launch,root,'https://other.example')).status,403);
  for (const invalid of [
    {...launch,question:' '},{...launch,question:'x'.repeat(201)},{...launch,options:['Yes','yes']},
    {...launch,options:['only']},{...launch,options:['a','']},{...launch,options:['a','b','c','d','e','f','g']},
    {...launch,durationSeconds:0},{...launch,durationSeconds:60.5}
  ]) assert.equal((await action(invalid)).status,400);
  const race=await Promise.all([action(launch),action(launch)]);
  assert.deepEqual(race.map(r=>r.status).sort(),[201,409]);
  const adminPoll=await get(root), participant=await get(alpha);
  assert.equal(adminPoll.question,'Start now?');
  assert.deepEqual(adminPoll.options,['Yes','No']);
  assert.deepEqual(adminPoll.counts,[0,0]);
  assert.equal(adminPoll.open,true);
  assert.equal(await get(''),null);
  assert.equal(participant.id,adminPoll.id);
  assert.equal(participant.choice,null);
  assert.equal(participant.counts,undefined);
  assert.equal(participant.total,undefined);
  const vote={action:'vote',pollId:adminPoll.id,choice:0};
  assert.equal((await action(vote,root)).status,403);
  assert.equal((await action({...vote,choice:3},alpha)).status,409);
  const votes=await Promise.all([action(vote,alpha),action({...vote,choice:1},alphaSecondSession)]);
  assert.deepEqual(votes.map(r=>r.status).sort(),[200,409]);
  assert.equal((await action(vote,beta)).status,200);
  const results=await get(root);
  assert.equal(results.total,2);
  assert.equal(results.counts.reduce((a,b)=>a+b),2);
  assert.equal((await get(alpha)).choice,(await get(alphaSecondSession)).choice);
  assert.equal((await action({action:'close',pollId:adminPoll.id},alpha)).status,403);
  assert.equal((await action({action:'close',pollId:adminPoll.id})).status,200);
  assert.equal((await get(root)).open,false);
  assert.equal((await get(root)).total,2);
  assert.equal(await get(alpha),null);
  assert.equal((await action(vote,beta)).status,409);
  assert.equal((await action({...launch,durationSeconds:null})).status,201);
  const second=await get(root);
  assert.notEqual(second.id,adminPoll.id);
  assert.equal(second.endsAt,null);
  assert.equal((await get(alpha)).choice,null);
  assert.equal((await action({action:'close',pollId:adminPoll.id})).status,409);
  assert.equal((await action({action:'vote',pollId:second.id,choice:1},alpha)).status,200);
  assert.equal((await action({action:'close',pollId:second.id})).status,200);
  assert.equal((await action(launch)).status,201);
  const timed=await get(root);
  await db.prepare('UPDATE polls SET ends_at=? WHERE id=?').bind(Date.now()-1,timed.id).run();
  assert.equal((await get(root)).open,false);
  assert.equal(await get(alpha),null);
  assert.equal((await action({action:'vote',pollId:timed.id,choice:0},alpha)).status,409);
  assert.equal((await action(launch)).status,201);
  assert.equal((await db.prepare('SELECT COUNT(*) AS count FROM polls WHERE active_slot=1').first()).count,1);
  console.log('PASS: poll validation, permissions, concurrent launches, one vote across sessions, private aggregates, manual closure, expiry and new polls.');
} finally { await mf.dispose(); }
