using System.Text.Json.Serialization;

namespace FoodDiary.Presentation.Api.Policies;

public sealed record PluginImageFile(
    [property: JsonPropertyName("download_url")] string DownloadUrl,
    [property: JsonPropertyName("file_id")] string FileId,
    [property: JsonPropertyName("mime_type")] string? MimeType = null,
    [property: JsonPropertyName("file_name")] string? FileName = null);
