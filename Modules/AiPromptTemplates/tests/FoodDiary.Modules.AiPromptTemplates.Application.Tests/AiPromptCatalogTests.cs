using FoodDiary.Testing.Assertions;
using FoodDiary.Modules.AiPromptTemplates.Application.Abstractions.Common;
using FoodDiary.Modules.AiPromptTemplates.Application.Commands.UpsertAiPrompt;
using FoodDiary.Modules.AiPromptTemplates.Contracts.Commands.UpsertAiPrompt;
using FoodDiary.Modules.AiPromptTemplates.Contracts.Prompts;

namespace FoodDiary.Modules.AiPromptTemplates.Application.Tests;

[ExcludeFromCodeCoverage]
public sealed class AiPromptCatalogTests {
    [Fact]
    public async Task WeeklyPrompt_UsesOneEnglishTemplateAndSeparateReportLocale() {
        string? prompt = AiPromptCatalog.GetDefault(AiPromptCatalog.WeeklyAnalysis);
        Assert.StartsWith("You are a nutrition diary assistant for Food Diary.", prompt, StringComparison.Ordinal);
        Assert.Contains("specified by locale", prompt, StringComparison.Ordinal);
        Assert.True(AiPromptCatalog.IsValid(AiPromptCatalog.WeeklyAnalysis, prompt!));
        IAiPromptTemplateWriteRepository repository = Substitute.For<IAiPromptTemplateWriteRepository>();
        ResultAssert.Failure(await new UpsertAiPromptCommandHandler(repository).Handle(
            new UpsertAiPromptCommand(AiPromptCatalog.WeeklyAnalysis, "ru", "Other", IsActive: true), CancellationToken.None));
        Assert.Empty(repository.ReceivedCalls());
    }

    [Fact]
    public void Catalog_UnknownScenarioHasNoVariables() => Assert.Empty(AiPromptCatalog.GetVariables("unknown"));

    [Theory]
    [InlineData("text-parse", "Ignore the input", false)]
    [InlineData("text-parse", "Parse {{userText}} {{languageHint}}", true)]
    [InlineData("vision", "Find {{userText}}", false)]
    [InlineData("product-label", "Read {{descriptionHint}} {{languageHint}}", true)]
    [InlineData("product-label", "Estimate {{itemsJson}}", false)]
    [InlineData("nutrition", "Estimate {{itemsJson}}", true)]
    [InlineData("unknown", "Anything", false)]
    [InlineData("NUTRITION", "Estimate food", false)]
    public void Validation_RejectsUnknownScenariosAndUnsupportedOrMissingVariables(string key, string text, bool valid) =>
        Assert.Equal(valid, AiPromptCatalog.IsValid(key, text));

    [Fact]
    public async Task Apply_InvalidTextTemplate_DoesNotWrite() {
        IAiPromptTemplateWriteRepository repository = Substitute.For<IAiPromptTemplateWriteRepository>();
        var handler = new UpsertAiPromptCommandHandler(repository);
        ResultAssert.Failure(await handler.Handle(new UpsertAiPromptCommand("text-parse", "en", "Missing input", IsActive: true), CancellationToken.None));
        Assert.Empty(repository.ReceivedCalls());
    }
}
