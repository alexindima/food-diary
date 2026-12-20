using System.Security.Claims;
using FoodDiary.Mediator;
using FoodDiary.Modules.FeatureRollouts.Contracts.Errors;
using FoodDiary.Modules.FeatureRollouts.Contracts.Queries.GetEnabledFeatures;
using FoodDiary.Modules.FeatureRollouts.Presentation.Extensions;
using FoodDiary.Presentation.Api.Authorization;
using FoodDiary.Results;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Http;
using Microsoft.Extensions.DependencyInjection;

namespace FoodDiary.Modules.FeatureRollouts.Presentation.Tests;

[ExcludeFromCodeCoverage]
public sealed class FeatureAuthorizationHandlerTests {
    private const string RequiredKey = "sample";
    private readonly ISender _sender = Substitute.For<ISender>();
    private readonly Guid _userId = Guid.NewGuid();

    [Theory]
    [InlineData("sample", true)]
    [InlineData("Sample", false)]
    [InlineData("another", false)]
    public async Task Access_RequiresTheExactKeyForTheCurrentUser(string enabledKey, bool expected) {
        using var cancellation = new CancellationTokenSource();
        var http = new DefaultHttpContext { RequestAborted = cancellation.Token };
        var keys = new HashSet<string>(StringComparer.Ordinal) { enabledKey };
        var query = new GetEnabledFeaturesQuery(_userId);
        _sender.Send(query, cancellation.Token).Returns(Result.Success<IReadOnlySet<string>>(keys));

        AuthorizationResult result = await AuthorizeAsync(CreateIdentity(), http);

        Assert.Equal(expected, result.Succeeded);
        await _sender.Received(1).Send(query, cancellation.Token);
    }

    [Fact]
    public async Task FailedQuery_DoesNotGrantAccess() {
        var query = new GetEnabledFeaturesQuery(_userId);
        _sender.Send(query, CancellationToken.None).Returns(Result.Failure<IReadOnlySet<string>>(FeatureErrors.UnknownFeature));

        AuthorizationResult result = await AuthorizeAsync(CreateIdentity());

        Assert.False(result.Succeeded);
        await _sender.Received(1).Send(query, CancellationToken.None);
    }

    [Theory]
    [InlineData("anonymous")]
    [InlineData("missing-id")]
    [InlineData("invalid-id")]
    public async Task MissingAuthenticatedUser_SkipsTheLookup(string scenario) {
        var identity = new ClaimsIdentity(scenario is "anonymous" ? null : "test");
        if (scenario is not "missing-id") {
            identity.AddClaim(new Claim(ClaimTypes.NameIdentifier, scenario is "invalid-id" ? "invalid" : _userId.ToString("D")));
        }

        AuthorizationResult result = await AuthorizeAsync(identity);

        Assert.False(result.Succeeded);
        Assert.Empty(_sender.ReceivedCalls());
    }

    private ClaimsIdentity CreateIdentity() => new([new Claim(ClaimTypes.NameIdentifier, _userId.ToString("D"))], "test");

    private async Task<AuthorizationResult> AuthorizeAsync(ClaimsIdentity identity, HttpContext? http = null) {
        var services = new ServiceCollection();
        services.AddLogging();
        services.AddSingleton(_sender);
        services.AddFeatureRolloutsPresentation();
        services.AddAuthorization();
        await using ServiceProvider provider = services.BuildServiceProvider();
        await using AsyncServiceScope scope = provider.CreateAsyncScope();
        return await scope.ServiceProvider.GetRequiredService<IAuthorizationService>()
            .AuthorizeAsync(new ClaimsPrincipal(identity), http, new RequireFeatureAttribute(RequiredKey));
    }
}
