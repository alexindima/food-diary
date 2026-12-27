using FoodDiary.Modules.Users.Domain.Contracts.ValueObjects.Ids;

namespace FoodDiary.Modules.Users.Contracts.Common;

public sealed record AnalysisCandidate(long WindowId, UserId Owner, DateTime? TrialStartUtc, string? TimeZoneId);
