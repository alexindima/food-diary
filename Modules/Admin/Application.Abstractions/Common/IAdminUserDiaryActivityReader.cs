using FoodDiary.Modules.Admin.Application.Abstractions.Models;
using FoodDiary.Modules.Users.Domain.Contracts.ValueObjects.Ids;

namespace FoodDiary.Modules.Admin.Application.Abstractions.Common;

public interface IAdminUserDiaryActivityReader {
    Task<AdminUserDiaryActivity> GetAsync(UserId userId, CancellationToken cancellationToken);

    Task<AdminDiaryFeedbackAccount?> FindFeedbackAccountAsync(
        string email, DateTime nowUtc, CancellationToken cancellationToken);

    Task<IReadOnlyList<AdminDiaryFeedbackAccount>> GetFeedbackCandidatesAsync(
        AdminDiaryFeedbackCriteria criteria, int limit, CancellationToken cancellationToken);
}
