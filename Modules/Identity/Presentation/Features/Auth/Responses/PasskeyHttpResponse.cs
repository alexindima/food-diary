namespace FoodDiary.Modules.Identity.Presentation.Features.Auth.Responses;

public sealed record PasskeyHttpResponse(Guid Id, string Name, DateTime CreatedAtUtc, DateTime? LastUsedAtUtc);
