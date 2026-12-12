using FoodDiary.Web.Api.Extensions;
using Microsoft.AspNetCore.Hosting;
using Microsoft.AspNetCore.Http;

namespace FoodDiary.Web.Api.Tests.Extensions;

[ExcludeFromCodeCoverage]
public sealed class SecurityHeadersMiddlewareTests {
    [Theory]
    [InlineData("X-Content-Type-Options", "nosniff")]
    [InlineData("X-Frame-Options", "DENY")]
    [InlineData("Referrer-Policy", "strict-origin-when-cross-origin")]
    [InlineData("Permissions-Policy", "camera=(), microphone=(), geolocation=()")]
    [InlineData("X-Permitted-Cross-Domain-Policies", "none")]
    public async Task Middleware_SetsSecurityHeader(string name, string expected) {
        IHeaderDictionary headers = await InvokeMiddleware();

        Assert.Equal(expected, headers[name].ToString());
    }

    [Fact]
    public async Task Middleware_ForSwaggerInDevelopment_AllowsRequiredLocalAssets() {
        IHeaderDictionary headers = await InvokeMiddleware("Development", "/swagger/index.html");

        string policy = headers.ContentSecurityPolicy.ToString();
        Assert.Multiple(
            () => Assert.Contains("script-src 'self' 'unsafe-inline'", policy, StringComparison.Ordinal),
            () => Assert.Contains("style-src 'self' 'unsafe-inline'", policy, StringComparison.Ordinal),
            () => Assert.Contains("connect-src 'self'", policy, StringComparison.Ordinal),
            () => Assert.Contains("frame-ancestors 'none'", policy, StringComparison.Ordinal));
    }

    [Theory]
    [InlineData("Production", "/api/test")]
    [InlineData("Development", "/api/v1/users")]
    [InlineData("Production", "/swagger/index.html")]
    public async Task Middleware_OutsideDevelopmentSwagger_UsesStrictContentSecurityPolicy(
        string environmentName,
        string path) {
        IHeaderDictionary headers = await InvokeMiddleware(environmentName, path);

        Assert.Equal("default-src 'none'; frame-ancestors 'none'", headers.ContentSecurityPolicy.ToString());
    }

    [Fact]
    public async Task Middleware_CallsNextDelegate() {
        bool nextCalled = false;
        IWebHostEnvironment environment = CreateEnvironment("Production");
        var middleware = new SecurityHeadersMiddleware(_ => {
            nextCalled = true;
            return Task.CompletedTask;
        }, environment);

        await middleware.InvokeAsync(new DefaultHttpContext());

        Assert.True(nextCalled);
    }

    private static async Task<IHeaderDictionary> InvokeMiddleware(
        string environmentName = "Production",
        string path = "/api/test") {
        var context = new DefaultHttpContext();
        context.Request.Path = path;
        var middleware = new SecurityHeadersMiddleware(_ => Task.CompletedTask, CreateEnvironment(environmentName));

        await middleware.InvokeAsync(context).ConfigureAwait(false);

        return context.Response.Headers;
    }

    private static IWebHostEnvironment CreateEnvironment(string environmentName) {
        IWebHostEnvironment environment = Substitute.For<IWebHostEnvironment>();
        environment.EnvironmentName.Returns(environmentName);
        return environment;
    }
}
