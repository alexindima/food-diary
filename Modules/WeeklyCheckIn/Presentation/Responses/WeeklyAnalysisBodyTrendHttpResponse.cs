namespace FoodDiary.Modules.WeeklyCheckIn.Presentation.Responses;

/// <summary>Four local weeks through the last report date. Weight in kg, waist in cm.</summary>
public sealed record WeeklyAnalysisBodyTrendHttpResponse(DateOnly LocalStart, DateOnly LocalEnd,
    WeeklyAnalysisBodyMetricHttpResponse? Weight, WeeklyAnalysisBodyMetricHttpResponse? Waist);
