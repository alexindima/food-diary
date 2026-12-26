using FoodDiary.Application.Contracts.Common.Abstractions.Messaging;
using FoodDiary.Mediator;
using FoodDiary.Results;

namespace FoodDiary.Modules.Notifications.Contracts.Commands.SendTestEmail;

public sealed record SendTestEmailCommand(Guid UserId) : IRequest<Result>, IExternalEffectRequest;
