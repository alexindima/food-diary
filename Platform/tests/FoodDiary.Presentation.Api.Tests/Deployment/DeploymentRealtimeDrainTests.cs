using System.Net;
using System.Text.Json;
using FoodDiary.Presentation.Api.Features.Version;
using FoodDiary.Presentation.Api.Filters;
using FoodDiary.Presentation.Api.Services.Deployment;
using Microsoft.AspNetCore.Builder;
using Microsoft.AspNetCore.Connections.Features;
using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.Http.Features;
using Microsoft.AspNetCore.SignalR;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Options;
using Microsoft.Extensions.Primitives;

namespace FoodDiary.Presentation.Api.Tests.Deployment;

[ExcludeFromCodeCoverage]
public sealed class DeploymentRealtimeDrainTests {
    private const string Sha = "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa";

    [Theory]
    [InlineData("127.0.0.1")]
    [InlineData("::1")]
    [InlineData("::ffff:127.0.0.1")]
    [InlineData("172.18.0.1")]
    [InlineData("::ffff:172.18.0.1")]
    public async Task HostLocalDrain_RequestsOnlyRealtimeClosureAndReturnsSourceAsync(string remote) {
        var connections = new DeploymentRealtimeConnections();
        IConnectionLifetimeNotificationFeature transport = Substitute.For<IConnectionLifetimeNotificationFeature>();
        using IDisposable registration = connections.Track(transport);
        DefaultHttpContext context = Context(remote);
        await InvokeAsync(context, connections);
        Assert.Equal(StatusCodes.Status200OK, context.Response.StatusCode);
        Assert.Equal("no-store", context.Response.Headers.CacheControl);
        transport.Received(1).RequestClose();
        context.Response.Body.Position = 0;
        using JsonDocument body = await JsonDocument.ParseAsync(context.Response.Body, cancellationToken: context.RequestAborted);
        Assert.Equal(Sha, body.RootElement.GetProperty("commitSha").GetString());
        Assert.True(body.RootElement.GetProperty("draining").GetBoolean());
        Assert.Equal(1, body.RootElement.GetProperty("connectionsRequested").GetInt32());
    }

    [Theory]
    [InlineData("203.0.113.10", "localhost", null, null)]
    [InlineData("172.18.0.2", "localhost", null, null)]
    [InlineData("127.0.0.1", "fooddiary.club", null, null)]
    [InlineData("127.0.0.1", "localhost", "Origin", "https://fooddiary.club")]
    [InlineData("127.0.0.1", "localhost", "X-Forwarded-For", "127.0.0.1")]
    [InlineData("127.0.0.1", "localhost", "Forwarded", "for=127.0.0.1")]
    [InlineData("127.0.0.1", "localhost", "X-Original-For", "127.0.0.1")]
    [InlineData("127.0.0.1", "localhost", "X-FoodDiary-Deployment-Sha", "bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb")]
    public async Task UntrustedControl_HasNoSideEffectsAsync(string remote, string host, string? header, string? value) {
        var connections = new DeploymentRealtimeConnections();
        IConnectionLifetimeNotificationFeature transport = Substitute.For<IConnectionLifetimeNotificationFeature>();
        using IDisposable registration = connections.Track(transport);
        DefaultHttpContext context = Context(remote);
        context.Request.Host = new HostString(host);
        if (header is not null) {
            context.Request.Headers[header] = value;
        }
        await InvokeAsync(context, connections);
        Assert.Equal(StatusCodes.Status404NotFound, context.Response.StatusCode);
        transport.DidNotReceive().RequestClose();
        IConnectionLifetimeNotificationFeature arriving = Substitute.For<IConnectionLifetimeNotificationFeature>();
        using IDisposable next = connections.Track(arriving);
        arriving.DidNotReceive().RequestClose();
    }

    [Theory]
    [InlineData(false)]
    [InlineData(true)]
    public async Task InvalidMethodOrDuplicateSource_HasNoSideEffectsAsync(bool duplicate) {
        var connections = new DeploymentRealtimeConnections();
        DefaultHttpContext context = Context("127.0.0.1");
        if (duplicate) {
            context.Request.Headers[DeploymentRealtimeDrainMiddleware.SourceHeader] = new StringValues([Sha, Sha]);
        } else {
            context.Request.Method = HttpMethods.Get;
        }
        await InvokeAsync(context, connections);
        Assert.Equal(StatusCodes.Status404NotFound, context.Response.StatusCode);
    }

    [Fact]
    public async Task DrainingClosesArrivals_AndResumeAllowsConnectionsAgainAsync() {
        var connections = new DeploymentRealtimeConnections();
        await InvokeAsync(Context("127.0.0.1"), connections);
        IConnectionLifetimeNotificationFeature arriving = Substitute.For<IConnectionLifetimeNotificationFeature>();
        using IDisposable registration = connections.Track(arriving);
        arriving.Received(1).RequestClose();
        DefaultHttpContext resume = Context("127.0.0.1");
        resume.Request.Path = DeploymentRealtimeDrainMiddleware.ResumePath;
        await InvokeAsync(resume, connections);
        IConnectionLifetimeNotificationFeature resumed = Substitute.For<IConnectionLifetimeNotificationFeature>();
        using IDisposable next = connections.Track(resumed);
        resumed.DidNotReceive().RequestClose();
        Assert.Equal(StatusCodes.Status200OK, resume.Response.StatusCode);
    }

    [Fact]
    public async Task HubDisconnectAndFailedConnect_RemoveOwnedRegistrationAsync() {
        var connections = new DeploymentRealtimeConnections();
        var filter = new DeploymentRealtimeHubFilter(connections);
        IConnectionLifetimeNotificationFeature transport = Substitute.For<IConnectionLifetimeNotificationFeature>();
        HubCallerContext caller = Substitute.For<HubCallerContext>();
        var features = new FeatureCollection();
        features.Set(transport);
        caller.Features.Returns(features);
        caller.Items.Returns(new Dictionary<object, object?>());
        await using ServiceProvider services = new ServiceCollection().BuildServiceProvider();
        var context = new HubLifetimeContext(caller, services, new TestHub());
        await filter.OnConnectedAsync(context, _ => Task.CompletedTask);
        await filter.OnDisconnectedAsync(context, exception: null, (_, _) => Task.CompletedTask);
        Assert.Equal(0, connections.SetDraining(enabled: true).ConnectionsRequested);
        connections.SetDraining(enabled: false);
        await Assert.ThrowsAsync<InvalidOperationException>(() =>
            filter.OnConnectedAsync(context, _ => throw new InvalidOperationException("fixture")));
        Assert.Equal(0, connections.SetDraining(enabled: true).ConnectionsRequested);
    }

    [Fact]
    public async Task OrdinaryHttp_ContinuesThroughThePipelineAsync() {
        DefaultHttpContext context = Context("203.0.113.1");
        context.Request.Path = "/api/v1/ordinary";
        bool called = false;
        var middleware = new DeploymentRealtimeDrainMiddleware(_ => {
            called = true;
            return Task.CompletedTask;
        });
        await middleware.InvokeAsync(context, new DeploymentRealtimeConnections(), Version(), Options.Create(new ForwardedHeadersOptions()));
        Assert.True(called);
    }

    private static DefaultHttpContext Context(string remote) {
        var context = new DefaultHttpContext();
        context.Connection.RemoteIpAddress = IPAddress.Parse(remote);
        context.Request.Host = new HostString("localhost", 5000);
        context.Request.Method = HttpMethods.Post;
        context.Request.Path = DeploymentRealtimeDrainMiddleware.DrainPath;
        context.Request.Headers[DeploymentRealtimeDrainMiddleware.SourceHeader] = Sha;
        context.Response.Body = new MemoryStream();
        return context;
    }

    private static IApiVersionInfo Version() {
        IApiVersionInfo version = Substitute.For<IApiVersionInfo>();
        version.CommitSha.Returns(Sha);
        return version;
    }

    private static Task InvokeAsync(HttpContext context, DeploymentRealtimeConnections connections) {
        var forwarding = new ForwardedHeadersOptions();
        forwarding.KnownProxies.Add(IPAddress.Parse("172.18.0.1"));
        var middleware = new DeploymentRealtimeDrainMiddleware(_ => throw new InvalidOperationException("Control must not continue the pipeline"));
        return middleware.InvokeAsync(context, connections, Version(), Options.Create(forwarding));
    }

    [ExcludeFromCodeCoverage]
    private sealed class TestHub : Hub;
}
