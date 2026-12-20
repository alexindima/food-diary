using System.Formats.Cbor;
using System.Security.Cryptography;
using System.Text.Json;
using Fido2NetLib;
using Fido2NetLib.Objects;
using FoodDiary.Modules.Identity.Application.Abstractions.Authentication.Abstractions;
using FoodDiary.Modules.Identity.Application.Abstractions.Authentication.Common;
using FoodDiary.Modules.Identity.Infrastructure.Providers.Options;
using FoodDiary.Modules.Identity.PersistenceModel.Authentication;
using Microsoft.AspNetCore.DataProtection;
using Microsoft.AspNetCore.WebUtilities;
using Microsoft.Extensions.Options;

namespace FoodDiary.Modules.Identity.Infrastructure.Providers.Authentication;

public sealed class PasskeyProvider(
    IOptions<PasskeyProviderOptions> settings,
    IDataProtectionProvider protection,
    IPasskeyReadStore store) : IPasskeyProvider {
    public PasskeyOptions? CreateLoginOptions(string origin, Guid challengeId) {
        if (!settings.Value.Accepts(origin)) {
            return null;
        }

        AssertionOptions options = CreateFido(origin).GetAssertionOptions(new GetAssertionOptionsParams {
            UserVerification = UserVerificationRequirement.Required,
        });
        return Protect(origin, challengeId, options.ToJson(), owner: null);
    }

    public PasskeyOptions? CreateRegistrationOptions(string origin, Guid challengeId, PasskeyRegistration owner,
        string accountName, IReadOnlyList<StoredPasskey> existing) {
        // Avoid creating an unusable key on the device. The database also enforces the limit under concurrent enrollment.
        if (!settings.Value.Accepts(origin) || existing.Count >= UserPasskey.MaxPerUser) {
            return null;
        }

        CredentialCreateOptions options = CreateFido(origin).RequestNewCredential(new RequestNewCredentialParams {
            User = new Fido2User { Id = owner.UserId.Value.ToByteArray(), Name = accountName, DisplayName = accountName },
            AuthenticatorSelection = new AuthenticatorSelection {
                ResidentKey = ResidentKeyRequirement.Required,
                UserVerification = UserVerificationRequirement.Required,
            },
            AttestationPreference = AttestationConveyancePreference.None,
            ExcludeCredentials = [.. existing.Select(static key =>
                new PublicKeyCredentialDescriptor(WebEncoders.Base64UrlDecode(key.CredentialId)))],
        });
        return Protect(origin, challengeId, options.ToJson(), owner);
    }

    public PasskeyChallengeState? ReadChallenge(PasskeyProof proof, PasskeyRegistration? owner) {
        if (!settings.Value.Accepts(proof.Origin)) {
            return null;
        }

        try {
            string json = Protector(proof.Origin, owner).Unprotect(proof.State);
            return JsonSerializer.Deserialize<PasskeyChallengeState>(json);
        } catch (Exception error) when (error is CryptographicException or FormatException or JsonException) {
            return null;
        }
    }

    public string? ReadCredentialId(string credentialJson) {
        try {
            AuthenticatorAssertionRawResponse? response = JsonSerializer.Deserialize<AuthenticatorAssertionRawResponse>(credentialJson);
            return response is { Type: PublicKeyCredentialType.PublicKey, RawId.Length: > 0 and <= 1023 } &&
                string.Equals(response.Id, WebEncoders.Base64UrlEncode(response.RawId), StringComparison.Ordinal)
                ? response.Id : null;
        } catch (Exception error) when (IsMalformedCredential(error)) {
            return null;
        }
    }

    public async Task<RegisteredPasskey?> VerifyRegistrationAsync(
        PasskeyProof proof, PasskeyChallengeState challenge, CancellationToken cancellationToken) {
        try {
            AuthenticatorAttestationRawResponse? response = JsonSerializer.Deserialize<AuthenticatorAttestationRawResponse>(proof.CredentialJson);
            if (response is not {
                Type: PublicKeyCredentialType.PublicKey, RawId.Length: > 0 and <= 1023,
                Response: { ClientDataJson.Length: > 0, AttestationObject.Length: > 0, },
            } ||
                !string.Equals(response.Id, WebEncoders.Base64UrlEncode(response.RawId), StringComparison.Ordinal)) {
                return null;
            }

            RegisteredPublicKeyCredential result = await CreateFido(proof.Origin).MakeNewCredentialAsync(new MakeNewCredentialParams {
                AttestationResponse = response,
                OriginalOptions = CredentialCreateOptions.FromJson(challenge.OptionsJson),
                IsCredentialIdUniqueToUserCallback = async (args, token) =>
                    await store.GetByCredentialIdAsync(WebEncoders.Base64UrlEncode(args.CredentialId), token) is null,
            }, cancellationToken);
            return result.Id.AsSpan().SequenceEqual(response.RawId)
                ? new RegisteredPasskey(WebEncoders.Base64UrlEncode(result.Id), result.PublicKey, result.SignCount) : null;
        } catch (Exception error) when (IsMalformedCredential(error)) {
            return null;
        }
    }

    public async Task<uint?> VerifyLoginAsync(
        PasskeyProof proof, PasskeyChallengeState challenge, StoredPasskey key, CancellationToken cancellationToken) {
        try {
            AuthenticatorAssertionRawResponse? response = JsonSerializer.Deserialize<AuthenticatorAssertionRawResponse>(proof.CredentialJson);
            if (response is not {
                Response: {
                    ClientDataJson.Length: > 0, AuthenticatorData.Length: >= 37,
                    Signature.Length: > 0, UserHandle.Length: 16,
                },
            } ||
                !response.Response.UserHandle.AsSpan().SequenceEqual(key.UserId.Value.ToByteArray())) {
                return null;
            }

            VerifyAssertionResult result = await CreateFido(proof.Origin).MakeAssertionAsync(new MakeAssertionParams {
                AssertionResponse = response,
                OriginalOptions = AssertionOptions.FromJson(challenge.OptionsJson),
                StoredPublicKey = key.PublicKey,
                StoredSignatureCounter = key.SignatureCounter,
                IsUserHandleOwnerOfCredentialIdCallback = (args, _) => Task.FromResult(
                    args.UserHandle.AsSpan().SequenceEqual(key.UserId.Value.ToByteArray()) &&
                    string.Equals(WebEncoders.Base64UrlEncode(args.CredentialId), key.CredentialId, StringComparison.Ordinal)),
            }, cancellationToken);
            return result.SignCount;
        } catch (Exception error) when (IsMalformedCredential(error)) {
            return null;
        }
    }

    private static Fido2 CreateFido(string origin) => new(new Fido2Configuration {
        RPID = new Uri(origin).Host,
        RPName = "FoodDiary",
        Origins = new HashSet<string>(StringComparer.Ordinal) { origin },
        AllowCrossOriginRequests = false,
        Timeout = 120_000,
    });

    // Bind the original options to the ceremony, site and enrollment session. The database
    // stores only the single-use identifier, so login tabs can be active independently.
    private PasskeyOptions Protect(string origin, Guid id, string options, PasskeyRegistration? owner) {
        string state = JsonSerializer.Serialize(new PasskeyChallengeState(id, options));
        return new PasskeyOptions(options, Protector(origin, owner).Protect(state));
    }

    private IDataProtector Protector(string origin, PasskeyRegistration? owner) =>
        protection.CreateProtector("FoodDiary.Passkeys.v1", origin, owner is null
            ? "login" : $"register:{owner.UserId.Value:D}:{owner.SessionId:D}");

    private static bool IsMalformedCredential(Exception error) =>
        error is Fido2VerificationException or JsonException or FormatException or CryptographicException or
            CborContentException or ArgumentException or InvalidOperationException or OverflowException or IndexOutOfRangeException;
}
