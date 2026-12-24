CREATE TABLE "plugin_setting" (
	"user_id" text NOT NULL,
	"plugin_id" text NOT NULL,
	"server" text NOT NULL,
	CONSTRAINT "plugin_setting_user_id_plugin_id_pk" PRIMARY KEY("user_id","plugin_id")
);
--> statement-breakpoint
ALTER TABLE "plugin_setting" ADD CONSTRAINT "plugin_setting_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;