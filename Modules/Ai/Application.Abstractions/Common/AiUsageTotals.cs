namespace FoodDiary.Modules.Ai.Application.Abstractions.Common;

public sealed record AiUsageTotals(
    long InputTokens,
    long OutputTokens) {
    public long ReservedInputTokens { get; init; }
    public long ReservedOutputTokens { get; init; }
    public long EstimatedInputTokens { get; init; }
    public long EstimatedOutputTokens { get; init; }
}
