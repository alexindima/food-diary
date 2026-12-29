namespace FoodDiary.Modules.Ai.Contracts.Assistant;

public sealed record AssistantReply(
    string? Failure,
    string? Text = null,
    string? SuggestedMemory = null,
    string? SuggestedExperiment = null,
    AssistantAction? Action = null,
    long? CostMicrousd = null,
    int? InputTokens = null,
    int? OutputTokens = null,
    string? PromptVersion = null,
    bool AmbiguousCharge = false,
    bool OffTopic = false,
    string? SuggestedReply = null);
