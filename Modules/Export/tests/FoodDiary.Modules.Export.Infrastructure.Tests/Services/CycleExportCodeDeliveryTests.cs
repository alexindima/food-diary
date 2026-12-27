using System.Net;
using System.Text.Json;
using FoodDiary.Email.Contracts.Email.Common;
using FoodDiary.Modules.Export.Application.Abstractions.Common;
using FoodDiary.Modules.Export.Infrastructure.Services;
using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.DependencyInjection;

namespace FoodDiary.Modules.Export.Infrastructure.Tests.Services;

[ExcludeFromCodeCoverage]
public sealed class CycleExportCodeDeliveryTests {
    private const string Code = "012345";
    private const string Owner = "owner@example.test";
    private const string TelegramId = "12345678901";
    private const string Delivered = """{"ok":true,"result":{"message_id":17,"chat":{"id":12345678901,"type":"private"}}}""";
    private static readonly DateOnly From = new(2026, 11, 28);
    private static readonly DateOnly To = new(2026, 12, 27);
    private static readonly EmailOptions Options = new() { FromAddress = "service@example.test" };

    [Fact]
    public void Registration_ResolvesDeliveryWithoutRedirectsCookiesProxyOrHttpLogging() {
        var services = new ServiceCollection();
        services.AddScoped<IEmailTransport>(_ => new FakeEmailTransport());
        services.AddSingleton(Options);
        services.AddSingleton<IConfiguration>(Configuration());
        services.AddExportInfrastructure();
        using ServiceProvider provider = services.BuildServiceProvider(validateScopes: true);
        using IServiceScope scope = provider.CreateScope();
        Assert.IsType<CycleExportCodeDelivery>(scope.ServiceProvider.GetRequiredService<ICycleExportCodeDelivery>());
        const string name = nameof(ICycleExportCodeDelivery);
        using HttpClient client = provider.GetRequiredService<IHttpClientFactory>().CreateClient(name);
        Assert.Equal(TimeSpan.FromSeconds(8), client.Timeout);
        Assert.Equal(64 * 1024, client.MaxResponseContentBufferSize);
        HttpMessageHandler handler = provider.GetRequiredService<IHttpMessageHandlerFactory>().CreateHandler(name);
        while (handler is DelegatingHandler wrapper) {
            Assert.DoesNotContain("Logging", wrapper.GetType().Name, StringComparison.Ordinal);
            handler = Assert.IsAssignableFrom<HttpMessageHandler>(wrapper.InnerHandler);
        }
        SocketsHttpHandler primary = Assert.IsType<SocketsHttpHandler>(handler);
        Assert.False(primary.AllowAutoRedirect);
        Assert.False(primary.UseCookies);
        Assert.False(primary.UseProxy);
    }

    [Theory]
    [InlineData("ru-RU", "с 28.11.2026 по 27.12.2026", "5 минут")]
    [InlineData(null, "from 2026-11-28 to 2026-12-27", "5 minutes")]
    public async Task Email_DeliversPrivateCodeOnlyToSelectedAddress(string? language, string dates, string lifetime) {
        var email = new FakeEmailTransport();
        var telegram = new FakeTelegramHandler();
        using var client = new HttpClient(telegram);
        var delivery = new CycleExportCodeDelivery(client, email, Options, Configuration());

        Assert.True(await delivery.SendAsync("email", Owner, language, Code, From, To, CancellationToken.None));

        Assert.Null(telegram.Body);
        EmailMessage message = Assert.Single(email.Messages);
        Assert.Equal(Owner, Assert.Single(message.ToAddresses));
        Assert.Equal(Options.FromAddress, message.FromAddress);
        Assert.Equal("data_export_confirmation", message.Purpose);
        Assert.DoesNotContain(Code, message.Subject, StringComparison.Ordinal);
        Assert.Contains(Code, message.HtmlBody, StringComparison.Ordinal);
        Assert.NotNull(message.TextBody);
        AssertMessage(message.TextBody, dates, lifetime);
    }

    [Theory]
    [InlineData(true, "ru", "/test/sendMessage", "с 28.11.2026 по 27.12.2026", "5 минут")]
    [InlineData(false, "en", "/sendMessage", "from 2026-11-28 to 2026-12-27", "5 minutes")]
    public async Task Telegram_ProtectsMessageInLinkedChat(bool test, string language, string path, string dates, string lifetime) {
        var email = new FakeEmailTransport();
        var telegram = new FakeTelegramHandler();
        using var client = new HttpClient(telegram);
        var delivery = new CycleExportCodeDelivery(client, email, Options, Configuration(test: test));

        Assert.True(await delivery.SendAsync("telegram", TelegramId, language, Code, From, To, CancellationToken.None));

        Assert.Empty(email.Messages);
        Assert.Equal(HttpMethod.Post, telegram.Method);
        Assert.Equal(new Uri($"https://api.telegram.org/bot123:synthetic{path}"), telegram.Endpoint);
        using var body = JsonDocument.Parse(Assert.IsType<string>(telegram.Body));
        Assert.Equal(12345678901L, body.RootElement.GetProperty("chat_id").GetInt64());
        Assert.True(body.RootElement.GetProperty("protect_content").GetBoolean());
        AssertMessage(Assert.IsType<string>(body.RootElement.GetProperty("text").GetString()), dates, lifetime);
    }

    [Theory]
    [InlineData("telegram", "-123", Code)]
    [InlineData("telegram", "0", Code)]
    [InlineData("telegram", "@name", Code)]
    [InlineData("telegram", TelegramId, Code, false)]
    [InlineData("email", "invalid", Code)]
    [InlineData("email", "owner@example.test,other@example.test", Code)]
    [InlineData("email", Owner, "12345")]
    [InlineData("email", Owner, "<code>")]
    [InlineData("sms", TelegramId, Code)]
    public async Task InvalidRequest_NeverSends(string channel, string destination, string code, bool configured = true) {
        var email = new FakeEmailTransport();
        var telegram = new FakeTelegramHandler();
        using var client = new HttpClient(telegram);
        var delivery = new CycleExportCodeDelivery(client, email, Options, Configuration(configured));
        Assert.False(await delivery.SendAsync(channel, destination, "ru", code, From, To, CancellationToken.None));
        Assert.Empty(email.Messages);
        Assert.Null(telegram.Body);
    }

    [Theory]
    [InlineData(HttpStatusCode.Redirect, Delivered)]
    [InlineData(HttpStatusCode.Forbidden, Delivered)]
    [InlineData(HttpStatusCode.OK, """{"ok":false}""")]
    [InlineData(HttpStatusCode.OK, """{"ok":true,"result":{"message_id":0,"chat":{"id":12345678901}}}""")]
    [InlineData(HttpStatusCode.OK, """{"ok":true,"result":{"message_id":1,"chat":{"id":9876}}}""")]
    [InlineData(HttpStatusCode.OK, "invalid json")]
    public async Task Telegram_DeliveryFailureDoesNotFallbackToEmail(HttpStatusCode status, string response) {
        var email = new FakeEmailTransport();
        using var client = new HttpClient(new FakeTelegramHandler(status, response));
        var delivery = new CycleExportCodeDelivery(client, email, Options, Configuration());
        Assert.False(await delivery.SendAsync("telegram", TelegramId, "ru", Code, From, To, CancellationToken.None));
        Assert.Empty(email.Messages);
    }

    [Fact]
    public async Task MissingSender_FailsWithoutSending() {
        var email = new FakeEmailTransport();
        using var client = new HttpClient(new FakeTelegramHandler());
        var delivery = new CycleExportCodeDelivery(client, email, new EmailOptions(), Configuration());
        Assert.False(await delivery.SendAsync("email", Owner, "ru", Code, From, To, CancellationToken.None));
        Assert.Empty(email.Messages);
    }

    [Fact]
    public async Task Delivery_HidesProviderExceptionsButHonorsCallerCancellation() {
        using var client = new HttpClient(new FakeTelegramHandler());
        var delivery = new CycleExportCodeDelivery(client, new FakeEmailTransport(fail: true), Options, Configuration());
        Assert.False(await delivery.SendAsync("email", Owner, "ru", Code, From, To, CancellationToken.None));
        await Assert.ThrowsAnyAsync<OperationCanceledException>(() =>
            delivery.SendAsync("email", Owner, "ru", Code, From, To, new CancellationToken(canceled: true)));
    }

    private static IConfiguration Configuration(bool configured = true, bool test = false) =>
        new ConfigurationBuilder().AddInMemoryCollection(new Dictionary<string, string?>(StringComparer.OrdinalIgnoreCase) {
            ["TelegramAuth:BotToken"] = configured ? "123:synthetic" : null,
            ["TelegramStars:UseTestEnvironment"] = test.ToString(),
        }).Build();

    private static void AssertMessage(string text, string dates, string lifetime) {
        Assert.Contains("Food Diary", text, StringComparison.Ordinal);
        Assert.Contains(Code, text, StringComparison.Ordinal);
        Assert.Contains(dates, text, StringComparison.Ordinal);
        Assert.Contains(lifetime, text, StringComparison.Ordinal);
        Assert.DoesNotContain("cycle", text, StringComparison.OrdinalIgnoreCase);
        Assert.DoesNotContain("цикл", text, StringComparison.OrdinalIgnoreCase);
    }

    [ExcludeFromCodeCoverage]
    private sealed class FakeEmailTransport(bool fail = false) : IEmailTransport {
        public List<EmailMessage> Messages { get; } = [];

        public Task SendAsync(EmailMessage message, CancellationToken cancellationToken) {
            if (fail) {
                throw new InvalidOperationException(message.TextBody);
            }
            Messages.Add(message);
            return Task.CompletedTask;
        }
    }

    [ExcludeFromCodeCoverage]
    private sealed class FakeTelegramHandler(HttpStatusCode status = HttpStatusCode.OK, string response = Delivered) : HttpMessageHandler {
        public HttpMethod? Method { get; private set; }
        public Uri? Endpoint { get; private set; }
        public string? Body { get; private set; }

        protected override async Task<HttpResponseMessage> SendAsync(HttpRequestMessage request, CancellationToken cancellationToken) {
            Method = request.Method;
            Endpoint = request.RequestUri;
            Body = await request.Content!.ReadAsStringAsync(cancellationToken);
            return new HttpResponseMessage(status) { Content = new StringContent(response) };
        }
    }
}
