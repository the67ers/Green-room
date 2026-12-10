import {Tournament} from './tournament.js';
import {type CheckinWindow, sqlNow} from './checkin-service';
import {database, isAdmin, json, readJson, sameOrigin} from './tournament-service';
import {requestSlot, reportPattern, type Slot} from './tournament-slots';

type Player = {id?:number; name:string; accountId?:string; elo?:number};
type Entry = {name:string; account_id:string; id:string};
async function readRoster(slot:Slot) {
  const db=database();
  const [row,window]=await Promise.all([
    db.prepare('SELECT revision,data FROM tournaments WHERE id=?').bind(slot).first<{revision:number;data:string}>(),
    db.prepare("SELECT * FROM checkin_windows WHERE id=? AND status<>'cancelled'").bind(slot).first<CheckinWindow>()
  ]);
  const bracket=row && JSON.parse(row.data);
  const entries=window ? (await db.prepare('SELECT id,name,account_id FROM checkin_entries WHERE window_id=? ORDER BY checked_at,id').bind(window.generation).all<Entry>()).results : [];
  const waiting=Boolean(window && window.status!=='closed');
  const players:Player[]=waiting ? entries.map(e=>({name:e.name,accountId:e.account_id})) : bracket?.players || [];
  const config=waiting ? JSON.parse(window!.config) : bracket;
  return {slot,revision:row?.revision||0,window,entries,waiting,players,config,bracket};
}
type Roster = Awaited<ReturnType<typeof readRoster>>;

// Rebuild fixtures using the existing seed order. Carry over games only when the
// same opponents can meet again, including their original timestamps and Elo ledger.
function rebuild(roster:Roster, players:Player[]) {
  const next=new Tournament(players.map(p=>p.name),roster.config.title,false,roster.config.format);
  next.players.forEach((p,i)=>{
    const {accountId,elo}=players[i];
    Object.assign(p,{accountId:accountId?.startsWith('guest:')?undefined:accountId,elo});
  });
  const previous=roster.waiting?null:roster.bracket;
  if(!previous || !Object.keys(previous.results).length)return {data:next.data(),restart:false};
  const lookup=new Map(players.map((p,i)=>[p.id,i+1]));
  const old=Tournament.restore(previous);
  const ledger:Record<string,unknown>={};
  const results:Record<string,number>=next.results,times:Record<string,number>=next.resultTimes;
  const pending=old.rounds().flat().filter(m=>m.complete&&!m.automatic);
  while(pending.length){
    let progress=false;
    const ready=next.rounds().flat().filter(m=>m.ready&&!m.complete);
    for(const game of ready){
      const index=pending.findIndex(m=>{
        const a=lookup.get(m.a.id),b=lookup.get(m.b.id);
        return (a===game.a.id && b===game.b.id) || (old.format!=='elo' && b===game.a.id && a===game.b.id);
      });
      if(index<0)continue;
      const [match]=pending.splice(index,1),choice=match.draw?0:lookup.get(match.winner.id)!;
      results[game.key]=choice;
      if(previous.resultTimes?.[match.key])times[game.key]=previous.resultTimes[match.key];
      if(previous.eloLedger?.[match.key])ledger[game.key]={...previous.eloLedger[match.key],choice};
      progress=true;
    }
    if(!progress){next.results={};next.resultTimes={};return {data:next.data(),restart:true};}
  }
  return {data:{...next.data(),...(old.format==='elo'?{eloLedger:ledger}:{})},restart:false};
}

async function accountFor(player:Player) {
  if(player.accountId==='system-admin')return player.accountId;
  if(player.accountId && !player.accountId.startsWith('guest:'))
    return (await database().prepare('SELECT id FROM accounts WHERE id=? AND disabled=0').bind(player.accountId).first<{id:string}>())?.id;
  if(player.name.toLowerCase()==='admin')return 'system-admin';
  return (await database().prepare('SELECT id FROM accounts WHERE username=? AND disabled=0').bind(player.name.toLowerCase()).first<{id:string}>())?.id;
}

export async function transferPlayer(request:Request) {
  if(!sameOrigin(request)||!await isAdmin(request))return json({error:'Admin access is required.'},403);
  let body;
  try {body=await readJson(request,3000);}catch{return json({error:'Choose a player to move.'},400);}
  const slot=requestSlot(request),db=database();
  const [from,to]=await Promise.all([readRoster(slot),readRoster(slot==='main'?'second':'main')]);
  for(const [roster,snapshot] of [[from,body.from],[to,body.to]] as const){
    if(!roster.config || snapshot?.revision!==roster.revision || snapshot?.windowId!==(roster.window?.generation??null))
      return json({error:'The tournaments changed. Reopen Move player to see the current rosters.'},409);
    if(roster.window?.status==='open' && roster.window.closes_at<=Date.now())
      return json({error:'Check-in is closing. Refresh before moving this player.'},409);
  }
  if(to.window?.status==='insufficient')return json({error:'Entry closed without enough players in the destination tournament.'},409);
  const player=from.players[body.index];
  if(!Number.isInteger(body.index)||!player||player.name!==body.name)return json({error:'This player’s roster entry changed. Choose the player again.'},409);
  const accountId=await accountFor(player);
  if(to.players.some(p=>p.name.toLowerCase()===player.name.toLowerCase() || (accountId && p.accountId===accountId)))
    return json({error:'That player already belongs to the destination tournament.'},409);
  if(to.players.length>=100)return json({error:'The destination already has 100 players.'},409);
  if(to.config.format==='elo' && !accountId)return json({error:'A player needs a Greenroom account to enter an Elo tournament.'},400);
  const moved={name:player.name,accountId,elo:player.elo};
  const changes=[{roster:from,players:from.players.filter(p=>p!==player)},{roster:to,players:[...to.players,moved]}];
  const checks=[],writes=[],restarts:string[]=[];
  for(const {roster:r,players} of changes){
    const reports=await db.prepare("SELECT id FROM match_reports WHERE revision=? AND id GLOB ? AND status IN ('pending','disputed') LIMIT 1").bind(r.revision,reportPattern(r.slot)).first();
    if(reports)return json({error:'Resolve open result reports in '+r.config.title+' before changing its pairings.'},409);
    // A failed assertion rolls back the entire D1 batch, including the other roster.
    checks.push(db.prepare(`SELECT CASE WHEN
      COALESCE((SELECT revision FROM tournaments WHERE id=?),0)=?
      AND COALESCE((SELECT generation||status FROM checkin_windows WHERE id=? AND status<>'cancelled'),'')=?
      AND NOT EXISTS(SELECT 1 FROM checkin_windows WHERE id=? AND status='open' AND closes_at<=${sqlNow})
      AND (SELECT json_group_array(id) FROM (SELECT id FROM checkin_entries WHERE window_id=? ORDER BY checked_at,id))=?
      AND NOT EXISTS(SELECT 1 FROM match_reports WHERE revision=? AND id GLOB ? AND status IN ('pending','disputed'))
      THEN 1 ELSE json('roster changed') END`).bind(r.slot,r.revision,r.slot,r.window?r.window.generation+r.window.status:'',r.slot,r.window?.generation||'',JSON.stringify(r.entries.map(e=>e.id)),r.revision,reportPattern(r.slot)));

    const minimum=r.config.format==='four'?4:2;
    const hold=players.length<minimum && (!r.waiting || r.window?.status==='holding');
    const seed=!hold && (!r.waiting || r.window?.status==='holding');
    if(seed || hold){
      let bracket=null,restart=false;
      if(seed){const rebuilt=rebuild(r,players);bracket=rebuilt.data;restart=rebuilt.restart;}
      else restart=!!Object.keys(r.bracket?.results||{}).length;
      if(restart){
        restarts.push(r.config.title);
        writes.push(db.prepare('INSERT INTO tournament_history (id,data,archived_at) VALUES (?,?,?)').bind(crypto.randomUUID(),JSON.stringify(r.bracket),Date.now()));
      }
      writes.push(db.prepare('INSERT INTO tournaments (id,data,revision,updated_at) VALUES (?,?,1,?) ON CONFLICT(id) DO UPDATE SET data=excluded.data,revision=tournaments.revision+1,updated_at=excluded.updated_at').bind(r.slot,JSON.stringify(bracket),Date.now()));
    }
    if(hold&&!r.window){
      const generation=crypto.randomUUID();
      writes.push(db.prepare("INSERT INTO checkin_windows (id,generation,config,closes_at,status) VALUES (?,?,?,0,'holding') ON CONFLICT(id) DO UPDATE SET generation=excluded.generation,config=excluded.config,closes_at=0,status='holding'").bind(r.slot,generation,JSON.stringify({title:r.config.title,format:r.config.format})));
      for(const p of players){const id=p.accountId||await accountFor(p)||'guest:'+crypto.randomUUID();writes.push(db.prepare('INSERT INTO checkin_entries (id,window_id,account_id,name,checked_at) VALUES (?,?,?,?,?)').bind(generation+':'+id,generation,id,p.name,Date.now()));}
    }else if(r.window){
      const gen=r.window.generation;
      if(r===from){
        const entry=r.waiting?r.entries[body.index]:r.entries.find(e=>e.account_id===accountId||e.name===player.name);
        if(entry)writes.push(db.prepare('DELETE FROM checkin_entries WHERE id=?').bind(entry.id));
      }else{
        const id=accountId||'guest:'+crypto.randomUUID();
        writes.push(db.prepare('INSERT INTO checkin_entries (id,window_id,account_id,name,checked_at) VALUES (?,?,?,?,?)').bind(gen+':'+id,gen,id,player.name,Date.now()));
      }
      if(hold||seed)writes.push(db.prepare('UPDATE checkin_windows SET status=? WHERE id=?').bind(hold?'holding':'closed',r.slot));
    }
  }
  if(restarts.length && body.confirmRestart!==true)return json({confirmRestart:true,error:'The new pairings change completed matches in '+restarts.join(' and ')+'. Save the current results in Past tournaments and start fresh pairings there? Previously earned Elo stays on the accounts.'},409);
  try{await db.batch([...checks,...writes]);}catch{return json({error:'The rosters changed before the move finished. Refresh and try again.'},409);}
  return json({success:true});
}
