namespace FoodDiary.Application.Contracts.Common.Abstractions.Persistence;

/// <summary>Bounds local persistence after a provider has confirmed a side effect, independently of the client connection.</summary>
public static class ProviderCommitDeadline {
    public static CancellationTokenSource Start() => new(TimeSpan.FromSeconds(15));
}
