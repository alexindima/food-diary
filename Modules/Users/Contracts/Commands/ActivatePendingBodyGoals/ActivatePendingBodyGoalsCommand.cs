using FoodDiary.Application.Contracts.Common.Abstractions.Messaging;
using FoodDiary.Mediator;

namespace FoodDiary.Modules.Users.Contracts.Commands.ActivatePendingBodyGoals;

public sealed record ActivatePendingBodyGoalsCommand(Guid UserId) : IRequest<bool>, IAtomicCommand;
