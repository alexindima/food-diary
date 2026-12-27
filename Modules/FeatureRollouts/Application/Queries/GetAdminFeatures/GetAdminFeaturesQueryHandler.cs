using FoodDiary.Application.Contracts.Common.Abstractions.Messaging;
using FoodDiary.Application.Contracts.Common.Abstractions.Results;
using FoodDiary.Modules.FeatureRollouts.Application.Abstractions.Common;
using FoodDiary.Modules.FeatureRollouts.Application.Abstractions.Models;
using FoodDiary.Modules.FeatureRollouts.Application.Models;
using FoodDiary.Modules.FeatureRollouts.Application.Services;
using FoodDiary.Modules.Users.Contracts.Common;
using FoodDiary.Modules.Users.Access.Contracts.Common.Validation;
using FoodDiary.Modules.Users.Domain.Contracts.ValueObjects.Ids;
using FoodDiary.Results;

namespace FoodDiary.Modules.FeatureRollouts.Application.Queries.GetAdminFeatures;

public sealed class GetAdminFeaturesQueryHandler(FeatureCatalog catalog, IFeatureRolloutReader reader)
    : IQueryHandler<GetAdminFeaturesQuery, Result<IReadOnlyList<AdminFeatureModel>>> {
    public async Task<Result<IReadOnlyList<AdminFeatureModel>>> Handle(GetAdminFeaturesQuery query, CancellationToken cancellationToken) {
        Result<UserId> actor = UserIdParser.Parse(query.ActorUserId, Errors.Validation.Invalid("actorUserId", "User id must not be empty."));
        if (actor.IsFailure) {
            return UserIdParser.ToFailure<IReadOnlyList<AdminFeatureModel>>(actor);
        }
        if (catalog.Keys.Count == 0) {
            return Result.Success<IReadOnlyList<AdminFeatureModel>>([]);
        }

        FeatureRolloutSnapshot? snapshot = await reader.ReadAsync(query.ActorUserId, catalog.Keys, cancellationToken);
        return snapshot is null
            ? Result.Failure<IReadOnlyList<AdminFeatureModel>>(UserErrors.NotFound(actor.Value))
            : Result.Success<IReadOnlyList<AdminFeatureModel>>([.. catalog.Resolve(snapshot.Modes)]);
    }
}
