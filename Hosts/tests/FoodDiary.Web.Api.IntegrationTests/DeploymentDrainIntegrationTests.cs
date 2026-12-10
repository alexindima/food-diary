using System.Net;
using System.Net.WebSockets;
using System.Text;
using System.Text.Json;
using FoodDiary.Presentation.Api.Features.Version;
using FoodDiary.Presentation.Api.Filters;
using FoodDiary.Presentation.Api.Services.Deployment;
using Microsoft.AspNetCore.Builder;
using Microsoft.AspNetCore.Hosting;
using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.SignalR;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Logging;

namespace FoodDiary.Web.Api.IntegrationTests;

[ExcludeFromCodeCoverage]
public sealed class DeploymentDrainIntegrationTests {
    private const string Sha = "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa";

    [Fact]
    public async Task Drain_ClosesRealWebSocketWithReconnect_AndPreservesInFlightHttpAsync() {
        using var timeout = new CancellationTokenSource(TimeSpan.FromSeconds(20));
        CancellationToken cancellationToken = timeout.Token;
        var ready = new TaskCompletionSource(TaskCreationOptions.RunContinuationsAsynchronously);
        var release = new TaskCompletionSource(TaskCreationOptions.RunContinuationsAsynchronously);
        await using WebApplication app = CreateApp();
        app.MapGet("/slow", async (HttpContext context) => {
            ready.TrySetResult();
            await release.Task.WaitAsync(context.RequestAborted);
            return TypedResults.Text("completed");
        });
        await app.StartAsync(cancellationToken);
        using var client = new HttpClient { BaseAddress = new Uri(app.Urls.Single()) };
        using ClientWebSocket socket = await ConnectAsync(client.BaseAddress, cancellationToken);
        Task<HttpResponseMessage> slow = client.GetAsync("/slow", cancellationToken);
        await ready.Task.WaitAsync(cancellationToken);
        try {
            using HttpResponseMessage drain = await ControlAsync(client, drain: true, cancellationToken);
            Assert.Equal(HttpStatusCode.OK, drain.StatusCode);
            JsonElement close = await ReadMessageAsync(socket, 7, cancellationToken);
            Assert.True(close.GetProperty("allowReconnect").GetBoolean());
            Assert.False(slow.IsCompleted, "Closing hubs must not abort an ordinary HTTP response.");
            release.TrySetResult();
            using HttpResponseMessage response = await slow;
            Assert.Equal(HttpStatusCode.OK, response.StatusCode);
            Assert.Equal("completed", await response.Content.ReadAsStringAsync(cancellationToken));
            using HttpResponseMessage resume = await ControlAsync(client, drain: false, cancellationToken);
            Assert.Equal(HttpStatusCode.OK, resume.StatusCode);
            using ClientWebSocket reconnected = await ConnectAsync(client.BaseAddress, cancellationToken);
            await SendAsync(reconnected, "{\"type\":1,\"invocationId\":\"1\",\"target\":\"Echo\",\"arguments\":[\"resumed\"]}", cancellationToken);
            JsonElement completion = await ReadMessageAsync(reconnected, 3, cancellationToken);
            Assert.Equal("resumed", completion.GetProperty("result").GetString());
        } finally {
            release.TrySetResult();
        }
    }

    [Fact]
    public async Task Draining_RejectsNewNegotiationUntilResumeAsync() {
        using var timeout = new CancellationTokenSource(TimeSpan.FromSeconds(15));
        CancellationToken cancellationToken = timeout.Token;
        await using WebApplication app = CreateApp();
        await app.StartAsync(cancellationToken);
        using var client = new HttpClient { BaseAddress = new Uri(app.Urls.Single()) };
        using HttpResponseMessage response = await ControlAsync(client, drain: true, cancellationToken);
        Assert.Equal(HttpStatusCode.OK, response.StatusCode);
        using HttpResponseMessage rejected = await client.PostAsync("/hubs/test/negotiate?negotiateVersion=1", content: null, cancellationToken);
        Assert.Equal(HttpStatusCode.ServiceUnavailable, rejected.StatusCode);
        Assert.Equal(TimeSpan.FromSeconds(30), rejected.Headers.RetryAfter?.Delta);
        using HttpResponseMessage resume = await ControlAsync(client, drain: false, cancellationToken);
        Assert.Equal(HttpStatusCode.OK, resume.StatusCode);
        using ClientWebSocket socket = await ConnectAsync(client.BaseAddress, cancellationToken);
        await SendAsync(socket, "{\"type\":1,\"invocationId\":\"1\",\"target\":\"Echo\",\"arguments\":[\"resumed\"]}", cancellationToken);
        JsonElement completion = await ReadMessageAsync(socket, 3, cancellationToken);
        Assert.Equal("resumed", completion.GetProperty("result").GetString());
    }

    [Fact]
    public async Task TerminalHubClosure_DoesNotPermitReconnectAsync() {
        using var timeout = new CancellationTokenSource(TimeSpan.FromSeconds(15));
        CancellationToken cancellationToken = timeout.Token;
        await using WebApplication app = CreateApp();
        await app.StartAsync(cancellationToken);
        using var client = new HttpClient { BaseAddress = new Uri(app.Urls.Single()) };
        using ClientWebSocket socket = await ConnectAsync(client.BaseAddress, cancellationToken);
        await SendAsync(socket, "{\"type\":1,\"target\":\"TerminalClose\",\"arguments\":[]}", cancellationToken);
        JsonElement close = await ReadMessageAsync(socket, 7, cancellationToken);
        Assert.False(close.TryGetProperty("allowReconnect", out JsonElement allowed) && allowed.GetBoolean());
    }

    [Theory]
    [InlineData("Origin", "https://fooddiary.club")]
    [InlineData("X-Forwarded-For", "127.0.0.1")]
    [InlineData("X-Forwarded-Host", "localhost")]
    public async Task ForwardedOrBrowserControl_CannotCloseRealConnectionsAsync(string header, string value) {
        using var timeout = new CancellationTokenSource(TimeSpan.FromSeconds(15));
        CancellationToken cancellationToken = timeout.Token;
        await using WebApplication app = CreateApp();
        await app.StartAsync(cancellationToken);
        using var client = new HttpClient { BaseAddress = new Uri(app.Urls.Single()) };
        using ClientWebSocket socket = await ConnectAsync(client.BaseAddress, cancellationToken);
        using var request = new HttpRequestMessage(HttpMethod.Post, DeploymentRealtimeDrainMiddleware.DrainPath);
        request.Headers.Add(DeploymentRealtimeDrainMiddleware.SourceHeader, Sha);
        request.Headers.Add(header, value);
        using HttpResponseMessage response = await client.SendAsync(request, cancellationToken);
        Assert.Equal(HttpStatusCode.NotFound, response.StatusCode);
        await SendAsync(socket, "{\"type\":1,\"invocationId\":\"1\",\"target\":\"Echo\",\"arguments\":[\"still connected\"]}", cancellationToken);
        JsonElement completion = await ReadMessageAsync(socket, 3, cancellationToken);
        Assert.Equal("still connected", completion.GetProperty("result").GetString());
    }

    private static WebApplication CreateApp() {
        WebApplicationBuilder builder = WebApplication.CreateSlimBuilder();
        builder.Logging.ClearProviders();
        builder.WebHost.ConfigureKestrel(options => options.Listen(IPAddress.Loopback, 0));
        builder.Services.AddSingleton<DeploymentRealtimeConnections>();
        builder.Services.AddSingleton<DeploymentRealtimeHubFilter>();
        builder.Services.AddSingleton<IApiVersionInfo, TestVersion>();
        builder.Services.AddSignalR(options => options.AddFilter<DeploymentRealtimeHubFilter>());
        WebApplication app = builder.Build();
        app.UseMiddleware<DeploymentRealtimeDrainMiddleware>();
        app.UseForwardedHeaders();
        app.MapHub<TestHub>("/hubs/test");
        return app;
    }

    private static async Task<ClientWebSocket> ConnectAsync(Uri origin, CancellationToken cancellationToken) {
        var socket = new ClientWebSocket();
        try {
            await socket.ConnectAsync(new UriBuilder(origin) { Scheme = "ws", Path = "/hubs/test" }.Uri, cancellationToken);
            await SendAsync(socket, "{\"protocol\":\"json\",\"version\":1}", cancellationToken);
            return socket;
        } catch {
            socket.Dispose();
            throw;
        }
    }

    private static async Task SendAsync(ClientWebSocket socket, string message, CancellationToken cancellationToken) =>
        await socket.SendAsync(Encoding.UTF8.GetBytes(message + "\u001e").AsMemory(), WebSocketMessageType.Text,
            endOfMessage: true, cancellationToken);

    private static async Task<JsonElement> ReadMessageAsync(ClientWebSocket socket, int type, CancellationToken cancellationToken) {
        byte[] buffer = new byte[4096];
        while (true) {
            await using var message = new MemoryStream();
            WebSocketReceiveResult received;
            do {
                received = await socket.ReceiveAsync(new ArraySegment<byte>(buffer), cancellationToken);
                Assert.Equal(WebSocketMessageType.Text, received.MessageType);
                await message.WriteAsync(buffer.AsMemory(0, received.Count), cancellationToken);
            } while (!received.EndOfMessage);
            foreach (string frame in Encoding.UTF8.GetString(message.ToArray()).Split('\u001e', StringSplitOptions.RemoveEmptyEntries)) {
                using var document = JsonDocument.Parse(frame);
                if (document.RootElement.TryGetProperty("type", out JsonElement kind) && kind.GetInt32() == type) {
                    return document.RootElement.Clone();
                }
            }
        }
    }

    private static Task<HttpResponseMessage> ControlAsync(HttpClient client, bool drain, CancellationToken cancellationToken) {
        var request = new HttpRequestMessage(HttpMethod.Post, drain ? DeploymentRealtimeDrainMiddleware.DrainPath : DeploymentRealtimeDrainMiddleware.ResumePath);
        request.Headers.Add(DeploymentRealtimeDrainMiddleware.SourceHeader, Sha);
        return SendControlAsync(client, request, cancellationToken);
    }

    private static async Task<HttpResponseMessage> SendControlAsync(HttpClient client, HttpRequestMessage request, CancellationToken cancellationToken) {
        using (request) {
            return await client.SendAsync(request, cancellationToken);
        }
    }

    [ExcludeFromCodeCoverage]
    public sealed class TestHub : Hub {
        public string Echo(string value) => value;
        public void TerminalClose() => Context.Abort();
    }

    [ExcludeFromCodeCoverage]
    private sealed class TestVersion : IApiVersionInfo {
        public string CommitSha => Sha;
        public string ImageTag => "sha-" + Sha;
        public string Environment => "Testing";
        public string ApplicationVersion => "test";
        public DateTimeOffset StartedAtUtc => DateTimeOffset.UnixEpoch;
    }
}
