using FoodDiary.Application.Contracts.Common.Validation;
using FoodDiary.Modules.Users.Domain.Contracts.ValueObjects;
using FoodDiary.Modules.Users.Domain.Contracts.ValueObjects.Ids;
using FoodDiary.Modules.Users.Domain.Entities;
using Microsoft.EntityFrameworkCore;

namespace FoodDiary.Modules.Users.Infrastructure.Persistence.Users;

public sealed partial class UserProfileProjectionService {
    public async Task<IReadOnlyDictionary<DateOnly, UserDailyGoals>> GetDailyGoalsAsync(
        UserId userId, IReadOnlyCollection<DateOnly> dates, CancellationToken cancellationToken) {
        ArgumentOutOfRangeException.ThrowIfGreaterThan(dates.Count, PaginationPolicy.MaxPageSize, nameof(dates));
        if (dates.Count == 0) {
            return new Dictionary<DateOnly, UserDailyGoals>();
        }
        if (synchronizeTransactionAsync is not null) {
            await synchronizeTransactionAsync(cancellationToken);
        }

        // A filtered diary page can span years. Read only the last applicable revision for each requested date.
        DateOnly[] days = [.. dates.Distinct()];
        List<UserGoalRevision> rows = await AccessibleUsers.Where(user => user.Id == userId)
            .SelectMany(user => user.NutritionProfile.GoalHistory.Where(revision =>
                days.Select(day => user.NutritionProfile.GoalHistory
                    .Where(other => other.EffectiveFrom <= day)
                    .Max(other => other.Revision)).Contains(revision.Revision)))
            .AsNoTracking()
            .ToListAsync(cancellationToken);
        UserGoalTimeline history = ToGoalTimeline(rows);
        var result = new Dictionary<DateOnly, UserDailyGoals>(days.Length);
        foreach (DateOnly day in days) {
            if (history.GetGoalsForDate(day) is { } goals) {
                result.Add(day, goals);
            }
        }
        return result;
    }

    private async Task<UserGoalTimeline> ReadGoalHistoryAsync(UserId userId, DateOnly from, DateOnly to, CancellationToken cancellationToken) {
        List<UserGoalRevision> revisions = await GetGoalHistoryQuery(userId, from, to)
            .AsNoTracking()
            .ToListAsync(cancellationToken);
        return ToGoalTimeline(revisions);
    }

    private static bool IsValidGoalRange(DateOnly from, DateOnly to) => to >= from && to.DayNumber - from.DayNumber <= 366;

    private IQueryable<UserGoalRevision> GetGoalHistoryQuery(UserId userId, DateOnly from, DateOnly to) {
        if (!IsValidGoalRange(from, to)) {
            throw new ArgumentOutOfRangeException(nameof(to), "Goal history requires an ordered calendar range of at most 367 days.");
        }

        IQueryable<UserGoalRevision> revisions = AccessibleUsers.AsNoTracking().Where(user => user.Id == userId)
            .SelectMany(user => user.NutritionProfile.GoalHistory).AsNoTracking();
        // Select the baseline and the final change for each in-range day in one bounded query.
        return revisions.Where(revision =>
                (revision.EffectiveFrom <= from && revision.Revision == revisions
                    .Where(other => other.EffectiveFrom <= from).Max(other => (long?)other.Revision)) ||
                (revision.EffectiveFrom > from && revision.EffectiveFrom <= to && revision.Revision == revisions
                    .Where(other => other.EffectiveFrom == revision.EffectiveFrom).Max(other => other.Revision)))
            .OrderBy(revision => revision.EffectiveFrom > from)
            .ThenBy(revision => revision.Revision);
    }

    private static UserGoalTimeline ToGoalTimeline(IEnumerable<UserGoalRevision> revisions) =>
        new([.. revisions.Select(revision => new UserGoalVersion(revision.Revision, revision.EffectiveFrom, revision.ToDailyGoals()))]);
}
