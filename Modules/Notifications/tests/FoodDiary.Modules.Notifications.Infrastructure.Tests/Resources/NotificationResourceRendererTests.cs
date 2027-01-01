using FoodDiary.Modules.Notifications.Application.Abstractions.Common;
using FoodDiary.Modules.Notifications.Contracts.Common;
using FoodDiary.Modules.Notifications.Infrastructure.Resources;

namespace FoodDiary.Modules.Notifications.Infrastructure.Tests.Resources;

[ExcludeFromCodeCoverage]
public sealed class NotificationResourceRendererTests {
    [Theory]
    [InlineData("en", "Food Diary notification")]
    [InlineData("ru-RU", "Уведомление Food Diary")]
    public void RenderFromPayload_ForRetiredType_ShowsLocalizedFallbackWithoutExposingPayload(string locale, string title) {
        var renderer = new NotificationResourceRenderer();

        NotificationText text = renderer.RenderFromPayload("retired", """{"name":"private"}""", locale);

        Assert.Equal(title, text.Title);
        Assert.Null(text.Body);
    }

    [Theory]
    [InlineData("en", "You reached your fasting time goal", "Open the timer to log how you feel or end your fast.")]
    [InlineData("ru-RU", "Вы достигли цели по времени", "Откройте таймер, чтобы отметить самочувствие или завершить голодание.")]
    public void FastingCompleted_DescribesTargetWithoutAnnouncingAPhaseChange(string locale, string title, string body) {
        var intent = NotificationIntent.FastingCompleted(new FastingPhaseNotificationPayload("Intermittent", "FastingWindow"), "target");
        var renderer = new NotificationResourceRenderer();

        NotificationText text = renderer.RenderFromPayload(intent.Type, intent.PayloadJson, locale);

        Assert.Equal(title, text.Title);
        Assert.Equal(body, text.Body);
    }

    [Theory]
    [InlineData("en", false, "Your weekly AI analysis is ready", "Open last week’s review to see your recommendations.")]
    [InlineData("en", true, "Your first AI analysis is ready", "See your personalized report for the trial period.")]
    [InlineData("ru-RU", false, "Ваш ИИ-анализ недели готов", "Откройте итоги прошлой недели и посмотрите рекомендации.")]
    [InlineData("ru", true, "Ваш первый ИИ-анализ готов", "Посмотрите персональный разбор за пробный период.")]
    public void WeeklyAnalysis_RendersGenericText(string locale, bool trial, string title, string body) {
        var intent = NotificationIntent.WeeklyNutritionAnalysisReady(Guid.NewGuid(), trial);
        var renderer = new NotificationResourceRenderer();
        NotificationText text = renderer.RenderFromPayload(intent.Type, intent.PayloadJson, locale);
        Assert.Equal(title, text.Title);
        Assert.Equal(body, text.Body);
    }

    [Theory]
    [InlineData("en", "It works!", "Food Diary notifications are enabled.")]
    [InlineData("ru-RU", "Всё работает!", "Уведомления Food Diary подключены.")]
    public void RenderFromPayload_TestNotification_ConfirmsConnection(string locale, string title, string body) {
        var renderer = new NotificationResourceRenderer();

        NotificationText text = renderer.RenderFromPayload(NotificationTypes.TestNotification, "{}", locale);

        Assert.Multiple(
            () => Assert.Equal(title, text.Title),
            () => Assert.Equal(body, text.Body));
    }

    [Fact]
    public void Render_WithEmptyType_ThrowsArgumentException() {
        var renderer = new NotificationResourceRenderer();

        ArgumentException ex = Assert.Throws<ArgumentException>(() => renderer.Render(""));

        Assert.Equal("type", ex.ParamName);
    }

    [Theory]
    [InlineData(" ", "New recommendation from your dietologist")]
    [InlineData(null, "New recommendation from your dietologist")]
    [InlineData("en", "New recommendation from your dietologist")]
    [InlineData("ru", "Новая рекомендация от вашего диетолога")]
    [InlineData("ru-RU", "Новая рекомендация от вашего диетолога")]
    [InlineData("ka-GE", "New recommendation from your dietologist")]
    public void Render_NewRecommendationWithoutName_LocalizesTitleAndOmitsBody(string? locale, string expectedTitle) {
        var renderer = new NotificationResourceRenderer();

        NotificationText text = renderer.Render(NotificationTypes.NewRecommendation, locale, string.Empty);

        Assert.Multiple(
            () => Assert.Equal(expectedTitle, text.Title),
            () => Assert.Null(text.Body));
    }

    [Fact]
    public void RenderFromPayload_WithEmptyPayload_ThrowsArgumentException() {
        var renderer = new NotificationResourceRenderer();

        ArgumentException ex = Assert.Throws<ArgumentException>(() => renderer.RenderFromPayload(NotificationTypes.NewRecommendation, ""));

        Assert.Equal("payloadJson", ex.ParamName);
    }

    [Fact]
    public void RenderFromPayload_WithNonPersonalizedType_UsesGenericRenderer() {
        var renderer = new NotificationResourceRenderer();

        NotificationText text = renderer.RenderFromPayload(NotificationTypes.NewComment, "{}", "en");

        Assert.Equal("New comment on your recipe", text.Title);
        Assert.Null(text.Body);
    }

    [Fact]
    public void RenderFromPayload_WhenPersonalizedPayloadIsMalformed_ReturnsFallbackText() {
        var renderer = new NotificationResourceRenderer();

        NotificationText text = renderer.RenderFromPayload(NotificationTypes.NewRecommendation, "{", "en");

        Assert.Equal("New recommendation from your dietologist", text.Title);
    }

    [Fact]
    public void RenderFromPayload_WhenInvitationPayloadIsMalformed_UsesDefaultArgument() {
        var renderer = new NotificationResourceRenderer();

        NotificationText text = renderer.RenderFromPayload(NotificationTypes.DietologistInvitationReceived, "{", "en");

        Assert.Equal("New dietologist invitation", text.Title);
        Assert.Equal(
            "A client invited you to become their dietologist. Open the invitation to accept or decline.",
            text.Body);
    }

    [Fact]
    public void RenderFromPayload_WithRussianLocale_ReturnsReadableCyrillicText() {
        var renderer = new NotificationResourceRenderer();

        NotificationText text = renderer.RenderFromPayload(
            NotificationTypes.NewRecommendation,
            NotificationPayloads.NewRecommendation("\u0410\u043d\u043d\u0430"),
            "ru");

        Assert.Equal("\u041d\u043e\u0432\u0430\u044f \u0440\u0435\u043a\u043e\u043c\u0435\u043d\u0434\u0430\u0446\u0438\u044f \u043e\u0442 \u0432\u0430\u0448\u0435\u0433\u043e \u0434\u0438\u0435\u0442\u043e\u043b\u043e\u0433\u0430 \u0410\u043d\u043d\u0430", text.Title);
        Assert.DoesNotContain("\u00c3\u0090", text.Title, StringComparison.Ordinal);
        Assert.DoesNotContain("\u00c3\u2018", text.Title, StringComparison.Ordinal);
        Assert.DoesNotContain("\u00ef\u00bf\u00bd", text.Title, StringComparison.Ordinal);
    }
}
