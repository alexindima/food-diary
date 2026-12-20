namespace FoodDiary.Modules.Identity.Application.Authentication.Models;

public sealed record PasskeyModel(Guid Id, string Name, DateTime CreatedAtUtc, DateTime? LastUsedAtUtc);
