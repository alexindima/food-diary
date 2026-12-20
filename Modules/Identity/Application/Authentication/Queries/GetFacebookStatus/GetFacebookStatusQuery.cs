using FoodDiary.Application.Contracts.Common.Abstractions.Messaging;
using FoodDiary.Results;
using FoodDiary.Modules.Users.Domain.Contracts.ValueObjects.Ids;

namespace FoodDiary.Modules.Identity.Application.Authentication.Queries.GetFacebookStatus;

public sealed record GetFacebookStatusQuery(UserId UserId) : IQuery<Result<FacebookStatusModel>>;
