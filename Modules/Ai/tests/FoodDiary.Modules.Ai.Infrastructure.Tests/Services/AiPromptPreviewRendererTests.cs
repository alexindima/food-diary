using System.Text.Json;
using FoodDiary.Modules.Ai.Contracts.Models;
using FoodDiary.Modules.Ai.Infrastructure.Providers.Services.OpenAi;

namespace FoodDiary.Modules.Ai.Infrastructure.Tests.Services;

[ExcludeFromCodeCoverage]
public sealed class AiPromptPreviewRendererTests {
    [Theory]
    [InlineData("ru")]
    [InlineData("en")]
    public void WeeklyPreview_UsesSyntheticDataAndClosedSchema(string locale) {
        var renderer = new AiPromptPreviewRenderer();
        const string key = "weekly_nutrition_analysis";
        using var format = JsonDocument.Parse(renderer.GetResponseFormatJson(key));
        Assert.True(format.RootElement["strict"].GetBoolean());
        JsonElement schema = format.RootElement["schema"];
        Assert.False(schema["additionalProperties"].GetBoolean());
        Assert.Equal(7, schema["required"].GetArrayLength());
        Assert.Contains(schema["required"].EnumerateArray(), item => item.ValueEquals("quality"));
        Assert.Equal(2, schema["properties"]["quality"]["maxItems"].GetInt32());
        Assert.False(schema["properties"]["quality"]["items"]["additionalProperties"].GetBoolean());
        Assert.True(schema["properties"].TryGetProperty("summaryFactId", out _));
        Assert.False(schema["properties"]["recommendations"]["items"]["additionalProperties"].GetBoolean());
        string preview = renderer.Render(new AiPromptDraft(key, locale, "Review", "private", Guid.NewGuid(), Items: null));
        Assert.StartsWith("Review", preview, StringComparison.Ordinal);
        Assert.DoesNotContain("private", preview, StringComparison.Ordinal);
        using var sample = JsonDocument.Parse(preview.Split("Review", StringSplitOptions.None)[1]);
        Assert.Equal(locale, sample.RootElement["locale"].GetString());
        Assert.Contains("Кефир", preview, StringComparison.Ordinal);
    }

    [Fact]
    public void ProductLabelPreview_UsesSeparateSchemaAndResolvesDraftWithoutImageBytes() {
        var renderer = new AiPromptPreviewRenderer();
        using var format = JsonDocument.Parse(renderer.GetResponseFormatJson("product-label"));
        Assert.Equal("product_label", format.RootElement.GetProperty("name").GetString());
        Assert.True(format.RootElement.GetProperty("strict").GetBoolean());
        JsonElement schema = format.RootElement.GetProperty("schema");
        Assert.False(schema.GetProperty("additionalProperties").GetBoolean());
        Assert.Equal("null", schema["properties"]["fiber"]["type"][1].GetString());
        string result = renderer.Render(new AiPromptDraft("product-label", "ru", "Read {{descriptionHint}}. {{languageHint}}", "back label", Guid.NewGuid(), Items: null));
        Assert.Contains("back label", result, StringComparison.Ordinal);
        Assert.Contains("language ru", result, StringComparison.Ordinal);
        Assert.DoesNotContain("{{", result, StringComparison.Ordinal);
        Assert.DoesNotContain("image-placeholder", result, StringComparison.Ordinal);
    }

    [Fact]
    public void ResponseFormat_UnknownScenario_Throws() =>
        Assert.Throws<ArgumentOutOfRangeException>(() => new AiPromptPreviewRenderer().GetResponseFormatJson("unknown"));

    [Theory]
    [InlineData("vision", "food_vision", "centerX")]
    [InlineData("text-parse", "food_vision", "nameLocal")]
    [InlineData("nutrition", "food_nutrition", "calories")]
    public void ResponseFormat_ExposesStrictProductionSchema(string key, string name, string field) {
        using var format = JsonDocument.Parse(new AiPromptPreviewRenderer().GetResponseFormatJson(key));
        Assert.Equal(name, format.RootElement.GetProperty("name").GetString());
        Assert.True(format.RootElement.GetProperty("strict").GetBoolean());
        JsonElement item = format.RootElement["schema"]["properties"]["items"]["items"];
        Assert.False(item.GetProperty("additionalProperties").GetBoolean());
        Assert.Contains(item.GetProperty("required").EnumerateArray(), value => string.Equals(value.GetString(), field, StringComparison.Ordinal));
    }

    [Fact]
    public void RecognitionPreview_UsesBoundedQuestionsInTheRequestedLanguageWithoutChangingLabelScanning() {
        var renderer = new AiPromptPreviewRenderer();
        foreach (string key in new[] { "vision", "text-parse" }) {
            using var format = JsonDocument.Parse(renderer.GetResponseFormatJson(key));
            JsonElement schema = format.RootElement["schema"];
            Assert.Contains(schema["required"].EnumerateArray(), name => name.ValueEquals("clarifications"));
            JsonElement questions = schema["properties"]["clarifications"];
            Assert.Equal(2, questions["maxItems"].GetInt32());
            JsonElement options = questions["items"]["properties"]["options"];
            Assert.Equal(3, options["maxItems"].GetInt32());
            Assert.Contains(options["items"]["required"].EnumerateArray(), name => name.ValueEquals("calories"));
            Assert.Contains(options["items"]["properties"]["action"]["enum"].EnumerateArray(), action => action.ValueEquals("replace"));
            Assert.Contains(options["items"]["properties"]["action"]["enum"].EnumerateArray(), action => action.ValueEquals("add"));
            string prompt = renderer.Render(new AiPromptDraft(key, "ru", "Recognize food.", "sample", Guid.NewGuid(), Items: null));
            Assert.Contains("option nameLocal in language 'ru'", prompt, StringComparison.Ordinal);
            Assert.Contains("clarifications: []", prompt, StringComparison.Ordinal);
        }
        Assert.DoesNotContain("clarifications", renderer.GetResponseFormatJson("product-label"), StringComparison.Ordinal);
    }

    [Fact]
    public void TextPreview_ResolvesSampleLanguageAndProductionSuffix() {
        var renderer = new AiPromptPreviewRenderer();
        string result = renderer.Render(new AiPromptDraft("text-parse", "ru", "Parse {{userText}}. {{languageHint}}", "apple", ImageAssetId: null, Items: null));
        Assert.Multiple(() => Assert.Contains("Parse apple", result, StringComparison.Ordinal),
            () => Assert.Contains("language 'ru'", result, StringComparison.Ordinal),
            () => Assert.Contains("because no image was provided", result, StringComparison.Ordinal),
            () => Assert.DoesNotContain("{{", result, StringComparison.Ordinal));
    }

    [Fact]
    public void VisionPreview_IncludesAutomaticHintAndLocationRulesButNoImageContent() {
        string result = new AiPromptPreviewRenderer().Render(new AiPromptDraft("vision", "en", "Find food", "large plate", Guid.NewGuid(), Items: null));
        Assert.Multiple(() => Assert.Contains("User hint: large plate", result, StringComparison.Ordinal),
            () => Assert.Contains("centerX", result, StringComparison.Ordinal),
            () => Assert.DoesNotContain("image-placeholder", result, StringComparison.Ordinal));
    }

    [Theory]
    [InlineData("Estimate nutrients")]
    [InlineData("Estimate nutrients: {{itemsJson}}")]
    public void NutritionPreview_ContainsFoodAmountsWithOrWithoutVariable(string template) {
        FoodVisionItemModel[] items = [new("apple", NameLocal: null, Amount: 100, "g", Confidence: 1)];
        string result = new AiPromptPreviewRenderer().Render(new AiPromptDraft("nutrition", "en", template, Text: null, ImageAssetId: null, items));
        Assert.Multiple(() => Assert.Contains("apple", result, StringComparison.Ordinal),
            () => Assert.Contains("100", result, StringComparison.Ordinal),
            () => Assert.DoesNotContain("{{", result, StringComparison.Ordinal));
    }
}
