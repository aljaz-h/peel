ALTER TABLE `recurring_rules` ADD `track_from_date` text DEFAULT '' NOT NULL;--> statement-breakpoint
UPDATE `recurring_rules` SET `track_from_date` = date(`created_at` / 1000, 'unixepoch') WHERE `track_from_date` = '';
