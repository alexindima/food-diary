using System.Globalization;
using System.Text.Json.Nodes;
using FoodDiary.Modules.Billing.Domain.Entities;
using System.Text.Json;

namespace FoodDiary.Modules.Billing.Application.Common;

internal static class TelegramStarsInvoiceMetadata {
    internal const int ProductionPeriodSeconds = 2592000;
    internal static readonly TimeSpan ApprovalWindow = TimeSpan.FromMinutes(15);
    private const string CursorProperty = "subscriptionState";

    internal static DateTimeOffset ExpiresAt(BillingPayment order) {
        // PostgreSQL persists timestamps at microsecond precision. Use the same deadline before and after reload.
        long ticks = order.CreatedOnUtc.Ticks;
        return new DateTimeOffset(ticks - (ticks % TimeSpan.TicksPerMicrosecond), TimeSpan.Zero).Add(ApprovalWindow);
    }

    internal sealed record StateCursor(long UpdateId, DateTime ObservedAtUtc) {
        internal bool Accepts(long updateId, DateTime now) => updateId > UpdateId || ObservedAtUtc < now.AddDays(-7);

        internal static StateCursor? FromLegacySubscription(BillingSubscription subscription) {
            const string prefix = "stars-update:";
            return subscription.LastWebhookEventId is { } id && id.StartsWith(prefix, StringComparison.Ordinal) &&
                long.TryParse(id.AsSpan(prefix.Length), CultureInfo.InvariantCulture, out long previous) &&
                subscription.LastSyncedAtUtc is { } observed ? new(previous, observed) : null;
        }
    }

    internal static bool TryReadCursor(string? metadata, out StateCursor? cursor) {
        cursor = null;
        if (!TryReadPeriod(metadata, out _)) {
            return false;
        }
        if (metadata is null) {
            return true;
        }
        using var document = JsonDocument.Parse(metadata);
        if (!document.RootElement.TryGetProperty(CursorProperty, out JsonElement value)) {
            return true;
        }
        try {
            cursor = value.Deserialize<StateCursor>();
            return cursor is { UpdateId: >= 0, ObservedAtUtc.Kind: DateTimeKind.Utc };
        } catch (JsonException) {
            return false;
        }
    }

    internal static string WithCursor(string? metadata, StateCursor cursor) {
        JsonObject envelope = metadata is null
            ? new JsonObject { ["subscriptionPeriodSeconds"] = ProductionPeriodSeconds }
            : JsonNode.Parse(metadata)!.AsObject();
        envelope[CursorProperty] = JsonSerializer.SerializeToNode(cursor);
        return envelope.ToJsonString();
    }

    internal static bool IsSupportedPeriod(int? seconds) => seconds is null or 300 or ProductionPeriodSeconds;

    internal static string Serialize(int? seconds, string invoiceUrl) => JsonSerializer.Serialize(new {
        subscriptionPeriodSeconds = seconds ?? ProductionPeriodSeconds,
        invoiceUrl,
    });

    internal static bool TryReadInvoiceUrl(string? metadata, out string url) {
        url = string.Empty;
        if (metadata is null) {
            return false;
        }
        try {
            using var document = JsonDocument.Parse(metadata);
            JsonElement root = document.RootElement;
            if (root.ValueKind is not JsonValueKind.Object || !root.TryGetProperty("invoiceUrl", out JsonElement value) ||
                value.ValueKind is not JsonValueKind.String || value.GetString() is not { Length: > 0 and <= 2048 } candidate ||
                !Uri.TryCreate(candidate, UriKind.Absolute, out Uri? invoice) || invoice.Scheme is not "https" ||
                invoice.Host is not "t.me" || invoice.Port != 443 || invoice.UserInfo.Length > 0 ||
                invoice.Query.Length > 0 || invoice.Fragment.Length > 0) {
                return false;
            }
            string path = invoice.AbsolutePath;
            ReadOnlySpan<char> slug = [];
            if (path.StartsWith("/$", StringComparison.Ordinal)) {
                slug = path.AsSpan(2);
            } else if (path.StartsWith("/invoice/", StringComparison.Ordinal)) {
                slug = path.AsSpan(9);
            }
            if (slug.IsEmpty || slug.IndexOfAnyExcept("ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_=") >= 0) {
                return false;
            }
            url = invoice.AbsoluteUri;
            return true;
        } catch (JsonException) {
            return false;
        }
    }

    internal static bool TryReadPeriod(string? metadata, out int seconds) {
        // Orders created before period quoting were always thirty-day subscriptions.
        seconds = ProductionPeriodSeconds;
        if (metadata is null) {
            return true;
        }
        try {
            using var document = JsonDocument.Parse(metadata);
            JsonElement root = document.RootElement;
            return root.ValueKind is JsonValueKind.Object &&
                root.TryGetProperty("subscriptionPeriodSeconds", out JsonElement period) &&
                period.ValueKind is JsonValueKind.Number && period.TryGetInt32(out seconds) && IsSupportedPeriod(seconds);
        } catch (JsonException) {
            return false;
        }
    }
}
