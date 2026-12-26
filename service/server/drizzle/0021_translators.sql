CREATE TABLE "platform_translator" (
	"link_id" text PRIMARY KEY NOT NULL,
	"version" text NOT NULL,
	"signed" boolean NOT NULL,
	"code" text NOT NULL,
	"kept" jsonb
);
--> statement-breakpoint
ALTER TABLE "platform_translator" ADD CONSTRAINT "platform_translator_link_id_platform_link_id_fk" FOREIGN KEY ("link_id") REFERENCES "public"."platform_link"("id") ON DELETE cascade ON UPDATE no action;