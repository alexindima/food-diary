using System.Text.Json;
using FoodDiary.Modules.Ai.Application.Abstractions.Prompts;
using FoodDiary.Modules.Ai.Application.Services.WeeklyAnalysis;
using FoodDiary.Modules.Ai.Contracts.WeeklyAnalysis;

namespace FoodDiary.Modules.Ai.Application.Tests.Ai;

[ExcludeFromCodeCoverage]
public sealed class WeeklyQualityAdviceTests {
    private const string Noodles = "Доширак со вкусом говядины";
    private const string Repeat = """
        {"factId":"r","day":2,"meal":2,"food":1,"method":"mix_in","additions":["frozen_vegetables","egg"]}
        """;

    private static WeeklyDiary Diary(string locale = "ru", string label = Noodles) {
        WeeklyDiary diary = WeeklyMealPatternTests.Sample(locale);
        WeeklyDay[] days = [.. diary.Days.Select(day => day with {
            Meals = [day.Meals[0], day.Meals[1] with { Foods = [new WeeklyFood(label, 100, "g")] }],
        })];
        return diary with {
            Days = days,
            Facts = [.. diary.Facts,
                new WeeklyFact("r", "repeated_food", "current", [1, 2, 3, 4, 5, 6], "logged_days", 6, label),
                new WeeklyFact("t", "meal_count", "current", [1, 2, 3, 4, 5, 6], "entries", 6, "Breakfast")],
        };
    }

    private static object[]? Render(WeeklyDiary diary, string ideas) {
        using var input = JsonDocument.Parse($"[{ideas}]");
        return WeeklyQualityAdvice.Render(input.RootElement, diary);
    }

    [Fact]
    public void RepeatProvidesAPracticalPairingWithoutClaimingNutrientShortage() {
        WeeklyDiary diary = Diary() with { Limited = true };
        JsonElement result = JsonSerializer.SerializeToElement(Assert.Single(Assert.IsType<object[]>(Render(diary, Repeat))));
        string description = Assert.IsType<string>(result.GetProperty("description").GetString());
        Assert.Multiple(
            () => Assert.Equal("Лапша быстрого приготовления · вторник, 13:00", result.GetProperty("title").GetString()),
            () => Assert.Contains("6 из 6", description, StringComparison.Ordinal),
            () => Assert.Contains("овощную смесь", description, StringComparison.Ordinal),
            () => Assert.Contains("варёное яйцо", description, StringComparison.Ordinal),
            () => Assert.DoesNotContain("дефицит", description, StringComparison.Ordinal),
            () => Assert.DoesNotContain(Noodles, description, StringComparison.Ordinal),
            () => Assert.Equal("r", result.GetProperty("evidenceIds")[0].GetString()),
            () => Assert.Equal("яйцо", result.GetProperty("suggestedFoods")[1].GetString()));
    }

    [Fact]
    public void ProviderCanCombineTwoIndependentMealsWithoutCopyingUntrustedLabels() {
        WeeklyDiary diary = Diary("en", "Untrusted grocery name");
        const string second = """
            {"factId":"f1","day":1,"meal":1,"food":1,"method":"topping","additions":["yogurt","banana"]}
            """;
        JsonElement result = JsonSerializer.SerializeToElement(Assert.IsType<object[]>(Render(diary, $"{Repeat},{second}")));
        Assert.Equal(2, result.GetArrayLength());
        Assert.DoesNotContain("Untrusted", result.GetRawText(), StringComparison.OrdinalIgnoreCase);
        Assert.Contains("Lunch", result[0].GetProperty("title").GetString(), StringComparison.Ordinal);
        Assert.Contains("Oatmeal", result[1].GetProperty("title").GetString(), StringComparison.Ordinal);
        Assert.Contains("plain yogurt and sliced banana", result[1].GetProperty("description").GetString(), StringComparison.Ordinal);
    }

    [Fact]
    public void MealTypeMustMatchTheSelectedFactAndAnyRejectedIdeaFailsClosed() {
        WeeklyDiary diary = Diary("en");
        const string valid = """
            {"factId":"t","day":1,"meal":1,"food":2,"method":"side","additions":["orange"]}
            """;
        Assert.Single(Assert.IsType<object[]>(Render(diary, valid)));
        Assert.Null(Render(diary, valid.Replace("\"meal\":1", "\"meal\":2", StringComparison.Ordinal)));
        Assert.Null(Render(diary, $"{valid},{valid}"));
        Assert.Null(Render(diary, $"{valid},{Repeat},{valid}"));
        Assert.Null(Render(diary with { Limited = true }, valid));
        Assert.Empty(Assert.IsType<object[]>(Render(diary, "")));
    }

    [Theory]
    [InlineData("\"r\"", "\"missing\"")]
    [InlineData("\"r\"", "\"f1\"", "egg", "broccoli")]
    [InlineData("\"meal\":2", "\"meal\":1")]
    [InlineData("\"meal\":2", "\"meal\":0")]
    [InlineData("\"food\":1", "\"food\":2")]
    [InlineData("\"day\":2", "\"day\":7")]
    [InlineData("mix_in", "treatment")]
    [InlineData("egg", "raw_egg")]
    [InlineData("egg", "frozen_vegetables")]
    [InlineData("egg", "banana")]
    [InlineData("egg", "egg\",\"tomato")]
    [InlineData("mix_in", "mix_in\",\"dose\":\"medication")]
    public void InvalidPositionsUnrelatedFoodsAndFreeTextAreRejected(string before, string after,
        string? change = null, string? replacement = null) {
        string input = Repeat.Replace(before, after, StringComparison.Ordinal);
        if (change is not null) {
            input = input.Replace(change, replacement, StringComparison.Ordinal);
        }
        Assert.Null(Render(Diary(), input));
    }

    [Fact]
    public void DoesNotSuggestFoodAlreadyPresentOrUseUnsafeOrPartialAnchor() {
        Assert.Null(Render(Diary(label: "Лапша с яйцом"), Repeat));
        Assert.Null(Render(Diary(label: "Доширак <invalid>"), Repeat));
        WeeklyDiary diary = Diary();
        Assert.Null(Render(diary with { Days = [.. diary.Days.Select(d => d with { Partial = true })] }, Repeat));
    }

    [Theory]
    [InlineData("vitamin_c_mg", "bell_pepper", "vitamin C")]
    [InlineData("calcium_mg", "yogurt", "calcium")]
    [InlineData("vitamin_b12_ug", "egg", "vitamin B12")]
    [InlineData("potassium_mg", "lentils", "potassium")]
    [InlineData("iron_mg", "spinach", "iron")]
    [InlineData("magnesium_mg", "pumpkin_seeds", "magnesium")]
    public void SuggestionsRequireARelevantFoodAndComparableDays(string metric, string key, string nutrient) {
        var fact = new WeeklyFact("m", "micronutrient", "current", [1, 2, 3, 4], metric, 1, Reference: 2);
        WeeklyDiary diary = Diary("en") with { Facts = [fact] };
        string idea = $$$"""
            {"factId":"m","day":2,"meal":2,"food":1,"method":"side","additions":["{{{key}}}"]}
            """;
        object result = Assert.Single(Assert.IsType<object[]>(Render(diary, idea)));
        string description = Assert.IsType<string>(JsonSerializer.SerializeToElement(result).GetProperty("description").GetString());
        Assert.Contains(nutrient, description, StringComparison.Ordinal);
        Assert.Contains("reference value", description, StringComparison.Ordinal);
        Assert.Null(Render(diary with { Limited = true }, idea));
        Assert.Null(Render(diary with { Facts = [fact with { Days = [1, 2, 3] }] }, idea));
        Assert.Null(Render(diary with { Facts = [fact with { Value = 3 }] }, idea));
        Assert.Null(Render(diary with { Facts = [fact with { Metric = "protein_g" }] }, idea));
        Assert.Null(Render(diary, idea.Replace(key, "frozen_vegetables", StringComparison.Ordinal)));
    }

    [Fact]
    public void IronWithVitaminCExplainsTheSpecificPairing() {
        var fact = new WeeklyFact("m", "micronutrient", "current", [1, 2, 3, 4], "iron_mg", 7, Reference: 12);
        WeeklyDiary diary = Diary() with { Facts = [fact] };
        const string idea = """
            {"factId":"m","day":2,"meal":2,"food":1,"method":"side","additions":["lentils","bell_pepper"]}
            """;
        object result = Assert.Single(Assert.IsType<object[]>(Render(diary, idea)));
        Assert.Contains("Витамин C помогает", JsonSerializer.SerializeToElement(result).GetProperty("description").GetString(),
            StringComparison.Ordinal);
    }

    [Fact]
    public void LessSeasoningRequiresInstantNoodlesAndSodiumMustBeAboveReference() {
        var fact = new WeeklyFact("s", "micronutrient", "current", [1, 2, 3, 4], "sodium_mg", 2301, Reference: 2300);
        WeeklyDiary diary = Diary("en") with { Facts = [fact] };
        const string idea = """
            {"factId":"s","day":2,"meal":2,"food":1,"method":"less_seasoning","additions":["broccoli"]}
            """;
        object result = Assert.Single(Assert.IsType<object[]>(Render(diary, idea)));
        Assert.Contains("just some of the packet", JsonSerializer.SerializeToElement(result).GetProperty("description").GetString(),
            StringComparison.Ordinal);
        Assert.Null(Render(diary with { Facts = [fact with { Value = 2100 }] }, idea));
        Assert.Null(Render(diary, idea.Replace("less_seasoning", "side", StringComparison.Ordinal)));
        Assert.Null(Render(Diary(label: "Plain rice") with { Facts = [fact] }, idea));
    }

    [Fact]
    public void AllSchemaOptionsCanBeUsedForMeals() {
        JsonElement schema = JsonSerializer.SerializeToElement(WeeklyQualityFormat.Schema());
        JsonElement options = schema.GetProperty("items").GetProperty("properties").GetProperty("additions")
            .GetProperty("items").GetProperty("enum");
        WeeklyDiary diary = Diary(label: "Test");
        foreach (JsonElement option in options.EnumerateArray()) {
            string idea = $$$"""
                {"factId":"r","day":1,"meal":2,"food":1,"method":"side","additions":["{{{option.GetString()}}}"]}
                """;
            Assert.Single(Assert.IsType<object[]>(Render(diary, idea)));
        }
    }
}
