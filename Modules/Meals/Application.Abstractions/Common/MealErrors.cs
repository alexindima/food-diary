using FoodDiary.Results;

namespace FoodDiary.Modules.Meals.Application.Abstractions.Common;

public static class MealErrors {
    public static Error NotFound(Guid id) => new(
        "Meal.NotFound",
        $"Meal with ID {id} was not found.",
        Kind: ErrorKind.NotFound);

    public static Error Changed() => new("Meal.Changed", "Reload the meal before correcting it.", ErrorKind.Conflict);

    public static Error Duplicate() => new("Meal.Duplicate", "A matching meal already exists on this day.", ErrorKind.Conflict);

    public static Error InvalidData(string message) => new(
        "Meal.InvalidData",
        message,
        Kind: ErrorKind.Internal);
}
