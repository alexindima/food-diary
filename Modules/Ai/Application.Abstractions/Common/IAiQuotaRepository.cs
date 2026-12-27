namespace FoodDiary.Modules.Ai.Application.Abstractions.Common;

public interface IAiQuotaRepository {
    Task<bool> WasReleasedAsync(string requestId, CancellationToken cancellationToken);

    Task<AiQuotaReservationStatus> ReserveAsync(
        AiQuotaReservationRequest request,
        CancellationToken cancellationToken = default);

    Task ReconcileAsync(
        string requestId,
        AiQuotaUsage usage,
        CancellationToken cancellationToken = default);

    Task ReleaseAsync(string requestId, CancellationToken cancellationToken = default);
}
