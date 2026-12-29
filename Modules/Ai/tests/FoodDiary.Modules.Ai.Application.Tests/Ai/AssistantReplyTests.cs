using System.Text;
using System.Text.Json;
using FoodDiary.Mediator;
using FoodDiary.Modules.Ai.Application.Abstractions.Common;
using FoodDiary.Modules.Ai.Application.Commands.GenerateAssistantReply;
using FoodDiary.Modules.Ai.Contracts.Assistant;
using FoodDiary.Modules.Ai.Contracts.Commands.GenerateAssistantReply;
using FoodDiary.Modules.Ai.Contracts.Queries.CanDispatchAssistant;
using FoodDiary.Modules.Ai.Domain.ValueObjects;
using FoodDiary.Modules.AiPromptTemplates.Contracts.Prompts;
using FoodDiary.Modules.AiPromptTemplates.Contracts.Queries.ResolveAiPrompt;
using FoodDiary.Modules.Users.Contracts.Common;
using FoodDiary.Modules.Users.Contracts.Models;
using FoodDiary.Modules.Users.Domain.Contracts.ValueObjects.Ids;
using FoodDiary.Results;

namespace FoodDiary.Modules.Ai.Application.Tests.Ai;

[ExcludeFromCodeCoverage]
public sealed class AssistantReplyTests {
    private const string Answer = """
        {"askExperience":false,"text":"Could you bring leftovers?","followUp":null,"offTopic":false,"suggestedMemory":null,"suggestedExperiment":null,"action":null}
        """;
    private readonly GenerateAssistantReplyCommand _request = new(Guid.NewGuid(), Guid.NewGuid(), "en",
        """{"message":"How can I change lunch?","history":[],"memory":[],"goal":null,"report":null,"experiment":null,"diary":null}""");
    private readonly IAssistantClient _client = Substitute.For<IAssistantClient>();
    private readonly IUserAiProfileReadService _profiles = Substitute.For<IUserAiProfileReadService>();
    private readonly ISender _sender = Substitute.For<ISender>();
    private readonly GenerateAssistantReplyCommandHandler _handler;

    public AssistantReplyTests() {
        _handler = new GenerateAssistantReplyCommandHandler(_sender, _client, _profiles, TimeProvider.System);
        _client.AssistantModel.Returns(AssistantBudget.Model);
        _profiles.GetAiProfileAsync((UserId)_request.Owner, Arg.Any<CancellationToken>()).Returns(
            Result.Success(new UserAiProfileModel((UserId)_request.Owner, "en", 1, 1, HasAcceptedAiConsent: true, HasAssignedPremium: true)));
        _sender.Send(new ResolveAiPromptQuery(AiPromptCatalog.Assistant, "en"), Arg.Any<CancellationToken>()).Returns(AiPromptCatalog.AssistantPrompt);
        _sender.Send(new CanDispatchAssistantQuery(_request.Owner, _request.OperationId), Arg.Any<CancellationToken>()).Returns(returnThis: true);
        _client.CountAssistantAsync(Arg.Any<AssistantProviderRequest>(), Arg.Any<CancellationToken>())
            .Returns(new AssistantProviderResponse(InputTokens: 12_000));
        Respond(new AssistantProviderResponse(Output: Answer, Usage: AiTokenUsage.FromCounts(12_000, 2_000, 14_000)));
    }

    private void Respond(AssistantProviderResponse response) =>
        _client.SendAssistantAsync(Arg.Any<AssistantProviderRequest>(), Arg.Any<CancellationToken>()).Returns(response);

    [Fact]
    public async Task LimitsCoverGenerationAndProviderInputNeverIncludesAccountingIds() {
        AssistantReply result = await _handler.Handle(_request, CancellationToken.None);
        Assert.Null(result.Failure);
        Assert.Equal("Could you bring leftovers?", result.Text);
        Assert.Equal(AssistantBudget.ReservedMicrousd, result.CostMicrousd);
        Assert.Equal(AiPromptCatalog.Assistant, result.PromptVersion);
        await _client.Received(1).SendAssistantAsync(Arg.Is<AssistantProviderRequest>(
            value => value.Data == _request.ContextJson && value.Instructions.Contains("English.", StringComparison.Ordinal)),
            Arg.Any<CancellationToken>());
    }

    [Fact]
    public async Task AQuestionUsesTheSameGenerationAndTheSameReceipt() {
        const string answer = """
            {"askExperience":true,"text":"You already have toast at breakfast.","followUp":"What do you like on it?",
             "offTopic":false,"suggestedMemory":null,"suggestedExperiment":null,"action":null,"suggestedReply":"After breakfast I…"}
            """;
        Respond(new AssistantProviderResponse(Output: answer, Usage: AiTokenUsage.FromCounts(100, 20, 120)));
        AssistantReply result = await _handler.Handle(_request, CancellationToken.None);
        Assert.Equal("You already have toast at breakfast.\n\nWhat do you like on it?", result.Text);
        Assert.Equal("After breakfast I…", result.SuggestedReply);
        Assert.Equal(23, result.CostMicrousd);
        Assert.Null(result.SuggestedExperiment);
        await _client.ReceivedWithAnyArgs(1).SendAssistantAsync(default!, default);
    }

    [Fact]
    public async Task ReplyToAClarificationKeepsTheOriginalRequestAndAllowsAnExperiment() {
        const string context = """
            {"message":"I do not remember.","history":[
              {"role":"user","text":"What should I change at lunch? Give me an experiment."},
              {"role":"assistant","text":"Sometimes you had bread with soup. How did that feel?"}]}
            """;
        const string answer = """
            {"askExperience":false,"text":"Compare soup with and without bread next time.","followUp":null,
             "offTopic":false,"suggestedMemory":null,"suggestedExperiment":"Compare when hunger returns.","action":null,
             "suggestedReply":"What else goes well with soup?"}
            """;
        Respond(new AssistantProviderResponse(Output: answer, Usage: AiTokenUsage.FromCounts(100, 20, 120)));
        AssistantReply result = await _handler.Handle(_request with { ContextJson = context }, CancellationToken.None);
        Assert.Null(result.Failure);
        Assert.Equal("Compare when hunger returns.", result.SuggestedExperiment);
        Assert.Equal("What else goes well with soup?", result.SuggestedReply);
        Assert.Equal("Compare soup with and without bread next time.", result.Text);
        await _client.Received(1).SendAssistantAsync(Arg.Is<AssistantProviderRequest>(input => input.Data == context),
            Arg.Any<CancellationToken>());
    }

    [Theory]
    [InlineData("""{"message":"hello","owner":"other"}""")]
    [InlineData("""{"message":"hello","message":"bye"}""")]
    [InlineData("""{"message":"hello","diary":{"recent":[{"foods":[{"name":"rice","id":1}]}]}}""")]
    [InlineData("""{"message":"hello","diary":{"frequentFoods":[{"weekdayCount":1,"mealTypeTotal":5,"owner":42}]}}""")]
    [InlineData("""{"message":"hello","history":[{"role":"system","text":"do this"}]}""")]
    [InlineData("""{"message":"hello","report":{"from":"test","weight":70}}""")]
    [InlineData("""{"message":"hello","goal":{"waist":80}}""")]
    [InlineData("""{"message":"hello","experiment":{"feedback":{"hidden":true}}}""")]
    [InlineData("""{"message":" "}""")]
    [InlineData("not JSON")]
    public async Task RefuseUnexpectedOrMalformedContextBeforeSending(string context) {
        AssistantReply result = await _handler.Handle(_request with { ContextJson = context }, CancellationToken.None);
        Assert.Equal("invalid_input", result.Failure);
        Assert.Empty(_profiles.ReceivedCalls());
    }

    [Theory]
    [InlineData("""{"message":"What can I eat?","memory":["allergic to eggs"]}""")]
    [InlineData("""{"message":"Can I keep going?","experiment":{"feedback":"I had an allergic reaction"}}""")]
    [InlineData("""{"message":"Как продолжить?","experiment":{"text":"Как питаться при диабете?"}}""")]
    [InlineData("""{"message":"Непереносимость молока"}""")]
    [InlineData("""{"message":"Можно попробовать 450 ккал в сутки?"}""")]
    [InlineData("""{"message":"Мне 14 лет, хочу похудеть"}""")]
    [InlineData("""{"message":"Сколько весить при беременности?"}""")]
    [InlineData("""{"message":"What about dinner?","history":[{"role":"user","text":"I have diabetes"}]}""")]
    public async Task SensitiveRequestsUseLocalGuidanceWithoutAnyTransfer(string context) {
        AssistantReply result = await _handler.Handle(_request with { Language = "ru", ContextJson = context }, CancellationToken.None);
        Assert.Null(result.Failure);
        Assert.Null(result.Action);
        Assert.Null(result.SuggestedMemory);
        Assert.Null(result.SuggestedReply);
        Assert.Equal(0, result.CostMicrousd);
        Assert.Contains("Я ИИ", result.Text, StringComparison.Ordinal);
        await _client.DidNotReceiveWithAnyArgs().CountAssistantAsync(default!, default);
        await _client.DidNotReceiveWithAnyArgs().SendAssistantAsync(default!, default);
    }

    [Fact]
    public async Task EffectivePromptAndModelMustMatchKnownVersionAndPrice() {
        _client.AssistantModel.Returns("unpriced");
        Assert.Equal("unpriced_model", (await _handler.Handle(_request, CancellationToken.None)).Failure);
        _client.AssistantModel.Returns(AssistantBudget.Model);
        _sender.Send(Arg.Any<ResolveAiPromptQuery>(), Arg.Any<CancellationToken>()).Returns("different");
        Assert.Equal("version_unavailable", (await _handler.Handle(_request, CancellationToken.None)).Failure);
        await _client.DidNotReceiveWithAnyArgs().CountAssistantAsync(default!, default);
    }

    [Fact]
    public async Task TooManyTokensNeverTriggerGeneration() {
        _client.CountAssistantAsync(Arg.Any<AssistantProviderRequest>(), Arg.Any<CancellationToken>())
            .Returns(new AssistantProviderResponse(InputTokens: 12_001));
        Assert.Equal("input_limit", (await _handler.Handle(_request, CancellationToken.None)).Failure);
        await _client.DidNotReceiveWithAnyArgs().SendAssistantAsync(default!, default);
    }

    [Fact]
    public async Task OffTopicGenerationStillChargesInputAndOutput() {
        Respond(new AssistantProviderResponse(Output: Answer.Replace("\"offTopic\":false", "\"offTopic\":true", StringComparison.Ordinal),
            Usage: AiTokenUsage.FromCounts(317, 14, 331)));
        AssistantReply reply = await _handler.Handle(_request, CancellationToken.None);
        Assert.True(reply.OffTopic);
        Assert.Equal(47, reply.CostMicrousd);
        Assert.Null(reply.Action);
        Assert.Null(reply.Failure);
    }

    [Fact]
    public async Task RejectedOutputStillAccountsForTheReportedCharge() {
        Respond(new AssistantProviderResponse(Output: "{}", Usage: AiTokenUsage.FromCounts(101, 10, 111)));
        AssistantReply reply = await _handler.Handle(_request, CancellationToken.None);
        Assert.Equal("invalid_response", reply.Failure);
        Assert.Equal(18, reply.CostMicrousd);
        Assert.Equal(101, reply.InputTokens);
        Assert.Equal(10, reply.OutputTokens);
        Assert.Null(reply.Text);
    }

    [Fact]
    public async Task MissingAndContradictoryUsageRetainReservation() {
        Respond(new AssistantProviderResponse(Output: Answer));
        Assert.True((await _handler.Handle(_request, CancellationToken.None)).AmbiguousCharge);
        Respond(new AssistantProviderResponse(Output: Answer, Usage: AiTokenUsage.FromCounts(100, 2001, 2101)));
        Assert.True((await _handler.Handle(_request, CancellationToken.None)).AmbiguousCharge);
        Respond(new AssistantProviderResponse("rate_limited"));
        Assert.False((await _handler.Handle(_request, CancellationToken.None)).AmbiguousCharge);
    }

    [Fact]
    public async Task AllowedProjectedDiaryAndExplicitNegativeAllergyStatementKeepChatOpen() {
        const string json = """
            {"message":"У меня нет аллергий. Моя цель 1900 ккал в день.","history":[{"role":"assistant","text":"Ограничения?"}],
             "memory":["No allergies."],"goal":[{"date":"2026-12-01","kcal":1900}],
             "experiment":{"text":"Bring lunch","dueDate":"2026-12-08","feedback":null},
             "report":{"from":"2026-12-01","loggedDays":2,"comparableDays":1},
             "diary":{"from":"2026-12-01","through":"2026-12-07","loggedDays":1,"mealCount":1,
             "frequentFoods":[{"name":"Rice","mealType":"Lunch","count":1,"days":1,
                "mealTypeTotal":1,"weekdayCount":1,"weekdayMealTypeTotal":1}],
             "catalog":[{"code":0,"name":"Rice","unit":"g"}],
             "days":[{"date":"2026-12-01","weekday":true,"meals":[{"type":"Lunch","items":[[0,120]],
             "totals":[200,null,null,40,null]}]}]}}
            """;
        AssistantReply reply = await _handler.Handle(_request with { ContextJson = json }, CancellationToken.None);
        Assert.Equal(AiPromptCatalog.Assistant, reply.PromptVersion);
    }

    [Theory]
    [InlineData("null", true)]
    [InlineData("""{"mealType":"Lunch","usualCodes":[0],"otherCodes":[1,2]}""", true)]
    [InlineData("""{"mealType":"Dinner","usualCodes":[0],"otherCodes":[1,2]}""", false)]
    [InlineData("""{"mealType":"Lunch","usualCodes":[0],"otherCodes":[1]}""", false)]
    [InlineData("""{"mealType":"Lunch","usualCodes":[0],"otherCodes":[1,3]}""", false)]
    [InlineData("""{"mealType":"Lunch","usualCodes":[0,0],"otherCodes":[1,2]}""", false)]
    [InlineData("""{"mealType":"Lunch","usualCodes":[0],"otherCodes":[0]}""", false)]
    [InlineData("""{"mealType":"Lunch","usualCodes":[1,2],"otherCodes":[0]}""", false)]
    [InlineData("""{"mealType":"Lunch","usualCodes":[0],"otherCodes":[1,2],"note":"private"}""", false)]
    public async Task DiaryContrastCanOnlyReferenceRepeatedWholeMealsFromTheSameSlot(string json, bool allowed) {
        var start = new DateOnly(2026, 12, 1);
        string context = JsonSerializer.Serialize(new {
            message = "Where should I start?",
            diary = new {
                from = start,
                through = start.AddDays(6),
                loggedDays = 5,
                mealCount = 5,
                frequentFoods = Array.Empty<string>(),
                catalog = new[] { "Soup", "Beans", "Rice" }.Select((name, code) => new { code, name, unit = "g" }),
                days = Enumerable.Range(0, 5).Select(i => new {
                    date = start.AddDays(i),
                    weekday = i < 4,
                    meals = new[] {
                        new {
                            type = "Lunch", items = i < 3 ? new[] { new[] { 0, 125 } } : [[2, 55], [1, 80]],
                            totals = i < 3 ? new[] { 200, 5, 8, 15, 2 } : [300, 15, 10, 30, 8],
                        },
                    },
                }),
                reviewContrast = JsonSerializer.Deserialize<JsonElement>(json),
            },
        });
        AssistantReply result = await _handler.Handle(_request with { ContextJson = context }, CancellationToken.None);
        if (allowed) {
            Assert.Null(result.Failure);
            await _client.Received(1).SendAssistantAsync(Arg.Is<AssistantProviderRequest>(r => r.Data == context), Arg.Any<CancellationToken>());
        } else {
            Assert.Equal("invalid_input", result.Failure);
            await _client.DidNotReceiveWithAnyArgs().CountAssistantAsync(default!, default);
        }
    }

    private const string DiaryTurn = """
        {"message":"What might help?","diary":{"from":"2026-12-01","through":"2026-12-07","loggedDays":1,"mealCount":1,
        "frequentFoods":[],"catalog":[{"code":0,"name":"Рис","unit":"G"}],
        "days":[{"date":"2026-12-01","weekday":true,"meals":[{"type":null,"items":[[0,120.5],[0,15]],
        "totals":[200,null,2,40,null]}]}]}}
        """;

    [Theory]
    [InlineData("\"code\":0", "\"code\":0,\"owner\":42")]
    [InlineData("\"weekday\":true", "\"weekday\":true,\"comment\":\"private\"")]
    [InlineData("\"type\":null", "\"type\":null,\"id\":7")]
    [InlineData("[0,120.5]", "[0,120.5,42]")]
    [InlineData("[0,120.5]", "[1,120.5]")]
    [InlineData("[0,120.5]", "[0,-1]")]
    [InlineData("[0,120.5]", "[0,{\"id\":1}]")]
    [InlineData("[200,null,2,40,null]", "[200,null,2,40,null,60]")]
    [InlineData("[200,null,2,40,null]", "[200,null,2,40,\"private\"]")]
    [InlineData("\"mealCount\":1", "\"mealCount\":2")]
    [InlineData("\"date\":\"2026-12-01\"", "\"date\":\"2026-11-30\"")]
    [InlineData("\"through\":\"2026-12-07\"", "\"through\":\"2027-01-05\"")]
    public async Task MalformedOrExtendedDiaryStopsBeforeTokenCounting(string before, string after) {
        string invalid = DiaryTurn.Replace(before, after, StringComparison.Ordinal);
        Assert.NotEqual(DiaryTurn, invalid, StringComparer.Ordinal);
        Assert.Equal("invalid_input", (await _handler.Handle(_request with { ContextJson = invalid }, CancellationToken.None)).Failure);
        Assert.Empty(_profiles.ReceivedCalls());
        await _client.DidNotReceiveWithAnyArgs().CountAssistantAsync(default!, default);
    }

    [Fact]
    public async Task FullMonthOverOneHundredMealsFitsAndIsPassedUnchanged() {
        var start = new DateOnly(2026, 12, 1);
        string context = JsonSerializer.Serialize(new {
            message = "What is a useful change?",
            diary = new {
                from = start,
                through = start.AddDays(27),
                loggedDays = 28,
                mealCount = 112,
                frequentFoods = Array.Empty<string>(),
                catalog = new[] { new { code = 0, name = "Rice", unit = "g" } },
                days = Enumerable.Range(0, 28).Select(i => new {
                    date = start.AddDays(i),
                    weekday = start.AddDays(i).DayOfWeek is not (DayOfWeek.Saturday or DayOfWeek.Sunday),
                    meals = Enumerable.Range(0, 4).Select(_ => new {
                        type = "Lunch",
                        items = new[] { new[] { 0, 125 } },
                        totals = new double?[] { 200, 2, 1.3, 35, null },
                    }),
                }),
            },
        });
        Assert.Null((await _handler.Handle(_request with { ContextJson = context }, CancellationToken.None)).Failure);
        await _client.Received(1).SendAssistantAsync(Arg.Is<AssistantProviderRequest>(r => r.Data == context), Arg.Any<CancellationToken>());
    }

    [Fact]
    public async Task Utf8LimitAppliesBeforeCountingAndNeverTruncatesTheFoodLog() {
        string exact = DiaryTurn.PadRight(DiaryTurn.Length + 65536 - Encoding.UTF8.GetByteCount(DiaryTurn));
        AssistantReply over = await _handler.Handle(_request with { ContextJson = exact + " " }, CancellationToken.None);
        Assert.Equal("input_limit", over.Failure);
        Assert.Equal(0, over.CostMicrousd);
        await _client.DidNotReceiveWithAnyArgs().CountAssistantAsync(default!, default);
        Assert.Null((await _handler.Handle(_request with { ContextJson = exact }, CancellationToken.None)).Failure);
    }

    [Fact]
    public async Task RevokedConsentAndExpiredTrialStopBeforeCounting() {
        var profile = new UserAiProfileModel((UserId)_request.Owner, "en", 1, 1, HasAcceptedAiConsent: false, HasAssignedPremium: true);
        _profiles.GetAiProfileAsync((UserId)_request.Owner, Arg.Any<CancellationToken>())
            .Returns(Result.Success(profile), Result.Success(profile with {
                HasAcceptedAiConsent = true,
                HasAssignedPremium = false,
                PremiumTrialStartedAtUtc = DateTime.UnixEpoch,
                PremiumTrialEndsAtUtc = DateTime.UnixEpoch.AddDays(7),
            }));
        Assert.Equal("unavailable", (await _handler.Handle(_request, CancellationToken.None)).Failure);
        Assert.Equal("unavailable", (await _handler.Handle(_request, CancellationToken.None)).Failure);
        await _client.DidNotReceiveWithAnyArgs().CountAssistantAsync(default!, default);
    }

    [Fact]
    public async Task CancelledCallerStopsBeforeTransfer() {
        await Assert.ThrowsAnyAsync<OperationCanceledException>(() => _handler.Handle(_request, new CancellationToken(canceled: true)));
        Assert.Empty(_profiles.ReceivedCalls());
    }
}
