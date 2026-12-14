using FoodDiary.Presentation.Api.Filters;

namespace FoodDiary.Web.Api.IntegrationTests.TestInfrastructure;

// Complete times out after the HTTP action commits. The actual in-memory store keeps its processing lease.
[ExcludeFromCodeCoverage]
internal sealed class TimeoutCompletionStore : IIdempotencyStore {
    private readonly InMemoryIdempotencyStore _store = new(TimeProvider.System);

    public bool ForceBusy { get; set; }
    public int CompletionAttempts { get; private set; }
    public int ActiveLeaseHits { get; private set; }
    public string? OriginalResponse { get; private set; }
    public string? OriginalLocation { get; private set; }

    public async Task<IdempotencyReservation> ReserveAsync(
        string key, string requestHash, TimeSpan responseTtl, TimeSpan processingTtl, CancellationToken cancellationToken = default) {
        if (ForceBusy) {
            return new IdempotencyReservation.InProgress();
        }
        IdempotencyReservation reservation = await _store.ReserveAsync(key, requestHash, responseTtl, processingTtl, cancellationToken);
        if (reservation is IdempotencyReservation.InProgress) {
            ActiveLeaseHits++;
        }
        return reservation;
    }

    public Task<bool> RenewAsync(string key, string requestHash, string ownerToken, TimeSpan processingTtl, CancellationToken cancellationToken = default) =>
        _store.RenewAsync(key, requestHash, ownerToken, processingTtl, cancellationToken);

    public Task<bool> CompleteAsync(string key, string requestHash, string ownerToken, int statusCode, string? body, string? location,
        TimeSpan responseTtl, DateTimeOffset? replayUntilUtc = null, CancellationToken cancellationToken = default) {
        CompletionAttempts++;
        OriginalResponse = body;
        OriginalLocation = location;
        throw new TimeoutException("Completion did not reach the cache.");
    }

    public Task ReleaseAsync(string key, string requestHash, string ownerToken, CancellationToken cancellationToken = default) =>
        _store.ReleaseAsync(key, requestHash, ownerToken, cancellationToken);
}
