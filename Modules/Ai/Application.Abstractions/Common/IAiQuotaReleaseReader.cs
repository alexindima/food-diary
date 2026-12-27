namespace FoodDiary.Modules.Ai.Application.Abstractions.Common;

public interface IAiQuotaReleaseReader {
    Task<bool> WasReleasedAsync(string requestId, CancellationToken cancellationToken);
}
