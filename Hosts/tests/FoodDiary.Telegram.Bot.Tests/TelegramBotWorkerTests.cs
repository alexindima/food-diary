using System.Net;
using System.Reflection;
using Microsoft.Extensions.Logging;
using Microsoft.Extensions.Logging.Abstractions;
using Microsoft.Extensions.Options;
using Telegram.Bot;
using Telegram.Bot.Args;
using Telegram.Bot.Exceptions;
using Telegram.Bot.Requests.Abstractions;
using Telegram.Bot.Types;
using Telegram.Bot.Types.Enums;
using Telegram.Bot.Types.ReplyMarkups;
using FoodDiary.Telegram.Bot.Api.Generated.Model;
using FoodDiary.Telegram.Bot.Operations;

namespace FoodDiary.Telegram.Bot.Tests;

[ExcludeFromCodeCoverage]
public sealed class TelegramBotWorkerTests {
    [Fact]
    public async Task DurableReceiver_FailedPersistenceDoesNotAcknowledgeFollowingUpdates() {
        var attempts = new List<int>();
        bool fail = true;
        var receiver = new DurableTelegramReceiver(new RecordingTelegramBotClient(), (update, _) => {
            attempts.Add(update.Id);
            return update.Id == 11 && fail ? Task.FromException(new HttpRequestException("unavailable")) : Task.CompletedTask;
        }, TimeProvider.System, NullLogger.Instance);
        Update[] batch = [new Update { Id = 10 }, new Update { Id = 11 }, new Update { Id = 12 }];

        await Assert.ThrowsAsync<HttpRequestException>(() => receiver.ProcessBatchAsync(batch, CancellationToken.None));
        Assert.Equal(11, receiver.NextOffset);
        Assert.Equal(new[] { 10, 11 }, attempts);
        fail = false;
        await receiver.ProcessBatchAsync(batch, CancellationToken.None);
        Assert.Equal(13, receiver.NextOffset);
        Assert.Equal(new[] { 10, 11, 11, 12 }, attempts);
    }

    [Fact]
    public async Task DurableReceiver_DoesNotAdvanceOffsetWhileSaveIsPending() {
        var saved = new TaskCompletionSource(TaskCreationOptions.RunContinuationsAsynchronously);
        var receiver = new DurableTelegramReceiver(new RecordingTelegramBotClient(), (_, _) => saved.Task,
            TimeProvider.System, NullLogger.Instance);
        Task processing = receiver.ProcessBatchAsync([new Update { Id = 10 }], CancellationToken.None);
        Assert.Null(receiver.NextOffset);
        saved.SetResult();
        await processing;
        Assert.Equal(11, receiver.NextOffset);
    }

    [Fact]
    public async Task HandleUpdateAsync_AlbumExplainsRejectionWithoutCallingBackend() {
        var botClient = new RecordingTelegramBotClient();
        var http = new RecordingHttpClientFactory();
        TelegramBotWorker worker = CreateWorker(botClient, http, CreateOptions());
        Update update = CreateMessageUpdate("caption", telegramUserId: 100);
        update.Message!.MediaGroupId = "album";
        update.Message.From!.LanguageCode = "ru";

        await InvokeHandleUpdateAsync(worker, botClient, update);

        object response = Assert.Single(botClient.Requests);
        Assert.Contains("Отправьте одно фото", GetPropertyValue<string>(response, "Text"), StringComparison.Ordinal);
        Assert.Empty(http.Requests);
    }

    [Fact]
    public async Task HandleUpdateAsync_InlineCallbackWithoutPrivateMessage_DoesNotAccessDiary() {
        var botClient = new RecordingTelegramBotClient();
        var http = new RecordingHttpClientFactory();
        TelegramBotWorker worker = CreateWorker(botClient, http, CreateOptions());
        Update update = CreateCallbackUpdate("water:250");
        update.CallbackQuery!.Message = null;
        update.CallbackQuery.InlineMessageId = "inline-message";

        await InvokeHandleUpdateAsync(worker, botClient, update);

        Assert.Empty(botClient.Requests);
        Assert.Empty(http.Requests);
    }

    [Theory]
    [InlineData(ChatType.Group)]
    [InlineData(ChatType.Supergroup)]
    [InlineData(ChatType.Channel)]
    public async Task HandleUpdateAsync_OutsidePrivateChat_DoesNotAccessDiary(ChatType chatType) {
        var botClient = new RecordingTelegramBotClient();
        var http = new RecordingHttpClientFactory();
        TelegramBotWorker worker = CreateWorker(botClient, http, CreateOptions());
        Update message = CreateMessageUpdate("/start", telegramUserId: 100);
        message.Message!.Chat.Type = chatType;
        Update callback = CreateCallbackUpdate("water:250");
        callback.CallbackQuery!.Message!.Chat.Type = chatType;

        await InvokeHandleUpdateAsync(worker, botClient, message);
        await InvokeHandleUpdateAsync(worker, botClient, callback);

        Assert.Empty(botClient.Requests);
        Assert.Empty(http.Requests);
    }

    [Fact]
    public async Task HandleUpdateAsync_CallbackFromAnotherUser_DoesNotAccessDiary() {
        var botClient = new RecordingTelegramBotClient();
        var http = new RecordingHttpClientFactory();
        TelegramBotWorker worker = CreateWorker(botClient, http, CreateOptions());
        Update update = CreateCallbackUpdate("water:250");
        update.CallbackQuery!.From.Id = 200;

        await InvokeHandleUpdateAsync(worker, botClient, update);

        Assert.Empty(botClient.Requests);
        Assert.Empty(http.Requests);
    }

    [Fact]
    public async Task StartAsync_WhenTokenIsMissing_DoesNotCallTelegramApi() {
        var botClient = new RecordingTelegramBotClient();
        TelegramBotWorker worker = CreateWorker(botClient, new RecordingHttpClientFactory(), new TelegramBotOptions {
            Token = "",
        });

        await worker.StartAsync(CancellationToken.None);

        Assert.Empty(botClient.Requests);
    }

    [Fact]
    public async Task ExecuteAsync_WhenTokenIsConfiguredAndStoppingTokenIsCancelled_StopsAfterStartingReceiver() {
        var botClient = new RecordingTelegramBotClient();
        TelegramBotWorker worker = CreateWorker(botClient, new RecordingHttpClientFactory(), CreateOptions());
        using var cts = new CancellationTokenSource();
        await cts.CancelAsync();

        await InvokeExecuteAsync(worker, cts.Token);

        Assert.Contains(botClient.Requests, request => string.Equals(request.GetType().Name, "GetMeRequest", StringComparison.Ordinal));
    }

    [Fact]
    public async Task ExecuteAsync_WhenStoppingTokenIsCancelledAfterReceiverStarts_CompletesGracefully() {
        var botClient = new RecordingTelegramBotClient();
        TelegramBotWorker worker = CreateWorker(botClient, new RecordingHttpClientFactory(), CreateOptions());
        using var cts = new CancellationTokenSource(TimeSpan.FromMilliseconds(20));

        await InvokeExecuteAsync(worker, cts.Token);

        Assert.Contains(botClient.Requests, request => string.Equals(request.GetType().Name, "GetMeRequest", StringComparison.Ordinal));
    }

    [Fact]
    public async Task ExecuteAsync_WhenStoppingTokenCancelsDelay_LogsStopping() {
        var botClient = new RecordingTelegramBotClient();
        var logger = new RecordingLogger<TelegramBotWorker>();
        TelegramBotWorker worker = CreateWorker(botClient, new RecordingHttpClientFactory(), CreateOptions(), logger);
        using var cts = new CancellationTokenSource(TimeSpan.FromMilliseconds(20));

        await InvokeExecuteAsync(worker, cts.Token);

        Assert.Contains(logger.Messages, message => string.Equals(message, "Telegram bot stopping.", StringComparison.Ordinal));
    }

    [Fact]
    public async Task ExecuteAsync_WhenBotUsernameIsMissing_UsesBotIdForStartupLog() {
        var botClient = new RecordingTelegramBotClient {
            MeResponse = new BotFullInfo {
                Id = 456,
                IsBot = true,
                FirstName = "FoodDiary",
            },
        };
        TelegramBotWorker worker = CreateWorker(botClient, new RecordingHttpClientFactory(), CreateOptions());
        using var cts = new CancellationTokenSource();
        await cts.CancelAsync();

        await InvokeExecuteAsync(worker, cts.Token);

        Assert.Contains(botClient.Requests, request => string.Equals(request.GetType().Name, "GetMeRequest", StringComparison.Ordinal));
    }

    [Fact]
    public async Task ExecuteAsync_WhenGetMeReturnsTransientApiFailure_RetriesAndStartsReceiver() {
        var botClient = new RecordingTelegramBotClient();
        botClient.GetMeExceptions.Enqueue(new ApiRequestException("bad gateway", 502));
        var logger = new RecordingLogger<TelegramBotWorker>();
        TelegramBotWorker worker = CreateWorker(botClient, new RecordingHttpClientFactory(), CreateOptions(), logger);
        using var cts = new CancellationTokenSource(TimeSpan.FromSeconds(5));

        Task execution = InvokeExecuteAsync(worker, cts.Token);
        await WaitForRequestCountAsync(botClient, "GetMeRequest", expectedCount: 2);
        await WaitForRequestAsync(botClient, "GetUpdatesRequest");
        await cts.CancelAsync();
        await execution;

        Assert.Equal(2, botClient.Requests.Count(request => string.Equals(request.GetType().Name, "GetMeRequest", StringComparison.Ordinal)));
        Assert.Contains(logger.Entries, entry =>
            entry.Level == LogLevel.Warning &&
            entry.Message.Contains("startup request failed (502)", StringComparison.Ordinal));
        Assert.DoesNotContain(logger.Messages, message => message.Contains("telegram-token", StringComparison.Ordinal));
    }

    [Fact]
    public async Task ExecuteAsync_WhenStartupTransportRetryIsCancelled_DoesNotCallProviderAgain() {
        var botClient = new RecordingTelegramBotClient();
        botClient.GetMeExceptions.Enqueue(new RequestException("transport failure"));
        TelegramBotWorker worker = CreateWorker(botClient, new RecordingHttpClientFactory(), CreateOptions());
        using var cts = new CancellationTokenSource();

        Task execution = InvokeExecuteAsync(worker, cts.Token);
        await WaitForRequestAsync(botClient, "GetMeRequest");
        Assert.False(execution.IsCompleted);

        await cts.CancelAsync();

        await Assert.ThrowsAnyAsync<OperationCanceledException>(() => execution);
        Assert.Single(botClient.Requests, request => string.Equals(request.GetType().Name, "GetMeRequest", StringComparison.Ordinal));
    }

    [Fact]
    public async Task ExecuteAsync_WhenGetMeReturnsNonTransientApiFailure_Propagates() {
        var botClient = new RecordingTelegramBotClient();
        botClient.GetMeExceptions.Enqueue(new ApiRequestException("unauthorized", 400));
        TelegramBotWorker worker = CreateWorker(botClient, new RecordingHttpClientFactory(), CreateOptions());

        ApiRequestException exception = await Assert.ThrowsAsync<ApiRequestException>(() =>
            InvokeExecuteAsync(worker, CancellationToken.None));

        Assert.Equal(400, exception.ErrorCode);
        Assert.Single(botClient.Requests, request => string.Equals(request.GetType().Name, "GetMeRequest", StringComparison.Ordinal));
    }

    [Fact]
    public async Task StartAsync_WhenStoppedAfterReceiverStarts_CompletesGracefully() {
        var botClient = new RecordingTelegramBotClient();
        TelegramBotWorker worker = CreateWorker(botClient, new RecordingHttpClientFactory(), CreateOptions());

        await worker.StartAsync(CancellationToken.None);
        await WaitForRequestAsync(botClient, "GetMeRequest");
        await worker.StopAsync(CancellationToken.None);

        Assert.Contains(botClient.Requests, request => string.Equals(request.GetType().Name, "GetMeRequest", StringComparison.Ordinal));
    }

    [Fact]
    public async Task HandleUpdateAsync_WithHelpCommand_SendsHelpMessage() {
        var botClient = new RecordingTelegramBotClient();
        TelegramBotWorker worker = CreateWorker(botClient, new RecordingHttpClientFactory(), CreateOptions());

        await InvokeHandleUpdateAsync(worker, botClient, CreateMessageUpdate("/help", telegramUserId: 100));

        object request = Assert.Single(botClient.Requests);
        Assert.Equal("SendMessageRequest", request.GetType().Name);
        Assert.Contains("Available commands", GetPropertyValue<string>(request, "Text"), StringComparison.Ordinal);
    }

    [Fact]
    public async Task HandleUpdateAsync_WithUnknownCommand_SendsHelpMessage() {
        var botClient = new RecordingTelegramBotClient();
        TelegramBotWorker worker = CreateWorker(botClient, new RecordingHttpClientFactory(), CreateOptions());

        await InvokeHandleUpdateAsync(worker, botClient, CreateMessageUpdate("/unknown", telegramUserId: 100));

        object request = Assert.Single(botClient.Requests);
        Assert.Equal("SendMessageRequest", request.GetType().Name);
        Assert.Contains("Available commands", GetPropertyValue<string>(request, "Text"), StringComparison.Ordinal);
    }

    [Fact]
    public async Task HandleUpdateAsync_WithUnsupportedUpdate_IgnoresIt() {
        var botClient = new RecordingTelegramBotClient();
        TelegramBotWorker worker = CreateWorker(botClient, new RecordingHttpClientFactory(), CreateOptions());

        await InvokeHandleUpdateAsync(worker, botClient, new Update {
            Id = 1,
            EditedMessage = new Message {
                Id = 11,
                Date = DateTime.UtcNow,
                Chat = new Chat {
                    Id = 123,
                    Type = ChatType.Private,
                },
            },
        });

        Assert.Empty(botClient.Requests);
    }

    [Fact]
    public async Task HandleUpdateAsync_WithMessageWithoutText_IgnoresIt() {
        var botClient = new RecordingTelegramBotClient();
        TelegramBotWorker worker = CreateWorker(botClient, new RecordingHttpClientFactory(), CreateOptions());

        await InvokeHandleUpdateAsync(worker, botClient, new Update {
            Id = 1,
            Message = new Message {
                Id = 10,
                Date = DateTime.UtcNow,
                Chat = new Chat {
                    Id = 123,
                    Type = ChatType.Private,
                },
            },
        });

        Assert.Empty(botClient.Requests);
    }

    [Theory]
    [InlineData(null, "Tap Open FoodDiary", "Open FoodDiary")]
    [InlineData("ru-RU", "Нажмите «Открыть FoodDiary»", "Открыть FoodDiary")]
    public async Task HandleUpdateAsync_StartWhenUserIsNotLinked_UsesTelegramLanguageForSignIn(string? language, string instruction, string buttonLabel) {
        var botClient = new RecordingTelegramBotClient();
        var httpFactory = new RecordingHttpClientFactory(new HttpResponseMessage(HttpStatusCode.Unauthorized));
        TelegramBotWorker worker = CreateWorker(botClient, httpFactory, CreateOptions());

        Update update = CreateMessageUpdate("/start", telegramUserId: 100);
        update.Message!.From!.LanguageCode = language;
        await InvokeHandleUpdateAsync(worker, botClient, update);

        object request = Assert.Single(botClient.Requests);
        Assert.Equal("SendMessageRequest", request.GetType().Name);
        string text = GetPropertyValue<string>(request, "Text");
        InlineKeyboardMarkup keyboard = Assert.IsType<InlineKeyboardMarkup>(GetPropertyValue<object?>(request, "ReplyMarkup"));
        InlineKeyboardButton signIn = Assert.Single(Assert.Single(keyboard.InlineKeyboard));
        Assert.Multiple(
            () => Assert.Contains(instruction, text, StringComparison.Ordinal),
            () => Assert.Contains("/start", text, StringComparison.Ordinal),
            () => Assert.DoesNotContain("Premium", text, StringComparison.Ordinal),
            () => Assert.Equal(buttonLabel, signIn.Text),
            () => Assert.Equal("https://app.example.test/auth/telegram", signIn.WebApp?.Url));
        Assert.Equal("https://api.example.test/api/v1/auth/telegram/bot/auth", httpFactory.Requests.Single().RequestUri?.ToString());
    }

    [Fact]
    public async Task HandleUpdateAsync_StartWhenUserIsNotLinkedAndWebAppUrlIsMissing_SendsMessageWithoutMarkup() {
        var botClient = new RecordingTelegramBotClient();
        var httpFactory = new RecordingHttpClientFactory(new HttpResponseMessage(HttpStatusCode.Unauthorized));
        TelegramBotWorker worker = CreateWorker(botClient, httpFactory, new TelegramBotOptions {
            Token = "telegram-token",
            WebAppUrl = "",
            ApiBaseUrl = "https://api.example.test/",
            ApiSecret = "telegram-api-secret-123",
        });

        await InvokeHandleUpdateAsync(worker, botClient, CreateMessageUpdate("/start", telegramUserId: 100));

        object request = Assert.Single(botClient.Requests);
        Assert.Contains("Sign in to Food Diary with Telegram.", GetPropertyValue<string>(request, "Text"), StringComparison.Ordinal);
        Assert.Null(GetPropertyValue<object?>(request, "ReplyMarkup"));
    }

    [Fact]
    public async Task HandleUpdateAsync_StartWhenTelegramUserIsMissing_DoesNotCallBackend() {
        var botClient = new RecordingTelegramBotClient();
        var httpFactory = new RecordingHttpClientFactory();
        TelegramBotWorker worker = CreateWorker(botClient, httpFactory, CreateOptions());
        Update update = CreateMessageUpdate("/start", telegramUserId: 100);
        update.Message!.From = null;

        await InvokeHandleUpdateAsync(worker, botClient, update);

        object request = Assert.Single(botClient.Requests);
        Assert.Contains("Tap Open FoodDiary", GetPropertyValue<string>(request, "Text"), StringComparison.Ordinal);
        Assert.Empty(httpFactory.Requests);
    }

    [Theory]
    [InlineData("ru", "en", true)]
    [InlineData("ru", null, true)]
    [InlineData("en", "ru", false)]
    [InlineData(null, "ru-RU", true)]
    [InlineData("de", "ru", true)]
    [InlineData(null, null, false)]
    public async Task HandleUpdateAsync_StartWhenUserIsLinked_LocalizesWelcomeAndQuickActions(
        string? profileLanguage, string? telegramLanguage, bool russian) {
        var botClient = new RecordingTelegramBotClient();
        var httpFactory = new RecordingHttpClientFactory(new HttpResponseMessage(HttpStatusCode.OK) {
            Content = JsonContent.Create(new {
                accessToken = "access-token",
                refreshToken = "refresh-token",
                user = new { language = profileLanguage },
            }),
        });
        TelegramBotWorker worker = CreateWorker(botClient, httpFactory, CreateOptions(operationsEnabled: true));

        Update update = CreateMessageUpdate("/start", telegramUserId: 100);
        update.Message!.From!.LanguageCode = telegramLanguage;
        await InvokeHandleUpdateAsync(worker, botClient, update);

        object request = Assert.Single(botClient.Requests);
        ReplyKeyboardMarkup keyboard = Assert.IsType<ReplyKeyboardMarkup>(GetPropertyValue<object?>(request, "ReplyMarkup"));
        string text = GetPropertyValue<string>(request, "Text");
        string waterLabel = russian ? "💧 Вода" : "💧 Water";
        Assert.Multiple(
            () => Assert.Equal(ParseMode.Html, GetPropertyValue<ParseMode>(request, "ParseMode")),
            () => Assert.StartsWith(russian ? "👋 <b>Добро пожаловать в Food Diary!</b>" : "👋 <b>Welcome to Food Diary!</b>", text, StringComparison.Ordinal),
            () => Assert.Contains(russian ? "Food Diary слева от поля сообщения" : "Food Diary to the left of the message field", text, StringComparison.Ordinal),
            () => Assert.Contains(russian ? "значок клавиатуры" : "keyboard icon", text, StringComparison.Ordinal),
            () => Assert.Contains(russian ? "С Food Diary Premium отправьте фото прямо в чат." : "With Food Diary Premium, send a photo in this chat.", text, StringComparison.Ordinal),
            () => Assert.True(keyboard.OneTimeKeyboard, "Expected Telegram quick actions to collapse after use."),
            () => Assert.False(keyboard.IsPersistent),
            () => Assert.Single(httpFactory.Requests),
            () => Assert.Contains(keyboard.Keyboard.SelectMany(row => row), button => string.Equals(button.Text, waterLabel, StringComparison.Ordinal)));
    }

    [Theory]
    [InlineData("🍽 Добавить еду", "/meals/add")]
    [InlineData("📊 Дашборд", "/dashboard")]
    [InlineData("⚙️ Настройки", "/profile")]
    public async Task HandleUpdateAsync_MiniAppShortcut_SendsInlineLaunchForTheDestination(string shortcut, string path) {
        var botClient = new RecordingTelegramBotClient();
        TelegramBotWorker worker = CreateWorker(botClient, new RecordingHttpClientFactory(), CreateOptions());

        await InvokeHandleUpdateAsync(worker, botClient, CreateMessageUpdate(shortcut, telegramUserId: 100));

        object request = Assert.Single(botClient.Requests);
        InlineKeyboardMarkup keyboard = Assert.IsType<InlineKeyboardMarkup>(GetPropertyValue<object?>(request, "ReplyMarkup"));
        InlineKeyboardButton button = Assert.Single(Assert.Single(keyboard.InlineKeyboard));
        Assert.Equal("https://app.example.test" + path, button.WebApp?.Url);
    }

    [Theory]
    [InlineData(false)]
    [InlineData(true)]
    public async Task HandleUpdateAsync_WaterShortcut_ShowsCustomChoiceWhenDurableOperationsAreEnabled(bool operationsEnabled) {
        var botClient = new RecordingTelegramBotClient();
        TelegramBotWorker worker = CreateWorker(botClient, new RecordingHttpClientFactory(), CreateOptions(operationsEnabled));
        Update update = CreateMessageUpdate("💧 Вода", telegramUserId: 123);
        update.Message!.From!.LanguageCode = "ru";

        await InvokeHandleUpdateAsync(worker, botClient, update);

        object request = Assert.Single(botClient.Requests);
        InlineKeyboardMarkup keyboard = Assert.IsType<InlineKeyboardMarkup>(GetPropertyValue<object?>(request, "ReplyMarkup"));
        IEnumerable<InlineKeyboardButton>[] rows = [.. keyboard.InlineKeyboard];
        Assert.Equal(operationsEnabled ? 2 : 1, rows.Length);
        Assert.Equal(new[] { "water:250", "water:500" }, rows[0].Select(button => button.CallbackData), StringComparer.Ordinal);
        if (operationsEnabled) {
            InlineKeyboardButton custom = Assert.Single(rows[1]);
            Assert.Multiple(
                () => Assert.Equal("Свой объём", custom.Text),
                () => Assert.Equal("water:custom", custom.CallbackData));
        }
    }

    [Theory]
    [InlineData("ru", "Введите объём воды в мл", "Объём в мл")]
    [InlineData("en", "Enter the amount of water in ml", "Amount in ml")]
    public async Task HandleUpdateAsync_CustomWaterCallback_OpensAReplyPrompt(string language, string promptStart, string placeholder) {
        var botClient = new RecordingTelegramBotClient();
        var httpFactory = new RecordingHttpClientFactory();
        TelegramBotWorker worker = CreateWorker(botClient, httpFactory, CreateOptions(operationsEnabled: true));
        Update update = CreateCallbackUpdate("water:custom");
        update.CallbackQuery!.From.LanguageCode = language;

        await InvokeHandleUpdateAsync(worker, botClient, update);

        Assert.Equal(2, botClient.Requests.Count);
        Assert.Equal("AnswerCallbackQueryRequest", botClient.Requests[0].GetType().Name);
        object request = botClient.Requests[1];
        ForceReplyMarkup markup = Assert.IsType<ForceReplyMarkup>(GetPropertyValue<object?>(request, "ReplyMarkup"));
        Assert.Multiple(
            () => Assert.StartsWith(promptStart, GetPropertyValue<string>(request, "Text"), StringComparison.Ordinal),
            () => Assert.True(markup.ForceReply),
            () => Assert.Equal(placeholder, markup.InputFieldPlaceholder),
            () => Assert.Empty(httpFactory.Requests));
    }

    [Theory]
    [InlineData("/help", "Доступные команды")]
    [InlineData("/water", "Сколько воды добавить?")]
    [InlineData("/settings", "Настройки аккаунта:")]
    public async Task HandleUpdateAsync_RussianMenuCommands_AreLocalized(string command, string expected) {
        var botClient = new RecordingTelegramBotClient();
        var httpFactory = new RecordingHttpClientFactory();
        TelegramBotWorker worker = CreateWorker(botClient, httpFactory, CreateOptions());
        Update update = CreateMessageUpdate(command, telegramUserId: 100);
        update.Message!.From!.LanguageCode = "ru";

        await InvokeHandleUpdateAsync(worker, botClient, update);

        object request = Assert.Single(botClient.Requests);
        Assert.Contains(expected, GetPropertyValue<string>(request, "Text"), StringComparison.Ordinal);
        Assert.NotNull(GetPropertyValue<object?>(request, "ReplyMarkup"));
        Assert.Empty(httpFactory.Requests);
    }

    [Theory]
    [InlineData("menu:water", "Сколько воды добавить?")]
    [InlineData("menu:help", "Доступные команды")]
    public async Task HandleUpdateAsync_MenuCallbacks_AcknowledgeThenSendMenu(string data, string expected) {
        var botClient = new RecordingTelegramBotClient();
        TelegramBotWorker worker = CreateWorker(botClient, new RecordingHttpClientFactory(), CreateOptions());
        Update update = CreateCallbackUpdate(data);
        update.CallbackQuery!.From.LanguageCode = "ru";

        await InvokeHandleUpdateAsync(worker, botClient, update);

        Assert.Equal(2, botClient.Requests.Count);
        Assert.Equal("AnswerCallbackQueryRequest", botClient.Requests[0].GetType().Name);
        Assert.Contains(expected, GetPropertyValue<string>(botClient.Requests[1], "Text"), StringComparison.Ordinal);
    }

    [Fact]
    public async Task HandleUpdateAsync_CallbackWithInvalidAmount_AnswersCallback() {
        var botClient = new RecordingTelegramBotClient();
        TelegramBotWorker worker = CreateWorker(botClient, new RecordingHttpClientFactory(), CreateOptions());

        await InvokeHandleUpdateAsync(worker, botClient, CreateCallbackUpdate("water:bad"));

        object request = Assert.Single(botClient.Requests);
        Assert.Equal("AnswerCallbackQueryRequest", request.GetType().Name);
        Assert.Equal("Invalid amount.", GetPropertyValue<string>(request, "Text"));
    }

    [Fact]
    public async Task HandleUpdateAsync_CallbackWithoutData_IgnoresIt() {
        var botClient = new RecordingTelegramBotClient();
        TelegramBotWorker worker = CreateWorker(botClient, new RecordingHttpClientFactory(), CreateOptions());
        Update update = CreateCallbackUpdate("water:250");
        update.CallbackQuery!.Data = null;

        await InvokeHandleUpdateAsync(worker, botClient, update);

        Assert.Empty(botClient.Requests);
    }

    [Fact]
    public async Task HandleUpdateAsync_CallbackWithoutUser_IgnoresIt() {
        var botClient = new RecordingTelegramBotClient();
        TelegramBotWorker worker = CreateWorker(botClient, new RecordingHttpClientFactory(), CreateOptions());
        Update update = CreateCallbackUpdate("water:250");
        update.CallbackQuery!.From = null!;

        await InvokeHandleUpdateAsync(worker, botClient, update);

        Assert.Empty(botClient.Requests);
    }

    [Fact]
    public async Task HandleUpdateAsync_CallbackWithNonWaterData_IgnoresIt() {
        var botClient = new RecordingTelegramBotClient();
        TelegramBotWorker worker = CreateWorker(botClient, new RecordingHttpClientFactory(), CreateOptions());

        await InvokeHandleUpdateAsync(worker, botClient, CreateCallbackUpdate("meal:add"));

        Assert.Empty(botClient.Requests);
    }

    [Fact]
    public async Task HandleUpdateAsync_CallbackWhenUserIsNotLinked_AnswersCallback() {
        var botClient = new RecordingTelegramBotClient();
        var httpFactory = new RecordingHttpClientFactory(new HttpResponseMessage(HttpStatusCode.Unauthorized));
        TelegramBotWorker worker = CreateWorker(botClient, httpFactory, CreateOptions());

        await InvokeHandleUpdateAsync(worker, botClient, CreateCallbackUpdate("water:250"));

        object request = Assert.Single(botClient.Requests);
        Assert.Equal("Please open the WebApp and log in once.", GetPropertyValue<string>(request, "Text"));
    }

    [Fact]
    public async Task HandleUpdateAsync_CallbackWhenHydrationSucceeds_AnswersAdded() {
        var botClient = new RecordingTelegramBotClient();
        var httpFactory = new RecordingHttpClientFactory(
            new HttpResponseMessage(HttpStatusCode.OK) {
                Content = JsonContent.Create(new {
                    accessToken = "access-token",
                    refreshToken = "refresh-token",
                }),
            },
            new HttpResponseMessage(HttpStatusCode.Created));
        TelegramBotWorker worker = CreateWorker(botClient, httpFactory, CreateOptions());

        await InvokeHandleUpdateAsync(worker, botClient, CreateCallbackUpdate("water:500"));

        object request = Assert.Single(botClient.Requests);
        Assert.Equal("💧 Added 500 ml of water.", GetPropertyValue<string>(request, "Text"));
        Assert.Equal("Bearer", httpFactory.Requests[1].Headers.Authorization?.Scheme);
        Assert.Equal("access-token", httpFactory.Requests[1].Headers.Authorization?.Parameter);
        Assert.Equal("https://api.example.test/api/v1/hydrations", httpFactory.Requests[1].RequestUri?.ToString());
    }

    [Fact]
    public async Task HandleUpdateAsync_CallbackWhenHydrationFails_AnswersFailure() {
        var botClient = new RecordingTelegramBotClient();
        var httpFactory = new RecordingHttpClientFactory(
            new HttpResponseMessage(HttpStatusCode.OK) {
                Content = JsonContent.Create(new {
                    accessToken = "access-token",
                    refreshToken = "refresh-token",
                }),
            },
            new HttpResponseMessage(HttpStatusCode.InternalServerError));
        TelegramBotWorker worker = CreateWorker(botClient, httpFactory, CreateOptions());

        await InvokeHandleUpdateAsync(worker, botClient, CreateCallbackUpdate("water:250"));

        object request = Assert.Single(botClient.Requests);
        Assert.Equal("Failed to add water.", GetPropertyValue<string>(request, "Text"));
    }

    [Fact]
    public async Task TryAuthenticateAsync_WhenApiSettingsAreInvalid_ReturnsNullAndDoesNotCallBackend() {
        var httpFactory = new RecordingHttpClientFactory();
        TelegramBotWorker worker = CreateWorker(new RecordingTelegramBotClient(), httpFactory, new TelegramBotOptions {
            Token = "telegram-token",
            ApiBaseUrl = "not-a-url",
            ApiSecret = "",
        });

        AuthenticationHttpResponse? authentication = await InvokeTryAuthenticateAsync(worker, telegramUserId: 100);

        Assert.Null(authentication);
        Assert.Empty(httpFactory.Requests);
    }

    [Fact]
    public async Task TryAuthenticateAsync_WhenResponsePayloadIsNull_ReturnsNull() {
        var httpFactory = new RecordingHttpClientFactory(new HttpResponseMessage(HttpStatusCode.OK) {
            Content = new StringContent("null"),
        });
        TelegramBotWorker worker = CreateWorker(new RecordingTelegramBotClient(), httpFactory, CreateOptions());

        AuthenticationHttpResponse? authentication = await InvokeTryAuthenticateAsync(worker, telegramUserId: 100);

        Assert.Null(authentication);
    }

    [Fact]
    public async Task CreateHydrationAsync_WhenApiBaseUrlIsInvalid_ReturnsFalseAndDoesNotCallBackend() {
        var httpFactory = new RecordingHttpClientFactory();
        TelegramBotWorker worker = CreateWorker(new RecordingTelegramBotClient(), httpFactory, new TelegramBotOptions {
            Token = "telegram-token",
            ApiBaseUrl = "not-a-url",
            ApiSecret = "telegram-api-secret-123",
        });

        bool success = await InvokeCreateHydrationAsync(worker, accessToken: "access-token", amountMl: 250);

        Assert.False(success);
        Assert.Empty(httpFactory.Requests);
    }

    [Fact]
    public async Task HandleErrorAsync_WithApiRequestException_LogsWarningAndHonorsCancellation() {
        var logger = new RecordingLogger<TelegramBotWorker>();
        TelegramBotWorker worker = CreateWorker(new RecordingTelegramBotClient(), new RecordingHttpClientFactory(), CreateOptions(), logger);
        using var cts = new CancellationTokenSource();

        Task handling = InvokeHandleErrorAsync(worker, new ApiRequestException("secret-token-in-url", 400), cts.Token);
        Assert.False(handling.IsCompleted);

        await cts.CancelAsync();

        await Assert.ThrowsAnyAsync<OperationCanceledException>(() => handling);
        Assert.Contains(logger.Entries, entry => entry.Level == LogLevel.Warning && entry.Message.Contains("Telegram API error", StringComparison.Ordinal));
        Assert.DoesNotContain(logger.Messages, message => message.Contains("secret-token-in-url", StringComparison.Ordinal));
    }

    [Fact]
    public async Task HandleErrorAsync_WithUnexpectedException_LogsErrorAndHonorsCancellation() {
        var logger = new RecordingLogger<TelegramBotWorker>();
        TelegramBotWorker worker = CreateWorker(new RecordingTelegramBotClient(), new RecordingHttpClientFactory(), CreateOptions(), logger);
        using var cts = new CancellationTokenSource();

        Task handling = InvokeHandleErrorAsync(worker, new InvalidOperationException("boom"), cts.Token);
        Assert.False(handling.IsCompleted);

        await cts.CancelAsync();

        await Assert.ThrowsAnyAsync<OperationCanceledException>(() => handling);
        Assert.Contains(logger.Entries, entry => entry.Level == LogLevel.Error && entry.Message.Contains("Telegram bot error", StringComparison.Ordinal));
    }

    [Fact]
    public async Task HandleErrorAsync_WhenRetryDelayElapses_Completes() {
        TelegramBotWorker worker = CreateWorker(
            new RecordingTelegramBotClient(),
            new RecordingHttpClientFactory(),
            CreateOptions());

        await InvokeHandleErrorAsync(worker, new InvalidOperationException("boom"));
    }

    private static TelegramBotOptions CreateOptions(bool operationsEnabled = false) =>
        new() {
            Token = "telegram-token",
            WebAppUrl = "https://app.example.test/",
            ApiBaseUrl = "https://api.example.test/",
            ApiSecret = "telegram-api-secret-123",
            OperationsEnabled = operationsEnabled,
        };

    private static TelegramBotWorker CreateWorker(
        ITelegramBotClient botClient,
        IHttpClientFactory httpClientFactory,
        TelegramBotOptions options,
        ILogger<TelegramBotWorker>? logger = null) =>
        new(
            botClient,
            Options.Create(options),
            logger ?? NullLogger<TelegramBotWorker>.Instance,
            httpClientFactory,
            FixedTime,
            new TelegramReplyQueue(FixedTime, NullLogger<TelegramReplyQueue>.Instance),
            new TelegramOperationSignal());

    private static readonly DateTimeOffset FixedNow = new(2026, 7, 1, 8, 0, 0, TimeSpan.Zero);
    private static readonly TimeProvider FixedTime = new FixedTimeProvider();

    [ExcludeFromCodeCoverage]
    private sealed class FixedTimeProvider : TimeProvider {
        public override DateTimeOffset GetUtcNow() => FixedNow;
    }

    private static Update CreateMessageUpdate(string text, long telegramUserId) =>
        new() {
            Id = 1,
            Message = new Message {
                Id = 10,
                Text = text,
                Date = DateTime.UtcNow,
                From = new User {
                    Id = telegramUserId,
                    FirstName = "Alex",
                },
                Chat = new Chat {
                    Id = 123,
                    Type = ChatType.Private,
                },
            },
        };

    private static Update CreateCallbackUpdate(string data) =>
        new() {
            Id = 1,
            CallbackQuery = new CallbackQuery {
                Id = "callback-id",
                Data = data,
                Message = new Message {
                    Id = 10,
                    Chat = new Chat { Id = 100, Type = ChatType.Private },
                },
                From = new User {
                    Id = 100,
                    FirstName = "Alex",
                },
            },
        };

    private static Task InvokeHandleUpdateAsync(
        TelegramBotWorker worker,
        ITelegramBotClient botClient,
        Update update) {
        MethodInfo? method = typeof(TelegramBotWorker).GetMethod(
            "HandleUpdateAsync",
            BindingFlags.Instance | BindingFlags.NonPublic);
        return (Task)method!.Invoke(worker, [botClient, update, CancellationToken.None])!;
    }

    private static Task InvokeExecuteAsync(TelegramBotWorker worker, CancellationToken cancellationToken) {
        MethodInfo? method = typeof(TelegramBotWorker).GetMethod(
            "ExecuteAsync",
            BindingFlags.Instance | BindingFlags.NonPublic);
        return (Task)method!.Invoke(worker, [cancellationToken])!;
    }

    private static Task InvokeHandleErrorAsync(
        TelegramBotWorker worker,
        Exception exception,
        CancellationToken cancellationToken = default) {
        MethodInfo? method = typeof(TelegramBotWorker).GetMethod(
            "HandleErrorAsync",
            BindingFlags.Instance | BindingFlags.NonPublic);
        return (Task)method!.Invoke(worker, [new RecordingTelegramBotClient(), exception, cancellationToken])!;
    }

    private static async Task<AuthenticationHttpResponse?> InvokeTryAuthenticateAsync(TelegramBotWorker worker, long telegramUserId) {
        MethodInfo? method = typeof(TelegramBotWorker).GetMethod(
            "TryAuthenticateAsync",
            BindingFlags.Instance | BindingFlags.NonPublic);
        var task = (Task<AuthenticationHttpResponse?>)method!.Invoke(worker, [telegramUserId, CancellationToken.None])!;
        return await task.ConfigureAwait(false);
    }

    private static async Task<bool> InvokeCreateHydrationAsync(
        TelegramBotWorker worker,
        string accessToken,
        int amountMl) {
        MethodInfo? method = typeof(TelegramBotWorker).GetMethod(
            "CreateHydrationAsync",
            BindingFlags.Instance | BindingFlags.NonPublic);
        var task = (Task<bool>)method!.Invoke(worker, [accessToken, amountMl, CancellationToken.None])!;
        return await task.ConfigureAwait(false);
    }

    private static TValue GetPropertyValue<TValue>(object instance, string propertyName) =>
        (TValue)instance.GetType().GetProperty(propertyName)!.GetValue(instance)!;

    private static async Task WaitForRequestAsync(RecordingTelegramBotClient botClient, string requestTypeName) {
        await WaitForRequestCountAsync(botClient, requestTypeName, expectedCount: 1);
    }

    private static async Task WaitForRequestCountAsync(
        RecordingTelegramBotClient botClient,
        string requestTypeName,
        int expectedCount) {
        using var timeout = new CancellationTokenSource(TimeSpan.FromSeconds(5));
        while (!timeout.IsCancellationRequested) {
            if (botClient.Requests.Count(request => string.Equals(request.GetType().Name, requestTypeName, StringComparison.Ordinal)) >= expectedCount) {
                return;
            }

            await Task.Delay(TimeSpan.FromMilliseconds(10), TimeProvider.System, timeout.Token).ConfigureAwait(false);
        }
    }

    [ExcludeFromCodeCoverage]
    private sealed class RecordingLogger<T> : ILogger<T> {
        public List<string> Messages { get; } = [];
        public List<(LogLevel Level, string Message)> Entries { get; } = [];

        public IDisposable? BeginScope<TState>(TState state) where TState : notnull => null;
        public bool IsEnabled(LogLevel logLevel) => true;

        public void Log<TState>(
            LogLevel logLevel,
            EventId eventId,
            TState state,
            Exception? exception,
            Func<TState, Exception?, string> formatter) {
            string message = formatter(state, exception);
            Messages.Add(message);
            Entries.Add((logLevel, message));
        }
    }

    [ExcludeFromCodeCoverage]
    private sealed class RecordingTelegramBotClient : ITelegramBotClient {
        public List<object> Requests { get; } = [];
        public Queue<Exception> GetMeExceptions { get; } = [];

        public BotFullInfo MeResponse { get; init; } = new() {
            Id = 123,
            IsBot = true,
            FirstName = "FoodDiary",
            Username = "fooddiary_bot",
        };

        public bool LocalBotServer => false;

        public long BotId => 123;

        public TimeSpan Timeout { get; set; } = TimeSpan.FromSeconds(30);

        public IExceptionParser ExceptionsParser { get; set; } = new DefaultExceptionParser();

        public event AsyncEventHandler<ApiRequestEventArgs>? OnMakingApiRequest {
            add { }
            remove { }
        }

        public event AsyncEventHandler<ApiResponseEventArgs>? OnApiResponseReceived {
            add { }
            remove { }
        }

        public Task<TResponse> SendRequest<TResponse>(
            IRequest<TResponse> request,
            CancellationToken cancellationToken = default) {
            Requests.Add(request);

            if (string.Equals(request.GetType().Name, "GetMeRequest", StringComparison.Ordinal) &&
                GetMeExceptions.TryDequeue(out Exception? exception)) {
                return Task.FromException<TResponse>(exception);
            }

            object response = request.GetType().Name switch {
                "GetMeRequest" => MeResponse,
                "SendMessageRequest" => new Message {
                    Id = 20,
                    Date = DateTime.UtcNow,
                    Chat = new Chat {
                        Id = 123,
                        Type = ChatType.Private,
                    },
                },
                "AnswerCallbackQueryRequest" => true,
                _ => throw new NotSupportedException(request.GetType().FullName),
            };

            return Task.FromResult((TResponse)response);
        }

        public Task<bool> TestApi(CancellationToken cancellationToken = default) =>
            Task.FromResult(true);

        public Task DownloadFile(string filePath, Stream destination, CancellationToken cancellationToken = default) =>
            Task.CompletedTask;

        public Task DownloadFile(TGFile file, Stream destination, CancellationToken cancellationToken = default) =>
            Task.CompletedTask;

    }

    [ExcludeFromCodeCoverage]
    private sealed class RecordingHttpClientFactory(params HttpResponseMessage[] responses) : IHttpClientFactory {
        private readonly RecordingHttpMessageHandler _handler = new(new Queue<HttpResponseMessage>(responses));

        public IReadOnlyList<HttpRequestMessage> Requests => _handler.Requests;

        public HttpClient CreateClient(string name) => new(_handler, disposeHandler: false);

        [ExcludeFromCodeCoverage]
        private sealed class RecordingHttpMessageHandler(Queue<HttpResponseMessage> responses) : HttpMessageHandler {
            public List<HttpRequestMessage> Requests { get; } = [];

            protected override Task<HttpResponseMessage> SendAsync(
                HttpRequestMessage request,
                CancellationToken cancellationToken) {
                Requests.Add(request);
                return Task.FromResult(responses.Count > 0
                    ? responses.Dequeue()
                    : new HttpResponseMessage(HttpStatusCode.OK));
            }
        }
    }
}
