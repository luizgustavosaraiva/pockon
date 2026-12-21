ALTER TABLE "device" ADD COLUMN "model" text;--> statement-breakpoint
ALTER TABLE "device" ADD COLUMN "update_to" text;--> statement-breakpoint
ALTER TABLE "device" ADD COLUMN "update_state" text;--> statement-breakpoint
ALTER TABLE "device" ADD COLUMN "update_why" text;--> statement-breakpoint
ALTER TABLE "device" ADD COLUMN "update_at" timestamp with time zone;