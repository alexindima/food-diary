namespace FoodDiary.Modules.Users.Contracts.Models;

public sealed record UserSubscriptionAccess(bool Granted, DateTime? EndsAtUtc);
