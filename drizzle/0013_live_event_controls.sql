CREATE TABLE `live_event_controls` (
	`kind` text PRIMARY KEY NOT NULL,
	`payload` text,
	`revision` integer DEFAULT 0 NOT NULL
);
