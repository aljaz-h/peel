CREATE TABLE `debt_payments` (
	`id` text PRIMARY KEY NOT NULL,
	`owner_id` text NOT NULL,
	`debt_id` text NOT NULL,
	`amount_cents` integer NOT NULL,
	`date` text NOT NULL,
	`linked_transaction_id` text,
	`note` text,
	`created_at` integer NOT NULL,
	FOREIGN KEY (`owner_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`debt_id`) REFERENCES `debts`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`linked_transaction_id`) REFERENCES `transactions`(`id`) ON UPDATE no action ON DELETE set null,
	CONSTRAINT "chk_debt_payments_pos" CHECK("debt_payments"."amount_cents" > 0)
);
--> statement-breakpoint
CREATE INDEX `idx_debt_payments_owner_debt` ON `debt_payments` (`owner_id`,`debt_id`);--> statement-breakpoint
CREATE TABLE `debts` (
	`id` text PRIMARY KEY NOT NULL,
	`owner_id` text NOT NULL,
	`direction` text NOT NULL,
	`person_name` text NOT NULL,
	`amount_cents` integer NOT NULL,
	`paid_cents` integer DEFAULT 0 NOT NULL,
	`due_date` text,
	`linked_recurring_rule_id` text,
	`note` text,
	`settled_at` integer,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	FOREIGN KEY (`owner_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`linked_recurring_rule_id`) REFERENCES `recurring_rules`(`id`) ON UPDATE no action ON DELETE set null,
	CONSTRAINT "chk_debts_amount_pos" CHECK("debts"."amount_cents" > 0),
	CONSTRAINT "chk_debts_paid_bounds" CHECK("debts"."paid_cents" >= 0 AND "debts"."paid_cents" <= "debts"."amount_cents")
);
--> statement-breakpoint
CREATE INDEX `idx_debts_owner_dir` ON `debts` (`owner_id`,`direction`,`settled_at`);--> statement-breakpoint
CREATE INDEX `idx_debts_owner_due` ON `debts` (`owner_id`,`due_date`);--> statement-breakpoint
CREATE TABLE `transaction_receipts` (
	`id` text PRIMARY KEY NOT NULL,
	`owner_id` text NOT NULL,
	`transaction_id` text NOT NULL,
	`file_name` text NOT NULL,
	`mime_type` text NOT NULL,
	`size_bytes` integer NOT NULL,
	`width` integer NOT NULL,
	`height` integer NOT NULL,
	`created_at` integer NOT NULL,
	FOREIGN KEY (`owner_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`transaction_id`) REFERENCES `transactions`(`id`) ON UPDATE no action ON DELETE cascade,
	CONSTRAINT "chk_tx_receipts_size" CHECK("transaction_receipts"."size_bytes" > 0)
);
--> statement-breakpoint
CREATE INDEX `idx_tx_receipts_owner_tx` ON `transaction_receipts` (`owner_id`,`transaction_id`);--> statement-breakpoint
CREATE TABLE `transaction_splits` (
	`id` text PRIMARY KEY NOT NULL,
	`owner_id` text NOT NULL,
	`transaction_id` text NOT NULL,
	`category_id` text,
	`amount_cents` integer NOT NULL,
	`note` text,
	`sort_order` integer DEFAULT 0 NOT NULL,
	`created_at` integer NOT NULL,
	FOREIGN KEY (`owner_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`transaction_id`) REFERENCES `transactions`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`category_id`) REFERENCES `categories`(`id`) ON UPDATE no action ON DELETE set null,
	CONSTRAINT "chk_tx_splits_pos" CHECK("transaction_splits"."amount_cents" > 0)
);
--> statement-breakpoint
CREATE INDEX `idx_tx_splits_owner_tx` ON `transaction_splits` (`owner_id`,`transaction_id`);--> statement-breakpoint
CREATE INDEX `idx_tx_splits_owner_cat` ON `transaction_splits` (`owner_id`,`category_id`);