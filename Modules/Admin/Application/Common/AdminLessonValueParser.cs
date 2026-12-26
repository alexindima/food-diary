using FoodDiary.Application.Contracts.Common.Abstractions.Results;
using FoodDiary.Modules.Lessons.Domain.Contracts.Enums;
using FoodDiary.Results;
using FoodDiary.Modules.Admin.Application.Internal.Validation;

namespace FoodDiary.Modules.Admin.Application.Common;

internal static class AdminLessonValueParser {
    public static Result<LessonCategory> ParseCategory(string? value, string fieldName) =>
        LessonCategory.TryParse(value, out LessonCategory category)
            ? Result.Success(category)
            : Result.Failure<LessonCategory>(Errors.Validation.Invalid(fieldName, "Invalid lesson category."));

    public static Result<LessonDifficulty> ParseDifficulty(string? value, string fieldName) =>
        EnumValueParser.TryParse(value, out LessonDifficulty difficulty) && Enum.IsDefined(difficulty)
            ? Result.Success(difficulty)
            : Result.Failure<LessonDifficulty>(Errors.Validation.Invalid(fieldName, "Invalid lesson difficulty."));
}
