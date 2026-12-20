using FoodDiary.Modules.FeatureRollouts.Application.Abstractions.Common;
using FoodDiary.Modules.FeatureRollouts.Application.Models;
using FoodDiary.Modules.FeatureRollouts.Domain.Entities;
using FoodDiary.Modules.Users.Domain.Contracts.ValueObjects.Ids;
using Microsoft.EntityFrameworkCore;

namespace FoodDiary.Modules.FeatureRollouts.Infrastructure.Persistence;

internal sealed class FeatureRolloutWriter(FeatureRolloutsDbContext context, IFeatureRolloutReader reader) : IFeatureRolloutWriter {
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

    internal static Task LockTesterAsync(FeatureRolloutsDbContext context, Guid userId, CancellationToken cancellationToken) =>
        LockAsync(context, $"feature-tester:{userId:N}", cancellationToken);

    private static Task LockAsync(FeatureRolloutsDbContext context, string key, CancellationToken cancellationToken) {
        if (context.Database.CurrentTransaction is null) {
            throw new InvalidOperationException("Feature rollout changes require an active transaction.");
        }
        // The first edit has no row to lock. Read the previous state only after the preceding writer commits.
        return context.Database.ExecuteSqlAsync($"SELECT pg_advisory_xact_lock(hashtextextended({key}, 0))", cancellationToken);
    }
}
