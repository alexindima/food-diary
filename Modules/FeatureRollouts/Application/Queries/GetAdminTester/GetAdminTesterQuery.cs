using FoodDiary.Application.Contracts.Common.Abstractions.Messaging;
using FoodDiary.Results;

namespace FoodDiary.Modules.FeatureRollouts.Application.Queries.GetAdminTester;

public sealed record GetAdminTesterQuery(Guid UserId)
    : IQuery<Result<bool>>;
