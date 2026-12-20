namespace FoodDiary.Modules.Users.Contracts.Models;

public sealed record UserFacebookAuthenticationModel(
    string AppId,
    string Subject,
    string? Email,
    string? FirstName,
    string? LastName,
    string? EmailVerificationTokenHash = null,
    DateTime? EmailVerificationExpiresAtUtc = null);
