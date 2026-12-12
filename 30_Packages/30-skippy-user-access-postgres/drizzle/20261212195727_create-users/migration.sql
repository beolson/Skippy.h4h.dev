CREATE SCHEMA IF NOT EXISTS "user";
--> statement-breakpoint
CREATE TABLE "user"."account_scopes" (
	"account_id" bigint,
	"scope" text,
	"granted_at" timestamp with time zone NOT NULL,
	CONSTRAINT "account_scopes_pkey" PRIMARY KEY("account_id","scope")
);
--> statement-breakpoint
CREATE TABLE "user"."accounts" (
	"id" bigint PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "user"."accounts_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 9223372036854775807 START WITH 1 CACHE 1),
	"member_id" bigint NOT NULL,
	"provider_id" smallint NOT NULL,
	"label" text NOT NULL,
	"secret_ciphertext" text,
	"status" text NOT NULL,
	"last_error" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"created_by" bigint,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_by" bigint,
	CONSTRAINT "accounts_member_provider" UNIQUE("member_id","provider_id"),
	CONSTRAINT "accounts_not_local" CHECK ("provider_id" <> 1)
);
--> statement-breakpoint
CREATE TABLE "user"."members" (
	"id" bigint PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "user"."members_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 9223372036854775807 START WITH 1 CACHE 1),
	"display_name" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"created_by" bigint,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_by" bigint
);
--> statement-breakpoint
CREATE TABLE "user"."providers" (
	"id" smallint PRIMARY KEY,
	"code" text NOT NULL UNIQUE,
	"name" text NOT NULL
);
--> statement-breakpoint
ALTER TABLE "user"."account_scopes" ADD CONSTRAINT "account_scopes_account_id_accounts_id_fkey" FOREIGN KEY ("account_id") REFERENCES "user"."accounts"("id");--> statement-breakpoint
ALTER TABLE "user"."accounts" ADD CONSTRAINT "accounts_member_id_members_id_fkey" FOREIGN KEY ("member_id") REFERENCES "user"."members"("id");--> statement-breakpoint
ALTER TABLE "user"."accounts" ADD CONSTRAINT "accounts_provider_id_providers_id_fkey" FOREIGN KEY ("provider_id") REFERENCES "user"."providers"("id");--> statement-breakpoint
ALTER TABLE "user"."accounts" ADD CONSTRAINT "accounts_created_by_members_id_fkey" FOREIGN KEY ("created_by") REFERENCES "user"."members"("id");--> statement-breakpoint
ALTER TABLE "user"."accounts" ADD CONSTRAINT "accounts_updated_by_members_id_fkey" FOREIGN KEY ("updated_by") REFERENCES "user"."members"("id");--> statement-breakpoint
ALTER TABLE "user"."members" ADD CONSTRAINT "members_created_by_members_id_fkey" FOREIGN KEY ("created_by") REFERENCES "user"."members"("id");--> statement-breakpoint
ALTER TABLE "user"."members" ADD CONSTRAINT "members_updated_by_members_id_fkey" FOREIGN KEY ("updated_by") REFERENCES "user"."members"("id");