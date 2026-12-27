using FoodDiary.Modules.Gamification.Contracts.Achievements.Common;
using FoodDiary.Authentication.Contracts.Authentication.Common;
using FoodDiary.Modules.Hydration.Contracts.Queries.ReadHydrationEntries;
using FoodDiary.Modules.Hydration.Contracts.Queries.ReadHydrationDailyTotals;

using FoodDiary.Mediator;
using FoodDiary.Testing;
using FoodDiary.Modules.Hydration.Application.Queries.ReadHydrationEntries;
using FoodDiary.Modules.Hydration.Application.Queries.ReadHydrationDailyTotal;
using FoodDiary.Modules.Hydration.Application.Queries.ReadHydrationDailyTotals;
using FoodDiary.Modules.Hydration.Domain.ValueObjects.Ids;
using FoodDiary.Modules.Hydration.Domain.Entities.Tracking;
using FoodDiary.Modules.Hydration.Application.Commands.CreateHydrationEntry;
using FoodDiary.Modules.Hydration.Application.Commands.DeleteHydrationEntry;
using FoodDiary.Modules.Hydration.Application.Commands.UpdateHydrationEntry;
using FoodDiary.Modules.Hydration.Application.Abstractions.Common;
using FoodDiary.Modules.Hydration.Application.Abstractions.Models;
using FoodDiary.Modules.Hydration.Application.Queries.GetHydrationDailyTotal;
using FoodDiary.Modules.Hydration.Application.Queries.GetHydrationEntries;
using FoodDiary.Modules.Hydration.Application.Validators;
using FoodDiary.Modules.Users.Domain.Entities;
using FoodDiary.Modules.Users.Domain.Contracts.ValueObjects.Ids;
using FluentValidation.Results;
using FoodDiary.Results;
using FoodDiary.Modules.Users.Access.Contracts.Common;
using FoodDiary.Modules.Users.Contracts.Common;
using FoodDiary.Modules.Users.Contracts.Models;

using FoodDiary.Modules.Hydration.Contracts.Models;

namespace FoodDiary.Modules.Hydration.Application.Tests;

[ExcludeFromCodeCoverage]
public class HydrationFeatureTests {
    private static ISender CreateHydrationSender(IHydrationEntryReadModelRepository repository) =>
        RequestTestSender.Create(new ReadHydrationEntriesQueryHandler(repository), new ReadHydrationDailyTotalQueryHandler(repository), new ReadHydrationDailyTotalsQueryHandler(repository));

    [Fact]
    public async Task CreateHydrationEntryCommandValidator_WithEmptyUserId_Fails() {
        var validator = new CreateHydrationEntryCommandValidator();
        var command = new CreateHydrationEntryCommand(Guid.Empty, DateTime.UtcNow, 250);

        ValidationResult result = await validator.ValidateAsync(command);

        Assert.False(result.IsValid);
    }

    [Fact]
    public async Task UpdateHydrationEntryCommandValidator_WithInvalidAmount_Fails() {
        var validator = new UpdateHydrationEntryCommandValidator();
        var command = new UpdateHydrationEntryCommand(Guid.NewGuid(), Guid.NewGuid(), DateTime.UtcNow, 0);

        ValidationResult result = await validator.ValidateAsync(command);

        Assert.False(result.IsValid);
    }

    [Fact]
    public async Task UpdateHydrationEntryCommandValidator_WithNoChanges_Fails() {
        var validator = new UpdateHydrationEntryCommandValidator();
        var command = new UpdateHydrationEntryCommand(
            Guid.NewGuid(),
            Guid.NewGuid(),
            TimestampUtc: null,
            AmountMl: null);

        ValidationResult result = await validator.ValidateAsync(command);

        Assert.False(result.IsValid);
        Assert.Contains(result.Errors, error => string.Equals(error.ErrorCode, "Validation.Required", StringComparison.Ordinal));
    }

    [Fact]
    public async Task GetHydrationDailyTotalQueryValidator_WithValidUserId_Passes() {
        var validator = new GetHydrationDailyTotalQueryValidator();
        var query = new GetHydrationDailyTotalQuery(Guid.NewGuid(), DateTime.UtcNow);

        ValidationResult result = await validator.ValidateAsync(query);

        Assert.True(result.IsValid);
    }

    [Fact]
    public async Task GetHydrationEntriesQueryValidator_WithEmptyUserId_Fails() {
        var validator = new GetHydrationEntriesQueryValidator();
        var query = new GetHydrationEntriesQuery(Guid.Empty, DateTime.UtcNow);

        ValidationResult result = await validator.ValidateAsync(query);

        Assert.False(result.IsValid);
    }

    [Theory]
    [InlineData(0)]
    [InlineData(-1)]
    [InlineData(10001)]
    public void HydrationValidators_ValidateAmount_WithOutOfRangeValue_Fails(int amountMl) {
        Result result = HydrationValidators.ValidateAmount(amountMl);

        ResultAssert.Failure(result);
        Assert.Equal("Validation.Invalid", result.Error.Code);
    }

    [Fact]
    public void HydrationValidators_ValidateAmount_WithValidValue_Passes() {
        Result result = HydrationValidators.ValidateAmount(500);

        ResultAssert.Success(result);
    }

    [Fact]
    public async Task GetHydrationDailyTotalQueryHandler_WhenUserIsMissing_ReturnsInvalidToken() {
        IUserHydrationProfileReadService userProfileReadService = Substitute.For<IUserHydrationProfileReadService>();
        userProfileReadService.GetHydrationProfileAsync(Arg.Any<UserId>(), Arg.Any<CancellationToken>(), Arg.Any<DateOnly?>())
            .Returns(Result.Failure<UserHydrationProfileModel>(AuthenticationErrors.InvalidToken));
        var user = User.Create("goal-missing@example.com", "hash");
        var service = new GetHydrationDailyTotalQueryHandler(CreateHydrationSender(new RecordingHydrationEntryRepository()), userProfileReadService, CreateCurrentUserAccessService(user));

        Result<HydrationDailyModel> result = await service.Handle(new GetHydrationDailyTotalQuery(user.Id.Value, DateTime.UtcNow), CancellationToken.None);

        ResultAssert.Failure(result);
        Assert.Equal("Authentication.InvalidToken", result.Error.Code);
    }

    [Fact]
    public async Task GetHydrationDailyTotalQueryHandler_WithUnspecifiedDate_PreservesCalendarDayAsUtc() {
        var user = User.Create("user@example.com", "hash");
        var repository = new RecordingHydrationEntryRepository();
        IUserHydrationProfileReadService hydrationGoalService = CreateHydrationProfileService(user);
        var handler = new GetHydrationDailyTotalQueryHandler(CreateHydrationSender(repository),
            hydrationGoalService,
            CreateCurrentUserAccessService(user));
        var queryDate = new DateTime(2026, 3, 26, 0, 0, 0, DateTimeKind.Unspecified);

        Result<HydrationDailyModel> result = await handler.Handle(
            new GetHydrationDailyTotalQuery(user.Id.Value, queryDate),
            CancellationToken.None);

        ResultAssert.Success(result);
        Assert.Equal(new DateTime(2026, 3, 26, 0, 0, 0, DateTimeKind.Utc), repository.LastDailyTotalDateUtc);
        Assert.Equal(new DateTime(2026, 3, 26, 0, 0, 0, DateTimeKind.Utc), result.Value.DateUtc);
        await hydrationGoalService.Received(1).GetHydrationProfileAsync(user.Id, CancellationToken.None, new DateOnly(2026, 3, 26));
    }

    [Fact]
    public async Task GetHydrationDailyTotalQueryHandler_WithEmptyUserId_ReturnsInvalidToken() {
        var handler = new GetHydrationDailyTotalQueryHandler(CreateHydrationSender(new RecordingHydrationEntryRepository()),
            CreateHydrationProfileService(User.Create("user@example.com", "hash")),
            CreateCurrentUserAccessService(User.Create("hydration-total-empty@example.com", "hash")));

        Result<HydrationDailyModel> result = await handler.Handle(
            new GetHydrationDailyTotalQuery(Guid.Empty, DateTime.UtcNow),
            CancellationToken.None);

        ResultAssert.Failure(result);
        Assert.Equal("Authentication.InvalidToken", result.Error.Code);
    }

    [Fact]
    public async Task GetHydrationDailyTotalQueryHandler_WithDeletedUser_ReturnsAccountDeleted() {
        var user = User.Create("deleted-hydration@example.com", "hash");
        user.DeleteAccount(DateTime.UtcNow);
        var handler = new GetHydrationDailyTotalQueryHandler(CreateHydrationSender(new RecordingHydrationEntryRepository()),
            CreateHydrationProfileService(user),
            CreateCurrentUserAccessService(user));

        Result<HydrationDailyModel> result = await handler.Handle(
            new GetHydrationDailyTotalQuery(user.Id.Value, DateTime.UtcNow),
            CancellationToken.None);

        ResultAssert.Failure(result);
        Assert.Equal("Authentication.AccountDeleted", result.Error.Code);
    }

    [Fact]
    public async Task GetHydrationDailyTotalQueryHandler_WhenUserCannotAccess_DoesNotReadGoal() {
        var user = User.Create("hydration-total-denied@example.com", "hash");
        IUserHydrationProfileReadService hydrationGoalService = Substitute.For<IUserHydrationProfileReadService>();
        var handler = new GetHydrationDailyTotalQueryHandler(CreateHydrationSender(new RecordingHydrationEntryRepository()),
            hydrationGoalService,
            CreateCurrentUserAccessService(User.Create("hydration-total-other@example.com", "hash")));

        Result<HydrationDailyModel> result = await handler.Handle(
            new GetHydrationDailyTotalQuery(user.Id.Value, DateTime.UtcNow),
            CancellationToken.None);

        ResultAssert.Failure(result, "Authentication.InvalidToken");
        await hydrationGoalService
            .DidNotReceive()
            .GetHydrationProfileAsync(Arg.Any<UserId>(), Arg.Any<CancellationToken>(), Arg.Any<DateOnly?>());
    }

    [Fact]
    public async Task GetHydrationDailyTotalQueryHandler_WhenGoalReadFails_ReturnsFailure() {
        var user = User.Create("hydration-goal-failure@example.com", "hash");
        IUserHydrationProfileReadService hydrationGoalService = Substitute.For<IUserHydrationProfileReadService>();
        hydrationGoalService
            .GetHydrationProfileAsync(user.Id, Arg.Any<CancellationToken>(), Arg.Any<DateOnly?>())
            .Returns(Task.FromResult(Result.Failure<UserHydrationProfileModel>(AuthenticationErrors.InvalidToken)));
        var handler = new GetHydrationDailyTotalQueryHandler(CreateHydrationSender(new RecordingHydrationEntryRepository()),
            hydrationGoalService,
            CreateCurrentUserAccessService(user));

        Result<HydrationDailyModel> result = await handler.Handle(
            new GetHydrationDailyTotalQuery(user.Id.Value, DateTime.UtcNow),
            CancellationToken.None);

        ResultAssert.Failure(result);
        Assert.Equal("Authentication.InvalidToken", result.Error.Code);
    }

    [Fact]
    public async Task HydrationEntryReadService_MapsReadModelsAndForwardsDailyTotals() {
        var userId = UserId.New();
        var date = new DateTime(2026, 6, 1, 0, 0, 0, DateTimeKind.Utc);
        Guid entryId = HydrationEntryId.New().Value;
        IHydrationEntryReadModelRepository repository = Substitute.For<IHydrationEntryReadModelRepository>();
        repository
            .GetByDateReadModelsAsync(userId, date, Arg.Any<CancellationToken>())
            .Returns(Task.FromResult<IReadOnlyList<HydrationEntryReadModel>>([
                new HydrationEntryReadModel(entryId, date.AddHours(9), 300),
            ]));
        repository
            .GetDailyTotalsAsync(userId, date, date.AddDays(1), Arg.Any<CancellationToken>())
            .Returns(Task.FromResult<IReadOnlyList<(DateTime Date, int TotalMl)>>([
                (date, 300),
                (date.AddDays(1), 500),
            ]));
        ISender service = RequestTestSender.Create(new ReadHydrationEntriesQueryHandler(repository), new ReadHydrationDailyTotalQueryHandler(repository), new ReadHydrationDailyTotalsQueryHandler(repository));

        IReadOnlyList<HydrationEntryModel> entries = await service.Send(new ReadHydrationEntriesQuery(userId, date), CancellationToken.None);
        IReadOnlyList<(DateTime Date, int TotalMl)> totals = await service.Send(new ReadHydrationDailyTotalsQuery(userId, date, date.AddDays(1)), CancellationToken.None);

        HydrationEntryModel entry = Assert.Single(entries);
        Assert.Equal(entryId, entry.Id);
        Assert.Equal(date.AddHours(9), entry.TimestampUtc);
        Assert.Equal(300, entry.AmountMl);
        Assert.Equal(2, totals.Count);
        Assert.Equal(500, totals[1].TotalMl);
    }

    [Fact]
    public async Task CreateHydrationEntryCommandHandler_WithUnspecifiedTimestamp_PreservesInstantAsUtc() {
        var user = User.Create("hydration-create@example.com", "hash");
        var repository = new InMemoryHydrationEntryRepository();
        IAchievementEvaluationOutbox evaluations = Substitute.For<IAchievementEvaluationOutbox>();
        var handler = new CreateHydrationEntryCommandHandler(repository, CreateCurrentUserAccessService(user), evaluations);
        var timestamp = new DateTime(2026, 3, 26, 14, 30, 0, DateTimeKind.Unspecified);

        Result<HydrationEntryModel> result = await handler.Handle(
            new CreateHydrationEntryCommand(user.Id.Value, timestamp, 250),
            CancellationToken.None);

        ResultAssert.Success(result);
        Assert.Equal(DateTimeKind.Utc, result.Value.TimestampUtc.Kind);
        Assert.Equal(DateTime.SpecifyKind(timestamp, DateTimeKind.Utc), result.Value.TimestampUtc);
        Assert.Equal(result.Value.TimestampUtc, repository.AddedEntry?.Timestamp);
        await evaluations.Received(1).EnqueueAsync(user.Id, CancellationToken.None);
    }

    [Fact]
    public async Task CreateHydrationEntryCommandHandler_WithEmptyUserId_ReturnsInvalidToken() {
        var handler = new CreateHydrationEntryCommandHandler(
            new InMemoryHydrationEntryRepository(),
            CreateCurrentUserAccessService(User.Create("hydration-create-empty@example.com", "hash")),
            Substitute.For<IAchievementEvaluationOutbox>());

        Result<HydrationEntryModel> result = await handler.Handle(
            new CreateHydrationEntryCommand(Guid.Empty, DateTime.UtcNow, 250),
            CancellationToken.None);

        ResultAssert.Failure(result);
        Assert.Equal("Authentication.InvalidToken", result.Error.Code);
    }

    [Fact]
    public async Task CreateHydrationEntryCommandHandler_WithDeletedUser_ReturnsAccountDeleted() {
        var user = User.Create("hydration-create-deleted@example.com", "hash");
        user.DeleteAccount(DateTime.UtcNow);
        var handler = new CreateHydrationEntryCommandHandler(
            new InMemoryHydrationEntryRepository(),
            CreateCurrentUserAccessService(user),
            Substitute.For<IAchievementEvaluationOutbox>());

        Result<HydrationEntryModel> result = await handler.Handle(
            new CreateHydrationEntryCommand(user.Id.Value, DateTime.UtcNow, 250),
            CancellationToken.None);

        ResultAssert.Failure(result);
        Assert.Equal("Authentication.AccountDeleted", result.Error.Code);
    }

    [Fact]
    public async Task CreateHydrationEntryCommandHandler_WithInvalidAmount_ReturnsValidationFailure() {
        var user = User.Create("hydration-create-invalid@example.com", "hash");
        var handler = new CreateHydrationEntryCommandHandler(
            new InMemoryHydrationEntryRepository(),
            CreateCurrentUserAccessService(user),
            Substitute.For<IAchievementEvaluationOutbox>());

        Result<HydrationEntryModel> result = await handler.Handle(
            new CreateHydrationEntryCommand(user.Id.Value, DateTime.UtcNow, 0),
            CancellationToken.None);

        ResultAssert.Failure(result);
        Assert.Equal("Validation.Invalid", result.Error.Code);
    }

    [Fact]
    public async Task CreateHydrationEntryCommandHandler_WhenSameTimestampIsUsedTwice_CreatesTwoEntries() {
        var user = User.Create("hydration-retry@example.com", "hash");
        var repository = new InMemoryHydrationEntryRepository();
        var handler = new CreateHydrationEntryCommandHandler(repository, CreateCurrentUserAccessService(user), Substitute.For<IAchievementEvaluationOutbox>());
        var command = new CreateHydrationEntryCommand(user.Id.Value, DateTime.UtcNow, 250);

        Result<HydrationEntryModel> first = await handler.Handle(command, CancellationToken.None);
        Result<HydrationEntryModel> second = await handler.Handle(command, CancellationToken.None);

        ResultAssert.Success(first);
        ResultAssert.Success(second);
        Assert.NotEqual(first.Value.Id, second.Value.Id);
    }

    [Fact]
    public async Task CreateHydrationEntryCommandHandler_WhenTimestampIsReusedWithDifferentAmount_CreatesSecondEntry() {
        var user = User.Create("hydration-conflict@example.com", "hash");
        var repository = new InMemoryHydrationEntryRepository();
        var handler = new CreateHydrationEntryCommandHandler(repository, CreateCurrentUserAccessService(user), Substitute.For<IAchievementEvaluationOutbox>());
        DateTime timestampUtc = DateTime.UtcNow;
        await handler.Handle(new CreateHydrationEntryCommand(user.Id.Value, timestampUtc, 250), CancellationToken.None);

        Result<HydrationEntryModel> second = await handler.Handle(
            new CreateHydrationEntryCommand(user.Id.Value, timestampUtc, 300),
            CancellationToken.None);

        ResultAssert.Success(second);
        Assert.Equal(300, second.Value.AmountMl);
    }

    [Fact]
    public async Task UpdateHydrationEntryCommandHandler_WithUnspecifiedTimestamp_PreservesInstantAsUtc() {
        var user = User.Create("hydration-update@example.com", "hash");
        var entry = HydrationEntry.Create(user.Id, new DateTime(2026, 3, 25, 12, 0, 0, DateTimeKind.Utc), 250);
        var repository = new InMemoryHydrationEntryRepository(entry);
        IAchievementEvaluationOutbox evaluations = Substitute.For<IAchievementEvaluationOutbox>();
        var handler = new UpdateHydrationEntryCommandHandler(repository, CreateCurrentUserAccessService(user), evaluations);
        var timestamp = new DateTime(2026, 3, 26, 14, 30, 0, DateTimeKind.Unspecified);

        Result<HydrationEntryModel> result = await handler.Handle(
            new UpdateHydrationEntryCommand(user.Id.Value, entry.Id.Value, timestamp, AmountMl: null),
            CancellationToken.None);

        ResultAssert.Success(result);
        Assert.Equal(DateTimeKind.Utc, result.Value.TimestampUtc.Kind);
        Assert.Equal(DateTime.SpecifyKind(timestamp, DateTimeKind.Utc), result.Value.TimestampUtc);
        await evaluations.Received(1).EnqueueAsync(user.Id, CancellationToken.None);
    }

    [Fact]
    public async Task UpdateHydrationEntryCommandHandler_WithValidAmount_UpdatesEntry() {
        var user = User.Create("hydration-update-amount@example.com", "hash");
        var entry = HydrationEntry.Create(user.Id, DateTime.UtcNow.AddHours(-1), 250);
        var repository = new InMemoryHydrationEntryRepository(entry);
        IAchievementEvaluationOutbox evaluations = Substitute.For<IAchievementEvaluationOutbox>();
        var handler = new UpdateHydrationEntryCommandHandler(repository, CreateCurrentUserAccessService(user), evaluations);

        Result<HydrationEntryModel> result = await handler.Handle(
            new UpdateHydrationEntryCommand(user.Id.Value, entry.Id.Value, TimestampUtc: null, 750),
            CancellationToken.None);

        ResultAssert.Success(result);
        Assert.Equal(750, result.Value.AmountMl);
        Assert.Empty(evaluations.ReceivedCalls());
    }

    [Fact]
    public async Task UpdateHydrationEntryCommandHandler_WithEmptyUserId_ReturnsInvalidToken() {
        var handler = new UpdateHydrationEntryCommandHandler(
            new InMemoryHydrationEntryRepository(),
            CreateCurrentUserAccessService(User.Create("hydration-update-empty@example.com", "hash")),
            Substitute.For<IAchievementEvaluationOutbox>());

        Result<HydrationEntryModel> result = await handler.Handle(
            new UpdateHydrationEntryCommand(Guid.Empty, Guid.NewGuid(), DateTime.UtcNow, 250),
            CancellationToken.None);

        ResultAssert.Failure(result);
        Assert.Equal("Authentication.InvalidToken", result.Error.Code);
    }

    [Fact]
    public async Task UpdateHydrationEntryCommandHandler_WithDeletedUser_ReturnsAccountDeleted() {
        var user = User.Create("hydration-update-deleted@example.com", "hash");
        user.DeleteAccount(DateTime.UtcNow);
        var entry = HydrationEntry.Create(user.Id, DateTime.UtcNow, 250);
        var handler = new UpdateHydrationEntryCommandHandler(
            new InMemoryHydrationEntryRepository(entry),
            CreateCurrentUserAccessService(user),
            Substitute.For<IAchievementEvaluationOutbox>());

        Result<HydrationEntryModel> result = await handler.Handle(
            new UpdateHydrationEntryCommand(user.Id.Value, entry.Id.Value, DateTime.UtcNow, 500),
            CancellationToken.None);

        ResultAssert.Failure(result);
        Assert.Equal("Authentication.AccountDeleted", result.Error.Code);
    }

    [Fact]
    public async Task UpdateHydrationEntryCommandHandler_WhenEntryMissing_ReturnsNotAccessible() {
        var user = User.Create("hydration-update-missing@example.com", "hash");
        var handler = new UpdateHydrationEntryCommandHandler(
            new InMemoryHydrationEntryRepository(),
            CreateCurrentUserAccessService(user),
            Substitute.For<IAchievementEvaluationOutbox>());
        var entryId = Guid.NewGuid();

        Result<HydrationEntryModel> result = await handler.Handle(
            new UpdateHydrationEntryCommand(user.Id.Value, entryId, DateTime.UtcNow, 500),
            CancellationToken.None);

        ResultAssert.Failure(result);
        Assert.Equal("HydrationEntry.NotAccessible", result.Error.Code);
    }

    [Fact]
    public async Task UpdateHydrationEntryCommandHandler_WithEntryFromOtherUser_ReturnsNotAccessible() {
        var user = User.Create("hydration-update-owner@example.com", "hash");
        var entry = HydrationEntry.Create(UserId.New(), DateTime.UtcNow, 250);
        var handler = new UpdateHydrationEntryCommandHandler(
            new InMemoryHydrationEntryRepository(entry),
            CreateCurrentUserAccessService(user),
            Substitute.For<IAchievementEvaluationOutbox>());

        Result<HydrationEntryModel> result = await handler.Handle(
            new UpdateHydrationEntryCommand(user.Id.Value, entry.Id.Value, DateTime.UtcNow, 500),
            CancellationToken.None);

        ResultAssert.Failure(result);
        Assert.Equal("HydrationEntry.NotAccessible", result.Error.Code);
    }

    [Fact]
    public async Task UpdateHydrationEntryCommandHandler_WithInvalidAmount_ReturnsValidationFailure() {
        var user = User.Create("hydration-update-invalid@example.com", "hash");
        var entry = HydrationEntry.Create(user.Id, DateTime.UtcNow, 250);
        var handler = new UpdateHydrationEntryCommandHandler(
            new InMemoryHydrationEntryRepository(entry),
            CreateCurrentUserAccessService(user),
            Substitute.For<IAchievementEvaluationOutbox>());

        Result<HydrationEntryModel> result = await handler.Handle(
            new UpdateHydrationEntryCommand(user.Id.Value, entry.Id.Value, DateTime.UtcNow, 0),
            CancellationToken.None);

        ResultAssert.Failure(result);
        Assert.Equal("Validation.Invalid", result.Error.Code);
    }

    [Fact]
    public async Task DeleteHydrationEntryCommandHandler_WithEmptyHydrationEntryId_ReturnsValidationFailure() {
        var handler = new DeleteHydrationEntryCommandHandler(
            new InMemoryHydrationEntryRepository(),
            CreateCurrentUserAccessService(User.Create("user@example.com", "hash")));

        Result result = await handler.Handle(
            new DeleteHydrationEntryCommand(Guid.NewGuid(), Guid.Empty),
            CancellationToken.None);

        ResultAssert.Failure(result);
        Assert.Equal("Validation.Invalid", result.Error.Code);
        Assert.Contains("HydrationEntryId", result.Error.Message, StringComparison.OrdinalIgnoreCase);
    }

    [Fact]
    public async Task DeleteHydrationEntryCommandHandler_WithEmptyUserId_ReturnsInvalidToken() {
        var handler = new DeleteHydrationEntryCommandHandler(
            new InMemoryHydrationEntryRepository(),
            CreateCurrentUserAccessService(User.Create("hydration-delete-empty@example.com", "hash")));

        Result result = await handler.Handle(
            new DeleteHydrationEntryCommand(Guid.Empty, Guid.NewGuid()),
            CancellationToken.None);

        ResultAssert.Failure(result);
        Assert.Equal("Authentication.InvalidToken", result.Error.Code);
    }

    [Fact]
    public async Task DeleteHydrationEntryCommandHandler_WithDeletedUser_ReturnsAccountDeleted() {
        var user = User.Create("hydration-delete-deleted@example.com", "hash");
        user.DeleteAccount(DateTime.UtcNow);
        var entry = HydrationEntry.Create(user.Id, DateTime.UtcNow, 250);
        var handler = new DeleteHydrationEntryCommandHandler(
            new InMemoryHydrationEntryRepository(entry),
            CreateCurrentUserAccessService(user));

        Result result = await handler.Handle(
            new DeleteHydrationEntryCommand(user.Id.Value, entry.Id.Value),
            CancellationToken.None);

        ResultAssert.Failure(result);
        Assert.Equal("Authentication.AccountDeleted", result.Error.Code);
    }

    [Fact]
    public async Task DeleteHydrationEntryCommandHandler_WhenEntryMissing_ReturnsNotAccessible() {
        var user = User.Create("hydration-delete-missing@example.com", "hash");
        var handler = new DeleteHydrationEntryCommandHandler(
            new InMemoryHydrationEntryRepository(),
            CreateCurrentUserAccessService(user));

        Result result = await handler.Handle(
            new DeleteHydrationEntryCommand(user.Id.Value, Guid.NewGuid()),
            CancellationToken.None);

        ResultAssert.Failure(result);
        Assert.Equal("HydrationEntry.NotAccessible", result.Error.Code);
    }

    [Fact]
    public async Task DeleteHydrationEntryCommandHandler_WithEntryFromOtherUser_ReturnsNotAccessible() {
        var user = User.Create("hydration-delete-owner@example.com", "hash");
        var entry = HydrationEntry.Create(UserId.New(), DateTime.UtcNow, 250);
        var handler = new DeleteHydrationEntryCommandHandler(
            new InMemoryHydrationEntryRepository(entry),
            CreateCurrentUserAccessService(user));

        Result result = await handler.Handle(
            new DeleteHydrationEntryCommand(user.Id.Value, entry.Id.Value),
            CancellationToken.None);

        ResultAssert.Failure(result);
        Assert.Equal("HydrationEntry.NotAccessible", result.Error.Code);
    }

    [Fact]
    public async Task DeleteHydrationEntryCommandHandler_WithOwnedEntry_DeletesEntry() {
        var user = User.Create("hydration-delete-success@example.com", "hash");
        var entry = HydrationEntry.Create(user.Id, DateTime.UtcNow, 250);
        var repository = new InMemoryHydrationEntryRepository(entry);
        var handler = new DeleteHydrationEntryCommandHandler(repository, CreateCurrentUserAccessService(user));

        Result result = await handler.Handle(
            new DeleteHydrationEntryCommand(user.Id.Value, entry.Id.Value),
            CancellationToken.None);

        ResultAssert.Success(result);
        Assert.Same(entry, repository.DeletedEntry);
    }

    [Fact]
    public async Task UpdateHydrationEntryCommandHandler_WithEmptyHydrationEntryId_ReturnsValidationFailure() {
        var handler = new UpdateHydrationEntryCommandHandler(
            new InMemoryHydrationEntryRepository(),
            CreateCurrentUserAccessService(User.Create("user@example.com", "hash")),
            Substitute.For<IAchievementEvaluationOutbox>());

        Result<HydrationEntryModel> result = await handler.Handle(
            new UpdateHydrationEntryCommand(Guid.NewGuid(), Guid.Empty, DateTime.UtcNow, 250),
            CancellationToken.None);

        ResultAssert.Failure(result);
        Assert.Equal("Validation.Invalid", result.Error.Code);
        Assert.Contains("HydrationEntryId", result.Error.Message, StringComparison.OrdinalIgnoreCase);
    }

    [Fact]
    public async Task GetHydrationEntriesQueryHandler_WithInvalidUserId_ReturnsInvalidToken() {
        var handler = new GetHydrationEntriesQueryHandler(CreateHydrationSender(new InMemoryHydrationEntryRepository()),
            CreateCurrentUserAccessService(User.Create("hydration-entries@example.com", "hash")));

        Result<IReadOnlyList<HydrationEntryModel>> result = await handler.Handle(new GetHydrationEntriesQuery(Guid.Empty, DateTime.UtcNow), CancellationToken.None);

        ResultAssert.Failure(result);
        Assert.Equal("Authentication.InvalidToken", result.Error.Code);
    }

    [Fact]
    public async Task GetHydrationEntriesQueryHandler_WithDeletedUser_ReturnsAccountDeleted() {
        var user = User.Create("deleted-hydration-entries@example.com", "hash");
        user.DeleteAccount(DateTime.UtcNow);
        var handler = new GetHydrationEntriesQueryHandler(CreateHydrationSender(new InMemoryHydrationEntryRepository()),
            CreateCurrentUserAccessService(user));

        Result<IReadOnlyList<HydrationEntryModel>> result = await handler.Handle(new GetHydrationEntriesQuery(user.Id.Value, DateTime.UtcNow), CancellationToken.None);

        ResultAssert.Failure(result);
        Assert.Equal("Authentication.AccountDeleted", result.Error.Code);
    }

    [Fact]
    public async Task GetHydrationEntriesQueryHandler_NormalizesDateAndMapsEntries() {
        var user = User.Create("hydration-entries-date@example.com", "hash");
        var repository = new InMemoryHydrationEntryRepository();
        HydrationEntry entry = await repository.AddAsync(HydrationEntry.Create(
            user.Id,
            new DateTime(2026, 5, 27, 0, 0, 0, DateTimeKind.Utc),
            350));
        await repository.AddAsync(HydrationEntry.Create(
            UserId.New(),
            new DateTime(2026, 5, 27, 0, 0, 0, DateTimeKind.Utc),
            250));
        var handler = new GetHydrationEntriesQueryHandler(CreateHydrationSender(repository), CreateCurrentUserAccessService(user));
        var dateOnly = new DateTime(2026, 5, 27, 0, 0, 0, DateTimeKind.Unspecified);

        Result<IReadOnlyList<HydrationEntryModel>> result = await handler.Handle(new GetHydrationEntriesQuery(user.Id.Value, dateOnly), CancellationToken.None);

        ResultAssert.Success(result);
        Assert.Equal(new DateTime(2026, 5, 27, 0, 0, 0, DateTimeKind.Utc), repository.LastGetByDateDateUtc);
        HydrationEntryModel model = Assert.Single(result.Value);
        Assert.Equal(entry.Id.Value, model.Id);
        Assert.Equal(350, model.AmountMl);
    }

    [ExcludeFromCodeCoverage]
    private sealed class RecordingHydrationEntryRepository
        : IHydrationEntryReadModelRepository, IHydrationEntryWriteRepository {
        public Task<IReadOnlyList<HydrationEntryReadModel>> GetRecentReadModelsAsync(UserId userId, DateTime startUtc, DateTime endUtc, int limit, CancellationToken cancellationToken = default) =>
            Task.FromResult<IReadOnlyList<HydrationEntryReadModel>>([]);

        public DateTime? LastDailyTotalDateUtc { get; private set; }

        public Task<HydrationEntry> AddAsync(HydrationEntry entry, CancellationToken cancellationToken = default) =>
            throw new NotSupportedException();

        public Task UpdateAsync(HydrationEntry entry, CancellationToken cancellationToken = default) =>
            throw new NotSupportedException();

        public Task DeleteAsync(HydrationEntry entry, CancellationToken cancellationToken = default) =>
            throw new NotSupportedException();

        public Task<HydrationEntry?> GetByIdForUpdateAsync(HydrationEntryId id, CancellationToken cancellationToken = default) =>
            throw new NotSupportedException();

        public Task<IReadOnlyList<HydrationEntry>> GetByDateAsync(UserId userId, DateTime dateUtc, CancellationToken cancellationToken = default) =>
            Task.FromResult<IReadOnlyList<HydrationEntry>>([]);

        public Task<IReadOnlyList<HydrationEntryReadModel>> GetByDateReadModelsAsync(
            UserId userId,
            DateTime dateUtc,
            CancellationToken cancellationToken = default) =>
            Task.FromResult<IReadOnlyList<HydrationEntryReadModel>>([]);

        public Task<int> GetDailyTotalAsync(UserId userId, DateTime dateUtc, CancellationToken cancellationToken = default) {
            LastDailyTotalDateUtc = dateUtc;
            return Task.FromResult(0);
        }

        public Task<IReadOnlyList<(DateTime Date, int TotalMl)>> GetDailyTotalsAsync(
            UserId userId, DateTime dateFrom, DateTime dateTo,
            CancellationToken cancellationToken = default, bool useExactBounds = false) =>
            throw new NotSupportedException();

    }

    private static ICurrentUserAccessService CreateCurrentUserAccessService(User user) {
        ICurrentUserAccessService service = Substitute.For<ICurrentUserAccessService>();
        Error? error = user.DeletedAt is null ? null : UserAuthenticationErrors.AccountDeleted;
        service
            .EnsureCanAccessAsync(Arg.Any<UserId>(), Arg.Any<CancellationToken>())
            .Returns(call => {
                UserId id = call.Arg<UserId>();
                return Task.FromResult(user.Id == id ? error : AuthenticationErrors.InvalidToken);
            });
        return service;
    }

    private static IUserHydrationProfileReadService CreateHydrationProfileService(User user) {
        IUserHydrationProfileReadService service = Substitute.For<IUserHydrationProfileReadService>();
        Error? error = user.DeletedAt is null ? null : UserAuthenticationErrors.AccountDeleted;
        service
            .GetHydrationProfileAsync(Arg.Any<UserId>(), Arg.Any<CancellationToken>(), Arg.Any<DateOnly?>())
            .Returns(call => {
                UserId id = call.Arg<UserId>();
                return Task.FromResult(user.Id == id
                    ? Result.Success(new UserHydrationProfileModel(user.HydrationGoal ?? user.WaterGoal))
                    : Result.Failure<UserHydrationProfileModel>(AuthenticationErrors.InvalidToken));
            });

        if (error is not null) {
            service
                .GetHydrationProfileAsync(user.Id, Arg.Any<CancellationToken>(), Arg.Any<DateOnly?>())
                .Returns(Task.FromResult(Result.Failure<UserHydrationProfileModel>(error)));
        }

        return service;
    }

    [ExcludeFromCodeCoverage]
    private sealed class InMemoryHydrationEntryRepository(HydrationEntry? entry = null)
        : IHydrationEntryReadModelRepository, IHydrationEntryWriteRepository {
        public Task<IReadOnlyList<HydrationEntryReadModel>> GetRecentReadModelsAsync(UserId userId, DateTime startUtc, DateTime endUtc, int limit, CancellationToken cancellationToken = default) =>
            Task.FromResult<IReadOnlyList<HydrationEntryReadModel>>([]);

        private HydrationEntry? _entry = entry;
        private readonly List<HydrationEntry> _entries = entry is null ? [] : [entry];
        public HydrationEntry? AddedEntry { get; private set; }
        public HydrationEntry? DeletedEntry { get; private set; }
        public DateTime? LastGetByDateDateUtc { get; private set; }

        public Task<HydrationEntry> AddAsync(HydrationEntry entry, CancellationToken cancellationToken = default) {
            AddedEntry = entry;
            _entry = entry;
            _entries.Add(entry);
            return Task.FromResult(entry);
        }

        public Task UpdateAsync(HydrationEntry entry, CancellationToken cancellationToken = default) {
            _entry = entry;
            return Task.CompletedTask;
        }

        public Task DeleteAsync(HydrationEntry entry, CancellationToken cancellationToken = default) {
            DeletedEntry = entry;
            _entry = null;
            _entries.Remove(entry);
            return Task.CompletedTask;
        }

        public Task<HydrationEntry?> GetByIdForUpdateAsync(HydrationEntryId id, CancellationToken cancellationToken = default) =>
            Task.FromResult(_entry?.Id == id ? _entry : null);

        public Task<IReadOnlyList<HydrationEntry>> GetByDateAsync(UserId userId, DateTime dateUtc, CancellationToken cancellationToken = default) {
            LastGetByDateDateUtc = dateUtc;
            var entries = _entries
                .Where(entry => entry.UserId == userId && entry.Timestamp.Date == dateUtc.Date)
                .ToList();
            return Task.FromResult<IReadOnlyList<HydrationEntry>>(entries);
        }

        public async Task<IReadOnlyList<HydrationEntryReadModel>> GetByDateReadModelsAsync(
            UserId userId,
            DateTime dateUtc,
            CancellationToken cancellationToken = default) {
            IReadOnlyList<HydrationEntry> entries = await GetByDateAsync(userId, dateUtc, cancellationToken).ConfigureAwait(false);
            return [.. entries.Select(entry => new HydrationEntryReadModel(entry.Id.Value, entry.Timestamp, entry.AmountMl))];
        }

        public Task<int> GetDailyTotalAsync(UserId userId, DateTime dateUtc, CancellationToken cancellationToken = default) =>
            Task.FromResult(0);

        public Task<IReadOnlyList<(DateTime Date, int TotalMl)>> GetDailyTotalsAsync(
            UserId userId, DateTime dateFrom, DateTime dateTo,
            CancellationToken cancellationToken = default, bool useExactBounds = false) =>
            Task.FromResult<IReadOnlyList<(DateTime, int)>>([]);

    }
}
