import {requestSlot,tournamentDirectory,vacant} from '../../../lib/tournament-slots';
import {transferPlayer} from '../../../lib/tournament-transfer';
import {finalizeCheckin,checkinState} from '../../../lib/checkin-service';
import {commitElo,hydrateElo,ratings} from '../../../lib/elo-service';
import {reportState,reportAction} from '../../../lib/match-report-service';
import { getWorkspaceSettings } from '../../../lib/workspace-settings';
export async function POST(request:Request) {
  if(new URL(request.url).searchParams.get('action')==='transfer')return transferPlayer(request);
  return reportAction(request);
}
import { currentUser, database, isAdmin, json, readJson, sameOrigin, validateTournament } from '../../../lib/tournament-service';
export const dynamic='force-dynamic';
export async function GET(request: Request) {
  const slot=requestSlot(request);
  await Promise.all([finalizeCheckin('main'),finalizeCheckin('second')]);
  const row=await database().prepare('SELECT data, revision FROM tournaments WHERE id = ?').bind(slot).first<{data:string,revision:number}>();
  const user=await currentUser(request);
  const raw=row?JSON.parse(row.data):null,t=raw?.format==='elo'?await hydrateElo(raw):raw;
  const accountElo=user?(await ratings()).get(user.id)??400:null;
  const [reports, checkin, settings, slots, puzzles] = await Promise.all([
    t ? reportState(slot,t, row!.revision, user) : { playerId: null, reports: [] },
    checkinState(slot,user?.id),
    getWorkspaceSettings(), tournamentDirectory(user),
    user ? database().prepare('SELECT puzzle_count AS puzzleCount, reset_version AS puzzleReset FROM puzzle_preferences WHERE account_id = ?')
      .bind(user.id).first<{puzzleCount: number | null; puzzleReset: number}>() : null,
  ]);
  return json({...reports,slots,slot,checkin,settings,user:user?{...user,...puzzles,elo:accountElo}:null,tournament:t,revision:row?.revision||0,admin:user?.role==='admin'});
}
export async function PUT(request: Request) {
  const slot=requestSlot(request);
  if(!sameOrigin(request))return json({error:'This request must come from the tournament app.'},403);
  if(!await isAdmin(request))return json({error:'Admin sign-in is required to change the tournament.'},401);
  const pending=await checkinState(slot);if(pending?.status==='open')return json({error:'Check-in is open. Wait for it to close or cancel it first.'},409);
  let body,data;
  try{body=await readJson(request);if(!Number.isSafeInteger(body.revision)||body.revision<0)throw new Error('Invalid tournament revision.');data=validateTournament(body.tournament);}catch(error){return json({error:error instanceof Error?error.message:'Invalid tournament.'},400);}
  const db=database();
  if(body.createOnly&&body.archiveCurrent)return json({error:'Choose an empty tournament space.'},400);
  if(data.format==='elo'){
    try{const saved=await commitElo(slot,data,body.revision,body.archiveCurrent===true,undefined,body.createOnly===true);if(!saved)return json({error:'The tournament or an account rating changed. Refresh and try again.'},409);if(body.archiveCurrent===true)await db.prepare(`UPDATE checkin_windows SET status='cancelled' WHERE id='${slot}' AND status<>'open'`).run();return json({...saved,admin:true});}catch(error){return json({error:error instanceof Error?error.message:'Could not save rated results.'},400);}
  }
  const rated=await db.prepare(`SELECT data FROM tournaments WHERE id='${slot}'`).first<{data:string}>();
  if(rated&&JSON.parse(rated.data)?.format==='elo'&&!body.archiveCurrent)return json({error:'End this Elo tournament before changing its format.'},400);
  let row:{revision:number}|null=null;
  if(body.revision===0){row=await db.prepare(`INSERT INTO tournaments (id,data,revision,updated_at) SELECT ?,?,1,? WHERE ${body.createOnly?vacant:'1'} ON CONFLICT(id) DO NOTHING RETURNING revision`).bind(slot,JSON.stringify(data),Date.now(),...(body.createOnly?[slot,slot]:[])).first<{revision:number}>();}
  else {
    const update=db.prepare(`UPDATE tournaments SET data = ?, revision = revision + 1, updated_at = ? WHERE id = ? AND revision = ? AND ${body.createOnly?vacant:'1'} RETURNING revision`).bind(JSON.stringify(data),Date.now(),slot,body.revision,...(body.createOnly?[slot,slot]:[]));
    if(body.archiveCurrent===true){
      const batch=await db.batch<{revision:number}>([
        db.prepare("INSERT INTO tournament_history (id,data,archived_at) SELECT ?,data,? FROM tournaments WHERE id = ? AND revision = ? AND data <> 'null'").bind(crypto.randomUUID(),Date.now(),slot,body.revision),update
      ]);
      row=batch[1].results[0]||null;
    }else row=await update.first<{revision:number}>();
  }
  if(!row)return json({error:'Another admin updated the tournament. The latest version has been loaded; please try your edit again.'},409);
  if(body.archiveCurrent===true)await db.prepare(`UPDATE checkin_windows SET status='cancelled' WHERE id='${slot}' AND status<>'open'`).run();
  return json({tournament:data,revision:row.revision,admin:true});
}

export async function DELETE(request:Request){
  const slot=requestSlot(request);
  if(!sameOrigin(request))return json({error:'Invalid origin.'},403);
  if(!await isAdmin(request))return json({error:'Admin access is required.'},403);
  let body;try{body=await readJson(request,2000);}catch{return json({error:'Choose the current tournament.'},400);}
  if(!Number.isSafeInteger(body.revision)||body.revision<0)return json({error:'Invalid tournament revision.'},400);
  const db=database(),current=await db.prepare(`SELECT revision FROM tournaments WHERE id='${slot}'`).first<{revision:number}>();
  if((current?.revision||0)!==body.revision)return json({error:'The tournament changed. Refresh and try again.'},409);
  const checkin=await checkinState(slot);
  if((checkin?.id||null)!==(body.checkinId||null))return json({error:'Check-in changed. Refresh and try again.'},409);
  const results=await db.batch([
    db.prepare(`INSERT INTO tournament_history (id,data,archived_at) SELECT ?,data,? FROM tournaments WHERE id='${slot}' AND revision=? AND data <> 'null'`).bind(crypto.randomUUID(),Date.now(),body.revision),
    db.prepare(`UPDATE tournaments SET data='null', revision=revision+1 WHERE id='${slot}' AND revision=?`).bind(body.revision),
    db.prepare(`UPDATE checkin_windows SET status='cancelled' WHERE id='${slot}' AND generation=? AND (NOT EXISTS(SELECT 1 FROM tournaments WHERE id='${slot}') OR EXISTS(SELECT 1 FROM tournaments WHERE id='${slot}' AND revision=? AND data='null'))`).bind(checkin?.id||'',body.revision+1),
  ]);
  if(current&&!results[1].meta.changes)return json({error:'The tournament changed. Refresh and try again.'},409);
  return json({success:true});
}
