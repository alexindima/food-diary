using FoodDiary.Application.Contracts.Common.Abstractions.Persistence;
using FoodDiary.Modules.Dietologist.Application.Abstractions.Common;
using FoodDiary.Modules.Dietologist.Application.Abstractions.Models;
using FoodDiary.Modules.Dietologist.Application.Models;
using FoodDiary.Modules.Dietologist.Application.Queries.GetMyClientTaskPlan;
using FoodDiary.Modules.Dietologist.Domain.Enums;
using FoodDiary.Modules.Users.Access.Contracts.Common;
using FoodDiary.Modules.Users.Domain.Contracts.ValueObjects.Ids;
using FoodDiary.Results;

namespace FoodDiary.Modules.Dietologist.Application.Tests;

[ExcludeFromCodeCoverage]
public sealed class GetMyClientTaskPlanQueryHandlerTests {
    private static readonly DateTime Start = new(2025, 10, 19, 22, 0, 0, DateTimeKind.Utc);
    private static readonly DateTime End = Start.AddDays(7).AddHours(1);
    private readonly UserId _client = UserId.New();
    private readonly IClientTaskReadModelRepository _tasks = Substitute.For<IClientTaskReadModelRepository>();
    private readonly ICurrentUserAccessService _access = Substitute.For<ICurrentUserAccessService>();

    [Fact]
    public async Task ReadsThreeFilteredPagesInsideOneSnapshotForAWeekWithClockChange() {
        using var source = new CancellationTokenSource();
        var snapshot = new PlanSnapshot(source.Token);
        ClientTaskReadModel scheduled = CreateTask(Start.AddDays(2));
        ClientTaskReadModel undated = CreateTask(dueAtUtc: null);
        _tasks.GetByClientAsync(_client, page: 1, limit: 1,
            new ClientTaskFilter(Archived: false, OpenOnly: true), source.Token).Returns([scheduled]);
        _tasks.GetByClientAsync(_client, page: 1, limit: 7,
            new ClientTaskFilter(Archived: false, UndatedOnly: true), source.Token).Returns([undated]);
        _tasks.GetByClientAsync(_client, page: 1, limit: 100,
            new ClientTaskFilter(Archived: false, FromUtc: Start, ToUtc: End), source.Token).Returns([scheduled]);

        Result<ClientTaskPlanModel> result = await Handler(snapshot).Handle(
            new GetMyClientTaskPlanQuery(_client.Value, Start, End, Limit: 7), CancellationToken.None);

        ResultAssert.Success(result);
        Assert.True(result.Value.HasTasks);
        Assert.Equal(undated.Id, Assert.Single(result.Value.Undated).Id);
        ClientTaskModel dated = Assert.Single(result.Value.Scheduled);
        Assert.Equal(scheduled.Id, dated.Id);
        Assert.Equal(dated, result.Value.Nearest);
        Assert.True(dated.IsOverdue);
        Assert.Equal(1, snapshot.Executions);
        Assert.Equal(3, _tasks.ReceivedCalls().Count());
    }

    [Theory]
    [InlineData(true)]
    [InlineData(false)]
    public async Task ChecksHistoryOnlyForAnEmptyPlanWithoutReturningOutOfWindowTasks(bool hasHistory) {
        var snapshot = new PlanSnapshot(CancellationToken.None);
        _tasks.GetByClientAsync(_client, page: 1, Arg.Any<int>(), Arg.Any<ClientTaskFilter>(), CancellationToken.None)
            .Returns(Array.Empty<ClientTaskReadModel>());
        ClientTaskReadModel[] history = hasHistory
            ? [CreateTask(Start.AddDays(-2)) with { Status = ClientTaskStatus.Completed }]
            : [];
        _tasks.GetByClientAsync(_client, page: 1, limit: 1, new ClientTaskFilter(Archived: false), CancellationToken.None)
            .Returns(history);

        Result<ClientTaskPlanModel> result = await Handler(snapshot).Handle(
            new GetMyClientTaskPlanQuery(_client.Value, Start, End), CancellationToken.None);

        ResultAssert.Success(result);
        Assert.Equal(hasHistory, result.Value.HasTasks);
        Assert.Null(result.Value.Nearest);
        Assert.Empty(result.Value.Undated);
        Assert.Empty(result.Value.Scheduled);
        Assert.Equal(1, snapshot.Executions);
        Assert.Equal(4, _tasks.ReceivedCalls().Count());
        await _tasks.Received(1).GetByClientAsync(_client, page: 1, limit: 12,
            new ClientTaskFilter(Archived: false, UndatedOnly: true), CancellationToken.None);
    }

    [Theory]
    [InlineData(0, 12)]
    [InlineData(-1, 12)]
    [InlineData(193, 12)]
    [InlineData(168, 0)]
    [InlineData(168, 101)]
    public async Task RejectsInvalidRangesAndPageSizesBeforeReading(int hours, int limit) {
        var snapshot = new PlanSnapshot(CancellationToken.None);
        Result<ClientTaskPlanModel> result = await Handler(snapshot).Handle(
            new GetMyClientTaskPlanQuery(_client.Value, Start, Start.AddHours(hours), limit), CancellationToken.None);

        ResultAssert.Failure(result, "Validation.Invalid");
        Assert.Equal(0, snapshot.Executions);
        Assert.Empty(_tasks.ReceivedCalls());
    }

    [Fact]
    public async Task DoesNotReadTasksWhenAccessIsDenied() {
        _access.EnsureCanAccessAsync(_client, CancellationToken.None).Returns(DietologistErrors.AccessDenied);
        var snapshot = new PlanSnapshot(CancellationToken.None);
        Result<ClientTaskPlanModel> result = await Handler(snapshot).Handle(
            new GetMyClientTaskPlanQuery(_client.Value, Start, End), CancellationToken.None);

        ResultAssert.Failure(result, DietologistErrors.AccessDenied.Code);
        Assert.Equal(0, snapshot.Executions);
        Assert.Empty(_tasks.ReceivedCalls());
    }

    private GetMyClientTaskPlanQueryHandler Handler(PlanSnapshot snapshot) {
        TimeProvider clock = Substitute.For<TimeProvider>();
        clock.GetUtcNow().Returns(new DateTimeOffset(End));
        return new(_tasks, _access, clock, snapshot);
    }

    private ClientTaskReadModel CreateTask(DateTime? dueAtUtc) =>
        new(Guid.NewGuid(), Guid.NewGuid(), _client.Value, "Task", Details: null, dueAtUtc,
            ClientTaskStatus.Open, Start.AddDays(-3), StatusChangedAtUtc: null, CanChangeStatus: true);

    [ExcludeFromCodeCoverage]
    private sealed class PlanSnapshot(CancellationToken token) : IReadSnapshotExecutor {
        public int Executions { get; private set; }

        public Task<T> ExecuteAsync<T>(ReadSnapshotBudget budget, Func<CancellationToken, Task<T>> operation,
            CancellationToken cancellationToken = default) {
            Executions++;
            Assert.Equal(5, budget.MaximumQueries);
            return operation(token);
        }
    }
}
