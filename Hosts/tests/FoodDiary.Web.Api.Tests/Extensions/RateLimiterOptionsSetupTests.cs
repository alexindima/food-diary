using FoodDiary.Modules.Identity.Presentation.Features.Auth.Controllers;
using FoodDiary.Modules.Images.Presentation.Controllers;
using Microsoft.AspNetCore.Mvc;
using System.Net;
using System.Security.Claims;
using MsOptions = Microsoft.Extensions.Options.Options;
using System.Reflection;
using System.Collections;
using FoodDiary.Presentation.Api.Policies;
using FoodDiary.Web.Api.Options;
using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.RateLimiting;
using System.Threading.RateLimiting;

namespace FoodDiary.Web.Api.Tests.Extensions;

[ExcludeFromCodeCoverage]
public sealed class RateLimiterOptionsSetupTests {
    [Theory]
    [InlineData("PresentationPasswordLoginRateLimit")]
    [InlineData("PresentationGoogleLoginRateLimit")]
    [InlineData("PresentationTelegramLoginRateLimit")]
    public void LoginIpPolicies_AllowSixtyRequests_RegardlessOfAuthenticatedUser(string policyName) {
        var options = new RateLimiterOptions();
        new RateLimiterOptionsSetup(MsOptions.Create(new ApiRateLimitingOptions())).Configure(options);
        Delegate factory = Assert.Single(GetDelegates(FindPolicy(options, policyName)));
        var context = new DefaultHttpContext();
        context.Connection.RemoteIpAddress = IPAddress.Parse("198.51.100.25");
        object partition = factory.DynamicInvoke(context)!;
        context.User = new ClaimsPrincipal(new ClaimsIdentity(
            [new Claim(ClaimTypes.NameIdentifier, Guid.NewGuid().ToString())], "test"));
        Assert.Equal(GetPartitionKey(partition), GetPartitionKey(factory.DynamicInvoke(context)));
        using RateLimiter limiter = CreateLimiter(partition);
        using RateLimitLease batch = limiter.AttemptAcquire(60);
        Assert.True(batch.IsAcquired);
        using RateLimitLease overflow = limiter.AttemptAcquire();
        Assert.False(overflow.IsAcquired);
    }

    [Fact]
    public void PasswordGoogleAndTelegram_UseIndependentAuthenticationBudgets() {
        string? password = typeof(AuthSessionController).GetMethod("Login")!
            .GetCustomAttribute<EnableRateLimitingAttribute>()?.PolicyName;
        string? google = typeof(AuthSessionController).GetMethod("GoogleLogin")!
            .GetCustomAttribute<EnableRateLimitingAttribute>()?.PolicyName;
        string? telegram = typeof(AuthTelegramController).GetMethod("TelegramLoginWidget")!
            .GetCustomAttribute<EnableRateLimitingAttribute>()?.PolicyName;

        Assert.Equal(3, new[] { password, google, telegram }.Distinct(StringComparer.Ordinal).Count());
        Assert.All(new[] { password, google, telegram }, policy => Assert.NotNull(policy));
    }

    [Fact]
    public void BrowserRestorationAndLogout_DoNotConsumeTheCredentialAuthenticationBudget() {
        EnableRateLimitingAttribute restore = Assert.IsType<EnableRateLimitingAttribute>(
            typeof(BrowserSessionController).GetMethod("Restore")!.GetCustomAttribute<EnableRateLimitingAttribute>());
        EnableRateLimitingAttribute logout = Assert.IsType<EnableRateLimitingAttribute>(
            typeof(AuthSessionLifecycleController).GetMethod("Logout")!.GetCustomAttribute<EnableRateLimitingAttribute>());

        Assert.Multiple(
            () => Assert.NotEqual(PresentationPolicyNames.AuthRateLimitPolicyName, restore.PolicyName, StringComparer.Ordinal),
            () => Assert.NotEqual(PresentationPolicyNames.AuthRateLimitPolicyName, logout.PolicyName, StringComparer.Ordinal),
            () => Assert.NotEqual(restore.PolicyName, logout.PolicyName, StringComparer.Ordinal));
    }

    [Theory]
    [InlineData("PresentationSessionRestoreRateLimit", 120)]
    [InlineData("PresentationSessionLogoutRateLimit", 30)]
    [InlineData(PresentationPolicyNames.AuthConfigurationRateLimitPolicyName, 60)]
    public void SessionAndConfigurationPolicies_HaveSeparateBoundedBudgets(string policyName, int limit) {
        var options = new RateLimiterOptions();
        new RateLimiterOptionsSetup(MsOptions.Create(new ApiRateLimitingOptions())).Configure(options);
        Delegate policy = Assert.Single(GetDelegates(FindPolicy(options, policyName)));
        Delegate auth = Assert.Single(GetDelegates(FindPolicy(options, PresentationPolicyNames.AuthRateLimitPolicyName)));
        var context = new DefaultHttpContext();
        context.Connection.RemoteIpAddress = IPAddress.Parse("198.51.100.25");

        object partition = policy.DynamicInvoke(context)!;
        Assert.NotEqual(GetPartitionKey(partition), GetPartitionKey(auth.DynamicInvoke(context)), StringComparer.Ordinal);
        using RateLimiter limiter = CreateLimiter(partition);
        using RateLimitLease batch = limiter.AttemptAcquire(limit);
        Assert.True(batch.IsAcquired);
        using RateLimitLease overflow = limiter.AttemptAcquire();
        Assert.False(overflow.IsAcquired);
        using RateLimiter authLimiter = CreateLimiter(auth.DynamicInvoke(context)!);
        using RateLimitLease authBatch = authLimiter.AttemptAcquire(5);
        Assert.True(authBatch.IsAcquired);
        using RateLimitLease authOverflow = authLimiter.AttemptAcquire();
        Assert.False(authOverflow.IsAcquired);
    }

    [Fact]
    public void TelegramConfiguration_UsesSeparatePolicy_WhileAuthenticationPostsKeepAuthPolicy() {
        Type controller = typeof(AuthTelegramOnboardingController);
        EnableRateLimitingAttribute? controllerPolicy = controller.GetCustomAttribute<EnableRateLimitingAttribute>();
        MethodInfo configuration = controller.GetMethod("Configuration")!;
        EnableRateLimitingAttribute? configurationPolicy = configuration.GetCustomAttribute<EnableRateLimitingAttribute>();
        Assert.NotNull(controllerPolicy);
        Assert.NotNull(configurationPolicy);
        Assert.Equal(PresentationPolicyNames.TelegramLoginRateLimitPolicyName, controllerPolicy.PolicyName);
        Assert.Equal(PresentationPolicyNames.AuthConfigurationRateLimitPolicyName, configurationPolicy.PolicyName);
        MethodInfo[] posts = [.. controller.GetMethods(BindingFlags.Public | BindingFlags.Instance | BindingFlags.DeclaredOnly)
            .Where(method => method.GetCustomAttribute<HttpPostAttribute>() is not null)];
        Assert.NotEmpty(posts);
        Assert.All(posts, method => Assert.Null(method.GetCustomAttribute<EnableRateLimitingAttribute>()));
    }

    [Theory]
    [InlineData("GetUploadUrl")]
    [InlineData("Confirm")]
    public void ImageEndpoints_UseDedicatedImagePolicy(string action) {
        MethodInfo method = typeof(ImagesController).GetMethod(action)!;
        EnableRateLimitingAttribute? policy = method.GetCustomAttribute<EnableRateLimitingAttribute>();
        Assert.NotNull(policy);
        Assert.Equal(PresentationPolicyNames.ImagesRateLimitPolicyName, policy.PolicyName);
    }

    [Fact]
    public void ImagesPolicy_AllowsSixtyRequests_AndIsSeparateFromAuth() {
        var options = new RateLimiterOptions();
        new RateLimiterOptionsSetup(MsOptions.Create(new ApiRateLimitingOptions())).Configure(options);
        Delegate images = Assert.Single(GetDelegates(FindPolicy(options, PresentationPolicyNames.ImagesRateLimitPolicyName)));
        Delegate auth = Assert.Single(GetDelegates(FindPolicy(options, PresentationPolicyNames.AuthRateLimitPolicyName)));
        var context = new DefaultHttpContext {
            User = new ClaimsPrincipal(new ClaimsIdentity(
                [new Claim(ClaimTypes.NameIdentifier, Guid.NewGuid().ToString())], "test")),
        };
        context.Request.Path = "/api/v1/images/upload-url";
        object partition = images.DynamicInvoke(context)!;
        context.Request.Path = "/api/v1/images/test/confirm";
        Assert.Equal(GetPartitionKey(partition), GetPartitionKey(images.DynamicInvoke(context)));
        Assert.NotEqual(GetPartitionKey(partition), GetPartitionKey(auth.DynamicInvoke(context)), StringComparer.Ordinal);
        using RateLimiter limiter = CreateLimiter(partition);
        using RateLimitLease batch = limiter.AttemptAcquire(60);
        Assert.True(batch.IsAcquired);
        using RateLimitLease overflow = limiter.AttemptAcquire();
        Assert.False(overflow.IsAcquired);
        Assert.True(overflow.TryGetMetadata(MetadataName.RetryAfter, out TimeSpan retryAfter));
        Assert.InRange(retryAfter.TotalSeconds, 1, 60);
        using RateLimiter authLimiter = CreateLimiter(auth.DynamicInvoke(context)!);
        using RateLimitLease authBatch = authLimiter.AttemptAcquire(5);
        Assert.True(authBatch.IsAcquired);
        using RateLimitLease authOverflow = authLimiter.AttemptAcquire();
        Assert.False(authOverflow.IsAcquired);
    }

    private static RateLimiter CreateLimiter(object partition) {
        Type type = partition.GetType();
        object key = type.GetProperty("PartitionKey")!.GetValue(partition)!;
        var factory = (Delegate)type.GetProperty("Factory")!.GetValue(partition)!;
        return Assert.IsAssignableFrom<RateLimiter>(factory.DynamicInvoke(key));
    }

    [Fact]
    public void GetPartitionKey_IgnoresSpoofedForwardedForHeader_AndUsesRemoteIp() {
        var httpContext = new DefaultHttpContext();
        httpContext.Request.Headers["X-Forwarded-For"] = "203.0.113.10";
        httpContext.Connection.RemoteIpAddress = IPAddress.Parse("198.51.100.25");

        string partitionKey = InvokeGetPartitionKey(httpContext);

        Assert.Equal("ip:198.51.100.25", partitionKey);
    }

    [Fact]
    public void GetPartitionKey_NormalizesIpv6MappedIpv4Address() {
        var httpContext = new DefaultHttpContext();
        httpContext.Connection.RemoteIpAddress = IPAddress.Parse("::ffff:198.51.100.25");

        string partitionKey = InvokeGetPartitionKey(httpContext);

        Assert.Equal("ip:198.51.100.25", partitionKey);
    }

    [Fact]
    public void GetPartitionKey_WhenRemoteIpIsMissing_UsesUnknownIp() {
        var httpContext = new DefaultHttpContext();

        string partitionKey = InvokeGetPartitionKey(httpContext);

        Assert.Equal("ip:unknown", partitionKey);
    }

    [Fact]
    public void GetPartitionKey_WhenAuthenticatedUserHasId_UsesUserId() {
        var userId = Guid.NewGuid();
        var httpContext = new DefaultHttpContext {
            User = new ClaimsPrincipal(
                new ClaimsIdentity(
                    [new Claim(ClaimTypes.NameIdentifier, userId.ToString())],
                    "test")),
        };

        string partitionKey = InvokeGetPartitionKey(httpContext);

        Assert.Equal($"user:{userId:D}", partitionKey);
    }

    [Fact]
    public void Configure_WebhookPolicyFactory_CreatesPartition() {
        var options = new RateLimiterOptions();
        new RateLimiterOptionsSetup(MsOptions.Create(new ApiRateLimitingOptions())).Configure(options);
        object policy = FindPolicy(options, PresentationPolicyNames.WebhookRateLimitPolicyName);
        Delegate factory = Assert.Single(GetDelegates(policy));
        var httpContext = new DefaultHttpContext();
        httpContext.Connection.RemoteIpAddress = IPAddress.Parse("198.51.100.25");

        object? partition = factory.DynamicInvoke(httpContext);

        Assert.NotNull(partition);
    }

    [Fact]
    public void Configure_WebhookPolicyFactory_ProtectsYooKassaPartitionFromUntrustedSources() {
        var options = new RateLimiterOptions();
        new RateLimiterOptionsSetup(MsOptions.Create(new ApiRateLimitingOptions())).Configure(options);
        object policy = FindPolicy(options, PresentationPolicyNames.WebhookRateLimitPolicyName);
        Delegate factory = Assert.Single(GetDelegates(policy));
        DefaultHttpContext firstContext = CreateWebhookContext("YooKassa", "185.71.76.1");
        DefaultHttpContext secondContext = CreateWebhookContext(" yookassa", "77.75.156.11");
        DefaultHttpContext untrustedContext = CreateWebhookContext("YOOKASSA\t", "203.0.113.10");
        DefaultHttpContext stripeContext = CreateWebhookContext("stripe", "198.51.100.25");

        string firstPartitionKey = GetPartitionKey(factory.DynamicInvoke(firstContext));
        string secondPartitionKey = GetPartitionKey(factory.DynamicInvoke(secondContext));
        string untrustedPartitionKey = GetPartitionKey(factory.DynamicInvoke(untrustedContext));
        string stripePartitionKey = GetPartitionKey(factory.DynamicInvoke(stripeContext));

        Assert.Multiple(
            () => Assert.Equal("webhook:provider:yookassa", firstPartitionKey),
            () => Assert.Equal(firstPartitionKey, secondPartitionKey),
            () => Assert.Equal("webhook:yookassa:untrusted:ip:203.0.113.10", untrustedPartitionKey),
            () => Assert.False(string.Equals(firstPartitionKey, stripePartitionKey, StringComparison.Ordinal)));
    }

    [Theory]
    [InlineData(PresentationPolicyNames.ClientTelemetryRateLimitPolicyName)]
    [InlineData(PresentationPolicyNames.MarketingAttributionRateLimitPolicyName)]
    [InlineData(PresentationPolicyNames.TestDeliveryRateLimitPolicyName)]
    [InlineData(PresentationPolicyNames.WearableRateLimitPolicyName)]
    [InlineData(PresentationPolicyNames.FoodDataRateLimitPolicyName)]
    [InlineData(PresentationPolicyNames.SecretVerificationRateLimitPolicyName)]
    [InlineData(PresentationPolicyNames.BillingRateLimitPolicyName)]
    [InlineData(PresentationPolicyNames.ExportRateLimitPolicyName)]
    public void Configure_DedicatedPolicyFactory_CreatesPartition(string policyName) {
        var options = new RateLimiterOptions();
        new RateLimiterOptionsSetup(MsOptions.Create(new ApiRateLimitingOptions())).Configure(options);
        object policy = FindPolicy(options, policyName);
        Delegate factory = Assert.Single(GetDelegates(policy));
        var httpContext = new DefaultHttpContext();
        httpContext.Connection.RemoteIpAddress = IPAddress.Parse("198.51.100.25");

        object? partition = factory.DynamicInvoke(httpContext);

        Assert.NotNull(partition);
    }

    [Fact]
    public async Task Configure_OnRejected_WritesRetryAfterMetadata() {
        var options = new RateLimiterOptions();
        new RateLimiterOptionsSetup(MsOptions.Create(new ApiRateLimitingOptions())).Configure(options);
        var httpContext = new DefaultHttpContext();
        httpContext.Response.Body = new MemoryStream();
        var context = new OnRejectedContext {
            HttpContext = httpContext,
            Lease = new RetryAfterLease(TimeSpan.FromMilliseconds(1200)),
        };

        await options.OnRejected!(context, CancellationToken.None);

        Assert.Multiple(
            () => Assert.Equal(StatusCodes.Status429TooManyRequests, httpContext.Response.StatusCode),
            () => Assert.Equal("2", httpContext.Response.Headers.RetryAfter));
    }

    private static string InvokeGetPartitionKey(HttpContext httpContext) {
        MethodInfo? method = typeof(RateLimiterOptionsSetup).GetMethod(
            "GetPartitionKey",
            BindingFlags.NonPublic | BindingFlags.Static);

        Assert.NotNull(method);
        object? result = method.Invoke(null, [httpContext]);
        return Assert.IsType<string>(result);
    }

    private static object FindPolicy(RateLimiterOptions options, string policyName) {
        IEnumerable<IDictionary> dictionaries = typeof(RateLimiterOptions)
            .GetProperties(BindingFlags.Instance | BindingFlags.Public | BindingFlags.NonPublic)
            .Where(property => typeof(IDictionary).IsAssignableFrom(property.PropertyType))
            .Select(property => property.GetValue(options))
            .OfType<IDictionary>();
        IDictionary dictionary = Assert.Single(dictionaries, candidate => candidate.Contains(policyName));
        object? policy = dictionary[policyName];
        Assert.NotNull(policy);
        return policy;
    }

    private static DefaultHttpContext CreateWebhookContext(string provider, string remoteIpAddress) {
        var context = new DefaultHttpContext();
        context.Request.RouteValues["provider"] = provider;
        context.Connection.RemoteIpAddress = IPAddress.Parse(remoteIpAddress);
        return context;
    }

    private static string GetPartitionKey(object? partition) {
        Assert.NotNull(partition);
        PropertyInfo? property = partition.GetType().GetProperty(
            "PartitionKey",
            BindingFlags.Instance | BindingFlags.Public | BindingFlags.NonPublic);
        Assert.NotNull(property);
        object? value = property.GetValue(partition);
        if (value is string partitionKey) {
            return partitionKey;
        }

        Assert.NotNull(value);
        PropertyInfo? keyProperty = value.GetType().GetProperty(
            "Key",
            BindingFlags.Instance | BindingFlags.Public | BindingFlags.NonPublic);
        Assert.NotNull(keyProperty);
        return Assert.IsType<string>(keyProperty.GetValue(value));
    }

    private static IReadOnlyList<Delegate> GetDelegates(object instance) {
        List<Delegate> delegates = [];
        for (Type? type = instance.GetType(); type is not null; type = type.BaseType) {
            delegates.AddRange(type
                .GetFields(BindingFlags.Instance | BindingFlags.Public | BindingFlags.NonPublic | BindingFlags.DeclaredOnly)
                .Select(field => field.GetValue(instance))
                .OfType<Delegate>());
            delegates.AddRange(type
                .GetProperties(BindingFlags.Instance | BindingFlags.Public | BindingFlags.NonPublic | BindingFlags.DeclaredOnly)
                .Where(property => property.GetIndexParameters().Length == 0)
                .Select(property => property.GetValue(instance))
                .OfType<Delegate>());
        }

        return delegates;
    }

    [ExcludeFromCodeCoverage]
    private sealed class RetryAfterLease(TimeSpan retryAfter) : RateLimitLease {
        public override bool IsAcquired => false;

        public override IEnumerable<string> MetadataNames => [MetadataName.RetryAfter.Name];

        public override bool TryGetMetadata(string metadataName, out object? metadata) {
            if (string.Equals(metadataName, MetadataName.RetryAfter.Name, StringComparison.Ordinal)) {
                metadata = retryAfter;
                return true;
            }

            metadata = null;
            return false;
        }
    }
}
