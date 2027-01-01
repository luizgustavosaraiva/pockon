CREATE TABLE "voice_used" (
	"user_id" text NOT NULL,
	"month" text NOT NULL,
	"ms" bigint NOT NULL,
	CONSTRAINT "voice_used_user_id_month_pk" PRIMARY KEY("user_id","month")
);
--> statement-breakpoint
ALTER TABLE "voice_used" ADD CONSTRAINT "voice_used_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;