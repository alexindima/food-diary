using System.Text.Json;

namespace FoodDiary.Web.Api.IntegrationTests;

[ExcludeFromCodeCoverage]
internal static class EditorRoute {
    public static async Task<string> ForCurrentAsync(HttpClient client, string route) {
        JsonElement current = await client.GetFromJsonAsync<JsonElement>(route);
        return $"{route}?expectedRevision={current.GetProperty("revision").GetString()}";
    }
}
