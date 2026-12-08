using System.Net.Mime;
using FoodDiary.Integrations.Http.Http;
using FoodDiary.Modules.Recipes.Application.Abstractions.Common;

namespace FoodDiary.Modules.Recipes.Infrastructure.Services;

internal sealed class RecipeCoverFileReader(HttpClient client) : IRecipeCoverFileReader {
    private const int MaximumImageBytes = 8 * 1024 * 1024;
    private const string ChatGptFileHost = "files.oaiusercontent.com";
    private const string Webp = "image/webp";

    public async Task<RecipeCoverFileContent?> ReadAsync(string downloadUrl, string? mimeType, CancellationToken cancellationToken) {
        if (downloadUrl is not { Length: > 0 and <= 8192 } ||
            !Uri.TryCreate(downloadUrl, UriKind.Absolute, out Uri? uri) ||
            !string.Equals(uri.Scheme, Uri.UriSchemeHttps, StringComparison.Ordinal) ||
            !uri.IsDefaultPort || uri.UserInfo.Length != 0 || uri.Fragment.Length != 0 ||
            !string.Equals(uri.IdnHost, ChatGptFileHost, StringComparison.OrdinalIgnoreCase)) {
            return null;
        }
        try {
            using HttpResponseMessage response = await client.GetAsync(uri, HttpCompletionOption.ResponseHeadersRead, cancellationToken);
            if (!response.IsSuccessStatusCode) {
                return null;
            }
            string? mediaType = response.Content.Headers.ContentType?.MediaType?.ToLowerInvariant();
            string? imageType = mediaType is null or MediaTypeNames.Application.Octet
                ? mimeType?.ToLowerInvariant()
                : mediaType;
            if (imageType is not (MediaTypeNames.Image.Jpeg or MediaTypeNames.Image.Png or Webp)) {
                return null;
            }
            byte[] bytes = await BoundedHttpContentReader.ReadAsByteArrayAsync(
                response.Content, MaximumImageBytes, TimeSpan.FromSeconds(8), cancellationToken);
            return bytes.Length == 0 ? null : new RecipeCoverFileContent(bytes, imageType);
        } catch (Exception exception) when (exception is HttpRequestException or IOException or InvalidDataException or TimeoutException ||
                                            (exception is OperationCanceledException && !cancellationToken.IsCancellationRequested)) {
            return null;
        }
    }
}
