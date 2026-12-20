using System.Collections.Frozen;
using FoodDiary.Application.Contracts.Common.Abstractions.Messaging;
using FoodDiary.Modules.FeatureRollouts.Application.Abstractions.Common;
using FoodDiary.Modules.FeatureRollouts.Application.Abstractions.Models;
using FoodDiary.Modules.FeatureRollouts.Application.Services;
using FoodDiary.Modules.FeatureRollouts.Contracts.Queries.GetEnabledFeatures;
using FoodDiary.Results;

namespace FoodDiary.Modules.FeatureRollouts.Application.Queries.GetEnabledFeatures;

public sealed class GetEnabledFeaturesQueryHandler(FeatureCatalog catalog, IFeatureRolloutReader reader)
    : IQueryHandler<GetEnabledFeaturesQuery, Result<IReadOnlySet<string>>> {
    public async Task<Result<IReadOnlySet<string>>> Handle(GetEnabledFeaturesQuery query, CancellationToken cancellationToken) {
        if (query.UserId is not Guid userId || userId == Guid.Empty || catalog.Keys.Count == 0) {
            return Result.Success<IReadOnlySet<string>>(FrozenSet<string>.Empty);
        }

        FeatureRolloutSnapshot? snapshot = await reader.ReadAsync(userId, catalog.Keys, cancellationToken);
        return Result.Success<IReadOnlySet<string>>(snapshot is null
            ? FrozenSet<string>.Empty
            : catalog.Resolve(snapshot.Modes)
                .Where(feature => feature.IsEnabled(snapshot.IsTester))
                .Select(feature => feature.Definition.Key)
                .ToHashSet(StringComparer.Ordinal));
    }
}
