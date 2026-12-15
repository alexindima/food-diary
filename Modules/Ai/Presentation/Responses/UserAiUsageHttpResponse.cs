namespace FoodDiary.Modules.Ai.Presentation.Responses;

public sealed record UserAiUsageHttpResponse(
    long InputLimit,
    long OutputLimit,
    long InputUsed,
    long OutputUsed,
    DateTime ResetAtUtc,
    long InputReserved,
    long OutputReserved,
    long InputEstimated,
    long OutputEstimated,
    long InputRemaining,
    long OutputRemaining);
