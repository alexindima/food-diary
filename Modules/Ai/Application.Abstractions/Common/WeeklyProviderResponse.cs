using FoodDiary.Modules.Ai.Domain.ValueObjects;

namespace FoodDiary.Modules.Ai.Application.Abstractions.Common;

public sealed record WeeklyProviderResponse(string? Failure = null, int? InputTokens = null, string? Output = null,
    AiTokenUsage? Usage = null, TimeSpan? RetryAfter = null);
