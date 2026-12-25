using FoodDiary.Application.Contracts.Common.Abstractions.Messaging;
using FoodDiary.Mediator;

namespace FoodDiary.Modules.Notifications.Contracts.Commands.SendPersonalReminders;

public sealed record SendPersonalRemindersCommand : IRequest<int>, IIndependentlyCommittedRequest;
