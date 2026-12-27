using System.Collections.Concurrent;
using FoodDiary.Modules.Wearables.Application.Commands.ConnectWearable;
using FoodDiary.Modules.Wearables.Application.Commands.DisconnectWearable;
using FoodDiary.Modules.Wearables.Application.Commands.SyncWearableData;
using FoodDiary.Modules.Wearables.Application.Abstractions.Common;
using FoodDiary.Modules.Wearables.Application.Abstractions.Models;
using FoodDiary.Modules.Wearables.Application.Queries.GetWearableAuthUrl;
using FoodDiary.Modules.Wearables.Application.Queries.GetWearableConnections;
using FoodDiary.Modules.Wearables.Application.Queries.GetWearableDailySummary;
using FoodDiary.Modules.Users.Access.Contracts.Common;
using FoodDiary.Application.Contracts.Common.Abstractions.Persistence;
using FoodDiary.Modules.Wearables.Domain.Entities;
using FoodDiary.Modules.Wearables.Domain.Enums;
using FoodDiary.Modules.Wearables.Domain.ValueObjects;
using FoodDiary.Modules.Users.Domain.Contracts.ValueObjects.Ids;
using FluentValidation.TestHelper;
using FoodDiary.Results;

namespace FoodDiary.Modules.Wearables.Application.Tests;

[ExcludeFromCodeCoverage]
public sealed partial class WearablesFeatureTests {
    private const string RequestId = "AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA";
    private const string RequestHash = "BBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBB";

    [Fact]
    public async Task ConnectWearable_WhenCallerLeavesAfterExchange_ReplaysWithoutExchangingAgain() {
        using var caller = new CancellationTokenSource();
        var userId = UserId.New();
        var repo = new InMemoryWearableConnectionRepository();
        var stateService = new StubWearableOAuthStateService();
        string state = stateService.CreateState(userId, WearableProvider.Fitbit, "state");
        var client = new StubWearableClient(WearableProvider.Fitbit,
            new WearableTokenResult("new-access", "new-refresh", "ext", DateTime.UtcNow.AddHours(1))) {
            BeforeExchange = _ => caller.CancelAsync(),
        };
        var handler = new ConnectWearableCommandHandler([client], repo, new SerializedWearableTransactionRunner(),
            stateService, CreateCurrentUserAccessService(), CreateTokenProtector());
        var command = new ConnectWearableCommand(userId.Value, "Fitbit", "code", state, RequestId, RequestHash);

        ResultAssert.Success(await handler.Handle(command, caller.Token));
        ResultAssert.Success(await handler.Handle(command, CancellationToken.None));

        Assert.Equal(1, client.ExchangeCodeCallCount);
        Assert.Equal(RequestId, Assert.Single(repo.Connections).LastConnectRequestId);
    }

    [Fact]
    public async Task SyncWearableData_WhenCallerLeavesAfterRotation_CheckpointsBeforeCancellingImport() {
        using var caller = new CancellationTokenSource();
        var userId = UserId.New();
        var repo = new InMemoryWearableConnectionRepository();
        repo.Seed(WearableConnection.Create(userId, WearableProvider.Fitbit, "ext", StoredToken("old-access"),
            StoredToken("old-refresh"), DateTime.UtcNow.AddMinutes(-1)));
        var client = new StubWearableClient(WearableProvider.Fitbit, tokenResult: null) {
            BeforeRefresh = _ => caller.CancelAsync(),
        };
        IUnitOfWork unitOfWork = CreateUnitOfWork();
        var handler = new SyncWearableDataCommandHandler([client], repo, new InMemoryWearableSyncRepository(),
            new SerializedWearableTransactionRunner(), CreateCurrentUserAccessService(), CreateTokenProtector(),
            unitOfWork, PrivacyTestReader.Accepted());
        var command = new SyncWearableDataCommand(userId.Value, "Fitbit", DateTime.UtcNow.Date);

        await Assert.ThrowsAnyAsync<OperationCanceledException>(() => handler.Handle(command, caller.Token));

        await unitOfWork.Received(1).SaveChangesAsync(Arg.Is<CancellationToken>(token =>
            token.CanBeCanceled && !token.IsCancellationRequested && token != caller.Token));
        Assert.Equal("fdp1:new-refresh", Assert.Single(repo.Connections).RefreshToken?.Value);
        Assert.Equal(0, client.DataCallCount);
        ResultAssert.Success(await handler.Handle(command, CancellationToken.None));
        Assert.Equal(1, client.RefreshCallCount);
    }

    [Fact]
    public async Task ConnectWearable_WithValidCode_CreatesConnection() {
        var userId = UserId.New();
        var client = new StubWearableClient(WearableProvider.Fitbit, new WearableTokenResult(
            "access-token", "refresh-token", "ext-user-123", DateTime.UtcNow.AddHours(1)));
        var repo = new InMemoryWearableConnectionRepository();

        var stateService = new StubWearableOAuthStateService();
        string state = stateService.CreateState(userId, WearableProvider.Fitbit, "state-123");
        var handler = new ConnectWearableCommandHandler([client], repo, new SerializedWearableTransactionRunner(), stateService, CreateCurrentUserAccessService(), CreateTokenProtector());
        Result<WearableConnectionModel> result = await handler.Handle(
            new ConnectWearableCommand(userId.Value, "Fitbit", "auth-code", state, RequestId, RequestHash),
            CancellationToken.None);

        ResultAssert.Success(result);
        Assert.Equal("Fitbit", result.Value.Provider);
        Assert.Equal("ext-user-123", result.Value.ExternalUserId);
        Assert.True(result.Value.IsActive);
    }

    [Fact]
    public async Task ConnectWearable_WhenCommittedRequestIsRetried_ReplaysWithoutSecondCodeExchange() {
        var userId = UserId.New();
        var client = new StubWearableClient(WearableProvider.Fitbit, new WearableTokenResult(
            "access-token", "refresh-token", "ext-user-123", DateTime.UtcNow.AddHours(1)));
        var repo = new InMemoryWearableConnectionRepository();
        var stateService = new StubWearableOAuthStateService();
        string state = stateService.CreateState(userId, WearableProvider.Fitbit, "state-123");
        var handler = new ConnectWearableCommandHandler([client], repo, new SerializedWearableTransactionRunner(), stateService, CreateCurrentUserAccessService(), CreateTokenProtector());
        var command = new ConnectWearableCommand(userId.Value, "Fitbit", "auth-code", state, RequestId, RequestHash);

        Result<WearableConnectionModel> first = await handler.Handle(command, CancellationToken.None);
        Result<WearableConnectionModel> replay = await handler.Handle(command, CancellationToken.None);

        ResultAssert.Success(first);
        ResultAssert.Success(replay);
        Assert.Multiple(
            () => Assert.Equal(first.Value.ExternalUserId, replay.Value.ExternalUserId),
            () => Assert.Equal(1, client.ExchangeCodeCallCount));
    }

    [Fact]
    public async Task ConnectWearable_WhenRequestIdIsReusedWithDifferentPayloadHash_ReturnsConflict() {
        var userId = UserId.New();
        var client = new StubWearableClient(WearableProvider.Fitbit, new WearableTokenResult(
            "access-token", "refresh-token", "ext-user-123", DateTime.UtcNow.AddHours(1)));
        var repo = new InMemoryWearableConnectionRepository();
        var stateService = new StubWearableOAuthStateService();
        string state = stateService.CreateState(userId, WearableProvider.Fitbit, "state-123");
        var handler = new ConnectWearableCommandHandler([client], repo, new SerializedWearableTransactionRunner(), stateService, CreateCurrentUserAccessService(), CreateTokenProtector());
        await handler.Handle(
            new ConnectWearableCommand(userId.Value, "Fitbit", "auth-code", state, RequestId, RequestHash),
            CancellationToken.None);

        Result<WearableConnectionModel> conflict = await handler.Handle(
            new ConnectWearableCommand(userId.Value, "Fitbit", "different-code", state, RequestId, new string('C', 64)),
            CancellationToken.None);

        ResultAssert.Failure(conflict);
        Assert.Multiple(
            () => Assert.Equal("Idempotency.Conflict", conflict.Error.Code),
            () => Assert.Equal(1, client.ExchangeCodeCallCount));
    }

    [Fact]
    public async Task ConnectWearable_WithInvalidProvider_ReturnsFailure() {
        var handler = new ConnectWearableCommandHandler(
            [],
            new InMemoryWearableConnectionRepository(),
            new SerializedWearableTransactionRunner(),
            new StubWearableOAuthStateService(),
            CreateCurrentUserAccessService(),
            CreateTokenProtector());

        Result<WearableConnectionModel> result = await handler.Handle(
            new ConnectWearableCommand(Guid.NewGuid(), "InvalidProvider", "code", "state", RequestId, RequestHash),
            CancellationToken.None);

        ResultAssert.Failure(result);
    }

    [Fact]
    public async Task ConnectWearable_WithEmptyUserId_ReturnsInvalidToken() {
        var handler = new ConnectWearableCommandHandler(
            [],
            new InMemoryWearableConnectionRepository(),
            new SerializedWearableTransactionRunner(),
            new StubWearableOAuthStateService(),
            CreateCurrentUserAccessService(),
            CreateTokenProtector());

        Result<WearableConnectionModel> result = await handler.Handle(
            new ConnectWearableCommand(Guid.Empty, "Fitbit", "code", "state", RequestId, RequestHash),
            CancellationToken.None);

        ResultAssert.Failure(result);
        Assert.Equal("Authentication.InvalidToken", result.Error.Code);
    }

    [Fact]
    public async Task ConnectWearable_WithUnconfiguredProvider_ReturnsProviderNotConfigured() {
        var handler = new ConnectWearableCommandHandler(
            [],
            new InMemoryWearableConnectionRepository(),
            new SerializedWearableTransactionRunner(),
            new StubWearableOAuthStateService(),
            CreateCurrentUserAccessService(),
            CreateTokenProtector());

        Result<WearableConnectionModel> result = await handler.Handle(
            new ConnectWearableCommand(Guid.NewGuid(), "Fitbit", "code", "state", RequestId, RequestHash),
            CancellationToken.None);

        ResultAssert.Failure(result);
        Assert.Equal("Wearable.ProviderNotConfigured", result.Error.Code);
    }

    [Fact]
    public async Task ConnectWearable_WhenAuthFails_ReturnsFailure() {
        var client = new StubWearableClient(WearableProvider.Fitbit, tokenResult: null);
        var userId = UserId.New();
        var stateService = new StubWearableOAuthStateService();
        string state = stateService.CreateState(userId, WearableProvider.Fitbit, "state-123");
        var handler = new ConnectWearableCommandHandler([client], new InMemoryWearableConnectionRepository(), new SerializedWearableTransactionRunner(), stateService, CreateCurrentUserAccessService(), CreateTokenProtector());

        Result<WearableConnectionModel> result = await handler.Handle(
            new ConnectWearableCommand(userId.Value, "Fitbit", "bad-code", state, RequestId, RequestHash),
            CancellationToken.None);

        ResultAssert.Failure(result);
        Assert.Contains("AuthFailed", result.Error.Code, StringComparison.Ordinal);
    }

    [Fact]
    public async Task ConnectWearable_WithExistingConnection_UpdatesTokens() {
        var userId = UserId.New();
        var existing = WearableConnection.Create(
            userId, WearableProvider.Fitbit, "ext-user", StoredToken("old-token"), StoredToken("old-refresh"), tokenExpiresAtUtc: null);
        var repo = new InMemoryWearableConnectionRepository();
        repo.Seed(existing);

        var newToken = new WearableTokenResult("new-token", "new-refresh", "new-ext-user", DateTime.UtcNow.AddHours(1));
        var client = new StubWearableClient(WearableProvider.Fitbit, newToken);

        var stateService = new StubWearableOAuthStateService();
        string state = stateService.CreateState(userId, WearableProvider.Fitbit, "state-123");
        var handler = new ConnectWearableCommandHandler([client], repo, new SerializedWearableTransactionRunner(), stateService, CreateCurrentUserAccessService(), CreateTokenProtector());
        Result<WearableConnectionModel> result = await handler.Handle(
            new ConnectWearableCommand(userId.Value, "Fitbit", "code", state, RequestId, RequestHash),
            CancellationToken.None);

        ResultAssert.Success(result);
        Assert.Equal("new-ext-user", result.Value.ExternalUserId);
        Assert.Equal("new-ext-user", existing.ExternalUserId);
    }

    [Fact]
    public async Task ConnectWearable_WithInactiveExistingConnection_ReactivatesExistingConnection() {
        var userId = UserId.New();
        var existing = WearableConnection.Create(
            userId, WearableProvider.Fitbit, "old-ext-user", StoredToken("old-token"), StoredToken("old-refresh"), tokenExpiresAtUtc: null);
        existing.Deactivate();
        var repo = new InMemoryWearableConnectionRepository();
        repo.Seed(existing);

        var token = new WearableTokenResult("new-token", "new-refresh", "new-ext-user", DateTime.UtcNow.AddHours(1));
        var client = new StubWearableClient(WearableProvider.Fitbit, token);

        var stateService = new StubWearableOAuthStateService();
        string state = stateService.CreateState(userId, WearableProvider.Fitbit, "state-123");
        var handler = new ConnectWearableCommandHandler([client], repo, new SerializedWearableTransactionRunner(), stateService, CreateCurrentUserAccessService(), CreateTokenProtector());
        Result<WearableConnectionModel> result = await handler.Handle(
            new ConnectWearableCommand(userId.Value, "Fitbit", "code", state, RequestId, RequestHash),
            CancellationToken.None);

        ResultAssert.Success(result);
        IReadOnlyList<WearableConnection> savedConnections = await repo.GetAllForUserAsync(userId);
        Assert.Multiple(
            () => Assert.True(result.Value.IsActive),
            () => Assert.Equal("new-ext-user", result.Value.ExternalUserId),
            () => Assert.True(existing.IsActive),
            () => Assert.Equal("new-ext-user", existing.ExternalUserId),
            () => Assert.Single(savedConnections),
            () => Assert.Same(existing, savedConnections[0]),
            () => Assert.True(repo.UpdateCalled));
    }

    [Fact]
    public async Task ConnectWearable_WhenDistinctRequestsRace_SerializesMutationAndKeepsSingleConnection() {
        var userId = UserId.New();
        var client = new StubWearableClient(WearableProvider.Fitbit, new WearableTokenResult(
            "access-token", "refresh-token", "ext-user-123", DateTime.UtcNow.AddHours(1))) {
            ExchangeDelay = TimeSpan.FromMilliseconds(25),
        };
        var repo = new InMemoryWearableConnectionRepository();
        var stateService = new StubWearableOAuthStateService();
        string state = stateService.CreateState(userId, WearableProvider.Fitbit, "state-123");
        var transactionRunner = new SerializedWearableTransactionRunner();
        var handler = new ConnectWearableCommandHandler(
            [client], repo, transactionRunner, stateService, CreateCurrentUserAccessService(), CreateTokenProtector());

        Result<WearableConnectionModel>[] results = await Task.WhenAll(
            handler.Handle(
                new ConnectWearableCommand(userId.Value, "Fitbit", "first-code", state, RequestId, RequestHash),
                CancellationToken.None),
            handler.Handle(
                new ConnectWearableCommand(userId.Value, "Fitbit", "second-code", state, new string('C', 64), new string('D', 64)),
                CancellationToken.None));

        Assert.All(results, ResultAssert.Success);
        Assert.Multiple(
            () => Assert.Equal(1, transactionRunner.MaxConcurrentOperations),
            () => Assert.Single(repo.Connections),
            () => Assert.Equal(2, client.ExchangeCodeCallCount));
    }

    [Fact]
    public async Task ConnectWearable_WithInvalidState_ReturnsFailureBeforeTokenExchange() {
        var userId = UserId.New();
        var client = new StubWearableClient(WearableProvider.Fitbit, new WearableTokenResult(
            "access-token", "refresh-token", "ext-user-123", DateTime.UtcNow.AddHours(1)));
        var handler = new ConnectWearableCommandHandler(
            [client],
            new InMemoryWearableConnectionRepository(),
            new SerializedWearableTransactionRunner(),
            new StubWearableOAuthStateService(),
            CreateCurrentUserAccessService(),
            CreateTokenProtector());

        Result<WearableConnectionModel> result = await handler.Handle(
            new ConnectWearableCommand(userId.Value, "Fitbit", "auth-code", "tampered-state", RequestId, RequestHash),
            CancellationToken.None);

        ResultAssert.Failure(result);
        Assert.Contains("InvalidState", result.Error.Code, StringComparison.Ordinal);
        Assert.Equal(0, client.ExchangeCodeCallCount);
    }

    [Fact]
    public async Task DisconnectWearable_WithActiveConnection_Succeeds() {
        var userId = UserId.New();
        var connection = WearableConnection.Create(
            userId, WearableProvider.Fitbit, "ext", StoredToken("token"), refreshToken: null, tokenExpiresAtUtc: null);
        var repo = new InMemoryWearableConnectionRepository();
        repo.Seed(connection);

        var handler = new DisconnectWearableCommandHandler(repo, CreateCurrentUserAccessService(), new SerializedWearableTransactionRunner());
        Result result = await handler.Handle(
            new DisconnectWearableCommand(userId.Value, "Fitbit", WearableConnectionModel.ComputeRevision(connection.Id, connection.SourceRevision, connection.LastConnectRequestId)),
            CancellationToken.None);

        ResultAssert.Success(result);
        Assert.False(connection.IsActive);
    }

    [Fact]
    public async Task DisconnectWearable_WhenNotConnected_ReturnsFailure() {
        var handler = new DisconnectWearableCommandHandler(new InMemoryWearableConnectionRepository(), CreateCurrentUserAccessService(), new SerializedWearableTransactionRunner());

        Result result = await handler.Handle(
            new DisconnectWearableCommand(Guid.NewGuid(), "Fitbit", "revision"),
            CancellationToken.None);

        ResultAssert.Failure(result);
        Assert.Contains("NotConnected", result.Error.Code, StringComparison.Ordinal);
    }

    [Fact]
    public async Task DisconnectWearable_WithInvalidProvider_ReturnsFailure() {
        var handler = new DisconnectWearableCommandHandler(new InMemoryWearableConnectionRepository(), CreateCurrentUserAccessService(), new SerializedWearableTransactionRunner());

        Result result = await handler.Handle(
            new DisconnectWearableCommand(Guid.NewGuid(), "Unknown", "revision"),
            CancellationToken.None);

        ResultAssert.Failure(result);
    }

    [Fact]
    public async Task DisconnectWearable_WithEmptyUserId_ReturnsInvalidToken() {
        var handler = new DisconnectWearableCommandHandler(new InMemoryWearableConnectionRepository(), CreateCurrentUserAccessService(), new SerializedWearableTransactionRunner());

        Result result = await handler.Handle(
            new DisconnectWearableCommand(Guid.Empty, "Fitbit", "revision"),
            CancellationToken.None);

        ResultAssert.Failure(result);
        Assert.Equal("Authentication.InvalidToken", result.Error.Code);
    }

    [Fact]
    public async Task GetWearableAuthUrl_WithConfiguredProvider_ReturnsClientUrl() {
        var client = new StubWearableClient(WearableProvider.Fitbit, tokenResult: null);
        var userId = UserId.New();
        var handler = new GetWearableAuthUrlQueryHandler([client], new StubWearableOAuthStateService(), CreateCurrentUserAccessService());

        Result<string> result = await handler.Handle(
            new GetWearableAuthUrlQuery(userId.Value, "Fitbit", "state-123"),
            CancellationToken.None);

        ResultAssert.Success(result);
        Assert.Equal("https://auth.example.com?state=Fitbit:state-123", result.Value);
    }

    [Fact]
    public void GetWearableAuthUrlValidator_RejectsOversizedProviderAndState() {
        var query = new GetWearableAuthUrlQuery(
            Guid.NewGuid(),
            new string('p', WearableInputLimits.MaximumProviderLength + 1),
            new string('s', WearableInputLimits.MaximumOAuthStateLength + 1));

        TestValidationResult<GetWearableAuthUrlQuery> result =
            new GetWearableAuthUrlQueryValidator().TestValidate(query);

        Assert.Multiple(
            () => result.ShouldHaveValidationErrorFor(value => value.Provider),
            () => result.ShouldHaveValidationErrorFor(value => value.State));
    }

    [Fact]
    public void ConnectWearableValidator_RejectsMissingAndOversizedInputs() {
        var command = new ConnectWearableCommand(
            UserId: null,
            new string('p', WearableInputLimits.MaximumProviderLength + 1),
            new string('c', WearableInputLimits.MaximumAuthorizationCodeLength + 1),
            new string('s', WearableInputLimits.MaximumProtectedOAuthStateLength + 1),
            RequestId,
            RequestHash);

        TestValidationResult<ConnectWearableCommand> result =
            new ConnectWearableCommandValidator().TestValidate(command);

        Assert.Multiple(
            () => result.ShouldHaveValidationErrorFor(value => value.UserId),
            () => result.ShouldHaveValidationErrorFor(value => value.Provider),
            () => result.ShouldHaveValidationErrorFor(value => value.Code),
            () => result.ShouldHaveValidationErrorFor(value => value.State));
    }

    [Fact]
    public void DisconnectAndSyncValidators_RejectOversizedProvider() {
        string provider = new('p', WearableInputLimits.MaximumProviderLength + 1);
        TestValidationResult<DisconnectWearableCommand> disconnectResult =
            new DisconnectWearableCommandValidator().TestValidate(new DisconnectWearableCommand(Guid.NewGuid(), provider, "revision"));
        TestValidationResult<SyncWearableDataCommand> syncResult =
            new SyncWearableDataCommandValidator(TimeProvider.System).TestValidate(
                new SyncWearableDataCommand(Guid.NewGuid(), provider, DateTime.UtcNow.Date));

        Assert.Multiple(
            () => disconnectResult.ShouldHaveValidationErrorFor(value => value.Provider),
            () => syncResult.ShouldHaveValidationErrorFor(value => value.Provider));
    }

    [Fact]
    public async Task GetWearableAuthUrl_WithUnconfiguredProvider_ReturnsFailure() {
        var handler = new GetWearableAuthUrlQueryHandler([], new StubWearableOAuthStateService(), CreateCurrentUserAccessService());

        Result<string> result = await handler.Handle(new GetWearableAuthUrlQuery(Guid.NewGuid(), "Fitbit", "state"), CancellationToken.None);

        ResultAssert.Failure(result);
        Assert.Contains("ProviderNotConfigured", result.Error.Code, StringComparison.Ordinal);
    }

    [Fact]
    public async Task GetWearableAuthUrl_WithEmptyUserId_ReturnsInvalidToken() {
        var handler = new GetWearableAuthUrlQueryHandler(
            [new StubWearableClient(WearableProvider.Fitbit, tokenResult: null)],
            new StubWearableOAuthStateService(),
            CreateCurrentUserAccessService());

        Result<string> result = await handler.Handle(new GetWearableAuthUrlQuery(Guid.Empty, "Fitbit", "state"), CancellationToken.None);

        ResultAssert.Failure(result);
        Assert.Equal("Authentication.InvalidToken", result.Error.Code);
    }

    [Fact]
    public async Task GetWearableAuthUrl_WithInvalidProvider_ReturnsInvalidProvider() {
        var handler = new GetWearableAuthUrlQueryHandler(
            [new StubWearableClient(WearableProvider.Fitbit, tokenResult: null)],
            new StubWearableOAuthStateService(),
            CreateCurrentUserAccessService());

        Result<string> result = await handler.Handle(new GetWearableAuthUrlQuery(Guid.NewGuid(), "Unknown", "state"), CancellationToken.None);

        ResultAssert.Failure(result);
        Assert.Equal("Wearable.InvalidProvider", result.Error.Code);
    }

    [Fact]
    public async Task GetWearableDailySummary_WithEmptyUserId_ReturnsInvalidToken() {
        var handler = new GetWearableDailySummaryQueryHandler(new InMemoryWearableSyncRepository(), CreateCurrentUserAccessService());

        Result<WearableDailySummaryModel> result = await handler.Handle(
            new GetWearableDailySummaryQuery(Guid.Empty, DateTime.UtcNow.Date),
            CancellationToken.None);

        ResultAssert.Failure(result);
        Assert.Equal("Authentication.InvalidToken", result.Error.Code);
    }

    [Fact]
    public async Task GetWearableDailySummary_WithEntries_ReturnsMappedSummary() {
        var userId = UserId.New();
        var date = new DateTime(2026, 5, 8, 0, 0, 0, DateTimeKind.Utc);
        var repository = new InMemoryWearableSyncRepository();
        repository.Seed(WearableSyncEntry.Create(userId, WearableProvider.Fitbit, WearableDataType.Steps, date, 1000));
        repository.Seed(WearableSyncEntry.Create(userId, WearableProvider.Fitbit, WearableDataType.CaloriesBurned, date, 75));
        var handler = new GetWearableDailySummaryQueryHandler(repository, CreateCurrentUserAccessService());

        Result<WearableDailySummaryModel> result = await handler.Handle(new GetWearableDailySummaryQuery(userId.Value, date), CancellationToken.None);

        ResultAssert.Success(result);
        Assert.Equal(date.Date, result.Value.Date);
        Assert.Equal(1000, result.Value.Steps);
        Assert.Equal(75, result.Value.CaloriesBurned);
    }

    [Fact]
    public async Task GetWearableDailySummary_WithAllDataTypes_AggregatesTotalsAndLatestScalar() {
        var userId = UserId.New();
        var date = new DateTime(2026, 5, 8, 0, 0, 0, DateTimeKind.Utc);
        var repository = new InMemoryWearableSyncRepository();
        repository.Seed(WearableSyncEntry.Create(userId, WearableProvider.Fitbit, WearableDataType.Steps, date, 1000));
        repository.Seed(WearableSyncEntry.Create(userId, WearableProvider.Fitbit, WearableDataType.Steps, date, 250));
        repository.Seed(WearableSyncEntry.Create(userId, WearableProvider.Fitbit, WearableDataType.HeartRate, date, 72));
        repository.Seed(WearableSyncEntry.Create(userId, WearableProvider.Fitbit, WearableDataType.CaloriesBurned, date, 75));
        repository.Seed(WearableSyncEntry.Create(userId, WearableProvider.Fitbit, WearableDataType.ActiveMinutes, date, 20));
        repository.Seed(WearableSyncEntry.Create(userId, WearableProvider.Fitbit, WearableDataType.ActiveMinutes, date, 5));
        repository.Seed(WearableSyncEntry.Create(userId, WearableProvider.Fitbit, WearableDataType.SleepMinutes, date, 420));
        var handler = new GetWearableDailySummaryQueryHandler(repository, CreateCurrentUserAccessService());

        Result<WearableDailySummaryModel> result = await handler.Handle(new GetWearableDailySummaryQuery(userId.Value, date), CancellationToken.None);

        ResultAssert.Success(result);
        Assert.Equal(1250, result.Value.Steps);
        Assert.Equal(72, result.Value.HeartRate);
        Assert.Equal(75, result.Value.CaloriesBurned);
        Assert.Equal(25, result.Value.ActiveMinutes);
        Assert.Equal(420, result.Value.SleepMinutes);
    }

    [Fact]
    public async Task GetWearableConnections_WithEmptyUserId_ReturnsInvalidToken() {
        var handler = new GetWearableConnectionsQueryHandler(new InMemoryWearableConnectionRepository(), CreateCurrentUserAccessService());

        Result<IReadOnlyList<WearableConnectionModel>> result = await handler.Handle(new GetWearableConnectionsQuery(Guid.Empty), CancellationToken.None);

        ResultAssert.Failure(result);
        Assert.Equal("Authentication.InvalidToken", result.Error.Code);
    }

    [Fact]
    public async Task GetWearableConnections_WithConnections_ReturnsModels() {
        var userId = UserId.New();
        var connection = WearableConnection.Create(
            userId,
            WearableProvider.Fitbit,
            "external",
            StoredToken("access"),
            StoredToken("refresh"),
            DateTime.UtcNow.AddHours(1));
        var repository = new InMemoryWearableConnectionRepository();
        repository.Seed(connection);
        var handler = new GetWearableConnectionsQueryHandler(repository, CreateCurrentUserAccessService());

        Result<IReadOnlyList<WearableConnectionModel>> result = await handler.Handle(new GetWearableConnectionsQuery(userId.Value), CancellationToken.None);

        ResultAssert.Success(result);
        WearableConnectionModel model = Assert.Single(result.Value);
        Assert.Equal("Fitbit", model.Provider);
        Assert.Equal("external", model.ExternalUserId);
        Assert.True(model.IsActive);
    }

    [Fact]
    public async Task SyncWearableData_WithoutHealthConsent_DoesNotContactProviderOrPersistData() {
        var userId = UserId.New();
        var connections = new InMemoryWearableConnectionRepository();
        connections.Seed(WearableConnection.Create(userId, WearableProvider.Fitbit, "ext", StoredToken("access"), StoredToken("refresh"), DateTime.UtcNow.AddHours(-1)));
        var entries = new InMemoryWearableSyncRepository();
        var client = new StubWearableClient(WearableProvider.Fitbit, tokenResult: null);
        var runner = new SerializedWearableTransactionRunner();
        var handler = new SyncWearableDataCommandHandler([client], connections, entries, runner,
            CreateCurrentUserAccessService(), CreateTokenProtector(), CreateUnitOfWork(), PrivacyTestReader.Denied());

        Result<WearableDailySummaryModel> result = await handler.Handle(new SyncWearableDataCommand(userId.Value, "Fitbit", DateTime.UtcNow.Date), CancellationToken.None);

        ResultAssert.Failure(result);
        Assert.Equal("Privacy.HealthConsentRequired", result.Error.Code);
        Assert.Equal(0, client.RefreshCallCount);
        Assert.Equal(0, client.DataCallCount);
        Assert.Equal(0, entries.AddedCount);
        Assert.False(connections.UpdateCalled);
        Assert.Null(runner.LastSerializationKey);
    }

    [Fact]
    public async Task SyncWearableData_WithDailyData_AddsEntriesAndReturnsSummary() {
        var userId = UserId.New();
        var date = new DateTime(2026, 5, 6, 0, 0, 0, DateTimeKind.Utc);
        var connection = WearableConnection.Create(
            userId, WearableProvider.Fitbit, "ext", StoredToken("access"), StoredToken("refresh"), DateTime.UtcNow.AddHours(1));
        var connectionRepository = new InMemoryWearableConnectionRepository();
        connectionRepository.Seed(connection);
        var syncRepository = new InMemoryWearableSyncRepository();
        var client = new StubWearableClient(WearableProvider.Fitbit, tokenResult: null) {
            DataPoints = [
                new WearableDataPoint(WearableDataType.Steps, 5000),
                new WearableDataPoint(WearableDataType.CaloriesBurned, 250),
            ],
        };
        var transactionRunner = new SerializedWearableTransactionRunner();
        var handler = new SyncWearableDataCommandHandler(
            [client], connectionRepository, syncRepository, transactionRunner, CreateCurrentUserAccessService(), CreateTokenProtector(), CreateUnitOfWork(), privacy: PrivacyTestReader.Accepted());

        Result<WearableDailySummaryModel> result = await handler.Handle(
            new SyncWearableDataCommand(userId.Value, "Fitbit", date),
            CancellationToken.None);

        ResultAssert.Success(result);
        Assert.Equal(5000, result.Value.Steps);
        Assert.Equal(250, result.Value.CaloriesBurned);
        Assert.Equal(2, syncRepository.AddedCount);
        Assert.True(connectionRepository.UpdateCalled);
        Assert.Equal($"wearable-connection:{userId.Value:N}:Fitbit", transactionRunner.LastSerializationKey);
    }

    [Fact]
    public async Task SyncWearableData_WhenProviderFails_DoesNotPersistOrMarkSynced() {
        var userId = UserId.New();
        var connection = WearableConnection.Create(
            userId, WearableProvider.Fitbit, "ext", StoredToken("access"), StoredToken("refresh"), DateTime.UtcNow.AddHours(1));
        var connectionRepository = new InMemoryWearableConnectionRepository();
        connectionRepository.Seed(connection);
        var syncRepository = new InMemoryWearableSyncRepository();
        var client = new StubWearableClient(WearableProvider.Fitbit, tokenResult: null) {
            DataError = WearableErrors.SyncFailed("Fitbit"),
        };
        var handler = new SyncWearableDataCommandHandler(
            [client], connectionRepository, syncRepository, new SerializedWearableTransactionRunner(), CreateCurrentUserAccessService(), CreateTokenProtector(), CreateUnitOfWork(), privacy: PrivacyTestReader.Accepted());

        Result<WearableDailySummaryModel> result = await handler.Handle(
            new SyncWearableDataCommand(userId.Value, "Fitbit", DateTime.UtcNow.Date),
            CancellationToken.None);

        ResultAssert.Failure(result);
        Assert.Multiple(
            () => Assert.Equal("Wearable.SyncFailed", result.Error.Code),
            () => Assert.Equal(ErrorKind.ExternalFailure, result.Error.Kind),
            () => Assert.Equal(0, syncRepository.AddedCount),
            () => Assert.Equal(0, syncRepository.UpdatedCount),
            () => Assert.Null(connection.LastSyncedAtUtc),
            () => Assert.False(connectionRepository.UpdateCalled));
    }

    [Fact]
    public async Task SyncWearableData_WithInvalidUserId_ReturnsInvalidToken() {
        var handler = new SyncWearableDataCommandHandler(
            [],
            new InMemoryWearableConnectionRepository(),
            new InMemoryWearableSyncRepository(),
            new SerializedWearableTransactionRunner(),
            CreateCurrentUserAccessService(),
            CreateTokenProtector(),
            CreateUnitOfWork(), privacy: PrivacyTestReader.Accepted());

        Result<WearableDailySummaryModel> result = await handler.Handle(
            new SyncWearableDataCommand(Guid.Empty, "Fitbit", DateTime.UtcNow.Date),
            CancellationToken.None);

        ResultAssert.Failure(result);
        Assert.Equal("Authentication.InvalidToken", result.Error.Code);
    }

    [Fact]
    public async Task SyncWearableData_WithInvalidProvider_ReturnsInvalidProvider() {
        var handler = new SyncWearableDataCommandHandler(
            [],
            new InMemoryWearableConnectionRepository(),
            new InMemoryWearableSyncRepository(),
            new SerializedWearableTransactionRunner(),
            CreateCurrentUserAccessService(),
            CreateTokenProtector(),
            CreateUnitOfWork(), privacy: PrivacyTestReader.Accepted());

        Result<WearableDailySummaryModel> result = await handler.Handle(
            new SyncWearableDataCommand(Guid.NewGuid(), "Unknown", DateTime.UtcNow.Date),
            CancellationToken.None);

        ResultAssert.Failure(result);
        Assert.Equal("Wearable.InvalidProvider", result.Error.Code);
    }

    [Fact]
    public async Task SyncWearableData_WhenConnectionMissing_ReturnsNotConnected() {
        var handler = new SyncWearableDataCommandHandler(
            [new StubWearableClient(WearableProvider.Fitbit, tokenResult: null)],
            new InMemoryWearableConnectionRepository(),
            new InMemoryWearableSyncRepository(),
            new SerializedWearableTransactionRunner(),
            CreateCurrentUserAccessService(),
            CreateTokenProtector(),
            CreateUnitOfWork(), privacy: PrivacyTestReader.Accepted());

        Result<WearableDailySummaryModel> result = await handler.Handle(
            new SyncWearableDataCommand(Guid.NewGuid(), "Fitbit", DateTime.UtcNow.Date),
            CancellationToken.None);

        ResultAssert.Failure(result);
        Assert.Equal("Wearable.NotConnected", result.Error.Code);
    }

    [Fact]
    public async Task SyncWearableData_WhenConnectionInactive_ReturnsNotConnected() {
        var userId = UserId.New();
        var connection = WearableConnection.Create(
            userId, WearableProvider.Fitbit, "ext", StoredToken("access"), StoredToken("refresh"), DateTime.UtcNow.AddHours(1));
        connection.Deactivate();
        var connectionRepository = new InMemoryWearableConnectionRepository();
        connectionRepository.Seed(connection);
        var handler = new SyncWearableDataCommandHandler(
            [new StubWearableClient(WearableProvider.Fitbit, tokenResult: null)],
            connectionRepository,
            new InMemoryWearableSyncRepository(),
            new SerializedWearableTransactionRunner(),
            CreateCurrentUserAccessService(),
            CreateTokenProtector(),
            CreateUnitOfWork(), privacy: PrivacyTestReader.Accepted());

        Result<WearableDailySummaryModel> result = await handler.Handle(
            new SyncWearableDataCommand(userId.Value, "Fitbit", DateTime.UtcNow.Date),
            CancellationToken.None);

        ResultAssert.Failure(result);
        Assert.Equal("Wearable.NotConnected", result.Error.Code);
    }

    [Fact]
    public async Task SyncWearableData_WhenProviderClientMissing_ReturnsProviderNotConfigured() {
        var userId = UserId.New();
        var connection = WearableConnection.Create(
            userId, WearableProvider.Fitbit, "ext", StoredToken("access"), StoredToken("refresh"), DateTime.UtcNow.AddHours(1));
        var connectionRepository = new InMemoryWearableConnectionRepository();
        connectionRepository.Seed(connection);
        var handler = new SyncWearableDataCommandHandler(
            [],
            connectionRepository,
            new InMemoryWearableSyncRepository(),
            new SerializedWearableTransactionRunner(),
            CreateCurrentUserAccessService(),
            CreateTokenProtector(),
            CreateUnitOfWork(), privacy: PrivacyTestReader.Accepted());

        Result<WearableDailySummaryModel> result = await handler.Handle(
            new SyncWearableDataCommand(userId.Value, "Fitbit", DateTime.UtcNow.Date),
            CancellationToken.None);

        ResultAssert.Failure(result);
        Assert.Equal("Wearable.ProviderNotConfigured", result.Error.Code);
    }

    [Fact]
    public async Task SyncWearableData_WhenTokenExpired_RefreshesConnectionTokens() {
        var userId = UserId.New();
        var connection = WearableConnection.Create(
            userId, WearableProvider.Fitbit, "ext", StoredToken("old-access"), StoredToken("old-refresh"), DateTime.UtcNow.AddMinutes(-1));
        var connectionRepository = new InMemoryWearableConnectionRepository();
        connectionRepository.Seed(connection);
        DateTime refreshExpiresAtUtc = DateTime.UtcNow.AddHours(2);
        var client = new StubWearableClient(WearableProvider.Fitbit, tokenResult: null) {
            RefreshTokenResult = new WearableTokenResult("new-access", "new-refresh", "ext", refreshExpiresAtUtc),
        };
        IUnitOfWork unitOfWork = CreateUnitOfWork();
        var handler = new SyncWearableDataCommandHandler(
            [client], connectionRepository, new InMemoryWearableSyncRepository(), new SerializedWearableTransactionRunner(), CreateCurrentUserAccessService(), CreateTokenProtector(), unitOfWork, privacy: PrivacyTestReader.Accepted());

        Result<WearableDailySummaryModel> result = await handler.Handle(
            new SyncWearableDataCommand(userId.Value, "Fitbit", DateTime.UtcNow.Date),
            CancellationToken.None);

        ResultAssert.Success(result);
        Assert.Equal("fdp1:new-access", connection.AccessToken.Value);
        Assert.Equal("fdp1:new-refresh", connection.RefreshToken?.Value);
        Assert.Equal(2, connectionRepository.UpdateCallCount);
        await unitOfWork.Received(1).SaveChangesAsync(Arg.Any<CancellationToken>());
    }

    [Fact]
    public async Task SyncWearableData_RefreshForAnotherAccount_RejectsTokensBeforeImportAsync() {
        var userId = UserId.New();
        var connection = WearableConnection.Create(
            userId, WearableProvider.Fitbit, "ext", StoredToken("old-access"), StoredToken("old-refresh"), DateTime.UtcNow.AddMinutes(-1));
        var connections = new InMemoryWearableConnectionRepository();
        connections.Seed(connection);
        var client = new StubWearableClient(WearableProvider.Fitbit, tokenResult: null) {
            RefreshTokenResult = new WearableTokenResult("new-access", "new-refresh", "EXT", DateTime.UtcNow.AddHours(1)),
        };
        IUnitOfWork unitOfWork = CreateUnitOfWork();
        var handler = new SyncWearableDataCommandHandler(
            [client], connections, new InMemoryWearableSyncRepository(), new SerializedWearableTransactionRunner(),
            CreateCurrentUserAccessService(), CreateTokenProtector(), unitOfWork, privacy: PrivacyTestReader.Accepted());

        Result<WearableDailySummaryModel> result = await handler.Handle(
            new SyncWearableDataCommand(userId.Value, "Fitbit", DateTime.UtcNow.Date), CancellationToken.None);

        ResultAssert.Failure(result);
        Assert.Multiple(
            () => Assert.Equal(WearableErrors.SyncFailed("Fitbit").Code, result.Error.Code),
            () => Assert.Equal(1, client.RefreshCallCount),
            () => Assert.Equal(0, client.DataCallCount),
            () => Assert.Equal(0, connections.UpdateCallCount),
            () => Assert.True(connection.IsActive),
            () => Assert.Equal("fdp1:old-access", connection.AccessToken.Value),
            () => Assert.Equal("fdp1:old-refresh", connection.RefreshToken?.Value),
            () => Assert.Null(connection.LastSyncedAtUtc));
        await unitOfWork.DidNotReceive().SaveChangesAsync(Arg.Any<CancellationToken>());
    }

    [Fact]
    public async Task SyncWearableData_WithExistingEntry_UpdatesValueAndBuildsFullSummary() {
        var userId = UserId.New();
        var date = new DateTime(2026, 5, 7, 0, 0, 0, DateTimeKind.Utc);
        var connection = WearableConnection.Create(
            userId, WearableProvider.Fitbit, "ext", StoredToken("access"), StoredToken("refresh"), DateTime.UtcNow.AddHours(1));
        var connectionRepository = new InMemoryWearableConnectionRepository();
        connectionRepository.Seed(connection);
        var syncRepository = new InMemoryWearableSyncRepository();
        syncRepository.Seed(WearableSyncEntry.Create(userId, WearableProvider.Fitbit, WearableDataType.ActiveMinutes, date, 10));
        var client = new StubWearableClient(WearableProvider.Fitbit, tokenResult: null) {
            DataPoints = [
                new WearableDataPoint(WearableDataType.HeartRate, 72),
                new WearableDataPoint(WearableDataType.ActiveMinutes, 20),
                new WearableDataPoint(WearableDataType.SleepMinutes, 420),
            ],
        };
        var handler = new SyncWearableDataCommandHandler(
            [client], connectionRepository, syncRepository, new SerializedWearableTransactionRunner(), CreateCurrentUserAccessService(), CreateTokenProtector(), CreateUnitOfWork(), privacy: PrivacyTestReader.Accepted());

        Result<WearableDailySummaryModel> result = await handler.Handle(
            new SyncWearableDataCommand(userId.Value, "Fitbit", date),
            CancellationToken.None);

        ResultAssert.Success(result);
        Assert.Equal(72, result.Value.HeartRate);
        Assert.Equal(20, result.Value.ActiveMinutes);
        Assert.Equal(420, result.Value.SleepMinutes);
        Assert.Equal(1, syncRepository.UpdatedCount);
        Assert.Equal(2, syncRepository.AddedCount);
    }

    [Fact]
    public async Task SyncWearableData_WhenTokenRefreshFails_DeactivatesConnectionAndReturnsFailure() {
        var userId = UserId.New();
        var connection = WearableConnection.Create(
            userId, WearableProvider.Fitbit, "ext", StoredToken("access"), StoredToken("refresh"), DateTime.UtcNow.AddMinutes(-1));
        var connectionRepository = new InMemoryWearableConnectionRepository();
        connectionRepository.Seed(connection);
        var client = new StubWearableClient(WearableProvider.Fitbit, tokenResult: null) {
            RefreshTokenResult = null,
        };
        IUnitOfWork unitOfWork = CreateUnitOfWork();
        var handler = new SyncWearableDataCommandHandler(
            [client], connectionRepository, new InMemoryWearableSyncRepository(), new SerializedWearableTransactionRunner(), CreateCurrentUserAccessService(), CreateTokenProtector(), unitOfWork, privacy: PrivacyTestReader.Accepted());

        Result<WearableDailySummaryModel> result = await handler.Handle(
            new SyncWearableDataCommand(userId.Value, "Fitbit", DateTime.UtcNow.Date),
            CancellationToken.None);

        ResultAssert.Failure(result);
        Assert.Contains("AuthFailed", result.Error.Code, StringComparison.Ordinal);
        Assert.False(connection.IsActive);
        Assert.True(connectionRepository.UpdateCalled);
        await unitOfWork.Received(1).SaveChangesAsync(Arg.Any<CancellationToken>());
    }

    [Fact]
    public async Task SyncWearableData_WhenProviderFailsAfterTokenRefresh_PersistsRotatedTokens() {
        var userId = UserId.New();
        var connection = WearableConnection.Create(
            userId, WearableProvider.Fitbit, "ext", StoredToken("old-access"), StoredToken("old-refresh"), DateTime.UtcNow.AddMinutes(-1));
        var connectionRepository = new InMemoryWearableConnectionRepository();
        connectionRepository.Seed(connection);
        var client = new StubWearableClient(WearableProvider.Fitbit, tokenResult: null) {
            RefreshTokenResult = new WearableTokenResult(
                "rotated-access",
                "rotated-refresh",
                "ext",
                DateTime.UtcNow.AddHours(1)),
            DataError = WearableErrors.SyncFailed("Fitbit"),
        };
        IUnitOfWork unitOfWork = CreateUnitOfWork();
        var handler = new SyncWearableDataCommandHandler(
            [client],
            connectionRepository,
            new InMemoryWearableSyncRepository(),
            new SerializedWearableTransactionRunner(),
            CreateCurrentUserAccessService(),
            CreateTokenProtector(),
            unitOfWork, privacy: PrivacyTestReader.Accepted());

        Result<WearableDailySummaryModel> result = await handler.Handle(
            new SyncWearableDataCommand(userId.Value, "Fitbit", DateTime.UtcNow.Date),
            CancellationToken.None);

        ResultAssert.Failure(result);
        Assert.Multiple(
            () => Assert.Equal("fdp1:rotated-access", connection.AccessToken.Value),
            () => Assert.Equal("fdp1:rotated-refresh", connection.RefreshToken?.Value),
            () => Assert.Null(connection.LastSyncedAtUtc));
        await unitOfWork.Received(1).SaveChangesAsync(Arg.Any<CancellationToken>());
    }

    private static ICurrentUserAccessService CreateCurrentUserAccessService(Error? accessError = null) {
        ICurrentUserAccessService service = Substitute.For<ICurrentUserAccessService>();
        service
            .EnsureCanAccessAsync(Arg.Any<UserId>(), Arg.Any<CancellationToken>())
            .Returns(Task.FromResult(accessError));
        return service;
    }

    private static IWearableTokenProtector CreateTokenProtector() => new StubWearableTokenProtector();

    private static ProtectedWearableToken StoredToken(string value) =>
        ProtectedWearableToken.FromProtectedValue($"fdp1:{value}");

    private static IUnitOfWork CreateUnitOfWork() => Substitute.For<IUnitOfWork>();

    [ExcludeFromCodeCoverage]
    private sealed class StubWearableTokenProtector : IWearableTokenProtector {
        private const string Prefix = "fdp1:";

        public ProtectedWearableToken Protect(string token) => StoredToken(token);
        public string Unprotect(ProtectedWearableToken protectedToken) => protectedToken.IsProtected
            ? protectedToken.Value[Prefix.Length..]
            : protectedToken.Value;
    }

    [ExcludeFromCodeCoverage]
    private sealed class StubWearableClient(WearableProvider provider, WearableTokenResult? tokenResult) : IWearableClient {
        public WearableProvider Provider => provider;
        public WearableTokenResult? RefreshTokenResult { get; init; } = new("new-access", "new-refresh", "ext", DateTime.UtcNow.AddHours(1));
        public IReadOnlyList<WearableDataPoint> DataPoints { get; init; } = [];
        public Error? DataError { get; init; }
        public Error? RefreshError { get; init; }
        public int RefreshCallCount { get; private set; }
        public int DataCallCount { get; private set; }
        public Func<CancellationToken, Task>? BeforeRefresh { get; init; }
        public Func<CancellationToken, Task>? BeforeExchange { get; init; }
        public int ExchangeCodeCallCount { get; private set; }
        public TimeSpan ExchangeDelay { get; init; }

        public string GetAuthorizationUrl(string state) => $"https://auth.example.com?state={state}";
        public async Task<WearableTokenResult?> ExchangeCodeAsync(string code, CancellationToken cancellationToken = default) {
            ExchangeCodeCallCount++;
            if (BeforeExchange is not null) {
                await BeforeExchange(cancellationToken);
            }
            if (ExchangeDelay > TimeSpan.Zero) {
                await Task.Delay(ExchangeDelay, cancellationToken);
            }

            return tokenResult;
        }
        public async Task<Result<WearableTokenResult>> RefreshTokenAsync(string refreshToken, CancellationToken cancellationToken = default) {
            RefreshCallCount++;
            if (BeforeRefresh is not null) {
                await BeforeRefresh(cancellationToken);
            }
            if (RefreshError is not null) {
                return Result.Failure<WearableTokenResult>(RefreshError);
            }
            return RefreshTokenResult is not null
                ? Result.Success(RefreshTokenResult)
                : Result.Failure<WearableTokenResult>(WearableErrors.AuthFailed(Provider.ToString()));
        }
        public Task<Result<IReadOnlyList<WearableDataPoint>>> FetchDailyDataAsync(string accessToken, DateTime date, CancellationToken cancellationToken = default) {
            DataCallCount++;
            return Task.FromResult(DataError is null
                ? Result.Success(DataPoints)
                : Result.Failure<IReadOnlyList<WearableDataPoint>>(DataError));
        }
    }

    [ExcludeFromCodeCoverage]
    private sealed class StubWearableOAuthStateService : IWearableOAuthStateService {
        private readonly HashSet<string> _validStates = [with(StringComparer.Ordinal)];

        public string CreateState(UserId userId, WearableProvider provider, string? clientState) {
            string state = $"{provider}:{clientState}";
            _validStates.Add(state);
            return state;
        }

        public bool IsValidState(string state, UserId userId, WearableProvider provider) =>
            _validStates.Contains(state) && state.StartsWith($"{provider}:", StringComparison.Ordinal);
    }

    [ExcludeFromCodeCoverage]
    private sealed class InMemoryWearableConnectionRepository : IWearableConnectionRepository {
        private readonly List<WearableConnection> _connections = [];
        public bool UpdateCalled { get; private set; }
        public int UpdateCallCount { get; private set; }
        public IReadOnlyList<WearableConnection> Connections => _connections;

        public void Seed(WearableConnection connection) => _connections.Add(connection);

        public Task<WearableConnection?> GetAsync(UserId userId, WearableProvider provider, CancellationToken ct = default) =>
            Task.FromResult(_connections.FirstOrDefault(c => c.UserId == userId && c.Provider == provider));

        public Task<IReadOnlyList<WearableConnection>> GetAllForUserAsync(UserId userId, CancellationToken ct = default) =>
            Task.FromResult<IReadOnlyList<WearableConnection>>(_connections.Where(c => c.UserId == userId).ToList());

        public Task<IReadOnlyList<WearableConnectionModel>> GetConnectionModelsAsync(UserId userId, CancellationToken ct = default) =>
            Task.FromResult<IReadOnlyList<WearableConnectionModel>>([.. _connections
                .Where(connection => connection.UserId == userId)
                .Select(connection => new WearableConnectionModel(
                    connection.Provider.ToString(),
                    connection.ExternalUserId,
                    connection.IsActive,
                    connection.LastSyncedAtUtc,
                    connection.CreatedOnUtc,
                    WearableConnectionModel.ComputeRevision(connection.Id, connection.SourceRevision, connection.LastConnectRequestId)))]);

        public Task<WearableConnection> AddAsync(WearableConnection connection, CancellationToken ct = default) {
            ct.ThrowIfCancellationRequested();
            _connections.Add(connection);
            return Task.FromResult(connection);
        }

        public Task UpdateAsync(WearableConnection connection, CancellationToken ct = default) {
            ct.ThrowIfCancellationRequested();
            UpdateCalled = true;
            UpdateCallCount++;
            return Task.CompletedTask;
        }
    }

    [ExcludeFromCodeCoverage]
    private sealed class SerializedWearableTransactionRunner : IWearableTransactionRunner {
        private readonly ConcurrentDictionary<string, SemaphoreSlim> _gates = new(StringComparer.Ordinal);
        private int _concurrentOperations;

        public int MaxConcurrentOperations { get; private set; }
        public string? LastSerializationKey { get; private set; }

        public async Task<TResult> ExecuteSerializedAsync<TResult>(
            string serializationKey,
            Func<CancellationToken, Task<TResult>> operation,
            CancellationToken cancellationToken = default) {
            LastSerializationKey = serializationKey;
            SemaphoreSlim gate = _gates.GetOrAdd(serializationKey, static _ => new SemaphoreSlim(1, 1));
            await gate.WaitAsync(cancellationToken);
            try {
                int concurrentOperations = Interlocked.Increment(ref _concurrentOperations);
                MaxConcurrentOperations = Math.Max(MaxConcurrentOperations, concurrentOperations);
                return await operation(cancellationToken);
            } finally {
                Interlocked.Decrement(ref _concurrentOperations);
                gate.Release();
            }
        }
    }

    [ExcludeFromCodeCoverage]
    private sealed class InMemoryWearableSyncRepository : IWearableSyncRepository {
        private readonly List<WearableSyncEntry> _entries = [];
        public int AddedCount { get; private set; }
        public int UpdatedCount { get; private set; }

        public void Seed(WearableSyncEntry entry) => _entries.Add(entry);

        public Task<WearableSyncEntry?> GetAsync(
            UserId userId,
            WearableProvider provider,
            WearableDataType dataType,
            DateTime date,
            CancellationToken cancellationToken = default) =>
            Task.FromResult(_entries.FirstOrDefault(e =>
                e.UserId == userId &&
                e.Provider == provider &&
                e.DataType == dataType &&
                e.Date == date.Date));

        public Task<IReadOnlyList<WearableSyncEntry>> GetDailySummaryAsync(
            UserId userId,
            DateTime date,
            CancellationToken cancellationToken = default) =>
            Task.FromResult<IReadOnlyList<WearableSyncEntry>>(
                _entries.Where(e => e.UserId == userId && e.Date == date.Date).ToList());

        public Task<IReadOnlyList<WearableSyncEntryReadModel>> GetDailySummaryReadModelsAsync(
            UserId userId,
            DateTime date,
            CancellationToken cancellationToken = default) =>
            Task.FromResult<IReadOnlyList<WearableSyncEntryReadModel>>(
                [.. _entries
                    .Where(entry => entry.UserId == userId && entry.Date == date.Date)
                    .Select(entry => new WearableSyncEntryReadModel(entry.DataType, entry.Value))]);

        public Task<WearableSyncEntry> AddAsync(WearableSyncEntry entry, CancellationToken cancellationToken = default) {
            AddedCount++;
            _entries.Add(entry);
            return Task.FromResult(entry);
        }

        public Task UpdateAsync(WearableSyncEntry entry, CancellationToken cancellationToken = default) {
            UpdatedCount++;
            return Task.CompletedTask;
        }
    }
}
