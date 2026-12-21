using System.Net.Http.Headers;
using System.Text.Json;
using FoodDiary.Modules.Identity.Application.Abstractions.Authentication.Abstractions;
using FoodDiary.Modules.Identity.Contracts.Authentication;
using FoodDiary.Modules.Identity.Contracts.Errors;
using FoodDiary.Modules.Identity.Infrastructure.Providers.Options;
using FoodDiary.Results;
using Microsoft.Extensions.Options;

namespace FoodDiary.Modules.Identity.Infrastructure.Providers.Authentication;

public sealed class GoogleCodeExchange(
    HttpClient httpClient,
    IOptions<GoogleAuthOptions> options,
    IGoogleTokenValidator validator) : IGoogleCodeExchange {
    private readonly GoogleAuthOptions _settings = options.Value;

    public async Task<Result<GoogleIdentityPayload>> ExchangeAsync(string code, string origin, CancellationToken cancellationToken) {
        cancellationToken.ThrowIfCancellationRequested();
        if (!_settings.CanExchangeCode()) {
            return Result.Failure<GoogleIdentityPayload>(IdentityErrors.GoogleNotConfigured);
        }
        if (!string.Equals(origin, _settings.BrowserOrigin, StringComparison.Ordinal) ||
            code is not { Length: > 0 and <= 4096 } || !code.All(static c => c is >= '!' and <= '~')) {
            return Result.Failure<GoogleIdentityPayload>(IdentityErrors.GoogleInvalidToken);
        }

        string? credential;
        try {
            using var deadline = CancellationTokenSource.CreateLinkedTokenSource(cancellationToken);
            deadline.CancelAfter(TimeSpan.FromSeconds(20));
            credential = await RequestIdTokenAsync(code, deadline.Token);
        } catch (OperationCanceledException) when (cancellationToken.IsCancellationRequested) {
            throw;
        } catch (Exception ex) when (ex is HttpRequestException or IOException or OperationCanceledException or JsonException or InvalidOperationException) {
            return Result.Failure<GoogleIdentityPayload>(IdentityErrors.GoogleInvalidToken);
        }

        if (credential is not { Length: > 0 and <= IdentityInputLimits.MaximumGoogleCredentialLength } ||
            !credential.All(static c => c is >= '!' and <= '~')) {
            return Result.Failure<GoogleIdentityPayload>(IdentityErrors.GoogleInvalidToken);
        }
        return await validator.ValidateCredentialAsync(credential, cancellationToken);
    }

    private async Task<string?> RequestIdTokenAsync(string code, CancellationToken cancellationToken) {
        using var request = new HttpRequestMessage(HttpMethod.Post, "https://oauth2.googleapis.com/token") {
            Content = new FormUrlEncodedContent(new Dictionary<string, string>(StringComparer.Ordinal) {
                ["client_id"] = _settings.ClientId,
                ["client_secret"] = _settings.ClientSecret,
                ["code"] = code,
                ["grant_type"] = "authorization_code",
                // Google Identity Services popup mode binds the code to the initiating page's origin.
                ["redirect_uri"] = _settings.BrowserOrigin,
            }),
        };
        request.Headers.Accept.Add(new MediaTypeWithQualityHeaderValue("application/json"));
        using HttpResponseMessage response = await httpClient.SendAsync(request, HttpCompletionOption.ResponseHeadersRead, cancellationToken);
        response.EnsureSuccessStatusCode();
        await response.Content.LoadIntoBufferAsync(32 * 1024, cancellationToken);
        await using Stream content = await response.Content.ReadAsStreamAsync(cancellationToken);
        using JsonDocument document = await JsonDocument.ParseAsync(content,
            new JsonDocumentOptions { MaxDepth = 8, AllowDuplicateProperties = false }, cancellationToken);
        JsonElement root = document.RootElement;
        return root.ValueKind == JsonValueKind.Object && !root.TryGetProperty("error", out _) &&
               root.TryGetProperty("id_token", out JsonElement token) && token.ValueKind == JsonValueKind.String
            ? token.GetString()
            : null;
    }
}
