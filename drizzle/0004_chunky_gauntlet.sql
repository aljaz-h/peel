CREATE TABLE `dismissed_subscription_suggestions` (
	`id` text PRIMARY KEY NOT NULL,
	`owner_id` text NOT NULL,
	`normalized_name` text NOT NULL,
	`dismissed_at` integer NOT NULL,
	FOREIGN KEY (`owner_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `idx_dismissed_sub_owner_name` ON `dismissed_subscription_suggestions` (`owner_id`,`normalized_name`);--> statement-breakpoint
ALTER TABLE `categories` ADD `monthly_limit_cents` integer;--> statement-breakpoint
ALTER TABLE `recurring_rules` ADD `cushion_enabled` integer DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE `recurring_rules` ADD `cushion_started_on` text;--> statement-breakpoint
ALTER TABLE `user_settings` ADD `comfort_cents` integer DEFAULT 5000 NOT NULL;--> statement-breakpoint
ALTER TABLE `user_settings` ADD `low_point_dismissed_key` text;