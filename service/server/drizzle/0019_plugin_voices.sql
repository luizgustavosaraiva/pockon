CREATE TABLE "plugin_voice" (
	"user_id" text NOT NULL,
	"plugin_id" text NOT NULL,
	"speaker" text NOT NULL,
	"provider" text NOT NULL,
	"voice" text NOT NULL,
	CONSTRAINT "plugin_voice_user_id_plugin_id_speaker_pk" PRIMARY KEY("user_id","plugin_id","speaker")
);
--> statement-breakpoint
ALTER TABLE "plugin_voice" ADD CONSTRAINT "plugin_voice_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;