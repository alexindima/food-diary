using FoodDiary.Modules.Fasting.Domain.Enums;
using FoodDiary.Modules.Fasting.Domain.ValueObjects.Ids;

namespace FoodDiary.Modules.Fasting.Application.Abstractions.Models;

public sealed record FastingNotificationState(
    FastingOccurrenceId Id,
    DateTime StartedAtUtc,
    FastingOccurrenceKind Kind,
    int? TargetHours,
    int DurationRevision,
    bool HasCheckIn);
