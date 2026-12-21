CREATE TABLE "device" (
	"id" text PRIMARY KEY NOT NULL,
	"token_hash" text NOT NULL,
	"owner_id" text,
	"name" text,
	"board" text NOT NULL,
	"version" text NOT NULL,
	"pair_code_hash" text,
	"pair_code_expires_at" timestamp with time zone,
	"battery" integer,
	"charging" boolean,
	"wifi_ssid" text,
	"wifi_rssi" integer,
	"ip" text,
	"last_seen_at" timestamp with time zone,
	"paired_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "device_token_hash_unique" UNIQUE("token_hash"),
	CONSTRAINT "device_pair_code_hash_unique" UNIQUE("pair_code_hash")
);
--> statement-breakpoint
ALTER TABLE "device" ADD CONSTRAINT "device_owner_id_user_id_fk" FOREIGN KEY ("owner_id") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;