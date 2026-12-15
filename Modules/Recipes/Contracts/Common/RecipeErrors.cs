using FoodDiary.Results;

namespace FoodDiary.Modules.Recipes.Contracts.Common;

public static class RecipeErrors {
    public static Error ServingConflict => new(
        "Recipe.ServingConflict", "Check the current recipe serving before saving the quantity.", ErrorKind.Conflict);

    public static Error Changed() => new("Recipe.Changed", "Reload the recipe before editing it.", ErrorKind.Conflict);

    public static Error NotFound(Guid id) => new(
        "Recipe.NotFound",
        $"Recipe with ID {id} was not found.",
        Kind: ErrorKind.NotFound);

    public static Error NotAccessible(Guid id) => new(
        "Recipe.NotAccessible",
        $"Recipe with ID {id} does not belong to the current user or was not found.",
        Kind: ErrorKind.NotFound);

    public static Error InvalidData(string message) => new(
        "Recipe.InvalidData",
        message,
        Kind: ErrorKind.Internal);

    public static Error PublicationImageRequiresPrivateUpload => new(
        "Recipe.PublicationImageRequiresPrivateUpload",
        "Upload new public recipe photos through the recipe editor.",
        Kind: ErrorKind.Validation);
}
