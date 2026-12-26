using System.Diagnostics.CodeAnalysis;

namespace FoodDiary.Modules.Ai.Application.Abstractions.RecipeImport;

public static class RecipeSourceUrlPolicy {
    public const int MaximumLength = 1400;

    // A URL supplied alongside text is attribution only. Never follow or unwrap it.
    public static bool TryNormalizeForAttribution(string source, [NotNullWhen(true)] out Uri? url) {
        if (!TryParseAllowed(source.Trim(), out url)) {
            return false;
        }

        url = Canonicalize(url, removeFragment: true);
        return true;
    }

    // Apply to each download target, including redirects. DNS and socket checks belong to the transport.
    public static bool TryNormalizeForDownload(string source, [NotNullWhen(true)] out Uri? url) {
        if (!TryParseAllowed(source.Trim(), out url)) {
            return false;
        }

        if (url.Host.Equals("vk.ru", StringComparison.OrdinalIgnoreCase) && string.Equals(url.AbsolutePath, "/away.php", StringComparison.Ordinal)) {
            string? target = url.Query.TrimStart('?').Split('&')
                .FirstOrDefault(x => x.StartsWith("to=", StringComparison.Ordinal))?[3..];
            if (target is null || !TryParseAllowed(Uri.UnescapeDataString(target), out url)) {
                return false;
            }
        }

        url = Canonicalize(url, removeFragment: false);
        return true;
    }

    private static bool TryParseAllowed(string source, [NotNullWhen(true)] out Uri? url) =>
        Uri.TryCreate(source, UriKind.Absolute, out url) &&
        string.Equals(url.Scheme, Uri.UriSchemeHttps, StringComparison.Ordinal) && url.Port == 443 &&
        string.IsNullOrEmpty(url.UserInfo) && !string.IsNullOrEmpty(url.Host) && url.AbsoluteUri.Length <= MaximumLength;

    private static Uri Canonicalize(Uri url, bool removeFragment) {
        bool instagram = url.Host.Equals("instagram.com", StringComparison.OrdinalIgnoreCase) ||
            url.Host.Equals("www.instagram.com", StringComparison.OrdinalIgnoreCase);
        if (instagram) {
            return new UriBuilder(url) { Query = string.Empty, Fragment = string.Empty }.Uri;
        }
        return removeFragment ? new UriBuilder(url) { Fragment = string.Empty }.Uri : url;
    }
}
