-- Hearing and speaking are two accounts now, each with its own key: the one that did both becomes one of each.
INSERT INTO "voice_key" ("user_id", "kind", "provider", "key_encrypted", "hint", "base_url", "account", "updated_at")
SELECT "user_id", 'hear', "provider", "key_encrypted", "hint", "base_url", "account", "updated_at" FROM "voice_key" WHERE "kind" = 'voice' ON CONFLICT DO NOTHING;--> statement-breakpoint
UPDATE "voice_key" SET "kind" = 'speak' WHERE "kind" = 'voice' AND "provider" <> 'groq';--> statement-breakpoint
DELETE FROM "voice_key" WHERE "kind" = 'voice';
