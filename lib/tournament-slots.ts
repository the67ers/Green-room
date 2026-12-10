import {database,type AppUser} from './tournament-service';

export type Slot = 'main' | 'second';
export function requestSlot(request: Request): Slot {
  return new URL(request.url).searchParams.get('slot') === 'second' ? 'second' : 'main';
}
export function reportPrefix(slot: Slot) { return slot === 'main' ? '' : 'second:'; }
export function reportPattern(slot: Slot) { return slot === 'main' ? '[0-9]*' : 'second:*'; }

// For create-only requests the empty-slot check runs inside the same SQL write.
export const vacant = "NOT EXISTS(SELECT 1 FROM tournaments WHERE id=? AND data<>'null') AND NOT EXISTS(SELECT 1 FROM checkin_windows WHERE id=? AND status IN ('open','insufficient','holding'))";

export async function tournamentDirectory(user:AppUser|null) {
  const db = database();
  const {results} = await db.prepare(`
    WITH slots(id) AS (VALUES ('main'), ('second'))
    SELECT slots.id, COALESCE(t.revision,0) AS revision, w.generation AS windowId,
      CASE WHEN w.status IN ('open','insufficient','holding') THEN json_extract(w.config,'$.title')
           ELSE json_extract(t.data,'$.title') END AS title,
      CASE WHEN w.status='open' THEN 'Check-in open' WHEN w.status='holding' THEN 'Waiting for players' WHEN w.status='insufficient' THEN 'Check-in closed'
           WHEN json_extract(t.data,'$.title') IS NOT NULL THEN 'Bracket' END AS status,
      CASE WHEN ? IS NULL THEN 0
           WHEN w.status IN ('open','holding','insufficient') THEN EXISTS(
             SELECT 1 FROM checkin_entries WHERE window_id=w.generation AND account_id=?)
           ELSE EXISTS(SELECT 1 FROM json_each(t.data,'$.players') p
             WHERE json_extract(p.value,'$.accountId')=? OR
              (json_extract(p.value,'$.accountId') IS NULL AND lower(json_extract(p.value,'$.name'))=lower(?)))
      END AS joined
    FROM slots LEFT JOIN tournaments t ON t.id=slots.id
    LEFT JOIN checkin_windows w ON w.id=slots.id AND w.status<>'cancelled'
  `).bind(user?.id??null,user?.id??null,user?.id??null,user?.username??null).all();
  return results;
}
