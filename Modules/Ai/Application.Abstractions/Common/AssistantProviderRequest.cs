namespace FoodDiary.Modules.Ai.Application.Abstractions.Common;

public sealed record AssistantProviderRequest(string Instructions, string Data, Func<CancellationToken, Task<bool>> CanTransferAsync);
