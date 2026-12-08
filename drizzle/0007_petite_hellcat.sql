ALTER TABLE `user_settings` ADD `weekly_checkin_enabled` integer DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE `user_settings` ADD `weekly_checkin_day` integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE `user_settings` ADD `last_checkin_week_key` text;--> statement-breakpoint
ALTER TABLE `user_settings` ADD `show_no_spend_streaks` integer DEFAULT false NOT NULL;