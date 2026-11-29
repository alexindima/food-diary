namespace FoodDiary.Modules.Admin.Contracts.Models;

public sealed record AdminMcpUserModel(Guid UserId, string? Email, bool IsActive, DateTimeOffset? ManualPremiumEndsAtUtc);
