using FoodDiary.Mediator;
using FoodDiary.Modules.Billing.Contracts.Models;

namespace FoodDiary.Modules.Billing.Contracts.Queries.GetUserPremiumForSupport;

public sealed record GetUserPremiumForSupportQuery(Guid UserId) : IRequest<UserPremiumSupportModel?>;
