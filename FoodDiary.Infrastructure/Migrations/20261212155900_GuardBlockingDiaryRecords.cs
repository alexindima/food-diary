using System.Diagnostics.CodeAnalysis;
using Microsoft.EntityFrameworkCore.Migrations;

namespace FoodDiary.Infrastructure.Migrations;

[ExcludeFromCodeCoverage]
public partial class GuardBlockingDiaryRecords : Migration {
    // These records prevent a transfer, but unlike diary content are never reassigned.
    // Financial history is deliberately separate: provider events must survive account deletion.
    private static readonly string[] PersonalTables = [
        "CycleProfiles", "ExerciseEntries", "FastingPlans", "FastingSessions", "FastingCheckIns",
        "WearableConnections", "WearableSyncEntries", "WeeklyGoals", "UserLessonProgress",
        "MealPlans", "ShoppingLists", "FavoriteMeals", "FavoriteProducts", "FavoriteRecipes",
        "RecipeComments", "RecipeLikes", "ContentReports",
    ];

    protected override void Up(MigrationBuilder migrationBuilder) {
        // Lock the row even if a concurrent transfer just retired it. Missing users are rejected
        // by the ownership FK (23503). Only retained, closed diaries produce a conflict (FD001).
        migrationBuilder.Sql("""
            CREATE OR REPLACE FUNCTION guard_diary_insert() RETURNS trigger
            LANGUAGE plpgsql AS $guard$
            DECLARE
                retired boolean;
            BEGIN
                SELECT "DeletedAt" IS NOT NULL INTO retired
                FROM "Users" WHERE "Id" = NEW."UserId" FOR SHARE;
                IF retired THEN
                    RAISE EXCEPTION 'The diary owner no longer exists.' USING ERRCODE = 'FD001';
                END IF;
                RETURN NEW;
            END;
            $guard$;
            """);

        foreach (string table in PersonalTables) {
            // A curated meal plan can have no owner.
            migrationBuilder.Sql($"""
                CREATE TRIGGER guard_blocking_diary_insert BEFORE INSERT ON "{table}"
                FOR EACH ROW WHEN (NEW."UserId" IS NOT NULL) EXECUTE FUNCTION guard_diary_insert();
                """);
        }

        migrationBuilder.Sql("""
            CREATE FUNCTION guard_diary_participants() RETURNS trigger
            LANGUAGE plpgsql AS $guard$
            DECLARE
                participants uuid[];
                participant uuid;
                retired boolean;
            BEGIN
                IF TG_TABLE_NAME = 'RecommendationComments' THEN
                    participants := ARRAY[NEW."AuthorUserId"];
                ELSIF TG_OP = 'UPDATE' THEN
                    participants := ARRAY[NEW."DietologistUserId"];
                ELSE
                    participants := ARRAY[NEW."ClientUserId", NEW."DietologistUserId"];
                END IF;
                FOR participant IN SELECT DISTINCT id FROM unnest(participants) AS p(id) WHERE id IS NOT NULL ORDER BY id
                LOOP
                    SELECT "DeletedAt" IS NOT NULL INTO retired
                    FROM "Users" WHERE "Id" = participant FOR SHARE;
                    IF retired THEN
                        RAISE EXCEPTION 'The diary owner no longer exists.' USING ERRCODE = 'FD001';
                    END IF;
                END LOOP;
                RETURN NEW;
            END;
            $guard$;

            CREATE TRIGGER guard_blocking_diary_insert BEFORE INSERT ON "RecommendationComments"
            FOR EACH ROW EXECUTE FUNCTION guard_diary_participants();
            CREATE TRIGGER guard_blocking_diary_insert BEFORE INSERT ON "Recommendations"
            FOR EACH ROW EXECUTE FUNCTION guard_diary_participants();
            CREATE TRIGGER guard_blocking_diary_insert BEFORE INSERT ON "DietologistInvitations"
            FOR EACH ROW EXECUTE FUNCTION guard_diary_participants();
            CREATE TRIGGER guard_diary_acceptance BEFORE UPDATE OF "DietologistUserId" ON "DietologistInvitations"
            FOR EACH ROW WHEN (NEW."DietologistUserId" IS NOT NULL AND NEW."DietologistUserId" IS DISTINCT FROM OLD."DietologistUserId")
            EXECUTE FUNCTION guard_diary_participants();
            """);
    }

    protected override void Down(MigrationBuilder migrationBuilder) {
        migrationBuilder.Sql("""
            DROP TRIGGER guard_diary_acceptance ON "DietologistInvitations";
            DROP TRIGGER guard_blocking_diary_insert ON "DietologistInvitations";
            DROP TRIGGER guard_blocking_diary_insert ON "Recommendations";
            DROP TRIGGER guard_blocking_diary_insert ON "RecommendationComments";
            DROP FUNCTION guard_diary_participants();

            CREATE OR REPLACE FUNCTION guard_diary_insert() RETURNS trigger
            LANGUAGE plpgsql AS $guard$
            BEGIN
                PERFORM 1 FROM "Users"
                WHERE "Id" = NEW."UserId" AND "DeletedAt" IS NULL
                FOR SHARE;
                IF NOT FOUND THEN
                    RAISE EXCEPTION 'The diary owner no longer exists.' USING ERRCODE = 'FD001';
                END IF;
                RETURN NEW;
            END;
            $guard$;
            """);
        foreach (string table in PersonalTables) {
            migrationBuilder.Sql($"""DROP TRIGGER guard_blocking_diary_insert ON "{table}";""");
        }
    }
}
