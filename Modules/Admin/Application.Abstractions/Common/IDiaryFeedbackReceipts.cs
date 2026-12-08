using FoodDiary.Modules.Users.Domain.Contracts.ValueObjects.Ids;

namespace FoodDiary.Modules.Admin.Application.Abstractions.Common;

public interface IDiaryFeedbackReceipts {
    Task<bool> ContainsAsync(UserId userId, CancellationToken cancellationToken);
    Task<IReadOnlyList<UserId>> GetRequestedUserIdsAsync(IReadOnlyList<UserId> userIds, CancellationToken cancellationToken);
    Task<bool> TryRecordAsync(UserId userId, DateTime queuedAtUtc, CancellationToken cancellationToken);
}
