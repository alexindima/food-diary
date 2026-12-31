namespace FoodDiary.Modules.Fasting.Application.Abstractions.Models;

public sealed record CompletedFastReadModel(DateTime StartedAtUtc, DateTime EndedAtUtc);
