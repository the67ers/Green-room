import { currentUser, database, json, readJson, sameOrigin } from '../../../lib/tournament-service';

export const dynamic = 'force-dynamic';

type Announcement = { id: string; message: string; postedAt: number };
type Timer = { label: string; durationMs: number; remainingMs: number; endsAt: number | null };
type ControlRow = { kind: string; payload: string | null; revision: number };

const read = async () => (await database().prepare('SELECT kind,payload,revision FROM live_event_controls').all<ControlRow>()).results;
const unpack = <T>(row?: ControlRow): T | null => row?.payload ? JSON.parse(row.payload) as T : null;
function remaining(timer: Timer, now: number) {
  return timer.endsAt === null ? timer.remainingMs : Math.max(0, timer.endsAt - now);
}
async function state() {
  const rows = await read();
  const announcement = rows.find(row => row.kind === 'announcement'), timer = rows.find(row => row.kind === 'timer');
  return {
    announcement: unpack<Announcement>(announcement), announcementRevision: announcement?.revision ?? 0,
    timer: unpack<Timer>(timer), timerRevision: timer?.revision ?? 0, serverNow: Date.now(),
  };
}

export async function GET(request: Request) {
  if (!await currentUser(request)) return json({ error: 'Sign in to view event updates.' }, 401);
  return json(await state());
}

export async function POST(request: Request) {
  if (!sameOrigin(request)) return json({ error: 'Invalid origin.' }, 403);
  const user = await currentUser(request);
  if (!user) return json({ error: 'Sign in to manage event updates.' }, 401);
  if (user.role !== 'admin') return json({ error: 'Admin access is required.' }, 403);
  let body;
  try { body = await readJson(request, 8192); }
  catch { return json({ error: 'Enter valid event information.' }, 400); }
  if (!body || typeof body !== 'object' || Array.isArray(body) || !Number.isSafeInteger(body.revision) || body.revision < 0)
    return json({ error: 'Refresh the event controls and try again.' }, 400);
  const kind = ['announce', 'clearAnnouncement'].includes(body.action) ? 'announcement' :
    ['start', 'pause', 'resume', 'reset', 'clearTimer'].includes(body.action) ? 'timer' : null;
  if (!kind) return json({ error: 'Choose a supported event action.' }, 400);
  const db = database();
  const row = await db.prepare('SELECT kind,payload,revision FROM live_event_controls WHERE kind=?').bind(kind).first<ControlRow>();
  const version = row?.revision ?? 0;
  if (version !== body.revision) return json({ error: 'Another admin changed this control. Please try again.', ...await state() }, 409);
  const now = Date.now();
  let next: Announcement | Timer | null = null;
  if (kind === 'announcement') {
    if (body.action === 'announce') {
      const message = typeof body.message === 'string' ? body.message.trim() : '';
      if (!message || message.length > 600) return json({ error: 'Enter an announcement of 1–600 characters.' }, 400);
      next = { id: crypto.randomUUID(), message, postedAt: now };
    }
  } else {
    const timer = unpack<Timer>(row ?? undefined);
    if (body.action === 'start') {
      const label = typeof body.label === 'string' ? body.label.trim() : '';
      const seconds = body.durationSeconds;
      if (!label || label.length > 80 || !Number.isInteger(seconds) || seconds < 1 || seconds > 86400)
        return json({ error: 'Enter a timer label and a duration from 1 second to 24 hours.' }, 400);
      if (timer && remaining(timer, now) > 0) return json({ error: 'Clear the existing timer before starting a new one.' }, 409);
      const durationMs = seconds * 1000;
      next = { label, durationMs, remainingMs: durationMs, endsAt: now + durationMs };
    } else if (body.action !== 'clearTimer') {
      if (!timer) return json({ error: 'There is no timer to control.' }, 409);
      const left = remaining(timer, now);
      if (body.action === 'pause') {
        if (timer.endsAt === null || !left) return json({ error: 'The timer is not running.' }, 409);
        next = { ...timer, remainingMs: left, endsAt: null };
      } else if (body.action === 'resume') {
        if (timer.endsAt !== null || !left) return json({ error: 'Reset or start a new timer first.' }, 409);
        next = { ...timer, endsAt: now + left };
      } else {
        // Reset returns to the original duration without starting the clock.
        next = { ...timer, remainingMs: timer.durationMs, endsAt: null };
      }
    }
  }
  const payload = next === null ? null : JSON.stringify(next);
  const result = await db.prepare(
    'INSERT INTO live_event_controls(kind,payload,revision) VALUES (?,?,1) ON CONFLICT(kind) DO UPDATE SET payload=excluded.payload, revision=live_event_controls.revision+1 WHERE live_event_controls.revision=?'
  ).bind(kind, payload, version).run();
  if (!result.meta.changes) return json({ error: 'Another admin changed this control. Please try again.', ...await state() }, 409);
  return json(await state());
}
