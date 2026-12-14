import {requestSlot, vacant} from '../../../lib/tournament-slots';
import { currentUser,database,json,readJson,sameOrigin } from '../../../lib/tournament-service';
import { finalizeCheckin,checkinState,sqlNow } from '../../../lib/checkin-service';
export const dynamic='force-dynamic';
export async function POST(request:Request){
  const slot=requestSlot(request);
  if(!sameOrigin(request))return json({error:'Invalid origin.'},403);
  const user=await currentUser(request);if(!user)return json({error:'Sign in to check in.'},401);
  if(user.needsChessUsername)return json({error:'Add your Chess.com username before checking in.'},403);
  let body;try{body=await readJson(request,3000);}catch{return json({error:'Invalid check-in request.'},400);}
  await finalizeCheckin(slot);const db=database();
  if(body.action==='start'){
    if(user.role!=='admin')return json({error:'Admin access is required.'},403);
    if(typeof body.windowId!=='string')return json({error:'Choose the current check-in window.'},400);
    const window=await db.prepare(`SELECT config FROM checkin_windows WHERE id='${slot}' AND generation=? AND status='open'`).bind(body.windowId).first<{config:string}>();
    if(!window)return json({error:'Check-in is no longer open.'},409);
    const minimum=JSON.parse(window.config).format==='four'?4:2;
    const row=await db.prepare(`UPDATE checkin_windows SET closes_at=${sqlNow} WHERE id='${slot}' AND generation=? AND status='open' AND (SELECT count(*) FROM checkin_entries WHERE window_id=?)>=? RETURNING generation`).bind(body.windowId,body.windowId,minimum).first();
    if(!row)return json({error:`At least ${minimum} checked-in players are needed to start.`},409);
    await finalizeCheckin(slot);
    return json({checkin:await checkinState(slot,user.id)});
  }
  if(body.action==='create'){
    if(user.role!=='admin')return json({error:'Admin access is required.'},403);
    if(typeof body.title!=='string'||!body.title.trim()||!['single','two','four','robin','swiss','elo'].includes(body.format)||!Number.isInteger(body.minutes)||body.minutes<1||body.minutes>1440)return json({error:'Choose a name, format, and a check-in time between 1 and 1,440 minutes.'},400);
    const generation=crypto.randomUUID(),config=JSON.stringify({title:body.title.trim().slice(0,70),format:body.format,random:body.random!==false});
    const row=await db.prepare(`INSERT INTO checkin_windows (id,generation,config,closes_at,status) SELECT '${slot}',?,?,?,'open' WHERE ${body.createOnly ? vacant : '1'} ON CONFLICT(id) DO UPDATE SET generation=excluded.generation,config=excluded.config,closes_at=excluded.closes_at,status='open' WHERE checkin_windows.status<>'open' RETURNING generation`).bind(generation,config,Date.now()+body.minutes*60000,...(body.createOnly?[slot,slot]:[])).first();
    return row?json({checkin:await checkinState(slot,user.id)},201):json({error:'This tournament space is already occupied. Refresh to choose an available space.'},409);
  }
  if(typeof body.windowId!=='string')return json({error:'Choose the current check-in window.'},400);
  const id=body.windowId+':'+user.id;
  const otherSlot=slot==='main'?'second':'main';
  const row=await db.prepare(`
    INSERT INTO checkin_entries (id,window_id,account_id,name,checked_at)
    SELECT ?,?,?,?,${sqlNow} FROM checkin_windows
    WHERE id=? AND generation=? AND status='open' AND closes_at>${sqlNow}
      AND (SELECT count(*) FROM checkin_entries WHERE window_id=?)<100
      AND NOT EXISTS(
        SELECT 1 FROM checkin_entries e JOIN checkin_windows w ON w.generation=e.window_id
        WHERE w.status IN ('open','holding') AND (e.account_id=? OR lower(e.name)=lower(?))
      )
      AND NOT EXISTS(
        SELECT 1 FROM tournaments t,json_each(t.data,'$.players') p WHERE t.id=?
        AND (json_extract(p.value,'$.accountId')=?
          OR (json_extract(p.value,'$.accountId') IS NULL AND lower(json_extract(p.value,'$.name'))=lower(?)))
      )
    ON CONFLICT(id) DO NOTHING RETURNING id
  `).bind(id,body.windowId,user.id,user.username,slot,body.windowId,body.windowId,
    user.id,user.username,otherSlot,user.id,user.username).first();
  if(!row)return json({error:'Check-in is closed, full, or you already have a place in a tournament. An admin can move you between events.'},409);
  return json({checkin:await checkinState(slot,user.id)});
}
export async function PATCH(request:Request){
  const slot=requestSlot(request);
  if(!sameOrigin(request))return json({error:'Invalid origin.'},403);
  const user=await currentUser(request);if(user?.role!=='admin')return json({error:'Admin access is required.'},403);
  let body;try{body=await readJson(request,1000);}catch{return json({error:'Invalid check-in setting.'},400);}
  if(typeof body.windowId!=='string'||typeof body.showCapacity!=='boolean')return json({error:'Choose the current check-in and a counter style.'},400);
  await finalizeCheckin(slot);const db=database();
  const window=await db.prepare(`SELECT generation,config FROM checkin_windows WHERE id='${slot}' AND generation=? AND status IN ('open','closed','insufficient')`).bind(body.windowId).first<{generation:string;config:string}>();
  if(!window)return json({error:'This check-in is no longer available.'},409);
  let config;try{config=JSON.parse(window.config);}catch{return json({error:'Check-in settings could not be loaded.'},500);}
  const result=await db.prepare(`UPDATE checkin_windows SET config=? WHERE id='${slot}' AND generation=? AND status IN ('open','closed','insufficient')`).bind(JSON.stringify({...config,showCapacity:body.showCapacity}),body.windowId).run();
  if(!result.meta.changes)return json({error:'Check-in changed. Refresh and try again.'},409);
  return json({checkin:await checkinState(slot,user.id)});
}
export async function DELETE(request:Request){
  const slot=requestSlot(request);
  if(!sameOrigin(request))return json({error:'Invalid origin.'},403);
  const user=await currentUser(request);if(user?.role!=='admin')return json({error:'Admin access is required.'},403);
  await database().prepare(`UPDATE checkin_windows SET status='cancelled' WHERE id='${slot}' AND status IN ('open','insufficient')`).run();
  return json({success:true});
}
