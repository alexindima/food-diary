using FoodDiary.Application.Contracts.Common.Abstractions.Results;
using FoodDiary.Modules.Lessons.Contracts.Models;
using FoodDiary.Modules.Lessons.Domain.Entities.Content;
using FoodDiary.Results;

namespace FoodDiary.Modules.Lessons.Application.Common;

internal readonly record struct LessonCategoryMetadata(string? Label, string? Icon, string? Color) {
    public static Result<LessonCategoryMetadata> Parse(string? label, string? icon, string? color, string prefix = "") {
        var metadata = new LessonCategoryMetadata(Normalize(label), Normalize(icon), Normalize(color));
        if (metadata.Label is { } text && (text.Length > 128 || text.Any(char.IsControl))) {
            return Result.Failure<LessonCategoryMetadata>(Errors.Validation.Invalid(
                prefix + "categoryLabel", "Use a single line of at most 128 characters."));
        }

        if (!ValidToken(metadata.Icon) || !ValidToken(metadata.Color)) {
            return Result.Failure<LessonCategoryMetadata>(Errors.Validation.Invalid(
                prefix + (!ValidToken(metadata.Icon) ? "categoryIcon" : "categoryColor"),
                "Use up to 32 lowercase letters or underscores."));
        }

        return Result.Success(metadata);
    }

    public bool TryMerge(LessonCategoryMetadata other, out LessonCategoryMetadata merged) {
        merged = new(Label ?? other.Label, Icon ?? other.Icon, Color ?? other.Color);
        return Compatible(Label, other.Label) && Compatible(Icon, other.Icon) && Compatible(Color, other.Color);
    }

    public LessonAdminReadModel ToAdminReadModel(NutritionLesson lesson, int completedCount = 0) =>
        new(lesson.Id.Value, lesson.Title, lesson.Content, lesson.Summary, lesson.Locale,
            lesson.Category.ToString(), lesson.Difficulty.ToString(), lesson.EstimatedReadMinutes,
            lesson.SortOrder, lesson.CreatedOnUtc, lesson.ModifiedOnUtc, lesson.IsPublished,
            completedCount, Label, Icon, Color);

    private static string? Normalize(string? value) => string.IsNullOrWhiteSpace(value) ? null : value.Trim();

    private static bool ValidToken(string? value) =>
        value is null || (value.Length <= 32 && value.All(static c => char.IsAsciiLetterLower(c) || c == '_'));

    private static bool Compatible(string? left, string? right) =>
        left is null || right is null || string.Equals(left, right, StringComparison.Ordinal);
}
