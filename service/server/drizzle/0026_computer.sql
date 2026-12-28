CREATE TABLE "ran" (
	"id" bigint PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "ran_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 9223372036854775807 START WITH 1 CACHE 1),
	"user_id" text NOT NULL,
	"command" text NOT NULL,
	"from" text,
	"end" text NOT NULL,
	"why" text,
	"at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "brain" ADD COLUMN "can" jsonb DEFAULT '{"read":"free","write":"task","run":"ask","install":"ask","net":"ask"}'::jsonb NOT NULL;--> statement-breakpoint
ALTER TABLE "reminder" ADD COLUMN "trusts" jsonb DEFAULT '[]'::jsonb NOT NULL;--> statement-breakpoint
ALTER TABLE "ran" ADD CONSTRAINT "ran_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "ran_user" ON "ran" USING btree ("user_id","id");