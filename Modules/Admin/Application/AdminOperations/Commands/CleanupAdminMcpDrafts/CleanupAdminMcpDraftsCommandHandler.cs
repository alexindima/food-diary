using FoodDiary.Mediator;
using FoodDiary.Modules.Admin.Application.Abstractions.Common;
using FoodDiary.Modules.Admin.Contracts.Commands.CleanupAdminMcpDrafts;

namespace FoodDiary.Modules.Admin.Application.AdminOperations.Commands.CleanupAdminMcpDrafts;

public sealed class CleanupAdminMcpDraftsCommandHandler(IAdminMcpOperationRepository operations)
    : IRequestHandler<CleanupAdminMcpDraftsCommand, int> {
    public async Task<int> Handle(CleanupAdminMcpDraftsCommand request, CancellationToken cancellationToken) {
        ArgumentOutOfRangeException.ThrowIfNegativeOrZero(request.BatchSize, nameof(request));
        ArgumentOutOfRangeException.ThrowIfGreaterThan(request.BatchSize, 1000, nameof(request));
        ArgumentOutOfRangeException.ThrowIfNegativeOrZero(request.MaxBatches, nameof(request));
        ArgumentOutOfRangeException.ThrowIfGreaterThan(request.MaxBatches, 100, nameof(request));

        DateTimeOffset cutoff = request.ExpiredOnOrBeforeUtc.ToUniversalTime();
        int deleted = 0;
        for (int batch = 0; batch < request.MaxBatches; batch++) {
            cancellationToken.ThrowIfCancellationRequested();
            int count = await operations.DeleteExpiredDraftBatchAsync(cutoff, request.BatchSize, cancellationToken);
            deleted += count;
            if (count < request.BatchSize) {
                break;
            }
        }
        return deleted;
    }
}
