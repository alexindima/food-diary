namespace FoodDiary.Modules.Ai.Contracts.Assistant;

// Reserve before admitting a turn. Pricing applies only to Luna, Standard processing,
// short context and the default cache lifetime. One unit is one millionth of a USD.
public static class AssistantBudget {
    public const string PriceVersion = "luna-standard-30m-20261229";
    public const string Model = "gpt-6-luna";
    public const int MaxInputTokens = 12_000;
    public const int MaxOutputTokens = 2_000;
    public const long ReservedMicrousd = 2_500;
}
