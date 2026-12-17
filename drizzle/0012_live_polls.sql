CREATE TABLE `poll_votes` (
	`id` text PRIMARY KEY NOT NULL,
	`poll_id` text NOT NULL,
	`account_id` text NOT NULL,
	`choice` integer NOT NULL,
	`voted_at` integer NOT NULL,
	FOREIGN KEY (`poll_id`) REFERENCES `polls`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE UNIQUE INDEX `poll_votes_one_per_account` ON `poll_votes` (`poll_id`,`account_id`);--> statement-breakpoint
CREATE TABLE `polls` (
	`id` text PRIMARY KEY NOT NULL,
	`question` text NOT NULL,
	`options` text NOT NULL,
	`created_at` integer NOT NULL,
	`ends_at` integer,
	`closed_at` integer,
	`active_slot` integer
);
--> statement-breakpoint
CREATE UNIQUE INDEX `polls_active_slot_unique` ON `polls` (`active_slot`);