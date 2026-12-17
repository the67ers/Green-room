import { sqliteTable, text, integer, uniqueIndex } from 'drizzle-orm/sqlite-core';
export const workspaceSettings = sqliteTable('workspace_settings', {
  id: integer('id').primaryKey(),
  puzzleCount: integer('puzzle_count').notNull().default(5),
  puzzleBeta: integer('puzzle_beta', { mode: 'boolean' }).notNull().default(false),
  glassMode: integer('glass_mode', { mode: 'boolean' }).notNull().default(false),
  regularK: integer('regular_k').notNull().default(40),
  firstGameK: integer('first_game_k').notNull().default(100),
  revision: integer('revision').notNull().default(1),
});

export const puzzlePreferences = sqliteTable('puzzle_preferences', {
  accountId: text('account_id').primaryKey(),
  puzzleCount: integer('puzzle_count'),
  resetVersion: integer('reset_version').notNull().default(0),
});

export const accountRatings=sqliteTable('account_ratings',{
  accountId:text('account_id').primaryKey(),elo:integer('elo').notNull().default(400),games:integer('games'),
});
export const matchReports=sqliteTable('match_reports',{
  id:text('id').primaryKey(), revision:integer('revision').notNull(), matchKey:text('match_key').notNull(),
  reporter:text('reporter').notNull(), opponent:text('opponent').notNull(), choice:integer('choice').notNull(),
  status:text('status').notNull().default('pending'), createdAt:integer('created_at').notNull(),
});
export const tournaments = sqliteTable('tournaments', {
  id: text('id').primaryKey(),
  data: text('data').notNull(),
  revision: integer('revision').notNull().default(1),
  updatedAt: integer('updated_at').notNull(),
});
export const adminSessions = sqliteTable('admin_sessions', {
  tokenHash: text('token_hash').primaryKey(),
  expiresAt: integer('expires_at').notNull(),
  accountId: text('account_id'),
});
export const loginAttempts = sqliteTable('login_attempts', {
  key: text('key').primaryKey(),
  count: integer('count').notNull().default(0),
  expiresAt: integer('expires_at').notNull(),
});

export const accounts = sqliteTable('accounts', {
  id: text('id').primaryKey(),
  username: text('username').notNull().unique(),
  displayUsername: text('display_username'),
  email: text('email').unique(),
  role: text('role').notNull(),
  disabled: integer('disabled').notNull().default(0),
  passwordHash: text('password_hash').notNull(),
  salt: text('salt').notNull(),
  createdAt: integer('created_at').notNull(),
});

export const tournamentHistory = sqliteTable('tournament_history', {
  id: text('id').primaryKey(),
  data: text('data').notNull(),
  archivedAt: integer('archived_at').notNull(),
});

export const checkinWindows = sqliteTable('checkin_windows', {
  id: text('id').primaryKey(), generation: text('generation').notNull(),
  config: text('config').notNull(), closesAt: integer('closes_at').notNull(),
  status: text('status').notNull(),
});
export const checkinEntries = sqliteTable('checkin_entries', {
  id: text('id').primaryKey(), windowId: text('window_id').notNull(),
  accountId: text('account_id').notNull(), name: text('name').notNull(),
  checkedAt: integer('checked_at').notNull(),
});

export const chessProfiles = sqliteTable('chess_profiles', {
  accountId: text('account_id').primaryKey(),
  username: text('username').notNull(),
});

// Polls are workspace-wide. A nullable unique slot permits at most one open poll.
export const polls = sqliteTable('polls', {
  id: text('id').primaryKey(),
  question: text('question').notNull(),
  options: text('options').notNull(),
  createdAt: integer('created_at').notNull(),
  endsAt: integer('ends_at'),
  closedAt: integer('closed_at'),
  activeSlot: integer('active_slot').unique(),
});

export const pollVotes = sqliteTable('poll_votes', {
  id: text('id').primaryKey(),
  pollId: text('poll_id').notNull().references(() => polls.id),
  accountId: text('account_id').notNull(),
  choice: integer('choice').notNull(),
  votedAt: integer('voted_at').notNull(),
}, table => [uniqueIndex('poll_votes_one_per_account').on(table.pollId, table.accountId)]);

// Separate revisioned rows prevent a stale admin from overwriting another admin's controls.
export const liveEventControls = sqliteTable('live_event_controls', {
  kind: text('kind').primaryKey(),
  payload: text('payload'),
  revision: integer('revision').notNull().default(0),
});
