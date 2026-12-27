using FoodDiary.Application.Contracts.Common.Abstractions.Messaging;
using FoodDiary.Modules.Notifications.Application.Models;
using FoodDiary.Results;

namespace FoodDiary.Modules.Notifications.Application.Queries.GetNotificationOverview;

public sealed record GetNotificationOverviewQuery(Guid? UserId) : IQuery<Result<NotificationOverviewModel>>, IUserRequest;
