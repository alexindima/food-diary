using FoodDiary.Modules.Identity.Contracts.Authentication.Common;
using FoodDiary.Modules.Identity.Presentation.Security;
using FoodDiary.Web.Api.Extensions;
using FoodDiary.Web.Api.Options;
using Microsoft.AspNetCore.Builder;
using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.DependencyInjection;
using OpenIddict.Abstractions;

namespace FoodDiary.Web.Api.Tests.Extensions;

[ExcludeFromCodeCoverage]
public sealed class AdminMcpOAuthRegistrationTests {
    [Theory]
    [InlineData("ClientId")]
    [InlineData("CodexClientId")]
    public void SharedOAuthRegistrationRejectsTheReservedAdminClientId(string idSetting) {
        IConfiguration configuration = new ConfigurationBuilder().AddInMemoryCollection(new Dictionary<string, string?>(StringComparer.Ordinal) {
            ["AdminMcp:Enabled"] = "true",
            ["AdminMcp:AdminOrigin"] = "https://admin.example.test/",
            ["AdminMcp:OperatorUserId"] = Guid.NewGuid().ToString("D"),
            ["AdminMcp:RedirectUri"] = "http://127.0.0.1:15473/callback",
            ["RecipePlugin:Enabled"] = "true",
            ["RecipePlugin:Issuer"] = "https://recipes.example.test/",
            ["RecipePlugin:WebOrigin"] = "https://app.example.test/",
            ["RecipePlugin:RedirectUri"] = "https://client.example.test/callback",
            ["RecipePlugin:CodexClientId"] = "recipe-codex",
            ["RecipePlugin:CodexRedirectUri"] = "http://127.0.0.1:38721/callback",
            ["RecipePlugin:SigningCertificatePath"] = "fixture-signing.pfx",
            ["RecipePlugin:EncryptionCertificatePath"] = "fixture-encryption.pfx",
            [$"RecipePlugin:{idSetting}"] = AdminMcpAccess.ClientId,
        }).Build();
        var services = new ServiceCollection();

        InvalidOperationException error = Assert.Throws<InvalidOperationException>(() => services.AddAdminMcpOAuth(configuration, environment: null));

        Assert.Equal("The AdminMcp OAuth client ID is reserved for the administrative integration.", error.Message);
        Assert.Empty(services);
    }

    [Fact]
    public async Task DisabledOAuthLeavesOpenIddictRegistrationsAlone() {
        IOpenIddictApplicationManager applications = Substitute.For<IOpenIddictApplicationManager>();
        IOpenIddictScopeManager scopes = Substitute.For<IOpenIddictScopeManager>();
        WebApplicationBuilder builder = WebApplication.CreateBuilder();
        builder.Services.AddSingleton(applications);
        builder.Services.AddSingleton(scopes);
        await using WebApplication app = builder.Build();

        await app.InitializeAdminMcpOAuthAsync(CancellationToken.None);

        Assert.Empty(applications.ReceivedCalls());
        Assert.Empty(scopes.ReceivedCalls());
    }

    [Theory]
    [InlineData(true)]
    [InlineData(false)]
    public async Task InitializationRejectsUnexpectedRegisteredCallbackOrPermissions(bool unexpectedCallback) {
        var callback = new Uri("http://127.0.0.1:15473/callback");
        var operatorId = Guid.NewGuid();
        object existingClient = new();
        object existingScope = new();
        using var cancellation = new CancellationTokenSource();
        IOpenIddictApplicationManager applications = Substitute.For<IOpenIddictApplicationManager>();
        applications.FindByClientIdAsync(Arg.Any<string>(), cancellation.Token).Returns(existingClient);
        applications.GetClientTypeAsync(existingClient, cancellation.Token).Returns(OpenIddictConstants.ClientTypes.Public);
        applications.GetRequirementsAsync(existingClient, cancellation.Token)
            .Returns([OpenIddictConstants.Requirements.Features.ProofKeyForCodeExchange]);
        applications.GetRedirectUrisAsync(existingClient, cancellation.Token)
            .Returns([unexpectedCallback ? "http://127.0.0.1:15473/old-callback" : callback.AbsoluteUri]);
        applications.GetPermissionsAsync(existingClient, cancellation.Token)
            .Returns([OpenIddictConstants.Permissions.Endpoints.Introspection]);
        IOpenIddictScopeManager scopes = Substitute.For<IOpenIddictScopeManager>();
        scopes.FindByNameAsync(Arg.Any<string>(), cancellation.Token).Returns(existingScope);
        WebApplicationBuilder builder = WebApplication.CreateBuilder();
        builder.Services.AddSingleton(applications);
        builder.Services.AddSingleton(scopes);
        builder.Services.AddSingleton(new AdminMcpOptions { Enabled = true, OperatorUserId = operatorId, RedirectUri = callback });
        builder.Services.AddSingleton(new AdminMcpAuthorizationSettings(new Uri("https://mcp.example.test/admin"), operatorId, callback, TimeSpan.FromHours(1)));
        await using WebApplication app = builder.Build();

        InvalidOperationException error = await Assert.ThrowsAsync<InvalidOperationException>(() => app.InitializeAdminMcpOAuthAsync(cancellation.Token));

        Assert.Equal("The registered AdminMcp client differs from the configured OAuth client.", error.Message);
        await applications.Received(unexpectedCallback ? 0 : 1).GetPermissionsAsync(existingClient, cancellation.Token);
        await applications.DidNotReceive().CreateAsync(Arg.Any<OpenIddictApplicationDescriptor>(), Arg.Any<CancellationToken>());
        await applications.DidNotReceive().UpdateAsync(Arg.Any<object>(), Arg.Any<OpenIddictApplicationDescriptor>(), Arg.Any<CancellationToken>());
        await scopes.DidNotReceive().CreateAsync(Arg.Any<OpenIddictScopeDescriptor>(), Arg.Any<CancellationToken>());
    }
}
