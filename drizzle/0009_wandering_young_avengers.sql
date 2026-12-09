ALTER TABLE `user_settings` ADD `theme_preset` text DEFAULT 'peel' NOT NULL;--> statement-breakpoint
ALTER TABLE `user_settings` ADD `accent_color` text DEFAULT 'lime' NOT NULL;--> statement-breakpoint
ALTER TABLE `user_settings` ADD `layout_width` text DEFAULT 'narrow' NOT NULL;--> statement-breakpoint
ALTER TABLE `user_settings` ADD `home_layout_desktop` text;--> statement-breakpoint
ALTER TABLE `user_settings` ADD `home_layout_mobile` text;