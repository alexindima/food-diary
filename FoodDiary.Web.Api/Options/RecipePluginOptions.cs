namespace FoodDiary.Web.Api.Options;

internal sealed class RecipePluginOptions {
    public const string SectionName = "RecipePlugin";
    public bool Enabled { get; init; }
    public bool EnableDiaryTools { get; init; }
    public bool UseAdminMcpAuthorizationServer { get; init; }
    public Uri? Issuer { get; init; }
    public Uri? WebOrigin { get; init; }
    public string ClientId { get; init; } = "fooddiary-chatgpt";
    public Uri? RedirectUri { get; init; }
    public Uri? AdditionalRedirectUri { get; init; }
    public string? CodexClientId { get; init; }
    public Uri? CodexRedirectUri { get; init; }
    public string? SigningCertificatePath { get; init; }
    public string? SigningCertificatePassword { get; init; }
    public string? EncryptionCertificatePath { get; init; }
    public string? EncryptionCertificatePassword { get; init; }

    public Uri? PrimaryTokenOrigin => UseAdminMcpAuthorizationServer && Issuer == WebOrigin ? WebOrigin : null;

    public static RecipePluginOptions? ReadEnabled(IConfiguration configuration, bool development) {
        RecipePluginOptions? options = configuration.GetSection(SectionName).Get<RecipePluginOptions>();
        if (options?.Enabled != true) {
            return null;
        }
        if (!McpOAuthServerSettings.IsWebUri(options.Issuer, development) || !McpOAuthServerSettings.IsWebUri(options.WebOrigin, development) ||
            !McpOAuthServerSettings.IsWebUri(options.RedirectUri, development) ||
            (options.AdditionalRedirectUri is not null && !McpOAuthServerSettings.IsWebUri(options.AdditionalRedirectUri, development)) ||
            options.Issuer!.AbsolutePath is not "/" || options.WebOrigin!.AbsolutePath is not "/" ||
            string.IsNullOrWhiteSpace(options.ClientId)) {
            throw new InvalidOperationException("RecipePlugin requires valid issuer, web origin, client ID and callback settings.");
        }
        if (!development && !options.UseAdminMcpAuthorizationServer && (string.IsNullOrWhiteSpace(options.SigningCertificatePath) ||
            string.IsNullOrWhiteSpace(options.EncryptionCertificatePath))) {
            throw new InvalidOperationException("RecipePlugin requires signing and encryption certificates.");
        }
        if ((options.CodexClientId is not null || options.CodexRedirectUri is not null) &&
            (string.IsNullOrWhiteSpace(options.CodexClientId) ||
             string.Equals(options.CodexClientId, options.ClientId, StringComparison.Ordinal) ||
             !McpOAuthServerSettings.IsWebUri(options.CodexRedirectUri, allowHttpLoopback: true) ||
             options.CodexRedirectUri is not { IsLoopback: true, Scheme: "http", Port: > 1023 })) {
            throw new InvalidOperationException("The Codex client requires a separate ID and a fixed HTTP loopback callback.");
        }
        return options;
    }
}
