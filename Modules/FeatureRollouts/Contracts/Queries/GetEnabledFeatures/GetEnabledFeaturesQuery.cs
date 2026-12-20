using FoodDiary.Application.Contracts.Common.Abstractions.Messaging;
using FoodDiary.Results;

namespace FoodDiary.Modules.FeatureRollouts.Contracts.Queries.GetEnabledFeatures;

public sealed record GetEnabledFeaturesQuery(Guid? UserId)
    : IQuery<Result<IReadOnlySet<string>>>, IUserRequest;
