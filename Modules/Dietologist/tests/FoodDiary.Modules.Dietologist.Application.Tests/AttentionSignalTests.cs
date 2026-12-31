using System.Globalization;
using FluentValidation.TestHelper;
using FoodDiary.Audit.Contracts.Audit.Common;
using FoodDiary.Audit.Contracts.Audit.Models;
using FoodDiary.Authentication.Contracts.Authentication.Common;
using FoodDiary.Modules.Dietologist.Application.Abstractions.Common;
using FoodDiary.Modules.Dietologist.Application.Abstractions.Models;
using FoodDiary.Modules.Dietologist.Application.AttentionSignals;
using FoodDiary.Modules.Dietologist.Application.AttentionSignals.Commands.SetAttentionSignalState;
using FoodDiary.Modules.Dietologist.Application.AttentionSignals.Models;
using FoodDiary.Modules.Dietologist.Application.AttentionSignals.Queries.GetAttentionSignals;
using FoodDiary.Modules.Dietologist.Application.Common;
using FoodDiary.Modules.Dietologist.Application.Models;
using FoodDiary.Modules.Dietologist.Contracts.Models;
using FoodDiary.Modules.Dietologist.Domain.Enums;
using FoodDiary.Modules.Users.Application.Common;
using FoodDiary.Modules.Users.Domain.Contracts.Enums;
using FoodDiary.Modules.Users.Domain.Contracts.ValueObjects.Ids;
using FoodDiary.Modules.Users.Domain.Entities;
using FoodDiary.Results;

#pragma warning disable MA0003

namespace FoodDiary.Modules.Dietologist.Application.Tests;

[ExcludeFromCodeCoverage]
public sealed class AttentionSignalTests {
    private static readonly DateTime UtcNow = new(2026, 7, 25, 12, 0, 0, DateTimeKind.Utc);

    [Fact]
    public async Task GetAttentionSignals_WhenCurrentUserAccessFails_ReturnsFailure() {
        IUserContextService userContext = Substitute.For<IUserContextService>();
        userContext.EnsureCanAccessAsync(Arg.Any<UserId>(), Arg.Any<CancellationToken>())
            .Returns(AuthenticationErrors.InvalidToken);
        GetAttentionSignalsQueryHandler handler = CreateQueryHandler(userContext: userContext);

        Result<IReadOnlyList<AttentionSignalModel>> result = await handler.Handle(
            CreateQuery(UserId.New().Value),
            CancellationToken.None);

        ResultAssert.Failure(result);
        Assert.Equal(AuthenticationErrors.InvalidToken.Code, result.Error.Code);
    }

    [Fact]
    public async Task GetAttentionSignals_WhenClientLookupFails_ReturnsFailure() {
        var user = User.Create("dietologist@example.com", "hash");
        IDietologistInvitationReadService invitations = Substitute.For<IDietologistInvitationReadService>();
        invitations.GetMyClientsAsync(user.Id, Arg.Any<CancellationToken>())
            .Returns(Result.Failure<IReadOnlyList<ClientSummaryModel>>(DietologistErrors.AccessDenied));
        GetAttentionSignalsQueryHandler handler = CreateQueryHandler(invitations, userContext: CreateUserContext(user));

        Result<IReadOnlyList<AttentionSignalModel>> result = await handler.Handle(
            CreateQuery(user.Id.Value),
            CancellationToken.None);

        ResultAssert.Failure(result);
        Assert.Equal(DietologistErrors.AccessDenied.Code, result.Error.Code);
    }

    [Fact]
    public async Task GetAttentionSignals_CreatesAndOrdersAllSupportedSignals() {
        var user = User.Create("dietologist@example.com", "hash");
        ClientSummaryModel client = CreateClient(
            acceptedAtUtc: UtcNow.AddDays(-20),
            firstName: "Alex",
            lastName: "Client");
        GetAttentionSignalsQueryHandler handler = CreateQueryHandler(
            CreateInvitationService(user.Id, client),
            CreateMetricsService(new AttentionSignalMetricsReadModel(
                client.UserId, 2000, UtcNow.AddDays(-10),
                [new(UtcNow.AddDays(-1), 1000), new(UtcNow.AddDays(-2), 1000)],
                [new(UtcNow.AddDays(-8), 100), new(UtcNow, 90)])),
            userContext: CreateUserContext(user));

        Result<IReadOnlyList<AttentionSignalModel>> result = await handler.Handle(
            CreateQuery(user.Id.Value),
            CancellationToken.None);

        ResultAssert.Success(result);
        Assert.Collection(
            result.Value,
            signal => Assert.Multiple(
                () => Assert.Equal("MaterialWeightChange", signal.Type),
                () => Assert.Equal("High", signal.Severity),
                () => Assert.Equal("Alex Client", signal.ClientDisplayName)),
            signal => Assert.Multiple(
                () => Assert.Equal("CalorieTargetDeviation", signal.Type),
                () => Assert.Equal("High", signal.Severity)),
            signal => Assert.Multiple(
                () => Assert.Equal("DiaryInactivity", signal.Type),
                () => Assert.Equal("High", signal.Severity)));
    }

    [Theory]
    [InlineData(true, false, "DiaryInactivity")]
    [InlineData(false, true, "MaterialWeightChange")]
    [InlineData(false, false, null)]
    public async Task GetAttentionSignals_RespectsMealAndWeightSharingAtExactThresholds(
        bool shareMeals, bool shareWeight, string? expectedType) {
        var user = User.Create("dietologist@example.com", "hash");
        ClientSummaryModel client = CreateClient(
            UtcNow.AddDays(-20),
            permissions: CreatePermissions(shareMeals, statistics: false, weight: shareWeight));
        GetAttentionSignalsQueryHandler handler = CreateQueryHandler(
            CreateInvitationService(user.Id, client),
            CreateMetricsService(new AttentionSignalMetricsReadModel(
                client.UserId, 2000, UtcNow.AddDays(-3),
                [], [new(UtcNow.AddDays(-8), 100), new(UtcNow, 95)])),
            userContext: CreateUserContext(user));

        Result<IReadOnlyList<AttentionSignalModel>> result = await handler.Handle(
            CreateQuery(user.Id.Value),
            CancellationToken.None);

        ResultAssert.Success(result);
        if (expectedType is null) {
            Assert.Empty(result.Value);
        } else {
            AttentionSignalModel signal = Assert.Single(result.Value);
            Assert.Equal(expectedType, signal.Type);
            Assert.Equal("Medium", signal.Severity);
        }
    }

    [Fact]
    public async Task GetAttentionSignals_UsesEmailAndAcceptedDateWhenClientHasNoMealsOrName() {
        var user = User.Create("dietologist@example.com", "hash");
        ClientSummaryModel client = CreateClient(
            acceptedAtUtc: UtcNow.AddDays(-5),
            firstName: null,
            lastName: null,
            permissions: CreatePermissions(meals: true, statistics: false, weight: false));
        GetAttentionSignalsQueryHandler handler = CreateQueryHandler(
            CreateInvitationService(user.Id, client),
            CreateMetricsService(new AttentionSignalMetricsReadModel(client.UserId, 2000, null, [], [])),
            userContext: CreateUserContext(user));

        Result<IReadOnlyList<AttentionSignalModel>> result = await handler.Handle(
            CreateQuery(user.Id.Value) with { InactivityDays = 3 },
            CancellationToken.None);

        ResultAssert.Success(result);
        AttentionSignalModel signal = Assert.Single(result.Value);
        Assert.Multiple(
            () => Assert.Equal("client@example.com", signal.ClientDisplayName),
            () => Assert.Equal("InsufficientDiaryData", signal.Reason),
            () => Assert.Equal(client.AcceptedAtUtc, signal.DetectedAtUtc));
    }

    [Theory]
    [InlineData("dietologist.attention.acknowledged", null, false)]
    [InlineData("dietologist.attention.acknowledged", "2026-07-24T12:00:00.0000000Z", false)]
    [InlineData("dietologist.attention.snoozed", "2026-07-26T12:00:00.0000000Z", false)]
    [InlineData("dietologist.attention.snoozed", "2026-07-24T12:00:00.0000000Z", true)]
    [InlineData("dietologist.attention.snoozed", "2026-07-25T12:00:00.0000000Z", true)]
    [InlineData("dietologist.attention.snoozed", "2026-07-25T16:00:01+04:00", false)]
    [InlineData("dietologist.attention.snoozed", "2026-07-25T15:59:59+04:00", true)]
    [InlineData("dietologist.attention.snoozed", "not-a-date", true)]
    [InlineData("dietologist.attention.snoozed", "23:59", true)]
    [InlineData("dietologist.attention.snoozed", null, true)]
    [InlineData("dietologist.attention.unknown", "2026-07-26T12:00:00.0000000Z", true)]
    public async Task GetAttentionSignals_AppliesLatestSignalState(
        string action,
        string? metadata,
        bool expectedVisible) {
        var user = User.Create("dietologist@example.com", "hash");
        ClientSummaryModel client = CreateClient(
            acceptedAtUtc: UtcNow.AddDays(-5),
            permissions: CreatePermissions(meals: true, statistics: false, weight: false));
        string signalId = InactivityId(client);
        IAuditEntryReadService audits = Substitute.For<IAuditEntryReadService>();
        audits.GetLatestForTargetsAsync(user.Id.Value, "AttentionSignal", Arg.Any<IReadOnlyList<string>>(), Arg.Any<CancellationToken>())
            .Returns([
                new AuditEntryReadModel(
                    Guid.NewGuid(),
                    user.Id.Value,
                    client.UserId,
                    action,
                    "AttentionSignal",
                    signalId,
                    metadata,
                    UtcNow),
            ]);
        GetAttentionSignalsQueryHandler handler = CreateQueryHandler(
            CreateInvitationService(user.Id, client),
            CreateMetricsService(new AttentionSignalMetricsReadModel(client.UserId, 2000, null, [], [])),
            audits,
            CreateUserContext(user));

        Result<IReadOnlyList<AttentionSignalModel>> result = await handler.Handle(
            CreateQuery(user.Id.Value) with { InactivityDays = 3 },
            CancellationToken.None);

        ResultAssert.Success(result);
        Assert.Equal(expectedVisible, result.Value.Count == 1);
        await audits.Received(1).GetLatestForTargetsAsync(
            user.Id.Value,
            "AttentionSignal",
            Arg.Is<IReadOnlyList<string>>(ids => ids.Count == 1 && ids[0] == signalId),
            Arg.Any<CancellationToken>());
    }

    [Fact]
    public async Task GetAttentionSignals_ReadsOneBatchAndOnlyHonorsMatchingActorTypeAndExactId() {
        var user = User.Create("dietologist@example.com", "hash");
        ClientSummaryModel first = CreateClient(UtcNow.AddDays(-5));
        ClientSummaryModel second = CreateClient(UtcNow.AddDays(-6));
        string firstId = InactivityId(first);
        string secondId = InactivityId(second);
        using var cancellation = new CancellationTokenSource();
        IAuditEntryReadService audits = Substitute.For<IAuditEntryReadService>();
        audits.GetLatestForTargetsAsync(user.Id.Value, "AttentionSignal", Arg.Any<IReadOnlyList<string>>(), cancellation.Token)
            .Returns([
                Acknowledged(user.Id.Value, first.UserId, "AttentionSignal", firstId),
                Acknowledged(Guid.NewGuid(), second.UserId, "AttentionSignal", secondId),
                Acknowledged(user.Id.Value, second.UserId, "Other", secondId),
                Acknowledged(user.Id.Value, second.UserId, "AttentionSignal", secondId.ToUpperInvariant()),
                Acknowledged(user.Id.Value, second.UserId, "AttentionSignal", null),
            ]);
        GetAttentionSignalsQueryHandler handler = CreateQueryHandler(
            CreateInvitationService(user.Id, first, second),
            CreateMetricsService(
                new AttentionSignalMetricsReadModel(first.UserId, 2000, null, [], []),
                new AttentionSignalMetricsReadModel(second.UserId, 2000, null, [], [])),
            audits,
            CreateUserContext(user));

        Result<IReadOnlyList<AttentionSignalModel>> result = await handler.Handle(CreateQuery(user.Id.Value), cancellation.Token);

        ResultAssert.Success(result);
        Assert.Equal(secondId, Assert.Single(result.Value).Id);
        await audits.Received(1).GetLatestForTargetsAsync(
            user.Id.Value,
            "AttentionSignal",
            Arg.Is<IReadOnlyList<string>>(ids => ids.Count == 2 && ids[0] == firstId && ids[1] == secondId),
            cancellation.Token);

        static AuditEntryReadModel Acknowledged(Guid actor, Guid client, string targetType, string? id) =>
            new(Guid.NewGuid(), actor, client, "dietologist.attention.acknowledged", targetType, id, null, UtcNow);
    }

    [Fact]
    public async Task GetAttentionSignals_IgnoresMissingClientMetricsAndInsufficientData() {
        var user = User.Create("dietologist@example.com", "hash");
        ClientSummaryModel first = CreateClient(UtcNow.AddDays(-1));
        ClientSummaryModel second = CreateClient(UtcNow.AddDays(-1));
        IAuditEntryReadService audits = Substitute.For<IAuditEntryReadService>();
        GetAttentionSignalsQueryHandler handler = CreateQueryHandler(
            CreateInvitationService(user.Id, first, second),
            CreateMetricsService(new AttentionSignalMetricsReadModel(
                second.UserId, 0, null, [new(UtcNow, 100)], [new(UtcNow, 0)])),
            audits,
            userContext: CreateUserContext(user));

        Result<IReadOnlyList<AttentionSignalModel>> result = await handler.Handle(
            CreateQuery(user.Id.Value),
            CancellationToken.None);

        ResultAssert.Success(result);
        Assert.Empty(result.Value);
        Assert.Empty(audits.ReceivedCalls());
    }

    [Fact]
    public async Task GetAttentionSignals_DoesNotCreateSignalsBelowConfiguredThresholds() {
        var user = User.Create("dietologist@example.com", "hash");
        ClientSummaryModel first = CreateClient(
            UtcNow.AddDays(-1),
            permissions: CreatePermissions(meals: false, statistics: true, weight: true));
        ClientSummaryModel second = CreateClient(
            UtcNow.AddDays(-1),
            permissions: CreatePermissions(meals: false, statistics: true, weight: true));
        GetAttentionSignalsQueryHandler handler = CreateQueryHandler(
            CreateInvitationService(user.Id, first, second),
            CreateMetricsService(
                new AttentionSignalMetricsReadModel(
                    first.UserId, 2000, null,
                    [new(UtcNow, 1000)], [new(UtcNow.AddDays(-1), 100), new(UtcNow, 99)]),
                new AttentionSignalMetricsReadModel(
                    second.UserId, 2000, null,
                    [new(UtcNow, 2000), new(UtcNow.AddDays(-1), 1000)], [])),
            userContext: CreateUserContext(user));

        Result<IReadOnlyList<AttentionSignalModel>> result = await handler.Handle(
            CreateQuery(user.Id.Value),
            CancellationToken.None);

        ResultAssert.Success(result);
        Assert.Empty(result.Value);
    }

    [Theory]
    [InlineData(false)]
    [InlineData(true)]
    public async Task SetAttentionSignalState_Acknowledge_PreservesAuditMetadata(bool includeEnd) {
        DateTime? suppliedUntilUtc = includeEnd ? UtcNow.AddDays(-1) : null;
        var user = User.Create("dietologist@example.com", "hash");
        var clientId = UserId.New();
        IAuditEntryWriter writer = Substitute.For<IAuditEntryWriter>();
        var handler = new SetAttentionSignalStateCommandHandler(
            CreateActiveInvitationRepository(user.Id, clientId),
            writer,
            CreateUserContext(user),
            new FixedTimeProvider(UtcNow));

        Result result = await handler.Handle(
            new SetAttentionSignalStateCommand(user.Id.Value, clientId.Value, "signal", "Acknowledge", suppliedUntilUtc),
            CancellationToken.None);

        ResultAssert.Success(result);
        await writer.Received(1).AddAsync(
            user.Id,
            clientId.Value,
            "dietologist.attention.acknowledged",
            "AttentionSignal",
            "signal",
            suppliedUntilUtc?.ToString("O", CultureInfo.InvariantCulture),
            Arg.Any<CancellationToken>());
    }

    [Fact]
    public async Task SetAttentionSignalState_Snooze_WritesUtcMetadata() {
        var user = User.Create("dietologist@example.com", "hash");
        var clientId = UserId.New();
        IAuditEntryWriter writer = Substitute.For<IAuditEntryWriter>();
        var handler = new SetAttentionSignalStateCommandHandler(
            CreateActiveInvitationRepository(user.Id, clientId),
            writer,
            CreateUserContext(user),
            new FixedTimeProvider(UtcNow));
        DateTime localEnd = new(2026, 7, 26, 16, 0, 0, DateTimeKind.Local);

        Result result = await handler.Handle(
            new SetAttentionSignalStateCommand(user.Id.Value, clientId.Value, "signal", "snooze", localEnd),
            CancellationToken.None);

        ResultAssert.Success(result);
        await writer.Received(1).AddAsync(
            user.Id,
            clientId.Value,
            "dietologist.attention.snoozed",
            "AttentionSignal",
            "signal",
            localEnd.ToUniversalTime().ToString("O", CultureInfo.InvariantCulture),
            Arg.Any<CancellationToken>());
    }

    [Fact]
    public async Task SetAttentionSignalState_RejectsInvalidClientAccessAndPastSnooze() {
        var user = User.Create("dietologist@example.com", "hash");
        IAuditEntryWriter writer = Substitute.For<IAuditEntryWriter>();
        var handler = new SetAttentionSignalStateCommandHandler(
            Substitute.For<IDietologistInvitationReadModelRepository>(),
            writer,
            CreateUserContext(user),
            new FixedTimeProvider(UtcNow));

        Result emptyClient = await handler.Handle(
            new SetAttentionSignalStateCommand(user.Id.Value, Guid.Empty, "signal", "Acknowledge", null),
            CancellationToken.None);
        Result denied = await handler.Handle(
            new SetAttentionSignalStateCommand(user.Id.Value, Guid.NewGuid(), "signal", "Acknowledge", null),
            CancellationToken.None);
        var activeClient = UserId.New();
        IDietologistInvitationReadModelRepository active = CreateActiveInvitationRepository(user.Id, activeClient);
        var pastHandler = new SetAttentionSignalStateCommandHandler(
            active,
            writer,
            CreateUserContext(user),
            new FixedTimeProvider(UtcNow));
        Result past = await pastHandler.Handle(
            new SetAttentionSignalStateCommand(user.Id.Value, activeClient.Value, "signal", "Snooze", UtcNow),
            CancellationToken.None);

        Assert.Multiple(
            () => ResultAssert.Failure(emptyClient),
            () => ResultAssert.Failure(denied),
            () => ResultAssert.Failure(past));
        Assert.Empty(writer.ReceivedCalls());
    }

    [Theory]
    [InlineData("Later")]
    [InlineData("Snooze")]
    public async Task SetAttentionSignalState_RejectsInvalidActionOrMissingEndWithoutWritingHistory(string action) {
        var user = User.Create("dietologist@example.com", "hash");
        var clientId = UserId.New();
        IAuditEntryWriter writer = Substitute.For<IAuditEntryWriter>();
        var handler = new SetAttentionSignalStateCommandHandler(
            CreateActiveInvitationRepository(user.Id, clientId),
            writer,
            CreateUserContext(user),
            new FixedTimeProvider(UtcNow));

        Result result = await handler.Handle(
            new SetAttentionSignalStateCommand(user.Id.Value, clientId.Value, "signal", action, null),
            CancellationToken.None);

        ResultAssert.Failure(result);
        Assert.Empty(writer.ReceivedCalls());
    }

    [Fact]
    public async Task SetAttentionSignalState_WhenCurrentUserAccessFails_ReturnsFailure() {
        IUserContextService userContext = Substitute.For<IUserContextService>();
        userContext.EnsureCanAccessAsync(Arg.Any<UserId>(), Arg.Any<CancellationToken>())
            .Returns(AuthenticationErrors.InvalidToken);
        var handler = new SetAttentionSignalStateCommandHandler(
            Substitute.For<IDietologistInvitationReadModelRepository>(),
            Substitute.For<IAuditEntryWriter>(),
            userContext,
            new FixedTimeProvider(UtcNow));

        Result result = await handler.Handle(
            new SetAttentionSignalStateCommand(Guid.NewGuid(), Guid.NewGuid(), "signal", "Acknowledge", null),
            CancellationToken.None);

        ResultAssert.Failure(result, AuthenticationErrors.InvalidToken.Code);
    }

    [Fact]
    public void SetAttentionSignalStateValidator_ValidatesShape() {
        var validator = new SetAttentionSignalStateCommandValidator();

        TestValidationResult<SetAttentionSignalStateCommand> invalid = validator.TestValidate(
            new SetAttentionSignalStateCommand(null, Guid.Empty, "", "Later", null));
        TestValidationResult<SetAttentionSignalStateCommand> missingSnoozeEnd = validator.TestValidate(
            new SetAttentionSignalStateCommand(null, Guid.NewGuid(), "signal", "Snooze", null));
        TestValidationResult<SetAttentionSignalStateCommand> valid = validator.TestValidate(
            new SetAttentionSignalStateCommand(null, Guid.NewGuid(), "signal", "acknowledge", null));

        Assert.Multiple(
            () => invalid.ShouldHaveValidationErrorFor(command => command.ClientUserId),
            () => invalid.ShouldHaveValidationErrorFor(command => command.SignalId),
            () => invalid.ShouldHaveValidationErrorFor(command => command.Action),
            () => missingSnoozeEnd.ShouldHaveValidationErrorFor(command => command.SnoozedUntilUtc),
            () => valid.ShouldNotHaveAnyValidationErrors());
    }

    private static GetAttentionSignalsQueryHandler CreateQueryHandler(
        IDietologistInvitationReadService? invitations = null,
        IAttentionSignalMetricsReadService? metrics = null,
        IAuditEntryReadService? audits = null,
        IUserContextService? userContext = null) {
        if (invitations is null) {
            invitations = Substitute.For<IDietologistInvitationReadService>();
            invitations.GetMyClientsAsync(Arg.Any<UserId>(), Arg.Any<CancellationToken>())
                .Returns(Result.Success<IReadOnlyList<ClientSummaryModel>>([]));
        }

        if (audits is null) {
            audits = Substitute.For<IAuditEntryReadService>();
            audits.GetLatestForTargetsAsync(
                    Arg.Any<Guid>(), "AttentionSignal", Arg.Any<IReadOnlyList<string>>(), Arg.Any<CancellationToken>())
                .Returns([]);
        }

        return new GetAttentionSignalsQueryHandler(
            invitations,
            new AttentionSignalReader(metrics ?? CreateMetricsService(), audits),
            userContext ?? Substitute.For<IUserContextService>(),
            new FixedTimeProvider(UtcNow));
    }

    private static IAttentionSignalMetricsReadService CreateMetricsService(params AttentionSignalMetricsReadModel[] metrics) {
        IAttentionSignalMetricsReadService service = Substitute.For<IAttentionSignalMetricsReadService>();
        service.GetAsync(
                Arg.Any<IReadOnlyCollection<UserId>>(),
                Arg.Any<DateTime>(),
                Arg.Any<DateTime>(),
                Arg.Any<CancellationToken>())
            .Returns((IReadOnlyList<AttentionSignalMetricsReadModel>)metrics);
        return service;
    }

    private static string InactivityId(ClientSummaryModel client) =>
        string.Create(CultureInfo.InvariantCulture, $"DiaryInactivity:{client.UserId:N}:{client.AcceptedAtUtc:yyyyMMdd}");

    private static GetAttentionSignalsQuery CreateQuery(Guid userId) =>
        new(userId, 3, 25, 2, 5, 14);

    private static IDietologistInvitationReadService CreateInvitationService(
        UserId dietologistId,
        params ClientSummaryModel[] clients) {
        IDietologistInvitationReadService service = Substitute.For<IDietologistInvitationReadService>();
        service.GetMyClientsAsync(dietologistId, Arg.Any<CancellationToken>())
            .Returns(Result.Success<IReadOnlyList<ClientSummaryModel>>(clients));
        return service;
    }

    private static IUserContextService CreateUserContext(User user) {
        IUserContextService service = Substitute.For<IUserContextService>();
        service.EnsureCanAccessAsync(user.Id, Arg.Any<CancellationToken>())
            .Returns((Error?)null);
        service.GetAccessibleUserAsync(user.Id, Arg.Any<CancellationToken>())
            .Returns(Result.Success(user));
        return service;
    }

    private static IDietologistInvitationReadModelRepository CreateActiveInvitationRepository(
        UserId dietologistId,
        UserId clientId) {
        IDietologistInvitationReadModelRepository repository = Substitute.For<IDietologistInvitationReadModelRepository>();
        repository.GetActiveByClientAndDietologistReadModelAsync(
                clientId,
                dietologistId,
                Arg.Any<CancellationToken>())
            .Returns(new DietologistInvitationReadModel(
                Guid.NewGuid(),
                clientId.Value,
                dietologistId.Value,
                "dietologist@example.com",
                "client@example.com",
                null,
                null,
                null,
                null,
                null,
                null,
                ActivityLevel.Moderate,
                "dietologist@example.com",
                null,
                null,
                DietologistInvitationStatus.Accepted,
                new DietologistPermissionsReadModel(true, true, true, true, true, true, true, true),
                UtcNow.AddDays(-10),
                UtcNow.AddDays(10),
                UtcNow.AddDays(-9)));
        return repository;
    }

    private static ClientSummaryModel CreateClient(
        DateTime acceptedAtUtc,
        string? firstName = "Client",
        string? lastName = null,
        DietologistPermissionsModel? permissions = null) =>
        new(
            Guid.NewGuid(),
            "client@example.com",
            firstName,
            lastName,
            null,
            null,
            null,
            null,
            null,
            permissions ?? CreatePermissions(true, true, true),
            acceptedAtUtc,
            Guid.NewGuid());

    [Theory]
    [InlineData(true, false, false)]
    [InlineData(true, true, true)]
    [InlineData(false, true, false)]
    public async Task GetAttentionSignals_CalorieDeviationRequiresStatisticsAndGoalSharing(bool statistics, bool goals, bool expected) {
        var user = User.Create("dietologist@example.com", "hash");
        ClientSummaryModel client = CreateClient(UtcNow.AddDays(-20),
            permissions: CreatePermissions(false, statistics, false, goals));
        GetAttentionSignalsQueryHandler handler = CreateQueryHandler(
            CreateInvitationService(user.Id, client),
            CreateMetricsService(new AttentionSignalMetricsReadModel(
                client.UserId, 2000, null,
                [new(UtcNow.AddDays(-1), 1000), new(UtcNow.AddDays(-2), 1000)], [])),
            userContext: CreateUserContext(user));

        Result<IReadOnlyList<AttentionSignalModel>> result = await handler.Handle(CreateQuery(user.Id.Value), CancellationToken.None);

        ResultAssert.Success(result);
        Assert.Equal(expected, result.Value.Any(signal => string.Equals(signal.Type, "CalorieTargetDeviation", StringComparison.Ordinal)));
    }

    private static DietologistPermissionsModel CreatePermissions(bool meals, bool statistics, bool weight, bool goals = true) =>
        new(meals, statistics, weight, false, goals, false, false, false);

    [ExcludeFromCodeCoverage]
    private sealed class FixedTimeProvider(DateTime utcNow) : TimeProvider {
        public override DateTimeOffset GetUtcNow() => new(utcNow, TimeSpan.Zero);
    }
}
