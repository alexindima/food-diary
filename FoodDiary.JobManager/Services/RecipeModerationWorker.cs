using FoodDiary.Modules.Recipes.Infrastructure.Moderation;

namespace FoodDiary.JobManager.Services;

public sealed class RecipeModerationWorker(
    IServiceScopeFactory scopes, ILogger<RecipeModerationWorker> logger, JobManagerHealth health) : BackgroundService {
    protected override Task ExecuteAsync(CancellationToken stoppingToken) =>
        Task.WhenAll(RunAsync(observation: false, stoppingToken), RunAsync(observation: true, stoppingToken));

    private async Task RunAsync(bool observation, CancellationToken cancellationToken) {
        while (!cancellationToken.IsCancellationRequested) {
            try {
                await using AsyncServiceScope scope = scopes.CreateAsyncScope();
                IRecipeModerationProcessor processor = scope.ServiceProvider.GetRequiredService<IRecipeModerationProcessor>();
                bool processed = await processor.ProcessNextAsync(observation, cancellationToken);
                health.RecordPoll(observation ? JobManagerHealth.Observation : JobManagerHealth.Moderation);
                if (processed) {
                    continue;
                }
            } catch (OperationCanceledException) when (cancellationToken.IsCancellationRequested) {
                return;
            } catch (Exception exception) {
                logger.LogError("Recipe moderation worker iteration failed in observation={Observation} with {ExceptionType}.",
                    observation, exception.GetType().Name);
            }

            try {
                await Task.Delay(TimeSpan.FromSeconds(3), cancellationToken);
            } catch (OperationCanceledException) when (cancellationToken.IsCancellationRequested) {
                return;
            }
        }
    }
}
