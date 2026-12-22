CREATE TABLE "agent_gadgets" (
	"user_id" text NOT NULL,
	"client_id" text NOT NULL,
	"gadgets" text[],
	CONSTRAINT "agent_gadgets_user_id_client_id_pk" PRIMARY KEY("user_id","client_id")
);
--> statement-breakpoint
ALTER TABLE "api_token" ADD COLUMN "gadgets" text[];--> statement-breakpoint
ALTER TABLE "agent_gadgets" ADD CONSTRAINT "agent_gadgets_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "agent_gadgets" ADD CONSTRAINT "agent_gadgets_client_id_oauth_client_client_id_fk" FOREIGN KEY ("client_id") REFERENCES "public"."oauth_client"("client_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
INSERT INTO "agent_gadgets" ("user_id", "client_id", "gadgets") SELECT DISTINCT "user_id", "client_id", NULL::text[] FROM "oauth_consent" WHERE "user_id" IS NOT NULL;
