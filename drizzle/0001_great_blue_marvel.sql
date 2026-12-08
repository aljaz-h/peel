CREATE TABLE `goal_contributions` (
	`id` text PRIMARY KEY NOT NULL,
	`owner_id` text NOT NULL,
	`goal_id` text NOT NULL,
	`amount_cents` integer NOT NULL,
	`linked_transaction_id` text,
	`date` text NOT NULL,
	`note` text,
	`created_at` integer NOT NULL,
	FOREIGN KEY (`owner_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`goal_id`) REFERENCES `goals`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`linked_transaction_id`) REFERENCES `transactions`(`id`) ON UPDATE no action ON DELETE set null,
	CONSTRAINT "chk_goal_contrib_nonzero" CHECK(amount_cents != 0)
);
--> statement-breakpoint
CREATE INDEX `idx_goal_contrib_owner_goal_date` ON `goal_contributions` (`owner_id`,`goal_id`,`date`);--> statement-breakpoint
CREATE TABLE `goals` (
	`id` text PRIMARY KEY NOT NULL,
	`owner_id` text NOT NULL,
	`name` text NOT NULL,
	`account_id` text NOT NULL,
	`target_cents` integer NOT NULL,
	`saved_cents` integer DEFAULT 0 NOT NULL,
	`monthly_contribution_cents` integer DEFAULT 0 NOT NULL,
	`contribution_day` integer,
	`target_date` text,
	`sort_order` integer DEFAULT 0 NOT NULL,
	`completed_at` integer,
	`deleted_at` integer,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	FOREIGN KEY (`owner_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`account_id`) REFERENCES `accounts`(`id`) ON UPDATE no action ON DELETE restrict,
	CONSTRAINT "chk_goals_target_positive" CHECK(target_cents > 0),
	CONSTRAINT "chk_goals_saved_nonnegative" CHECK(saved_cents >= 0)
);
--> statement-breakpoint
CREATE INDEX `idx_goals_owner_sort` ON `goals` (`owner_id`,`deleted_at`,`sort_order`);--> statement-breakpoint
CREATE TABLE `notification_log` (
	`id` text PRIMARY KEY NOT NULL,
	`owner_id` text NOT NULL,
	`dedupe_key` text NOT NULL,
	`channel` text NOT NULL,
	`sent_at` integer NOT NULL,
	FOREIGN KEY (`owner_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `idx_notif_log_unique` ON `notification_log` (`owner_id`,`dedupe_key`,`channel`);--> statement-breakpoint
CREATE TABLE `push_subscriptions` (
	`id` text PRIMARY KEY NOT NULL,
	`owner_id` text NOT NULL,
	`endpoint` text NOT NULL,
	`p256dh` text NOT NULL,
	`auth` text NOT NULL,
	`user_agent` text,
	`created_at` integer NOT NULL,
	FOREIGN KEY (`owner_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `push_subscriptions_endpoint_unique` ON `push_subscriptions` (`endpoint`);--> statement-breakpoint
CREATE TABLE `recurring_occurrence_overrides` (
	`id` text PRIMARY KEY NOT NULL,
	`owner_id` text NOT NULL,
	`recurring_rule_id` text NOT NULL,
	`original_due_date` text NOT NULL,
	`action` text NOT NULL,
	`rescheduled_date` text,
	`note` text,
	`created_at` integer NOT NULL,
	FOREIGN KEY (`owner_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`recurring_rule_id`) REFERENCES `recurring_rules`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `idx_recurring_override_unique` ON `recurring_occurrence_overrides` (`owner_id`,`recurring_rule_id`,`original_due_date`);--> statement-breakpoint
CREATE TABLE `recurring_price_history` (
	`id` text PRIMARY KEY NOT NULL,
	`owner_id` text NOT NULL,
	`recurring_rule_id` text NOT NULL,
	`old_amount_cents` integer NOT NULL,
	`new_amount_cents` integer NOT NULL,
	`effective_date` text NOT NULL,
	`acknowledged_at` integer,
	`created_at` integer NOT NULL,
	FOREIGN KEY (`owner_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`recurring_rule_id`) REFERENCES `recurring_rules`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `idx_price_history_owner_rule` ON `recurring_price_history` (`owner_id`,`recurring_rule_id`,`effective_date`);--> statement-breakpoint
CREATE TABLE `recurring_rules` (
	`id` text PRIMARY KEY NOT NULL,
	`owner_id` text NOT NULL,
	`name` text NOT NULL,
	`kind` text NOT NULL,
	`is_main_payday` integer DEFAULT false NOT NULL,
	`amount_cents` integer NOT NULL,
	`frequency` text DEFAULT 'monthly' NOT NULL,
	`anchor_date` text NOT NULL,
	`end_date` text,
	`category_id` text,
	`account_id` text NOT NULL,
	`status` text DEFAULT 'active' NOT NULL,
	`trial_ends_on` text,
	`cancel_by_date` text,
	`remind_days_before` integer,
	`auto_post` integer DEFAULT false NOT NULL,
	`notes` text,
	`deleted_at` integer,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	FOREIGN KEY (`owner_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`category_id`) REFERENCES `categories`(`id`) ON UPDATE no action ON DELETE set null,
	FOREIGN KEY (`account_id`) REFERENCES `accounts`(`id`) ON UPDATE no action ON DELETE restrict,
	CONSTRAINT "chk_recurring_amount_positive" CHECK(amount_cents > 0)
);
--> statement-breakpoint
CREATE INDEX `idx_recurring_owner_status` ON `recurring_rules` (`owner_id`,`deleted_at`,`status`);--> statement-breakpoint
ALTER TABLE `transactions` ADD `recurring_rule_id` text REFERENCES recurring_rules(id);--> statement-breakpoint
ALTER TABLE `transactions` ADD `recurring_due_date` text;--> statement-breakpoint
CREATE UNIQUE INDEX `idx_tx_owner_recurring_occ` ON `transactions` (`owner_id`,`recurring_rule_id`,`recurring_due_date`) WHERE "transactions"."deleted_at" IS NULL AND "transactions"."recurring_rule_id" IS NOT NULL;--> statement-breakpoint
ALTER TABLE `user_settings` ADD `remind_before_days` integer DEFAULT 2 NOT NULL;--> statement-breakpoint
ALTER TABLE `user_settings` ADD `notify_bill_reminders` integer DEFAULT true NOT NULL;--> statement-breakpoint
ALTER TABLE `user_settings` ADD `notify_price_changes` integer DEFAULT true NOT NULL;--> statement-breakpoint
ALTER TABLE `user_settings` ADD `notify_email_enabled` integer DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE `user_settings` ADD `notify_email_backup` integer DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE `user_settings` ADD `notify_weekly_summary` integer DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE `user_settings` ADD `smtp_host` text;--> statement-breakpoint
ALTER TABLE `user_settings` ADD `smtp_port` integer;--> statement-breakpoint
ALTER TABLE `user_settings` ADD `smtp_user` text;--> statement-breakpoint
ALTER TABLE `user_settings` ADD `smtp_pass_enc` text;--> statement-breakpoint
ALTER TABLE `user_settings` ADD `smtp_from` text;--> statement-breakpoint
ALTER TABLE `user_settings` ADD `smtp_to` text;--> statement-breakpoint
ALTER TABLE `user_settings` ADD `smtp_secure` integer DEFAULT true NOT NULL;--> statement-breakpoint
ALTER TABLE `user_settings` ADD `vapid_public_key` text;--> statement-breakpoint
ALTER TABLE `user_settings` ADD `vapid_private_key_enc` text;--> statement-breakpoint
ALTER TABLE `user_settings` ADD `auto_backup_enabled` integer DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE `user_settings` ADD `auto_backup_retention` integer DEFAULT 14 NOT NULL;