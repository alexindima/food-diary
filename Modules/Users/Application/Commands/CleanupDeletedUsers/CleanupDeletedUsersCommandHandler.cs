using FoodDiary.Mediator;
using FoodDiary.Modules.Users.Application.Abstractions.Common;
using FoodDiary.Modules.Users.Application.Abstractions.Models;
using FoodDiary.Modules.Users.Contracts.Commands.CleanupDeletedUsers;

namespace FoodDiary.Modules.Users.Application.Commands.CleanupDeletedUsers;

public sealed class CleanupDeletedUsersCommandHandler(IUserCleanupService cleanup) : IRequestHandler<CleanupDeletedUsersCommand, UserCleanupResult> {
    public async Task<UserCleanupResult> Handle(CleanupDeletedUsersCommand request, CancellationToken cancellationToken) {
        ArgumentOutOfRangeException.ThrowIfNegativeOrZero(request.BatchSize, nameof(request));
        UserCleanupCursor? after = null;
        int removed = 0;
        int skipped = 0;
        int failed = 0;
        while (true) {
            cancellationToken.ThrowIfCancellationRequested();
            UserCleanupBatch batch = await cleanup.CleanupDeletedUsersAsync(
                request.OlderThanUtc, request.BatchSize, request.ReassignUserId, after, cancellationToken);
            cancellationToken.ThrowIfCancellationRequested();
            removed = checked(removed + batch.RemovedCount);
            skipped = checked(skipped + batch.SkippedCount);
            failed = checked(failed + batch.FailedCount);
            if (batch.LastExamined is null) {
                return new UserCleanupResult(removed, skipped, failed);
            }
            after = batch.LastExamined;
        }
    }
}
