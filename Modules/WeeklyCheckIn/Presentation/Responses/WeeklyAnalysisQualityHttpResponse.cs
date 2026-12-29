namespace FoodDiary.Modules.WeeklyCheckIn.Presentation.Responses;

public sealed record WeeklyAnalysisQualityHttpResponse(IReadOnlyList<WeeklyAnalysisAdviceHttpResponse> Ideas,
    IReadOnlyList<WeeklyAnalysisNutrientHttpResponse> Nutrients);
