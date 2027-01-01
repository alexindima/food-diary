using FoodDiary.Modules.AiPromptTemplates.Contracts.Queries.ResolveAiPrompt;
using FoodDiary.Mediator;
using FoodDiary.Modules.Ai.Domain.ValueObjects;
using FoodDiary.Authentication.Contracts.Authentication.Common;
using FoodDiary.Modules.Users.Contracts.Models;
using FoodDiary.Modules.Users.Contracts.Common;
using FoodDiary.Modules.Ai.Application.Abstractions.Common;
using FoodDiary.Modules.Ai.Application.Abstractions.RecipeImport;
using FoodDiary.Modules.Ai.Contracts.Models;

using FoodDiary.Modules.Ai.Application.Services;
using FoodDiary.Modules.Users.Domain.Entities;
using FoodDiary.Modules.Users.Domain.Contracts.ValueObjects.Ids;
using FoodDiary.Results;

namespace FoodDiary.Modules.Ai.Application.Tests.Ai;

[ExcludeFromCodeCoverage]
public sealed class OpenAiFoodServiceTests {
    private const string RequestId = "AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA";

    [Theory]
    [InlineData("vision")]
    [InlineData("text-parse")]
    [InlineData("nutrition")]
    public async Task AiOperations_WhenConsentIsRevoked_DoNotContactProviderOrReserveQuota(string operation) {
        var user = User.Create("revoked-ai-consent@example.com", "hash");
        user.AcceptAiConsent();
        user.RevokeAiConsent();
        var client = new RecordingOpenAiFoodClient();
        var quotaRepository = new RecordingAiQuotaRepository();
        OpenAiFoodService service = CreateService(client, quotaRepository, user);

        Result result = operation switch {
            "vision" => await service.AnalyzeFoodImageAsync(imageUrl: "https://cdn.example.com/meal.webp", userId: user.Id, description: null, requestId: RequestId, cancellationToken: CancellationToken.None),
            "text-parse" => await service.ParseFoodTextAsync("apple 100g", user.Id, RequestId, CancellationToken.None),
            _ => await service.CalculateNutritionAsync(CreateItems(), user.Id, RequestId, CancellationToken.None),
        };

        ResultAssert.Failure(result);
        Assert.Multiple(
            () => Assert.Equal("Ai.ConsentRequired", result.Error.Code),
            () => Assert.Equal(0, client.BudgetCalls),
            () => Assert.Equal(0, client.ProviderCalls),
            () => Assert.Empty(quotaRepository.Reservations));
    }

    [Fact]
    public async Task CalculateNutritionAsync_WhenConsentWasNeverAccepted_DoesNotContactProviderOrReserveQuota() {
        var user = User.Create("missing-ai-consent@example.com", "hash");
        var client = new RecordingOpenAiFoodClient();
        var quotaRepository = new RecordingAiQuotaRepository();
        OpenAiFoodService service = CreateService(client, quotaRepository, user);

        Result<FoodNutritionModel> result = await service.CalculateNutritionAsync(
            CreateItems(),
            user.Id,
            RequestId,
            CancellationToken.None);

        ResultAssert.Failure(result);
        Assert.Multiple(
            () => Assert.Equal("Ai.ConsentRequired", result.Error.Code),
            () => Assert.Equal(0, client.BudgetCalls),
            () => Assert.Equal(0, client.ProviderCalls),
            () => Assert.Empty(quotaRepository.Reservations));
    }

    [Fact]
    public async Task CalculateNutritionAsync_WhenQuotaExceeded_ReturnsQuotaErrorWithoutCallingProvider() {
        var client = new RecordingOpenAiFoodClient();
        var quotaRepository = new RecordingAiQuotaRepository {
            ReserveStatus = AiQuotaReservationStatus.QuotaExceeded,
        };
        OpenAiFoodService service = CreateService(client, quotaRepository);

        Result<FoodNutritionModel> result = await service.CalculateNutritionAsync(
            CreateItems(),
            UserId.New(),
            RequestId,
            CancellationToken.None);

        ResultAssert.Failure(result);
        Assert.Equal("Ai.QuotaExceeded", result.Error.Code);
        Assert.Equal(1, client.CalculateNutritionBudgetCalls);
        Assert.Equal(0, client.CalculateNutritionCalls);
        Assert.Single(quotaRepository.Reservations);
    }

    [Theory]
    [InlineData(31, false)]
    [InlineData(1, false)]
    [InlineData(1, true)]
    public async Task CalculateNutritionAsync_UsesTrialBudgetAcrossMonthBoundaryUntilPaid(int day, bool paid) {
        var userId = UserId.New();
        var start = new DateTime(2026, 8, 29, 12, 0, 0, DateTimeKind.Utc);
        DateTime now = day == 31 ? start.AddDays(2) : start.AddDays(3);
        IUserAiProfileReadService profiles = Substitute.For<IUserAiProfileReadService>();
        profiles.GetAiProfileAsync(userId, Arg.Any<CancellationToken>())
            .Returns(Result.Success(new UserAiProfileModel(userId, "ru", 5_000_000, 1_000_000,
                HasAcceptedAiConsent: true, HasAssignedPremium: paid, PremiumTrialStartedAtUtc: start, PremiumTrialEndsAtUtc: start.AddDays(7))));
        var client = new RecordingOpenAiFoodClient();
        var quota = new RecordingAiQuotaRepository { ReserveStatus = AiQuotaReservationStatus.QuotaExceeded };
        var service = new OpenAiFoodService(client, quota, profiles, new TrialClock(now), CreatePromptSender());

        Result<FoodNutritionModel> result = await service.CalculateNutritionAsync(CreateItems(), userId, RequestId, CancellationToken.None);

        AiQuotaReservationRequest request = Assert.Single(quota.Reservations);
        ResultAssert.Failure(result, paid ? "Ai.QuotaExceeded" : "Ai.TrialQuotaExceeded");
        Assert.Multiple(
            () => Assert.Equal(paid ? 5_000_000 : 500_000, request.InputTokenLimit),
            () => Assert.Equal(paid ? 1_000_000 : 100_000, request.OutputTokenLimit),
            () => Assert.Equal(paid ? new DateTime(2026, 9, 1, 0, 0, 0, DateTimeKind.Utc) : AiQuotaReservationRequest.TrialPeriodKeyUtc, request.PeriodStartUtc),
            () => Assert.Equal(paid ? null : start, request.TrialStartedAtUtc),
            () => Assert.Equal(now, request.ReservedAtUtc),
            () => Assert.Equal(0, client.ProviderCalls));
    }

    [Fact]
    public async Task CalculateNutritionAsync_WhenTrialEndsBeforeJobRuns_DoesNotContactProvider() {
        var userId = UserId.New();
        var start = new DateTime(2026, 8, 29, 12, 0, 0, DateTimeKind.Utc);
        DateTime end = start.AddDays(7);
        IUserAiProfileReadService profiles = Substitute.For<IUserAiProfileReadService>();
        profiles.GetAiProfileAsync(userId, Arg.Any<CancellationToken>())
            .Returns(Result.Success(new UserAiProfileModel(userId, "ru", 5_000_000, 1_000_000, HasAcceptedAiConsent: true,
                PremiumTrialStartedAtUtc: start, PremiumTrialEndsAtUtc: end)));
        var client = new RecordingOpenAiFoodClient();
        var quota = new RecordingAiQuotaRepository();
        var service = new OpenAiFoodService(client, quota, profiles, new TrialClock(end), CreatePromptSender());

        Result<FoodNutritionModel> result = await service.CalculateNutritionAsync(CreateItems(), userId, RequestId, CancellationToken.None);

        ResultAssert.Failure(result, "Ai.TrialEnded");
        Assert.Equal(0, client.BudgetCalls);
        Assert.Empty(quota.Reservations);
    }

    [Fact]
    public async Task CalculateNutritionAsync_WhenTrialEndsDuringTokenEstimation_DoesNotReserveOrGenerate() {
        var userId = UserId.New();
        var start = new DateTime(2026, 8, 29, 12, 0, 0, DateTimeKind.Utc);
        DateTime end = start.AddDays(7);
        var clock = new TrialClock(end.AddSeconds(-1));
        IUserAiProfileReadService profiles = Substitute.For<IUserAiProfileReadService>();
        profiles.GetAiProfileAsync(userId, Arg.Any<CancellationToken>())
            .Returns(Result.Success(new UserAiProfileModel(userId, "ru", 5_000_000, 1_000_000, HasAcceptedAiConsent: true,
                PremiumTrialStartedAtUtc: start, PremiumTrialEndsAtUtc: end)));
        var client = new RecordingOpenAiFoodClient {
            BeforeCalculateNutritionBudgetAsync = _ => {
                clock.UtcNow = end;
                return Task.CompletedTask;
            },
        };
        var quota = new RecordingAiQuotaRepository();
        var service = new OpenAiFoodService(client, quota, profiles, clock, CreatePromptSender());

        Result<FoodNutritionModel> result = await service.CalculateNutritionAsync(CreateItems(), userId, RequestId, CancellationToken.None);

        ResultAssert.Failure(result, "Ai.TrialEnded");
        Assert.Equal(1, client.CalculateNutritionBudgetCalls);
        Assert.Empty(quota.Reservations);
        Assert.Equal(0, client.ProviderCalls);
    }

    [ExcludeFromCodeCoverage]
    private sealed class TrialClock(DateTime nowUtc) : TimeProvider {
        public DateTime UtcNow { get; set; } = nowUtc;
        public override DateTimeOffset GetUtcNow() => new(UtcNow);
    }

    [Fact]
    public async Task CalculateNutritionAsync_WhenUserInactive_DoesNotCountOrReserveTokens() {
        var user = User.Create("inactive-ai-service@example.com", "hash");
        user.Deactivate();
        var client = new RecordingOpenAiFoodClient();
        var quotaRepository = new RecordingAiQuotaRepository();
        OpenAiFoodService service = CreateService(client, quotaRepository, user);

        Result<FoodNutritionModel> result = await service.CalculateNutritionAsync(
            CreateItems(),
            user.Id,
            RequestId,
            CancellationToken.None);

        ResultAssert.Failure(result);
        Assert.Equal("Authentication.InvalidToken", result.Error.Code);
        Assert.Equal(0, client.CalculateNutritionBudgetCalls);
        Assert.Empty(quotaRepository.Reservations);
    }

    [Fact]
    public async Task CalculateNutritionAsync_WhenTokenCountFails_DoesNotReserveOrGenerate() {
        var client = new RecordingOpenAiFoodClient {
            CalculateNutritionBudgetResult = Result.Failure<AiProviderTokenBudget>(AiErrors.InvalidResponse("count failed")),
        };
        var quotaRepository = new RecordingAiQuotaRepository();
        OpenAiFoodService service = CreateService(client, quotaRepository);

        Result<FoodNutritionModel> result = await service.CalculateNutritionAsync(
            CreateItems(),
            UserId.New(),
            RequestId,
            CancellationToken.None);

        ResultAssert.Failure(result);
        Assert.Equal(0, client.CalculateNutritionCalls);
        Assert.Empty(quotaRepository.Reservations);
    }

    [Fact]
    public async Task CalculateNutritionAsync_WhenClientSucceeds_ReservesBeforeGenerationAndReconcilesActualUsage() {
        var quotaRepository = new RecordingAiQuotaRepository();
        var client = new RecordingOpenAiFoodClient {
            BeforeCalculateNutrition = () => Assert.Single(quotaRepository.Reservations),
        };
        OpenAiFoodService service = CreateService(client, quotaRepository);

        Result<FoodNutritionModel> result = await service.CalculateNutritionAsync(
            CreateItems(),
            UserId.New(),
            RequestId,
            CancellationToken.None);

        ResultAssert.Success(result);
        Assert.Equal(52m, result.Value.Calories);
        AiQuotaReservationRequest reservation = Assert.Single(quotaRepository.Reservations);
        Assert.Multiple(
            () => Assert.Equal(RequestId, reservation.RequestId),
            () => Assert.Equal("nutrition", reservation.Operation),
            () => Assert.Equal(11, reservation.InputTokens),
            () => Assert.Equal(4_096, reservation.OutputTokens));
        AiQuotaUsage reconciliation = Assert.Single(quotaRepository.Reconciliations);
        Assert.Equal(new AiQuotaUsage("nutrition", "test-model", AiTokenUsage.FromCounts(11, 7, 18)), reconciliation);
        Assert.Empty(quotaRepository.Releases);
    }

    [Fact]
    public async Task CalculateNutritionAsync_ReturnsInputOrderAndPortionsEvenWhenEstimatesAreReordered() {
        var tea = new FoodNutritionItemModel("Tea", 250m, "ml", 1m, 0m, 0m, 0m, 0m, 0m);
        var toast = new FoodNutritionItemModel("Toast", 45m, "g", 120m, 4m, 2m, 21m, 1m, 0m);
        var salmon = new FoodNutritionItemModel("Salmon", 60m, "g", 120m, 12m, 7m, 0m, 0m, 0m);
        var providerResult = new FoodNutritionModel(999m, 0m, 0m, 0m, 0m, 0m, [salmon, tea, toast]);
        var client = new RecordingOpenAiFoodClient {
            CalculateNutritionResult = Result.Success(new OpenAiFoodClientResponse<FoodNutritionModel>(
                providerResult, "nutrition", "test-model", AiTokenUsage.FromCounts(11, 7, 18))),
        };
        OpenAiFoodService service = CreateService(client, new RecordingAiQuotaRepository());

        FoodVisionItemModel[] portions = [
            new("Tea", "Чай", 0.25m, "л", 1),
            new("Toast", "Тост", 45, "гр.", 1),
            new("Salmon", "Лосось", 0.06m, "kg", 1),
        ];
        Result<FoodNutritionModel> result = await service.CalculateNutritionAsync(portions, UserId.New(), RequestId, CancellationToken.None);

        ResultAssert.Success(result);
        Assert.Equal(new[] { tea, toast, salmon }, result.Value.Items);
        Assert.Equal(241m, result.Value.Calories);
        Assert.Equal(16m, result.Value.Protein);
        Assert.Equal(9m, result.Value.Fat);
        Assert.Equal(21m, result.Value.Carbs);
        Assert.Equal(1m, result.Value.Fiber);
        Assert.Equal(1, client.CalculateNutritionCalls);
    }

    [Theory]
    [InlineData("Pear", "g")]
    [InlineData("Apple", "ml")]
    public async Task CalculateNutritionAsync_UnmatchedEstimateIsRejectedAfterUsageIsReconciled(string name, string unit) {
        var row = new FoodNutritionItemModel(name, 100, unit, 52, 0, 0, 14, 0, 0);
        var client = new RecordingOpenAiFoodClient {
            CalculateNutritionResult = Result.Success(new OpenAiFoodClientResponse<FoodNutritionModel>(
                new FoodNutritionModel(52, 0, 0, 14, 0, 0, [row]), "nutrition", "test-model", AiTokenUsage.FromCounts(11, 7, 18))),
        };
        var quota = new RecordingAiQuotaRepository();
        OpenAiFoodService service = CreateService(client, quota);

        Result<FoodNutritionModel> result = await service.CalculateNutritionAsync(CreateItems(), UserId.New(), RequestId, CancellationToken.None);

        ResultAssert.Failure(result, "Ai.InvalidResponse");
        Assert.Equal(1, client.CalculateNutritionCalls);
        Assert.Single(quota.Reconciliations);
    }

    [Fact]
    public async Task CalculateNutritionAsync_WhenClientFailureCostIsUnknown_KeepsReservationPending() {
        var quotaRepository = new RecordingAiQuotaRepository();
        var client = new RecordingOpenAiFoodClient {
            CalculateNutritionResult = Result.Failure<OpenAiFoodClientResponse<FoodNutritionModel>>(AiErrors.EmptyItems()),
        };
        OpenAiFoodService service = CreateService(client, quotaRepository);

        Result<FoodNutritionModel> result = await service.CalculateNutritionAsync(
            CreateItems(),
            UserId.New(),
            RequestId,
            CancellationToken.None);

        ResultAssert.Failure(result);
        Assert.Equal("Ai.EmptyItems", result.Error.Code);
        Assert.Empty(quotaRepository.Releases);
        Assert.Empty(quotaRepository.Reconciliations);
    }

    [Theory]
    [InlineData(12, 7, false)]
    [InlineData(11, 4_097, false)]
    [InlineData(12, 7, true)]
    public async Task CalculateNutritionAsync_UntrustedUsageCannotExceedReservation(int input, int output, bool validOutput) {
        var quotaRepository = new RecordingAiQuotaRepository();
        var client = new RecordingOpenAiFoodClient {
            CalculateNutritionResult = Result.Success(new OpenAiFoodClientResponse<FoodNutritionModel>(
                validOutput
                    ? Result.Success(new FoodNutritionModel(52m, 0.3m, 0.2m, 14m, 2.4m, 0m, []))
                    : Result.Failure<FoodNutritionModel>(AiErrors.EmptyItems()),
                "nutrition", "test-model", AiTokenUsage.FromCounts(input, output, input + output))),
        };
        OpenAiFoodService service = CreateService(client, quotaRepository);

        Result<FoodNutritionModel> result = await service.CalculateNutritionAsync(CreateItems(), UserId.New(), RequestId, CancellationToken.None);

        ResultAssert.Failure(result, validOutput ? "Ai.InvalidResponse" : "Ai.EmptyItems");
        Assert.Single(quotaRepository.Reservations);
        Assert.Empty(quotaRepository.Reconciliations);
        Assert.Empty(quotaRepository.Releases);
    }

    [Fact]
    public async Task CalculateNutritionAsync_WhenClientDisconnectsAfterProviderResponse_ReconcilesWithServerOwnedToken() {
        using var requestCancellation = new CancellationTokenSource();
        var quotaRepository = new RecordingAiQuotaRepository();
        var client = new RecordingOpenAiFoodClient {
            BeforeCalculateNutrition = requestCancellation.Cancel,
        };
        OpenAiFoodService service = CreateService(client, quotaRepository);

        Result<FoodNutritionModel> result = await service.CalculateNutritionAsync(
            CreateItems(),
            UserId.New(),
            RequestId,
            requestCancellation.Token);

        ResultAssert.Success(result);
        Assert.Single(quotaRepository.Reconciliations);
        Assert.False(quotaRepository.ReconcileTokenWasCanceled);
    }

    [Fact]
    public async Task AnalyzeFoodImageAsync_AmbiguousFailureLeavesOnePendingReservation() {
        var quotaRepository = new RecordingAiQuotaRepository();
        var client = new RecordingOpenAiFoodClient {
            AnalyzeFoodImageResult = Result.Failure<OpenAiFoodClientResponse<FoodVisionModel>>(AiErrors.OpenAiFailed("GatewayTimeout")),
        };
        OpenAiFoodService service = CreateService(client, quotaRepository);

        Result<FoodVisionModel> result = await service.AnalyzeFoodImageAsync(
            "https://cdn.example.com/meal.webp", UserId.New(), description: null, RequestId, CancellationToken.None);

        ResultAssert.Failure(result);
        Assert.Equal(RequestId, Assert.Single(quotaRepository.Reservations).RequestId);
        Assert.Equal(1, client.ProviderCalls);
        Assert.Empty(quotaRepository.Reconciliations);
    }

    [Fact]
    public async Task AnalyzeFoodImageAsync_ModelFallbackReconcilesOnlyReportedUsageAgainstOneReservation() {
        var quotaRepository = new RecordingAiQuotaRepository();
        var usage = AiTokenUsage.FromCounts(10, 5, 15);
        var client = new RecordingOpenAiFoodClient {
            AnalyzeFoodImageResult = Result.Success(new OpenAiFoodClientResponse<FoodVisionModel>(
                CreateVisionModel(), "vision", "fallback", usage)),
        };
        OpenAiFoodService service = CreateService(client, quotaRepository);

        Result<FoodVisionModel> result = await service.AnalyzeFoodImageAsync(
            "https://cdn.example.com/meal.webp", UserId.New(), description: null, RequestId, CancellationToken.None);

        ResultAssert.Success(result);
        Assert.Equal(RequestId, Assert.Single(quotaRepository.Reservations).RequestId);
        Assert.Equal(new AiQuotaUsage("vision", "fallback", usage), Assert.Single(quotaRepository.Reconciliations));
    }

    [Fact]
    public async Task AnalyzeFoodImageAsync_WhenResponseHasNoUsage_ChargesReservedBudgetConservatively() {
        var quotaRepository = new RecordingAiQuotaRepository();
        var client = new RecordingOpenAiFoodClient {
            AnalyzeFoodImageResult = Result.Success(new OpenAiFoodClientResponse<FoodVisionModel>(
                CreateVisionModel(),
                "vision",
                "test-model",
                usage: null)),
        };
        OpenAiFoodService service = CreateService(client, quotaRepository);

        Result<FoodVisionModel> result = await service.AnalyzeFoodImageAsync("https://cdn.example.com/meal.webp", UserId.New(), description: null, RequestId, CancellationToken.None);

        ResultAssert.Success(result);
        AiQuotaUsage usage = Assert.Single(quotaRepository.Reconciliations);
        Assert.Equal(new AiQuotaUsage("vision", "test-model", AiTokenUsage.FromCounts(11, 4_096, 4_107), isEstimated: true), usage);
    }

    [Fact]
    public async Task ParseFoodTextAsync_WhenClientSucceeds_UsesStableRequestIdAndReconciles() {
        var quotaRepository = new RecordingAiQuotaRepository();
        var client = new RecordingOpenAiFoodClient();
        OpenAiFoodService service = CreateService(client, quotaRepository);

        Result<FoodVisionModel> result = await service.ParseFoodTextAsync("apple 100g", UserId.New(), RequestId, CancellationToken.None);

        ResultAssert.Success(result);
        Assert.Equal(RequestId, Assert.Single(quotaRepository.Reservations).RequestId);
        Assert.Equal("text-parse", Assert.Single(quotaRepository.Reconciliations).Operation);
    }

    [Fact]
    public async Task CalculateNutritionAsync_WhenOverallDeadlineExpiresDuringTokenCount_ReturnsProviderFailure() {
        var client = new RecordingOpenAiFoodClient {
            BeforeCalculateNutritionBudgetAsync = static cancellationToken =>
                Task.Delay(Timeout.InfiniteTimeSpan, cancellationToken),
        };
        var quotaRepository = new RecordingAiQuotaRepository();
        OpenAiFoodService service = CreateService(
            client,
            quotaRepository,
            overallOperationTimeout: TimeSpan.FromMilliseconds(25));

        Result<FoodNutritionModel> result = await service.CalculateNutritionAsync(
            CreateItems(),
            UserId.New(),
            RequestId,
            CancellationToken.None);

        ResultAssert.Failure(result);
        Assert.Multiple(
            () => Assert.Equal("Ai.OpenAiFailed", result.Error.Code),
            () => Assert.Contains("deadline", result.Error.Message, StringComparison.OrdinalIgnoreCase),
            () => Assert.Empty(quotaRepository.Reservations),
            () => Assert.Equal(0, client.CalculateNutritionCalls));
    }

    [Theory]
    [InlineData(true)]
    [InlineData(false)]
    public async Task VisionOperations_WhenOverallDeadlineExpiresDuringTokenCount_ReturnProviderFailure(bool analyzeImage) {
        var client = new RecordingOpenAiFoodClient {
            BeforeVisionBudgetAsync = static cancellationToken =>
                Task.Delay(Timeout.InfiniteTimeSpan, cancellationToken),
        };
        var quotaRepository = new RecordingAiQuotaRepository();
        OpenAiFoodService service = CreateService(
            client,
            quotaRepository,
            overallOperationTimeout: TimeSpan.FromMilliseconds(25));

        Result<FoodVisionModel> result = analyzeImage
            ? await service.AnalyzeFoodImageAsync("https://cdn.example.com/meal.webp", UserId.New(), description: null, RequestId, CancellationToken.None)
            : await service.ParseFoodTextAsync("apple 100g", UserId.New(), RequestId, CancellationToken.None);

        ResultAssert.Failure(result);
        Assert.Multiple(
            () => Assert.Equal("Ai.OpenAiFailed", result.Error.Code),
            () => Assert.Contains("deadline", result.Error.Message, StringComparison.OrdinalIgnoreCase),
            () => Assert.Empty(quotaRepository.Reservations));
    }

    [Theory]
    [InlineData(true, "context")]
    [InlineData(true, "budget")]
    [InlineData(true, "quota")]
    [InlineData(true, "provider")]
    [InlineData(false, "context")]
    [InlineData(false, "budget")]
    [InlineData(false, "quota")]
    [InlineData(false, "provider")]
    public async Task VisionOperations_WhenDependencyFails_ReturnFailure(bool analyzeImage, string stage) {
        var client = new RecordingOpenAiFoodClient {
            AnalyzeFoodImageBudgetResult = string.Equals(stage, "budget", StringComparison.Ordinal)
                ? Result.Failure<AiProviderTokenBudget>(AiErrors.InvalidResponse("budget failed"))
                : null,
            ParseFoodTextBudgetResult = string.Equals(stage, "budget", StringComparison.Ordinal)
                ? Result.Failure<AiProviderTokenBudget>(AiErrors.InvalidResponse("budget failed"))
                : null,
            AnalyzeFoodImageResult = string.Equals(stage, "provider", StringComparison.Ordinal)
                ? Result.Failure<OpenAiFoodClientResponse<FoodVisionModel>>(AiErrors.InvalidResponse("provider failed"))
                : null,
            ParseFoodTextResult = string.Equals(stage, "provider", StringComparison.Ordinal)
                ? Result.Failure<OpenAiFoodClientResponse<FoodVisionModel>>(AiErrors.InvalidResponse("provider failed"))
                : null,
        };
        var quotaRepository = new RecordingAiQuotaRepository {
            ReserveStatus = string.Equals(stage, "quota", StringComparison.Ordinal)
                ? AiQuotaReservationStatus.QuotaExceeded
                : AiQuotaReservationStatus.Acquired,
        };
        OpenAiFoodService service = CreateService(
            client,
            quotaRepository,
            returnNull: string.Equals(stage, "context", StringComparison.Ordinal));

        Result<FoodVisionModel> result = analyzeImage
            ? await service.AnalyzeFoodImageAsync(imageUrl: "https://cdn.example.com/meal.webp", userId: UserId.New(), description: null, requestId: RequestId, cancellationToken: CancellationToken.None)
            : await service.ParseFoodTextAsync("apple 100g", UserId.New(), RequestId, CancellationToken.None);

        ResultAssert.Failure(result);
    }

    [Fact]
    public async Task CalculateNutritionAsync_WhenCallerCancels_PropagatesCancellation() {
        var client = new RecordingOpenAiFoodClient {
            BeforeCalculateNutritionBudgetAsync = static cancellationToken =>
                Task.Delay(Timeout.InfiniteTimeSpan, cancellationToken),
        };
        var quotaRepository = new RecordingAiQuotaRepository();
        OpenAiFoodService service = CreateService(client, quotaRepository);
        using var cancellation = new CancellationTokenSource();
        await cancellation.CancelAsync();

        await Assert.ThrowsAnyAsync<OperationCanceledException>(() => service.CalculateNutritionAsync(
            CreateItems(),
            UserId.New(),
            RequestId,
            cancellation.Token));
    }

    private static OpenAiFoodService CreateService(
        RecordingOpenAiFoodClient client,
        RecordingAiQuotaRepository quotaRepository,
        User? user = null,
        bool returnNull = false,
        TimeSpan? overallOperationTimeout = null) =>
        new(
            client,
            quotaRepository,
            CreateUserAiProfileReadService(user, returnNull),
            new StubDateTimeProvider(),
            CreatePromptSender(),
            overallOperationTimeout);

    private static IReadOnlyList<FoodVisionItemModel> CreateItems() =>
        [new FoodVisionItemModel("Apple", NameLocal: null, 100m, "g", 0.9m)];

    private static FoodVisionModel CreateVisionModel() =>
        new([new FoodVisionItemModel("Apple", NameLocal: null, 100m, "g", 0.9m)]);

    [ExcludeFromCodeCoverage]
    private sealed class RecordingOpenAiFoodClient : IOpenAiFoodClient {
        public Task<Result<OpenAiFoodClientResponse<string>>> TranscribeRecipeAudioAsync(RecipeAudio audio, CancellationToken cancellationToken) =>
            throw new NotSupportedException();

        public Task<Result<AiProviderTokenBudget>> GetRecipeImportTokenBudgetAsync(string text, string? userLanguage, CancellationToken cancellationToken) =>
            throw new NotSupportedException();

        public Task<Result<OpenAiFoodClientResponse<RecipeImportDraftModel>>> ImportRecipeAsync(string text, string? userLanguage, CancellationToken cancellationToken) =>
            throw new NotSupportedException();

        private static readonly AiProviderTokenBudget DefaultBudget = new(11, 4_096);

        public Result<AiProviderTokenBudget>? CalculateNutritionBudgetResult { get; init; }
        public Result<AiProviderTokenBudget>? AnalyzeFoodImageBudgetResult { get; init; }
        public Result<AiProviderTokenBudget>? ParseFoodTextBudgetResult { get; init; }
        public Result<OpenAiFoodClientResponse<FoodVisionModel>>? AnalyzeFoodImageResult { get; init; }
        public Result<OpenAiFoodClientResponse<FoodVisionModel>>? ParseFoodTextResult { get; init; }
        public Result<OpenAiFoodClientResponse<FoodNutritionModel>>? CalculateNutritionResult { get; init; }
        public Action? BeforeCalculateNutrition { get; init; }
        public Func<CancellationToken, Task>? BeforeCalculateNutritionBudgetAsync { get; init; }
        public Func<CancellationToken, Task>? BeforeVisionBudgetAsync { get; init; }

        public int CalculateNutritionBudgetCalls { get; private set; }
        public int CalculateNutritionCalls { get; private set; }
        public int BudgetCalls { get; private set; }
        public int ProviderCalls { get; private set; }

        public async Task<Result<AiProviderTokenBudget>> GetAnalyzeFoodImageTokenBudgetAsync(
            string imageUrl,
            string? userLanguage,
            string? description,
            string promptTemplate,
            CancellationToken cancellationToken, ProductImageAnalysis? product = null) {
            BudgetCalls++;
            if (BeforeVisionBudgetAsync is not null) {
                await BeforeVisionBudgetAsync(cancellationToken);
            }

            return AnalyzeFoodImageBudgetResult ?? Result.Success(DefaultBudget);
        }

        public Task<Result<OpenAiFoodClientResponse<FoodVisionModel>>> AnalyzeFoodImageAsync(
            string imageUrl,
            string? userLanguage,
            string? description,
            string promptTemplate,
            CancellationToken cancellationToken, ProductImageAnalysis? product = null) {
            ProviderCalls++;
            return Task.FromResult(AnalyzeFoodImageResult ?? Result.Success(new OpenAiFoodClientResponse<FoodVisionModel>(
                CreateVisionModel(),
                "vision",
                "test-model",
                AiTokenUsage.FromCounts(11, 7, 18))));
        }

        public async Task<Result<AiProviderTokenBudget>> GetParseFoodTextTokenBudgetAsync(
            string text,
            string? userLanguage,
            string promptTemplate,
            CancellationToken cancellationToken) {
            BudgetCalls++;
            if (BeforeVisionBudgetAsync is not null) {
                await BeforeVisionBudgetAsync(cancellationToken);
            }

            return ParseFoodTextBudgetResult ?? Result.Success(DefaultBudget);
        }

        public Task<Result<OpenAiFoodClientResponse<FoodVisionModel>>> ParseFoodTextAsync(
            string text,
            string? userLanguage,
            string promptTemplate,
            CancellationToken cancellationToken) {
            ProviderCalls++;
            return Task.FromResult(ParseFoodTextResult ?? Result.Success(new OpenAiFoodClientResponse<FoodVisionModel>(
                CreateVisionModel(),
                "text-parse",
                "test-model",
                AiTokenUsage.FromCounts(11, 7, 18))));
        }

        public async Task<Result<AiProviderTokenBudget>> GetCalculateNutritionTokenBudgetAsync(
            IReadOnlyList<FoodVisionItemModel> items,
            string promptTemplate,
            CancellationToken cancellationToken) {
            CalculateNutritionBudgetCalls++;
            BudgetCalls++;
            if (BeforeCalculateNutritionBudgetAsync is not null) {
                await BeforeCalculateNutritionBudgetAsync(cancellationToken);
            }

            return CalculateNutritionBudgetResult ?? Result.Success(DefaultBudget);
        }

        public Task<Result<OpenAiFoodClientResponse<FoodNutritionModel>>> CalculateNutritionAsync(
            IReadOnlyList<FoodVisionItemModel> items,
            string promptTemplate,
            CancellationToken cancellationToken) {
            CalculateNutritionCalls++;
            ProviderCalls++;
            BeforeCalculateNutrition?.Invoke();
            return Task.FromResult(CalculateNutritionResult ?? Result.Success(new OpenAiFoodClientResponse<FoodNutritionModel>(
                new FoodNutritionModel(52m, 0.3m, 0.2m, 14m, 2.4m, 0m, [new FoodNutritionItemModel("Apple", 100, "g", 52m, 0.3m, 0.2m, 14m, 2.4m, 0m)]),
                "nutrition",
                "test-model",
                AiTokenUsage.FromCounts(11, 7, 18))));
        }
    }

    [ExcludeFromCodeCoverage]
    private sealed class RecordingAiQuotaRepository : IAiQuotaRepository {

        public AiQuotaReservationStatus ReserveStatus { get; init; } = AiQuotaReservationStatus.Acquired;
        public List<AiQuotaReservationRequest> Reservations { get; } = [];
        public List<AiQuotaUsage> Reconciliations { get; } = [];
        public List<string> Releases { get; } = [];
        public bool ReconcileTokenWasCanceled { get; private set; }

        public Task<AiQuotaReservationStatus> ReserveAsync(
            AiQuotaReservationRequest request,
            CancellationToken cancellationToken = default) {
            Reservations.Add(request);
            return Task.FromResult(ReserveStatus);
        }

        public Task ReconcileAsync(
            string requestId,
            AiQuotaUsage usage,
            CancellationToken cancellationToken = default) {
            ReconcileTokenWasCanceled = cancellationToken.IsCancellationRequested;
            Reconciliations.Add(usage);
            return Task.CompletedTask;
        }

        public Task ReleaseAsync(string requestId, CancellationToken cancellationToken = default) {
            Releases.Add(requestId);
            return Task.CompletedTask;
        }
    }

    private static IUserAiProfileReadService CreateUserAiProfileReadService(User? user = null, bool returnNull = false) {
        User resolvedUser = user ?? User.Create("ai-tests@example.com", "hash");
        bool hasAcceptedAiConsent = user is null || resolvedUser.AiConsentAcceptedAt is not null;
        IUserAiProfileReadService service = Substitute.For<IUserAiProfileReadService>();
        service
            .GetAiProfileAsync(Arg.Any<UserId>(), Arg.Any<CancellationToken>())
            .Returns(_ => {
                if (returnNull) {
                    return Task.FromResult(Result.Failure<UserAiProfileModel>(UserErrors.NotFound()));
                }

                if (!resolvedUser.IsActive || resolvedUser.DeletedAt is not null) {
                    return Task.FromResult(Result.Failure<UserAiProfileModel>(AuthenticationErrors.InvalidToken));
                }

                return Task.FromResult(Result.Success(new UserAiProfileModel(
                    resolvedUser.Id,
                    resolvedUser.Language,
                    resolvedUser.AiInputTokenLimit,
                    resolvedUser.AiOutputTokenLimit,
                    hasAcceptedAiConsent)));
            });

        return service;
    }

    [ExcludeFromCodeCoverage]
    private sealed class StubDateTimeProvider : TimeProvider {
        public override DateTimeOffset GetUtcNow() =>
            new(new DateTime(2026, 3, 28, 12, 0, 0, DateTimeKind.Utc));
    }

    [Theory]
    [InlineData("vision")]
    [InlineData("text-parse")]
    [InlineData("nutrition")]
    public async Task DraftOverride_StillRequiresConsent(string operation) {
        var user = User.Create("draft-no-consent@example.com", "hash");
        var client = new RecordingOpenAiFoodClient();
        var quota = new RecordingAiQuotaRepository();
        OpenAiFoodService service = CreateService(client, quota, user);
        var prompt = new AiPromptOverride("Draft prompt", "ru");
        Result result = operation switch {
            "vision" => await service.AnalyzeFoodImageAsync("data:image/png;base64,AA==", user.Id, description: null, RequestId, CancellationToken.None, prompt),
            "text-parse" => await service.ParseFoodTextAsync("apple", user.Id, RequestId, CancellationToken.None, prompt),
            _ => await service.CalculateNutritionAsync(CreateItems(), user.Id, RequestId, CancellationToken.None, prompt),
        };
        ResultAssert.Failure(result);
        Assert.Multiple(() => Assert.Equal("Ai.ConsentRequired", result.Error.Code),
            () => Assert.Equal(0, client.ProviderCalls), () => Assert.Empty(quota.Reservations));
    }

    [Fact]
    public async Task DraftOverride_UsesSelectedLocaleAndChargesNormalQuotaWithoutReadingSavedPrompt() {
        IOpenAiFoodClient client = Substitute.For<IOpenAiFoodClient>();
        client.GetParseFoodTextTokenBudgetAsync("apple", "ru", "Draft {{userText}}", Arg.Any<CancellationToken>())
            .Returns(Result.Success(new AiProviderTokenBudget(InputTokens: 10, MaximumOutputTokens: 20)));
        client.ParseFoodTextAsync("apple", "ru", "Draft {{userText}}", Arg.Any<CancellationToken>())
            .Returns(Result.Success(new OpenAiFoodClientResponse<FoodVisionModel>(new FoodVisionModel([]), "text-parse", "test-model",
                AiTokenUsage.FromCounts(inputTokens: 10, outputTokens: 5, totalTokens: 15))));
        var quota = new RecordingAiQuotaRepository();
        ISender prompts = Substitute.For<ISender>();
        var service = new OpenAiFoodService(client, quota, CreateUserAiProfileReadService(), new StubDateTimeProvider(), prompts);
        ResultAssert.Success(await service.ParseFoodTextAsync("apple", UserId.New(), RequestId, CancellationToken.None,
            new AiPromptOverride("Draft {{userText}}", "ru")));
        Assert.Multiple(() => Assert.Single(quota.Reservations), () => Assert.Single(quota.Reconciliations),
            () => Assert.Empty(prompts.ReceivedCalls()));
        await client.Received(1).ParseFoodTextAsync("apple", "ru", "Draft {{userText}}", Arg.Any<CancellationToken>());
    }

    [Fact]
    public async Task ProductLabel_UsesDedicatedSavedPromptForBudgetAndExecution() {
        IOpenAiFoodClient client = Substitute.For<IOpenAiFoodClient>();
        var product = new ProductImageAnalysis(["data:image/png;base64,BB=="]);
        client.GetAnalyzeFoodImageTokenBudgetAsync(Arg.Any<string>(), Arg.Any<string?>(), Arg.Any<string?>(), "Saved label prompt", Arg.Any<CancellationToken>(), product)
            .Returns(Result.Success(new AiProviderTokenBudget(InputTokens: 10, MaximumOutputTokens: 20)));
        client.AnalyzeFoodImageAsync(Arg.Any<string>(), Arg.Any<string?>(), Arg.Any<string?>(), "Saved label prompt", Arg.Any<CancellationToken>(), product)
            .Returns(Result.Success(new OpenAiFoodClientResponse<FoodVisionModel>(new FoodVisionModel([]), "vision", "test-model",
                AiTokenUsage.FromCounts(inputTokens: 10, outputTokens: 5, totalTokens: 15))));
        ISender prompts = Substitute.For<ISender>();
        prompts.Send(Arg.Is<ResolveAiPromptQuery>(query => string.Equals(query.Key, "product-label", StringComparison.Ordinal)), Arg.Any<CancellationToken>()).Returns("Saved label prompt");
        var quota = new RecordingAiQuotaRepository();
        var service = new OpenAiFoodService(client, quota, CreateUserAiProfileReadService(), new StubDateTimeProvider(), prompts);
        ResultAssert.Success(await service.AnalyzeFoodImageAsync("data:image/png;base64,AA==", UserId.New(), "label", RequestId, CancellationToken.None, product: product));
        await prompts.Received(1).Send(Arg.Is<ResolveAiPromptQuery>(query => string.Equals(query.Key, "product-label", StringComparison.Ordinal)), Arg.Any<CancellationToken>());
        await prompts.DidNotReceive().Send(Arg.Is<ResolveAiPromptQuery>(query => string.Equals(query.Key, "vision", StringComparison.Ordinal)), Arg.Any<CancellationToken>());
        Assert.Single(quota.Reservations);
        Assert.Single(quota.Reconciliations);
    }

    private static ISender CreatePromptSender() {
        ISender provider = Substitute.For<ISender>();
        provider
            .Send(Arg.Any<ResolveAiPromptQuery>(), Arg.Any<CancellationToken>())
            .Returns(call => Task.FromResult(call.ArgAt<ResolveAiPromptQuery>(0).Key));

        return provider;
    }
}
