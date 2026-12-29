namespace FoodDiary.Modules.Recipes.Contracts.Models;

/// <summary>Alternate values apply after switching between a meal and a snack in the portion picker.</summary>
public sealed record RecipePortionSuggestion(
    double Portions, string Group, string Reason, double? AlternatePortions, string? AlternateReason);
