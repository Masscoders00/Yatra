CREATE TYPE "public"."accommodation_type" AS ENUM('hostel', 'budget_hotel', 'comfort_hotel', 'homestay', 'camping');--> statement-breakpoint
CREATE TYPE "public"."experience_level" AS ENUM('beginner', 'intermediate', 'experienced');--> statement-breakpoint
CREATE TYPE "public"."organizer_application_status" AS ENUM('pending', 'approved', 'rejected');--> statement-breakpoint
CREATE TYPE "public"."travel_pace" AS ENUM('relaxed', 'moderate', 'fast');--> statement-breakpoint
CREATE TYPE "public"."trip_status" AS ENUM('draft', 'pending_approval', 'published', 'applications_closed', 'selection', 'confirmed', 'in_progress', 'completed', 'cancelled');--> statement-breakpoint
CREATE TABLE "organizer_applications" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"business_name" text NOT NULL,
	"description" text NOT NULL,
	"contact_phone" text NOT NULL,
	"website_url" text,
	"status" "organizer_application_status" DEFAULT 'pending' NOT NULL,
	"reviewed_by" uuid,
	"reviewed_at" timestamp with time zone,
	"review_note" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "organizer_profiles" (
	"user_id" uuid PRIMARY KEY NOT NULL,
	"display_name" text NOT NULL,
	"description" text NOT NULL,
	"website_url" text,
	"contact_phone" text NOT NULL,
	"approved_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "traveller_preferences" (
	"user_id" uuid PRIMARY KEY NOT NULL,
	"home_city" text,
	"home_state" text,
	"budget_min_inr" integer,
	"budget_max_inr" integer,
	"pace" "travel_pace",
	"accommodation" "accommodation_type",
	"experience" "experience_level",
	"interests" text[] DEFAULT '{}'::text[] NOT NULL,
	"languages" text[] DEFAULT '{}'::text[] NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "prefs_budget_chk" CHECK ("traveller_preferences"."budget_max_inr" is null or "traveller_preferences"."budget_min_inr" is null or "traveller_preferences"."budget_max_inr" >= "traveller_preferences"."budget_min_inr")
);
--> statement-breakpoint
CREATE TABLE "trip_lifecycle_history" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"trip_id" uuid NOT NULL,
	"from_status" "trip_status",
	"to_status" "trip_status" NOT NULL,
	"actor_user_id" uuid,
	"note" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "trips" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organizer_id" uuid NOT NULL,
	"status" "trip_status" DEFAULT 'draft' NOT NULL,
	"title" text NOT NULL,
	"summary" text NOT NULL,
	"description" text NOT NULL,
	"category" text NOT NULL,
	"interests" text[] DEFAULT '{}'::text[] NOT NULL,
	"pace" "travel_pace" NOT NULL,
	"accommodation" "accommodation_type" NOT NULL,
	"destination_name" text NOT NULL,
	"destination_state" text NOT NULL,
	"country" text DEFAULT 'IN' NOT NULL,
	"location" geometry(point) NOT NULL,
	"departure_city" text NOT NULL,
	"start_date" date NOT NULL,
	"end_date" date NOT NULL,
	"timezone" text DEFAULT 'Asia/Kolkata' NOT NULL,
	"application_deadline" timestamp with time zone NOT NULL,
	"currency" text DEFAULT 'INR' NOT NULL,
	"price_minor" integer NOT NULL,
	"inclusions" text NOT NULL,
	"exclusions" text NOT NULL,
	"min_group_size" integer NOT NULL,
	"max_group_size" integer NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"published_at" timestamp with time zone,
	CONSTRAINT "trips_dates_chk" CHECK ("trips"."end_date" >= "trips"."start_date"),
	CONSTRAINT "trips_group_chk" CHECK ("trips"."min_group_size" >= 1 and "trips"."max_group_size" >= "trips"."min_group_size"),
	CONSTRAINT "trips_price_chk" CHECK ("trips"."price_minor" >= 0)
);
--> statement-breakpoint
ALTER TABLE "organizer_applications" ADD CONSTRAINT "organizer_applications_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "organizer_applications" ADD CONSTRAINT "organizer_applications_reviewed_by_users_id_fk" FOREIGN KEY ("reviewed_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "organizer_profiles" ADD CONSTRAINT "organizer_profiles_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "traveller_preferences" ADD CONSTRAINT "traveller_preferences_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "trip_lifecycle_history" ADD CONSTRAINT "trip_lifecycle_history_trip_id_trips_id_fk" FOREIGN KEY ("trip_id") REFERENCES "public"."trips"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "trip_lifecycle_history" ADD CONSTRAINT "trip_lifecycle_history_actor_user_id_users_id_fk" FOREIGN KEY ("actor_user_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "trips" ADD CONSTRAINT "trips_organizer_id_users_id_fk" FOREIGN KEY ("organizer_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "org_app_one_pending_uidx" ON "organizer_applications" USING btree ("user_id") WHERE "organizer_applications"."status" = 'pending';--> statement-breakpoint
CREATE INDEX "org_app_status_idx" ON "organizer_applications" USING btree ("status","created_at");--> statement-breakpoint
CREATE INDEX "trip_history_trip_idx" ON "trip_lifecycle_history" USING btree ("trip_id","created_at");--> statement-breakpoint
CREATE INDEX "trips_discovery_idx" ON "trips" USING btree ("status","start_date");--> statement-breakpoint
CREATE INDEX "trips_organizer_idx" ON "trips" USING btree ("organizer_id");--> statement-breakpoint
CREATE INDEX "trips_location_gix" ON "trips" USING gist ("location");