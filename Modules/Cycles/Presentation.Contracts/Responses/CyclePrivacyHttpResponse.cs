namespace FoodDiary.Modules.Cycles.Presentation.Contracts.Responses;

public sealed record CyclePrivacyHttpResponse(
    Guid Id,
    bool NutritionInsightsConsentGranted,
    bool FertilitySignalsConsentGranted);
