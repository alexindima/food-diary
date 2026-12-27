using FoodDiary.Telegram.Bot.Api;
using FoodDiary.Telegram.Bot.Api.Generated.Api;
using FoodDiary.Telegram.Bot.Api.Generated.Model;
using System.Diagnostics.CodeAnalysis;
using Microsoft.Extensions.Options;
using FoodDiary.Telegram.Bot.Images;
using FoodDiary.Telegram.Bot.Operations;
using System.Text.Json;
using System.Globalization;
using Telegram.Bot;
using Telegram.Bot.Exceptions;
using Telegram.Bot.Types;
using Telegram.Bot.Types.Enums;
using Telegram.Bot.Types.ReplyMarkups;

namespace FoodDiary.Telegram.Bot;

[ExcludeFromCodeCoverage]
public sealed partial class TelegramBotWorker(
    ITelegramBotClient botClient,
    IOptions<TelegramBotOptions> options,
    ILogger<TelegramBotWorker> logger,
    IHttpClientFactory httpClientFactory,
    TimeProvider timeProvider,
    TelegramReplyQueue replies,
    TelegramOperationSignal operationSignal)
    : BackgroundService {
    private static readonly TimeSpan StartupErrorInitialRetryDelay = TimeSpan.FromSeconds(2);
    private static readonly TimeSpan StartupErrorMaxRetryDelay = TimeSpan.FromSeconds(30);
    private static readonly TimeSpan PollingErrorRetryDelay = TimeSpan.FromSeconds(2);
    private readonly TelegramBotOptions _options = options.Value;

    protected override async Task ExecuteAsync(CancellationToken stoppingToken) {
        if (string.IsNullOrWhiteSpace(_options.Token)) {
            logger.LogCritical("Telegram bot token is not configured.");
            return;
        }

        User me = await GetMeWithRetryAsync(stoppingToken);
        logger.LogInformation("Telegram bot started as {Username}", me.Username ?? me.Id.ToString(CultureInfo.InvariantCulture));

        var receiver = new DurableTelegramReceiver(botClient, PersistOrHandleUpdateAsync, timeProvider, logger);
        await receiver.RunAsync(stoppingToken);
        logger.LogInformation("Telegram bot stopping.");
    }

    private async Task<User> GetMeWithRetryAsync(CancellationToken stoppingToken) {
        TimeSpan retryDelay = StartupErrorInitialRetryDelay;
        while (true) {
            try {
                return await botClient.GetMe(stoppingToken);
            } catch (RequestException exception) when (IsTransientStartupFailure(exception)) {
                object failureCode = exception is ApiRequestException apiRequestException
                    ? apiRequestException.ErrorCode
                    : "transport";
                logger.LogWarning(
                    "Telegram bot startup request failed ({FailureCode}); retrying in {RetryDelaySeconds} seconds.",
                    failureCode,
                    retryDelay.TotalSeconds);
                await Task.Delay(retryDelay, timeProvider, stoppingToken);
                retryDelay = TimeSpan.FromSeconds(Math.Min(
                    retryDelay.TotalSeconds * 2,
                    StartupErrorMaxRetryDelay.TotalSeconds));
            }
        }
    }

    private static bool IsTransientStartupFailure(RequestException exception) =>
        exception is not ApiRequestException apiRequestException ||
        apiRequestException.ErrorCode == 429 ||
        apiRequestException.ErrorCode >= 500;

    private static async Task WaitForStopAsync(CancellationToken stoppingToken) {
        if (stoppingToken.IsCancellationRequested) {
            return;
        }

        var stopped = new TaskCompletionSource(TaskCreationOptions.RunContinuationsAsynchronously);
        CancellationTokenRegistration registration = stoppingToken.Register(static state =>
            ((TaskCompletionSource)state!).TrySetResult(), stopped);
        await using (registration) {
            await stopped.Task;
        }
    }

    private async Task PersistOrHandleUpdateAsync(Update update, CancellationToken cancellationToken) {
        try {
            await PersistOrHandleUpdateCoreAsync(update, cancellationToken);
        } catch (ApiRequestException error) when (error.ErrorCode == 403) {
            // A permanently rejected Telegram reply must not hold the shared intake offset.
            // Backend registration failures use BotOperationApiException and still propagate.
            logger.LogInformation("Telegram rejected an intake reply with {ErrorCode}; continuing with the next update.", error.ErrorCode);
        }
    }

    private async Task PersistOrHandleUpdateCoreAsync(Update update, CancellationToken cancellationToken) {
        if (await TryHandleStarsUpdateAsync(update, cancellationToken)) {
            return;
        }
        if (!_options.OperationsEnabled) {
            if (update.CallbackQuery is { From.IsBot: false, Message.Chat.Type: ChatType.Private, Data: { } data } callback &&
                callback.Message.Chat.Id == callback.From.Id && data.StartsWith("water:", StringComparison.Ordinal)) {
                string notice = await RecordLegacyWaterAsync(callback, cancellationToken);
                replies.Enqueue(callback.From.Id, token => AnswerCallbackAsync(callback.Id, notice, token));
                return;
            }
            QueueOrdinaryUpdate(update);
            return;
        }
        BotIncomingOperation? operation = null;
        if (update.Message is { Chat.Type: ChatType.Private, From: { IsBot: false } sender } message && message.Chat.Id == sender.Id) {
            TelegramImageSelection? image = TelegramImageSelector.Select(message, out _);
            if (image is not null) {
                operation = new BotIncomingOperation("photo", message.Chat.Id, sender.Id, message.Id, message.Date,
                    sender.LanguageCode, image.FileId, image.ContentType, message.Caption);
            } else {
                string? command = BotMenu.ResolveShortcut(message.Text) ?? message.Text;
                if (command is "/today" or "/week") {
                    operation = new BotIncomingOperation("statistics", message.Chat.Id, sender.Id, message.Id, message.Date,
                        sender.LanguageCode, PeriodDays: string.Equals(command, "/today", StringComparison.Ordinal) ? 1 : 7);
                } else if (command?.TrimStart() is [] or [not '/', ..] && IsCustomWaterReply(message)) {
                    if (!BotInputParser.TryParseCustomWaterAmount(message.Text, out int amountMl)) {
                        replies.Enqueue(sender.Id, token => SendCustomWaterPromptAsync(message.Chat.Id, sender.LanguageCode, token));
                        return;
                    }
                    operation = new BotIncomingOperation("water", message.Chat.Id, sender.Id, message.Id, message.Date,
                        sender.LanguageCode, AmountMl: amountMl);
                }
            }
        } else if (update.CallbackQuery is { From: { IsBot: false } actor, Message.Chat.Type: ChatType.Private } callback &&
            callback.Message.Chat.Id == actor.Id) {
            if (BotPhotoCallback.TryRead(callback.Data, out BotPhotoCallback photo)) {
                await ResumePhotoAsync(callback, photo, cancellationToken);
                return;
            }
            if (callback.Data is "stats:today" or "stats:week") {
                operation = new BotIncomingOperation("statistics", callback.Message.Chat.Id, actor.Id, callback.Message.Id,
                    OccurredAtUtc: null, actor.LanguageCode, CallbackId: callback.Id,
                    PeriodDays: string.Equals(callback.Data, "stats:today", StringComparison.Ordinal) ? 1 : 7);
            } else if (BotInputParser.TryParseWaterAmount(callback.Data, out int amount)) {
                operation = new BotIncomingOperation("water", callback.Message.Chat.Id, actor.Id, callback.Message.Id,
                    OccurredAtUtc: null, actor.LanguageCode, CallbackId: callback.Id, AmountMl: amount);
            } else if (callback.Data?.StartsWith("meal:undo:", StringComparison.Ordinal) == true &&
                Guid.TryParseExact(callback.Data[10..], "N", out Guid mealOperationId) && mealOperationId != Guid.Empty) {
                operation = new BotIncomingOperation("meal-undo", callback.Message.Chat.Id, actor.Id, callback.Message.Id,
                    OccurredAtUtc: null, actor.LanguageCode, CallbackId: callback.Id, MealOperationId: mealOperationId);
            }
        }
        if (operation is null) {
            QueueOrdinaryUpdate(update);
            return;
        }
        await RegisterOperationAsync(update.Id, operation, cancellationToken);
    }

    private void QueueOrdinaryUpdate(Update update) {
        long sender = update.CallbackQuery?.From.Id ?? update.Message?.Chat.Id ?? 0;
        replies.Enqueue(sender, token => HandleUpdateAsync(botClient, update, token));
    }

    private async Task RegisterOperationAsync(int updateId, BotIncomingOperation operation, CancellationToken cancellationToken) {
        using HttpClient http = httpClientFactory.CreateClient(BotOperationClient.ClientName);
        var client = new BotOperationClient(http, options);
        bool needsLinkInstruction = false;
        try {
            await client.RegisterAsync(updateId, operation.TelegramUserId, JsonSerializer.Serialize(operation), cancellationToken);
            operationSignal.Notify();
        } catch (BotOperationApiException error) when (error.ErrorCode is "Authentication.TelegramNotLinked" or
            "Authentication.InvalidToken" or "Authentication.AccountDeleted") {
            needsLinkInstruction = true;
        } catch (BotOperationApiException error) when (string.Equals(error.ErrorCode, "Telegram.OperationConflict", StringComparison.Ordinal)) {
            // The durable update belongs to a different binding or payload; do not replay it under a new account.
        }
        if (needsLinkInstruction || operation.CallbackId is not null) {
            replies.Enqueue(operation.TelegramUserId, async token => {
                if (operation.CallbackId is { } callbackId) {
                    await AnswerCallbackAsync(callbackId, message: null, token);
                }
                if (needsLinkInstruction) {
                    string instruction = operation.Language?.StartsWith("ru", StringComparison.OrdinalIgnoreCase) == true
                        ? "Откройте Food Diary, чтобы войти в аккаунт или подключить Telegram."
                        : "Open Food Diary to sign in or connect Telegram.";
                    await botClient.SendMessage(operation.ChatId, instruction,
                        replyMarkup: BotMenu.Open(_options, operation.Language, "/auth/telegram"), cancellationToken: token);
                }
            });
        }
    }

    private async Task ResumePhotoAsync(CallbackQuery callback, BotPhotoCallback photo, CancellationToken cancellationToken) {
        using HttpClient http = httpClientFactory.CreateClient(BotOperationClient.ClientName);
        var operations = new BotOperationClient(http, options);
        bool accepted = await operations.ResumePhotoAsync(photo, callback.From.Id, cancellationToken);
        string message = BotMenu.IsRussian(callback.From.LanguageCode)
            ? "Кнопка уже использована или срок предложения истёк."
            : "This button has already been used or the offer has expired.";
        replies.Enqueue(callback.From.Id, token => AnswerCallbackAsync(callback.Id, accepted ? null : message, token));
    }

    private async Task HandleUpdateAsync(ITelegramBotClient tBotClient, Update update, CancellationToken cancellationToken) {
        if (await TryHandleStarsUpdateAsync(update, cancellationToken)) {
            return;
        }
        if (update is { Type: UpdateType.CallbackQuery, CallbackQuery: not null }) {
            await HandleCallbackAsync(update.CallbackQuery, cancellationToken);
            return;
        }

        if (update.Type != UpdateType.Message) {
            return;
        }

        Message? message = update.Message;
        if (message?.Chat.Type != ChatType.Private) {
            return;
        }
        string? language = message.From?.LanguageCode;
        bool russian = BotMenu.IsRussian(language);
        _ = TelegramImageSelector.Select(message, out string? imageError);
        if (imageError is not null) {
            string explanation = (imageError, russian) switch {
                ("album", true) => "Отправьте одно фото отдельным сообщением. Альбомы пока не поддерживаются.",
                ("album", false) => "Send one photo in a separate message. Albums are not supported yet.",
                ("format", true) => "Отправьте фото или изображение JPEG, PNG либо WebP.",
                ("format", false) => "Send a photo or a JPEG, PNG, or WebP image.",
                (_, true) => "Изображение не подходит для загрузки. Отправьте файл размером до 20 МБ.",
                _ => "This image cannot be uploaded. Send a file up to 20 MB.",
            };
            await botClient.SendMessage(message.Chat.Id, explanation, cancellationToken: cancellationToken);
            return;
        }
        if (string.IsNullOrWhiteSpace(message.Text)) {
            return;
        }

        switch (BotMenu.ResolveShortcut(message.Text) ?? message.Text.Split(' ', StringSplitOptions.RemoveEmptyEntries)[0]) {
            case "/premium":
                await SendWebAppShortcutAsync(message.Chat.Id, language, "/premium",
                    russian ? "Подписка и помощь с оплатой — в разделе Premium вашего аккаунта."
                        : "Manage your subscription and contact payment support in your account's Premium section.",
                    russian ? "Premium и поддержка" : "Premium and support", cancellationToken);
                return;
            case "/terms":
                await SendWebAppShortcutAsync(message.Chat.Id, language, "/premium",
                    russian ? "Условия использования FoodDiary. Перед оплатой ознакомьтесь с условиями подписки."
                        : "FoodDiary terms. Please review the subscription terms before payment.",
                    russian ? "Условия" : "Terms", cancellationToken);
                return;
            case "/paysupport":
                await botClient.SendMessage(message.Chat.Id,
                    russian ? "Помощь с оплатой: admin@fooddiary.club. Укажите дату платежа и номер квитанции Telegram. Не отправляйте пароли или коды входа."
                        : "Payment support: admin@fooddiary.club. Include the payment date and Telegram receipt ID. Never send passwords or sign-in codes.",
                    cancellationToken: cancellationToken);
                return;
            case "/start":
                await SendStartAsync(message.Chat.Id, message.From?.Id, language, cancellationToken);
                return;
            case "/water":
                await SendWaterMenuAsync(message.Chat.Id, language, cancellationToken);
                return;
            case "/dashboard":
                await SendWebAppShortcutAsync(message.Chat.Id, language, BotMenu.DashboardPath,
                    russian ? "Дашборд Food Diary" : "Food Diary dashboard",
                    russian ? "Открыть дашборд" : "Open dashboard", cancellationToken);
                return;
            case "/meal":
                string text = russian ? "Добавьте приём пищи в Food Diary." : "Add a meal in Food Diary.";
                if (_options.OperationsEnabled) {
                    text += russian ? " С Premium можно отправить фото еды для автоматического распознавания."
                        : " With Premium, you can send a food photo for automatic recognition.";
                }
                await SendWebAppShortcutAsync(message.Chat.Id, language, BotMenu.MealPath, text,
                    russian ? "Создать приём пищи" : "Create meal", cancellationToken);
                return;
            case "/settings":
                await botClient.SendMessage(message.Chat.Id,
                    russian ? "Настройки аккаунта:" : "Account settings:",
                    replyMarkup: BotMenu.Open(_options, language, BotMenu.SettingsPath), cancellationToken: cancellationToken);
                return;
            default:
                await SendHelpAsync(message.Chat.Id, language, cancellationToken);
                return;
        }
    }

    private async Task SendStartAsync(long chatId, long? telegramUserId, string? telegramLanguage, CancellationToken cancellationToken) {
        AuthenticationHttpResponse? authentication = telegramUserId is > 0
            ? await TryAuthenticateAsync(telegramUserId.Value, cancellationToken)
            : null;
        string? language = BotMenu.ResolveLanguage(authentication?.User?.Language, telegramLanguage);
        bool linked = authentication is not null;
        ReplyMarkup? keyboard = linked
            ? BotMenu.QuickActions(_options, language)
            : BotMenu.Open(_options, language, "/auth/telegram");
        await botClient.SendMessage(
            chatId,
            BotMenu.Welcome(_options, language, linked),
            parseMode: ParseMode.Html,
            replyMarkup: keyboard,
            cancellationToken: cancellationToken);
    }

    private Task SendWebAppShortcutAsync(long chatId, string? language, string path, string text, string buttonText,
        CancellationToken cancellationToken) {
        InlineKeyboardMarkup? markup = BotMenu.Open(_options, language, path, buttonText);
        return markup is null
            ? SendHelpAsync(chatId, language, cancellationToken)
            : botClient.SendMessage(chatId, text, replyMarkup: markup, cancellationToken: cancellationToken);
    }

    private Task SendHelpAsync(long chatId, string? language, CancellationToken cancellationToken) {
        return botClient.SendMessage(chatId, BotMenu.Help(language, _options.OperationsEnabled),
            replyMarkup: BotMenu.Actions(_options, language), cancellationToken: cancellationToken);
    }

    private Task SendWaterMenuAsync(long chatId, string? language, CancellationToken cancellationToken) =>
        botClient.SendMessage(chatId, BotMenu.IsRussian(language) ? "Сколько воды добавить?" : "How much water would you like to add?",
            replyMarkup: BotMenu.Water(language, _options.OperationsEnabled), cancellationToken: cancellationToken);

    private bool IsCustomWaterReply(Message message) =>
        message.ReplyToMessage is { From.IsBot: true } prompt &&
        prompt.From.Id == botClient.BotId && prompt.Chat.Id == message.Chat.Id &&
        prompt.Text is BotMenu.RussianWaterPrompt or BotMenu.EnglishWaterPrompt;

    private Task SendCustomWaterPromptAsync(long chatId, string? language, CancellationToken cancellationToken) {
        bool russian = BotMenu.IsRussian(language);
        return botClient.SendMessage(chatId, russian ? BotMenu.RussianWaterPrompt : BotMenu.EnglishWaterPrompt,
            replyMarkup: new ForceReplyMarkup { InputFieldPlaceholder = russian ? "Объём в мл" : "Amount in ml" },
            cancellationToken: cancellationToken);
    }

    private async Task HandleCallbackAsync(CallbackQuery callbackQuery, CancellationToken cancellationToken) {
        // ReSharper disable once ConditionIsAlwaysTrueOrFalseAccordingToNullableAPIContract
        if (callbackQuery.Data is null || callbackQuery.From is null) {
            return;
        }
        if (callbackQuery.Message?.Chat.Type != ChatType.Private ||
            callbackQuery.Message.Chat.Id != callbackQuery.From.Id || callbackQuery.From.IsBot) {
            return;
        }

        if (callbackQuery.Data is "menu:food" or "menu:water" or "menu:help") {
            await HandleMenuCallbackAsync(callbackQuery, cancellationToken);
            return;
        }

        if (callbackQuery.Data is BotMenu.CustomWaterCallback && _options.OperationsEnabled) {
            await AnswerCallbackAsync(callbackQuery.Id, message: null, cancellationToken);
            await SendCustomWaterPromptAsync(callbackQuery.Message.Chat.Id, callbackQuery.From.LanguageCode, cancellationToken);
            return;
        }

        if (callbackQuery.Data.StartsWith("water:", StringComparison.Ordinal)) {
            string notice = await RecordLegacyWaterAsync(callbackQuery, cancellationToken);
            await AnswerCallbackAsync(callbackQuery.Id, notice, cancellationToken);
        }
    }

    private async Task<string> RecordLegacyWaterAsync(CallbackQuery callback, CancellationToken cancellationToken) {
        bool russian = BotMenu.IsRussian(callback.From.LanguageCode);
        if (!BotInputParser.TryParseWaterAmount(callback.Data, out int amountMl)) {
            return russian ? "Некорректный объём." : "Invalid amount.";
        }
        AuthenticationHttpResponse? authentication = await TryAuthenticateAsync(callback.From.Id, cancellationToken);
        if (authentication?.AccessToken is not { } accessToken) {
            return russian ? "Откройте FoodDiary и войдите в аккаунт." : "Please open the WebApp and log in once.";
        }
        bool success = await CreateHydrationAsync(accessToken, amountMl, cancellationToken);
        if (success) {
            return BotMenu.WaterAdded(amountMl, russian);
        }
        return russian ? "Не удалось добавить воду." : "Failed to add water.";
    }

    private async Task HandleMenuCallbackAsync(CallbackQuery callback, CancellationToken cancellationToken) {
        string? language = callback.From.LanguageCode;
        long chatId = callback.Message!.Chat.Id;
        await AnswerCallbackAsync(callback.Id, message: null, cancellationToken);
        if (string.Equals(callback.Data, "menu:water", StringComparison.Ordinal)) {
            await SendWaterMenuAsync(chatId, language, cancellationToken);
        } else if (string.Equals(callback.Data, "menu:food", StringComparison.Ordinal) && _options.OperationsEnabled) {
            await botClient.SendMessage(chatId, BotMenu.IsRussian(language)
                ? "С подпиской Food Diary Premium можно отправить одно фото еды. После распознавания запись сохранится автоматически. При необходимости нажмите «Отменить» в ответе."
                : "With Food Diary Premium, send one food photo. The entry will be saved automatically after recognition. Use Undo in the reply if needed.",
                cancellationToken: cancellationToken);
        } else {
            await SendHelpAsync(chatId, language, cancellationToken);
        }
    }

    private async Task AnswerCallbackAsync(string callbackId, string? message, CancellationToken cancellationToken) {
        try {
            await botClient.AnswerCallbackQuery(callbackId, message, cancellationToken: cancellationToken);
        } catch (ApiRequestException error) when (error.ErrorCode == 400) {
            // Expired callbacks are terminal for every reply path, including menus and invalid input.
        }
    }

    private async Task<AuthenticationHttpResponse?> TryAuthenticateAsync(long telegramUserId, CancellationToken cancellationToken) {
        if (!BotUriHelper.TryCreateApiBaseUri(_options.ApiBaseUrl, out Uri? baseUri) ||
            string.IsNullOrWhiteSpace(_options.ApiSecret)) {
            logger.LogWarning("Telegram bot API settings are missing.");
            return null;
        }

        using HttpClient client = httpClientFactory.CreateClient(BotOperationClient.ClientName);
        var sdk = new BotAuthApi(new BotApiTransport(client, baseUri!));
        using HttpResponseMessage response = await sdk.AuthenticateAsync("1",
            new TelegramBotAuthHttpRequest { TelegramUserId = telegramUserId },
            new BotApiRequestContext(ApiSecret: _options.ApiSecret), cancellationToken);

        if (!response.IsSuccessStatusCode) {
            return null;
        }

        await response.Content.LoadIntoBufferAsync(262144, cancellationToken);
        AuthenticationHttpResponse? authResponse = await response.Content.ReadFromJsonAsync<AuthenticationHttpResponse>(cancellationToken: cancellationToken);
        return string.IsNullOrWhiteSpace(authResponse?.AccessToken) ? null : authResponse;
    }

    private async Task<bool> CreateHydrationAsync(string accessToken, int amountMl, CancellationToken cancellationToken) {
        if (!BotUriHelper.TryCreateApiBaseUri(_options.ApiBaseUrl, out Uri? baseUri)) {
            return false;
        }

        using HttpClient client = httpClientFactory.CreateClient(BotDiaryClient.ClientName);
        var request = new CreateHydrationEntryHttpRequest {
            TimestampUtc = timeProvider.GetUtcNow().UtcDateTime,
            AmountMl = amountMl,
        };
        var sdk = new BotHydrationApi(new BotApiTransport(client, baseUri!));
        using HttpResponseMessage response = await sdk.AddWaterAsync("1", Guid.NewGuid().ToString("D"), request,
            new BotApiRequestContext(accessToken), cancellationToken);
        return response.IsSuccessStatusCode;
    }

    private async Task HandleErrorAsync(ITelegramBotClient tBotClient, Exception exception, CancellationToken cancellationToken) {
        if (exception is ApiRequestException apiRequestException) {
            logger.LogWarning("Telegram API error: {Code}", apiRequestException.ErrorCode);
        } else {
            logger.LogError("Telegram bot error: {ErrorType}", exception.GetType().Name);
        }

        await Task.Delay(PollingErrorRetryDelay, timeProvider, cancellationToken);
    }

}
