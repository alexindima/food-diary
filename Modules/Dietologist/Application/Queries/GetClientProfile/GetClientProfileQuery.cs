using FoodDiary.Application.Contracts.Common.Abstractions.Messaging;
using FoodDiary.Modules.Dietologist.Application.Models;
using FoodDiary.Results;

namespace FoodDiary.Modules.Dietologist.Application.Queries.GetClientProfile;

public sealed record GetClientProfileQuery(
    Guid? UserId,
    Guid ClientUserId) : IQuery<Result<ClientProfileModel>>, IUserRequest;
