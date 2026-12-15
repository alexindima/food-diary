using FoodDiary.Results;
using FoodDiary.Application.Contracts.Common.Abstractions.Messaging;

namespace FoodDiary.Modules.Notifications.Application.Commands.RemoveWebPushSubscription;

public sealed record RemoveWebPushSubscriptionCommand(Guid? UserId, string Endpoint, string ExpectedRevision) : ICommand<Result>, IAtomicCommand, IUserRequest;
