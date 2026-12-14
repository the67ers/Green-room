import { isAdmin, json, readJson, sameOrigin } from '../../../lib/tournament-service';
import { saveWorkspaceSettings, validPuzzleCount } from '../../../lib/workspace-settings';

export const dynamic = 'force-dynamic';

export async function PATCH(request: Request) {
  if (!sameOrigin(request)) return json({ error: 'Invalid origin.' }, 403);
  if (!await isAdmin(request)) return json({ error: 'Admin access is required.' }, 403);

  let change;
  try {
    change = await readJson(request, 1024);
  } catch {
    return json({ error: 'Enter valid settings.' }, 400);
  }
  if (!change || typeof change !== 'object' || Array.isArray(change)) {
    return json({ error: 'Enter valid settings.' }, 400);
  }
  const fields = Object.keys(change).length;
  if (fields === 1 && typeof change.glassMode === 'boolean') {
    return json({ settings: await saveWorkspaceSettings({ glassMode: change.glassMode }) });
  }
  if (fields === 1 && typeof change.puzzleBeta === 'boolean') {
    return json({ settings: await saveWorkspaceSettings({ puzzleBeta: change.puzzleBeta }) });
  }
  if (fields === 1 && 'puzzleCount' in change) {
    if (!validPuzzleCount(change.puzzleCount)) return json({ error: 'Choose 1 to 20 puzzles per set.' }, 400);
    return json({ settings: await saveWorkspaceSettings({ puzzleCount: change.puzzleCount }) });
  }
  const { regularK, firstGameK } = change;
  if (fields === 2 && [regularK, firstGameK].every(k => Number.isInteger(k) && k >= 1 && k <= 1000)) {
    return json({ settings: await saveWorkspaceSettings({ regularK, firstGameK }) });
  }
  return json({ error: 'Choose one supported switch or enter whole K values from 1 to 1,000.' }, 400);
}
