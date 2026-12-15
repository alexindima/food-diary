using FoodDiary.JobManager.Services;
using FoodDiary.Mediator;
using FoodDiary.Modules.Users.Contracts.Commands.ActivatePendingBodyGoals;
using FoodDiary.Modules.Users.Contracts.Common;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Logging.Abstractions;
using NSubstitute;

namespace FoodDiary.JobManager.Tests;

[ExcludeFromCodeCoverage]
public sealed class PendingBodyGoalsJobTests {
    private const string JobName = "users.pending_body_goals";

    [Theory]
    [InlineData(false)]
    [InlineData(true)]
    public async Task Execute_EmptyOrPartiallyFailedRun_UsesIsolatedScopesAndRecordsOutcome(bool includeFailure) {
        var first = Guid.NewGuid();
        var next = Guid.NewGuid();
        IPendingBodyGoalReader candidates = Substitute.For<IPendingBodyGoalReader>();
        Guid[] due = includeFailure ? [first, next] : [];
        candidates.GetDueUserIdsAsync(Arg.Any<DateTime>(), CancellationToken.None)
            .Returns(due.ToAsyncEnumerable());
        var senders = new List<ISender>();
        var services = new ServiceCollection();
        services.AddScoped(_ => {
            ISender sender = Substitute.For<ISender>();
            sender.Send(new ActivatePendingBodyGoalsCommand(first), CancellationToken.None)
                .Returns(Task.FromException<bool>(new InvalidOperationException("Synthetic owner failure")));
            sender.Send(new ActivatePendingBodyGoalsCommand(next), CancellationToken.None).Returns(returnThis: true);
            senders.Add(sender);
            return sender;
        });
        await using ServiceProvider provider = services.BuildServiceProvider();
        using var tracker = new JobExecutionStateTracker();
        var job = new PendingBodyGoalsJob(candidates, provider.GetRequiredService<IServiceScopeFactory>(),
            new JobExecutionObserver(TimeProvider.System, tracker), NullLogger<PendingBodyGoalsJob>.Instance);

        await job.Execute();

        JobExecutionStateSnapshot? state = tracker.GetSnapshot(JobName);
        Assert.NotNull(state);
        if (includeFailure) {
            Assert.Equal(1, state.Value.ConsecutiveFailures);
            Assert.Equal(2, senders.Count);
            await senders[0].Received(1).Send(new ActivatePendingBodyGoalsCommand(first), CancellationToken.None);
            await senders[1].Received(1).Send(new ActivatePendingBodyGoalsCommand(next), CancellationToken.None);
        } else {
            Assert.NotNull(state.Value.LastSucceededAtUtc);
            Assert.Empty(senders);
        }
    }
}
