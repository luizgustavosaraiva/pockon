-- Every key there was becomes a voice account; the one that answered is also a model account, so nobody types it again.
ALTER TABLE "voice_key" ADD COLUMN "kind" text DEFAULT 'voice' NOT NULL;--> statement-breakpoint
ALTER TABLE "voice_key" ALTER COLUMN "kind" DROP DEFAULT;--> statement-breakpoint
ALTER TABLE "voice_key" DROP CONSTRAINT "voice_key_user_id_provider_pk";--> statement-breakpoint
ALTER TABLE "voice_key" ADD CONSTRAINT "voice_key_user_id_kind_provider_pk" PRIMARY KEY("user_id","kind","provider");--> statement-breakpoint
INSERT INTO "voice_key" ("user_id", "kind", "provider", "key_encrypted", "hint", "base_url", "updated_at")
SELECT k."user_id", 'model', k."provider", k."key_encrypted", k."hint", k."base_url", k."updated_at"
FROM "voice_key" k JOIN "voice_settings" s ON s."user_id" = k."user_id" AND s."think"->>'provider' = k."provider";
