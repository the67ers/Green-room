CREATE TABLE `puzzle_preferences` (
	`account_id` text PRIMARY KEY NOT NULL,
	`puzzle_count` integer,
	`reset_version` integer DEFAULT 0 NOT NULL
);
--> statement-breakpoint
ALTER TABLE `workspace_settings` ADD `puzzle_count` integer DEFAULT 5 NOT NULL;