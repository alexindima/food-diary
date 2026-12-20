using FoodDiary.Modules.Admin.Application.Abstractions.Common;
using FoodDiary.Modules.Admin.Application.Models;
using FoodDiary.Modules.Admin.Domain.Entities;
using FoodDiary.Modules.Users.Domain.Contracts.ValueObjects.Ids;
using Microsoft.EntityFrameworkCore;

namespace FoodDiary.Modules.Admin.Infrastructure.Persistence;

internal sealed class FeatureRolloutWriter(AdminDbContext context, IFeatureRolloutReader reader) : IFeatureRolloutWriter {
    public async Task<bool?> SetTesterAsync(Guid userId, bool isTester, CancellationToken cancellationToken) {
        await LockTesterAsync(context, userId, cancellationToken);
        bool? previous = await reader.GetTesterAsync(userId, cancellationToken);
        if (previous is null || previous == isTester) {
            return previous;
        }

        var tester = new FeatureTester(new UserId(userId));
        if (isTester) {
            context.FeatureTesters.Add(tester);
        } else {
            context.FeatureTesters.Remove(tester);
        }
        return previous;
    }

    public async Task<string> SetModeAsync(string key, string mode, CancellationToken cancellationToken) {
        await LockAsync(context, $"feature-rollout:{key}", cancellationToken);
        FeatureRollout? setting = await context.FeatureRollouts.AsTracking()
            .SingleOrDefaultAsync(item => item.Key == key, cancellationToken);
        string previous = setting?.Mode ?? AdminFeatureModel.Off;
        if (string.Equals(previous, mode, StringComparison.Ordinal)) {
            return previous;
        }

        if (setting is null) {
            context.FeatureRollouts.Add(new FeatureRollout(key, mode));
        } else {
            setting.SetMode(mode);
        }
        return previous;
    }

    internal static Task LockTesterAsync(AdminDbContext context, Guid userId, CancellationToken cancellationToken) =>
        LockAsync(context, $"feature-tester:{userId:N}", cancellationToken);

    private static Task LockAsync(AdminDbContext context, string key, CancellationToken cancellationToken) {
        if (context.Database.CurrentTransaction is null) {
            throw new InvalidOperationException("Feature rollout changes require an active transaction.");
        }
        // The first edit has no row to lock. Read the previous state only after the preceding writer commits.
        return context.Database.ExecuteSqlAsync($"SELECT pg_advisory_xact_lock(hashtextextended({key}, 0))", cancellationToken);
    }
}
