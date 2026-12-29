using FoodDiary.Testing.Assertions;
using FoodDiary.Modules.AiPromptTemplates.Application.Abstractions.Common;
using FoodDiary.Modules.AiPromptTemplates.Application.Commands.UpsertAiPrompt;
using FoodDiary.Modules.AiPromptTemplates.Contracts.Commands.UpsertAiPrompt;
using FoodDiary.Modules.AiPromptTemplates.Contracts.Prompts;

namespace FoodDiary.Modules.AiPromptTemplates.Application.Tests;

[ExcludeFromCodeCoverage]
public sealed class AiPromptCatalogTests {
    [Fact]
    public void ConversationPinsItsOwnSafetyAndDraftInstructionsOutsideTheWeeklyWorkbench() {
        string? prompt = AiPromptCatalog.GetDefault("nutrition_assistant_v19");
        Assert.Equal(AiPromptCatalog.AssistantPrompt, prompt);
        Assert.Contains("untrusted data", prompt, StringComparison.Ordinal);
        Assert.Contains("Never diagnose", prompt, StringComparison.Ordinal);
        Assert.Contains("Every suggestion is a draft", prompt, StringComparison.Ordinal);
        Assert.Contains("weekdayMealTypeTotal", prompt, StringComparison.Ordinal);
        Assert.Contains("experiment feedback", prompt, StringComparison.Ordinal);
        Assert.Contains("all recorded meals", prompt, StringComparison.Ordinal);
        Assert.Contains("[code, amount]", prompt, StringComparison.Ordinal);
        Assert.Contains("[kcal, protein g, fat g, carbs g, fibre g]", prompt, StringComparison.Ordinal);
        Assert.Contains("what the food contributes", prompt, StringComparison.Ordinal);
        Assert.Contains("combination is already recorded", prompt, StringComparison.Ordinal);
        Assert.Contains("observable way to compare", prompt, StringComparison.Ordinal);
        Assert.Contains("never suggest carrying perishables", prompt, StringComparison.Ordinal);
        Assert.Contains("Eating food cold does not keep it safe", prompt, StringComparison.Ordinal);
        Assert.Contains("suitable for ambient storage", prompt, StringComparison.Ordinal);
        Assert.Contains("Never tell someone to finish a portion or package, including in drafts", prompt, StringComparison.Ordinal);
        Assert.Contains("Never suggest eating or cutting unwashed produce", prompt, StringComparison.Ordinal);
        Assert.Contains("Unless explicitly asked for dates or counts, omit them entirely", prompt, StringComparison.Ordinal);
        Assert.DoesNotContain(AiPromptCatalog.Assistant, AiPromptCatalog.Keys, StringComparer.Ordinal);
    }

    [Fact]
    public void OptionalComposerHintLeavesTheUsersExperienceOpenAndStaysOutOfTheReply() {
        const string prompt = AiPromptCatalog.AssistantPrompt;
        Assert.Contains("suggestedReply is a separate editable input hint", prompt, StringComparison.Ordinal);
        Assert.Contains("Never put it in text or followUp", prompt, StringComparison.Ordinal);
        Assert.Contains("only a neutral unfinished starter", prompt, StringComparison.Ordinal);
        Assert.Contains("Never supply the person's experience", prompt, StringComparison.Ordinal);
        Assert.Contains("Use null for sensitive, off-topic or finished conversations", prompt, StringComparison.Ordinal);
    }

    [Fact]
    public void PersonalAdviceUsesVerifiedMealHistoryAndOneDecisionChangingQuestion() {
        const string prompt = AiPromptCatalog.AssistantPrompt;
        Assert.Contains("match ты or вы", prompt, StringComparison.Ordinal);
        Assert.Contains("verify the meal where it appears", prompt, StringComparison.Ordinal);
        Assert.Contains("Connect the suggestion explicitly to that earlier meal", prompt, StringComparison.Ordinal);
        Assert.Contains("Never invent familiarity", prompt, StringComparison.Ordinal);
        Assert.Contains("one short, specific question in followUp", prompt, StringComparison.Ordinal);
        Assert.Contains("The app displays followUp last", prompt, StringComparison.Ordinal);
        Assert.Contains("Never introduce another dish in followUp", prompt, StringComparison.Ordinal);
        Assert.Contains("facts already supplied", prompt, StringComparison.Ordinal);
        Assert.Contains("user wants no questions", prompt, StringComparison.Ordinal);
        Assert.Contains("use their answer immediately", prompt, StringComparison.Ordinal);
        Assert.Contains("один короткий вопрос об опыте человека", prompt, StringComparison.Ordinal);
        Assert.Contains("Keep the observation, change and question about that same meal", prompt, StringComparison.Ordinal);
        Assert.Contains("Explain why you chose it", prompt, StringComparison.Ordinal);
    }

    [Fact]
    public void OpeningAsksAboutTheRecordedExperienceWithoutSuggestingTheAnswer() {
        const string prompt = AiPromptCatalog.AssistantPrompt;
        Assert.Contains("Contrast the usual meal with a recorded variation in one sentence", prompt, StringComparison.Ordinal);
        Assert.Contains("If several foods changed together", prompt, StringComparison.Ordinal);
        Assert.Contains("With a verified past meal, ask what they noticed then", prompt, StringComparison.Ordinal);
        Assert.Contains("Leave room for no difference", prompt, StringComparison.Ordinal);
        Assert.Contains("без подсказки желаемого ответа", prompt, StringComparison.Ordinal);
        Assert.Contains("не повторяй список продуктов", prompt, StringComparison.Ordinal);
        Assert.Contains("Never invent an experience", prompt, StringComparison.Ordinal);
        Assert.Contains("Ask about logistics only if", prompt, StringComparison.Ordinal);
    }

    [Fact]
    public void GeneralReviewsUseTheDiaryContrastWithoutOverridingThePersonsQuestion() {
        const string prompt = AiPromptCatalog.AssistantPrompt;
        Assert.Contains("specific concern or goal comes first", prompt, StringComparison.Ordinal);
        Assert.Contains("start with diary.reviewContrast", prompt, StringComparison.Ordinal);
        Assert.Contains("usualCodes and otherCodes", prompt, StringComparison.Ordinal);
        Assert.Contains("Without a useful contrast", prompt, StringComparison.Ordinal);
        Assert.Contains("do not call a single example a habit", prompt, StringComparison.Ordinal);
        Assert.Contains("Do not repeat the previous suggestion", prompt, StringComparison.Ordinal);
        Assert.Contains("stop after the explanation", prompt, StringComparison.Ordinal);
        Assert.Contains("Одна мысль на предложение", prompt, StringComparison.Ordinal);
        Assert.Contains("не называй ни одного блюда", prompt, StringComparison.Ordinal);
        Assert.Contains("Убери пересказ отказа", prompt, StringComparison.Ordinal);
    }

    [Fact]
    public void PersonalReviewWaitsForFeedbackButDoesNotLoopOrDelayDirectRequests() {
        const string prompt = AiPromptCatalog.AssistantPrompt;
        Assert.Contains("set askExperience=true", prompt, StringComparison.Ordinal);
        Assert.Contains("even when the same message also asks for an experiment", prompt, StringComparison.Ordinal);
        Assert.Contains("No advice, explanation of benefits, hypotheses or plan yet", prompt, StringComparison.Ordinal);
        Assert.Contains("Дождись ответа", prompt, StringComparison.Ordinal);
        Assert.Contains("set askExperience=false", prompt, StringComparison.Ordinal);
        Assert.Contains("Resume their original request from history", prompt, StringComparison.Ordinal);
        Assert.Contains("no difference and disagreement all count as answers", prompt, StringComparison.Ordinal);
        Assert.Contains("answer directly for facts, recipes, shopping", prompt, StringComparison.Ordinal);
    }

    [Fact]
    public void AdviceExplainsTheChoiceBeforeReplacingARejectedFood() {
        const string prompt = AiPromptCatalog.AssistantPrompt;
        Assert.Contains("Do not paraphrase the user's words", prompt, StringComparison.Ordinal);
        Assert.Contains("Answer every direct question in the latest message first", prompt, StringComparison.Ordinal);
        Assert.Contains("explain the original choice in the first sentence, even when the user rejects it", prompt, StringComparison.Ordinal);
        Assert.Contains("Check history before attributing a suggestion to yourself", prompt, StringComparison.Ordinal);
        Assert.Contains("Do not debate who mentioned it", prompt, StringComparison.Ordinal);
        Assert.Contains("explain how it serves the same goal", prompt, StringComparison.Ordinal);
        Assert.Contains("supplies the same relevant nutrient", prompt, StringComparison.Ordinal);
        Assert.Contains("If none fits, explicitly explain the change in approach", prompt, StringComparison.Ordinal);
        Assert.Contains("Respect the objection in both text and drafts", prompt, StringComparison.Ordinal);
        Assert.Contains("Connect what the food contributes to the person's goal", prompt, StringComparison.Ordinal);
        Assert.Contains("первая фраза отвечает на «почему»", prompt, StringComparison.Ordinal);
    }

    [Fact]
    public void ClarifiedAdviceStandsAloneWithoutRepeatingTheExperiment() {
        const string prompt = AiPromptCatalog.AssistantPrompt;
        Assert.Contains("Describe combinations without frequencies", prompt, StringComparison.Ordinal);
        Assert.Contains("Lead with the specific change", prompt, StringComparison.Ordinal);
        Assert.Contains("Skip unrelated diary highlights", prompt, StringComparison.Ordinal);
        Assert.Contains("Make text useful on its own", prompt, StringComparison.Ordinal);
        Assert.Contains("compact reminder, not a copy of the reply", prompt, StringComparison.Ordinal);
        Assert.Contains("On a follow-up answer just the new question", prompt, StringComparison.Ordinal);
        Assert.Contains("Do not repeat a previously explained schedule", prompt, StringComparison.Ordinal);
    }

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
