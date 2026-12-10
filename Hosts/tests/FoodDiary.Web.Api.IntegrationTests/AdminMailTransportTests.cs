using System.Net;
using System.Text.Json;
using FoodDiary.Web.Api.IntegrationTests.TestInfrastructure;
using Microsoft.AspNetCore.Mvc.Testing;
using Microsoft.AspNetCore.TestHost;
using Microsoft.Extensions.DependencyInjection;

namespace FoodDiary.Web.Api.IntegrationTests;

[ExcludeFromCodeCoverage]
public sealed class AdminMailTransportTests(TransportApiWebApplicationFactory factory)
    : IClassFixture<TransportApiWebApplicationFactory> {
    [Theory]
    [InlineData("", "sender@example.test")]
    [InlineData("Reply-To: Replies <reply@example.test>\r\n", "reply@example.test")]
    [InlineData("Reply-To: reply@example.test, other@example.test\r\n", null)]
    public async Task ReplyUsesStoredAddressesAndKeepsTheSubmissionKeyAsync(string replyTo, string? expectedRecipient) {
        var messageId = Guid.NewGuid();
        var submissionId = Guid.NewGuid();
        string path = $"/api/v1/admin/mail-inbox/messages/{messageId}";
        var relayRequests = new List<JsonElement>();
        await using WebApplicationFactory<Program> configured = factory.WithWebHostBuilder(builder =>
            builder.ConfigureTestServices(services => {
                services.AddHttpClient("IMailInboxClient")
                    .ConfigurePrimaryHttpMessageHandler(() => new ReplyTestHandler((_, _) => Task.FromResult(new HttpResponseMessage(HttpStatusCode.OK) {
                        Content = JsonContent.Create(new {
                            id = messageId,
                            messageId = "parent@example.test",
                            fromAddress = "sender@example.test",
                            toRecipients = new[] { "feedback@fooddiary.club" },
                            subject = "Original",
                            rawMime = $"From: Sender <sender@example.test>\r\n{replyTo}Subject: Original\r\n\r\nMessage",
                            category = "general",
                            status = "received",
                            receivedAtUtc = DateTimeOffset.UnixEpoch,
                        }),
                    })));
                services.AddHttpClient("IMailRelayClient")
                    .ConfigurePrimaryHttpMessageHandler(() => new ReplyTestHandler(async (request, cancellationToken) => {
                        using var payload = JsonDocument.Parse(await request.Content!.ReadAsStringAsync(cancellationToken));
                        relayRequests.Add(payload.RootElement.Clone());
                        return new HttpResponseMessage(HttpStatusCode.Accepted) {
                            Content = JsonContent.Create(new { id = Guid.NewGuid(), status = "pending" }),
                        };
                    }));
            }));
        using HttpClient client = configured.CreateClient();
        client.DefaultRequestHeaders.Add(TestAuthenticationHandler.AuthenticateHeader, "true");
        client.DefaultRequestHeaders.Add(TestAuthenticationHandler.UserIdHeader, Guid.NewGuid().ToString());
        client.DefaultRequestHeaders.Add(TestAuthenticationHandler.RoleHeader, "Admin");

        using var message = JsonDocument.Parse(await client.GetStringAsync(path));
        var draft = new { submissionId, textBody = "Hello <example>\nThanks!" };
        using HttpResponseMessage response = await client.PostAsJsonAsync(path + "/reply", draft);
        if (expectedRecipient is null) {
            Assert.Equal(HttpStatusCode.Conflict, response.StatusCode);
            Assert.Empty(relayRequests);
            return;
        }

        JsonElement address = message.RootElement.GetProperty("replyAddress");
        Assert.Equal("feedback@fooddiary.club", address.GetProperty("fromAddress").GetString());
        Assert.Equal(expectedRecipient, address.GetProperty("toAddress").GetString());
        Assert.Equal(HttpStatusCode.NoContent, response.StatusCode);
        using HttpResponseMessage retry = await client.PostAsJsonAsync(path + "/reply", draft);
        Assert.Equal(HttpStatusCode.NoContent, retry.StatusCode);
        Assert.Equal(2, relayRequests.Count);

        JsonElement sent = relayRequests[0];
        Assert.Equal("feedback@fooddiary.club", sent.GetProperty("fromAddress").GetString());
        Assert.Equal(expectedRecipient, sent.GetProperty("to")[0].GetString());
        Assert.Equal("Re: Original", sent.GetProperty("subject").GetString());
        Assert.Equal("<div>Hello &lt;example&gt;<br>Thanks!</div>", sent.GetProperty("htmlBody").GetString());
        Assert.Equal("parent@example.test", sent.GetProperty("inReplyTo").GetString());
        Assert.Equal(messageId.ToString(), sent.GetProperty("correlationId").GetString());
        Assert.Equal("admin_mail_reply", sent.GetProperty("purpose").GetString());
        Assert.Equal($"mail-reply:{messageId:N}:{submissionId:N}", sent.GetProperty("idempotencyKey").GetString());
        Assert.Equal(sent.GetProperty("idempotencyKey").GetString(), relayRequests[1].GetProperty("idempotencyKey").GetString());
    }

    [Theory]
    [InlineData("/api/v1/admin/outgoing-emails", "Admin.OutgoingMailUnavailable")]
    [InlineData("/api/v1/admin/mail-inbox/messages/page", "Admin.MailInboxUnavailable")]
    [InlineData("/api/v1/admin/mail-inbox/messages/page?recipient=feedback%40fooddiary.club", "Admin.MailInboxUnavailable")]
    public async Task MailPage_ReportsDependencyFailureAndRecoversOnRetryAsync(string path, string errorCode) {
        var upstream = new MailEndpoint();
        await using WebApplicationFactory<Program> configured = factory.WithWebHostBuilder(builder =>
            builder.ConfigureTestServices(services => {
                services.AddHttpClient("IMailInboxClient")
                    .ConfigurePrimaryHttpMessageHandler(() => upstream.CreateHandler());
                services.AddHttpClient("IMailRelayJournalClient")
                    .ConfigurePrimaryHttpMessageHandler(() => upstream.CreateHandler());
            }));
        using HttpClient client = configured.CreateClient();
        client.DefaultRequestHeaders.Add(TestAuthenticationHandler.AuthenticateHeader, "true");
        client.DefaultRequestHeaders.Add(TestAuthenticationHandler.UserIdHeader, Guid.NewGuid().ToString());
        client.DefaultRequestHeaders.Add(TestAuthenticationHandler.RoleHeader, "Admin");

        using HttpResponseMessage failed = await client.GetAsync(path);
        Assert.Equal(HttpStatusCode.BadGateway, failed.StatusCode);
        using var error = JsonDocument.Parse(await failed.Content.ReadAsStringAsync());
        Assert.Equal(errorCode, error.RootElement.GetProperty("error").GetString());
        Assert.Equal("A required dependency could not complete the request.", error.RootElement.GetProperty("message").GetString());

        upstream.IsAvailable = true;
        using HttpResponseMessage recovered = await client.GetAsync(path);
        Assert.Equal(HttpStatusCode.OK, recovered.StatusCode);
        using var page = JsonDocument.Parse(await recovered.Content.ReadAsStringAsync());
        Assert.Equal(0, page.RootElement.GetProperty("totalItems").GetInt64());
        if (path.Contains("recipient=", StringComparison.Ordinal)) {
            Assert.Contains("recipient=feedback%40fooddiary.club", upstream.LastQuery, StringComparison.Ordinal);
        }
    }

    [ExcludeFromCodeCoverage]
    private sealed class ReplyTestHandler(Func<HttpRequestMessage, CancellationToken, Task<HttpResponseMessage>> handle) : HttpMessageHandler {
        protected override Task<HttpResponseMessage> SendAsync(HttpRequestMessage request, CancellationToken cancellationToken) =>
            handle(request, cancellationToken);
    }

    [ExcludeFromCodeCoverage]
    private sealed class MailEndpoint {
        public bool IsAvailable { get; set; }
        public string LastQuery { get; private set; } = string.Empty;

        public HttpMessageHandler CreateHandler() => new Handler(this);

        [ExcludeFromCodeCoverage]
        private sealed class Handler(MailEndpoint endpoint) : HttpMessageHandler {
            protected override Task<HttpResponseMessage> SendAsync(HttpRequestMessage request, CancellationToken cancellationToken) {
                endpoint.LastQuery = request.RequestUri!.Query;
                return Task.FromResult(endpoint.IsAvailable
                    ? new HttpResponseMessage(HttpStatusCode.OK) { Content = JsonContent.Create(new { items = Array.Empty<object>(), totalItems = 0 }) }
                    : new HttpResponseMessage(HttpStatusCode.NotImplemented));
            }
        }
    }
}
