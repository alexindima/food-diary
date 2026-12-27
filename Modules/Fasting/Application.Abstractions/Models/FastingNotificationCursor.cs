using FoodDiary.Modules.Fasting.Domain.ValueObjects.Ids;

namespace FoodDiary.Modules.Fasting.Application.Abstractions.Models;

public sealed record FastingNotificationCursor(DateTime StartedAtUtc, FastingOccurrenceId Id);
