using FoodDiary.Modules.Users.Domain.Contracts.ValueObjects.Ids;

namespace FoodDiary.Modules.Notifications.Application.Abstractions.Common;

public readonly record struct PersonalReminderKey(UserId UserId, string Type, string ReferenceId);
