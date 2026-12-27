using FoodDiary.Modules.Users.Domain.Contracts.ValueObjects.Ids;

namespace FoodDiary.Modules.Admin.Application.Abstractions.Common;

public interface IDiaryFeedbackReceipts {
    Task<bool> ContainsAsync(UserId userId, CancellationToken cancellationToken);
    Task<bool> TryRecordAsync(UserId userId, DateTime queuedAtUtc, CancellationToken cancellationToken);
}
