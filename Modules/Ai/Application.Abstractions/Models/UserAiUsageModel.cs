namespace FoodDiary.Modules.Ai.Application.Abstractions.Models;

public sealed record UserAiUsageModel(
    long InputLimit,
    long OutputLimit,
    long InputUsed,
    long OutputUsed,
    DateTime ResetAtUtc,
    long InputReserved,
    long OutputReserved,
    long InputEstimated,
    long OutputEstimated) {
    public long InputRemaining => Math.Max(0, InputLimit - InputUsed - InputEstimated - InputReserved);
    public long OutputRemaining => Math.Max(0, OutputLimit - OutputUsed - OutputEstimated - OutputReserved);
}
