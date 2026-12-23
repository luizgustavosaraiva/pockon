CREATE TABLE "brain" (
	"user_id" text PRIMARY KEY NOT NULL,
	"instructions" text DEFAULT '' NOT NULL,
	"time_zone" text,
	"remembers" boolean DEFAULT true NOT NULL,
	"learns" boolean DEFAULT true NOT NULL,
	"proactive" boolean DEFAULT true NOT NULL,
	"picks_model" boolean DEFAULT true NOT NULL,
	"sounds_per_day" integer DEFAULT 3 NOT NULL,
	"quiet_from" integer DEFAULT 22 NOT NULL,
	"quiet_to" integer DEFAULT 8 NOT NULL,
	"day" boolean DEFAULT false NOT NULL,
	"day_hour" integer DEFAULT 9 NOT NULL,
	"last_day" text,
	"last_tidy" text,
	"summary" text DEFAULT '' NOT NULL,
	"summary_to" bigint DEFAULT 0 NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "brain_job" (
	"id" bigint PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "brain_job_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 9223372036854775807 START WITH 1 CACHE 1),
	"user_id" text NOT NULL,
	"what" text NOT NULL,
	"turn_id" bigint,
	"tries" integer DEFAULT 0 NOT NULL,
	"run_at" timestamp with time zone DEFAULT now() NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"done_at" timestamp with time zone
);
--> statement-breakpoint
CREATE TABLE "brain_turn" (
	"id" bigint PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "brain_turn_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 9223372036854775807 START WITH 1 CACHE 1),
	"user_id" text NOT NULL,
	"device_id" text,
	"talk" text NOT NULL,
	"from" text NOT NULL,
	"text" text NOT NULL,
	"via" text NOT NULL,
	"tools" jsonb,
	"outside" boolean DEFAULT false NOT NULL,
	"model" text,
	"ms" integer,
	"good" boolean,
	"corrected" boolean DEFAULT false NOT NULL,
	"at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "memory" (
	"id" bigint PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "memory_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 9223372036854775807 START WITH 1 CACHE 1),
	"user_id" text NOT NULL,
	"kind" text NOT NULL,
	"subject" text NOT NULL,
	"text" text NOT NULL,
	"words" text NOT NULL,
	"index" "tsvector" GENERATED ALWAYS AS (to_tsvector('simple', "memory"."words")) STORED,
	"quote" text,
	"by" text NOT NULL,
	"trusted" boolean NOT NULL,
	"confirmed" boolean DEFAULT false NOT NULL,
	"pinned" boolean DEFAULT false NOT NULL,
	"state" text DEFAULT 'active' NOT NULL,
	"replaced_by" bigint,
	"disputes" bigint,
	"offer" text,
	"relevance" real DEFAULT 0.7 NOT NULL,
	"times" integer DEFAULT 1 NOT NULL,
	"uses" integer DEFAULT 0 NOT NULL,
	"used_at" timestamp with time zone,
	"turn_id" bigint,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "memory_use" (
	"memory_id" bigint NOT NULL,
	"turn_id" bigint NOT NULL,
	CONSTRAINT "memory_use_memory_id_turn_id_pk" PRIMARY KEY("memory_id","turn_id")
);
--> statement-breakpoint
CREATE TABLE "reminder" (
	"id" bigint PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "reminder_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 9223372036854775807 START WITH 1 CACHE 1),
	"user_id" text NOT NULL,
	"device_id" text,
	"text" text NOT NULL,
	"act" boolean DEFAULT false NOT NULL,
	"own" boolean DEFAULT false NOT NULL,
	"repeat" text DEFAULT 'never' NOT NULL,
	"starts_at" timestamp with time zone NOT NULL,
	"next_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "skill" (
	"id" text PRIMARY KEY NOT NULL,
	"user_id" text NOT NULL,
	"name" text NOT NULL,
	"description" text NOT NULL,
	"body" text NOT NULL,
	"before" jsonb,
	"learned" boolean NOT NULL,
	"locked" boolean DEFAULT false NOT NULL,
	"state" text DEFAULT 'active' NOT NULL,
	"uses" integer DEFAULT 0 NOT NULL,
	"used_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "work" (
	"id" bigint PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "work_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 9223372036854775807 START WITH 1 CACHE 1),
	"user_id" text NOT NULL,
	"device_id" text,
	"title" text NOT NULL,
	"request" text NOT NULL,
	"own" boolean DEFAULT false NOT NULL,
	"state" text DEFAULT 'waiting' NOT NULL,
	"doing" text DEFAULT '' NOT NULL,
	"tools" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"result" text,
	"why" text,
	"tries" integer DEFAULT 0 NOT NULL,
	"beat_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"ended_at" timestamp with time zone
);
--> statement-breakpoint
ALTER TABLE "message" ADD COLUMN "quiet" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "voice_key" ADD COLUMN "account" text;--> statement-breakpoint
ALTER TABLE "voice_settings" ADD COLUMN "small" jsonb;--> statement-breakpoint
ALTER TABLE "voice_settings" ADD COLUMN "work" jsonb;--> statement-breakpoint
ALTER TABLE "voice_settings" ADD COLUMN "decide" jsonb;--> statement-breakpoint
ALTER TABLE "voice_settings" ADD COLUMN "search" jsonb;--> statement-breakpoint
ALTER TABLE "brain" ADD CONSTRAINT "brain_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "brain_job" ADD CONSTRAINT "brain_job_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "brain_turn" ADD CONSTRAINT "brain_turn_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "brain_turn" ADD CONSTRAINT "brain_turn_device_id_device_id_fk" FOREIGN KEY ("device_id") REFERENCES "public"."device"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "memory" ADD CONSTRAINT "memory_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "memory_use" ADD CONSTRAINT "memory_use_memory_id_memory_id_fk" FOREIGN KEY ("memory_id") REFERENCES "public"."memory"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "memory_use" ADD CONSTRAINT "memory_use_turn_id_brain_turn_id_fk" FOREIGN KEY ("turn_id") REFERENCES "public"."brain_turn"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "reminder" ADD CONSTRAINT "reminder_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "reminder" ADD CONSTRAINT "reminder_device_id_device_id_fk" FOREIGN KEY ("device_id") REFERENCES "public"."device"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "skill" ADD CONSTRAINT "skill_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "work" ADD CONSTRAINT "work_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "work" ADD CONSTRAINT "work_device_id_device_id_fk" FOREIGN KEY ("device_id") REFERENCES "public"."device"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "brain_turn_user" ON "brain_turn" USING btree ("user_id","id");--> statement-breakpoint
CREATE INDEX "memory_user" ON "memory" USING btree ("user_id","state");--> statement-breakpoint
CREATE INDEX "memory_index" ON "memory" USING gin ("index");--> statement-breakpoint
CREATE INDEX "memory_use_turn" ON "memory_use" USING btree ("turn_id");--> statement-breakpoint
CREATE INDEX "reminder_next" ON "reminder" USING btree ("next_at");--> statement-breakpoint
CREATE UNIQUE INDEX "skill_one" ON "skill" USING btree ("user_id","name");--> statement-breakpoint
CREATE INDEX "work_user" ON "work" USING btree ("user_id","id");--> statement-breakpoint
CREATE INDEX "work_open" ON "work" USING btree ("state");