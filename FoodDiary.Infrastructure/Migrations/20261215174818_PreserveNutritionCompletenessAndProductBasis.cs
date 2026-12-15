using System.Diagnostics.CodeAnalysis;
using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace FoodDiary.Infrastructure.Migrations;

[ExcludeFromCodeCoverage]
public partial class PreserveNutritionCompletenessAndProductBasis : Migration {
    protected override void Up(MigrationBuilder migrationBuilder) {
        migrationBuilder.AddColumn<int>(
            name: "UnknownNutrients",
            table: "Recipes",
            type: "integer",
            nullable: false,
            defaultValue: 0);

        migrationBuilder.AddColumn<int>(
            name: "MeasurementRevision",
            table: "Products",
            type: "integer",
            nullable: false,
            defaultValue: 0);

        migrationBuilder.AddColumn<int>(
            name: "SnapshotProductRevision",
            table: "MealItems",
            type: "integer",
            nullable: false,
            defaultValue: 0);

        migrationBuilder.AddColumn<int>(
            name: "SnapshotUnknownNutrients",
            table: "MealItems",
            type: "integer",
            nullable: false,
            defaultValue: 0);

        // Pre-revision drafts cannot safely identify an already edited product. Preserve
        // historical amounts and totals. Recover flags from their matching sources only.
        migrationBuilder.Sql("""
            UPDATE "Products" SET "MeasurementRevision" = 1 WHERE "ModifiedOnUtc" IS NOT NULL;

            -- Resolve each recipe once, bottom up. Count every ingredient occurrence, but
            -- never enumerate paths or add the old text-only count a second time.
            CREATE TEMP TABLE fd_recipe_coverage ON COMMIT DROP AS
            SELECT r."Id" AS id, 0::integer AS mask, 0::integer AS missing,
                   NOT r."IsNutritionAutoCalculated" AS resolved
            FROM "Recipes" r;
            CREATE UNIQUE INDEX ON fd_recipe_coverage (id);

            DO $coverage$
            BEGIN
                LOOP
                    UPDATE fd_recipe_coverage dest
                    SET mask = data.mask, missing = data.missing, resolved = true
                    FROM (
                        SELECT parent.id,
                               bit_or(CASE WHEN i."TextName" IS NOT NULL THEN 63
                                           ELSE coalesce(p."UnknownNutrients", child.mask, 0) END) AS mask,
                               least(2147483647, sum(CASE WHEN i."TextName" IS NOT NULL OR p."UnknownNutrients" <> 0 THEN 1
                                                         ELSE coalesce(child.missing, 0) END))::integer AS missing
                        FROM fd_recipe_coverage parent
                        LEFT JOIN "RecipeSteps" s ON s."RecipeId" = parent.id
                        LEFT JOIN "RecipeIngredients" i ON i."RecipeStepId" = s."Id"
                        LEFT JOIN "Products" p ON p."Id" = i."ProductId"
                        LEFT JOIN fd_recipe_coverage child ON child.id = i."NestedRecipeId"
                        WHERE NOT parent.resolved
                        GROUP BY parent.id
                        HAVING bool_and(child.id IS NULL OR child.resolved)
                    ) data
                    WHERE dest.id = data.id;
                    EXIT WHEN NOT FOUND;
                END LOOP;
            END
            $coverage$;

            -- Legacy cycles have no exact finite count. Flag them as incomplete.
            UPDATE "Recipes" r
            SET "UnknownNutrients" = CASE WHEN c.resolved THEN c.mask ELSE 63 END,
                "MissingIngredientCount" = CASE WHEN c.resolved THEN c.missing ELSE greatest(1, r."MissingIngredientCount") END
            FROM fd_recipe_coverage c
            WHERE r."Id" = c.id AND (NOT c.resolved OR c.mask <> 0 OR r."MissingIngredientCount" <> c.missing);

            UPDATE "MealItems" m
            SET "SnapshotUnknownNutrients" = p."UnknownNutrients",
                "SnapshotProductRevision" = p."MeasurementRevision"
            FROM "Products" p
            WHERE m."ProductId" = p."Id" AND (p."MeasurementRevision" <> 0 OR p."UnknownNutrients" <> 0)
              AND (m."SnapshotUnit" IS NULL OR lower(m."SnapshotUnit") =
                   CASE p."BaseUnit" WHEN 0 THEN 'g' WHEN 1 THEN 'ml' WHEN 2 THEN 'pcs' END)
              AND (m."SnapshotBaseAmount" IS NULL OR (
                m."SnapshotBaseAmount" = p."BaseAmount"
                AND m."SnapshotCaloriesPerBase" = p."CaloriesPerBase"
                AND m."SnapshotProteinsPerBase" = p."ProteinsPerBase"
                AND m."SnapshotFatsPerBase" = p."FatsPerBase"
                AND m."SnapshotCarbsPerBase" = p."CarbsPerBase"
                AND m."SnapshotFiberPerBase" = p."FiberPerBase"
                AND m."SnapshotAlcoholPerBase" = p."AlcoholPerBase"));

            UPDATE "MealItems" m SET "SnapshotUnknownNutrients" = r."UnknownNutrients"
            FROM "Recipes" r
            WHERE m."RecipeId" = r."Id" AND r."UnknownNutrients" <> 0
              AND (m."SnapshotBaseAmount" IS NULL OR (
                m."SnapshotCaloriesPerBase" = coalesce(r."TotalCalories", 0) / r."Servings"
                AND m."SnapshotProteinsPerBase" = coalesce(r."TotalProteins", 0) / r."Servings"
                AND m."SnapshotFatsPerBase" = coalesce(r."TotalFats", 0) / r."Servings"
                AND m."SnapshotCarbsPerBase" = coalesce(r."TotalCarbs", 0) / r."Servings"
                AND m."SnapshotFiberPerBase" = coalesce(r."TotalFiber", 0) / r."Servings"
                AND m."SnapshotAlcoholPerBase" = coalesce(r."TotalAlcohol", 0) / r."Servings"));
            """);
    }

    protected override void Down(MigrationBuilder migrationBuilder) {
        migrationBuilder.DropColumn(
            name: "UnknownNutrients",
            table: "Recipes");

        migrationBuilder.DropColumn(
            name: "MeasurementRevision",
            table: "Products");

        migrationBuilder.DropColumn(
            name: "SnapshotProductRevision",
            table: "MealItems");

        migrationBuilder.DropColumn(
            name: "SnapshotUnknownNutrients",
            table: "MealItems");
    }
}
