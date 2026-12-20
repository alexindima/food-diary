using FoodDiary.Infrastructure.Persistence;
using FoodDiary.Modules.FeatureRollouts.Application.Abstractions.Common;
using FoodDiary.Modules.FeatureRollouts.Application.Abstractions.Models;
using FoodDiary.Modules.Users.Domain.Contracts.ValueObjects.Ids;
using Microsoft.EntityFrameworkCore;

namespace FoodDiary.ReadModel.Composition.FeatureRollouts;

internal sealed class FeatureRolloutReader(ICompositionReadContext context) : IFeatureRolloutReader {
    public async Task<FeatureRolloutSnapshot?> ReadAsync(
        Guid userId, IReadOnlyCollection<string> keys, CancellationToken cancellationToken) {
        var id = new UserId(userId);
        var snapshot = await context.Users.AsNoTracking().AsSingleQuery()
            .Where(user => user.Id == id && user.IsActive && user.DeletedAt == null)
            .Select(user => new {
                IsTester = context.FeatureTesters.AsNoTracking().Any(tester => tester.UserId == user.Id),
                Modes = context.FeatureRollouts.AsNoTracking().Where(setting => keys.Contains(setting.Key))
                    .Select(setting => new { setting.Key, setting.Mode }).ToList(),
            }).SingleOrDefaultAsync(cancellationToken);

        return snapshot is null
            ? null
            : new FeatureRolloutSnapshot(snapshot.IsTester,
                snapshot.Modes.ToDictionary(setting => setting.Key, setting => setting.Mode, StringComparer.Ordinal));
    }

    public Task<bool?> GetTesterAsync(Guid userId, CancellationToken cancellationToken) {
        var id = new UserId(userId);
        return context.Users.AsNoTracking()
            .Where(user => user.Id == id && user.DeletedAt == null)
            .Select(user => (bool?)context.FeatureTesters.AsNoTracking().Any(tester => tester.UserId == user.Id))
            .SingleOrDefaultAsync(cancellationToken);
    }
}
