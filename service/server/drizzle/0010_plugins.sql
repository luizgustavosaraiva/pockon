CREATE TABLE "plugin_job" (
	"device_id" text NOT NULL,
	"plugin_id" text NOT NULL,
	"id" text NOT NULL,
	"what" text NOT NULL,
	"package_id" text,
	"about" jsonb,
	"name" text NOT NULL,
	"state" text DEFAULT 'asked' NOT NULL,
	"why" text,
	"at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "plugin_job_device_id_plugin_id_pk" PRIMARY KEY("device_id","plugin_id")
);
--> statement-breakpoint
CREATE TABLE "plugin_package" (
	"id" text PRIMARY KEY NOT NULL,
	"user_id" text NOT NULL,
	"plugin_id" text NOT NULL,
	"chip" integer NOT NULL,
	"about" jsonb NOT NULL,
	"file" "bytea" NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "device" ADD COLUMN "plugins" jsonb;--> statement-breakpoint
ALTER TABLE "plugin_job" ADD CONSTRAINT "plugin_job_device_id_device_id_fk" FOREIGN KEY ("device_id") REFERENCES "public"."device"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "plugin_package" ADD CONSTRAINT "plugin_package_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "plugin_package_one" ON "plugin_package" USING btree ("user_id","plugin_id","chip");