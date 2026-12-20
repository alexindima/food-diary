using FoodDiary.Application.Contracts.Common.Abstractions.Messaging;
using FoodDiary.Modules.Identity.Application.Authentication.Models;
using FoodDiary.Modules.Users.Domain.Contracts.ValueObjects.Ids;
using FoodDiary.Results;

namespace FoodDiary.Modules.Identity.Application.Authentication.Queries.GetPasskeys;

public sealed record GetPasskeysQuery(UserId UserId) : IQuery<Result<IReadOnlyList<PasskeyModel>>>;
