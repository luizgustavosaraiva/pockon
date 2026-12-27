DROP INDEX "platform_link_one";--> statement-breakpoint
ALTER TABLE "platform_link" ADD COLUMN "device_id" text;--> statement-breakpoint
ALTER TABLE "platform_link" ADD CONSTRAINT "platform_link_device_id_device_id_fk" FOREIGN KEY ("device_id") REFERENCES "public"."device"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "platform_link_gadget" ON "platform_link" USING btree ("device_id","plugin_id");--> statement-breakpoint
CREATE UNIQUE INDEX "platform_link_one" ON "platform_link" USING btree ("user_id","plugin_id") WHERE "platform_link"."device_id" is null;