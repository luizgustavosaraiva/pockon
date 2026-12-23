CREATE TABLE "platform_event" (
	"id" text PRIMARY KEY NOT NULL,
	"seq" bigserial NOT NULL,
	"link_id" text NOT NULL,
	"device_id" text NOT NULL,
	"message_id" text NOT NULL,
	"key" text,
	"data" text NOT NULL,
	"expires_at" timestamp with time zone NOT NULL
);
--> statement-breakpoint
CREATE TABLE "platform_link" (
	"id" text PRIMARY KEY NOT NULL,
	"user_id" text NOT NULL,
	"plugin_id" text NOT NULL,
	"name" text NOT NULL,
	"server" text NOT NULL,
	"path" text NOT NULL,
	"client_id" text NOT NULL,
	"tokens" text NOT NULL,
	"secret" text NOT NULL,
	"lost" boolean DEFAULT false NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "platform_event" ADD CONSTRAINT "platform_event_link_id_platform_link_id_fk" FOREIGN KEY ("link_id") REFERENCES "public"."platform_link"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "platform_event" ADD CONSTRAINT "platform_event_device_id_device_id_fk" FOREIGN KEY ("device_id") REFERENCES "public"."device"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "platform_link" ADD CONSTRAINT "platform_link_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "platform_event_one" ON "platform_event" USING btree ("link_id","device_id","message_id");--> statement-breakpoint
CREATE INDEX "platform_event_next" ON "platform_event" USING btree ("device_id","seq");--> statement-breakpoint
CREATE UNIQUE INDEX "platform_link_one" ON "platform_link" USING btree ("user_id","plugin_id");