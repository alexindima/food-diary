using FoodDiary.Application.Contracts.Common.Abstractions.Results;
using FoodDiary.Modules.MealPlanning.Domain.Entities.Shopping;
using FoodDiary.Results;

namespace FoodDiary.Modules.MealPlanning.Application.ShoppingLists.Common;

internal static class ShoppingListInputLimits {
    public const int NameMaxLength = 128;
    public const int ItemsMaxCount = ShoppingList.MaximumItemCount;
    public static Error TooManyItems => Errors.Validation.Invalid("items", $"A shopping list must contain at most {ItemsMaxCount} items.");
    public static Error RecipeGraphTooComplex => Errors.Validation.Invalid("items", "The plan has too many nested recipe references to generate a shopping list.");
    public const int ItemNameMaxLength = 256;
    public const int CategoryMaxLength = 128;
    public const int NoteMaxLength = 512;
    public const double AmountMaxValue = 1_000_000d;
    public const string AmountRangeErrorMessage = "Amount must be in range (0, 1000000].";
}
