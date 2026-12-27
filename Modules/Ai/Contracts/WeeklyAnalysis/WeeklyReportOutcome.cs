namespace FoodDiary.Modules.Ai.Contracts.WeeklyAnalysis;

public sealed record WeeklyReportOutcome(string? Failure, string? VerifiedJson = null, string? ReservationId = null, TimeSpan? RetryAfter = null);
