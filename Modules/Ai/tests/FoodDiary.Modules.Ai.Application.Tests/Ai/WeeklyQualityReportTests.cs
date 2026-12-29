using System.Text.Json;
using FoodDiary.Modules.Ai.Application.Services.WeeklyAnalysis;
using FoodDiary.Modules.Ai.Contracts.WeeklyAnalysis;

namespace FoodDiary.Modules.Ai.Application.Tests.Ai;

[ExcludeFromCodeCoverage]
public sealed class WeeklyQualityReportTests {
    private const string Choice = """
        "quality":[{"factId":"f2","day":2,"meal":2,"food":2,"method":"mix_in","additions":["frozen_vegetables","egg"]}],
        """;
    private static readonly string Response = WeeklyReportValidationTests.English.Replace(
        "\"weeklyFocus\"", Choice + "\"weeklyFocus\"", StringComparison.Ordinal);

    [Theory]
    [InlineData("ru", "Лапша быстрого приготовления · вторник, 11:00", "яйцо")]
    [InlineData("en", "Instant noodles · Tuesday, 11:00", "egg")]
    public void QualityChoice_UsesLinkedFoodAndLocalTimeAndStaysVersioned(string locale, string title, string egg) {
        WeeklyDiary diary = WeeklyReportValidationTests.Diary(locale, "Доширак");
        var fact = new WeeklyFact("f2", "repeated_food", "current", [1, 2, 3, 4, 5, 6, 7], "logged_days", 7, Subject: "Доширак");
        diary = diary with { Facts = [.. diary.Facts, fact] };
        Assert.Null(WeeklyReportValidation.Render(Response, diary, WeeklyReportVersion.PreviousSchema));
        Assert.Null(WeeklyReportValidation.Render(WeeklyReportValidationTests.English, diary, WeeklyReportVersion.QualitySchema));
        string text = Assert.IsType<string>(WeeklyReportValidation.Render(Response, diary, WeeklyReportVersion.QualitySchema));
        using var doc = JsonDocument.Parse(text);
        JsonElement idea = Assert.Single(doc.RootElement.GetProperty("quality").EnumerateArray());
        Assert.Equal(title, idea.GetProperty("title").GetString());
        Assert.Equal(egg, idea.GetProperty("suggestedFoods")[1].GetString());
        Assert.Equal("f2", idea.GetProperty("evidenceIds")[0].GetString());
    }

    [Fact]
    public void MissingFact_IsNeverPresentedAsAdviceAndDoesNotDiscardTheReport() {
        WeeklyDiary diary = WeeklyReportValidationTests.Diary("en", "Instant noodles");
        string text = Assert.IsType<string>(WeeklyReportValidation.Render(Response, diary, WeeklyReportVersion.QualitySchema));
        using var doc = JsonDocument.Parse(text);
        Assert.Empty(doc.RootElement.GetProperty("quality").EnumerateArray());
        Assert.Contains("Protein", doc.RootElement.GetProperty("summary").GetString(), StringComparison.Ordinal);
    }
}
