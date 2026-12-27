using FoodDiary.Authentication.Contracts.Authentication.Common;
using FoodDiary.Mediator;
using FoodDiary.Testing;
using FoodDiary.Modules.Exercises.Application.Queries.ReadExerciseCalories;
using FoodDiary.Modules.Exercises.Application.Queries.ReadExerciseCalorieTotals;
using FoodDiary.Modules.Exercises.Contracts.Queries.ReadExerciseCalorieTotals;
using FoodDiary.Modules.Exercises.Application.Queries.ReadExerciseEntries;
using FoodDiary.Modules.Exercises.Contracts.Queries.ReadExerciseEntries;
using FoodDiary.Modules.Exercises.Domain.ValueObjects.Ids;
using FoodDiary.Modules.Exercises.Domain.Enums;
using FoodDiary.Modules.Exercises.Domain.Entities.Tracking;
using FoodDiary.Modules.Exercises.Application.Commands.CreateExerciseEntry;
using FoodDiary.Modules.Exercises.Application.Commands.DeleteExerciseEntry;
using FoodDiary.Modules.Exercises.Application.Commands.UpdateExerciseEntry;
using FoodDiary.Modules.Exercises.Application.Abstractions.Common;
using FoodDiary.Modules.Exercises.Application.Abstractions.Models;
using FoodDiary.Modules.Users.Access.Contracts.Common;
using FoodDiary.Modules.Exercises.Application.Queries.GetExerciseEntries;
using FoodDiary.Modules.Users.Domain.Contracts.ValueObjects.Ids;
using FoodDiary.Results;
using FoodDiary.Modules.Exercises.Contracts.Models;

namespace FoodDiary.Modules.Exercises.Application.Tests;

[ExcludeFromCodeCoverage]
public class ExercisesFeatureTests {
    [Fact]
    public async Task CreateExerciseEntry_WithValidData_Succeeds() {
        var repo = new InMemoryExerciseEntryRepository();
        var handler = new CreateExerciseEntryCommandHandler(repo, CreateCurrentUserAccessService());

        Result<ExerciseEntryModel> result = await handler.Handle(
            new CreateExerciseEntryCommand(Guid.NewGuid(), DateTime.UtcNow, "Running", 30, 250, "Jog", Notes: null),
            CancellationToken.None);

        ResultAssert.Success(result);
        Assert.Equal("Running", result.Value.ExerciseType);
        Assert.Equal(30, result.Value.DurationMinutes);
        Assert.Equal("Jog", result.Value.Name);
    }

    [Fact]
    public async Task CreateExerciseEntry_WithInvalidExerciseType_DefaultsToOther() {
        var repo = new InMemoryExerciseEntryRepository();
        var handler = new CreateExerciseEntryCommandHandler(repo, CreateCurrentUserAccessService());

        Result<ExerciseEntryModel> result = await handler.Handle(
            new CreateExerciseEntryCommand(Guid.NewGuid(), DateTime.UtcNow, "UnknownType", 30, 100, Name: null, Notes: null),
            CancellationToken.None);

        ResultAssert.Success(result);
        Assert.Equal("Other", result.Value.ExerciseType);
    }

    [Fact]
    public async Task CreateExerciseEntry_WithNullUserId_ReturnsFailure() {
        var handler = new CreateExerciseEntryCommandHandler(new InMemoryExerciseEntryRepository(), CreateCurrentUserAccessService());

        Result<ExerciseEntryModel> result = await handler.Handle(
            new CreateExerciseEntryCommand(UserId: null, DateTime.UtcNow, "Running", 30, 100, Name: null, Notes: null),
            CancellationToken.None);

        ResultAssert.Failure(result);
    }

    [Fact]
    public async Task CreateExerciseEntry_WhenUserCannotAccess_ReturnsInvalidToken() {
        var handler = new CreateExerciseEntryCommandHandler(
            new InMemoryExerciseEntryRepository(),
            CreateCurrentUserAccessService(AuthenticationErrors.InvalidToken));

        Result<ExerciseEntryModel> result = await handler.Handle(
            new CreateExerciseEntryCommand(Guid.NewGuid(), DateTime.UtcNow, "Running", 30, 100, Name: null, Notes: null),
            CancellationToken.None);

        ResultAssert.Failure(result, "Authentication.InvalidToken");
    }

    [Fact]
    public async Task CreateExerciseEntry_WithDomainInvalidInput_ReturnsValidationFailure() {
        var repo = new InMemoryExerciseEntryRepository();
        var handler = new CreateExerciseEntryCommandHandler(repo, CreateCurrentUserAccessService());

        Result<ExerciseEntryModel> result = await handler.Handle(
            new CreateExerciseEntryCommand(
                Guid.NewGuid(),
                DateTime.UtcNow,
                "Running",
                1441,
                10_001,
                new string('n', 257),
                Notes: null),
            CancellationToken.None);

        ResultAssert.Failure(result, "Validation.Invalid");
    }

    [Fact]
    public async Task DeleteExerciseEntry_WhenExists_Succeeds() {
        var userId = UserId.New();
        var entry = ExerciseEntry.Create(userId, DateTime.UtcNow, ExerciseType.Running, 30, 200);
        var repo = new InMemoryExerciseEntryRepository();
        repo.Seed(entry);

        var handler = new DeleteExerciseEntryCommandHandler(repo, CreateCurrentUserAccessService());
        Result result = await handler.Handle(
            new DeleteExerciseEntryCommand(userId.Value, entry.Id.Value), CancellationToken.None);

        ResultAssert.Success(result);
        Assert.True(repo.DeleteCalled);
    }

    [Fact]
    public async Task DeleteExerciseEntry_WhenNotFound_ReturnsFailure() {
        var handler = new DeleteExerciseEntryCommandHandler(new InMemoryExerciseEntryRepository(), CreateCurrentUserAccessService());

        Result result = await handler.Handle(
            new DeleteExerciseEntryCommand(Guid.NewGuid(), Guid.NewGuid()), CancellationToken.None);

        ResultAssert.Failure(result);
        Assert.Equal("Exercise.NotAccessible", result.Error.Code);
    }

    [Fact]
    public async Task DeleteExerciseEntry_WithNullUserId_ReturnsFailure() {
        var handler = new DeleteExerciseEntryCommandHandler(new InMemoryExerciseEntryRepository(), CreateCurrentUserAccessService());

        Result result = await handler.Handle(
            new DeleteExerciseEntryCommand(UserId: null, Guid.NewGuid()), CancellationToken.None);

        ResultAssert.Failure(result);
    }

    [Fact]
    public async Task DeleteExerciseEntry_WithEmptyEntryId_ReturnsValidationFailure() {
        var handler = new DeleteExerciseEntryCommandHandler(new InMemoryExerciseEntryRepository(), CreateCurrentUserAccessService());

        Result result = await handler.Handle(
            new DeleteExerciseEntryCommand(Guid.NewGuid(), Guid.Empty),
            CancellationToken.None);

        ResultAssert.Failure(result, "Validation.Invalid");
        Assert.Contains("EntryId", result.Error.Message, StringComparison.OrdinalIgnoreCase);
    }

    [Fact]
    public async Task DeleteExerciseEntry_WhenUserCannotAccess_ReturnsInvalidToken() {
        var handler = new DeleteExerciseEntryCommandHandler(
            new InMemoryExerciseEntryRepository(),
            CreateCurrentUserAccessService(AuthenticationErrors.InvalidToken));

        Result result = await handler.Handle(
            new DeleteExerciseEntryCommand(Guid.NewGuid(), Guid.NewGuid()), CancellationToken.None);

        ResultAssert.Failure(result, "Authentication.InvalidToken");
    }

    [Fact]
    public async Task UpdateExerciseEntry_WhenExists_Succeeds() {
        var userId = UserId.New();
        var entry = ExerciseEntry.Create(userId, DateTime.UtcNow, ExerciseType.Running, 30, 200);
        var repo = new InMemoryExerciseEntryRepository();
        repo.Seed(entry);

        var handler = new UpdateExerciseEntryCommandHandler(repo, CreateCurrentUserAccessService());
        Result<ExerciseEntryModel> result = await handler.Handle(
            new UpdateExerciseEntryCommand(userId.Value, entry.Id.Value, "Swimming", 45, CaloriesBurned: null, Name: null, ClearName: false, Notes: null, ClearNotes: false, Date: null),
            CancellationToken.None);

        ResultAssert.Success(result);
        Assert.Equal(45, result.Value.DurationMinutes);
    }

    [Fact]
    public async Task UpdateExerciseEntry_WhenNotFound_ReturnsFailure() {
        var handler = new UpdateExerciseEntryCommandHandler(new InMemoryExerciseEntryRepository(), CreateCurrentUserAccessService());

        Result<ExerciseEntryModel> result = await handler.Handle(
            new UpdateExerciseEntryCommand(Guid.NewGuid(), Guid.NewGuid(), ExerciseType: null, DurationMinutes: null, CaloriesBurned: null, Name: null, ClearName: false, Notes: null, ClearNotes: false, Date: null),
            CancellationToken.None);

        ResultAssert.Failure(result);
        Assert.Equal("Exercise.NotAccessible", result.Error.Code);
    }

    [Fact]
    public async Task UpdateExerciseEntry_WithNullUserId_ReturnsFailure() {
        var handler = new UpdateExerciseEntryCommandHandler(new InMemoryExerciseEntryRepository(), CreateCurrentUserAccessService());

        Result<ExerciseEntryModel> result = await handler.Handle(
            new UpdateExerciseEntryCommand(UserId: null, Guid.NewGuid(), ExerciseType: null, DurationMinutes: null, CaloriesBurned: null, Name: null, ClearName: false, Notes: null, ClearNotes: false, Date: null),
            CancellationToken.None);

        ResultAssert.Failure(result);
    }

    [Fact]
    public async Task UpdateExerciseEntry_WithEmptyEntryId_ReturnsValidationFailure() {
        var handler = new UpdateExerciseEntryCommandHandler(new InMemoryExerciseEntryRepository(), CreateCurrentUserAccessService());

        Result<ExerciseEntryModel> result = await handler.Handle(
            new UpdateExerciseEntryCommand(Guid.NewGuid(), Guid.Empty, ExerciseType: null, DurationMinutes: null, CaloriesBurned: null, Name: null, ClearName: false, Notes: null, ClearNotes: false, Date: null),
            CancellationToken.None);

        ResultAssert.Failure(result, "Validation.Invalid");
        Assert.Contains("EntryId", result.Error.Message, StringComparison.OrdinalIgnoreCase);
    }

    [Fact]
    public async Task UpdateExerciseEntry_WhenUserCannotAccess_ReturnsInvalidToken() {
        var handler = new UpdateExerciseEntryCommandHandler(
            new InMemoryExerciseEntryRepository(),
            CreateCurrentUserAccessService(AuthenticationErrors.InvalidToken));

        Result<ExerciseEntryModel> result = await handler.Handle(
            new UpdateExerciseEntryCommand(Guid.NewGuid(), Guid.NewGuid(), ExerciseType: null, DurationMinutes: null, CaloriesBurned: null, Name: null, ClearName: false, Notes: null, ClearNotes: false, Date: null),
            CancellationToken.None);

        ResultAssert.Failure(result, "Authentication.InvalidToken");
    }

    [Fact]
    public async Task UpdateExerciseEntry_WithDomainInvalidInput_ReturnsValidationFailureBeforeLookup() {
        var handler = new UpdateExerciseEntryCommandHandler(
            new InMemoryExerciseEntryRepository(),
            CreateCurrentUserAccessService());

        Result<ExerciseEntryModel> result = await handler.Handle(
            new UpdateExerciseEntryCommand(
                Guid.NewGuid(),
                Guid.NewGuid(),
                ExerciseType: null,
                DurationMinutes: null,
                CaloriesBurned: double.NegativeInfinity,
                Name: null,
                ClearName: false,
                Notes: null,
                ClearNotes: false,
                Date: null),
            CancellationToken.None);

        ResultAssert.Failure(result, "Validation.Invalid");
    }

    [Fact]
    public async Task GetExerciseEntries_ReturnsModels() {
        var userId = UserId.New();
        var entry = ExerciseEntry.Create(userId, DateTime.UtcNow, ExerciseType.Running, 30, 200);
        var repo = new InMemoryExerciseEntryRepository();
        repo.Seed(entry);

        var handler = new GetExerciseEntriesQueryHandler(RequestTestSender.Create(new ReadExerciseEntriesQueryHandler(repo)), Substitute.For<ICurrentUserAccessService>());
        Result<IReadOnlyList<ExerciseEntryModel>> result = await handler.Handle(
            new GetExerciseEntriesQuery(userId.Value, DateTime.UtcNow.AddDays(-1), DateTime.UtcNow.AddDays(1)),
            CancellationToken.None);

        ResultAssert.Success(result);
        Assert.Single(result.Value);
    }

    [Fact]
    public async Task ReadExerciseCalorieTotals_RespectsUserRangeAndDailySubset() {
        var owner = UserId.New();
        var day = new DateTime(2026, 4, 15, 0, 0, 0, DateTimeKind.Utc);
        var repository = new InMemoryExerciseEntryRepository();
        repository.Seed(ExerciseEntry.Create(owner, day.AddDays(-28), ExerciseType.Cardio, 15, 110));
        repository.Seed(ExerciseEntry.Create(owner, day, ExerciseType.Cycling, 30, 210));
        repository.Seed(ExerciseEntry.Create(owner, day.AddDays(-29), ExerciseType.Cardio, 20, 100));
        repository.Seed(ExerciseEntry.Create(UserId.New(), day, ExerciseType.Cardio, 45, 330));
        var handler = new ReadExerciseCalorieTotalsQueryHandler(repository);

        ExerciseCalorieTotals totals = await handler.Handle(new ReadExerciseCalorieTotalsQuery(owner, day.AddDays(-28), day), CancellationToken.None);

        Assert.Equal(210, totals.Day);
        Assert.Equal(320, totals.Period);
    }

    [Fact]
    public async Task ExerciseEntryReadService_MapsReadModels() {
        var userId = UserId.New();
        var entry = ExerciseEntry.Create(userId, new DateTime(2026, 5, 1, 12, 0, 0, DateTimeKind.Utc), ExerciseType.Cycling, 45, 320, "Bike", "Outdoor");
        var repo = new InMemoryExerciseEntryRepository();
        repo.Seed(entry);
        ISender service = RequestTestSender.Create(new ReadExerciseEntriesQueryHandler(repo), new ReadExerciseCaloriesQueryHandler(repo));

        IReadOnlyList<ExerciseEntryModel> result = await service.Send(new ReadExerciseEntriesQuery(userId, DateTime.UtcNow.AddDays(-1), DateTime.UtcNow.AddDays(1)), CancellationToken.None);

        ExerciseEntryModel model = Assert.Single(result);
        Assert.Multiple(
            () => Assert.Equal(entry.Id.Value, model.Id),
            () => Assert.Equal("Cycling", model.ExerciseType),
            () => Assert.Equal("Bike", model.Name),
            () => Assert.Equal(45, model.DurationMinutes),
            () => Assert.Equal(320, model.CaloriesBurned),
            () => Assert.Equal("Outdoor", model.Notes));
    }

    [Fact]
    public async Task GetExerciseEntries_WithNullUserId_ReturnsFailure() {
        var handler = new GetExerciseEntriesQueryHandler(RequestTestSender.Create(new ReadExerciseEntriesQueryHandler(new InMemoryExerciseEntryRepository())), Substitute.For<ICurrentUserAccessService>());

        Result<IReadOnlyList<ExerciseEntryModel>> result = await handler.Handle(
            new GetExerciseEntriesQuery(UserId: null, DateTime.UtcNow.AddDays(-1), DateTime.UtcNow),
            CancellationToken.None);

        ResultAssert.Failure(result);
    }

    [ExcludeFromCodeCoverage]
    private sealed class InMemoryExerciseEntryRepository : IExerciseEntryRepository {
        private readonly List<ExerciseEntry> _entries = [];
        public bool DeleteCalled { get; private set; }

        public void Seed(ExerciseEntry entry) => _entries.Add(entry);

        public Task<ExerciseEntry> AddAsync(ExerciseEntry entry, CancellationToken ct = default) {
            _entries.Add(entry);
            return Task.FromResult(entry);
        }

        public Task UpdateAsync(ExerciseEntry entry, CancellationToken ct = default) => Task.CompletedTask;

        public Task DeleteAsync(ExerciseEntry entry, CancellationToken ct = default) {
            DeleteCalled = true;
            _entries.Remove(entry);
            return Task.CompletedTask;
        }

        public Task<ExerciseEntry?> GetByIdAsync(ExerciseEntryId id, UserId userId, bool asTracking = false, CancellationToken ct = default) =>
            Task.FromResult(_entries.FirstOrDefault(e => e.Id == id && e.UserId == userId));

        public Task<IReadOnlyList<ExerciseEntry>> GetByDateRangeAsync(UserId userId, DateTime dateFrom, DateTime dateTo, CancellationToken ct = default) =>
            Task.FromResult<IReadOnlyList<ExerciseEntry>>(_entries.Where(e => e.UserId == userId).ToList());

        public Task<IReadOnlyList<ExerciseEntryReadModel>> GetByDateRangeReadModelsAsync(
            UserId userId,
            DateTime dateFrom,
            DateTime dateTo,
            CancellationToken ct = default) =>
            Task.FromResult<IReadOnlyList<ExerciseEntryReadModel>>([.. _entries
                .Where(entry => entry.UserId == userId)
                .Select(entry => new ExerciseEntryReadModel(
                    entry.Id.Value,
                    entry.Date,
                    entry.ExerciseType.ToString(),
                    entry.Name,
                    entry.DurationMinutes,
                    entry.CaloriesBurned,
                    entry.Notes))]);

        public Task<(double Day, double Period)> GetCalorieTotalsAsync(
            UserId userId, DateTime dateFrom, DateTime dateTo, CancellationToken cancellationToken = default) {
            ExerciseEntry[] entries = [.. _entries.Where(entry => entry.UserId == userId && entry.Date >= dateFrom.Date && entry.Date <= dateTo.Date)];
            return Task.FromResult((entries.Where(entry => entry.Date == dateTo.Date).Sum(entry => entry.CaloriesBurned),
                entries.Sum(entry => entry.CaloriesBurned)));
        }

        public Task<double> GetTotalCaloriesBurnedAsync(UserId userId, DateTime dateUtc, CancellationToken cancellationToken = default) => Task.FromResult(0.0);

    }

    private static ICurrentUserAccessService CreateCurrentUserAccessService(Error? accessError = null) =>
        new StubCurrentUserAccessService(accessError);

    [ExcludeFromCodeCoverage]
    private sealed class StubCurrentUserAccessService(Error? accessError) : ICurrentUserAccessService {
        public Task<Error?> EnsureCanAccessAsync(UserId userId, CancellationToken cancellationToken = default) =>
            Task.FromResult(accessError);
    }
}
