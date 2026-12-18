CREATE TABLE "Reminder" (
	"id" serial PRIMARY KEY NOT NULL,
	"userId" bigint NOT NULL,
	"channelId" bigint,
	"content" text NOT NULL,
	"language" text NOT NULL,
	"createdAt" timestamp with time zone DEFAULT now() NOT NULL,
	"dueAt" timestamp with time zone NOT NULL
);
--> statement-breakpoint
CREATE INDEX "Reminder_dueAt_idx" ON "Reminder" USING btree ("dueAt");--> statement-breakpoint
CREATE INDEX "Reminder_userId_idx" ON "Reminder" USING btree ("userId");