namespace FoodDiary.Modules.Users.Contracts.Common;

public interface IPendingBodyGoalReader {
    IAsyncEnumerable<Guid> GetDueUserIdsAsync(DateTime nowUtc, CancellationToken cancellationToken = default);
}
