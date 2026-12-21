ALTER TABLE "api_token" ADD COLUMN "scopes" text[] DEFAULT '{"notify","ask"}' NOT NULL;--> statement-breakpoint
ALTER TABLE "message" ADD COLUMN "key_id" text;