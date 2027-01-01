using FoodDiary.Application.Contracts.Common.Abstractions.Messaging;
using FoodDiary.Modules.Notifications.Application.Models;
using FoodDiary.Results;

namespace FoodDiary.Modules.Notifications.Application.Queries.GetUnreadCount;

public record GetUnreadCountQuery(Guid? UserId) : IQuery<Result<NotificationCountModel>>, IUserRequest;
