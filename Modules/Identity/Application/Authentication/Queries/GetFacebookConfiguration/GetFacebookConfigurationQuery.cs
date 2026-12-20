using FoodDiary.Application.Contracts.Common.Abstractions.Messaging;
using FoodDiary.Results;

namespace FoodDiary.Modules.Identity.Application.Authentication.Queries.GetFacebookConfiguration;

public sealed record GetFacebookConfigurationQuery : IQuery<Result<bool>>;
