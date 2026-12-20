namespace FoodDiary.Modules.Identity.Application.Abstractions.Authentication.Abstractions;

public sealed record FacebookIdentityPayload(
    string AppId,
    string Subject,
    string? Email,
    string? FirstName,
    string? LastName);
