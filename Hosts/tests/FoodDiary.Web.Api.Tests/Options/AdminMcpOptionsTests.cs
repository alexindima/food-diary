using FoodDiary.Web.Api.Extensions;
using FoodDiary.Web.Api.Options;
using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.DependencyInjection;

namespace FoodDiary.Web.Api.Tests.Options;

[ExcludeFromCodeCoverage]
public sealed class AdminMcpOptionsTests {
    [Theory]
    [InlineData("OperatorUserId", "00000000-0000-0000-0000-000000000000", "operator account ID")]
    [InlineData("RedirectUri", "http://example.test:15473/callback", "loopback callback")]
    [InlineData("RedirectUri", "http://127.0.0.1:15473/callback?extra=yes", "loopback callback")]
    [InlineData("AdminOrigin", "http://127.0.0.1:4200/", "valid admin origin")]
    [InlineData("AdminOrigin", "https://admin.example.test/admin", "valid admin origin")]
    [InlineData("Issuer", "https://mcp.example.test/extra", "issuer and web origins")]
    [InlineData("WebOrigin", "https://web.example.test/extra", "issuer and web origins")]
    [InlineData("SigningCertificatePath", null, "signing and encryption certificates")]
    [InlineData("EncryptionCertificatePath", " ", "signing and encryption certificates")]
    [InlineData("Issuer", null, "require AdminMcp:Issuer")]
    [InlineData("GrantLifetimeMinutes", "0", "between 1 and 43200")]
    [InlineData("GrantLifetimeMinutes", "43201", "between 1 and 43200")]
    public void ProductionRejectsInvalidOrIncompleteConfiguration(string key, string? value, string message) {
        IConfiguration config = Configuration();
        config[$"AdminMcp:{key}"] = value;

        InvalidOperationException error = Assert.Throws<InvalidOperationException>(() => AdminMcpOptions.ReadEnabled(config, development: false));

        Assert.Contains(message, error.Message, StringComparison.Ordinal);
    }

    [Fact]
    public void EnabledOAuthRequiresAnIssuerWhenRecipePluginIsDisabled() {
        IConfiguration config = Configuration();
        config["AdminMcp:Issuer"] = null;
        config["AdminMcp:WebOrigin"] = null;
        config["AdminMcp:SigningCertificatePath"] = null;
        config["AdminMcp:EncryptionCertificatePath"] = null;
        var services = new ServiceCollection();

        InvalidOperationException error = Assert.Throws<InvalidOperationException>(() => services.AddAdminMcpOAuth(config, environment: null));

        Assert.Contains("requires a standalone issuer or the existing FoodDiary OAuth issuer", error.Message, StringComparison.Ordinal);
        Assert.Empty(services);
    }

    [Fact]
    public void StandaloneOAuthRequiresExplicitOptInWhenBothIntegrationsAreEnabled() {
        IConfiguration config = Configuration();
        config["RecipePlugin:Enabled"] = "true";
        config["RecipePlugin:Issuer"] = "https://recipes.example.test/";
        config["RecipePlugin:WebOrigin"] = "https://web.example.test/";
        config["RecipePlugin:RedirectUri"] = "https://client.example.test/callback";
        config["RecipePlugin:SigningCertificatePath"] = "fixture-signing.pfx";
        config["RecipePlugin:EncryptionCertificatePath"] = "fixture-encryption.pfx";
        var services = new ServiceCollection();

        InvalidOperationException error = Assert.Throws<InvalidOperationException>(() => services.AddAdminMcpOAuth(config, environment: null));

        Assert.Contains("must explicitly share the standalone AdminMcp authorization server", error.Message, StringComparison.Ordinal);
        Assert.Empty(services);
    }

    [Fact]
    public void ProductionAcceptsCompleteStandaloneOptions() {
        var options = AdminMcpOptions.ReadEnabled(Configuration(), development: false);

        Assert.NotNull(options);
        Assert.Multiple(
            () => Assert.Equal(new Uri("https://mcp.example.test/"), options.Issuer),
            () => Assert.Equal(new Uri("http://127.0.0.1:15473/callback"), options.RedirectUri),
            () => Assert.Equal("signing.pfx", options.SigningCertificatePath),
            () => Assert.Equal("encryption.pfx", options.EncryptionCertificatePath));
    }

    [Theory]
    [InlineData(true, null, 43200)]
    [InlineData(false, null, 60)]
    [InlineData(true, "90", 90)]
    public void GrantLifetimeUsesTheEnvironmentDefaultOrAnExplicitOverride(bool production, string? minutes, int expectedMinutes) {
        IConfiguration config = Configuration();
        config["AdminMcp:GrantLifetimeMinutes"] = minutes;

        AdminMcpOptions options = Assert.IsType<AdminMcpOptions>(AdminMcpOptions.ReadEnabled(config, development: false));

        Assert.Equal(TimeSpan.FromMinutes(expectedMinutes), options.ResolveGrantLifetime(production));
    }

    private static IConfiguration Configuration() => new ConfigurationBuilder().AddInMemoryCollection(new Dictionary<string, string?>(StringComparer.Ordinal) {
        ["AdminMcp:Enabled"] = "true",
        ["AdminMcp:OperatorUserId"] = "a21d6457-faf7-4635-bd7a-737069d0725a",
        ["AdminMcp:RedirectUri"] = "http://127.0.0.1:15473/callback",
        ["AdminMcp:AdminOrigin"] = "https://admin.example.test/",
        ["AdminMcp:Issuer"] = "https://mcp.example.test/",
        ["AdminMcp:WebOrigin"] = "https://web.example.test/",
        ["AdminMcp:SigningCertificatePath"] = "signing.pfx",
        ["AdminMcp:EncryptionCertificatePath"] = "encryption.pfx",
    }).Build();
}
