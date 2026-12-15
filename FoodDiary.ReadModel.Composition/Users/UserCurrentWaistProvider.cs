using FoodDiary.Infrastructure.Persistence;
using FoodDiary.Modules.BodyMetrics.Domain.Entities.Tracking;
using FoodDiary.Modules.BodyMetrics.Domain.ValueObjects.Ids;
using FoodDiary.Modules.Users.Contracts.Common;
using FoodDiary.Modules.Users.Domain.Contracts.ValueObjects.Ids;
using Microsoft.EntityFrameworkCore;

namespace FoodDiary.ReadModel.Composition.Users;

public sealed class UserCurrentWaistProvider(ICompositionReadContext context) : IUserCurrentWaistProvider {
    public async Task<double?> GetCurrentWaistAsync(UserId userId, DateOnly asOf, StagedBodyMeasurement? staged, CancellationToken cancellationToken = default) {
        var cutoff = asOf.ToDateTime(TimeOnly.MinValue, DateTimeKind.Utc);
        IQueryable<WaistEntry> entries = context.WaistEntries.AsNoTracking()
            .Where(entry => entry.UserId == userId && entry.Date <= cutoff);
        double? fallback = null;
        if (staged is not null) {
            var id = new WaistEntryId(staged.EntryId);
            entries = entries.Where(entry => entry.Id != id);
            if (staged.Day <= asOf) {
                var day = staged.Day.ToDateTime(TimeOnly.MinValue, DateTimeKind.Utc);
                entries = entries.Where(entry => entry.Date > day);
                fallback = staged.Value;
            }
        }

        return await entries
            .OrderByDescending(entry => entry.Date)
            .ThenByDescending(entry => entry.CreatedOnUtc)
            .Select(entry => (double?)entry.CircumferenceCm)
            .FirstOrDefaultAsync(cancellationToken) ?? fallback;
    }
}
