import { defaultKFactors } from './elo-formula.js';
import { database } from './tournament-service';

type SettingsRow = {
  puzzleBeta: number;
  glassMode: number;
  regularK: number;
  firstGameK: number;
  revision: number;
};

const columns = 'puzzle_beta AS puzzleBeta, glass_mode AS glassMode, regular_k AS regularK, first_game_k AS firstGameK, revision';

function settingsFromRow(row: SettingsRow | null) {
  if (!row) return { puzzleBeta: false, glassMode: false, ...defaultKFactors, revision: 0 };
  return { ...row, puzzleBeta: row.puzzleBeta === 1, glassMode: row.glassMode === 1 };
}

export async function getWorkspaceSettings() {
  const row = await database().prepare(`SELECT ${columns} FROM workspace_settings WHERE id = 1`).first<SettingsRow>();
  return settingsFromRow(row);
}

type SettingsChange = { puzzleBeta: boolean } | { glassMode: boolean } | { regularK: number; firstGameK: number };

export async function saveWorkspaceSettings(change: SettingsChange) {
  const db = database();
  // Only write the group being edited, so two admins can edit separate settings at once.
  let statement;
  if ('regularK' in change) {
    statement = db.prepare(`INSERT INTO workspace_settings (id, regular_k, first_game_k) VALUES (1, ?, ?)
      ON CONFLICT(id) DO UPDATE SET regular_k = excluded.regular_k, first_game_k = excluded.first_game_k, revision = revision + 1
      RETURNING ${columns}`).bind(change.regularK, change.firstGameK);
  } else {
    const column = 'glassMode' in change ? 'glass_mode' : 'puzzle_beta';
    const enabled = 'glassMode' in change ? change.glassMode : change.puzzleBeta;
    statement = db.prepare(`INSERT INTO workspace_settings (id, ${column}) VALUES (1, ?)
      ON CONFLICT(id) DO UPDATE SET ${column} = excluded.${column}, revision = revision + 1
      RETURNING ${columns}`).bind(Number(enabled));
  }
  return settingsFromRow(await statement.first<SettingsRow>());
}
