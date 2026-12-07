using FoodDiary.Modules.Users.Domain.Contracts.ValueObjects.Ids;

namespace FoodDiary.Modules.Admin.PersistenceModel;

public sealed class DiaryFeedbackReceipt {
    public required UserId UserId { get; init; }
    public required DateTime QueuedAtUtc { get; init; }
}
