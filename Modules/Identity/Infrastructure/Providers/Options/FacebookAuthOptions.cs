using System.Diagnostics.CodeAnalysis;

namespace FoodDiary.Modules.Identity.Infrastructure.Providers.Options;

public sealed class FacebookAuthOptions {
    public const string SectionName = "FacebookAuth";

    public bool Enabled { get; init; }
    public string AppId { get; init; } = string.Empty;
    public string AppSecret { get; init; } = string.Empty;
    public string RedirectUri { get; init; } = "https://fooddiary.club/auth/facebook/callback";
    public string GraphVersion { get; init; } = "v27.0";

    public static bool IsValid(FacebookAuthOptions options) => !options.Enabled ||
        (IsIdentifier(options.AppId) && IsGraphVersion(options.GraphVersion) && IsCallback(options.RedirectUri) &&
         options.AppSecret is { Length: > 0 and <= 512 } && options.AppSecret.All(static c => c is >= '!' and <= '~'));

    internal static bool IsIdentifier([NotNullWhen(true)] string? value) =>
        value is { Length: > 0 and <= 20 } && value[0] != '0' && value.All(char.IsAsciiDigit);

    private static bool IsGraphVersion(string value) =>
        value is { Length: >= 4 and <= 8 } && value[0] == 'v' &&
        Version.TryParse(value.AsSpan(1), out Version? version) && version.Major > 0 && version.Build < 0 &&
        string.Equals(value, $"v{version}", StringComparison.Ordinal);

    private static bool IsCallback(string value) =>
        Uri.TryCreate(value, UriKind.Absolute, out Uri? redirect) && redirect.IsWellFormedOriginalString() &&
        string.Equals(redirect.Scheme, Uri.UriSchemeHttps, StringComparison.Ordinal) &&
        string.Equals(redirect.AbsolutePath, "/auth/facebook/callback", StringComparison.Ordinal) &&
        string.IsNullOrEmpty(redirect.UserInfo) && string.IsNullOrEmpty(redirect.Query) && string.IsNullOrEmpty(redirect.Fragment);
}
