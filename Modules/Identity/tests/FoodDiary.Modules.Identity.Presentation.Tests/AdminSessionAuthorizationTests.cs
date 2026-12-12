using System.Security.Claims;
using FoodDiary.Modules.Identity.Application.Abstractions.Authentication.Common;
using FoodDiary.Modules.Identity.Application.Authentication.Services;
using FoodDiary.Modules.Identity.Contracts.Errors;
using FoodDiary.Modules.Identity.Domain.Entities.Users;
using FoodDiary.Modules.Identity.Domain.ValueObjects.Ids;
using FoodDiary.Modules.Identity.Presentation.Extensions;
using FoodDiary.Modules.Users.Domain.Contracts.Enums;
using FoodDiary.Modules.Users.Domain.Contracts.ValueObjects.Ids;
using FoodDiary.Presentation.Api.Authorization;
using FoodDiary.Presentation.Api.Policies;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Http;
using Microsoft.Extensions.DependencyInjection;

namespace FoodDiary.Modules.Identity.Presentation.Tests;

[ExcludeFromCodeCoverage]
public sealed class AdminSessionAuthorizationTests {
    private const string AdminPolicy = "admin-role";
    private const string PremiumPolicy = "premium-role";
    private const string SignedInPolicy = "signed-in";
    private static readonly DateTime Now = new(2026, 11, 19, 12, 0, 0, DateTimeKind.Utc);
    private readonly IRefreshTokenSessionReadRepository _sessions = Substitute.For<IRefreshTokenSessionReadRepository>();
    private readonly UserRefreshTokenSession _session = UserRefreshTokenSession.Create(
        RefreshTokenSessionId.New(), UserId.New(), "proof", rememberMe: false,
        "password", ipAddress: null, userAgent: null, Now.AddMinutes(-1), Now.AddHours(1));

    public AdminSessionAuthorizationTests() {
        _sessions.GetByIdAsync(_session.Id, Arg.Any<CancellationToken>()).Returns(_session);
    }

    [Theory]
    [InlineData("ordinary", true)]
    [InlineData("admin-password", true)]
    [InlineData("temporary-admin-grant", false)]
    [InlineData("missing-session", false)]
    public async Task CredentialChangesRequireFreshDirectConfirmationForAdministrators(string scenario, bool expected) {
        if (scenario is "temporary-admin-grant") {
            _session.GrantAdminAccess(Now.AddMinutes(10));
        }
        ClaimsIdentity identity = CreateIdentity(scenario is "ordinary" ? "User" : RoleNames.Admin,
            scenario is "missing-session" ? JwtSecurityClaimNames.RefreshSessionId : null);

        AuthorizationResult result = await AuthorizeAsync(identity, PresentationPolicyNames.ConfirmAdminCredentialsPolicyName);

        if (expected) {
            Assert.True(result.Succeeded);
        } else {
            AssertReauthenticationRequired(result);
        }
        if (scenario is "ordinary" or "missing-session") {
            Assert.Empty(_sessions.ReceivedCalls());
        }
    }

    [Fact]
    public async Task AdminRoleAcceptsTemporaryAccessAndForwardsRequestCancellation() {
        _session.GrantAdminAccess(Now.AddMinutes(10));
        using var cancellation = new CancellationTokenSource();
        var http = new DefaultHttpContext { RequestAborted = cancellation.Token };

        AuthorizationResult result = await AuthorizeAsync(CreateIdentity(RoleNames.Admin), AdminPolicy, http);

        Assert.True(result.Succeeded);
        await _sessions.Received(1).GetByIdAsync(_session.Id, cancellation.Token);
    }

    [Fact]
    public async Task ExpiredAdminGrantRequiresReauthenticationEvenWithTheAdminRole() {
        _session.GrantAdminAccess(Now);

        AuthorizationResult result = await AuthorizeAsync(CreateIdentity(RoleNames.Admin), AdminPolicy);

        AssertReauthenticationRequired(result);
        await _sessions.Received(1).GetByIdAsync(_session.Id, CancellationToken.None);
    }

    [Theory]
    [InlineData(ClaimTypes.NameIdentifier)]
    [InlineData(JwtSecurityClaimNames.RefreshSessionId)]
    public async Task MissingAdminClaimsRequireReauthenticationWithoutSessionLookup(string missingClaim) {
        AuthorizationResult result = await AuthorizeAsync(CreateIdentity(RoleNames.Admin, missingClaim), AdminPolicy);

        AssertReauthenticationRequired(result);
        Assert.Empty(_sessions.ReceivedCalls());
    }

    [Fact]
    public async Task AConfirmedSessionDoesNotGrantTheAdminRole() {
        AuthorizationResult result = await AuthorizeAsync(CreateIdentity("User"), AdminPolicy);

        Assert.False(result.Succeeded);
        Assert.Empty(result.Failure!.FailureReasons);
        Assert.Empty(_sessions.ReceivedCalls());
    }

    [Theory]
    [InlineData(PremiumPolicy)]
    [InlineData(SignedInPolicy)]
    public async Task PoliciesWithoutAnAdminRequirementIgnoreExpiredAdminAccess(string policy) {
        _session.GrantAdminAccess(Now);
        ClaimsIdentity identity = CreateIdentity(RoleNames.Admin);
        identity.AddClaim(new Claim(ClaimTypes.Role, RoleNames.Premium));

        AuthorizationResult result = await AuthorizeAsync(identity, policy);

        Assert.True(result.Succeeded);
        Assert.Empty(_sessions.ReceivedCalls());
    }

    private static void AssertReauthenticationRequired(AuthorizationResult result) {
        Assert.False(result.Succeeded);
        Assert.Equal(IdentityErrors.ReauthenticationRequired.Code, Assert.Single(result.Failure!.FailureReasons).Message);
    }

    private ClaimsIdentity CreateIdentity(string role, string? missingClaim = null) {
        var identity = new ClaimsIdentity("test", ClaimTypes.Name, ClaimTypes.Role);
        identity.AddClaim(new Claim(ClaimTypes.Role, role));
        if (missingClaim is not ClaimTypes.NameIdentifier) {
            identity.AddClaim(new Claim(ClaimTypes.NameIdentifier, _session.UserId.Value.ToString("D")));
        }
        if (missingClaim is not JwtSecurityClaimNames.RefreshSessionId) {
            identity.AddClaim(new Claim(JwtSecurityClaimNames.RefreshSessionId, _session.Id.Value.ToString("D")));
        }
        return identity;
    }

    private async Task<AuthorizationResult> AuthorizeAsync(ClaimsIdentity identity, string policy, HttpContext? http = null) {
        var services = new ServiceCollection();
        services.AddLogging();
        services.AddIdentityPresentation();
        services.AddAuthorization(options => {
            options.AddPolicy(AdminPolicy, builder => builder.RequireRole(PresentationRoleNames.Admin));
            options.AddPolicy(PremiumPolicy, builder => builder.RequireRole(PresentationRoleNames.Premium));
            options.AddPolicy(SignedInPolicy, builder => builder.RequireAuthenticatedUser());
        });
        services.AddSingleton(_sessions);
        services.AddSingleton<TimeProvider>(new FixedClock());
        services.AddScoped<PrivilegedSessionService>();
        await using ServiceProvider provider = services.BuildServiceProvider();
        await using AsyncServiceScope scope = provider.CreateAsyncScope();
        return await scope.ServiceProvider.GetRequiredService<IAuthorizationService>()
            .AuthorizeAsync(new ClaimsPrincipal(identity), http, policy);
    }

    [ExcludeFromCodeCoverage]
    private sealed class FixedClock : TimeProvider {
        public override DateTimeOffset GetUtcNow() => new(Now);
    }
}
