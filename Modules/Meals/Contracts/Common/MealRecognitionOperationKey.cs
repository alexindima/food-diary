namespace FoodDiary.Modules.Meals.Contracts.Common;

/// <summary>AI admission and meal receipts reserve the same operation across all owners.</summary>
public static class MealRecognitionOperationKey {
    // Preserve this namespace and the canonical GUID representation during rolling upgrades.
    public const long Seed = 732;

    public static string Format(Guid recognitionId) => recognitionId.ToString("D");
}
