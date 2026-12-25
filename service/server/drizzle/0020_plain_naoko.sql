CREATE TABLE "recorder" (
	"user_id" text PRIMARY KEY NOT NULL,
	"keep" text DEFAULT 'ask' NOT NULL
);
--> statement-breakpoint
CREATE TABLE "recording" (
	"id" text PRIMARY KEY NOT NULL,
	"user_id" text NOT NULL,
	"device_id" text,
	"gadget" text NOT NULL,
	"language" text NOT NULL,
	"state" text DEFAULT 'live' NOT NULL,
	"why" text,
	"ms" integer DEFAULT 0 NOT NULL,
	"title" text DEFAULT '' NOT NULL,
	"summary" text DEFAULT '' NOT NULL,
	"decisions" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"tasks" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"audio" text DEFAULT 'asked' NOT NULL,
	"audio_ends_at" timestamp with time zone,
	"tries" integer DEFAULT 0 NOT NULL,
	"next_at" timestamp with time zone DEFAULT now() NOT NULL,
	"heard_at" timestamp with time zone DEFAULT now() NOT NULL,
	"ended_at" timestamp with time zone,
	"seen_at" timestamp with time zone,
	"started_at" timestamp with time zone NOT NULL
);
--> statement-breakpoint
CREATE TABLE "recording_part" (
	"recording_id" text NOT NULL,
	"seq" integer NOT NULL,
	"at" integer NOT NULL,
	"ms" integer NOT NULL,
	"audio" "bytea",
	"words" text,
	CONSTRAINT "recording_part_recording_id_seq_pk" PRIMARY KEY("recording_id","seq")
);
--> statement-breakpoint
ALTER TABLE "message" ADD COLUMN "recording_id" text;--> statement-breakpoint
ALTER TABLE "recorder" ADD CONSTRAINT "recorder_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "recording" ADD CONSTRAINT "recording_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "recording" ADD CONSTRAINT "recording_device_id_device_id_fk" FOREIGN KEY ("device_id") REFERENCES "public"."device"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "recording_part" ADD CONSTRAINT "recording_part_recording_id_recording_id_fk" FOREIGN KEY ("recording_id") REFERENCES "public"."recording"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "recording_user" ON "recording" USING btree ("user_id","started_at");--> statement-breakpoint
CREATE INDEX "recording_device" ON "recording" USING btree ("device_id");--> statement-breakpoint
ALTER TABLE "message" ADD CONSTRAINT "message_recording_id_recording_id_fk" FOREIGN KEY ("recording_id") REFERENCES "public"."recording"("id") ON DELETE set null ON UPDATE no action;