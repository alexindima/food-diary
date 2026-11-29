using System.Text.Json;

namespace FoodDiary.Web.Api.Options;

internal sealed class AdminDashboardSmokeOptions {
    private const int MaxCredentialsBytes = 4096;
    private const UnixFileMode PublicPermissions = UnixFileMode.GroupRead | UnixFileMode.GroupWrite | UnixFileMode.GroupExecute |
        UnixFileMode.OtherRead | UnixFileMode.OtherWrite | UnixFileMode.OtherExecute;

    public const string SectionName = "AdminMcp:DashboardSmoke";

    public bool Enabled { get; init; }
    public Guid UserId { get; init; }
    public string? CredentialsPath { get; init; }

    public (string Email, string Password) ReadCredentials() {
        if (CredentialsPath is not { } path || !Path.IsPathFullyQualified(path)) {
            throw new InvalidOperationException("AdminMcp dashboard smoke requires an absolute credentials file path.");
        }

        try {
            var file = new FileInfo(path);
            if (file.LinkTarget is not null || file.Length is <= 0 or > MaxCredentialsBytes ||
                (!OperatingSystem.IsWindows() && (File.GetUnixFileMode(path) & PublicPermissions) != UnixFileMode.None)) {
                throw InvalidCredentials();
            }

            using FileStream input = file.OpenRead();
            byte[] buffer = new byte[MaxCredentialsBytes + 1];
            int length = input.ReadAtLeast(buffer, buffer.Length, throwOnEndOfStream: false);
            if (length > MaxCredentialsBytes) {
                throw InvalidCredentials();
            }

            using var json = JsonDocument.Parse(buffer.AsMemory(0, length));
            JsonElement root = json.RootElement;
            if (root.ValueKind != JsonValueKind.Object || root.EnumerateObject().Count() != 2 ||
                ReadString(root, "email", 320) is not { } email || ReadString(root, "password", 256) is not { } password) {
                throw InvalidCredentials();
            }
            return (email, password);
        } catch (Exception exception) when (exception is IOException or UnauthorizedAccessException or JsonException or ArgumentException or NotSupportedException) {
            throw InvalidCredentials();
        }
    }

    private static string? ReadString(JsonElement body, string name, int maxLength) =>
        body.TryGetProperty(name, out JsonElement property) && property.ValueKind == JsonValueKind.String &&
        property.GetString() is { } value && value.Length <= maxLength && !string.IsNullOrWhiteSpace(value) ? value : null;

    private static InvalidOperationException InvalidCredentials() =>
        new("AdminMcp dashboard smoke requires a private credentials file with email and password.");
}
