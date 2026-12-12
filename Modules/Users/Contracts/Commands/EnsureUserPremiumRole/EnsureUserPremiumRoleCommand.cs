using FoodDiary.Application.Contracts.Common.Abstractions.Messaging;
using FoodDiary.Modules.Users.Domain.Contracts.ValueObjects.Ids;
using FoodDiary.Mediator;

namespace FoodDiary.Modules.Users.Contracts.Commands.EnsureUserPremiumRole;

public sealed record EnsureUserPremiumRoleCommand(
    UserId UserId,
    DateTime? AccessEndsAtUtc = null) : IRequest<Unit>, IRequiresTransaction;
