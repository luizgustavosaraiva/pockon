ALTER TABLE "user" ADD COLUMN "language" text;
--> statement-breakpoint
UPDATE "user" SET "language" = 'pt-BR';
