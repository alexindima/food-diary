using FoodDiary.Modules.Admin.Application.Abstractions.Models;
using FoodDiary.Modules.Users.Domain.Contracts.ValueObjects.Ids;

namespace FoodDiary.Modules.Admin.Application.Abstractions.Common;

public interface IAdminUserDiaryActivityReader {
    Task<AdminUserDiaryActivity> GetAsync(UserId userId, CancellationToken cancellationToken);

    Task<IReadOnlyList<UserId>> GetFeedbackCandidateIdsAsync(
        DateTime registeredSinceUtc,
        DateTime inactiveThroughUtc,
        int minimumActiveDays,
        CancellationToken cancellationToken);

    Task<AdminDiaryFeedbackAccount?> GetFeedbackAccountAsync(UserId userId, CancellationToken cancellationToken);

    Task<IReadOnlyList<AdminDiaryFeedbackAccount>> GetContactableFeedbackAccountsAsync(
        IReadOnlyList<UserId> candidateIds, int limit, CancellationToken cancellationToken);
}
