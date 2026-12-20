using FoodDiary.Application.Contracts.Common.Abstractions.Messaging;
using FoodDiary.Modules.Admin.Application.Models;
using FoodDiary.Results;

namespace FoodDiary.Modules.Admin.Application.Queries.GetAdminFeatures;

public sealed record GetAdminFeaturesQuery(Guid ActorUserId)
    : IQuery<Result<IReadOnlyList<AdminFeatureModel>>>;
