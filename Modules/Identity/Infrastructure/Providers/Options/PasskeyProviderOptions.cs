namespace FoodDiary.Modules.Identity.Infrastructure.Providers.Options;

public sealed class PasskeyProviderOptions {
    public const string SectionName = "Passkeys";

    public string Origin { get; init; } = "https://fooddiary.club";
    public bool AllowLocalhost { get; init; }

    public static bool IsValid(PasskeyProviderOptions options) =>
        Uri.TryCreate(options.Origin, UriKind.Absolute, out Uri? uri) && string.Equals(uri.Scheme, Uri.UriSchemeHttps, StringComparison.Ordinal) &&
        uri.HostNameType == UriHostNameType.Dns && string.Equals(options.Origin, uri.GetLeftPart(UriPartial.Authority), StringComparison.Ordinal) &&
        string.IsNullOrEmpty(uri.UserInfo);

    public bool Accepts(string origin) =>
        string.Equals(origin, Origin, StringComparison.Ordinal) ||
        (AllowLocalhost && Uri.TryCreate(origin, UriKind.Absolute, out Uri? uri) &&
            string.Equals(uri.Host, "localhost", StringComparison.Ordinal) && uri.Scheme is "https" or "http" && string.IsNullOrEmpty(uri.UserInfo) &&
            string.Equals(origin, uri.GetLeftPart(UriPartial.Authority), StringComparison.Ordinal));
}
