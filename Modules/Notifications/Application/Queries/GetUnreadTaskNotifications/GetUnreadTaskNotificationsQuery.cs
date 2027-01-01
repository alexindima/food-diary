using FoodDiary.Application.Contracts.Common.Abstractions.Messaging;
using FoodDiary.Results;

namespace FoodDiary.Modules.Notifications.Application.Queries.GetUnreadTaskNotifications;

public sealed record GetUnreadTaskNotificationsQuery(Guid? UserId, Guid TaskId)
    : IQuery<Result<IReadOnlyList<Guid>>>, IUserRequest;
