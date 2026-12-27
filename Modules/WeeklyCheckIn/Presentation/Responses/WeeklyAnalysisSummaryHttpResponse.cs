namespace FoodDiary.Modules.WeeklyCheckIn.Presentation.Responses;

public sealed record WeeklyAnalysisSummaryHttpResponse(Guid Id, bool Trial, string Status, DateOnly LocalStart, DateOnly LocalEnd,
    DateTime StartUtc, DateTime EndUtc, string TimeZoneId, bool Viewed);
