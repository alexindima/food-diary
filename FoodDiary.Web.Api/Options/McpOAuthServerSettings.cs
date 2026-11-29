namespace FoodDiary.Web.Api.Options;

internal sealed class McpOAuthServerSettings(
    Uri issuer,
    Uri webOrigin,
    string? signingCertificatePath,
    string? signingCertificatePassword,
    string? encryptionCertificatePath,
    string? encryptionCertificatePassword) {
    public Uri Issuer { get; } = issuer;
    public Uri WebOrigin { get; } = webOrigin;
    public string? SigningCertificatePath { get; } = signingCertificatePath;
    public string? SigningCertificatePassword { get; } = signingCertificatePassword;
    public string? EncryptionCertificatePath { get; } = encryptionCertificatePath;
    public string? EncryptionCertificatePassword { get; } = encryptionCertificatePassword;

    public static bool IsWebUri(Uri? uri, bool allowHttpLoopback) =>
        uri is { IsAbsoluteUri: true, UserInfo.Length: 0, Query.Length: 0, Fragment.Length: 0 } &&
        (string.Equals(uri.Scheme, Uri.UriSchemeHttps, StringComparison.Ordinal) ||
         (allowHttpLoopback && uri.IsLoopback && string.Equals(uri.Scheme, Uri.UriSchemeHttp, StringComparison.Ordinal)));
}
