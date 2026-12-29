using FoodDiary.Modules.Ai.Application.Commands.GenerateWeeklyReport;
using FoodDiary.Modules.Ai.Contracts.Commands.GenerateWeeklyReport;
using FoodDiary.Modules.Ai.Contracts.Commands.PrepareWeeklyReport;
using FoodDiary.Modules.Ai.Contracts.Commands.RenewWeeklyReportLease;
using FoodDiary.Mediator;
using FoodDiary.Modules.Ai.Application.Abstractions.Common;
using FoodDiary.Modules.Ai.Application.Services.WeeklyAnalysis;
using FoodDiary.Modules.Ai.Contracts.WeeklyAnalysis;
using FoodDiary.Modules.Ai.Domain.ValueObjects;
using FoodDiary.Modules.AiPromptTemplates.Contracts.Models;
using FoodDiary.Modules.AiPromptTemplates.Contracts.Prompts;
using FoodDiary.Modules.AiPromptTemplates.Contracts.Queries.GetAiPromptRevisions;
using FoodDiary.Modules.AiPromptTemplates.Contracts.Queries.ResolveAiPrompt;
using FoodDiary.Modules.Users.Contracts.Common;
using FoodDiary.Modules.Users.Contracts.Models;
using FoodDiary.Modules.Users.Domain.Contracts.ValueObjects.Ids;
using FoodDiary.Results;

namespace FoodDiary.Modules.Ai.Application.Tests.Ai;

[ExcludeFromCodeCoverage]
public sealed class WeeklyAnalysisServiceTests {
    private static readonly DateTime Start = DateTime.UnixEpoch.AddYears(54);
    private static readonly AiTokenUsage Usage = AiTokenUsage.FromCounts(3100, 560, 3660);
    private readonly Guid _owner = Guid.NewGuid();
    private readonly Guid _id = Guid.NewGuid();
    private readonly IWeeklyAnalysisClient _client = Substitute.For<IWeeklyAnalysisClient>();
    private readonly IAiQuotaRepository _ledger = Substitute.For<IAiQuotaRepository>();
    private readonly IUserAiProfileReadService _profiles = Substitute.For<IUserAiProfileReadService>();
    private readonly ISender _sender = Substitute.For<ISender>();
    private readonly WeeklyPromptResolver _prompts;
    private readonly GenerateWeeklyReportCommandHandler _handler;

    public WeeklyAnalysisServiceTests() {
        _client.WeeklyModel.Returns("test");
        _prompts = new WeeklyPromptResolver(_sender, _client);
        _handler = new GenerateWeeklyReportCommandHandler(_sender, _prompts, _client, _profiles, _ledger, TimeProvider.System);
        _sender.Send(new ResolveAiPromptQuery("weekly_nutrition_analysis", "en"), Arg.Any<CancellationToken>()).Returns("Pinned");
        _sender.Send(Arg.Any<RenewWeeklyReportLeaseCommand>(), Arg.Any<CancellationToken>()).Returns(returnThis: true);
        _profiles.GetAiProfileAsync((UserId)_owner, Arg.Any<CancellationToken>()).Returns(Result.Success(
            new UserAiProfileModel((UserId)_owner, "ru", 60000, 10000, HasAcceptedAiConsent: true,
                PremiumTrialStartedAtUtc: Start, PremiumTrialEndsAtUtc: Start.AddDays(7))));
        _client.CountWeeklyAsync(Arg.Any<string>(), Arg.Any<string>(), Arg.Any<string>(), Arg.Any<CancellationToken>())
            .Returns(new WeeklyProviderResponse(InputTokens: 3100));
        _client.SendWeeklyAsync(Arg.Any<string>(), Arg.Any<string>(), Arg.Any<string>(), Arg.Any<CancellationToken>())
            .Returns(new WeeklyProviderResponse(Output: WithQuality(WeeklyReportValidationTests.English), Usage: Usage));
    }

    private static string WithQuality(string output) =>
        output.Replace("\"weeklyFocus\"", "\"quality\":[],\"weeklyFocus\"", StringComparison.Ordinal);

    private async Task<WeeklyReportJob> PrepareAsync(bool trial = true) {
        var job = new WeeklyReportJob(_owner, _id, Start, Start.AddDays(7), trial, 1, "v1",
            await _prompts.CurrentAsync(CancellationToken.None), WeeklyReportValidationTests.Diary("en"));
        _sender.Send(new PrepareWeeklyReportCommand(_owner, _id, 1), Arg.Any<CancellationToken>()).Returns(job);
        return job;
    }

    [Theory]
    [InlineData(true)]
    [InlineData(false)]
    public async Task StoredGrantControlsBudgetAndReconciliationRetriesOnlyLedger(bool trial) {
        await PrepareAsync(trial);
        _ledger.ReconcileAsync(Arg.Any<string>(), Arg.Any<AiQuotaUsage>(), Arg.Any<CancellationToken>())
            .Returns(Task.FromException(new IOException()), Task.CompletedTask);
        WeeklyReportOutcome result = await _handler.Handle(new GenerateWeeklyReportCommand(_owner, _id, 1), CancellationToken.None);
        Assert.Contains("Protein averaged 100 g", result.VerifiedJson, StringComparison.Ordinal);
        await _ledger.Received(1).ReserveAsync(Arg.Is<AiQuotaReservationRequest>(r => r.UserId.Value == _owner &&
            r.InputTokenLimit == (trial ? 25000 : 60000) && (r.PeriodStartUtc == AiQuotaReservationRequest.TrialReportKeyUtc) == trial),
            Arg.Any<CancellationToken>());
        await _ledger.Received(2).ReconcileAsync(result.ReservationId!, Arg.Is<AiQuotaUsage>(u => u.Tokens == Usage),
            Arg.Any<CancellationToken>());
        await _client.Received(1).SendWeeklyAsync("Pinned", Arg.Any<string>(), "weekly-v3", Arg.Any<CancellationToken>());
    }

    [Fact]
    public async Task PreviouslyScheduledReportsCanResolveTheirPinnedBuiltInPrompt() {
        WeeklyReportVersion current = await _prompts.CurrentAsync(CancellationToken.None);
        WeeklyReportVersion previous = current with {
            Schema = WeeklyReportVersion.PreviousSchema,
            Prompt = "573d70f518a188c05af4d5f8f04b63e0fd9fc88d845d7ae06d4d09f48b0be4b1",
        };
        Assert.Equal(AiPromptCatalog.PreviousWeeklyPrompt, await _prompts.ResolveAsync(previous, CancellationToken.None));
        _sender.Send(Arg.Any<ResolveAiPromptQuery>(), Arg.Any<CancellationToken>()).Returns(AiPromptCatalog.PatternWeeklyPrompt);
        WeeklyReportVersion patterns = await _prompts.CurrentAsync(CancellationToken.None);
        _sender.Send(Arg.Any<ResolveAiPromptQuery>(), Arg.Any<CancellationToken>()).Returns(AiPromptCatalog.WeeklyPrompt);
        Assert.Equal(AiPromptCatalog.PatternWeeklyPrompt, await _prompts.ResolveAsync(patterns with {
            Schema = WeeklyReportVersion.PreviousSchema,
        }, CancellationToken.None));
        Assert.Equal(WeeklyReportVersion.QualitySchema, current.Schema);
        Assert.Contains("strengthFactIds", AiPromptCatalog.WeeklyPrompt, StringComparison.Ordinal);
    }

    [Fact]
    public async Task ArchivedPromptCanBeReplayedWithoutPickingUpEdits() {
        await PrepareAsync();
        _sender.Send(Arg.Any<ResolveAiPromptQuery>(), Arg.Any<CancellationToken>()).Returns("New English");
        _sender.Send(Arg.Any<GetAiPromptRevisionsQuery>(), Arg.Any<CancellationToken>()).Returns(
            new[] { new AiPromptRevisionReadModel(Guid.NewGuid(), "Pinned", 1, IsActive: true, Start, Start) });
        Assert.NotNull((await _handler.Handle(new GenerateWeeklyReportCommand(_owner, _id, 1), CancellationToken.None)).VerifiedJson);
        await _client.Received(1).SendWeeklyAsync("Pinned", Arg.Any<string>(), "weekly-v3", Arg.Any<CancellationToken>());
    }

    [Fact]
    public async Task ForgedIdentityPeriodOrAttemptNeverReachesCounting() {
        WeeklyReportJob job = await PrepareAsync();
        foreach (WeeklyReportJob invalid in new[] { job with { Owner = Guid.NewGuid() }, job with { ReportId = Guid.NewGuid() },
            job with { StartUtc = Start.AddDays(1) }, job with { Attempt = 6 }, job with { Version = job.Version with { Model = "other" } }, }) {
            _sender.Send(new PrepareWeeklyReportCommand(_owner, _id, 1), Arg.Any<CancellationToken>()).Returns(invalid);
            Assert.Null((await _handler.Handle(new GenerateWeeklyReportCommand(_owner, _id, 1), CancellationToken.None)).VerifiedJson);
        }
        Assert.Empty(_ledger.ReceivedCalls());
        await _client.DidNotReceiveWithAnyArgs().CountWeeklyAsync(default!, default!, default!, default);
    }

    [Theory]
    [InlineData(AiQuotaReservationStatus.QuotaExceeded)]
    [InlineData(AiQuotaReservationStatus.Duplicate)]
    [InlineData(AiQuotaReservationStatus.InProgress)]
    public async Task RefusedReservationStopsBeforeTransfer(AiQuotaReservationStatus status) {
        await PrepareAsync();
        _ledger.ReserveAsync(Arg.Any<AiQuotaReservationRequest>(), Arg.Any<CancellationToken>()).Returns(status);
        Assert.Null((await _handler.Handle(new GenerateWeeklyReportCommand(_owner, _id, 1), CancellationToken.None)).VerifiedJson);
        await _client.DidNotReceiveWithAnyArgs().CountWeeklyAsync(default!, default!, default!, default);
    }

    [Theory]
    [InlineData(5001, true)]
    [InlineData(5000, false)]
    public async Task OversizedInputOrWithdrawalBetweenCallsReleasesReservation(int tokens, bool consent) {
        await PrepareAsync();
        _client.CountWeeklyAsync(Arg.Any<string>(), Arg.Any<string>(), Arg.Any<string>(), Arg.Any<CancellationToken>())
            .Returns(new WeeklyProviderResponse(InputTokens: tokens));
        _sender.Send(Arg.Any<RenewWeeklyReportLeaseCommand>(), Arg.Any<CancellationToken>()).Returns(returnThis: true, consent);
        Assert.Null((await _handler.Handle(new GenerateWeeklyReportCommand(_owner, _id, 1), CancellationToken.None)).VerifiedJson);
        await _client.DidNotReceiveWithAnyArgs().SendWeeklyAsync(default!, default!, default!, default);
        await _ledger.ReceivedWithAnyArgs(1).ReleaseAsync(default!, default);
    }

    [Theory]
    [InlineData(true)]
    [InlineData(false)]
    public async Task OptionalHintsCanBeDroppedOnlyAfterASecondConsentCheck(bool consent) {
        WeeklyDiary diary = WeeklyMealPatternTests.Sample();
        var sodium = new WeeklyFact("f55", "micronutrient", "current", [1, 2, 3, 4], "sodium_mg", 2500, Reference: 2300);
        WeeklyReportJob job = (await PrepareAsync()) with { Diary = diary with { Facts = [.. diary.Facts, sodium] } };
        _sender.Send(new PrepareWeeklyReportCommand(_owner, _id, 1), Arg.Any<CancellationToken>()).Returns(job);
        _sender.Send(Arg.Any<RenewWeeklyReportLeaseCommand>(), Arg.Any<CancellationToken>()).Returns(returnThis: true, consent);
        _client.CountWeeklyAsync(Arg.Any<string>(), Arg.Any<string>(), Arg.Any<string>(), Arg.Any<CancellationToken>())
            .Returns(new WeeklyProviderResponse(InputTokens: 5001), new WeeklyProviderResponse(InputTokens: 4900));
        _client.SendWeeklyAsync(Arg.Any<string>(), Arg.Any<string>(), Arg.Any<string>(), Arg.Any<CancellationToken>())
            .Returns(new WeeklyProviderResponse(Output: WithQuality(WeeklyMealPatternTests.Compare), Usage: Usage));
        WeeklyReportOutcome result = await _handler.Handle(new GenerateWeeklyReportCommand(_owner, _id, 1), CancellationToken.None);
        await _client.Received(1).CountWeeklyAsync("Pinned",
            Arg.Is<string>(payload => payload.Contains("mealPatterns", StringComparison.Ordinal) &&
                    payload.Contains("sodium_mg", StringComparison.Ordinal)), "weekly-v3", Arg.Any<CancellationToken>());
        await _client.ReceivedWithAnyArgs(consent ? 2 : 1).CountWeeklyAsync(default!, default!, default!, default);
        if (consent) {
            Assert.Contains("suggestedFoods", result.VerifiedJson, StringComparison.Ordinal);
            await _client.Received(1).SendWeeklyAsync("Pinned",
                Arg.Is<string>(payload => !payload.Contains("mealPatterns", StringComparison.Ordinal) &&
                    !payload.Contains("sodium_mg", StringComparison.Ordinal) && payload.Contains("meals", StringComparison.Ordinal)), "weekly-v3", Arg.Any<CancellationToken>());
        } else {
            Assert.Equal("unavailable", result.Failure);
            await _client.DidNotReceiveWithAnyArgs().SendWeeklyAsync(default!, default!, default!, default);
            await _ledger.ReceivedWithAnyArgs(1).ReleaseAsync(default!, default);
        }
    }

    [Theory]
    [InlineData("transport", false)]
    [InlineData("circuit_open", true)]
    [InlineData("rate_limited", true)]
    [InlineData("provider_balance", true)]
    public async Task AmbiguousSendKeepsTheReservationButRejectedSendCanRetry(string failure, bool release) {
        await PrepareAsync();
        _client.SendWeeklyAsync(Arg.Any<string>(), Arg.Any<string>(), Arg.Any<string>(), Arg.Any<CancellationToken>())
            .Returns(new WeeklyProviderResponse(failure, RetryAfter: TimeSpan.FromMinutes(2)));
        WeeklyReportOutcome result = await _handler.Handle(new GenerateWeeklyReportCommand(_owner, _id, 1), CancellationToken.None);
        Assert.Equal(failure, result.Failure);
        Assert.Equal(TimeSpan.FromMinutes(2), result.RetryAfter);
        await _ledger.ReceivedWithAnyArgs(release ? 1 : 0).ReleaseAsync(default!, default);
        await _ledger.DidNotReceiveWithAnyArgs().ReconcileAsync(default!, default!, default);
    }

    [Theory]
    [InlineData("{}", true)]
    [InlineData(WeeklyReportValidationTests.English, false)]
    public async Task InvalidOrWithdrawnOutputStillSettlesUsage(string output, bool consent) {
        await PrepareAsync();
        _sender.Send(Arg.Any<RenewWeeklyReportLeaseCommand>(), Arg.Any<CancellationToken>()).Returns(returnThis: true, true, consent);
        _client.SendWeeklyAsync(Arg.Any<string>(), Arg.Any<string>(), Arg.Any<string>(), Arg.Any<CancellationToken>())
            .Returns(new WeeklyProviderResponse(Output: WithQuality(output), Usage: Usage));
        Assert.Null((await _handler.Handle(new GenerateWeeklyReportCommand(_owner, _id, 1), CancellationToken.None)).VerifiedJson);
        await _ledger.ReceivedWithAnyArgs(1).ReconcileAsync(default!, default!, default);
        await _ledger.DidNotReceiveWithAnyArgs().ReleaseAsync(default!, default);
    }
}
