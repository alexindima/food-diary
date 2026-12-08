namespace FoodDiary.Modules.Identity.Presentation.Security;

public sealed record RecipePluginDraftClient(string ClientId, Uri RedirectUri) {
    internal bool MatchesClient(string? clientId) =>
        string.Equals(clientId, ClientId, StringComparison.Ordinal);

    internal bool MatchesRedirect(string? redirectUri) =>
        string.Equals(redirectUri, RedirectUri.AbsoluteUri, StringComparison.Ordinal);
}
