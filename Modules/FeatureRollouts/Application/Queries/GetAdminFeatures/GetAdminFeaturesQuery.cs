using FoodDiary.Application.Contracts.Common.Abstractions.Messaging;
using FoodDiary.Modules.FeatureRollouts.Application.Models;
using FoodDiary.Results;

namespace FoodDiary.Modules.FeatureRollouts.Application.Queries.GetAdminFeatures;

public sealed record GetAdminFeaturesQuery(Guid ActorUserId)
    : IQuery<Result<IReadOnlyList<AdminFeatureModel>>>;
