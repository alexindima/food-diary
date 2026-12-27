using FoodDiary.Mediator;
using FoodDiary.Modules.Ai.Contracts.Commands.ProcessNextFoodRecognition;
using FoodDiary.JobManager.Services;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Logging.Abstractions;

namespace FoodDiary.JobManager.Tests;

[ExcludeFromCodeCoverage]
public sealed class FoodRecognitionWorkerTests {
    [Theory]
    [InlineData("processed")]
    [InlineData("elapsed")]
    [InlineData("idle")]
    [InlineData("error")]
    public async Task ExecuteAsync_ContinuesAfterWorkIdleOrFailureAndDisposesEveryScope(string firstOutcome) {
        var state = new ProcessorState(firstOutcome);
        await using ServiceProvider services = new ServiceCollection()
            .AddFoodDiaryMediator(_ => { }).AddSingleton(state).AddScoped<IRequestHandler<ProcessNextFoodRecognitionCommand, bool>, Processor>().BuildServiceProvider();
        using var health = new JobManagerHealth(TimeProvider.System);
        using var worker = new FoodRecognitionWorker(services.GetRequiredService<IServiceScopeFactory>(), NullLogger<FoodRecognitionWorker>.Instance, health, state.Clock);

        await worker.StartAsync(CancellationToken.None);
        await state.SecondCall.Task.WaitAsync(TimeSpan.FromSeconds(10), state.Clock);
        await worker.StopAsync(CancellationToken.None);

        var metrics = new JobHealthReadings(health);
        Assert.Equal(firstOutcome is not "error", metrics.Polls["food_recognition"] > 0);
        Assert.Equal(2, state.Calls);
        Assert.Equal(2, state.Disposed);
        Assert.Equal([true, firstOutcome is "error" or "elapsed"], state.Maintenance);
        Assert.True(worker.ExecuteTask!.IsCompletedSuccessfully);
    }

    [ExcludeFromCodeCoverage]
    private sealed class ProcessorState(string outcome) {
        public WorkerClock Clock { get; } = new();
        public List<bool> Maintenance { get; } = [];
        public string Outcome { get; } = outcome;
        public TaskCompletionSource SecondCall { get; } = new(TaskCreationOptions.RunContinuationsAsynchronously);
        public int Calls;
        public int Disposed;
    }

    [ExcludeFromCodeCoverage]
    private sealed class WorkerClock : TimeProvider {
        public long Timestamp { get; set; }
        public override long GetTimestamp() => Timestamp;
    }

    [ExcludeFromCodeCoverage]
    private sealed class Processor(ProcessorState state) : IRequestHandler<ProcessNextFoodRecognitionCommand, bool>, IDisposable {
        public async Task<bool> Handle(ProcessNextFoodRecognitionCommand request, CancellationToken cancellationToken) {
            state.Maintenance.Add(request.RunMaintenance);
            if (Interlocked.Increment(ref state.Calls) == 1) {
                state.Clock.Timestamp += state.Clock.TimestampFrequency * (state.Outcome is "elapsed" ? 60 : 59);
                return state.Outcome switch {
                    "processed" or "elapsed" => true,
                    "idle" => false,
                    _ => throw new InvalidOperationException("Provider outcome is uncertain."),
                };
            }
            state.SecondCall.TrySetResult();
            await Task.Delay(Timeout.InfiniteTimeSpan, state.Clock, cancellationToken);
            return false;
        }

        public void Dispose() => Interlocked.Increment(ref state.Disposed);
    }
}
