using FoodDiary.Modules.Admin.Application.Abstractions.Common;
using FoodDiary.Modules.Users.Domain.Contracts.ValueObjects.Ids;

namespace FoodDiary.Modules.Admin.Application.Services;

internal static class AdminDiaryFeedbackCandidateCriteria {
    internal static Task<IReadOnlyList<UserId>> GetActivityQualifiedIdsAsync(
        IAdminUserDiaryActivityReader reader, DateTime nowUtc, CancellationToken cancellationToken) =>
        reader.GetFeedbackCandidateIdsAsync(nowUtc.AddDays(-30), nowUtc.AddDays(-7), minimumActiveDays: 2, cancellationToken);
}
