using FoodDiary.Results;

namespace FoodDiary.Modules.MealPlanning.Application.Abstractions.ShoppingLists.Common;

public static class ShoppingListErrors {
    public static Error InvalidGeneratedQuantity => new(
        "ShoppingList.InvalidGeneratedQuantity",
        "A calculated quantity is outside the supported shopping list range.",
        Kind: ErrorKind.Validation);

    public static Error RevisionConflict() => new(
        "ShoppingList.RevisionConflict",
        "The shopping list has changed. Reload it before applying your changes.",
        Kind: ErrorKind.Conflict);

    public static Error NotFound(Guid id) => new(
        "ShoppingList.NotFound",
        $"Shopping list with ID {id} was not found.",
        Kind: ErrorKind.NotFound);

    public static Error CurrentNotFound() => new(
        "ShoppingList.NotFound",
        "Shopping list was not found.",
        Kind: ErrorKind.NotFound);
}
