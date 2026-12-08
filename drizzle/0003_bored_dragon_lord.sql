CREATE TABLE `favorites` (
	`id` text PRIMARY KEY NOT NULL,
	`owner_id` text NOT NULL,
	`name` text NOT NULL,
	`type` text DEFAULT 'expense' NOT NULL,
	`amount_cents` integer NOT NULL,
	`category_id` text,
	`account_id` text NOT NULL,
	`notes` text,
	`sort_order` integer DEFAULT 0 NOT NULL,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	FOREIGN KEY (`owner_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`category_id`) REFERENCES `categories`(`id`) ON UPDATE no action ON DELETE set null,
	FOREIGN KEY (`account_id`) REFERENCES `accounts`(`id`) ON UPDATE no action ON DELETE restrict,
	CONSTRAINT "chk_favorites_amount_positive" CHECK(amount_cents > 0)
);
--> statement-breakpoint
CREATE INDEX `idx_favorites_owner_sort` ON `favorites` (`owner_id`,`sort_order`);--> statement-breakpoint
PRAGMA foreign_keys=OFF;--> statement-breakpoint
CREATE TABLE `__new_transactions` (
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
	`recurring_rule_id` text,
	`recurring_due_date` text,
	`import_hash` text,
	`notes` text,
	`deleted_at` integer,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	FOREIGN KEY (`owner_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`category_id`) REFERENCES `categories`(`id`) ON UPDATE no action ON DELETE set null,
	FOREIGN KEY (`account_id`) REFERENCES `accounts`(`id`) ON UPDATE no action ON DELETE restrict,
	FOREIGN KEY (`recurring_rule_id`) REFERENCES `recurring_rules`(`id`) ON UPDATE no action ON DELETE set null,
	CONSTRAINT "chk_transactions_amount_sign" CHECK((type = 'expense' AND signed_amount_cents < 0) OR (type = 'income' AND signed_amount_cents > 0) OR (type = 'transfer' AND signed_amount_cents != 0) OR (type = 'adjustment' AND signed_amount_cents != 0))
);
--> statement-breakpoint
INSERT INTO `__new_transactions`("id", "owner_id", "client_id", "type", "signed_amount_cents", "transfer_group_id", "date", "description", "category_id", "account_id", "recurring_rule_id", "recurring_due_date", "import_hash", "notes", "deleted_at", "created_at", "updated_at") SELECT "id", "owner_id", "client_id", "type", "signed_amount_cents", "transfer_group_id", "date", "description", "category_id", "account_id", "recurring_rule_id", "recurring_due_date", "import_hash", "notes", "deleted_at", "created_at", "updated_at" FROM `transactions`;--> statement-breakpoint
DROP TRIGGER IF EXISTS `trg_tx_fts_insert`;--> statement-breakpoint
DROP TRIGGER IF EXISTS `trg_tx_fts_update`;--> statement-breakpoint
DROP TRIGGER IF EXISTS `trg_tx_fts_delete`;--> statement-breakpoint
DROP TABLE `transactions`;--> statement-breakpoint
ALTER TABLE `__new_transactions` RENAME TO `transactions`;--> statement-breakpoint
PRAGMA foreign_keys=ON;--> statement-breakpoint
CREATE INDEX `idx_tx_owner_date_id` ON `transactions` (`owner_id`,`deleted_at`,`date`,`id`);--> statement-breakpoint
CREATE INDEX `idx_tx_owner_account_balance` ON `transactions` (`owner_id`,`deleted_at`,`account_id`,`signed_amount_cents`);--> statement-breakpoint
CREATE INDEX `idx_tx_owner_category_date` ON `transactions` (`owner_id`,`deleted_at`,`category_id`,`date`);--> statement-breakpoint
CREATE INDEX `idx_tx_owner_desc_cat` ON `transactions` (`owner_id`,`deleted_at`,lower(`description`),`date`);--> statement-breakpoint
CREATE UNIQUE INDEX `idx_tx_owner_client_id` ON `transactions` (`owner_id`,`client_id`) WHERE "transactions"."client_id" IS NOT NULL;--> statement-breakpoint
CREATE UNIQUE INDEX `idx_tx_owner_recurring_occ` ON `transactions` (`owner_id`,`recurring_rule_id`,`recurring_due_date`) WHERE "transactions"."deleted_at" IS NULL AND "transactions"."recurring_rule_id" IS NOT NULL;--> statement-breakpoint
CREATE INDEX `idx_tx_owner_import_hash` ON `transactions` (`owner_id`,`import_hash`) WHERE "transactions"."import_hash" IS NOT NULL;