using System.Net;
using FoodDiary.Web.Api.IntegrationTests.TestInfrastructure;
using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.Mvc.Testing;
using Microsoft.Extensions.Configuration;

namespace FoodDiary.Web.Api.IntegrationTests;

[ExcludeFromCodeCoverage]
public sealed class CloudflareRateLimitingIntegrationTests {
    private const string Proxy = "192.0.2.10";
    private const string Edge = "104.16.1.2";
    private const string OtherEdge = "2606:4700::1234";
    private const string Visitor = "198.51.100.1";
    private const string OtherVisitor = "2001:db8::2";

    [Theory]
    [InlineData(false)]
    [InlineData(true)]
    public async Task Cloudflare_SeparatesVisitorsAndKeepsBudgetAcrossEdgesAsync(bool signIn) {
        await using var factory = new TransportApiWebApplicationFactory();
        await using WebApplicationFactory<Program> app = CreateApp(factory);
        int allowed = signIn ? StatusCodes.Status400BadRequest : StatusCodes.Status200OK;

        Assert.Equal(allowed, await RequestAsync(app, Proxy, Edge, Visitor, signIn));
        Assert.Equal(allowed, await RequestAsync(app, Proxy, Edge, OtherVisitor, signIn));
        Assert.Equal(StatusCodes.Status429TooManyRequests, await RequestAsync(app, Proxy, OtherEdge, "::ffff:" + Visitor, signIn));
        Assert.Equal(StatusCodes.Status429TooManyRequests, await RequestAsync(app, Proxy, OtherEdge, OtherVisitor, signIn));
    }

    [Theory]
    [InlineData(Proxy, "198.51.100.10")]
    [InlineData("192.0.2.11", Edge)]
    public async Task DirectClients_CannotChoosePartitionsThroughHeadersAsync(string peer, string forwarded) {
        await using var factory = new TransportApiWebApplicationFactory();
        await using WebApplicationFactory<Program> app = CreateApp(factory);
        Assert.Equal(StatusCodes.Status200OK, await RequestAsync(app, peer, forwarded, Visitor));
        Assert.Equal(StatusCodes.Status429TooManyRequests, await RequestAsync(app, peer, forwarded, OtherVisitor));
    }

    [Fact]
    public async Task Cloudflare_MissingOrAmbiguousAddressFallsBackToEdgeAsync() {
        await using var factory = new TransportApiWebApplicationFactory();
        await using WebApplicationFactory<Program> app = CreateApp(factory);
        Assert.Equal(StatusCodes.Status200OK, await RequestAsync(app, Proxy, Edge, visitor: null));
        foreach (string invalid in new[] { "invalid", "127.1", Visitor + ", " + OtherVisitor, "fe80::1%3" }) {
            Assert.Equal(StatusCodes.Status429TooManyRequests, await RequestAsync(app, Proxy, Edge, invalid));
        }
        Assert.Equal(StatusCodes.Status200OK, await RequestAsync(app, Proxy, Edge, Visitor));
    }

    private static WebApplicationFactory<Program> CreateApp(TransportApiWebApplicationFactory factory) =>
        factory.WithWebHostBuilder(builder => builder.ConfigureAppConfiguration((_, configuration) =>
            configuration.AddInMemoryCollection(new Dictionary<string, string?>(StringComparer.Ordinal) {
                ["ForwardedHeaders:KnownProxies:0"] = Proxy,
                ["ForwardedHeaders:ForwardLimit"] = "1",
                ["RateLimiting:AuthConfiguration:PermitLimit"] = "1",
                ["RateLimiting:Auth:PermitLimit"] = "1",
                ["RateLimiting:GoogleLogin:PermitLimit"] = "1",
            })));

    private static async Task<int> RequestAsync(WebApplicationFactory<Program> app, string peer, string forwarded,
        string? visitor, bool signIn = false) {
        HttpContext result = await app.Server.SendAsync(context => {
            context.Connection.RemoteIpAddress = IPAddress.Parse(peer);
            context.Request.Headers["X-Forwarded-For"] = forwarded;
            context.Request.Headers["CF-Connecting-IP"] = visitor;
            context.Request.Method = signIn ? HttpMethods.Post : HttpMethods.Get;
            context.Request.Path = signIn ? "/api/v1/auth/google" : "/api/v1/auth/telegram/configuration";
            if (signIn) {
                context.Request.Headers.XRequestedWith = "XMLHttpRequest";
                context.Request.ContentType = "application/json";
                context.Request.Body = new MemoryStream("{}"u8.ToArray());
                context.Request.ContentLength = context.Request.Body.Length;
            }
        });
        return result.Response.StatusCode;
    }
}
