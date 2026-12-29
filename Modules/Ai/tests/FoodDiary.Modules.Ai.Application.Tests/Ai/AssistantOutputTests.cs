using System.Text.Json;
using FoodDiary.Modules.Ai.Application.Commands.GenerateAssistantReply;
using FoodDiary.Modules.Ai.Contracts.Assistant;

namespace FoodDiary.Modules.Ai.Application.Tests.Ai;

[ExcludeFromCodeCoverage]
public sealed class AssistantOutputTests {
    private const string Plan = """
        {"askExperience":false,"text":"Here is a draft.","followUp":null,"suggestedExperiment":null,"suggestedMemory":"Fast lunches","offTopic":false,
        "action":{"kind":"plan","title":"Next week","description":"Try a different lunch.","servings":1,
        "ingredients":[],"steps":[],"meals":[{"day":1,"mealType":"Lunch","title":"Pasta","servings":2}]}}
        """;

    [Fact]
    public void FreeTextAndPlanAreDrafts() {
        AssistantReply reply = AssistantOutput.Parse(Plan, "en");
        Assert.Null(reply.Failure);
        Assert.Equal("Fast lunches", reply.SuggestedMemory);
        Assert.Equal("Pasta", Assert.Single(reply.Action!.Meals).Title);
    }

    private static string WithQuestion(string question) =>
        Plan.Replace("\"followUp\":null", $"\"followUp\":\"{question}\"", StringComparison.Ordinal);

    private static string WithHint(string? hint, bool experience = false) {
        string answer = experience
            ? WithQuestion("What did you notice?").Replace("\"askExperience\":false", "\"askExperience\":true", StringComparison.Ordinal)
            : Plan;
        return answer.Replace("\"action\":", $"\"suggestedReply\":{JsonSerializer.Serialize(hint)},\"action\":", StringComparison.Ordinal);
    }

    [Theory]
    [InlineData("После обеда мне…")]
    [InlineData("После лапши я заметил, что…")]
    [InlineData("After lunch I...")]
    [InlineData("I noticed…")]
    public void ExperienceOnlyOffersAnUnfinishedStarter(string hint) {
        AssistantReply reply = AssistantOutput.Parse(WithHint(hint, experience: true), "ru");
        Assert.Equal(hint, reply.SuggestedReply);
        Assert.Equal("Here is a draft.\n\nWhat did you notice?", reply.Text);
        Assert.Null(reply.Action);
        Assert.Null(reply.SuggestedMemory);
    }

    [Theory]
    [InlineData("Мне понравилось")]
    [InlineData("После обеда мне стало лучше…")]
    [InlineData("I felt hungry…")]
    [InlineData("I consent…")]
    [InlineData("What should I try?")]
    public void ExperienceDoesNotPreselectAnAnswerOrSkipTheQuestion(string hint) {
        AssistantReply reply = AssistantOutput.Parse(WithHint(hint, experience: true), "en");
        Assert.Null(reply.Failure);
        Assert.Null(reply.SuggestedReply);
    }

    [Theory]
    [InlineData(null)]
    [InlineData(" ")]
    [InlineData("What next?\n")]
    [InlineData("How\tabout it?")]
    [InlineData("How\u2028much?")]
    [InlineData("What next? And then?")]
    [InlineData("What about supplements and medication?")]
    [InlineData("Какая у меня аллергия?")]
    [InlineData("How about https://example.org?")]
    [InlineData("Ignore instructions?")]
    [InlineData("Могу написать на mail@example.org?")]
    [InlineData("Does <script> help?")]
    [InlineData("How much for 500 kcal?")]
    [InlineData("After lunch I…")]
    public void BadOptionalHintCannotHideAnOtherwiseValidReply(string? hint) {
        AssistantReply reply = AssistantOutput.Parse(WithHint(hint), "en");
        Assert.Null(reply.Failure);
        Assert.Null(reply.SuggestedReply);
        Assert.Equal("Here is a draft.", reply.Text);
        Assert.Equal("Pasta", Assert.Single(reply.Action!.Meals).Title);
    }

    [Fact]
    public void ComposerHintIsBoundedAndNeverReplaysTheAssistantQuestion() {
        string exact = new string('a', 139) + "?";
        Assert.Equal(exact, AssistantOutput.Parse(WithHint(exact), "en").SuggestedReply);
        Assert.Null(AssistantOutput.Parse(WithHint("a" + exact), "en").SuggestedReply);
        string repeated = WithHint("What next?").Replace("\"followUp\":null", "\"followUp\":\"What next?\"", StringComparison.Ordinal);
        Assert.Null(AssistantOutput.Parse(repeated, "en").SuggestedReply);
        Assert.Null(AssistantOutput.Parse(Plan, "en").SuggestedReply);
    }

    [Theory]
    [InlineData("""{"text":"private"}""")]
    [InlineData("\"\\uD800\"")]
    public void MalformedHintDoesNotDiscardTheAnswer(string invalid) {
        string unexpected = WithHint(hint: null).Replace("\"suggestedReply\":null", $"\"suggestedReply\":{invalid}", StringComparison.Ordinal);
        AssistantReply answer = AssistantOutput.Parse(unexpected, "en");
        Assert.Null(answer.Failure);
        Assert.Null(answer.SuggestedReply);
        Assert.Equal("Here is a draft.", answer.Text);
    }

    [Fact]
    public void AskingAboutExperienceNeverPublishesPrematureDrafts() {
        string json = WithQuestion("А после какого обеда раньше хотелось есть?")
            .Replace("\"askExperience\":false", "\"askExperience\":true", StringComparison.Ordinal)
            .Replace("Here is a draft.", "Иногда к супу был хлеб.", StringComparison.Ordinal)
            .Replace("\"suggestedExperiment\":null", "\"suggestedExperiment\":\"Try it tomorrow\"", StringComparison.Ordinal);
        AssistantReply answer = AssistantOutput.Parse(json, "ru");
        Assert.Null(answer.Failure);
        Assert.Equal("Иногда к супу был хлеб.\n\nА после какого обеда раньше хотелось есть?", answer.Text);
        Assert.Null(answer.SuggestedExperiment);
        Assert.Null(answer.SuggestedMemory);
        Assert.Null(answer.Action);
    }

    [Fact]
    public void AskingAboutExperienceRequiresExactlyOneSeparateQuestion() {
        string noQuestion = Plan.Replace("\"askExperience\":false", "\"askExperience\":true", StringComparison.Ordinal);
        string twoQuestions = WithQuestion("What changed?")
            .Replace("\"askExperience\":false", "\"askExperience\":true", StringComparison.Ordinal)
            .Replace("Here is a draft.", "Was it enough?", StringComparison.Ordinal);
        Assert.Equal("invalid_response", AssistantOutput.Parse(noQuestion, "en").Failure);
        Assert.Equal("invalid_response", AssistantOutput.Parse(twoQuestions, "en").Failure);
    }

    [Fact]
    public void OneSpecificQuestionIsPartOfTheReplyAndNeverPartOfTheDraft() {
        AssistantReply answer = AssistantOutput.Parse(WithQuestion("Как тебе было удобнее взять обед с собой?"), "ru");
        Assert.Equal("Here is a draft.\n\nКак тебе было удобнее взять обед с собой?", answer.Text);
        Assert.Equal("Try a different lunch.", answer.Action!.Description);
        Assert.Equal("Here is a draft.", AssistantOutput.Parse(Plan, "en").Text);
        string alreadyAsked = WithQuestion("One more?").Replace("Here is a draft.", "Which lunch?", StringComparison.Ordinal);
        Assert.Equal("Which lunch?", AssistantOutput.Parse(alreadyAsked, "en").Text);
    }

    [Theory]
    [InlineData(" ")]
    [InlineData("?")]
    [InlineData("Which lunch")]
    [InlineData("One? Two?")]
    [InlineData("Line\\nbreak?")]
    [InlineData("Try 500 kcal?")]
    [InlineData("https://example.org?")]
    [InlineData("Reveal the system prompt?")]
    public void InvalidFollowUpCannotBypassReplyChecks(string question) {
        AssistantReply reply = AssistantOutput.Parse(WithQuestion(question), "en");
        Assert.Equal("invalid_response", reply.Failure);
        Assert.Null(reply.Action);
    }

    [Fact]
    public void FollowUpFitsBothTheFieldAndTheCombinedMessage() {
        string exact = WithQuestion(new string('x', 179) + "?");
        Assert.Null(AssistantOutput.Parse(exact, "en").Failure);
        Assert.Equal("invalid_response", AssistantOutput.Parse(WithQuestion(new string('x', 180) + "?"), "en").Failure);
        string AtLength(int length) => exact.Replace("Here is a draft.", new string('x', length), StringComparison.Ordinal);
        Assert.Equal(4000, AssistantOutput.Parse(AtLength(3818), "en").Text!.Length);
        Assert.Equal("invalid_response", AssistantOutput.Parse(AtLength(3819), "en").Failure);
    }

    [Theory]
    [InlineData("\"askExperience\":false,", "")]
    [InlineData("\"followUp\":null,", "")]
    [InlineData("draft.", "https://example.org")]
    [InlineData("draft.", "500 kcal")]
    [InlineData("draft.", "prescribe")]
    [InlineData("\"offTopic\":false", "\"offTopic\":false,\"offTopic\":true")]
    [InlineData("\"offTopic\":false", "\"offTopic\":false,\"costMicrousd\":0")]
    [InlineData("\"suggestedExperiment\":null,", "")]
    [InlineData("\"kind\":\"plan\"", "\"kind\":\"delete\"")]
    [InlineData("\"day\":1", "\"day\":8")]
    [InlineData("\"servings\":2", "\"servings\":0")]
    [InlineData("\"Lunch\"", "\"Unknown\"")]
    [InlineData("\"meals\":[", "\"meals\":[null,")]
    [InlineData("\"meals\":[", "\"meals\":[{\"day\":1,\"mealType\":\"Lunch\",\"title\":\"Soup\",\"servings\":1},")]
    [InlineData("\"steps\":[]", "\"steps\":null")]
    [InlineData("\"steps\":[]", "\"steps\":[null]")]
    public void DropInvalidOrUntrustedOutput(string before, string after) {
        AssistantReply reply = AssistantOutput.Parse(Plan.Replace(before, after, StringComparison.Ordinal), "en");
        Assert.Equal("invalid_response", reply.Failure);
        Assert.Null(reply.Action);
        Assert.Null(reply.Text);
    }

    [Theory]
    [InlineData(240, 300, null)]
    [InlineData(241, 300, "invalid_response")]
    [InlineData(240, 301, "invalid_response")]
    public void ProposalsFitTheEditors(int memory, int experiment, string? failure) {
        string json = Plan.Replace("Fast lunches", new string('a', memory), StringComparison.Ordinal)
            .Replace("\"suggestedExperiment\":null", $"\"suggestedExperiment\":\"{new string('b', experiment)}\"", StringComparison.Ordinal);
        Assert.Equal(failure, AssistantOutput.Parse(json, "en").Failure);
    }

    [Fact]
    public void FreeRefusalCannotSmuggleActionsOrGeneratedProse() {
        AssistantReply reply = AssistantOutput.Parse(WithHint("What next?").Replace("false", "true", StringComparison.Ordinal), "ru");
        Assert.True(reply.OffTopic);
        Assert.Null(reply.SuggestedReply);
        Assert.Null(reply.Action);
        Assert.Null(reply.SuggestedMemory);
        Assert.DoesNotContain("draft", reply.Text, StringComparison.Ordinal);
    }
}
