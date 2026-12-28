using FoodDiary.Modules.Fasting.Domain.Enums;
using FoodDiary.Results;
using FoodDiary.Modules.Fasting.Application.Commands.StartFasting;
using FoodDiary.Modules.Fasting.Contracts.Read.Models;
using FoodDiary.Modules.Fasting.Domain.Entities.Tracking.Fasting;
using FoodDiary.Modules.Users.Domain.Entities;
using FoodDiary.Modules.Users.Domain.Contracts.ValueObjects.Ids;

namespace FoodDiary.Modules.Fasting.Application.Tests;

public partial class FastingFeatureTests {
    [Fact]
    public async Task StartFasting_WithValidData_CreatesSession() {
        var user = User.Create("user@example.com", "hash");
        var planRepo = new InMemoryFastingPlanRepository();
        var occurrenceRepo = new InMemoryFastingOccurrenceRepository();
        var handler = new StartFastingCommandHandler(planRepo, occurrenceRepo, CreateCurrentUserAccessService(user), new FixedDateTimeProvider(), Calendar());

        Result<FastingSessionModel> result = await handler.Handle(
            new StartFastingCommand(user.Id.Value, "Fast16Eat8", PlanType: null, PlannedDurationHours: null, CyclicFastDays: null, CyclicEatDays: null, CyclicEatDayFastHours: null, CyclicEatDayEatingWindowHours: null, Notes: null), CancellationToken.None);

        ResultAssert.Success(result);
        Assert.Equal("Fast16Eat8", result.Value.Protocol);
        Assert.Equal(16, result.Value.InitialPlannedDurationHours);
        Assert.Equal(0, result.Value.AddedDurationHours);
        Assert.Equal(16, result.Value.PlannedDurationHours);
        Assert.False(result.Value.IsCompleted);
        Assert.Equal("Active", result.Value.Status);
    }

    [Fact]
    public async Task StartFasting_WithCustomIntermittent_CreatesSession() {
        var user = User.Create("user@example.com", "hash");
        var planRepo = new InMemoryFastingPlanRepository();
        var occurrenceRepo = new InMemoryFastingOccurrenceRepository();
        var handler = new StartFastingCommandHandler(planRepo, occurrenceRepo, CreateCurrentUserAccessService(user), new FixedDateTimeProvider(), Calendar());

        Result<FastingSessionModel> result = await handler.Handle(
            new StartFastingCommand(user.Id.Value, "CustomIntermittent", PlanType: null, 17, CyclicFastDays: null, CyclicEatDays: null, CyclicEatDayFastHours: null, CyclicEatDayEatingWindowHours: null, Notes: null), CancellationToken.None);

        ResultAssert.Success(result);
        Assert.Equal("CustomIntermittent", result.Value.Protocol);
        Assert.Equal(17, result.Value.InitialPlannedDurationHours);
        Assert.Equal(17, result.Value.PlannedDurationHours);
        Assert.Equal("Active", result.Value.Status);
    }

    [Fact]
    public async Task StartFasting_WithExtendedProtocol_CreatesFastDaySession() {
        var user = User.Create("extended-start@example.com", "hash");
        var planRepo = new InMemoryFastingPlanRepository();
        var occurrenceRepo = new InMemoryFastingOccurrenceRepository();
        var handler = new StartFastingCommandHandler(planRepo, occurrenceRepo, CreateCurrentUserAccessService(user), new FixedDateTimeProvider(), Calendar());

        Result<FastingSessionModel> result = await handler.Handle(
            new StartFastingCommand(user.Id.Value, "Fast36", PlanType: null, PlannedDurationHours: null, CyclicFastDays: null, CyclicEatDays: null, CyclicEatDayFastHours: null, CyclicEatDayEatingWindowHours: null, "extended notes"),
            CancellationToken.None);

        ResultAssert.Success(result);
        Assert.Equal("Fast36", result.Value.Protocol);
        Assert.Equal("Extended", result.Value.PlanType);
        Assert.Equal("FastDay", result.Value.OccurrenceKind);
        Assert.Equal(36, result.Value.InitialPlannedDurationHours);
        Assert.Equal("extended notes", result.Value.Notes);
        Assert.Single(planRepo.StoredPlans);
        Assert.Single(occurrenceRepo.StoredOccurrences);
    }

    [Theory]
    [InlineData(0)]
    [InlineData(24)]
    [InlineData(30)]
    public async Task StartFasting_WithInvalidCustomIntermittentDuration_ReturnsFailure(int duration) {
        var user = User.Create("user@example.com", "hash");
        var planRepo = new InMemoryFastingPlanRepository();
        var occurrenceRepo = new InMemoryFastingOccurrenceRepository();
        var handler = new StartFastingCommandHandler(planRepo, occurrenceRepo, CreateCurrentUserAccessService(user), new FixedDateTimeProvider(), Calendar());

        Result<FastingSessionModel> result = await handler.Handle(
            new StartFastingCommand(user.Id.Value, "CustomIntermittent", PlanType: null, duration, CyclicFastDays: null, CyclicEatDays: null, CyclicEatDayFastHours: null, CyclicEatDayEatingWindowHours: null, Notes: null), CancellationToken.None);

        ResultAssert.Failure(result);
    }

    [Fact]
    public async Task StartFasting_WhenAlreadyActive_ReturnsFailure() {
        var user = User.Create("user@example.com", "hash");
        var existingPlan = FastingPlan.CreateIntermittent(user.Id, FastingProtocol.Fast16Eat8, 16, 8, FixedNow);
        var planRepo = new InMemoryFastingPlanRepository(active: existingPlan);
        var occurrenceRepo = new InMemoryFastingOccurrenceRepository();
        var handler = new StartFastingCommandHandler(planRepo, occurrenceRepo, CreateCurrentUserAccessService(user), new FixedDateTimeProvider(), Calendar());

        Result<FastingSessionModel> result = await handler.Handle(
            new StartFastingCommand(user.Id.Value, "Fast18Eat6", PlanType: null, PlannedDurationHours: null, CyclicFastDays: null, CyclicEatDays: null, CyclicEatDayFastHours: null, CyclicEatDayEatingWindowHours: null, Notes: null), CancellationToken.None);

        ResultAssert.Failure(result);
        Assert.Contains("AlreadyActive", result.Error.Code, StringComparison.Ordinal);
    }

    [Fact]
    public async Task StartFasting_WithInvalidProtocol_ReturnsFailure() {
        var user = User.Create("user@example.com", "hash");
        var handler = new StartFastingCommandHandler(
            new InMemoryFastingPlanRepository(), new InMemoryFastingOccurrenceRepository(), CreateCurrentUserAccessService(user), new FixedDateTimeProvider(), Calendar());

        Result<FastingSessionModel> result = await handler.Handle(
            new StartFastingCommand(user.Id.Value, "InvalidProtocol", PlanType: null, PlannedDurationHours: null, CyclicFastDays: null, CyclicEatDays: null, CyclicEatDayFastHours: null, CyclicEatDayEatingWindowHours: null, Notes: null), CancellationToken.None);

        ResultAssert.Failure(result);
    }

    [Fact]
    public async Task StartFasting_WithMissingProtocol_ReturnsFailure() {
        var user = User.Create("missing-protocol@example.com", "hash");
        var handler = new StartFastingCommandHandler(
            new InMemoryFastingPlanRepository(),
            new InMemoryFastingOccurrenceRepository(),
            CreateCurrentUserAccessService(user),
            new FixedDateTimeProvider(), Calendar());

        Result<FastingSessionModel> result = await handler.Handle(
            new StartFastingCommand(user.Id.Value, Protocol: null, PlanType: null, PlannedDurationHours: null, CyclicFastDays: null, CyclicEatDays: null, CyclicEatDayFastHours: null, CyclicEatDayEatingWindowHours: null, Notes: null),
            CancellationToken.None);

        ResultAssert.Failure(result);
        Assert.Equal("Fasting.InvalidProtocol", result.Error.Code);
    }

    [Theory]
    [InlineData("   ", "Intermittent")]
    [InlineData("not-a-protocol", "Intermittent")]
    [InlineData("Fast16Eat8", "999")]
    [InlineData("not-a-protocol", "Extended")]
    [InlineData("Fast16Eat8", "Extended")]
    public async Task StartFasting_InvalidProtocolOrPlanType_ReturnsInvalidProtocolWithoutSaving(string protocol, string planType) {
        User user = CreateUser(UserId.New());
        var planRepo = new InMemoryFastingPlanRepository();
        var occurrenceRepo = new InMemoryFastingOccurrenceRepository();
        var handler = new StartFastingCommandHandler(
            planRepo,
            occurrenceRepo,
            CreateCurrentUserAccessService(user),
            new FixedDateTimeProvider(), Calendar());

        Result<FastingSessionModel> result = await handler.Handle(
            new StartFastingCommand(user.Id.Value, protocol, planType, PlannedDurationHours: null, CyclicFastDays: null, CyclicEatDays: null, CyclicEatDayFastHours: null, CyclicEatDayEatingWindowHours: null, Notes: null),
            CancellationToken.None);

        ResultAssert.Failure(result);
        Assert.Equal("Fasting.InvalidProtocol", result.Error.Code);
        Assert.Empty(planRepo.StoredPlans);
        Assert.Empty(occurrenceRepo.StoredOccurrences);
    }

    [Fact]
    public async Task StartFasting_WithInvalidPlanType_ReturnsFailure() {
        var user = User.Create("user@example.com", "hash");
        var planRepo = new InMemoryFastingPlanRepository();
        var occurrenceRepo = new InMemoryFastingOccurrenceRepository();
        var handler = new StartFastingCommandHandler(
            planRepo,
            occurrenceRepo,
            CreateCurrentUserAccessService(user),
            new FixedDateTimeProvider(), Calendar());

        Result<FastingSessionModel> result = await handler.Handle(
            new StartFastingCommand(user.Id.Value, "Fast16Eat8", "InvalidPlanType", PlannedDurationHours: null, CyclicFastDays: null, CyclicEatDays: null, CyclicEatDayFastHours: null, CyclicEatDayEatingWindowHours: null, Notes: null),
            CancellationToken.None);

        ResultAssert.Failure(result);
        Assert.Empty(planRepo.StoredPlans);
        Assert.Empty(occurrenceRepo.StoredOccurrences);
    }

    [Fact]
    public async Task StartFasting_WithDeletedUser_ReturnsAccountDeleted() {
        User user = CreateUser(UserId.New());
        user.DeleteAccount(FixedNow);
        var planRepo = new InMemoryFastingPlanRepository();
        var occurrenceRepo = new InMemoryFastingOccurrenceRepository();
        var handler = new StartFastingCommandHandler(
            planRepo,
            occurrenceRepo,
            CreateCurrentUserAccessService(user),
            new FixedDateTimeProvider(), Calendar());

        Result<FastingSessionModel> result = await handler.Handle(
            new StartFastingCommand(user.Id.Value, "Fast16Eat8", PlanType: null, PlannedDurationHours: null, CyclicFastDays: null, CyclicEatDays: null, CyclicEatDayFastHours: null, CyclicEatDayEatingWindowHours: null, Notes: null),
            CancellationToken.None);

        ResultAssert.Failure(result);
        Assert.Equal("Authentication.AccountDeleted", result.Error.Code);
        Assert.Empty(planRepo.StoredPlans);
        Assert.Empty(occurrenceRepo.StoredOccurrences);
    }

    [Fact]
    public async Task StartFasting_WithNullUserId_ReturnsFailure() {
        var handler = new StartFastingCommandHandler(
            new InMemoryFastingPlanRepository(), new InMemoryFastingOccurrenceRepository(), CreateCurrentUserAccessService(user: null), new FixedDateTimeProvider(), Calendar());

        Result<FastingSessionModel> result = await handler.Handle(
            new StartFastingCommand(UserId: null, "Fast16Eat8", PlanType: null, PlannedDurationHours: null, CyclicFastDays: null, CyclicEatDays: null, CyclicEatDayFastHours: null, CyclicEatDayEatingWindowHours: null, Notes: null), CancellationToken.None);

        ResultAssert.Failure(result);
    }

    [Fact]
    public async Task StartFasting_WithCyclicPlan_CreatesCyclicSession() {
        var user = User.Create("user@example.com", "hash");
        var planRepo = new InMemoryFastingPlanRepository();
        var occurrenceRepo = new InMemoryFastingOccurrenceRepository();
        var handler = new StartFastingCommandHandler(planRepo, occurrenceRepo, CreateCurrentUserAccessService(user), new FixedDateTimeProvider(), Calendar());

        Result<FastingSessionModel> result = await handler.Handle(
            new StartFastingCommand(user.Id.Value, Protocol: null, "Cyclic", PlannedDurationHours: null, 1, 3, 16, 8, Notes: null), CancellationToken.None);

        ResultAssert.Success(result);
        Assert.Equal("Cyclic", result.Value.PlanType);
        Assert.Equal("FastDay", result.Value.OccurrenceKind);
        Assert.Equal(1, result.Value.CyclicFastDays);
        Assert.Equal(3, result.Value.CyclicEatDays);
    }

    [Fact]
    public async Task StartFasting_WithInvalidCyclicDays_ReturnsInvalidProtocol() {
        User user = CreateUser(UserId.New());
        var planRepo = new InMemoryFastingPlanRepository();
        var occurrenceRepo = new InMemoryFastingOccurrenceRepository();
        var handler = new StartFastingCommandHandler(
            planRepo,
            occurrenceRepo,
            CreateCurrentUserAccessService(user),
            new FixedDateTimeProvider(), Calendar());

        Result<FastingSessionModel> result = await handler.Handle(
            new StartFastingCommand(user.Id.Value, Protocol: null, "Cyclic", PlannedDurationHours: null, 0, 3, 16, 8, Notes: null),
            CancellationToken.None);

        ResultAssert.Failure(result);
        Assert.Equal("Fasting.InvalidProtocol", result.Error.Code);
        Assert.Empty(planRepo.StoredPlans);
        Assert.Empty(occurrenceRepo.StoredOccurrences);
    }

    [Theory]
    [InlineData("Fast16Eat8", "Intermittent")]
    [InlineData("Fast36", "Extended")]
    [InlineData(null, "Cyclic")]
    public async Task StartEarlier_UsesUserDateWithoutReplayingOldRemindersAsync(string? protocol, string planType) {
        var owner = UserId.New();
        DateTime start = FixedNow.AddHours(-44);
        var plans = new InMemoryFastingPlanRepository(lastEndUtc: start);
        var occurrences = new InMemoryFastingOccurrenceRepository();
        var zone = TimeZoneInfo.FindSystemTimeZoneById("Asia/Tokyo");
        var handler = new StartFastingCommandHandler(plans, occurrences, CreateCurrentUserAccessService(owner),
            new FixedDateTimeProvider(), Calendar(zone));

        Result<FastingSessionModel> result = await handler.Handle(
            new StartFastingCommand(owner.Value, protocol, planType, PlannedDurationHours: null, CyclicFastDays: null,
                CyclicEatDays: null, CyclicEatDayFastHours: null, CyclicEatDayEatingWindowHours: null, Notes: null, StartedAtUtc: start),
            CancellationToken.None);

        ResultAssert.Success(result);
        FastingOccurrence row = Assert.Single(occurrences.StoredOccurrences);
        FastingPlan plan = Assert.Single(plans.StoredPlans);
        Assert.Equal(start, row.StartedAtUtc);
        Assert.Equal(start, plan.StartedAtUtc);
        Assert.Equal(FixedNow, row.NotificationsProcessedThroughUtc);
        if (string.Equals(planType, "Cyclic", StringComparison.Ordinal)) {
            Assert.Equal(FixedNow.Date.AddDays(-1), plan.CyclicAnchorDateUtc);
        }
    }

    [Theory]
    [InlineData(1, "Fasting.InvalidStartTime")]
    [InlineData(-46, "Fasting.InvalidStartTime")]
    [InlineData(-49, "Fasting.InvalidStartTime")]
    [InlineData(-3, "Fasting.StartTimeOverlap")]
    public async Task StartEarlier_InvalidTimeLeavesHistoryUnchangedAsync(int offset, string expected) {
        var owner = UserId.New();
        var plans = new InMemoryFastingPlanRepository(lastEndUtc: FixedNow.AddHours(-2));
        var occurrences = new InMemoryFastingOccurrenceRepository();
        var handler = new StartFastingCommandHandler(plans, occurrences, CreateCurrentUserAccessService(owner),
            new FixedDateTimeProvider(), Calendar(TimeZoneInfo.FindSystemTimeZoneById("Asia/Tokyo")));

        Result<FastingSessionModel> result = await handler.Handle(
            new StartFastingCommand(owner.Value, "Fast16Eat8", PlanType: null, PlannedDurationHours: null, CyclicFastDays: null,
                CyclicEatDays: null, CyclicEatDayFastHours: null, CyclicEatDayEatingWindowHours: null, Notes: null, StartedAtUtc: FixedNow.AddHours(offset)),
            CancellationToken.None);

        Assert.Equal(expected, result.Error.Code);
        Assert.Empty(plans.StoredPlans);
        Assert.Empty(occurrences.StoredOccurrences);
    }
}
