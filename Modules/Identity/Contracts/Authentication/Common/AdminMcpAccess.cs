namespace FoodDiary.Modules.Identity.Contracts.Authentication.Common;

public static class AdminMcpAccess {
    public const string ClientId = "fooddiary-admin-codex";
    public const string ResourcePath = "/api/admin-mcp";
    public const string ResourceMetadataPath = "/.well-known/oauth-protected-resource/api/admin-mcp";
    public const string ReadUsersScope = "admin:users:read";
    public const string DeactivateUserScope = "admin:users:deactivate";
    public const string WritePremiumScope = "admin:premium:write";

    public static IReadOnlyList<string> Scopes { get; } = Array.AsReadOnly<string>([ReadUsersScope, DeactivateUserScope, WritePremiumScope]);
}
