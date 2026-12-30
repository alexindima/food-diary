using System.Collections.Frozen;
using System.Text.Json;
using FoodDiary.Mediator;
using FoodDiary.Modules.Ai.Contracts.Assistant;
using FoodDiary.Modules.Ai.Contracts.Commands.GenerateAssistantReply;
using FoodDiary.Modules.Ai.Contracts.Queries.CanDispatchAssistant;
using FoodDiary.Modules.FeatureRollouts.Contracts.Queries.GetEnabledFeatures;
using FoodDiary.Modules.Meals.Contracts.Common;
using FoodDiary.Modules.Meals.Contracts.Models;
using FoodDiary.Modules.Users.Access.Contracts.Common;
using FoodDiary.Modules.Users.Contracts.Common;
using FoodDiary.Modules.Users.Domain.Contracts.ValueObjects.Ids;
using FoodDiary.Modules.Users.Domain.Contracts.ValueObjects;
using FoodDiary.Modules.WeeklyCheckIn.Application.Abstractions;
using FoodDiary.Modules.WeeklyCheckIn.Application.Commands.ChangeAssistantSettings;
using FoodDiary.Modules.WeeklyCheckIn.Application.Commands.ManageAssistant;
using FoodDiary.Modules.WeeklyCheckIn.Application.Commands.SendAssistantMessage;
using FoodDiary.Modules.WeeklyCheckIn.Application.Models;
using FoodDiary.Modules.WeeklyCheckIn.Application.Models.Assistant;
using FoodDiary.Modules.WeeklyCheckIn.Application.Queries.CanDispatchAssistant;
using FoodDiary.Modules.WeeklyCheckIn.Application.Services;
using FoodDiary.Modules.WeeklyCheckIn.Application.Services.Assistant;
using FoodDiary.Modules.WeeklyCheckIn.Domain.Entities;
using FoodDiary.Results;

namespace FoodDiary.Modules.WeeklyCheckIn.Application.Tests;

public sealed class AssistantTests {
    private static readonly CancellationToken Token = CancellationToken.None;
    private static readonly DateTime Monday = new(2026, 12, 28, 11, 0, 0, DateTimeKind.Utc);
    private readonly UserId _owner = UserId.New();
    private readonly TimeProvider _clock = Substitute.For<TimeProvider>();
    private readonly IUserAssistantAccess _profiles = Substitute.For<IUserAssistantAccess>();
    private readonly IAnalysisMealReader _diary = Substitute.For<IAnalysisMealReader>();
    private readonly IUserDailyGoalsReadService _goals = Substitute.For<IUserDailyGoalsReadService>();
    private readonly IWeeklyAnalysisReader _reports = Substitute.For<IWeeklyAnalysisReader>();
    private readonly Store _store = new();
    private readonly List<GenerateAssistantReplyCommand> _calls = [];
    private readonly ISender _sender = Substitute.For<ISender>();
    private readonly HashSet<string> _features = [with(StringComparer.Ordinal), AssistantFeature.Key];
    private readonly AssistantOptions _options;
    private readonly AssistantReader _reader;
    private readonly AnalysisSnapshotBuilder _reportSnapshots;
    private readonly AssistantService _service;
    private UserAssistantAccess _profile = new("UTC", Monday, Monday, Premium: true, TrialStartUtc: null, TrialEndUtc: null, "ru");
    private Func<Task<AssistantReply>> _respond = () => Task.FromResult(new AssistantReply(Failure: null, Text: "reply", CostMicrousd: 700));

    public AssistantTests() {
        _clock.GetUtcNow().Returns(new DateTimeOffset(Monday));
        _options = new AssistantOptions {
            DiaryEnabled = true,
            MemoryEnabled = true,
            ActionsEnabled = true,
            InitiativesEnabled = true,
        };
        _profiles.LockAsync(_owner, Arg.Any<CancellationToken>()).Returns(_ => _profile);
        _profiles.ReadAsync(_owner, Arg.Any<CancellationToken>()).Returns(_ => _profile);
        ICurrentUserAccessService users = Substitute.For<ICurrentUserAccessService>();
        _sender.Send(Arg.Any<GetEnabledFeaturesQuery>(), Arg.Any<CancellationToken>())
            .Returns(call => Result.Success<IReadOnlySet<string>>(
                call.Arg<GetEnabledFeaturesQuery>().UserId == _owner.Value ? _features : FrozenSet<string>.Empty));
        _sender.Send(Arg.Any<GenerateAssistantReplyCommand>(), Arg.Any<CancellationToken>())
            .Returns(call => {
                _calls.Add(call.Arg<GenerateAssistantReplyCommand>());
                return _respond();
            });
        _reader = new AssistantReader(users, _profiles, _store, _options, _clock, _sender);
        _reportSnapshots = new AnalysisSnapshotBuilder(_diary, _goals, new TestReadSnapshot(), _clock);
        _service = new AssistantService(users, _profiles, _store, _reader,
            new AssistantContextBuilder(_diary, _goals, _reports, new TestReadSnapshot(), _reportSnapshots), _sender, _options, _clock);
    }

    private long Revision => _store.Row?.Revision ?? 0;
    private SendAssistantMessageCommand Ask(string text = "Что приготовить?") =>
        new(_owner.Value, Guid.NewGuid(), Revision, text, 0, ReportId: null);
    private Task<Result<AssistantState>> ConfigureAsync(bool enabled = true, bool memory = false, string initiative = "off") =>
        _service.ConfigureAsync(new ChangeAssistantSettingsCommand(_owner.Value,
            new AssistantSettings(Revision, enabled, 0, IncludeGoals: false, memory, initiative, "ru"), "nutrition-assistant-v2"), Token);
    private Task<Result<AssistantState>> ManageAsync(string kind, string? text = null, Guid? id = null) =>
        _service.ManageAsync(new ManageAssistantCommand(_owner.Value, Revision, kind, id, text), Token);
    private async Task<AssistantState> StateAsync() => ResultAssert.Success(await _reader.ReadAsync(_owner.Value, Token));
    private async Task<AssistantAvailability> AvailabilityAsync() =>
        ResultAssert.Success(await _reader.AvailabilityAsync(_owner.Value, Token));

    [Fact]
    public async Task RolloutDoesNotReplaceConsentOrGrantOtherAccountsAccess() {
        Assert.Equal(new AssistantAvailability(Enabled: true, ConsentAccepted: false), await AvailabilityAsync());
        Assert.Equal(new AssistantAvailability(Enabled: false, ConsentAccepted: null),
            ResultAssert.Success(await _reader.AvailabilityAsync(Guid.NewGuid(), Token)));
        ResultAssert.Failure(await _service.SendAsync(Ask(), Token), "Assistant.Access");
        _profile = _profile with { HealthAcceptedAt = null };
        ResultAssert.Failure(await ConfigureAsync(), "Assistant.Access");
        Assert.Null(_store.Row);
        Assert.Empty(_calls);
    }

    [Fact]
    public async Task AvailabilityTracksEffectiveConsentIndependentlyOfPremiumAndChatAccess() {
        ResultAssert.Success(await ConfigureAsync());
        _profile = _profile with { Premium = false };
        Assert.True((await AvailabilityAsync()).ConsentAccepted);
        Assert.False((await StateAsync()).CanChat);

        _profile = _profile with { AiAcceptedAt = Monday.AddMinutes(1) };
        Assert.False((await AvailabilityAsync()).ConsentAccepted);
        _profile = _profile with { Premium = true };
        ResultAssert.Success(await ConfigureAsync());
        Assert.True((await AvailabilityAsync()).ConsentAccepted);
        ResultAssert.Success(await ConfigureAsync(enabled: false));
        Assert.False((await AvailabilityAsync()).ConsentAccepted);
    }

    [Fact]
    public async Task MissingProfileDoesNotFabricateAConsentDecision() {
        _profiles.ReadAsync(_owner, Token).Returns((UserAssistantAccess?)null);
        Assert.Equal(new AssistantAvailability(Enabled: true, ConsentAccepted: null), await AvailabilityAsync());
    }

    [Theory]
    [InlineData(false)]
    [InlineData(true)]
    public async Task AccessLossStopsReadsAndWritesWithoutReservingAReply(bool failedLookup) {
        ResultAssert.Success(await ConfigureAsync());
        long revision = Revision;
        _features.Clear();
        _features.Add("unrelated");
        if (failedLookup) {
            _sender.Send(Arg.Any<GetEnabledFeaturesQuery>(), Arg.Any<CancellationToken>())
                .Returns(Result.Failure<IReadOnlySet<string>>(new Error("Feature.Unavailable", "Unavailable", ErrorKind.Forbidden)));
        }
        Assert.Equal(new AssistantAvailability(Enabled: false, ConsentAccepted: null), await AvailabilityAsync());
        ResultAssert.Failure(await _reader.ReadAsync(_owner.Value, Token), "Assistant.Access");
        ResultAssert.Failure(await ConfigureAsync(), "Assistant.Access");
        ResultAssert.Failure(await ManageAsync("eraseAll"), "Assistant.Access");
        ResultAssert.Failure(await _service.SendAsync(Ask(), Token), "Assistant.Access");
        Assert.Equal(revision, Revision);
        Assert.Empty(_store.Receipts);
        Assert.Empty(_calls);
    }

    [Fact]
    public async Task RemovingTesterDuringAReplyStopsTransfersAndSettlesWithoutPublishing() {
        ResultAssert.Success(await ConfigureAsync(memory: true));
        var guard = new CanDispatchAssistantQueryHandler(_store, _profiles, _sender, _clock);
        SendAssistantMessageCommand message = Ask();
        var check = new CanDispatchAssistantQuery(_owner.Value, message.OperationId);
        int before = (await StateAsync()).Remaining;
        _respond = async () => {
            Assert.True(await guard.Handle(check, Token));
            _features.Clear();
            Assert.False(await guard.Handle(check, Token));
            return new AssistantReply(Failure: null, Text: "late", SuggestedMemory: "secret", CostMicrousd: 555);
        };
        ResultAssert.Failure(await _service.SendAsync(message, Token), "Assistant.Changed");
        AssistantReceipt receipt = Assert.Single(_store.Receipts.Values);
        Assert.True(receipt.Settled);
        Assert.False(receipt.Published);
        Assert.Equal(555, receipt.Microusd);
        _features.Add(AssistantFeature.Key);
        AssistantState state = await StateAsync();
        Assert.Empty(state.Messages);
        Assert.Empty(state.Memories);
        Assert.Equal(before, state.Remaining);
    }

    [Fact]
    public async Task ChatOnlyHasNoDiaryOrGoalReadsAndKeepsSixRecentMessages() {
        ResultAssert.Success(await ConfigureAsync());
        for (int i = 0; i < 5; i++) {
            ResultAssert.Success(await _service.SendAsync(Ask(), Token));
        }
        using var document = JsonDocument.Parse(_calls[^1].ContextJson);
        Assert.Equal(6, document.RootElement.GetProperty("history").GetArrayLength());
        Assert.Equal(JsonValueKind.Null, document.RootElement.GetProperty("diary").ValueKind);
        Assert.Equal(JsonValueKind.Null, document.RootElement.GetProperty("goal").ValueKind);
        Assert.Empty(_diary.ReceivedCalls());
        Assert.Empty(_goals.ReceivedCalls());
        Assert.DoesNotContain(_owner.Value.ToString(), _calls[^1].ContextJson, StringComparison.Ordinal);
    }

    [Fact]
    public async Task SingleUseReadsFourBoundedWindowsAndExcludesBothMessagesFromNextQuestion() {
        ResultAssert.Success(await ConfigureAsync());
        _diary.ReadAsync(_owner, Arg.Any<DateTime>(), Arg.Any<DateTime>(), Token).Returns(call =>
            new AnalysisMeal[] { new(call.ArgAt<DateTime>(1).AddHours(1), "Lunch",
                new AnalysisNutrients(220, 10, 4, 20, Fiber: null), [new AnalysisFood("pear", 100, "g")]), });
        ResultAssert.Success(await _service.SendAsync(Ask("private turn") with { OnceDiaryDays = 28 }, Token));
        using var data = JsonDocument.Parse(_calls[0].ContextJson);
        JsonElement diary = data.RootElement.GetProperty("diary");
        Assert.Equal(4, diary.GetProperty("loggedDays").GetInt32());
        Assert.Equal(4, diary.GetProperty("frequentFoods")[0].GetProperty("count").GetInt32());
        Assert.Equal(4, diary.GetProperty("days").GetArrayLength());
        Assert.Equal(JsonValueKind.Null, diary.GetProperty("days")[0].GetProperty("meals")[0].GetProperty("totals")[4].ValueKind);
        ResultAssert.Success(await _service.SendAsync(Ask(), Token));
        Assert.DoesNotContain("pear", _calls[1].ContextJson, StringComparison.Ordinal);
        Assert.DoesNotContain("private turn", _calls[1].ContextJson, StringComparison.Ordinal);
        Assert.DoesNotContain("reply", _calls[1].ContextJson, StringComparison.Ordinal);
        Assert.Equal(4, _diary.ReceivedCalls().Count());
    }

    [Fact]
    public async Task AllFourWeeksPreserveOlderCombinationsQuantitiesUnitsAndUnknownsAcrossTheFormerSampleCap() {
        ResultAssert.Success(await ConfigureAsync());
        DateTime start = Monday.Date.AddDays(-27);
        _diary.ReadAsync(_owner, Arg.Any<DateTime>(), Arg.Any<DateTime>(), Token).Returns(call => {
            DateTime first = call.ArgAt<DateTime>(1);
            var batch = new List<AnalysisMeal>();
            for (int i = 0; i < 7; i++) {
                for (int hour = 0; hour < 4; hour++) {
                    DateTime at = first.AddDays(i).AddHours(hour);
                    var foods = new List<AnalysisFood> { new("Лапша", 90.5, "G") };
                    if (at == start || at == start.AddDays(12)) {
                        foods.Add(new AnalysisFood("Хлеб", 35, "G"));
                        foods.Add(new AnalysisFood("Хлеб", 1, "Pcs"));
                        foods.Add(new AnalysisFood("Хлеб", 15, "G"));
                    }
                    batch.Add(new AnalysisMeal(at, "Lunch", new AnalysisNutrients(330, 12.5, 8, 52, Fiber: null), foods));
                }
            }
            batch.Reverse();
            return batch.ToArray();
        });
        ResultAssert.Success(await _service.SendAsync(Ask() with { OnceDiaryDays = 28 }, Token));
        string payload = Assert.Single(_calls).ContextJson;
        using var data = JsonDocument.Parse(payload);
        JsonElement diary = data.RootElement.GetProperty("diary");
        Assert.False(diary.TryGetProperty("recent", out _));
        Assert.Equal(112, diary.GetProperty("mealCount").GetInt32());
        JsonElement catalog = diary.GetProperty("catalog");
        Assert.Equal(3, catalog.GetArrayLength());
        Assert.Equal("Хлеб", catalog[1].GetProperty("name").GetString());
        Assert.Equal("Pcs", catalog[2].GetProperty("unit").GetString());
        JsonElement days = diary.GetProperty("days");
        Assert.Equal(28, days.GetArrayLength());
        for (int index = 0; index < 28; index++) {
            Assert.Equal(DateOnly.FromDateTime(start.AddDays(index)), days[index].GetProperty("date").Deserialize<DateOnly>());
            JsonElement meals = days[index].GetProperty("meals");
            Assert.Equal(4, meals.GetArrayLength());
            Assert.Equal(index is 0 or 12 ? "[[0,90.5],[1,35],[2,1],[1,15]]" : "[[0,90.5]]",
                meals[0].GetProperty("items").GetRawText());
            Assert.Equal("[330,12.5,8,52,null]", meals[0].GetProperty("totals").GetRawText());
        }
        Assert.DoesNotContain(_owner.Value.ToString(), payload, StringComparison.Ordinal);
        Assert.DoesNotContain("T00:", payload, StringComparison.Ordinal);
    }

    [Theory]
    [InlineData(null)]
    [InlineData("nutrition-assistant-v1")]
    [InlineData("nutrition-assistant-v3")]
    public async Task OnlyTheNoticeShownByTheClientCanGrantDiaryAccess(string? version) {
        ResultAssert.Success(await ConfigureAsync());
        long revision = Revision;
        var settings = new AssistantSettings(revision, Accepted: true, 28, IncludeGoals: false, MemoryEnabled: false, "off", "ru");
        var command = new ChangeAssistantSettingsCommand(_owner.Value, settings, version);
        ResultAssert.Failure(await _service.ConfigureAsync(command, Token), "Assistant.Access");
        Assert.Equal(revision, Revision);
        Assert.Equal(0, (await StateAsync()).Settings.DiaryDays);
        ResultAssert.Success(await _service.ConfigureAsync(command with { Settings = settings with { Accepted = false } }, Token));
        Assert.False((await StateAsync()).Settings.Accepted);
    }

    [Fact]
    public async Task OldNoticeRequiresNewApprovalAndReconfirmationResetsHistoryButKeepsMemory() {
        ResultAssert.Success(await ConfigureAsync(memory: true));
        ResultAssert.Success(await ManageAsync("saveMemory", "Only a kettle"));
        ResultAssert.Success(await _service.SendAsync(Ask("previous question"), Token));
        AssistantConversation row = _store.Row!;
        row.Replace(row.Content.Replace("nutrition-assistant-v2", "nutrition-assistant-v1", StringComparison.Ordinal), row.Allowance);
        Assert.False((await StateAsync()).Settings.Accepted);
        ResultAssert.Failure(await _service.SendAsync(Ask() with { OnceDiaryDays = 28 }, Token), "Assistant.Access");
        Assert.Empty(_diary.ReceivedCalls());
        ResultAssert.Success(await ConfigureAsync(memory: true));
        ResultAssert.Success(await _service.SendAsync(Ask("fresh"), Token));
        Assert.Contains("Only a kettle", _calls[^1].ContextJson, StringComparison.Ordinal);
        Assert.DoesNotContain("previous question", _calls[^1].ContextJson, StringComparison.Ordinal);
        Assert.Equal(4, (await StateAsync()).Messages.Count);
    }

    [Fact]
    public async Task InputLimitIsActionableAndDoesNotSpendAMessageOrPublishAPartialDiary() {
        ResultAssert.Success(await ConfigureAsync());
        _respond = () => Task.FromResult(new AssistantReply("input_limit", CostMicrousd: 0));
        ResultAssert.Failure(await _service.SendAsync(Ask(), Token), "Assistant.ContextLimit");
        Assert.Empty((await StateAsync()).Messages);
        Assert.Equal(70, (await StateAsync()).Remaining);
        Assert.True(Assert.Single(_store.Receipts.Values).Settled);
    }

    [Fact]
    public async Task OnlyTheLatestReplyOffersAnEditableDraftEvenWithMemoryOff() {
        ResultAssert.Success(await ConfigureAsync());
        const string firstHint = "Any quick alternatives?";
        const string nextHint = "What could I take to work?";
        _respond = () => Task.FromResult(new AssistantReply(Failure: null, Text: "Try soup.", CostMicrousd: 10, SuggestedReply: firstHint));
        SendAssistantMessageCommand first = Ask();
        AssistantState initial = ResultAssert.Success(await _service.SendAsync(first, Token));
        Assert.Null(initial.Messages[0].SuggestedReply);
        Assert.Equal(firstHint, initial.Messages[^1].SuggestedReply);
        Assert.Equal(firstHint, (await StateAsync()).Messages[^1].SuggestedReply);
        AssistantState replay = ResultAssert.Success(await _service.SendAsync(first, Token));
        Assert.Equal(firstHint, replay.Messages[^1].SuggestedReply);
        Assert.Single(_calls);

        _respond = () => Task.FromResult(new AssistantReply(Failure: null, Text: "Try beans.", CostMicrousd: 20, SuggestedReply: nextHint));
        AssistantState updated = ResultAssert.Success(await _service.SendAsync(Ask("What about rice?"), Token));
        Assert.Equal(nextHint, updated.Messages[^1].SuggestedReply);
        Assert.All(updated.Messages.Take(3), item => Assert.Null(item.SuggestedReply));
        Assert.Empty(updated.Memories);
        Assert.Equal(68, updated.Remaining);
        Assert.DoesNotContain(firstHint, _store.Row!.Content, StringComparison.Ordinal);
        Assert.DoesNotContain(firstHint, _calls[^1].ContextJson, StringComparison.Ordinal);
        Assert.DoesNotContain("suggestedReply", _calls[^1].ContextJson, StringComparison.OrdinalIgnoreCase);

        _respond = () => Task.FromResult(new AssistantReply(Failure: null, Text: "Done.", CostMicrousd: 5));
        AssistantState finished = ResultAssert.Success(await _service.SendAsync(Ask(), Token));
        Assert.All(finished.Messages, item => Assert.Null(item.SuggestedReply));
        Assert.DoesNotContain(nextHint, _store.Row.Content, StringComparison.Ordinal);
    }

    [Fact]
    public async Task RevokedOrChangedConsentHidesTheHintAndResetRemovesItFromStorage() {
        ResultAssert.Success(await ConfigureAsync(memory: true));
        const string hint = "A new breakfast idea?";
        _respond = () => Task.FromResult(new AssistantReply(Failure: null, Text: "Oats.", CostMicrousd: 10, SuggestedReply: hint));
        ResultAssert.Success(await _service.SendAsync(Ask(), Token));
        Assert.Equal(hint, (await StateAsync()).Messages[^1].SuggestedReply);
        _profile = _profile with { AiAcceptedAt = null };
        Assert.Null((await StateAsync()).Messages[^1].SuggestedReply);
        _profile = _profile with { AiAcceptedAt = Monday.AddMinutes(1) };
        Assert.Null((await StateAsync()).Messages[^1].SuggestedReply);
        AssistantState reset = ResultAssert.Success(await ConfigureAsync());
        Assert.Null(reset.Messages[^1].SuggestedReply);
        Assert.Equal("Oats.", reset.Messages[^1].Text);
        Assert.DoesNotContain(hint, _store.Row!.Content, StringComparison.Ordinal);
        ResultAssert.Success(await _service.SendAsync(Ask(), Token));
        Assert.Null(ResultAssert.Success(await ManageAsync("clearMemory")).Messages[^1].SuggestedReply);
        Assert.DoesNotContain(hint, _store.Row.Content, StringComparison.Ordinal);
    }

    [Fact]
    public async Task OneTimeAccessCannotLeaveAReplyHintForLaterTurns() {
        ResultAssert.Success(await ConfigureAsync(memory: true));
        _diary.ReadAsync(_owner, Arg.Any<DateTime>(), Arg.Any<DateTime>(), Token).Returns(Array.Empty<AnalysisMeal>());
        const string hint = "One-time idea";
        _respond = () => Task.FromResult(new AssistantReply(Failure: null, Text: "Breakfast", CostMicrousd: 15, SuggestedReply: hint));
        AssistantState state = ResultAssert.Success(await _service.SendAsync(Ask() with { OnceDiaryDays = 7 }, Token));
        Assert.Null(state.Messages[^1].SuggestedReply);
        Assert.DoesNotContain(hint, _store.Row!.Content, StringComparison.Ordinal);
        Assert.Empty(state.Memories);
    }

    [Fact]
    public async Task MatchingReplayDoesNotChargeTwiceAndErasureCannotReviveOldRequests() {
        ResultAssert.Success(await ConfigureAsync());
        SendAssistantMessageCommand first = Ask();
        AssistantState result = ResultAssert.Success(await _service.SendAsync(first, Token));
        Assert.Equal(69, result.Remaining);
        Assert.Equal(39, result.DailyRemaining);
        AssistantState replay = ResultAssert.Success(await _service.SendAsync(first, Token));
        Assert.Equal(result.Messages[^1].Id, replay.Messages[^1].Id);
        ResultAssert.Failure(await _service.SendAsync(first with { Text = "different" }, Token), "Assistant.Changed");
        ResultAssert.Success(await ManageAsync("eraseAll"));
        ResultAssert.Success(await ConfigureAsync());
        ResultAssert.Failure(await _service.SendAsync(first, Token), "Assistant.Changed");
        AssistantState cleared = await StateAsync();
        Assert.Empty(cleared.Messages);
        Assert.Equal(69, cleared.Remaining);
        Assert.Single(_calls);
        Assert.Equal(700, Assert.Single(_store.Receipts.Values).Microusd);
    }

    [Fact]
    public async Task RevocationBetweenTransfersFencesDispatchAndPublicationButSettlesCost() {
        ResultAssert.Success(await ConfigureAsync(memory: true));
        var guard = new CanDispatchAssistantQueryHandler(_store, _profiles, _sender, _clock);
        SendAssistantMessageCommand original = Ask();
        var query = new CanDispatchAssistantQuery(_owner.Value, original.OperationId);
        _respond = async () => {
            Assert.True(await guard.Handle(query, Token));
            ResultAssert.Failure(await _service.SendAsync(Ask(), Token), "Assistant.Changed");
            ResultAssert.Success(await ConfigureAsync(enabled: false));
            Assert.False(await guard.Handle(query, Token));
            return new AssistantReply(Failure: null, Text: "late", SuggestedMemory: "secret", CostMicrousd: 555);
        };
        ResultAssert.Failure(await _service.SendAsync(original, Token), "Assistant.Changed");
        AssistantReceipt receipt = Assert.Single(_store.Receipts.Values);
        Assert.False(receipt.Published);
        Assert.Equal(555, receipt.Microusd);
        AssistantState state = await StateAsync();
        Assert.Empty(state.Messages);
        Assert.Empty(state.Memories);
        Assert.False(state.Settings.Accepted);
    }

    [Fact]
    public async Task RevokedGlobalGrantNeverReactivatesAStoredConsent() {
        ResultAssert.Success(await ConfigureAsync());
        _profile = _profile with { AiAcceptedAt = Monday.AddSeconds(20) };
        Assert.False((await StateAsync()).Settings.Accepted);
        ResultAssert.Failure(await _service.SendAsync(Ask(), Token), "Assistant.Access");
        Assert.Empty(_calls);
        ResultAssert.Success(await ManageAsync("eraseAll"));
    }

    [Fact]
    public async Task HealthWithdrawalRedactsContentButPermitsErasure() {
        ResultAssert.Success(await ConfigureAsync(memory: true));
        ResultAssert.Success(await ManageAsync("saveMemory", "prefer lentils"));
        ResultAssert.Success(await _service.SendAsync(Ask(), Token));
        _profile = _profile with { HealthAcceptedAt = null };
        AssistantState state = await StateAsync();
        Assert.False(state.CanChat);
        Assert.Empty(state.Messages);
        Assert.Empty(state.Memories);
        ResultAssert.Failure(await ManageAsync("saveMemory", "soup"));
        ResultAssert.Success(await ManageAsync("eraseAll"));
        Assert.DoesNotContain("lentils", _store.Row!.Content, StringComparison.Ordinal);
        Assert.Single(_store.Receipts);
    }

    [Fact]
    public async Task MissingReportAndUnboundedMealReadBothFailBeforeDispatch() {
        ResultAssert.Success(await ConfigureAsync());
        ResultAssert.Failure(await _service.SendAsync(Ask() with { ReportId = Guid.NewGuid() }, Token), "Assistant.Access");
        ResultAssert.Failure(await _service.SendAsync(Ask() with { ReportId = Guid.NewGuid(), OnceDiaryDays = 7 }, Token));
        _diary.ReadAsync(_owner, Arg.Any<DateTime>(), Arg.Any<DateTime>(), Token)
            .Returns(Task.FromResult<IReadOnlyList<AnalysisMeal>?>(null));
        ResultAssert.Failure(await _service.SendAsync(Ask() with { OnceDiaryDays = 28 }, Token), "Assistant.ContextLimit");
        Assert.Empty(_calls);
        Assert.Equal(70, (await StateAsync()).Remaining);
    }

    [Fact]
    public async Task ConfirmedMemoryCanBeCorrectedThenForgottenWithoutDeletingHistory() {
        ResultAssert.Success(await ConfigureAsync(memory: true));
        ResultAssert.Success(await _service.SendAsync(Ask("oatmeal"), Token));
        AssistantMemory fact = Assert.Single(ResultAssert.Success(await ManageAsync("saveMemory", "oatmeal")).Memories);
        ResultAssert.Success(await ManageAsync("saveMemory", "hummus", fact.Id));
        ResultAssert.Success(await _service.SendAsync(Ask(), Token));
        Assert.Contains("hummus", _calls[^1].ContextJson, StringComparison.Ordinal);
        Assert.DoesNotContain("oatmeal", _calls[^1].ContextJson, StringComparison.Ordinal);
        ResultAssert.Success(await ManageAsync("deleteMemory", id: fact.Id));
        ResultAssert.Success(await _service.SendAsync(Ask(), Token));
        Assert.DoesNotContain("hummus", _calls[^1].ContextJson, StringComparison.Ordinal);
        Assert.Equal(6, (await StateAsync()).Messages.Count);
    }

    [Fact]
    public async Task FollowUpObservesLocalQuietHoursAndDismissalWithoutMakingAPaidCall() {
        ResultAssert.Success(await ConfigureAsync(memory: true, initiative: "gentle"));
        ResultAssert.Success(await ManageAsync("startExperiment", "lunch"));
        _clock.GetUtcNow().Returns(new DateTimeOffset(Monday.AddDays(7).AddHours(-4)));
        Assert.Null((await StateAsync()).Initiative);
        _clock.GetUtcNow().Returns(new DateTimeOffset(Monday.AddDays(7)));
        Assert.NotNull((await StateAsync()).Initiative);
        ResultAssert.Success(await ManageAsync("dismissInitiative"));
        Assert.Null((await StateAsync()).Initiative);
        ResultAssert.Success(await ManageAsync("feedback", "too expensive"));
        Assert.Equal("too expensive", (await StateAsync()).Experiment?.Feedback);
        Assert.Empty(_calls);
    }

    [Fact]
    public async Task FailedProviderAndOffTopicDoNotConsumeRepliesButRetainPossibleCharges() {
        ResultAssert.Success(await ConfigureAsync());
        _respond = () => Task.FromResult(new AssistantReply("timeout", AmbiguousCharge: true));
        ResultAssert.Failure(await _service.SendAsync(Ask(), Token), "Assistant.Unavailable");
        Assert.True(Assert.Single(_store.Receipts.Values).Ambiguous);
        _respond = () => Task.FromResult(new AssistantReply(Failure: null, Text: "nutrition only", CostMicrousd: 25,
            OffTopic: true, SuggestedReply: "unrelated"));
        AssistantState state = ResultAssert.Success(await _service.SendAsync(Ask(), Token));
        Assert.Equal(70, state.Remaining);
        Assert.Null(state.Messages[^1].SuggestedReply);
        Assert.Equal(AssistantBudget.ReservedMicrousd + 25, AssistantAllowance.Load(_store.Row?.Allowance).Spent);
    }

    [Fact]
    public async Task UsageRollsOverOnceAndHonoursTheTrialEnd() {
        ResultAssert.Success(await ConfigureAsync());
        ResultAssert.Success(await _service.SendAsync(Ask(), Token));
        _clock.GetUtcNow().Returns(new DateTimeOffset(Monday.AddDays(7)));
        Assert.Equal(90, (await StateAsync()).Remaining);
        _clock.GetUtcNow().Returns(new DateTimeOffset(Monday.AddDays(14)));
        Assert.Equal(70, (await StateAsync()).Remaining);
        _profile = _profile with { Premium = false, TrialStartUtc = Monday.AddDays(14), TrialEndUtc = Monday.AddDays(21) };
        AssistantState trial = await StateAsync();
        Assert.Equal(30, trial.Remaining);
        Assert.Equal(15, trial.DailyRemaining);
        _clock.GetUtcNow().Returns(new DateTimeOffset(Monday.AddDays(21)));
        Assert.False((await StateAsync()).CanChat);
        ResultAssert.Failure(await _service.SendAsync(Ask(), Token), "Assistant.Access");
    }

    [Fact]
    public async Task BroadReviewUsesRecurringMealContrastAcrossWeeksInsteadOfMostFrequentIngredient() {
        ResultAssert.Success(await ConfigureAsync());
        AnalysisMeal Meal(int ago, string type, double protein, double fiber, params string[] names) =>
            new(Monday.AddDays(-ago), type, new AnalysisNutrients(400, protein, 8, 40, fiber),
                [.. names.Select(name => new AnalysisFood(name, 100, "g"))]);
        AnalysisMeal[] entries = [
            .. Enumerable.Range(0, 20).Select(day => Meal(day, "Breakfast", 20, 6, "Coffee", "Oats")),
            Meal(19, "Lunch", 8, 2, "Bread", "Soup"),
            Meal(12, "Lunch", 9, 3, "Soup", "Bread", "Bread"),
            Meal(5, "Lunch", 80, 20, "Bread", "Soup"),
            Meal(15, "Lunch", 25, 9, "Beans", "Rice"),
            Meal(7, "Lunch", 24, 8, "Rice", "Beans"),
            Meal(1, "Lunch", 50, 18, "Stew"),
        ];
        _diary.ReadAsync(_owner, Arg.Any<DateTime>(), Arg.Any<DateTime>(), Token).Returns(call =>
            entries.Where(meal => meal.AtUtc >= call.ArgAt<DateTime>(1) && meal.AtUtc < call.ArgAt<DateTime>(2)).ToArray());
        ResultAssert.Success(await _service.SendAsync(Ask() with { OnceDiaryDays = 28 }, Token));
        using var data = JsonDocument.Parse(Assert.Single(_calls).ContextJson);
        JsonElement diary = data.RootElement.GetProperty("diary");
        JsonElement pair = diary.GetProperty("reviewContrast");
        string[] Names(string key) => [.. pair.GetProperty(key).EnumerateArray()
            .Select(code => diary.GetProperty("catalog")[code.GetInt32()].GetProperty("name").GetString()!).Order(StringComparer.Ordinal)];
        Assert.Equal("Lunch", pair.GetProperty("mealType").GetString());
        Assert.Equal(new[] { "Bread", "Soup" }, Names("usualCodes"));
        Assert.Equal(new[] { "Beans", "Rice" }, Names("otherCodes"));
        Assert.Equal(26, diary.GetProperty("mealCount").GetInt32());
        ResultAssert.Success(await _service.SendAsync(Ask(), Token));
        using var next = JsonDocument.Parse(_calls[1].ContextJson);
        Assert.Equal(JsonValueKind.Null, next.RootElement.GetProperty("diary").ValueKind);
        Assert.DoesNotContain("reviewContrast", _calls[1].ContextJson, StringComparison.Ordinal);
    }

    [Fact]
    public async Task SameFoodInDifferentUnitsDoesNotDisplaceTheRealContrast() {
        ResultAssert.Success(await ConfigureAsync());
        AnalysisMeal Meal(int day, string type, string name, string unit, double amount) =>
            new(Monday.AddDays(-day), type, new AnalysisNutrients(350, amount, 5, 40, amount / 3),
                [new AnalysisFood(name, 1, unit)]);
        _diary.ReadAsync(_owner, Arg.Any<DateTime>(), Arg.Any<DateTime>(), Token).Returns((AnalysisMeal[])[
            .. Enumerable.Range(1, 3).Select(day => Meal(day, "Breakfast", " Oats ", "g", 3)),
            .. Enumerable.Range(4, 2).Select(day => Meal(day, "Breakfast", "oats", "portion", 30)),
            .. Enumerable.Range(1, 3).Select(day => Meal(day, "Dinner", "Rice", "g", 9)),
            .. Enumerable.Range(4, 2).Select(day => Meal(day, "Dinner", "Stew", "g", 18)),
        ]);
        ResultAssert.Success(await _service.SendAsync(Ask() with { OnceDiaryDays = 7 }, Token));
        using var data = JsonDocument.Parse(Assert.Single(_calls).ContextJson);
        JsonElement diary = data.RootElement.GetProperty("diary");
        Assert.Equal("Dinner", diary.GetProperty("reviewContrast").GetProperty("mealType").GetString());
        Assert.Equal(4, diary.GetProperty("catalog").GetArrayLength());
    }

    [Theory]
    [InlineData("Lunch", 20d, null, 5)]
    [InlineData("Lunch", null, 8d, 5)]
    [InlineData("Lunch", 20d, 4d, 5)]
    [InlineData("Lunch", 11d, 8d, 5)]
    [InlineData("Dinner", 20d, 8d, 5)]
    [InlineData("Lunch", 20d, 8d, 4)]
    public async Task NoPriorityFromUnknownsSmallGapsDifferentSlotsOrRepeatedEntriesOnOneDay(
        string alternativeType, double? protein, double? fiber, int lastDay) {
        ResultAssert.Success(await ConfigureAsync());
        AnalysisMeal Meal(int ago, string type, double? p, double? f, string food) =>
            new(Monday.AddDays(-ago), type, new AnalysisNutrients(300, p, 5, 40, f), [new AnalysisFood(food, 50, "g")]);
        _diary.ReadAsync(_owner, Arg.Any<DateTime>(), Arg.Any<DateTime>(), Token).Returns(new AnalysisMeal[] {
            Meal(1, "Lunch", 10, 4, "A"), Meal(2, "Lunch", 10, 4, "A"), Meal(3, "Lunch", 10, 4, "A"),
            Meal(4, alternativeType, protein, fiber, "B"), Meal(lastDay, alternativeType, protein, fiber, "B"),
        });
        ResultAssert.Success(await _service.SendAsync(Ask() with { OnceDiaryDays = 7 }, Token));
        using var data = JsonDocument.Parse(Assert.Single(_calls).ContextJson);
        Assert.Equal(JsonValueKind.Null, data.RootElement.GetProperty("diary").GetProperty("reviewContrast").ValueKind);
    }

    [Fact]
    public async Task WeekdayFoodCountsUseRecordedMealsOfTheSameTypeAndLocalDate() {
        ResultAssert.Success(await ConfigureAsync());
        _profile = _profile with { TimeZoneId = "Europe/Berlin" };
        AnalysisMeal Meal(DateTime at, string? type, params string[] foods) =>
            new(at, type, new AnalysisNutrients(250, 4, 6, 21, Fiber: null),
                [.. foods.Select(name => new AnalysisFood(name, 100, "g"))]);
        _diary.ReadAsync(_owner, Arg.Any<DateTime>(), Arg.Any<DateTime>(), Token).Returns(new AnalysisMeal[] {
            Meal(Monday.AddDays(-2), "Lunch", "Лапша"),
            Meal(Monday.Date.AddMinutes(-10), "Lunch", "лапша", " ЛАПША "),
            Meal(Monday.AddHours(-1), "Lunch", "Soup"),
            Meal(Monday, type: null, "rice"),
            Meal(Monday.AddHours(2), "Lunch", "future"),
        });
        ResultAssert.Success(await _service.SendAsync(Ask() with { OnceDiaryDays = 7 }, Token));
        using var data = JsonDocument.Parse(Assert.Single(_calls).ContextJson);
        JsonElement diary = data.RootElement.GetProperty("diary");
        Assert.Equal(4, diary.GetProperty("mealCount").GetInt32());
        Assert.DoesNotContain("future", diary.GetRawText(), StringComparison.Ordinal);
        Assert.False(diary.GetProperty("days")[0].GetProperty("weekday").GetBoolean());
        Assert.True(diary.GetProperty("days")[1].GetProperty("weekday").GetBoolean());
        Assert.Equal(3, diary.GetProperty("days")[1].GetProperty("meals").GetArrayLength());
        JsonElement food = diary.GetProperty("frequentFoods")[0];
        Assert.Equal(2, food.GetProperty("count").GetInt32());
        Assert.Equal(3, food.GetProperty("mealTypeTotal").GetInt32());
        Assert.Equal(1, food.GetProperty("weekdayCount").GetInt32());
        Assert.Equal(2, food.GetProperty("weekdayMealTypeTotal").GetInt32());
    }

    [Fact]
    public async Task ANewWeekStartsAtLocalMondayAndTheDayMayBeShorterOnDstTransition() {
        _profile = _profile with { TimeZoneId = "America/New_York" };
        DateTime sunday = new(2027, 3, 14, 5, 0, 0, DateTimeKind.Utc);
        _clock.GetUtcNow().Returns(new DateTimeOffset(sunday));
        ResultAssert.Success(await ConfigureAsync());
        ResultAssert.Success(await _service.SendAsync(Ask(), Token));
        var quota = AssistantAllowance.Load(_store.Row?.Allowance);
        Assert.Equal(sunday.AddHours(23), quota.DayEnd);
        Assert.Equal(quota.DayEnd, quota.PeriodEnd);
        _clock.GetUtcNow().Returns(new DateTimeOffset(quota.PeriodEnd.AddTicks(-1)));
        Assert.Equal(69, (await StateAsync()).Remaining);
        _clock.GetUtcNow().Returns(new DateTimeOffset(quota.PeriodEnd));
        Assert.Equal(90, (await StateAsync()).Remaining);
    }

    [Fact]
    public async Task OneMinuteRateLimitSurvivesContentErasureAndReconsent() {
        ResultAssert.Success(await ConfigureAsync());
        for (int i = 0; i < 6; i++) {
            ResultAssert.Success(await _service.SendAsync(Ask(), Token));
        }
        ResultAssert.Success(await ManageAsync("eraseAll"));
        ResultAssert.Success(await ConfigureAsync());
        ResultAssert.Failure(await _service.SendAsync(Ask(), Token), "Assistant.Limit");
        Assert.Equal(6, _calls.Count);
        _clock.GetUtcNow().Returns(new DateTimeOffset(Monday.AddMinutes(1)));
        Assert.Equal(63, ResultAssert.Success(await _service.SendAsync(Ask(), Token)).Remaining);
    }

    [Fact]
    public void UnknownChargeBlocksTheLastSlotUntilTheUtcMonthBoundary() {
        var options = new AssistantOptions { MonthlyChatMicrousd = AssistantBudget.ReservedMicrousd };
        var quota = new AssistantAllowance();
        quota.Refresh(_profile, options, Monday);
        var id = Guid.NewGuid();
        quota.Reserve(id, Monday);
        var receipt = new AssistantReceipt(_owner, id, Monday, AssistantBudget.PriceVersion, AssistantBudget.ReservedMicrousd);
        receipt.Settle(published: false, ambiguous: true, actual: null, input: null, output: null, promptVersion: null);
        quota.Settle(receipt, consume: false);
        Assert.Equal(0, quota.Remaining(options));
        DateTime reset = new(2027, 1, 1, 0, 0, 0, DateTimeKind.Utc);
        Assert.Equal(reset, quota.ResetsAt(options));
        quota.Refresh(_profile, options, reset.AddTicks(-1));
        Assert.Equal(0, quota.Remaining(options));
        quota.Refresh(_profile, options, reset);
        Assert.Equal(1, quota.Remaining(options));
    }

    [Fact]
    public async Task GentleFollowUpAppearsOnTwoSpecificDaysAndStopsAfterFeedback() {
        ResultAssert.Success(await ConfigureAsync(memory: true, initiative: "gentle"));
        ResultAssert.Success(await ManageAsync("startExperiment", "lunch"));
        _clock.GetUtcNow().Returns(new DateTimeOffset(Monday.AddDays(8)));
        Assert.Null((await StateAsync()).Initiative);
        _clock.GetUtcNow().Returns(new DateTimeOffset(Monday.AddDays(10)));
        Assert.NotNull((await StateAsync()).Initiative);
        ResultAssert.Success(await ManageAsync("feedback", "too much work"));
        Assert.Null((await StateAsync()).Initiative);
        ResultAssert.Success(await _service.SendAsync(Ask(), Token));
        Assert.Contains("too much work", Assert.Single(_calls).ContextJson, StringComparison.Ordinal);
        ResultAssert.Success(await ManageAsync("closeExperiment"));
        ResultAssert.Success(await _service.SendAsync(Ask(), Token));
        Assert.DoesNotContain("too much work", _calls[^1].ContextJson, StringComparison.Ordinal);
    }

    [Fact]
    public async Task InterruptedDispatchLeavesNoTranscriptAndCannotBeRetriedWithTheSameId() {
        ResultAssert.Success(await ConfigureAsync());
        SendAssistantMessageCommand request = Ask();
        _respond = () => throw new OperationCanceledException();
        await Assert.ThrowsAsync<OperationCanceledException>(() => _service.SendAsync(request, Token));
        AssistantReceipt receipt = Assert.Single(_store.Receipts.Values);
        Assert.True(receipt.Ambiguous);
        Assert.True(receipt.Settled);
        Assert.Empty((await StateAsync()).Messages);
        ResultAssert.Failure(await _service.SendAsync(request, Token), "Assistant.Changed");
        Assert.Single(_calls);
    }

    [Fact]
    public async Task AttachmentRechecksTheOriginalIntervalAndDoesNotTransmitOldFoodsOrReportText() {
        ResultAssert.Success(await ConfigureAsync());
        var start = DateOnly.FromDateTime(Monday.AddDays(-7));
        WeeklyAnalysisPeriod period = WeeklyAnalysisPeriod.Week(start, "UTC")!;
        AnalysisMeal[] recorded = [.. Enumerable.Range(0, 5).Select(index => new AnalysisMeal(
            period.StartUtc.AddDays(index).AddHours(12), "Lunch", new AnalysisNutrients(320, 12, 7, 30, 3),
            [new AnalysisFood("older report food", 90, "g")]))];
        _diary.ReadAsync(_owner, Arg.Any<DateTime>(), Arg.Any<DateTime>(), Token).Returns(call =>
            call.ArgAt<DateTime>(1) == period.StartUtc ? recorded : []);
        _goals.GetDailyGoalsAsync(_owner, Arg.Any<IReadOnlyCollection<DateOnly>>(), Token)
            .Returns(new Dictionary<DateOnly, UserDailyGoals>());
        AnalysisSnapshot? snapshot = await _reportSnapshots.ReadAsync(_owner, period, includePrevious: true, Token);
        PreparedAnalysis prepared = AnalysisPayload.Prepare(snapshot!, "ru", trial: false)!;
        var reportId = Guid.NewGuid();
        _reports.FindReportAsync(_owner, reportId, Token).Returns(new AnalysisReadRow(reportId, Trial: false,
            AnalysisStatus.Completed, start, period.StartUtc, period.EndUtc, "UTC", ViewedAtUtc: null, TrialReportId: null,
            prepared.DataVersion, "ru", AnalysisPayload.DisplayFacts(prepared), "private report text"));
        ResultAssert.Success(await _service.SendAsync(Ask() with { OnceDiaryDays = 1, ReportId = reportId }, Token));
        string payload = Assert.Single(_calls).ContextJson;
        using var data = JsonDocument.Parse(payload);
        Assert.Equal(5, data.RootElement.GetProperty("report").GetProperty("loggedDays").GetInt32());
        Assert.DoesNotContain("older report food", payload, StringComparison.Ordinal);
        Assert.DoesNotContain("private report text", payload, StringComparison.Ordinal);
        Assert.DoesNotContain(reportId.ToString(), payload, StringComparison.Ordinal);
        recorded = recorded[..^1];
        ResultAssert.Failure(await _service.SendAsync(Ask() with { OnceDiaryDays = 1, ReportId = reportId }, Token));
        Assert.Single(_calls);
        Assert.Equal(69, (await StateAsync()).Remaining);
    }

    [Theory]
    [InlineData(false, 40, 70)]
    [InlineData(true, 15, 30)]
    public async Task DailyAndPeriodCeilingsStopBeforeDispatchAndKeepBoundedHistory(bool trial, int day, int period) {
        if (trial) {
            _profile = _profile with { Premium = false, TrialStartUtc = Monday, TrialEndUtc = Monday.AddDays(7) };
        }
        ResultAssert.Success(await ConfigureAsync());
        for (int index = 0; index < period; index++) {
            _clock.GetUtcNow().Returns(new DateTimeOffset(Monday.AddDays(index / day).AddMinutes(index)));
            AssistantState state = ResultAssert.Success(await _service.SendAsync(Ask(), Token));
            Assert.Equal(period - index - 1, state.Remaining);
            if (index == day - 1) {
                Assert.Equal(0, state.DailyRemaining);
                ResultAssert.Failure(await _service.SendAsync(Ask(), Token), "Assistant.Limit");
            }
        }
        ResultAssert.Failure(await _service.SendAsync(Ask(), Token), "Assistant.Limit");
        Assert.Equal(period, _calls.Count);
        Assert.Equal(period, _store.Receipts.Count);
        Assert.Equal(Math.Min(100, 2 * period), (await StateAsync()).Messages.Count);
    }

    private sealed class Store : IAssistantStore, IAssistantReader {
        public AssistantConversation? Row { get; private set; }
        public Dictionary<Guid, AssistantReceipt> Receipts { get; } = [];

        public Task<T> ExecuteAsync<T>(Func<CancellationToken, Task<T>> operation, CancellationToken cancellationToken) =>
            operation(cancellationToken);
        public Task<string?> ReadConsentAsync(UserId owner, CancellationToken cancellationToken) =>
            Task.FromResult(Row?.UserId == owner ? Row.Content : null);
        public Task<AssistantReadRow?> ReadAsync(UserId owner, CancellationToken cancellationToken) =>
            Task.FromResult(Row?.UserId == owner ? new AssistantReadRow(Row.Revision, Row.Content, Row.Allowance) : null);
        public Task<AssistantConversation?> LoadAsync(UserId owner, CancellationToken cancellationToken) =>
            Task.FromResult(Row?.UserId == owner ? Row : null);
        public Task<AssistantReceipt?> FindAsync(UserId owner, Guid operationId, CancellationToken cancellationToken) =>
            Task.FromResult(Receipts.GetValueOrDefault(operationId));
        public void Add(AssistantConversation conversation) => Row = conversation;
        public void Add(AssistantReceipt receipt) => Receipts.Add(receipt.OperationId, receipt);
    }
}
