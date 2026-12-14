import assert from 'node:assert/strict';
import {Tournament} from '../lib/tournament.js';
import {createRequire} from 'node:module';
import {readFile,readdir} from 'node:fs/promises';
const require=createRequire(import.meta.url),workerRequire=createRequire(require.resolve('wrangler/package.json'));
const {Miniflare}=workerRequire('miniflare'),{build}=workerRequire('esbuild');
const bundle=await build({entryPoints:['tests/api.worker.ts'],bundle:true,write:false,format:'esm',platform:'neutral',external:['cloudflare:workers']});
const password='local-test-password',origin='https://greenroom.test';
const mf=new Miniflare({modules:true,script:bundle.outputFiles[0].text,compatibilityDate:'2026-05-15',bindings:{ADMIN_PASSWORD:password},d1Databases:{DB:'greenroom-test'}});
try {
const db=await mf.getD1Database('DB');
for(const name of (await readdir('drizzle')).filter(n=>n.endsWith('.sql')).sort()){const schema=await readFile('drizzle/'+name,'utf8');await db.batch(schema.split('--> statement-breakpoint').map(sql=>db.prepare(sql.trim())));}
const call=(path,method='GET',data,cookie='',extra={})=>mf.dispatchFetch(origin+path,{method,headers:{Origin:origin,...(data?{'Content-Type':'application/json'}:{}),...(cookie?{Cookie:cookie}:{}),...extra},...(data?{body:JSON.stringify(path==='/api/admin'&&method==='POST'?{username:'admin',...data}:data)}:{})});
const signupData={chessUsername:'Chess_NewPlayer',username:'NewPlayer',email:'Player@Example.com',password:'signup-password',role:'admin'};
assert.equal((await call('/api/signup','POST',signupData,'',{Origin:'https://evil.example'})).status,403);
for(const bad of [{chessUsername:undefined},{chessUsername:'https://example.com'},{chessUsername:'   '},{username:'ab'},{email:'wrong'},{password:'short'}])assert.equal((await call('/api/signup','POST',{...signupData,...bad})).status,400);
assert.equal((await call('/api/signup','POST',{...signupData,username:'AdMiN'})).status,409);
const signupResponse=await call('/api/signup','POST',signupData);assert.equal(signupResponse.status,201);assert.match(signupResponse.headers.get('set-cookie'),/HttpOnly/);
const signupCookie=signupResponse.headers.get('set-cookie').split(';')[0];
const signupUser=await(await call('/api/admin','GET',null,signupCookie)).json();assert.equal(signupUser.admin,false);assert.equal(signupUser.user.username,'NewPlayer');assert.equal(signupUser.user.email,undefined);
const storedSignup=await db.prepare('SELECT email,role,password_hash FROM accounts WHERE username=?').bind('newplayer').first();assert.equal(storedSignup.email,'player@example.com');assert.equal(storedSignup.role,'viewer');assert.notEqual(storedSignup.password_hash,signupData.password);
assert.equal((await call('/api/accounts','GET',null,signupCookie)).status,403);
assert.equal((await call('/api/signup','POST',{...signupData,username:'NEWPLAYER',email:'different@example.com'})).status,409);
assert.equal((await call('/api/signup','POST',{...signupData,username:'Different',email:'PLAYER@example.com'})).status,409);
assert.equal((await call('/api/admin','POST',{username:'newplayer',password:signupData.password})).status,200);
assert.equal((await call('/api/signup','GET')).status,405);
console.log('PASS: signup validation, reserved admin, normalized unique email/username, hashed passwords, contestant-only role, private email, auto sign-in and regular sign-in.');
let response=await call('/api/tournament');assert.equal(response.status,200);let initial=await response.json();assert.equal(initial.admin,false);
assert.equal((await call('/api/tournament','PUT',{revision:initial.revision,tournament:{}})).status,401);
assert.equal((await call('/api/admin','POST',{password:'wrong'})).status,401);
response=await call('/api/admin','POST',{password,chessUsername:'Host_Chess'});assert.equal(response.status,200);const cookieHeader=response.headers.get('set-cookie');assert.match(cookieHeader,/HttpOnly/);assert.match(cookieHeader,/SameSite=Strict/);assert.match(cookieHeader,/; Secure/);const cookie=cookieHeader.split(';')[0];assert.equal((await(await call('/api/admin','GET',null,cookie)).json()).admin,true);
assert.equal((await call('/api/tournament','PUT',{revision:initial.revision,tournament:{}},cookie,{Origin:'https://example.com'})).status,403);
assert.equal((await call('/api/tournament','PUT',{revision:initial.revision,tournament:{}},cookie)).status,400);
for(const format of ['single','two','four','robin']){
 const t=new Tournament(['Mina','Alex','Jordan','Sofia'],'Sierra Chess-A-Thon',false,format);
 response=await call('/api/tournament','PUT',{revision:initial.revision,tournament:t.data()},cookie);assert.equal(response.status,200);let created=await response.json();assert.equal(created.revision,initial.revision+1);
 assert.equal((await call('/api/tournament','PUT',{revision:initial.revision,tournament:t.data()},cookie)).status,409);
 const m=t.rounds()[0].find(m=>m.ready);t.choose(m.r,m.m,format==='robin'?0:m.a.id);
 response=await call('/api/tournament','PUT',{revision:created.revision,tournament:t.data()},cookie);assert.equal(response.status,200);initial=await response.json();
 const view=await(await call('/api/tournament')).json();assert.equal(view.admin,false);assert.equal(view.revision,initial.revision);assert.deepEqual(view.tournament,t.data());
}

// History stores exactly the prior snapshot when a new tournament replaces it.
assert.equal((await call('/api/history')).status,403);
assert.equal((await(await call('/api/history','GET',null,cookie)).json()).tournaments.length,0);
const previous=initial.tournament,next=new Tournament(['One','Two','Three'],'Next tournament').data();
let replaced=await call('/api/tournament','PUT',{revision:initial.revision,tournament:next,archiveCurrent:true},cookie);assert.equal(replaced.status,200);initial=await replaced.json();
let historyList=await(await call('/api/history','GET',null,cookie)).json();assert.equal(historyList.tournaments.length,1);const archiveId=historyList.tournaments[0].id;
assert.deepEqual((await(await call('/api/history?id='+archiveId,'GET',null,cookie)).json()).tournament,previous);
assert.equal((await call('/api/tournament','PUT',{revision:initial.revision-1,tournament:previous,archiveCurrent:true},cookie)).status,409);
assert.equal((await(await call('/api/history','GET',null,cookie)).json()).tournaments.length,1);
assert.equal((await call('/api/history?id=missing','GET',null,cookie)).status,404);
let edited=Tournament.restore(initial.tournament),ready=edited.rounds().flat().find(m=>m.ready);edited.choose(ready.r,ready.m,ready.a.id);
let editResponse=await call('/api/tournament','PUT',{revision:initial.revision,tournament:edited.data()},cookie);assert.equal(editResponse.status,200);initial=await editResponse.json();
assert.equal((await(await call('/api/history','GET',null,cookie)).json()).tournaments.length,1);
assert.deepEqual((await(await call('/api/history?id='+archiveId,'GET',null,cookie)).json()).tournament,previous);
console.log('PASS: automatic archive on replacement, preserved snapshot, no archives for normal edits or stale writes, admin-only history.');
// Account management and authorization, isolated from the hosted database.
assert.equal((await call('/api/accounts')).status,403);
assert.equal((await call('/api/admin','POST',{username:'',password})).status,401);
assert.equal((await call('/api/accounts','POST',{chessUsername:'Chess_reader',username:'reader',password:'reader-password',role:'viewer'},cookie,{Origin:'https://evil.example'})).status,403);
assert.equal((await call('/api/accounts','POST',{chessUsername:'Chess_admin',username:'admin',password:'reader-password',role:'viewer'},cookie)).status,409);
assert.equal((await call('/api/accounts','POST',{chessUsername:'Chess_reader',username:'reader',password:'short',role:'viewer'},cookie)).status,400);
assert.equal((await call('/api/accounts','POST',{chessUsername:'Chess_Reader',username:'Reader',password:'reader-password',role:'viewer'},cookie)).status,201);
assert.equal((await call('/api/accounts','POST',{chessUsername:'Chess_READER',username:'READER',password:'reader-password',role:'admin'},cookie)).status,409);
let list=await(await call('/api/accounts','GET',null,cookie)).json(),reader=list.accounts.find(a=>a.username==='Reader');assert(reader);assert(!JSON.stringify(list).includes('password_hash'));assert(!JSON.stringify(list).includes('reader-password'));
let stored=await db.prepare('SELECT password_hash,salt FROM accounts WHERE id = ?').bind(reader.id).first();assert.equal(stored.password_hash.length,64);assert.notEqual(stored.password_hash,'reader-password');assert.equal(stored.salt.length,64);
async function login(username,password){let response=await call('/api/admin','POST',{username,password});assert.equal(response.status,200);return response.headers.get('set-cookie').split(';')[0];}
assert.equal(reader.chessUsername,'Chess_Reader');
await db.prepare('DELETE FROM chess_profiles WHERE account_id=?').bind(reader.id).run();
const legacyLogin={username:'reader',password:'reader-password'};
const incomplete=await call('/api/admin','POST',legacyLogin);
assert.equal(incomplete.status,422);
assert.equal((await incomplete.json()).needsChessUsername,true);
assert.equal(incomplete.headers.get('set-cookie'),null);
assert.equal((await call('/api/admin','POST',{...legacyLogin,chessUsername:'../invalid'})).status,422);
assert.equal((await call('/api/admin','POST',{...legacyLogin,chessUsername:'LegacyChess'})).status,200);
assert.equal((await call('/api/admin','POST',{...legacyLogin,chessUsername:'Overwrite'})).status,200);
assert.equal((await db.prepare('SELECT username FROM chess_profiles WHERE account_id=?').bind(reader.id).first()).username,'LegacyChess');
let readerCookie=await login('reader','reader-password');let readerState=await(await call('/api/tournament','GET',null,readerCookie)).json();assert.equal(readerState.admin,false);assert.equal(readerState.user.username,'Reader');
assert.equal((await call('/api/tournament','PUT',{revision:initial.revision,tournament:initial.tournament},readerCookie)).status,401);
assert.equal((await call('/api/accounts','GET',null,readerCookie)).status,403);
assert.equal((await call('/api/history','GET',null,readerCookie)).status,403);
assert.equal((await call('/api/accounts','POST',{chessUsername:'Chess_intruder',username:'intruder',password:'reader-password',role:'admin'},readerCookie)).status,403);
assert.equal((await call('/api/accounts','PATCH',{id:'system-admin',disabled:true},cookie)).status,403);
assert.equal((await call('/api/accounts','DELETE',{id:'system-admin'},cookie)).status,403);
assert.equal((await call('/api/accounts','PATCH',{id:reader.id,disabled:true},cookie)).status,200);
assert.equal((await(await call('/api/admin','GET',null,readerCookie)).json()).user,null);
assert.equal((await call('/api/admin','POST',{username:'reader',password:'reader-password'})).status,401);
assert.equal((await call('/api/accounts','PATCH',{id:reader.id,disabled:false},cookie)).status,200);
readerCookie=await login('reader','reader-password');
assert.equal((await call('/api/accounts','PATCH',{id:reader.id,password:'replacement-password'},cookie)).status,200);
assert.equal((await(await call('/api/admin','GET',null,readerCookie)).json()).user,null);
assert.equal((await call('/api/admin','POST',{username:'reader',password:'reader-password'})).status,401);
readerCookie=await login('reader','replacement-password');
assert.equal((await call('/api/accounts','PATCH',{id:reader.id,role:'admin'},cookie)).status,200);
assert.equal((await(await call('/api/admin','GET',null,readerCookie)).json()).user,null);
readerCookie=await login('reader','replacement-password');assert.equal((await(await call('/api/admin','GET',null,readerCookie)).json()).admin,true);
assert.equal((await call('/api/accounts','GET',null,readerCookie)).status,200);
assert.equal((await call('/api/accounts','PATCH',{id:reader.id,role:'viewer'},readerCookie)).status,400);
assert.equal((await call('/api/accounts','POST',{chessUsername:'Chess_helper',username:'helper',password:'helper-password',role:'viewer'},readerCookie)).status,201);
assert.equal((await call('/api/accounts','POST',{chessUsername:'Chess_UnauthorizedAdmin',username:'UnauthorizedAdmin',password:'another-password',role:'admin'},readerCookie)).status,403);
list=await(await call('/api/accounts','GET',null,cookie)).json();const helper=list.accounts.find(a=>a.username==='helper');
assert.equal((await call('/api/accounts','PATCH',{id:helper.id,role:'admin'},readerCookie)).status,403);
assert.equal((await call('/api/accounts','POST',{chessUsername:'Chess_PeerAdmin',username:'PeerAdmin',password:'another-password',role:'admin'},cookie)).status,201);
list=await(await call('/api/accounts','GET',null,cookie)).json();const peer=list.accounts.find(a=>a.username==='PeerAdmin');
for(const change of [{chessUsername:'badChange'},{password:'hijack-password'},{disabled:true},{role:'viewer'}])assert.equal((await call('/api/accounts','PATCH',{id:peer.id,...change},readerCookie)).status,403);
assert.equal((await call('/api/accounts','DELETE',{id:peer.id},readerCookie)).status,403);
assert.equal((await call('/api/accounts','PATCH',{id:reader.id,username:'ReAdEr'},cookie)).status,200);
list=await(await call('/api/accounts','GET',null,cookie)).json();assert.equal(list.accounts.find(a=>a.id===reader.id).username,'ReAdEr');
const capitalCookie=await login('READER','replacement-password');assert.equal((await(await call('/api/admin','GET',null,capitalCookie)).json()).user.username,'ReAdEr');
assert.equal((await call('/api/accounts','PATCH',{id:reader.id,username:'PEERADMIN'},cookie)).status,409);
console.log('PASS: capitalization preserved, case-insensitive sign-in and uniqueness, root-only admin assignment and protected peer-admin access.');
assert.equal((await call('/api/accounts','DELETE',{id:reader.id},cookie)).status,200);
assert.equal((await(await call('/api/admin','GET',null,readerCookie)).json()).user,null);
assert.equal((await call('/api/admin','POST',{username:'reader',password:'replacement-password'})).status,401);
assert.equal((await call('/api/accounts','DELETE',{id:reader.id},cookie)).status,404);
console.log('PASS: account creation, hashed passwords, uniqueness, viewer restrictions, admin delegation, protected root/self, disable/enable, resets, role changes, session revocation, and deletion.');

// Timed check-in uses server deadlines and freezes entries before seeding.
const memberCookie=await login('helper','helper-password');
// Reporting requires the actual opponent; disputes require an admin decision.
let reportState=await(await call('/api/tournament','GET',null,cookie)).json();
const reportingTournament=new Tournament(['admin','helper'],'Reporting',false,'single');
assert.equal((await call('/api/tournament','PUT',{revision:reportState.revision,tournament:reportingTournament.data(),archiveCurrent:true},cookie)).status,200);
reportState=await(await call('/api/tournament','GET',null,memberCookie)).json();assert.equal(reportState.playerId,2);
assert.equal(reportState.opponentProfile.username,'Host_Chess');
assert.equal((await call('/api/accounts','PATCH',{id:helper.id,chessUsername:'New_Handle'},memberCookie)).status,403);
assert.equal((await call('/api/accounts','PATCH',{id:helper.id,chessUsername:'New_Handle'},cookie)).status,200);
assert.equal((await (await call('/api/tournament','GET',null,cookie)).json()).opponentProfile.username,'New_Handle');
for(const viewer of ['',signupCookie]){
 const view=await (await call('/api/tournament','GET',null,viewer)).json();
 assert.ok(!view.opponentProfile);
 assert.ok(!JSON.stringify(view).includes('New_Handle'));
}
const reportBody={revision:reportState.revision,matchKey:'0-0',choice:2};
assert.equal((await call('/api/tournament','POST',{...reportBody,action:'submit'})).status,401);
assert.equal((await call('/api/tournament','POST',{...reportBody,action:'submit'},memberCookie)).status,200);
assert.equal((await call('/api/tournament','POST',{...reportBody,action:'confirm'},memberCookie)).status,403);
assert.equal((await call('/api/tournament','POST',{...reportBody,action:'dispute'},cookie)).status,200);
assert.equal((await call('/api/tournament','POST',{...reportBody,action:'confirm'},cookie)).status,409);
assert.equal((await call('/api/tournament','POST',{...reportBody,action:'resolve'},memberCookie)).status,403);
assert.equal((await call('/api/tournament','POST',{...reportBody,action:'resolve'},cookie)).status,200);
reportState=await(await call('/api/tournament','GET',null,memberCookie)).json();assert.equal(reportState.tournament.results['0-0'],2);assert.equal(reportState.opponentProfile,null);
assert.equal((await call('/api/tournament','POST',{...reportBody,action:'confirm'},cookie)).status,409);
console.log('PASS: participant reporting, opponent-only confirmation, disputes, admin resolution and stale report rejection.');
assert.equal((await call('/api/accounts','POST',{chessUsername:'Chess_Other',username:'Other',password:'other-password',role:'viewer'},cookie)).status,201);
const otherCookie=await login('Other','other-password'),peerCookie=await login('PeerAdmin','another-password');
const parallel=new Tournament(['admin','helper','PeerAdmin','Other'],'Parallel reports',false,'single');
assert.equal((await call('/api/tournament','PUT',{revision:reportState.revision,tournament:parallel.data(),archiveCurrent:true},cookie)).status,200);
reportState=await(await call('/api/tournament','GET',null,cookie)).json();
assert.equal((await call('/api/tournament','POST',{revision:reportState.revision,matchKey:'0-0',choice:1,action:'submit'},cookie)).status,200);
assert.equal((await call('/api/tournament','POST',{revision:reportState.revision,matchKey:'0-1',choice:2,action:'submit'},memberCookie)).status,200);
assert.equal((await call('/api/tournament','POST',{revision:reportState.revision,matchKey:'0-0',action:'confirm'},otherCookie)).status,200);
reportState=await(await call('/api/tournament','GET',null,peerCookie)).json();assert.equal(reportState.reports.length,1);assert.equal(reportState.reports[0].status,'pending');
assert.equal((await call('/api/tournament','POST',{revision:reportState.revision,matchKey:'0-1',action:'confirm'},peerCookie)).status,200);
assert.equal((await(await call('/api/tournament')).json()).tournament.results['0-1'],2);
console.log('PASS: opponent confirmation and preservation of other pending match reports.');
assert.equal((await call('/api/checkin','POST',{action:'create',title:'Timed',format:'single',minutes:1},memberCookie)).status,403);
assert.equal((await call('/api/checkin','POST',{action:'create',title:'Timed',format:'single',minutes:0},cookie)).status,400);
assert.equal((await call('/api/checkin','POST',{action:'create',title:'Timed',format:'single',minutes:1},cookie)).status,201);
let state=await(await call('/api/tournament','GET',null,cookie)).json(),windowId=state.checkin.id;
assert.equal(state.checkin.status,'open');assert.equal(state.checkin.count,0);assert.equal(state.checkin.showCapacity,undefined);
assert.equal((await call('/api/checkin','PATCH',{windowId,showCapacity:false},memberCookie)).status,403);
assert.equal((await call('/api/checkin','PATCH',{windowId:'outdated',showCapacity:false},cookie)).status,409);
assert.equal((await call('/api/checkin','PATCH',{windowId,showCapacity:false},cookie)).status,200);
state=await(await call('/api/tournament','GET',null,memberCookie)).json();assert.equal(state.checkin.showCapacity,false);
assert.equal((await call('/api/checkin','POST',{action:'start',windowId},memberCookie)).status,403);
assert.equal((await call('/api/checkin','POST',{action:'start',windowId},cookie)).status,409);
assert.equal((await call('/api/checkin','POST',{action:'create',title:'Second',format:'single',minutes:1},cookie)).status,409);
assert.equal((await call('/api/tournament','PUT',{revision:state.revision,tournament:state.tournament},cookie)).status,409);
assert.equal((await call('/api/checkin','POST',{windowId})).status,401);
assert.equal((await call('/api/checkin','POST',{windowId:'outdated'},memberCookie)).status,409);
assert.equal((await call('/api/checkin','POST',{windowId},memberCookie)).status,200);
assert.equal((await call('/api/checkin','POST',{windowId},memberCookie)).status,409);
assert.equal((await call('/api/checkin','POST',{windowId},cookie)).status,200);
state=await(await call('/api/tournament','GET',null,memberCookie)).json();assert.equal(state.checkin.count,2);assert.equal(state.checkin.checkedIn,true);
assert.equal((await call('/api/checkin','POST',{action:'start',windowId:'stale'},cookie)).status,409);
assert.equal((await call('/api/checkin','POST',{action:'start',windowId},cookie)).status,200);
assert.equal((await call('/api/checkin','POST',{windowId},memberCookie)).status,409);
let finalized=await(await call('/api/tournament','GET',null,cookie)).json();assert.equal(finalized.checkin.status,'closed');assert.equal(finalized.tournament.title,'Timed');assert.equal(finalized.tournament.players.length,2);
assert.equal((await call('/api/checkin','PATCH',{windowId,showCapacity:true},memberCookie)).status,403);
assert.equal((await call('/api/checkin','PATCH',{windowId,showCapacity:true},cookie)).status,200);
assert.equal((await(await call('/api/tournament')).json()).checkin.showCapacity,true);
assert.equal((await call('/api/tournament','PUT',{revision:finalized.revision,tournament:finalized.tournament},cookie)).status,200);
assert.equal((await(await call('/api/tournament')).json()).checkin.status,'closed');
const fixed=JSON.stringify(finalized.tournament);assert.equal(JSON.stringify((await(await call('/api/tournament','GET',null,cookie)).json()).tournament),fixed);
assert.equal((await call('/api/checkin','POST',{action:'create',title:'Too few',format:'four',minutes:1},cookie)).status,201);
await db.prepare("UPDATE checkin_windows SET closes_at=? WHERE id='main'").bind(Date.now()-2000).run();
state=await(await call('/api/tournament','GET',null,cookie)).json();assert.equal(state.checkin.status,'insufficient');assert.equal(state.tournament.title,'Timed');
assert.equal((await call('/api/checkin','DELETE',null,memberCookie)).status,403);
assert.equal((await call('/api/checkin','DELETE',null,cookie)).status,200);
assert.equal((await(await call('/api/tournament','GET',null,cookie)).json()).checkin,null);
assert.equal((await call('/api/checkin','POST',{action:'create',title:'Capacity',format:'single',minutes:1},cookie)).status,201);
state=await(await call('/api/tournament','GET',null,cookie)).json();windowId=state.checkin.id;
await db.batch(Array.from({length:99},(_,i)=>db.prepare('INSERT INTO checkin_entries (id,window_id,account_id,name,checked_at) VALUES (?,?,?,?,?)').bind(windowId+':dummy'+i,windowId,'dummy'+i,'Student '+i,Date.now())));
const simultaneous=await Promise.all([call('/api/checkin','POST',{windowId},cookie),call('/api/checkin','POST',{windowId},memberCookie)]);assert.deepEqual(simultaneous.map(r=>r.status).sort(),[200,409]);
state=await(await call('/api/tournament','GET',null,cookie)).json();assert.equal(state.checkin.count,100);
await db.prepare("UPDATE checkin_windows SET closes_at=? WHERE id='main'").bind(Date.now()-2000).run();
state=await(await call('/api/tournament','GET',null,cookie)).json();assert.equal(state.tournament.players.length,100);assert.equal(state.checkin.status,'closed');
console.log('PASS: server deadline, authenticated check-in, duplicates, capacity under concurrency, automatic immutable seeding, insufficient players, and admin cancellation.');

// Cancellation preserves history and monotonic revisions, and stops check-in.
let cancelState=await(await call('/api/tournament','GET',null,cookie)).json();
assert.equal((await call('/api/tournament','DELETE',{revision:cancelState.revision,checkinId:cancelState.checkin.id})).status,403);
assert.equal((await call('/api/tournament','DELETE',{revision:cancelState.revision,checkinId:cancelState.checkin.id},memberCookie)).status,403);
assert.equal((await call('/api/tournament','DELETE',{revision:cancelState.revision,checkinId:cancelState.checkin.id},cookie,{Origin:'https://evil.example'})).status,403);
assert.equal((await call('/api/tournament','DELETE',{revision:cancelState.revision-1,checkinId:cancelState.checkin.id},cookie)).status,409);
assert.equal((await call('/api/tournament','DELETE',{revision:cancelState.revision,checkinId:cancelState.checkin.id},cookie)).status,200);
let emptyState=await(await call('/api/tournament','GET',null,cookie)).json();assert.equal(emptyState.tournament,null);assert.equal(emptyState.checkin,null);assert.equal(emptyState.revision,cancelState.revision+1);
let archives=await(await call('/api/history','GET',null,cookie)).json();assert(archives.tournaments.some(t=>t.title==='Capacity'));
assert.equal((await call('/api/tournament','PUT',{revision:cancelState.revision,tournament:cancelState.tournament},cookie)).status,409);
let restarted=await call('/api/tournament','PUT',{revision:emptyState.revision,tournament:next,archiveCurrent:true},cookie);assert.equal(restarted.status,200);
assert.equal((await(await call('/api/history','GET',null,cookie)).json()).tournaments.length,archives.tournaments.length);
assert.equal((await call('/api/checkin','POST',{action:'create',title:'Cancel pending',format:'single',minutes:1},cookie)).status,201);
cancelState=await(await call('/api/tournament','GET',null,cookie)).json();const cancelledWindow=cancelState.checkin.id;
assert.equal((await call('/api/tournament','DELETE',{revision:cancelState.revision,checkinId:cancelledWindow},cookie)).status,200);
assert.equal((await call('/api/checkin','POST',{windowId:cancelledWindow},memberCookie)).status,409);
emptyState=await(await call('/api/tournament','GET',null,cookie)).json();assert.equal(emptyState.tournament,null);assert.equal(emptyState.checkin,null);
console.log('PASS: cancellation authorization, CSRF, stale revisions, history preservation, empty state, recreation, and closing pending entry.');
// Two independently versioned brackets share accounts and history.
const endpoint=slot=>'/api/tournament?slot='+slot;
const live=async(slot='main')=>(await call(endpoint(slot),'GET',null,cookie)).json();
const createIn=async(slot,names,title,format='single')=>call(endpoint(slot),'PUT',{
 revision:(await live(slot)).revision,createOnly:true,tournament:new Tournament(names,title,false,format).data()
},cookie);
assert.equal((await createIn('main',['A','B','C'],'First')).status,200);
assert.equal((await createIn('second',['D','E'],'Second')).status,200);
assert.equal((await createIn('second',['X','Y'],'Third')).status,409);
const snapshot=async(slot,name)=>{
 const state=await live(slot),from=state.slots.find(x=>x.id===slot),to=state.slots.find(x=>x.id!==slot);
 const names=state.checkin && state.checkin.status!=='closed'?state.checkin.names:state.tournament.players.map(p=>p.name);
 return {index:names.indexOf(name),name,from,to};
};
const move=(slot,body,session=cookie)=>call(endpoint(slot)+'&action=transfer','POST',body,session);
let transfer=await snapshot('main','C');
assert.equal((await move('main',transfer,memberCookie)).status,403);
assert.equal((await move('main',transfer)).status,200);
assert.equal((await move('main',transfer)).status,409);
assert.deepEqual((await live()).tournament.players.map(p=>p.name),['A','B']);
assert.deepEqual((await live('second')).tournament.players.map(p=>p.name),['D','E','C']);
assert.equal((await move('second',await snapshot('second','C'))).status,200);
const alphaState=await live(),alphaBracket=Tournament.restore(alphaState.tournament);
let game=alphaBracket.rounds().flat().find(x=>x.ready);alphaBracket.choose(game.r,game.m,game.a.id);
assert.equal((await call(endpoint('main'),'PUT',{revision:alphaState.revision,tournament:alphaBracket.data()},cookie)).status,200);
assert.deepEqual((await live('second')).tournament.results,{});
transfer=await snapshot('main','C');
assert.equal((await (await move('main',transfer)).json()).confirmRestart,true);
assert.equal((await move('main',{...transfer,confirmRestart:true})).status,200);
// A small bracket pauses with its remaining player and resumes on a return move.
assert.equal((await move('main',await snapshot('main','B'))).status,200);
assert.equal((await live()).checkin.status,'holding');
assert.deepEqual((await live()).checkin.names,['A']);
assert.equal((await move('second',await snapshot('second','B'))).status,200);
assert.deepEqual((await live()).tournament.players.map(p=>p.name),['A','B']);
let end=await live('second');
assert.equal((await call(endpoint('second'),'DELETE',{revision:end.revision,checkinId:end.checkin?.id||null},cookie)).status,200);
assert.equal((await live()).tournament.title,'First');
const createWindow={action:'create',createOnly:true,title:'Entrance',format:'swiss',minutes:20};
assert.equal((await call('/api/checkin?slot=main','POST',createWindow,cookie)).status,409);
assert.equal((await call('/api/checkin?slot=second','POST',createWindow,cookie)).status,201);
const window=(await live('second')).checkin.id;
assert.equal((await call('/api/checkin?slot=main','POST',{windowId:window},memberCookie)).status,409);
assert.equal((await call('/api/checkin?slot=second','POST',{windowId:window},memberCookie)).status,200);
const memberName=(await live('second')).checkin.names[0];
assert.equal((await move('second',await snapshot('second',memberName))).status,200);
assert.equal((await live('second')).checkin.count,0);
assert.equal((await move('main',await snapshot('main',memberName))).status,200);
assert.equal((await live('second')).checkin.count,1);
console.log('PASS: concurrent events, transfers in both directions, admin authorization, stale requests, reseeding confirmation, holding small rosters, separate check-in and archiving.');

// Equal revision and match numbers in two brackets must still identify different reports.
for(const slot of ['main','second']){
 const state=await live(slot);
 assert.equal((await call(endpoint(slot),'DELETE',{revision:state.revision,checkinId:state.checkin?.id||null},cookie)).status,200);
}
const signupName=signupUser.user.username;
for(const slot of ['main','second'])assert.equal((await createIn(slot,[memberName,signupName],slot+' rated','elo')).status,200);
const sharedRevision=Math.max((await live()).revision,(await live('second')).revision);
for(const slot of ['main','second']){
 let state=await live(slot);
 while(state.revision<sharedRevision){
   assert.equal((await call(endpoint(slot),'PUT',{revision:state.revision,tournament:state.tournament},cookie)).status,200);
   state=await live(slot);
 }
 assert.equal((await call(endpoint(slot),'POST',{action:'submit',revision:sharedRevision,matchKey:'0-0',choice:1},memberCookie)).status,200);
}
assert.equal((await live('second')).reports.length,1);
assert.equal((await live()).reports.length,1);
assert.equal((await call(endpoint('second'),'POST',{action:'confirm',revision:sharedRevision,matchKey:'0-0'},signupCookie)).status,200);
assert.deepEqual((await live()).tournament.results,{});
assert.equal((await live()).reports[0].status,'pending');
assert.equal((await live('second')).tournament.results['0-0'],1);
console.log('PASS: simultaneous Elo reports at the same revision and fixture number stay with their own tournament.');
assert.equal((await call('/api/admin','DELETE',null,cookie)).status,200);
assert.equal((await call('/api/tournament','PUT',{revision:initial.revision,tournament:initial.tournament},cookie)).status,401);
const attacker={'cf-connecting-ip':'198.51.100.2'};
for(let i=0;i<10;i++)assert.equal((await call('/api/admin','POST',{password:'wrong'},'',attacker)).status,401);
assert.equal((await call('/api/admin','POST',{password:'wrong'},'',attacker)).status,429);
console.log('PASS: viewer read-only access, incorrect password, admin login, cookie security, CSRF rejection, all formats, shared persistence, revision conflicts, logout revocation, and login rate limit.');

} finally {await mf.dispose();}
