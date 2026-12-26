namespace FoodDiary.Modules.Cycles.Application.Abstractions.Models;

public sealed record CyclePrivacyReadModel(
    Guid Id,
    bool NutritionInsightsConsentGranted,
    bool FertilitySignalsConsentGranted);
