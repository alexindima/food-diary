using FoodDiary.Modules.Fasting.Domain.Enums;

namespace FoodDiary.Modules.Fasting.Application.Abstractions.Models;

public sealed record FastingOutcomeReadModel(
    DateTime StartedAtUtc,
    DateTime? EndedAtUtc,
    FastingOccurrenceKind Kind,
    FastingOccurrenceStatus Status,
    int? TargetHours,
    DateTime? CheckInAtUtc);
