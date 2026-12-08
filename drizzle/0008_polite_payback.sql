CREATE TABLE `api_tokens` (
	`id` text PRIMARY KEY NOT NULL,
	`owner_id` text NOT NULL,
	`name` text NOT NULL,
	`token_prefix` text NOT NULL,
	`token_hash` text NOT NULL,
	`scope_read` integer DEFAULT true NOT NULL,
	`scope_write` integer DEFAULT false NOT NULL,
	`expires_at` integer,
	`revoked_at` integer,
	`last_used_at` integer,
	`created_at` integer NOT NULL,
	FOREIGN KEY (`owner_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `api_tokens_token_hash_unique` ON `api_tokens` (`token_hash`);--> statement-breakpoint
CREATE INDEX `idx_api_tokens_owner` ON `api_tokens` (`owner_id`,`revoked_at`);--> statement-breakpoint
CREATE TABLE `inbox_notifications` (
	`id` text PRIMARY KEY NOT NULL,
	`owner_id` text NOT NULL,
	`event_type` text NOT NULL,
	`title` text NOT NULL,
	`body` text NOT NULL,
	`url` text DEFAULT '/' NOT NULL,
	`dedupe_key` text,
	`read_at` integer,
	`created_at` integer NOT NULL,
	FOREIGN KEY (`owner_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `idx_inbox_owner_read_created` ON `inbox_notifications` (`owner_id`,`read_at`,`created_at`);--> statement-breakpoint
CREATE UNIQUE INDEX `idx_inbox_owner_dedupe` ON `inbox_notifications` (`owner_id`,`dedupe_key`) WHERE "inbox_notifications"."dedupe_key" IS NOT NULL;--> statement-breakpoint
CREATE TABLE `mcp_access_log` (
	`id` text PRIMARY KEY NOT NULL,
	`owner_id` text NOT NULL,
	`token_id` text,
	`token_name` text NOT NULL,
	`tool_name` text NOT NULL,
	`status` text NOT NULL,
	`origin` text,
	`duration_ms` integer DEFAULT 0 NOT NULL,
	`created_at` integer NOT NULL,
	FOREIGN KEY (`owner_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`token_id`) REFERENCES `api_tokens`(`id`) ON UPDATE no action ON DELETE set null
);
--> statement-breakpoint
CREATE INDEX `idx_mcp_log_owner_created` ON `mcp_access_log` (`owner_id`,`created_at`);--> statement-breakpoint
CREATE TABLE `notification_deliveries` (
	`id` text PRIMARY KEY NOT NULL,
	`owner_id` text NOT NULL,
	`event_type` text NOT NULL,
	`channel` text NOT NULL,
	`target` text,
	`dedupe_key` text,
	`status` text NOT NULL,
	`attempts` integer DEFAULT 1 NOT NULL,
	`http_status` integer,
	`error_message` text,
	`created_at` integer NOT NULL,
	FOREIGN KEY (`owner_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `idx_notif_deliv_owner_created` ON `notification_deliveries` (`owner_id`,`created_at`);--> statement-breakpoint
CREATE INDEX `idx_notif_deliv_owner_dedupe` ON `notification_deliveries` (`owner_id`,`dedupe_key`,`channel`);--> statement-breakpoint
CREATE TABLE `notification_preferences` (
	`id` text PRIMARY KEY NOT NULL,
	`owner_id` text NOT NULL,
	`event_type` text NOT NULL,
	`in_app` integer DEFAULT true NOT NULL,
	`push` integer DEFAULT false NOT NULL,
	`email` integer DEFAULT false NOT NULL,
	`webhook` integer DEFAULT false NOT NULL,
	`updated_at` integer NOT NULL,
	FOREIGN KEY (`owner_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `idx_notif_prefs_owner_event` ON `notification_preferences` (`owner_id`,`event_type`);--> statement-breakpoint
CREATE TABLE `webhooks` (
	`id` text PRIMARY KEY NOT NULL,
	`owner_id` text NOT NULL,
	`name` text NOT NULL,
	`preset` text DEFAULT 'generic' NOT NULL,
	`url` text NOT NULL,
	`secret_enc` text,
	`allow_private_network` integer DEFAULT false NOT NULL,
	`enabled` integer DEFAULT false NOT NULL,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	FOREIGN KEY (`owner_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `idx_webhooks_owner` ON `webhooks` (`owner_id`);--> statement-breakpoint
ALTER TABLE `push_subscriptions` ADD `device_name` text DEFAULT 'This browser' NOT NULL;--> statement-breakpoint
ALTER TABLE `push_subscriptions` ADD `last_used_at` integer;--> statement-breakpoint
ALTER TABLE `user_settings` ADD `push_hide_details` integer DEFAULT true NOT NULL;--> statement-breakpoint
ALTER TABLE `user_settings` ADD `quiet_hours_enabled` integer DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE `user_settings` ADD `quiet_hours_start` text DEFAULT '22:00' NOT NULL;--> statement-breakpoint
ALTER TABLE `user_settings` ADD `quiet_hours_end` text DEFAULT '08:00' NOT NULL;--> statement-breakpoint
ALTER TABLE `user_settings` ADD `daily_digest_enabled` integer DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE `user_settings` ADD `daily_digest_hour` integer DEFAULT 8 NOT NULL;--> statement-breakpoint
ALTER TABLE `user_settings` ADD `mcp_enabled` integer DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE `user_settings` ADD `calendar_feed_token_hash` text;--> statement-breakpoint
ALTER TABLE `user_settings` ADD `calendar_feed_hide_amounts` integer DEFAULT true NOT NULL;--> statement-breakpoint
ALTER TABLE `user_settings` ADD `last_backup_error` text;--> statement-breakpoint
ALTER TABLE `user_settings` ADD `last_backup_failed_at` integer;