using System.Diagnostics.CodeAnalysis;
using Microsoft.EntityFrameworkCore.Migrations;

namespace FoodDiary.Infrastructure.Migrations;

[ExcludeFromCodeCoverage]
public partial class GuardDiaryOwnership : Migration {
    private static readonly string[] Tables = [
        "WeightEntries", "WaistEntries", "HydrationEntries", "ImageAssets", "Meals", "Products", "Recipes",
    ];

    protected override void Up(MigrationBuilder migrationBuilder) {
        // xmin on the two measurement types already exists as a PostgreSQL system column.
        // A foreign key alone accepts the retained Users row after a Telegram diary transfer.
        migrationBuilder.Sql("""
            CREATE FUNCTION guard_diary_insert() RETURNS trigger
            LANGUAGE plpgsql AS $guard$
            BEGIN
                -- System-owned catalog content has a non-login owner. Only retirement closes a diary.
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

        foreach (string table in Tables) {
            migrationBuilder.Sql($"""
                CREATE TRIGGER guard_diary_insert BEFORE INSERT ON "{table}"
                FOR EACH ROW EXECUTE FUNCTION guard_diary_insert();
                """);
        }
    }

    protected override void Down(MigrationBuilder migrationBuilder) {
        foreach (string table in Tables) {
            migrationBuilder.Sql($"""DROP TRIGGER guard_diary_insert ON "{table}";""");
        }
        migrationBuilder.Sql("DROP FUNCTION guard_diary_insert();");
    }
}
