namespace FoodDiary.Web.Api.Options;

internal sealed class AdminMcpOptions {
    public const string SectionName = "AdminMcp";
    private const int DefaultGrantLifetimeMinutes = 60;
    private const int MaximumGrantLifetimeMinutes = 30 * 24 * 60;

    public bool Enabled { get; init; }
    public int? GrantLifetimeMinutes { get; init; }
    public Guid OperatorUserId { get; init; }
    public Uri? RedirectUri { get; init; }
    public Uri? AdminOrigin { get; init; }
    public Uri? Issuer { get; init; }
    public Uri? WebOrigin { get; init; }
    public string? SigningCertificatePath { get; init; }
    public string? SigningCertificatePassword { get; init; }
    public string? EncryptionCertificatePath { get; init; }
    public string? EncryptionCertificatePassword { get; init; }

    public TimeSpan ResolveGrantLifetime(bool production) =>
        TimeSpan.FromMinutes(GrantLifetimeMinutes ?? (production ? MaximumGrantLifetimeMinutes : DefaultGrantLifetimeMinutes));

    public static AdminMcpOptions? ReadEnabled(IConfiguration configuration, bool development) {
        AdminMcpOptions? options = configuration.GetSection(SectionName).Get<AdminMcpOptions>();
        if (options?.Enabled != true) {
            return null;
        }
        if (options.GrantLifetimeMinutes is <= 0 or > MaximumGrantLifetimeMinutes) {
            throw new InvalidOperationException($"AdminMcp:GrantLifetimeMinutes must be between 1 and {MaximumGrantLifetimeMinutes}.");
        }
        if (options.OperatorUserId == Guid.Empty ||
            options.RedirectUri is not {
                IsAbsoluteUri: true, IsLoopback: true, Scheme: "http", Port: > 1023,
                UserInfo.Length: 0, Query.Length: 0, Fragment.Length: 0,
            } ||
            options.AdminOrigin is not { IsAbsoluteUri: true, AbsolutePath: "/", UserInfo.Length: 0, Query.Length: 0, Fragment.Length: 0 } ||
            !(options.AdminOrigin.Scheme is "https" || (development && options.AdminOrigin is { IsLoopback: true, Scheme: "http" }))) {
            throw new InvalidOperationException("AdminMcp requires an operator account ID, a fixed HTTP loopback callback and a valid admin origin.");
        }
        if (options.Issuer is not null) {
            if (!McpOAuthServerSettings.IsWebUri(options.Issuer, development) || options.Issuer.AbsolutePath is not "/" ||
                !McpOAuthServerSettings.IsWebUri(options.WebOrigin, development) || options.WebOrigin!.AbsolutePath is not "/") {
                throw new InvalidOperationException("Standalone AdminMcp requires valid issuer and web origins.");
            }
            if (!development && (string.IsNullOrWhiteSpace(options.SigningCertificatePath) ||
                string.IsNullOrWhiteSpace(options.EncryptionCertificatePath))) {
                throw new InvalidOperationException("Standalone AdminMcp requires signing and encryption certificates.");
            }
        } else if (options.WebOrigin is not null || options.SigningCertificatePath is not null || options.EncryptionCertificatePath is not null ||
                   options.SigningCertificatePassword is not null || options.EncryptionCertificatePassword is not null) {
            throw new InvalidOperationException("Standalone AdminMcp issuer settings require AdminMcp:Issuer.");
        }
        return options;
    }
}
