CREATE TABLE "messages" (
	"id" text PRIMARY KEY,
	"recipient" text NOT NULL,
	"text" text NOT NULL,
	"status" text NOT NULL,
	"stored_at" timestamp with time zone DEFAULT now() NOT NULL
);
