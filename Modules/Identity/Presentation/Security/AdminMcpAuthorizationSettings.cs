namespace FoodDiary.Modules.Identity.Presentation.Security;

public sealed record AdminMcpAuthorizationSettings(Uri Resource, Guid OperatorUserId, Uri RedirectUri, TimeSpan GrantLifetime);
