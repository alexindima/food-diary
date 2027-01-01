using FoodDiary.Application.Contracts.Common.Abstractions.Messaging;
using FoodDiary.Results;

namespace FoodDiary.Modules.Notifications.Application.Commands.MarkAllNotificationsRead;

public record MarkAllNotificationsReadCommand(Guid? UserId, string? Snapshot = null, string? Category = null)
    : ICommand<Result>, IUserRequest;
