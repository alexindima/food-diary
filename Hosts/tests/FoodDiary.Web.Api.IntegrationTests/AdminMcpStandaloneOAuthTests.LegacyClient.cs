using System.Net;
using System.Security.Cryptography;
using System.Security.Cryptography.X509Certificates;
using System.Text.Json;
using FoodDiary.Modules.Identity.Contracts.Authentication.Common;
using FoodDiary.Modules.Users.Contracts.Common;
using FoodDiary.Modules.Users.Domain.Contracts.Enums;
using FoodDiary.Web.Api.IntegrationTests.TestInfrastructure;
using Microsoft.AspNetCore.Mvc.Testing;
using Microsoft.Extensions.DependencyInjection;
using OpenIddict.Abstractions;
using static FoodDiary.Web.Api.IntegrationTests.RecipePluginOAuthTests;
using static OpenIddict.Abstractions.OpenIddictConstants;

namespace FoodDiary.Web.Api.IntegrationTests;

public sealed partial class AdminMcpStandaloneOAuthTests {
    private const string LegacyScopes = AdminMcpAccess.ReadUsersScope + " " + AdminMcpAccess.DeactivateUserScope + " " + AdminMcpAccess.WritePremiumScope;
    private const string SupportTool = "get_account_support_summary";

    [RequiresDockerFact]
    public async Task StartupUpgradesPersistedLegacyClientWithoutExpandingExistingGrant() {
        DirectoryInfo certificates = Directory.CreateTempSubdirectory("fooddiary-admin-oauth-");
        string signingPath = Path.Combine(certificates.FullName, "signing.pfx");
        string encryptionPath = Path.Combine(certificates.FullName, "encryption.pfx");
        const string fixturePassword = "fooddiary-legacy-oauth-fixture";
        try {
            await WriteOAuthCertificateAsync(signingPath, fixturePassword, X509KeyUsageFlags.DigitalSignature);
            await WriteOAuthCertificateAsync(encryptionPath, fixturePassword, X509KeyUsageFlags.KeyEncipherment);
            await using WebApplicationFactory<Program> legacy = ConfiguredHost();
            string registrationId = await PersistLegacyClientAsync(legacy.Services);
            using HttpClient browser = CreateStandaloneClient(legacy, WebOrigin, cookies: true);
            using HttpClient oauth = CreateStandaloneClient(legacy, AdminOrigin, cookies: false);
            await CookieAuthenticationScenario.LoginAsync(browser, factory.Operator.Email!);
            JsonElement original = await ConnectAsync(browser, oauth, LegacyScopes + " offline_access", browserNavigation: true,
                AdminMcpAccess.ClientId, Callback, Resource);

            await using WebApplicationFactory<Program> upgraded = ConfiguredHost();
            await AssertUpgradedClientAsync(upgraded.Services, registrationId);
            using HttpClient upgradedOauth = CreateStandaloneClient(upgraded, AdminOrigin, cookies: false);
            await AssertLegacyToolsAsync(upgradedOauth, original);
            using HttpResponseMessage refresh = await RefreshAdminAsync(upgradedOauth, original.GetProperty("refresh_token").GetString()!);
            Assert.Equal(HttpStatusCode.OK, refresh.StatusCode);
            await AssertLegacyToolsAsync(upgradedOauth, await refresh.Content.ReadFromJsonAsync<JsonElement>());

            using HttpClient upgradedBrowser = CreateStandaloneClient(upgraded, WebOrigin, cookies: true);
            await CookieAuthenticationScenario.LoginAsync(upgradedBrowser, factory.Operator.Email!);
            JsonElement fresh = await ConnectAsync(upgradedBrowser, upgradedOauth, AdminMcpAccess.ReadSupportScope, browserNavigation: true,
                AdminMcpAccess.ClientId, Callback, Resource);
            Assert.Equal([SupportTool], await ReadToolNamesAsync(upgradedOauth, fresh), StringComparer.Ordinal);
        } finally {
            File.Delete(encryptionPath);
            File.Delete(signingPath);
            certificates.Delete();
        }

        WebApplicationFactory<Program> ConfiguredHost() => factory.WithWebHostBuilder(builder => {
            builder.UseSetting("AdminMcp:SigningCertificatePath", signingPath);
            builder.UseSetting("AdminMcp:SigningCertificatePassword", fixturePassword);
            builder.UseSetting("AdminMcp:EncryptionCertificatePath", encryptionPath);
            builder.UseSetting("AdminMcp:EncryptionCertificatePassword", fixturePassword);
        });
    }

    private async Task<string> PersistLegacyClientAsync(IServiceProvider services) {
        await using AsyncServiceScope scope = services.CreateAsyncScope();
        IUserRoleMembershipService roles = scope.ServiceProvider.GetRequiredService<IUserRoleMembershipService>();
        await roles.EnsureRoleAsync(factory.Operator.Id, RoleNames.Admin);
        IOpenIddictApplicationManager manager = scope.ServiceProvider.GetRequiredService<IOpenIddictApplicationManager>();
        object? existing = await manager.FindByClientIdAsync(AdminMcpAccess.ClientId);
        Assert.NotNull(existing);
        var registration = new OpenIddictApplicationDescriptor();
        await manager.PopulateAsync(registration, existing);
        registration.Permissions.RemoveWhere(permission => permission.StartsWith(Permissions.Prefixes.Scope, StringComparison.Ordinal));
        registration.Permissions.UnionWith(LegacyScopes.Split(' ').Select(name => Permissions.Prefixes.Scope + name));
        await manager.UpdateAsync(existing, registration);
        string? id = await manager.GetIdAsync(existing);
        Assert.NotNull(id);
        return id;
    }

    private static async Task AssertUpgradedClientAsync(IServiceProvider services, string registrationId) {
        await using AsyncServiceScope scope = services.CreateAsyncScope();
        IOpenIddictApplicationManager manager = scope.ServiceProvider.GetRequiredService<IOpenIddictApplicationManager>();
        object? existing = await manager.FindByClientIdAsync(AdminMcpAccess.ClientId);
        Assert.NotNull(existing);
        string? currentId = await manager.GetIdAsync(existing);
        IReadOnlyList<string> permissions = await manager.GetPermissionsAsync(existing);
        Assert.Multiple(
            () => Assert.Equal(registrationId, currentId),
            () => Assert.Equal(AdminMcpAccess.Scopes.Select(name => Permissions.Prefixes.Scope + name).Order(StringComparer.Ordinal),
                permissions.Where(permission => permission.StartsWith(Permissions.Prefixes.Scope, StringComparison.Ordinal)).Order(StringComparer.Ordinal),
                StringComparer.Ordinal));
    }

    private async Task AssertLegacyToolsAsync(HttpClient oauth, JsonElement grant) {
        Assert.Equal([LookupTool, "get_admin_operation_status", "prepare_manual_premium_extension", "prepare_user_deactivation"],
            await ReadToolNamesAsync(oauth, grant), StringComparer.Ordinal);
        string access = grant.GetProperty("access_token").GetString()!;
        using HttpResponseMessage denied = await SendMcpAsync(oauth, access, SupportTool, new { email = factory.Operator.Email }, AdminMcpAccess.ResourcePath);
        Assert.True((await ReadMcpResultAsync(denied)).GetProperty("isError").GetBoolean());
    }

    private static async Task<string?[]> ReadToolNamesAsync(HttpClient oauth, JsonElement grant) {
        string access = grant.GetProperty("access_token").GetString()!;
        using HttpRequestMessage list = CreateMcpRequest(access, "tools/list", new { _meta = McpClientMetadata() }, AdminMcpAccess.ResourcePath);
        using HttpResponseMessage response = await oauth.SendAsync(list);
        JsonElement tools = await ReadMcpResultAsync(response);
        return [.. tools.GetProperty("tools").EnumerateArray().Select(tool => tool.GetProperty("name").GetString()).Order(StringComparer.Ordinal)];
    }

    private static HttpClient CreateStandaloneClient(WebApplicationFactory<Program> host, Uri origin, bool cookies) => host.CreateClient(new WebApplicationFactoryClientOptions {
        AllowAutoRedirect = false,
        HandleCookies = cookies,
        BaseAddress = origin,
    });

    private static async Task WriteOAuthCertificateAsync(string path, string password, X509KeyUsageFlags usage) {
        using var key = RSA.Create(2048);
        var request = new CertificateRequest("CN=FoodDiary local OAuth fixture", key, HashAlgorithmName.SHA256, RSASignaturePadding.Pkcs1);
        request.CertificateExtensions.Add(new X509KeyUsageExtension(usage, critical: true));
        DateTimeOffset now = DateTimeOffset.UtcNow;
        using X509Certificate2 certificate = request.CreateSelfSigned(now.AddMinutes(-1), now.AddDays(1));
        await File.WriteAllBytesAsync(path, certificate.Export(X509ContentType.Pkcs12, password));
    }
}
