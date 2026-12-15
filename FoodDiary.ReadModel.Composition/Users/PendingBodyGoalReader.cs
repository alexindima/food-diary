using System.Runtime.CompilerServices;
using FoodDiary.Infrastructure.Persistence;
using FoodDiary.Modules.Users.Contracts.Common;
using FoodDiary.Modules.Users.Domain.Contracts.Privacy;
using FoodDiary.Modules.Users.Domain.Contracts.ValueObjects.Ids;
using FoodDiary.Modules.Users.Domain.Entities;
using FoodDiary.Modules.Users.Domain.Enums;
using Microsoft.EntityFrameworkCore;

namespace FoodDiary.ReadModel.Composition.Users;

public sealed class PendingBodyGoalReader(ICompositionReadContext context) : IPendingBodyGoalReader {
    private const int PageSize = 128;

    public async IAsyncEnumerable<Guid> GetDueUserIdsAsync(
        DateTime nowUtc, [EnumeratorCancellation] CancellationToken cancellationToken = default) {
        // Read the oldest eligible day for discovery only. Resolve the latest value under the owner's lock.
        // No lower bound: a missed run must not strand a target after a restart.
        DateTime latestDay = nowUtc.AddHours(14).Date;
        Candidate? after = null;
        while (true) {
            IQueryable<User> users = context.Users.AsNoTracking().Where(user => user.IsActive && user.DeletedAt == null &&
                user.HealthConsentAcceptedAtUtc != null && user.HealthConsentNoticeVersion == PrivacyNoticeVersions.Current);
            if (after is not null) {
                users = users.Where(user => EF.Functions.GreaterThan(
                    ValueTuple.Create(user.CreatedOnUtc, user.Id), ValueTuple.Create(after.CreatedOnUtc, after.Id)));
            }

            List<Candidate> page = await users
                .Select(user => new {
                    user.Id,
                    user.CreatedOnUtc,
                    user.Preferences.TimeZoneId,
                    Weight = user.NutritionProfile.DesiredWeightKg != null &&
                        !user.WeightGoals.Any(goal => goal.Status == WeightGoalStatus.Active)
                        ? context.WeightEntries.AsNoTracking().Where(entry => entry.UserId == user.Id).Min(entry => (DateTime?)entry.Date)
                        : null,
                    Waist = user.NutritionProfile.DesiredWaistCm != null &&
                        !user.WaistGoals.Any(goal => goal.Status == WaistGoalStatus.Active)
                        ? context.WaistEntries.AsNoTracking().Where(entry => entry.UserId == user.Id).Min(entry => (DateTime?)entry.Date)
                        : null,
                })
                .Where(item => item.Weight <= latestDay || item.Waist <= latestDay)
                .OrderBy(item => item.CreatedOnUtc)
                .ThenBy(item => item.Id)
                .Take(PageSize)
                .Select(item => new Candidate(item.CreatedOnUtc, item.Id, item.TimeZoneId, item.Weight, item.Waist))
                .ToListAsync(cancellationToken);

            foreach (Candidate item in page) {
                cancellationToken.ThrowIfCancellationRequested();
                var today = UserCalendar.DateAt(nowUtc, item.TimeZoneId).ToDateTime(TimeOnly.MinValue, DateTimeKind.Utc);
                if (item.Weight <= today || item.Waist <= today) {
                    yield return item.Id.Value;
                }
            }
            if (page.Count < PageSize) {
                yield break;
            }
            after = page[^1];
        }
    }

    private sealed record Candidate(DateTime CreatedOnUtc, UserId Id, string? TimeZoneId, DateTime? Weight, DateTime? Waist);
}
