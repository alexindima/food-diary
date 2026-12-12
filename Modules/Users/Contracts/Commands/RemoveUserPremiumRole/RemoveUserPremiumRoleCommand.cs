using FoodDiary.Application.Contracts.Common.Abstractions.Messaging;
using FoodDiary.Modules.Users.Domain.Contracts.ValueObjects.Ids;
using FoodDiary.Mediator;

namespace FoodDiary.Modules.Users.Contracts.Commands.RemoveUserPremiumRole;

public sealed record RemoveUserPremiumRoleCommand(
    UserId UserId) : IRequest<Unit>, IRequiresTransaction;
