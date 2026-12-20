using System.Net;
using System.Net.Http.Headers;
using System.Net.Mail;
using System.Security.Cryptography;
using System.Text;
using System.Text.Json;
using FoodDiary.Modules.Identity.Application.Abstractions.Authentication.Abstractions;
using FoodDiary.Modules.Identity.Contracts.Errors;
using FoodDiary.Modules.Identity.Infrastructure.Providers.Options;
using FoodDiary.Results;
using Microsoft.AspNetCore.WebUtilities;
using Microsoft.Extensions.Options;

namespace FoodDiary.Modules.Identity.Infrastructure.Providers.Authentication;

public sealed class FacebookAuthProvider(HttpClient httpClient, IOptions<FacebookAuthOptions> options) : IFacebookAuthProvider {
    private const string GraphOrigin = "https://graph.facebook.com";
    private readonly FacebookAuthOptions _settings = options.Value;

    public bool IsEnabled => _settings.Enabled && FacebookAuthOptions.IsValid(_settings);

    public string GetAuthorizationUrl(string state) {
        if (!IsEnabled) {
            throw new InvalidOperationException("Facebook authentication is disabled.");
        }
        ArgumentException.ThrowIfNullOrWhiteSpace(state);
        return QueryHelpers.AddQueryString($"https://www.facebook.com/{_settings.GraphVersion}/dialog/oauth",
            new Dictionary<string, string?>(StringComparer.Ordinal) {
                ["client_id"] = _settings.AppId,
                ["redirect_uri"] = _settings.RedirectUri,
                ["response_type"] = "code",
                ["scope"] = "public_profile,email",
                ["state"] = state,
            });
    }

    public async Task<Result<FacebookIdentityPayload>> ExchangeAsync(string code, CancellationToken cancellationToken) {
        cancellationToken.ThrowIfCancellationRequested();
        if (!IsEnabled) {
            return Result.Failure<FacebookIdentityPayload>(IdentityErrors.FacebookUnavailable);
        }
        if (code is not { Length: > 0 and <= 4096 } || !code.All(static c => c is >= '!' and <= '~')) {
            return Result.Failure<FacebookIdentityPayload>(IdentityErrors.InvalidFacebookCredential);
        }

        // Bound both responses, including body reads after the HTTP headers have arrived.
        using var deadline = CancellationTokenSource.CreateLinkedTokenSource(cancellationToken);
        deadline.CancelAfter(TimeSpan.FromSeconds(20));
        try {
            using var exchange = new HttpRequestMessage(HttpMethod.Post, $"{GraphOrigin}/{_settings.GraphVersion}/oauth/access_token") {
                Content = new FormUrlEncodedContent(new Dictionary<string, string>(StringComparer.Ordinal) {
                    ["client_id"] = _settings.AppId,
                    ["client_secret"] = _settings.AppSecret,
                    ["redirect_uri"] = _settings.RedirectUri,
                    ["grant_type"] = "authorization_code",
                    ["code"] = code,
                }),
            };
            using JsonDocument token = await SendAsync(exchange, deadline.Token);
            string? accessToken = ReadString(token.RootElement, "access_token");
            string? type = ReadString(token.RootElement, "token_type");
            if (accessToken is not { Length: > 0 and <= 4096 } ||
                !accessToken.All(static c => char.IsAsciiLetterOrDigit(c) || c is '-' or '_' or '.' or '~' or '+' or '/' or '=') ||
                (type is not null && !string.Equals(type, "bearer", StringComparison.OrdinalIgnoreCase))) {
                return Result.Failure<FacebookIdentityPayload>(IdentityErrors.InvalidFacebookCredential);
            }
            return await ReadProfileAsync(accessToken, deadline.Token);
        } catch (OperationCanceledException) when (cancellationToken.IsCancellationRequested) {
            throw;
        } catch (HttpRequestException ex) when (ex.StatusCode is HttpStatusCode.BadRequest or HttpStatusCode.Unauthorized or HttpStatusCode.Forbidden) {
            return Result.Failure<FacebookIdentityPayload>(IdentityErrors.InvalidFacebookCredential);
        } catch (Exception ex) when (ex is HttpRequestException or IOException or OperationCanceledException) {
            return Result.Failure<FacebookIdentityPayload>(IdentityErrors.FacebookUnavailable);
        } catch (Exception ex) when (ex is JsonException or InvalidOperationException or FormatException) {
            return Result.Failure<FacebookIdentityPayload>(IdentityErrors.InvalidFacebookCredential);
        }
    }

    private async Task<Result<FacebookIdentityPayload>> ReadProfileAsync(string accessToken, CancellationToken cancellationToken) {
        string proof = Convert.ToHexStringLower(HMACSHA256.HashData(
            Encoding.UTF8.GetBytes(_settings.AppSecret), Encoding.UTF8.GetBytes(accessToken)));
        using var profile = new HttpRequestMessage(HttpMethod.Get,
            $"{GraphOrigin}/{_settings.GraphVersion}/me?fields=id,email,first_name,last_name&appsecret_proof={proof}");
        profile.Headers.Authorization = new AuthenticationHeaderValue("Bearer", accessToken);
        using JsonDocument document = await SendAsync(profile, cancellationToken);
        JsonElement root = document.RootElement;
        string? subject = ReadString(root, "id");
        string? email = ReadString(root, "email");
        if (!FacebookAuthOptions.IsIdentifier(subject) || (email is not null && !IsEmail(email))) {
            return Result.Failure<FacebookIdentityPayload>(IdentityErrors.InvalidFacebookCredential);
        }
        return Result.Success(new FacebookIdentityPayload(
            _settings.AppId, subject, email, ReadName(root, "first_name"), ReadName(root, "last_name")));
    }

    private static bool IsEmail(string value) =>
        value.Length <= 254 && !value.Any(static c => char.IsWhiteSpace(c) || char.IsControl(c)) &&
        MailAddress.TryCreate(value, out MailAddress? address) && string.Equals(address.Address, value, StringComparison.Ordinal);

    private async Task<JsonDocument> SendAsync(HttpRequestMessage request, CancellationToken cancellationToken) {
        request.Headers.Accept.Add(new MediaTypeWithQualityHeaderValue("application/json"));
        using HttpResponseMessage response = await httpClient.SendAsync(request, HttpCompletionOption.ResponseHeadersRead, cancellationToken);
        response.EnsureSuccessStatusCode();
        await response.Content.LoadIntoBufferAsync(32 * 1024, cancellationToken);
        await using Stream content = await response.Content.ReadAsStreamAsync(cancellationToken);
        return await JsonDocument.ParseAsync(content, new JsonDocumentOptions { MaxDepth = 8, AllowDuplicateProperties = false }, cancellationToken);
    }

    private static string? ReadString(JsonElement root, string name) {
        if (root.ValueKind != JsonValueKind.Object || root.TryGetProperty("error", out _)) {
            throw new JsonException();
        }
        return root.TryGetProperty(name, out JsonElement field) ? field.GetString() : null;
    }

    private static string? ReadName(JsonElement root, string name) {
        string? value = ReadString(root, name);
        if (value is { Length: > 100 } || value?.Any(char.IsControl) == true) {
            throw new JsonException();
        }
        return string.IsNullOrWhiteSpace(value) ? null : value.Trim();
    }
}
