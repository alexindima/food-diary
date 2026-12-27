using FoodDiary.Modules.Users.Domain.Contracts.ValueObjects.Ids;

namespace FoodDiary.Modules.WeeklyCheckIn.Application.Abstractions;

public sealed record AnalysisClaim(UserId Owner, Guid ReportId, int Attempt, bool Dispatching = false);
