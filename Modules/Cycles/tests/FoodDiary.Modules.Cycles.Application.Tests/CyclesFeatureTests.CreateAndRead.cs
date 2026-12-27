using System.Globalization;
using FoodDiary.Modules.Users.Access.Contracts.Common;
using FoodDiary.Modules.Users.Contracts.Common;
using FluentValidation.Results;
using FoodDiary.Modules.Cycles.Application.Commands.ConfirmPeriodStart;
using FoodDiary.Modules.Cycles.Domain.Entities;
using FoodDiary.Modules.Cycles.Domain.Contracts.Enums;
using FoodDiary.Results;
using FoodDiary.Modules.Cycles.Application.Commands.CreateCycle;
using FoodDiary.Modules.Cycles.Contracts.Models;
using FoodDiary.Modules.Cycles.Application.Queries.GetCurrentCycle;
using FoodDiary.Modules.Cycles.Contracts.Queries.GetCurrentCycle;
using FoodDiary.Modules.Users.Domain.Entities;

namespace FoodDiary.Modules.Cycles.Application.Tests;

public partial class CyclesFeatureTests {

    [Theory]
    [InlineData("Europe/Moscow", "2026-03-25T21:30:00Z")]
    [InlineData("America/Los_Angeles", "2026-03-27T01:30:00Z")]
    [InlineData("Asia/Kathmandu", "2026-03-25T18:30:00Z")]
    public async Task ConfirmAndRead_UseProfileDateUnlessDashboardSpecifiesAnotherDay(string zone, string instant) {
        var user = User.Create("profile-calendar@example.com", "hash");
        DateOnly start = new(2026, 1, 1);
        var profile = CycleProfile.Create(user.Id, start);
        foreach (int offset in (int[])[0, 28, 56]) {
            profile.ConfirmPeriodStart(start.AddDays(offset));
        }
        TimeProvider clock = Substitute.For<TimeProvider>();
        clock.GetUtcNow().Returns(DateTimeOffset.Parse(instant, CultureInfo.InvariantCulture));
        IUserLocalDayReader calendar = CreateCalendar(clock, zone);
        var repository = new InMemoryCycleRepository(profile);
        ICurrentUserAccessService access = CreateCurrentUserAccessService(user);
        var confirm = new ConfirmPeriodStartCommandHandler(repository, access, calendar, clock);
        var read = new GetCurrentCycleQueryHandler(repository, access, calendar, clock);
        var today = new DateOnly(2026, 3, 26);
        CycleModel saved = ResultAssert.Success(await confirm.Handle(
            new ConfirmPeriodStartCommand(user.Id.Value, profile.Id.Value, today), CancellationToken.None));
        CycleModel current = Assert.IsType<CycleModel>(ResultAssert.Success(await read.Handle(
            new GetCurrentCycleQuery(user.Id.Value), CancellationToken.None)));
        CycleModel yesterday = Assert.IsType<CycleModel>(ResultAssert.Success(await read.Handle(
            new GetCurrentCycleQuery(user.Id.Value, today.AddDays(-1)), CancellationToken.None)));

        Assert.Equal(new DateOnly(2026, 4, 21), saved.Predictions?.NextPeriodStartFrom);
        Assert.Equal(saved.Predictions?.NextPeriodStartFrom, current.Predictions?.NextPeriodStartFrom);
        Assert.Null(yesterday.Predictions?.NextPeriodStartFrom);
    }

    [Fact]
    public async Task GetCurrentCycleQueryHandler_WithInjectedClock_UsesThatDateForPrediction() {
        var user = User.Create("cycle-fixed-clock@example.com", "hash");
        DateOnly start = new(2026, 1, 1);
        var profile = CycleProfile.Create(user.Id, start);
        foreach (int offset in (int[])[0, 28, 56, 84]) {
            profile.ConfirmPeriodStart(start.AddDays(offset));
        }
        TimeProvider clock = Substitute.For<TimeProvider>();
        clock.GetUtcNow().Returns(new DateTimeOffset(2026, 4, 1, 0, 0, 0, TimeSpan.Zero));
        var handler = new GetCurrentCycleQueryHandler(
            new InMemoryCycleRepository(profile), CreateCurrentUserAccessService(user), CreateCalendar(clock), clock);

        Result<CycleModel?> result = await handler.Handle(new GetCurrentCycleQuery(user.Id.Value), CancellationToken.None);

        CycleModel model = Assert.IsType<CycleModel>(ResultAssert.Success(result));
        CyclePredictionsModel predictions = Assert.IsType<CyclePredictionsModel>(model.Predictions);
        Assert.Multiple(
            () => Assert.Equal(new DateOnly(2026, 4, 21), predictions.NextPeriodStartFrom),
            () => Assert.Equal(new DateOnly(2026, 4, 25), predictions.NextPeriodStartTo));
        clock.Received().GetUtcNow();
    }

    [Fact]
    public async Task GetCurrentCycleQueryHandler_UsesExplicitLocalDateInsteadOfUtcToday() {
        var user = User.Create("cycle-local-date@example.com", "hash");
        var start = new DateOnly(2026, 1, 1);
        var profile = CycleProfile.Create(user.Id, start);
        foreach (int offset in (int[])[0, 28, 56, 84]) {
            profile.ConfirmPeriodStart(start.AddDays(offset));
        }
        TimeProvider clock = Substitute.For<TimeProvider>();
        profile.UpsertFactor(CycleFactorType.HormonalContraception, new DateOnly(2026, 4, 26), endDate: null, notes: null);
        clock.GetUtcNow().Returns(new DateTimeOffset(2026, 4, 25, 21, 0, 0, TimeSpan.Zero));
        var handler = new GetCurrentCycleQueryHandler(new InMemoryCycleRepository(profile), CreateCurrentUserAccessService(user), CreateCalendar(clock), clock);
        CycleModel local = Assert.IsType<CycleModel>(ResultAssert.Success(await handler.Handle(new GetCurrentCycleQuery(user.Id.Value, new DateOnly(2026, 4, 26)), CancellationToken.None)));
        CycleModel utc = Assert.IsType<CycleModel>(ResultAssert.Success(await handler.Handle(new GetCurrentCycleQuery(user.Id.Value), CancellationToken.None)));
        Assert.Equal(new DateOnly(2026, 4, 25), Assert.IsType<CyclePredictionsModel>(utc.Predictions).NextPeriodStartTo);
        CyclePredictionsModel paused = Assert.IsType<CyclePredictionsModel>(local.Predictions);
        Assert.Null(paused.NextPeriodStartTo);
        Assert.Contains("prediction_paused_by_state", paused.ReasonCodes, StringComparer.Ordinal);
    }

    [Fact]
    public async Task CreateCycleCommandValidator_WithInvalidLength_Fails() {
        var validator = new CreateCycleCommandValidator();
        var command = new CreateCycleCommand(
            Guid.NewGuid(),
            DateOnly.FromDateTime(DateTime.UtcNow),
            (int)CycleTrackingMode.PeriodTracking,
            AverageCycleLength: 10,
            AveragePeriodLength: 20,
            LutealLength: 20,
            IsRegular: false,
            IsOnboardingComplete: false,
            ShowFertilityEstimates: false,
            DiscreetNotifications: true,
            Notes: null);

        ValidationResult result = await validator.ValidateAsync(command);

        Assert.False(result.IsValid);
    }

    [Fact]
    public async Task CreateCycleCommandHandler_WithDeletedUser_ReturnsAccountDeleted() {
        var user = User.Create("deleted-cycle@example.com", "hash");
        user.MarkDeleted(DateTime.UtcNow);
        var handler = new CreateCycleCommandHandler(new NoopCycleRepository(), CreateCurrentUserAccessService(user), CreateCalendar(), TimeProvider.System);

        Result<CycleModel> result = await handler.Handle(CreateCommand(user.Id.Value), CancellationToken.None);

        ResultAssert.Failure(result);
        Assert.Equal("Authentication.AccountDeleted", result.Error.Code);
    }

    [Fact]
    public async Task CreateCycleCommandHandler_WithEmptyUserId_ReturnsInvalidToken() {
        var handler = new CreateCycleCommandHandler(
            new NoopCycleRepository(),
            CreateCurrentUserAccessService(User.Create("cycle-create-empty-user@example.com", "hash")), CreateCalendar(), TimeProvider.System);

        Result<CycleModel> result = await handler.Handle(CreateCommand(Guid.Empty), CancellationToken.None);

        ResultAssert.Failure(result);
        Assert.Equal("Authentication.InvalidToken", result.Error.Code);
    }

    [Fact]
    public async Task CreateCycleCommandHandler_WithoutExplicitConsent_ReturnsValidationFailure() {
        var user = User.Create("cycle-create-consent@example.com", "hash");
        var handler = new CreateCycleCommandHandler(new NoopCycleRepository(), CreateCurrentUserAccessService(user), CreateCalendar(), TimeProvider.System);
        CreateCycleCommand command = CreateCommand(user.Id.Value) with { CycleTrackingConsentGranted = false };

        Result<CycleModel> result = await handler.Handle(command, CancellationToken.None);

        ResultAssert.Failure(result);
        Assert.Equal("Validation.Invalid", result.Error.Code);
    }

    [Fact]
    public async Task CreateCycleCommandHandler_ForNewProfile_AppliesOptionalConsents() {
        var user = User.Create("cycle-create-new@example.com", "hash");
        var repository = new NoopCycleRepository();
        var handler = new CreateCycleCommandHandler(repository, CreateCurrentUserAccessService(user), CreateCalendar(), TimeProvider.System);
        CreateCycleCommand command = CreateCommand(user.Id.Value) with {
            CycleTrackingConsentGranted = true,
            NutritionInsightsConsentGranted = true,
            FertilitySignalsConsentGranted = true,
        };

        Result<CycleModel> result = await handler.Handle(command, CancellationToken.None);

        CycleModel model = ResultAssert.Success(result);
        IReadOnlyCollection<CycleConsentModel> consents = Assert.IsAssignableFrom<IReadOnlyCollection<CycleConsentModel>>(model.Consents);
        Assert.Multiple(
            () => Assert.Contains(consents, consent => consent.Purpose == CycleConsentPurpose.NutritionInsights),
            () => Assert.Contains(consents, consent => consent.Purpose == CycleConsentPurpose.FertilitySignals));
    }

    [Fact]
    public async Task CreateCycleCommandHandler_WhenCurrentProfileExists_RejectsCreationWithoutChangingProfile() {
        var user = User.Create("cycle-create-existing@example.com", "hash");
        var profile = CycleProfile.Create(
            user.Id,
            new DateOnly(2026, 4, 1),
            notes: "old");
        var repository = new InMemoryCycleRepository(profile);
        var handler = new CreateCycleCommandHandler(repository, CreateCurrentUserAccessService(user), CreateCalendar(), TimeProvider.System);

        Result<CycleModel> result = await handler.Handle(
            new CreateCycleCommand(
                user.Id.Value,
                new DateOnly(2026, 4, 10),
                (int)CycleTrackingMode.TryingToConceive,
                AverageCycleLength: 30,
                AveragePeriodLength: 4,
                LutealLength: 13,
                IsRegular: true,
                IsOnboardingComplete: true,
                ShowFertilityEstimates: true,
                DiscreetNotifications: false,
                Notes: " updated ",
                CycleTrackingConsentGranted: true),
            CancellationToken.None);

        ResultAssert.Failure(result);
        Assert.Equal("Cycle.ProfileAlreadyExists", result.Error.Code);
        Assert.Equal("old", profile.Notes);
        Assert.False(repository.WasUpdated);
    }

    [Fact]
    public async Task GetCurrentCycleQueryHandler_WithDeletedUser_ReturnsAccountDeleted() {
        var user = User.Create("cycle-current-deleted@example.com", "hash");
        user.MarkDeleted(DateTime.UtcNow);
        GetCurrentCycleQueryHandler handler = CreateCurrentCycleHandler(
            new NoopCycleRepository(),
            CreateCurrentUserAccessService(user));

        Result<CycleModel?> result = await handler.Handle(new GetCurrentCycleQuery(user.Id.Value), CancellationToken.None);

        ResultAssert.Failure(result);
        Assert.Equal("Authentication.AccountDeleted", result.Error.Code);
    }

    [Fact]
    public async Task GetCurrentCycleQueryHandler_WithEmptyUserId_ReturnsInvalidToken() {
        GetCurrentCycleQueryHandler handler = CreateCurrentCycleHandler(
            new NoopCycleRepository(),
            CreateCurrentUserAccessService(User.Create("cycle-current-empty@example.com", "hash")));

        Result<CycleModel?> result = await handler.Handle(new GetCurrentCycleQuery(Guid.Empty), CancellationToken.None);

        ResultAssert.Failure(result);
        Assert.Equal("Authentication.InvalidToken", result.Error.Code);
    }
}
