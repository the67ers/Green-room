import { database } from './tournament-service';

export const chessUsernameError = 'Enter your Chess.com username using letters, numbers, underscores or hyphens. Leave out the profile URL.';

export function chessUsername(value: unknown) {
  const name = typeof value === 'string' ? value.trim() : '';
  return /^[a-zA-Z0-9][a-zA-Z0-9_-]{0,31}$/.test(name) ? name : null;
}

export async function profileFor(accountId: string) {
  const row = await database().prepare('SELECT username FROM chess_profiles WHERE account_id = ?')
    .bind(accountId).first<{username: string}>();
  return row?.username ?? null;
}

// The original admin has a session ID but no row in accounts.
export function addProfile(accountId: string, username: string) {
  return database().prepare(
    "INSERT INTO chess_profiles (account_id,username) SELECT ?,? WHERE ?='system-admin' OR EXISTS (SELECT 1 FROM accounts WHERE id=?) ON CONFLICT(account_id) DO NOTHING"
  ).bind(accountId,username,accountId,accountId);
}
