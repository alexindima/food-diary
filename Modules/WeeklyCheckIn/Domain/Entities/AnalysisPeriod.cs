namespace FoodDiary.Modules.WeeklyCheckIn.Domain.Entities;

public sealed record AnalysisPeriod(DateOnly LocalStart, string TimeZoneId, DateTime StartUtc, DateTime EndUtc);
