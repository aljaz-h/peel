CREATE TABLE `accounts` (
	`id` text PRIMARY KEY NOT NULL,
	`owner_id` text NOT NULL,
	`name` text NOT NULL,
	`type` text DEFAULT 'checking' NOT NULL,
	`starting_balance_cents` integer DEFAULT 0 NOT NULL,
	`is_spendable` integer DEFAULT true NOT NULL,
	`sort_order` integer DEFAULT 0 NOT NULL,
	`archived_at` integer,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	FOREIGN KEY (`owner_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `idx_accounts_owner_sort` ON `accounts` (`owner_id`,`sort_order`);--> statement-breakpoint
CREATE TABLE `categories` (
	`id` text PRIMARY KEY NOT NULL,
	`owner_id` text NOT NULL,
	`name` text NOT NULL,
	`kind` text DEFAULT 'expense' NOT NULL,
	`icon` text,
	`sort_order` integer DEFAULT 0 NOT NULL,
	`archived_at` integer,
	`created_at` integer NOT NULL,
	FOREIGN KEY (`owner_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `idx_categories_owner_kind_sort` ON `categories` (`owner_id`,`kind`,`sort_order`);--> statement-breakpoint
CREATE TABLE `login_attempts` (
	`id` text PRIMARY KEY NOT NULL,
	`key` text NOT NULL,
	`attempted_at` integer NOT NULL,
	`succeeded` integer DEFAULT false NOT NULL
);
--> statement-breakpoint
CREATE INDEX `idx_login_attempts_key_time` ON `login_attempts` (`key`,`attempted_at`);--> statement-breakpoint
CREATE TABLE `sessions` (
	`id` text PRIMARY KEY NOT NULL,
	`user_id` text NOT NULL,
	`expires_at` integer NOT NULL,
	`persistent` integer DEFAULT false NOT NULL,
	`created_at` integer NOT NULL,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `idx_sessions_user_id` ON `sessions` (`user_id`);--> statement-breakpoint
CREATE TABLE `transactions` (
	`id` text PRIMARY KEY NOT NULL,
	`owner_id` text NOT NULL,
	`client_id` text,
	`type` text NOT NULL,
	`signed_amount_cents` integer NOT NULL,
	`transfer_group_id` text,
	`date` text NOT NULL,
	`description` text NOT NULL,
	`category_id` text,
	`account_id` text NOT NULL,
	`import_hash` text,
	`notes` text,
	`deleted_at` integer,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	FOREIGN KEY (`owner_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`category_id`) REFERENCES `categories`(`id`) ON UPDATE no action ON DELETE set null,
	FOREIGN KEY (`account_id`) REFERENCES `accounts`(`id`) ON UPDATE no action ON DELETE restrict,
	CONSTRAINT "chk_transactions_amount_sign" CHECK((type = 'expense' AND signed_amount_cents < 0) OR (type = 'income' AND signed_amount_cents > 0) OR (type = 'transfer' AND signed_amount_cents != 0))
);
--> statement-breakpoint
CREATE INDEX `idx_tx_owner_date_id` ON `transactions` (`owner_id`,`deleted_at`,`date`,`id`);--> statement-breakpoint
CREATE INDEX `idx_tx_owner_account_balance` ON `transactions` (`owner_id`,`deleted_at`,`account_id`,`signed_amount_cents`);--> statement-breakpoint
CREATE INDEX `idx_tx_owner_category_date` ON `transactions` (`owner_id`,`deleted_at`,`category_id`,`date`);--> statement-breakpoint
CREATE UNIQUE INDEX `idx_tx_owner_client_id` ON `transactions` (`owner_id`,`client_id`) WHERE "transactions"."client_id" IS NOT NULL;--> statement-breakpoint
CREATE INDEX `idx_tx_owner_import_hash` ON `transactions` (`owner_id`,`import_hash`) WHERE "transactions"."import_hash" IS NOT NULL;--> statement-breakpoint
CREATE TABLE `user_settings` (
	`owner_id` text PRIMARY KEY NOT NULL,
	`currency_code` text DEFAULT 'EUR' NOT NULL,
	`locale` text DEFAULT 'en-IE' NOT NULL,
	`timezone` text DEFAULT 'UTC' NOT NULL,
	`theme` text DEFAULT 'dark' NOT NULL,
	`blur_amounts` integer DEFAULT false NOT NULL,
	`updated_at` integer NOT NULL,
	FOREIGN KEY (`owner_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE TABLE `users` (
	`id` text PRIMARY KEY NOT NULL,
	`username` text NOT NULL,
	`password_hash` text NOT NULL,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `users_username_unique` ON `users` (`username`);