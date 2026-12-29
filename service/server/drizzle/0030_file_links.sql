CREATE TABLE "file_link" (
	"code" text PRIMARY KEY NOT NULL,
	"user_id" text NOT NULL,
	"path" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "work" ADD COLUMN "file" jsonb;--> statement-breakpoint
ALTER TABLE "file_link" ADD CONSTRAINT "file_link_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "file_link_path" ON "file_link" USING btree ("user_id","path");