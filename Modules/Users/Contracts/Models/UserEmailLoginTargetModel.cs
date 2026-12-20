using FoodDiary.Modules.Users.Domain.Contracts.ValueObjects.Ids;

namespace FoodDiary.Modules.Users.Contracts.Models;

/// <summary>A proof is valid only for this owner and security version. A missing owner permits registration only.</summary>
public sealed record UserEmailLoginTargetModel(string Email, string? Language, UserId? UserId, long SecurityVersion);
