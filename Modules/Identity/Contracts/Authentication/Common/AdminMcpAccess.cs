namespace FoodDiary.Modules.Identity.Contracts.Authentication.Common;

public static class AdminMcpAccess {
    public const string ClientId = "fooddiary-admin-codex";
    public const string ResourcePath = "/api/admin-mcp";
    public const string ResourceMetadataPath = "/.well-known/oauth-protected-resource/api/admin-mcp";
    public const string ReadUsersScope = "admin:users:read";
    public const string DeactivateUserScope = "admin:users:deactivate";
    public const string WritePremiumScope = "admin:premium:write";
    public const string ApplyPremiumScope = "admin:premium:apply";
    public const string ReadSupportScope = "admin:support:read";
    public const string ReadReportsScope = "admin:reports:read";
    public const string RunSmokeScope = "admin:smoke:run";
    public const string CreateQaAccountScope = "admin:qa:create";
    public const string ReadFeedbackScope = "admin:feedback:read";
    public const string ReadMailScope = "admin:mail:read";

    public static IReadOnlyList<string> Scopes { get; } = Array.AsReadOnly<string>([
        ReadUsersScope, DeactivateUserScope, WritePremiumScope,
        ReadSupportScope, ReadReportsScope, RunSmokeScope, CreateQaAccountScope, ReadFeedbackScope, ReadMailScope, ApplyPremiumScope,
    ]);
}
