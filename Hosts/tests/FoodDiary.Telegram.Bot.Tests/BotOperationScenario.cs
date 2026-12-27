using System.Net;
using System.Text;
using System.Text.Json;
using FoodDiary.Telegram.Bot.Operations;
using Microsoft.Extensions.Logging.Abstractions;
using Microsoft.Extensions.Options;
using Telegram.Bot;

namespace FoodDiary.Telegram.Bot.Tests;

[ExcludeFromCodeCoverage]
internal sealed class BotOperationScenario : IDisposable {
    private readonly ScenarioHandler _handler;
    private readonly HttpClient _telegramHttp;
    private readonly HttpClient _operationHttp;
    private readonly TelegramOperationWorker _worker;
    private readonly BotOperationClient _operations;
    private int _acquisitions;
    private string? _checkpoint;

    public BotOperationScenario() {
        _handler = new ScenarioHandler(RespondAsync);
        _telegramHttp = new HttpClient(_handler, disposeHandler: false);
        _operationHttp = new HttpClient(_handler, disposeHandler: false);
        IOptions<TelegramBotOptions> options = Options.Create(new TelegramBotOptions { ApiBaseUrl = "https://diary.example", ApiSecret = "test-secret", WebAppUrl = "https://diary.example" });
        _operations = new BotOperationClient(_operationHttp, options);
        _worker = new TelegramOperationWorker(new ScenarioFactory(_handler), options,
            new TelegramBotClient("123:test", _telegramHttp), TimeProvider.System, NullLogger<TelegramOperationWorker>.Instance, new TelegramOperationSignal());
    }

    public Guid Id { get; } = Guid.NewGuid();
    public Guid UserId { get; } = Guid.NewGuid();
    public Guid ImageId { get; } = Guid.NewGuid();
    public Guid MealId { get; } = Guid.NewGuid();
    public BotIncomingOperation Incoming { get; set; } = new("photo", 123, 123, 10, DateTime.UtcNow, "en", "food", "image/jpeg");
    public BotPhotoCheckpoint State { get; set; } = new();
    public DateTime CreatedAtUtc { get; set; } = DateTime.UtcNow;
    public bool LeaseConflict { get; set; }
    public bool CheckpointConflict { get; set; }
    public bool BlockedByUser { get; set; }
    public HttpStatusCode ProgressDeletionStatus { get; set; } = HttpStatusCode.OK;
    public bool IsPremium { get; set; } = true;
    public bool CanStartTrial { get; set; }
    public bool HasAiConsent { get; set; } = true;
    public bool HasHealthConsent { get; set; } = true;
    public HttpStatusCode BillingStatus { get; set; } = HttpStatusCode.OK;
    public bool Completed { get; private set; }
    public int Checkpoints { get; private set; }
    public DateTime NextAttemptAtUtc { get; private set; }
    public List<string> Notices { get; } = [];
    public List<bool> SilentNotices { get; } = [];
    public List<int> DeletedMessages { get; } = [];
    public JsonElement? LastNoticeMarkup { get; private set; }
    public List<string> BusinessPaths { get; } = [];
    public Func<HttpRequestMessage, Task<HttpResponseMessage>>? BusinessResponse { get; set; }
    public Action<int>? BeforeAcquire { get; set; }

    public Task ProcessAsync() => _worker.ProcessAsync(_operations, new BotOperationId(Id), CancellationToken.None);
    public Task<bool> AcceptTrialAsync() => ResumePhotoAsync($"photo-trial:{Id:N}");

    public Task<bool> ResumePhotoAsync(string? data) {
        Assert.True(BotPhotoCallback.TryRead(data, out BotPhotoCallback callback));
        return _operations.ResumePhotoAsync(callback, Incoming.TelegramUserId, CancellationToken.None);
    }
    public static HttpResponseMessage Json<T>(T body) => new(HttpStatusCode.OK) { Content = JsonContent.Create(body) };

    private async Task<HttpResponseMessage> RespondAsync(HttpRequestMessage request) {
        string path = request.RequestUri!.AbsolutePath;
        if (path.EndsWith("/lease", StringComparison.Ordinal)) {
            BeforeAcquire?.Invoke(++_acquisitions);
            return LeaseConflict ? new HttpResponseMessage(HttpStatusCode.Conflict) : Json(new {
                OperationId = Id,
                LeaseId = Guid.NewGuid(),
                UserId,
                SecurityVersion = 1,
                Payload =
                JsonSerializer.Serialize(Incoming),
                Checkpoint = JsonSerializer.Serialize(State),
                LeaseExpiresAtUtc = DateTime.UtcNow.AddMinutes(2),
                CreatedAtUtc,
            });
        }
        if (path.EndsWith("/checkpoint", StringComparison.Ordinal)) {
            if (CheckpointConflict) {
                return new HttpResponseMessage(HttpStatusCode.Conflict);
            }
            using JsonDocument body = await JsonDocument.ParseAsync(await request.Content!.ReadAsStreamAsync());
            _checkpoint = body.RootElement.GetProperty("checkpoint").GetString();
            State = JsonSerializer.Deserialize<BotPhotoCheckpoint>(_checkpoint!)!;
            Completed = body.RootElement.GetProperty("completed").GetBoolean();
            NextAttemptAtUtc = body.RootElement.GetProperty("nextAttemptAtUtc").GetDateTime();
            Checkpoints++;
            return new HttpResponseMessage(HttpStatusCode.NoContent);
        }
        if (path.EndsWith("/resume", StringComparison.Ordinal)) {
            using JsonDocument body = await JsonDocument.ParseAsync(await request.Content!.ReadAsStreamAsync());
            Assert.Equal($"/api/v1/auth/telegram/bot/operations/{Id:D}/resume", path);
            Assert.Equal(Incoming.TelegramUserId, body.RootElement.GetProperty("telegramUserId").GetInt64());
            if (!string.Equals(_checkpoint, body.RootElement.GetProperty("expectedCheckpoint").GetString(), StringComparison.Ordinal) || Completed ||
                CreatedAtUtc.AddMinutes(15) <= DateTime.UtcNow) {
                return new HttpResponseMessage(HttpStatusCode.Conflict);
            }
            _checkpoint = body.RootElement.GetProperty("checkpoint").GetString();
            State = JsonSerializer.Deserialize<BotPhotoCheckpoint>(_checkpoint!)!;
            return new HttpResponseMessage(HttpStatusCode.NoContent);
        }
        if (path.EndsWith("/sendMessage", StringComparison.OrdinalIgnoreCase)) {
            using JsonDocument body = await JsonDocument.ParseAsync(await request.Content!.ReadAsStreamAsync());
            Notices.Add(body.RootElement.GetProperty("text").GetString()!);
            SilentNotices.Add(body.RootElement.TryGetProperty("disable_notification", out JsonElement silent) && silent.GetBoolean());
            LastNoticeMarkup = body.RootElement.TryGetProperty("reply_markup", out JsonElement markup) ? markup.Clone() : null;
            return BlockedByUser
                ? new HttpResponseMessage(HttpStatusCode.Forbidden) { Content = JsonContent.Create(new { ok = false, error_code = 403, description = "Forbidden: bot was blocked" }) }
                : Json(new { ok = true, result = new { message_id = 76 + Notices.Count, date = 1789214400, chat = new { id = 123, type = "private" }, text = "Delivered" } });
        }
        if (path.EndsWith("/deleteMessage", StringComparison.OrdinalIgnoreCase)) {
            using JsonDocument body = await JsonDocument.ParseAsync(await request.Content!.ReadAsStreamAsync());
            DeletedMessages.Add(body.RootElement.GetProperty("message_id").GetInt32());
            return ProgressDeletionStatus == HttpStatusCode.OK
                ? Json(new { ok = true, result = true })
                : new HttpResponseMessage(ProgressDeletionStatus) {
                    Content = JsonContent.Create(new { ok = false, error_code = (int)ProgressDeletionStatus, description = "Message deletion failed" }),
                };
        }
        BusinessPaths.Add(path);
        if (path.EndsWith("/bot/auth", StringComparison.Ordinal)) {
            string payload = Convert.ToBase64String(Encoding.UTF8.GetBytes("{\"security_version\":\"1\"}")).TrimEnd('=').Replace('+', '-').Replace('/', '_');
            return Json(new { AccessToken = $"header.{payload}.signature", User = new { Id = UserId } });
        }
        if (string.Equals(path, "/api/v1/users/privacy", StringComparison.Ordinal)) {
            return Json(new {
                AiAcceptedAtUtc = HasAiConsent ? DateTime.UtcNow : (DateTime?)null,
                HealthAcceptedAtUtc = HasHealthConsent ? DateTime.UtcNow : (DateTime?)null,
            });
        }
        if (string.Equals(path, "/api/v1/billing/overview", StringComparison.Ordinal)) {
            return BillingStatus == HttpStatusCode.OK ? Json(new { IsPremium, CanStartPremiumTrial = CanStartTrial }) : new HttpResponseMessage(BillingStatus);
        }
        if (path.EndsWith("/getFile", StringComparison.OrdinalIgnoreCase)) {
            return Json(new { ok = true, result = new { file_id = "food", file_unique_id = "unique", file_size = 3, file_path = "photos/food" } });
        }
        if (path.EndsWith("/photos/food", StringComparison.Ordinal)) {
            return new HttpResponseMessage(HttpStatusCode.OK) { Content = new ByteArrayContent([255, 216, 255]) };
        }
        return BusinessResponse is not null ? await BusinessResponse(request) : throw new InvalidOperationException($"Unexpected business request: {path}");
    }

    public void Dispose() {
        _worker.Dispose();
        _operationHttp.Dispose();
        _telegramHttp.Dispose();
        _handler.Dispose();
    }

    [ExcludeFromCodeCoverage]
    private sealed class ScenarioHandler(Func<HttpRequestMessage, Task<HttpResponseMessage>> respond) : HttpMessageHandler {
        protected override Task<HttpResponseMessage> SendAsync(HttpRequestMessage request, CancellationToken cancellationToken) => respond(request);
    }

    [ExcludeFromCodeCoverage]
    private sealed class ScenarioFactory(HttpMessageHandler handler) : IHttpClientFactory {
        public HttpClient CreateClient(string name) => new(handler, disposeHandler: false);
    }
}
