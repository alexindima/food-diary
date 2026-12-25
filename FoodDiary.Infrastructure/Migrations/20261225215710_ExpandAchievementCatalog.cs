using System.Diagnostics.CodeAnalysis;
using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace FoodDiary.Infrastructure.Migrations;

/// <inheritdoc />
[ExcludeFromCodeCoverage]
public partial class ExpandAchievementCatalog : Migration {
    /// <inheritdoc />
    protected override void Up(MigrationBuilder migrationBuilder) {
        migrationBuilder.Sql("""
            INSERT INTO "AchievementDefinitions"
                ("Id", "Key", "Category", "Metric", "Threshold", "TitleRu", "TitleEn",
                 "DescriptionRu", "DescriptionEn", "Icon", "SortOrder", "IsActive", "Version", "CreatedOnUtc")
            VALUES
                ('20000000-0000-0000-0000-000000000001', 'meals_1', 'meals', 'TotalMeals', 1,
                 'Первая запись', 'First entry',
                 'Запишите первый приём пищи в дневник.', 'Log your first meal in the diary.',
                 'restaurant', 65, TRUE, 1, CURRENT_TIMESTAMP),
                ('20000000-0000-0000-0000-000000000250', 'meals_250', 'meals', 'TotalMeals', 250,
                 'Опытный автор', 'Seasoned diarist',
                 'Запишите 250 приёмов пищи за всё время.', 'Log a total of 250 meals.',
                 'restaurant', 95, TRUE, 1, CURRENT_TIMESTAMP),
                ('40000000-0000-0000-0000-000000000007', 'diary_days_7', 'habits', 'TotalDiaryDays', 7,
                 'В своём ритме', 'At your own pace',
                 'Записывайте питание 7 дней. Можно с перерывами.', 'Log meals on 7 different days. Breaks are fine.',
                 'event_available', 101, TRUE, 1, CURRENT_TIMESTAMP),
                ('40000000-0000-0000-0000-000000000030', 'diary_days_30', 'habits', 'TotalDiaryDays', 30,
                 '30 дней в дневнике', '30 days in the diary',
                 'Ведите дневник питания 30 дней. Перерывы не обнуляют прогресс.', 'Log meals on 30 different days. Breaks do not reset your progress.',
                 'calendar_month', 102, TRUE, 1, CURRENT_TIMESTAMP),
                ('50000000-0000-0000-0000-000000000007', 'water_days_7', 'habits', 'TotalWaterDays', 7,
                 'Водный ритм', 'Hydration habit',
                 'Отмечайте воду 7 дней. Можно с перерывами, объём не важен.', 'Log water on 7 different days. Any amount counts.',
                 'water_drop', 103, TRUE, 1, CURRENT_TIMESTAMP),
                ('60000000-0000-0000-0000-000000000001', 'recipes_1', 'habits', 'TotalRecipes', 1,
                 'Своя кухня', 'My kitchen',
                 'Сохраните первый рецепт в разделе «Мои рецепты».', 'Save your first recipe to My recipes.',
                 'restaurant_menu', 104, TRUE, 1, CURRENT_TIMESTAMP)
            ON CONFLICT ("Key") DO NOTHING;
            """);

        // Request the same reconciliation as a new diary event. Keep any lease in place and fence
        // an in-flight evaluation with a new revision. The worker owns grants and future schedules.
        migrationBuilder.Sql("""
            INSERT INTO "AchievementEvaluationOutbox"
                ("Id", "UserId", "CreatedOnUtc", "NextAttemptOnUtc", "AttemptCount", "Revision")
            SELECT gen_random_uuid(), u."Id", CURRENT_TIMESTAMP, CURRENT_TIMESTAMP, 0, 1
            FROM "Users" u
            WHERE u."IsActive" AND u."DeletedAt" IS NULL
              AND (EXISTS (SELECT 1 FROM "Meals" m WHERE m."UserId" = u."Id")
                OR EXISTS (SELECT 1 FROM "HydrationEntries" h WHERE h."UserId" = u."Id")
                OR EXISTS (SELECT 1 FROM "Recipes" r WHERE r."UserId" = u."Id"))
            ON CONFLICT ("UserId") DO UPDATE
            SET "Revision" = "AchievementEvaluationOutbox"."Revision" + 1,
                "CreatedOnUtc" = EXCLUDED."CreatedOnUtc",
                "NextAttemptOnUtc" = EXCLUDED."NextAttemptOnUtc",
                "AttemptCount" = 0,
                "ProcessedOnUtc" = NULL,
                "DeadLetteredOnUtc" = NULL,
                "LastError" = NULL;
            """);
    }

    /// <inheritdoc />
    protected override void Down(MigrationBuilder migrationBuilder) {
        // Grants are keyed independently and survive a downgrade. Never remove pre-existing
        // definitions, administrator edits or pending evaluations shared with other activity.
        migrationBuilder.Sql("""
            DELETE FROM "AchievementDefinitions"
            WHERE "Version" = 1 AND ("Id", "Key") IN (
                ('20000000-0000-0000-0000-000000000001'::uuid, 'meals_1'),
                ('20000000-0000-0000-0000-000000000250'::uuid, 'meals_250'),
                ('40000000-0000-0000-0000-000000000007'::uuid, 'diary_days_7'),
                ('40000000-0000-0000-0000-000000000030'::uuid, 'diary_days_30'),
                ('50000000-0000-0000-0000-000000000007'::uuid, 'water_days_7'),
                ('60000000-0000-0000-0000-000000000001'::uuid, 'recipes_1')
            );

            DO $guard$
            BEGIN
                IF EXISTS (SELECT 1 FROM "AchievementDefinitions"
                           WHERE "Metric" IN ('TotalDiaryDays', 'TotalWaterDays', 'TotalRecipes')) THEN
                    RAISE EXCEPTION 'The previous application cannot read custom diary, water or recipe metrics. Review those definitions before downgrading.';
                END IF;
            END $guard$;
            """);
    }
}
