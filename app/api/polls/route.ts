import { currentUser, database, json, readJson, sameOrigin, type AppUser } from '../../../lib/tournament-service';

export const dynamic = 'force-dynamic';

type PollRow = {
  id: string;
  question: string;
  options: string;
  createdAt: number;
  endsAt: number | null;
  closedAt: number | null;
  activeSlot: number | null;
};

const pollColumns = 'id, question, options, created_at AS createdAt, ends_at AS endsAt, closed_at AS closedAt, active_slot AS activeSlot';

async function pollState(user: AppUser | null) {
  const serverNow = Date.now();
  if (!user) return { poll: null, serverNow };
  const db = database();
  const row = await db.prepare(`SELECT ${pollColumns} FROM polls ORDER BY rowid DESC LIMIT 1`).first<PollRow>();
  if (!row) return { poll: null, serverNow };
  const open = row.activeSlot === 1 && row.closedAt === null && (row.endsAt === null || row.endsAt > serverNow);
  if (!open && user.role !== 'admin') return { poll: null, serverNow };
  const options = JSON.parse(row.options) as string[];
  const { activeSlot: _slot, options: _options, ...details } = row;
  const poll = { ...details, options, open };
  if (user.role === 'admin') {
    const votes = await db.prepare('SELECT choice, COUNT(*) AS count FROM poll_votes WHERE poll_id = ? GROUP BY choice').bind(row.id).all<{choice: number; count: number}>();
    const counts = options.map((_, i) => votes.results.find(vote => vote.choice === i)?.count ?? 0);
    return { poll: { ...poll, counts, total: counts.reduce((a, b) => a + b, 0) }, serverNow };
  }
  const vote = await db.prepare('SELECT choice FROM poll_votes WHERE poll_id = ? AND account_id = ?').bind(row.id, user.id).first<{choice: number}>();
  return { poll: { ...poll, choice: vote?.choice ?? null }, serverNow };
}

export async function GET(request: Request) {
  return json(await pollState(await currentUser(request)));
}

export async function POST(request: Request) {
  if (!sameOrigin(request)) return json({ error: 'Invalid origin.' }, 403);
  const user = await currentUser(request);
  if (!user) return json({ error: 'Sign in to participate in polls.' }, 401);
  let body;
  try { body = await readJson(request, 4096); }
  catch { return json({ error: 'Enter valid poll information.' }, 400); }
  if (!body || typeof body !== 'object' || Array.isArray(body)) return json({ error: 'Enter valid poll information.' }, 400);
  const db = database();
  const now = Date.now();
  if (body.action === 'create') {
    if (user.role !== 'admin') return json({ error: 'Admin access is required.' }, 403);
    const question = typeof body.question === 'string' ? body.question.trim() : '';
    const options = Array.isArray(body.options) && body.options.every((option: unknown) => typeof option === 'string')
      ? body.options.map((option: string) => option.trim()) as string[] : [];
    if (!question || question.length > 200 || options.length < 2 || options.length > 6 ||
        options.some(option => !option || option.length > 100) ||
        new Set(options.map(option => option.toLowerCase())).size !== options.length) {
      return json({ error: 'Enter a question and 2–6 different answers.' }, 400);
    }
    const duration = body.durationSeconds;
    if (duration !== null && (!Number.isInteger(duration) || duration < 30 || duration > 1800)) {
      return json({ error: 'Choose a duration from 30 seconds to 30 minutes, or close manually.' }, 400);
    }
    const endsAt = duration === null ? null : now + duration * 1000;
    // The unique active slot also protects against concurrent creation requests.
    const results = await db.batch([
      db.prepare('UPDATE polls SET active_slot = NULL, closed_at = ends_at WHERE active_slot = 1 AND ends_at IS NOT NULL AND ends_at <= ?').bind(now),
      db.prepare('INSERT INTO polls (id,question,options,created_at,ends_at,active_slot) VALUES (?,?,?,?,?,1) ON CONFLICT(active_slot) DO NOTHING')
        .bind(crypto.randomUUID(), question, JSON.stringify(options), now, endsAt),
    ]);
    if (!results[1].meta.changes) return json({ error: 'Close the current poll before launching a new one.' }, 409);
    return json(await pollState(user), 201);
  }
  if (typeof body.pollId !== 'string' || !body.pollId || body.pollId.length > 80) {
    return json({ error: 'Choose the current poll.' }, 400);
  }
  if (body.action === 'close') {
    if (user.role !== 'admin') return json({ error: 'Admin access is required.' }, 403);
    const result = await db.prepare('UPDATE polls SET active_slot = NULL, closed_at = ? WHERE id = ? AND active_slot = 1 AND (ends_at IS NULL OR ends_at > ?)')
      .bind(now, body.pollId, now).run();
    if (!result.meta.changes) return json({ error: 'This poll is already closed.' }, 409);
    return json(await pollState(user));
  }
  if (body.action === 'vote') {
    if (user.role !== 'viewer') return json({ error: 'Voting is for contestants.' }, 403);
    if (!Number.isInteger(body.choice) || body.choice < 0 || body.choice > 5) return json({ error: 'Choose a valid answer.' }, 400);
    // Both the deadline and the unique vote are enforced at the database write.
    const result = await db.prepare(`INSERT INTO poll_votes (id,poll_id,account_id,choice,voted_at)
      SELECT ?, id, ?, ?, ? FROM polls
      WHERE id = ? AND active_slot = 1 AND (ends_at IS NULL OR ends_at > ?) AND ? < json_array_length(options)
      ON CONFLICT(poll_id,account_id) DO NOTHING`)
      .bind(crypto.randomUUID(), user.id, body.choice, now, body.pollId, now, body.choice).run();
    if (!result.meta.changes) return json({ error: 'This poll is closed, your answer is invalid, or you have already voted.' }, 409);
    return json(await pollState(user));
  }
  return json({ error: 'Choose a supported poll action.' }, 400);
}
