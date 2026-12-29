ALTER TABLE "device" ADD COLUMN "picks" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "message" ADD COLUMN "question" jsonb;--> statement-breakpoint
ALTER TABLE "message" ADD COLUMN "reply" jsonb;