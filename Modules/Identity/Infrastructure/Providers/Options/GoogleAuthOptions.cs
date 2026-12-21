namespace FoodDiary.Modules.Identity.Infrastructure.Providers.Options;

public sealed class GoogleAuthOptions {
    public const string SectionName = "GoogleAuth";

    public string ClientId { get; init; } = string.Empty;
    public string ClientSecret { get; init; } = string.Empty;
    public string BrowserOrigin { get; init; } = string.Empty;

    // Native ID-token validation requires only ClientId.
    internal bool CanExchangeCode() =>
        ClientId is { Length: > 0 and <= 512 } && ClientId.All(static c => c is >= '!' and <= '~') &&
        ClientSecret is { Length: > 0 and <= 512 } && ClientSecret.All(static c => c is >= '!' and <= '~') &&
        Uri.TryCreate(BrowserOrigin, UriKind.Absolute, out Uri? uri) && uri.IsWellFormedOriginalString() &&
        (uri.Scheme is "https" || (uri.Scheme is "http" && uri.IsLoopback)) &&
        string.IsNullOrEmpty(uri.UserInfo) &&
        string.Equals(BrowserOrigin, uri.GetLeftPart(UriPartial.Authority), StringComparison.Ordinal);

    public static bool HasValidClientId(GoogleAuthOptions options) {
        if (string.IsNullOrWhiteSpace(options.ClientId)) {
            return true;
        }

        string clientId = options.ClientId.Trim();
        return clientId.Length <= 512 &&
               !clientId.Any(static character => char.IsWhiteSpace(character) || char.IsControl(character));
    }
}
