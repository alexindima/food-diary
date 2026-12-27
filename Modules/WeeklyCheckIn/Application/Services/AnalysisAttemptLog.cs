namespace FoodDiary.Modules.WeeklyCheckIn.Application.Services;

public sealed record AnalysisAttemptLog(Guid OperationId, int Attempt, string State, string? Code, string? Model, double? RetryMs);
