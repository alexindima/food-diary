using System.Globalization;
using System.Net;
using System.Net.Mail;
using System.Text.Json;
using FoodDiary.Email.Contracts.Email.Common;
using FoodDiary.Modules.Export.Application.Abstractions.Common;
using Microsoft.Extensions.Configuration;

namespace FoodDiary.Modules.Export.Infrastructure.Services;

internal sealed class CycleExportCodeDelivery(
    HttpClient client,
    IEmailTransport emailTransport,
    EmailOptions emailOptions,
    IConfiguration configuration) : ICycleExportCodeDelivery {
    public async Task<bool> SendAsync(
        string channel,
        string destination,
        string? language,
        string code,
        DateOnly dateFrom,
        DateOnly dateTo,
        CancellationToken cancellationToken) {
        cancellationToken.ThrowIfCancellationRequested();
        if (code is not { Length: 6 } || !code.All(char.IsAsciiDigit) || dateFrom > dateTo) {
            return false;
        }

        // Keep lock-screen previews and mail subjects free of health details.
        bool russian = language?.StartsWith("ru", StringComparison.OrdinalIgnoreCase) == true;
        string text = russian
            ? FormattableString.Invariant($"Food Diary. Код для выгрузки данных за период с {dateFrom:dd.MM.yyyy} по {dateTo:dd.MM.yyyy} — {code}. Код действует 5 минут. Никому его не сообщайте.")
            : FormattableString.Invariant($"Food Diary. Your code to export data from {dateFrom:yyyy-MM-dd} to {dateTo:yyyy-MM-dd} is {code}. It expires in 5 minutes. Do not share it.");
        try {
            return channel switch {
                "email" => await SendEmailAsync(destination, russian, text, cancellationToken),
                "telegram" => await SendTelegramAsync(destination, text, cancellationToken),
                _ => false,
            };
        } catch (Exception) {
            // Provider errors may contain a message, recipient or token-bearing URL.
            cancellationToken.ThrowIfCancellationRequested();
            return false;
        }
    }

    private async Task<bool> SendEmailAsync(string address, bool russian, string text, CancellationToken cancellationToken) {
        if (string.IsNullOrWhiteSpace(emailOptions.FromAddress) || !MailAddress.TryCreate(address, out MailAddress? recipient) ||
            !string.Equals(recipient.Address, address, StringComparison.Ordinal)) {
            return false;
        }
        var message = new EmailMessage(
            emailOptions.FromAddress,
            emailOptions.FromName,
            [address],
            russian ? "Food Diary — подтверждение выгрузки данных" : "Food Diary — confirm your data export",
            $"<p>{WebUtility.HtmlEncode(text)}</p>",
            text,
            Purpose: "data_export_confirmation");
        await emailTransport.SendAsync(message, cancellationToken);
        return true;
    }

    private async Task<bool> SendTelegramAsync(string destination, string text, CancellationToken cancellationToken) {
        string? token = configuration["TelegramAuth:BotToken"];
        if (string.IsNullOrWhiteSpace(token) ||
            !long.TryParse(destination, NumberStyles.None, CultureInfo.InvariantCulture, out long userId) || userId <= 0) {
            return false;
        }

        bool useTestApi = bool.TryParse(configuration["TelegramStars:UseTestEnvironment"], out bool test) && test;
        var endpoint = new Uri($"https://api.telegram.org/bot{token}/{(useTestApi ? "test/" : "")}sendMessage");
        using HttpResponseMessage response = await client.PostAsJsonAsync(
            endpoint, new { chat_id = userId, text, protect_content = true }, cancellationToken);
        if (!response.IsSuccessStatusCode) {
            return false;
        }

        using JsonDocument document = await JsonDocument.ParseAsync(
            await response.Content.ReadAsStreamAsync(cancellationToken), cancellationToken: cancellationToken);
        JsonElement root = document.RootElement;
        return root.TryGetProperty("ok", out JsonElement ok) && ok.ValueKind == JsonValueKind.True &&
            root.TryGetProperty("result", out JsonElement result) &&
            result.TryGetProperty("message_id", out JsonElement messageId) && messageId.TryGetInt64(out long id) && id > 0 &&
            result.TryGetProperty("chat", out JsonElement chat) &&
            chat.TryGetProperty("id", out JsonElement chatId) && chatId.TryGetInt64(out long returnedId) && returnedId == userId;
    }
}
