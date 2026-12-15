using FoodDiary.Modules.Meals.Domain.Contracts.Enums;

namespace FoodDiary.Modules.Meals.Application.Common.Validation;

internal static class MealContents {
    public static bool HasFood(IReadOnlyList<MealItemInput>? items, IReadOnlyList<MealAiSessionInput>? sessions) =>
        items is { Count: > 0 } ||
        sessions?.Any(session => session?.Items?.Any(item => item is not null && !IsRejected(item)) == true) == true;

    private static bool IsRejected(MealAiItemInput item) =>
        EnumValueParser.TryParse(item.Resolution, out MealAiItemResolution resolution) && !CountsAsFood(resolution);

    public static bool CountsAsFood(MealAiItemResolution resolution) => resolution != MealAiItemResolution.Rejected;
}
