ALTER TABLE "device" ADD COLUMN "find_id" text;--> statement-breakpoint
ALTER TABLE "device" ADD COLUMN "find_by" text;--> statement-breakpoint
ALTER TABLE "device" ADD COLUMN "find_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "device" ADD COLUMN "find_ended_how" text;--> statement-breakpoint
ALTER TABLE "device" ADD COLUMN "find_ended_at" timestamp with time zone;