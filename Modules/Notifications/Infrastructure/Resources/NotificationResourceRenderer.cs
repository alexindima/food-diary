using System.Globalization;
using System.Resources;
using FoodDiary.Modules.Notifications.Application.Abstractions.Common;
using FoodDiary.Modules.Notifications.Contracts.Common;

namespace FoodDiary.Modules.Notifications.Infrastructure.Resources;

public sealed class NotificationResourceRenderer : INotificationTextRenderer {
    private static readonly ResourceManager ResourceManager =
        new("FoodDiary.Modules.Notifications.Infrastructure.Resources.NotificationTemplates", typeof(NotificationResourceRenderer).Assembly);

    public NotificationText Render(string type, string? locale = null, params object[] arguments) {
        if (string.IsNullOrWhiteSpace(type)) {
            throw new ArgumentException(@"Notification type is required.", nameof(type));
        }

        CultureInfo culture = ResolveCulture(locale);
        string title = GetRequired($"{type}_Title", culture);
        string? body = GetOptional($"{type}_Body", culture);

        return new NotificationText(
            Format(title, culture, arguments),
            body is null ? null : Format(body, culture, arguments));
    }

    public NotificationText RenderFromPayload(string type, string payloadJson, string? locale = null) {
        if (string.IsNullOrWhiteSpace(payloadJson)) {
            throw new ArgumentException(@"Notification payload is required.", nameof(payloadJson));
        }

        return type switch {
            NotificationTypes.WeeklyNutritionAnalysisReady when
                NotificationPayloadSerializer.TryDeserialize(payloadJson, out WeeklyAnalysisNotificationPayload? analysis) &&
                analysis is { Trial: true } => RenderTrial(locale),
            NotificationTypes.NewRecommendation => RenderNewRecommendation(payloadJson, locale),
            NotificationTypes.DietologistInvitationReceived => RenderDietologistInvitationReceived(payloadJson, locale),
            NotificationTypes.DietologistInvitationAccepted => RenderDietologistInvitationDecision(NotificationTypes.DietologistInvitationAccepted, payloadJson, locale),
            NotificationTypes.DietologistInvitationDeclined => RenderDietologistInvitationDecision(NotificationTypes.DietologistInvitationDeclined, payloadJson, locale),
            _ when NotificationTypes.IsKnown(type) => Render(type, locale),
            _ => new NotificationText(GetRequired("LegacyNotification_Title", ResolveCulture(locale)), Body: null),
        };
    }

    private static NotificationText RenderTrial(string? locale) {
        CultureInfo culture = ResolveCulture(locale);
        return new NotificationText(GetRequired("WeeklyNutritionAnalysisReady_TrialTitle", culture),
            GetRequired("WeeklyNutritionAnalysisReady_TrialBody", culture));
    }

    private static CultureInfo ResolveCulture(string? locale) {
        string normalized = string.IsNullOrWhiteSpace(locale)
            ? "en"
            : locale.Trim().ToLowerInvariant();

        string cultureName = normalized.StartsWith("ru", StringComparison.Ordinal)
            ? "ru"
            : "en";

        return CultureInfo.GetCultureInfo(cultureName);
    }

    private static string GetRequired(string key, CultureInfo culture) =>
        ResourceManager.GetString(key, culture)
        ?? ResourceManager.GetString(key, CultureInfo.GetCultureInfo("en"))
        ?? throw new InvalidOperationException($"Missing notification resource '{key}'.");

    private static string? GetOptional(string key, CultureInfo culture) =>
        ResourceManager.GetString(key, culture)
        ?? ResourceManager.GetString(key, CultureInfo.GetCultureInfo("en"));

    private static string Format(string template, CultureInfo culture, object[] arguments) =>
        arguments.Length == 0 ? template : string.Format(culture, template, arguments);

    private NotificationText RenderNewRecommendation(string payloadJson, string? locale) {
        NotificationPayloadSerializer.TryDeserialize(payloadJson, out NewRecommendationNotificationPayload? payload);
        string dietologistName = string.IsNullOrWhiteSpace(payload?.DietologistName)
            || string.Equals(payload.DietologistName, "Your dietologist", StringComparison.OrdinalIgnoreCase)
            ? string.Empty
            : $" {payload.DietologistName}";

        return Render(NotificationTypes.NewRecommendation, locale, dietologistName);
    }

    private NotificationText RenderDietologistInvitationReceived(string payloadJson, string? locale) {
        NotificationPayloadSerializer.TryDeserialize(payloadJson, out DietologistInvitationReceivedNotificationPayload? payload);
        string clientName = string.IsNullOrWhiteSpace(payload?.ClientName)
            ? "A client"
            : payload.ClientName;

        return Render(NotificationTypes.DietologistInvitationReceived, locale, clientName);
    }

    private NotificationText RenderDietologistInvitationDecision(string type, string payloadJson, string? locale) {
        NotificationPayloadSerializer.TryDeserialize(payloadJson, out DietologistInvitationDecisionNotificationPayload? payload);
        string dietologistName = string.IsNullOrWhiteSpace(payload?.DietologistName)
            ? "Your dietologist"
            : payload.DietologistName;

        return Render(type, locale, dietologistName);
    }
}
