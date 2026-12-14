using FoodDiary.Presentation.Api.Filters;

namespace FoodDiary.Web.Api.IntegrationTests.TestInfrastructure;

// Simulates an empty cache after a lost completion, so only database state can prevent a second write.
[ExcludeFromCodeCoverage]
internal sealed class LosingCompletionStore : IIdempotencyStore {
    private int _loseNext;
    private TaskCompletionSource? _bothReserved;
    private int _arrivals;

    public (int StatusCode, string? Body, string? Location) LostResponse { get; private set; }

    public void LoseNextCompletion() => Interlocked.Exchange(ref _loseNext, 1);

    public void RequireConcurrentPair() => _bothReserved = new TaskCompletionSource(TaskCreationOptions.RunContinuationsAsynchronously);

    public async Task<IdempotencyReservation> ReserveAsync(
        string key, string requestHash, TimeSpan responseTtl, TimeSpan processingTtl, CancellationToken cancellationToken = default) {
        if (_bothReserved is { } barrier) {
            if (Interlocked.Increment(ref _arrivals) == 2) {
                barrier.TrySetResult();
            }
            await barrier.Task.WaitAsync(TimeSpan.FromSeconds(15), cancellationToken).ConfigureAwait(false);
        }
        return new IdempotencyReservation.Acquired(Guid.NewGuid().ToString("N"));
    }

    public Task<bool> RenewAsync(string key, string requestHash, string ownerToken, TimeSpan processingTtl, CancellationToken cancellationToken = default) => Task.FromResult(true);
    public Task<bool> CompleteAsync(string key, string requestHash, string ownerToken, int statusCode, string? body, string? location, TimeSpan responseTtl, DateTimeOffset? replayUntilUtc = null, CancellationToken cancellationToken = default) {
        if (Interlocked.Exchange(ref _loseNext, 0) == 0) {
            return Task.FromResult(true);
        }
        LostResponse = (statusCode, body, location);
        return Task.FromResult(false);
    }
    public Task ReleaseAsync(string key, string requestHash, string ownerToken, CancellationToken cancellationToken = default) => Task.CompletedTask;
}
