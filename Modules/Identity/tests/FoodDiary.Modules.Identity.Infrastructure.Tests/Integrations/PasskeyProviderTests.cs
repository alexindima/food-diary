using System.Text.Json;
using FoodDiary.Modules.Identity.Application.Abstractions.Authentication.Abstractions;
using FoodDiary.Modules.Identity.Application.Abstractions.Authentication.Common;
using FoodDiary.Modules.Identity.Infrastructure.Providers.Options;
using FoodDiary.Modules.Users.Domain.Contracts.ValueObjects.Ids;
using Microsoft.AspNetCore.DataProtection;
using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.DependencyInjection;
using NSubstitute;

namespace FoodDiary.Modules.Identity.Infrastructure.Tests.Integrations;

[ExcludeFromCodeCoverage]
public sealed class PasskeyProviderTests {
    private const string Site = "https://fooddiary.club";

    [Theory]
    [InlineData("https://fooddiary.club.evil.example")]
    [InlineData("https://fooddiary.club:1234")]
    [InlineData("http://fooddiary.club")]
    [InlineData("http://localhost:4200")]
    [InlineData("null")]
    [InlineData("")]
    public void LoginOptions_RejectUntrustedOrigin(string origin) {
        using ServiceProvider services = CreateServices();
        using IServiceScope scope = services.CreateScope();
        IPasskeyProvider provider = scope.ServiceProvider.GetRequiredService<IPasskeyProvider>();
        Assert.Null(provider.CreateLoginOptions(origin, Guid.NewGuid()));
    }

    [Fact]
    public void Registration_DoesNotPromptForAnotherDeviceCredentialAtTheAccountLimit() {
        using ServiceProvider services = CreateServices();
        using IServiceScope scope = services.CreateScope();
        IPasskeyProvider provider = scope.ServiceProvider.GetRequiredService<IPasskeyProvider>();
        var owner = new PasskeyRegistration(new UserId(Guid.NewGuid()), Guid.NewGuid());
        var key = new StoredPasskey(Guid.NewGuid(), owner.UserId, "AQ", [1], 0, "Key", DateTime.UtcNow, LastUsedAtUtc: null);
        StoredPasskey[] full = [.. Enumerable.Repeat(key, 10)];
        Assert.Null(provider.CreateRegistrationOptions(Site, Guid.NewGuid(), owner, "test@example.test", full));
        Assert.NotNull(provider.CreateRegistrationOptions(Site, Guid.NewGuid(), owner, "test@example.test", full[..9]));
    }

    [Fact]
    public void Registration_RequiresDiscoverabilityAndUserVerification_AndBindsStateToAccountSessionAndSite() {
        using ServiceProvider services = CreateServices();
        using IServiceScope scope = services.CreateScope();
        IPasskeyProvider provider = scope.ServiceProvider.GetRequiredService<IPasskeyProvider>();
        var id = Guid.NewGuid();
        var owner = new PasskeyRegistration(new UserId(Guid.NewGuid()), Guid.NewGuid());
        PasskeyOptions options = Assert.IsType<PasskeyOptions>(provider.CreateRegistrationOptions(Site, id, owner, "test@example.test", []));
        using var json = JsonDocument.Parse(options.OptionsJson);
        JsonElement selection = json.RootElement.GetProperty("authenticatorSelection");
        var proof = new PasskeyProof(Site, options.State, "{}");
        Assert.Multiple(
            () => Assert.Equal("fooddiary.club", json.RootElement.GetProperty("rp").GetProperty("id").GetString()),
            () => Assert.Equal("required", selection.GetProperty("residentKey").GetString()),
            () => Assert.Equal("required", selection.GetProperty("userVerification").GetString()),
            () => Assert.Equal(id, provider.ReadChallenge(proof, owner)?.Id),
            () => Assert.Null(provider.ReadChallenge(proof, owner with { SessionId = Guid.NewGuid() })),
            () => Assert.Null(provider.ReadChallenge(proof, owner with { UserId = new UserId(Guid.NewGuid()) })),
            () => Assert.Null(provider.ReadChallenge(proof with { Origin = "https://other.example" }, owner)),
            () => Assert.Null(provider.ReadChallenge(proof with { State = "invalid" }, owner)),
            () => Assert.Null(provider.ReadChallenge(proof, owner: null)));
    }

    [Theory]
    [InlineData("not-json")]
    [InlineData("{}")]
    [InlineData("""{"type":"public-key","id":"AA","rawId":"AQ"}""")]
    [InlineData("""{"type":"public-key","id":"AA","rawId":"*"}""")]
    public async Task MalformedResponses_AreRejectedWithoutCreatingACredential(string json) {
        await using ServiceProvider services = CreateServices();
        await using AsyncServiceScope scope = services.CreateAsyncScope();
        IPasskeyProvider provider = scope.ServiceProvider.GetRequiredService<IPasskeyProvider>();
        var proof = new PasskeyProof(Site, "state", json);
        var challenge = new PasskeyChallengeState(Guid.NewGuid(), "{}");
        Assert.Null(provider.ReadCredentialId(json));
        Assert.Null(await provider.VerifyRegistrationAsync(proof, challenge, CancellationToken.None));
    }

    [Fact]
    public void Development_UsesLocalhostAndKeepsDifferentPortStatesSeparate() {
        const string origin = "http://localhost:4200";
        using ServiceProvider services = CreateServices(allowLocalhost: true);
        using IServiceScope scope = services.CreateScope();
        IPasskeyProvider provider = scope.ServiceProvider.GetRequiredService<IPasskeyProvider>();
        PasskeyOptions options = Assert.IsType<PasskeyOptions>(provider.CreateLoginOptions(origin, Guid.NewGuid()));
        using var json = JsonDocument.Parse(options.OptionsJson);
        Assert.Equal("localhost", json.RootElement.GetProperty("rpId").GetString());
        Assert.Equal("required", json.RootElement.GetProperty("userVerification").GetString());
        Assert.Null(provider.ReadChallenge(new PasskeyProof("http://localhost:4201", options.State, "{}"), owner: null));
        Assert.Null(provider.CreateLoginOptions("http://localhost.attacker.example", Guid.NewGuid()));
    }

    private static ServiceProvider CreateServices(bool allowLocalhost = false) {
        IConfiguration configuration = new ConfigurationBuilder().AddInMemoryCollection(new Dictionary<string, string?>(StringComparer.Ordinal) {
            [$"{PasskeyProviderOptions.SectionName}:AllowLocalhost"] = allowLocalhost ? "true" : "false",
        }).Build();
        return new ServiceCollection()
            .AddSingleton<IDataProtectionProvider>(new EphemeralDataProtectionProvider())
            .AddScoped(static _ => Substitute.For<IPasskeyReadStore>())
            .AddIdentityProvider(configuration)
            .BuildServiceProvider(validateScopes: true);
    }
}
