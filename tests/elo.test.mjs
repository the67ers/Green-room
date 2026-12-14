import assert from 'node:assert/strict';
import {Tournament} from '../lib/tournament.js';
import {expectedScore,ratedChanges} from '../lib/elo-formula.js';
import {createRequire} from 'node:module';
import {readFile,readdir} from 'node:fs/promises';
assert.equal(expectedScore(1600,2000),1/11);
assert.deepEqual(ratedChanges(1600,2000,1),{aDelta:36,bDelta:-36});
assert.deepEqual(ratedChanges(1600,2000,0),{aDelta:16,bDelta:-16});
assert.deepEqual(ratedChanges(2000,1600,0),{aDelta:-16,bDelta:16});
assert.deepEqual(ratedChanges(400,400,0),{aDelta:0,bDelta:0});
assert.deepEqual(ratedChanges(400,400,1,true),{aDelta:50,bDelta:-50});
assert.deepEqual(ratedChanges(400,400,-1,true),{aDelta:-50,bDelta:50});
assert.deepEqual(ratedChanges(400,400,1),{aDelta:20,bDelta:-20});
assert.deepEqual(ratedChanges(5,400,-1),{aDelta:-4,bDelta:4});
assert.deepEqual(ratedChanges(3,400,-1),{aDelta:-3,bDelta:3});
const require=createRequire(import.meta.url),workerRequire=createRequire(require.resolve('wrangler/package.json'));
const {Miniflare}=workerRequire('miniflare'),{build}=workerRequire('esbuild');
const bundle=await build({entryPoints:['tests/api.worker.ts'],bundle:true,write:false,format:'esm',platform:'neutral',external:['cloudflare:workers']});
const mf=new Miniflare({modules:true,script:bundle.outputFiles[0].text,compatibilityDate:'2026-05-15',bindings:{ADMIN_PASSWORD:'local-test-password'},d1Databases:{DB:'elo-test'}});
try{
 const db=await mf.getD1Database('DB');for(const name of (await readdir('drizzle')).filter(n=>n.endsWith('.sql')).sort()){const schema=await readFile('drizzle/'+name,'utf8');await db.batch(schema.split('--> statement-breakpoint').map(sql=>db.prepare(sql.trim())));}
 const call=(path,method='GET',data,cookie='')=>mf.dispatchFetch('https://elo.test'+path,{method,headers:{Origin:'https://elo.test',...(data?{'content-type':'application/json'}:{}),Cookie:cookie},...(data?{body:JSON.stringify(data)}:{})});
 const login=async username=>{const r=await call('/api/admin','POST',{username,chessUsername:username,password:username==='admin'?'local-test-password':'player-password'});assert.equal(r.status,200);return r.headers.get('set-cookie').split(';')[0];};
 const root=await login('admin');
 for(const username of ['Alpha','Beta'])assert.equal((await call('/api/accounts','POST',{username,chessUsername:username,password:'player-password',role:'viewer'},root)).status,201);
 const alpha=await login('alpha'),beta=await login('beta');
 const list=async()=>(await(await call('/api/accounts','GET',null,root)).json()).accounts;
 const state=async(cookie=root)=>await(await call('/api/tournament','GET',null,cookie)).json();
 let users=await list();assert(users.every(u=>u.elo===400));const a=users.find(u=>u.username==='Alpha'),b=users.find(u=>u.username==='Beta');
 const set=async(id,elo)=>assert.equal((await call('/api/accounts','PATCH',{id,elo},root)).status,200);
 assert.equal((await call('/api/accounts','PATCH',{id:a.id,elo:999},alpha)).status,403);
 assert.equal((await call('/api/accounts','PATCH',{id:a.id,elo:-1},root)).status,400);
 await set(a.id,300);await set(b.id,500);
 let t=new Tournament(['Alpha','Beta'],'Rated',false,'elo');
 let r=await call('/api/tournament','PUT',{revision:0,tournament:t.data(),archiveCurrent:true},root);assert.equal(r.status,200);
 let s=await state();assert.equal(s.tournament.players[0].accountId,a.id);
 assert.equal((await call('/api/tournament','POST',{action:'submit',revision:s.revision,matchKey:'0-0',choice:1},alpha)).status,200);
 assert.equal((await list()).find(u=>u.id===a.id).elo,300);
 assert.equal((await call('/api/tournament','POST',{action:'confirm',revision:s.revision,matchKey:'0-0'},beta)).status,200);
 s=await state();const effect=s.tournament.eloLedger['0-0'];assert.equal(effect.aDelta,30);assert.equal(effect.bDelta,-30);users=await list();assert.equal(users.find(u=>u.id===a.id).elo,330);assert.equal(users.find(u=>u.id===b.id).elo,470);
 assert.equal(s.tournament.players[0].elo,330);
 assert.equal((await call('/api/tournament','PUT',{revision:s.revision,tournament:s.tournament},root)).status,200);assert.equal((await list()).find(u=>u.id===a.id).elo,330);
 await set(a.id,900);await set(b.id,1000);s=await state();t=new Tournament(['Alpha','Beta'],'Second',false,'elo');
 assert.equal((await call('/api/tournament','PUT',{revision:s.revision,tournament:t.data(),archiveCurrent:true},root)).status,200);
 s=await state();t=Tournament.restore(s.tournament);t.choose(0,0,1);
 const race=await Promise.all([call('/api/tournament','PUT',{revision:s.revision,tournament:t.data()},root),call('/api/tournament','PUT',{revision:s.revision,tournament:t.data()},root)]);assert.deepEqual(race.map(r=>r.status).sort(),[200,409]);
 users=await list();assert.equal(users.find(u=>u.id===a.id).elo,926);assert.equal(users.find(u=>u.id===b.id).elo,974);
 s=await state();const undo={...s.tournament,results:{}};assert.equal((await call('/api/tournament','PUT',{revision:s.revision,tournament:undo},root)).status,200);
 users=await list();assert.equal(users.find(u=>u.id===a.id).elo,900);assert.equal(users.find(u=>u.id===b.id).elo,1000);
 s=await state();t=Tournament.restore(s.tournament);t.choose(0,0,2);assert.equal((await call('/api/tournament','PUT',{revision:s.revision,tournament:t.data()},root)).status,200);
 users=await list();assert.equal(users.find(u=>u.id===a.id).elo,886);assert.equal(users.find(u=>u.id===b.id).elo,1014);
 s=await state();assert.equal((await call('/api/tournament','PUT',{revision:s.revision,tournament:s.tournament,archiveCurrent:true},root)).status,400);
 assert.equal((await call('/api/tournament','DELETE',{revision:s.revision,checkinId:null},root)).status,200);
 assert.equal((await list()).find(u=>u.id===a.id).elo,886);
 // Changing an early-round result reverses ratings for the cleared later round.
 for(const username of ['Gamma','Delta'])assert.equal((await call('/api/accounts','POST',{username,chessUsername:username,password:'player-password',role:'viewer'},root)).status,201);
 for(const u of await list())if(!u.protected)await set(u.id,400);
 s=await state();t=new Tournament(['Alpha','Beta','Gamma','Delta'],'Four rated',false,'elo');
 assert.equal((await call('/api/tournament','PUT',{revision:s.revision,tournament:t.data(),archiveCurrent:true},root)).status,200);
 s=await state();t=Tournament.restore(s.tournament);for(const m of t.rounds()[0])t.choose(0,m.m,m.a.id);
 assert.equal((await call('/api/tournament','PUT',{revision:s.revision,tournament:t.data()},root)).status,200);
 const afterRoundOne=(await list()).map(u=>[u.id,u.elo]);assert.equal((await list()).find(u=>u.username==='Gamma').elo,450);assert.equal((await list()).find(u=>u.username==='Delta').elo,350);
 s=await state();t=Tournament.restore(s.tournament);for(const m of t.rounds()[1])t.choose(1,m.m,m.a.id);
 assert.equal((await call('/api/tournament','PUT',{revision:s.revision,tournament:t.data()},root)).status,200);
 s=await state();t=Tournament.restore(s.tournament);const first=t.rounds()[0][0];t.choose(0,0,first.b.id);
 assert.equal((await call('/api/tournament','PUT',{revision:s.revision,tournament:t.data()},root)).status,200);
 const finalUsers=await list();assert.equal(finalUsers.reduce((sum,u)=>sum+u.elo,0),(afterRoundOne.reduce((sum,p)=>sum+p[1],0)));
 assert.equal(finalUsers.find(u=>u.id===a.id).elo,380);assert.equal(finalUsers.find(u=>u.id===b.id).elo,420);
 s=await state();assert.deepEqual(Object.keys(s.tournament.eloLedger).sort(),['0-0','0-1']);
 // Full-size rounds use a small fixed number of SQL parameters and writes.
 await db.batch(Array.from({length:100},(_,i)=>db.prepare("INSERT INTO accounts (id,username,role,disabled,password_hash,salt,created_at) VALUES (?,?,'viewer',0,'test','test',0)").bind('large'+i,'large'+i)));
 t=new Tournament(Array.from({length:100},(_,i)=>'large'+i),'100 rated players',false,'elo');
 assert.equal((await call('/api/tournament','PUT',{revision:s.revision,tournament:t.data(),archiveCurrent:true},root)).status,200);
 s=await state();t=Tournament.restore(s.tournament);for(const m of t.rounds()[0])t.choose(0,m.m,m.a.id);
 assert.equal((await call('/api/tournament','PUT',{revision:s.revision,tournament:t.data()},root)).status,200);
 s=await state();assert.equal(s.tournament.players.length,100);assert.equal(Object.keys(s.tournament.eloLedger).length,50);
 assert.equal(s.tournament.players.reduce((sum,p)=>sum+p.elo,0),40000);
 const played=await db.prepare('SELECT games FROM account_ratings WHERE account_id=?').bind('large0').first();assert.equal(played.games,1);assert(s.tournament.players.every(p=>[450,350].includes(p.elo)));
 await db.prepare("UPDATE account_ratings SET games=NULL,elo=400 WHERE account_id IN ('large0','large1')").run();
 t=new Tournament(['large0','large1'],'Legacy count',false,'elo');
 assert.equal((await call('/api/tournament','PUT',{revision:s.revision,tournament:t.data(),archiveCurrent:true},root)).status,200);
 s=await state();t=Tournament.restore(s.tournament);t.choose(0,0,1);
 assert.equal((await call('/api/tournament','PUT',{revision:s.revision,tournament:t.data()},root)).status,200);
 s=await state();assert.equal(s.tournament.eloLedger['0-0'].firstGame,false);assert.equal(s.tournament.players[0].elo,420);
 assert.equal((await db.prepare("SELECT games FROM account_ratings WHERE account_id='large0'").first()).games,2);
 // Workspace appearance is public, but only admins can edit event settings.
 const patchSettings = (change, cookie = root) => call('/api/settings','PATCH',change,cookie);
 assert.deepEqual((await state('')).settings, {puzzleCount:5, puzzleBeta:false, glassMode:false, regularK:40, firstGameK:100, revision:0});
 for (const cookie of ['', alpha]) {
   assert.equal((await patchSettings({glassMode:true},cookie)).status,403);
 }
 assert.equal((await patchSettings({regularK:2.5,firstGameK:0})).status,400);
 const settingsSaves = await Promise.all([
   patchSettings({glassMode:true}), patchSettings({regularK:64, firstGameK:120})
 ]);
 assert(settingsSaves.every(response => response.ok));
 assert.deepEqual((await state('')).settings,{puzzleCount:5,puzzleBeta:false,glassMode:true,regularK:64,firstGameK:120,revision:2});
 assert.equal((await state(alpha)).settings.glassMode,true);
 for (const username of ['FirstWhite','FirstBlack']) {
   assert.equal((await call('/api/accounts','POST',{username,chessUsername:username,password:'player-password',role:'viewer'},root)).status,201);
 }
 async function saveRatedGame(start, choice) {
   let live = await state();
   if (start) {
     const fresh = new Tournament(['FirstWhite','FirstBlack'],'Rated settings',false,'elo');
     assert.equal((await call('/api/tournament','PUT',{revision:live.revision,tournament:fresh.data(),archiveCurrent:true},root)).status,200);
     live = await state();
   }
   const game = Tournament.restore(live.tournament);
   game.choose(0,0,choice);
   assert.equal((await call('/api/tournament','PUT',{revision:live.revision,tournament:game.data()},root)).status,200);
   return (await state()).tournament.players.map(p=>p.elo);
 }
 assert.deepEqual(await saveRatedGame(true,1),[460,340]);
 assert.equal((await patchSettings({regularK:80,firstGameK:150})).status,200);
 assert.deepEqual(await saveRatedGame(false,2),[340,460]);
 for (const user of (await list()).filter(u => ['FirstWhite','FirstBlack'].includes(u.username))) await set(user.id,400);
 assert.deepEqual(await saveRatedGame(true,1),[440,360]);
 assert.equal((await patchSettings({glassMode:false})).status,200);
 const restored = (await state('')).settings;
 assert.equal(restored.glassMode,false);
 assert.equal(restored.regularK,80);
 assert.equal((await patchSettings({puzzleBeta:true},alpha)).status,403);
 assert.equal((await patchSettings({puzzleBeta:'true'})).status,400);
 assert.equal((await patchSettings({puzzleBeta:true})).status,200);
 assert.equal((await state('')).settings.puzzleBeta,true);
 assert.equal((await patchSettings({glassMode:true})).status,200);
 assert.equal((await state(beta)).settings.puzzleBeta,true);
 const updateSet=(id,change,auth=root)=>call('/api/accounts','PATCH',{id,...change},auth);
 assert.equal((await patchSettings({puzzleCount:9},alpha)).status,403);
 assert.equal((await updateSet(a.id,{resetPuzzles:true},alpha)).status,403);
 for (const puzzleCount of [0,21,1.5,'4',false]){
   assert.equal((await patchSettings({puzzleCount})).status,400);
   assert.equal((await updateSet(a.id,{puzzleCount})).status,400);
 }
 assert.equal((await patchSettings({puzzleCount:9})).status,200);
 assert.equal((await updateSet(a.id,{puzzleCount:7})).status,200);
 assert.equal((await updateSet(a.id,{resetPuzzles:true})).status,200);
 assert.equal((await updateSet(a.id,{resetPuzzles:true})).status,200);
 assert.equal((await updateSet('missing',{resetPuzzles:true})).status,404);
 assert.equal((await updateSet(a.id,{resetPuzzles:false})).status,400);
 assert.equal((await state(alpha)).user.puzzleReset,2);
 assert.equal((await state(alpha)).user.puzzleCount,7);
 assert.equal((await list()).find(p=>p.id===a.id).puzzleCount,7);
 const other=await state(beta);
 assert.equal(other.settings.puzzleCount,9);
 assert.equal(other.user.puzzleCount??null,null);
 assert.equal(other.user.puzzleReset??0,0);
 assert.equal((await updateSet(a.id,{puzzleCount:null})).status,200);
 assert.equal((await state(alpha)).user.puzzleCount,null);
 assert.equal((await state(alpha)).user.puzzleReset,2);
 console.log('PASS: admin puzzle sizes and individual resets are authorized, isolated and persistent.');
 assert.equal((await patchSettings({puzzleBeta:false})).status,200);
 assert.equal((await state('')).settings.puzzleBeta,false);
 console.log('PASS: admin-only shared Glass mode, concurrent settings edits, custom Elo factors and corrections using the original factors.');
 console.log('PASS: expected score and deterministic rating changes, first-game K factor, legacy game counts, defaults, account authorization, confirmed reports, repeated saves, concurrency, undo, new tournaments, archive persistence and replay prevention.');
}finally{await mf.dispose();}
