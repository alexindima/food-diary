namespace FoodDiary.Modules.Fasting.Contracts.Read.Models;

public sealed record CompletedFastModel(DateTime StartedAtUtc, DateTime EndedAtUtc);
