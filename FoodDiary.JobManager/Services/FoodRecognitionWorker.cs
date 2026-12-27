using FoodDiary.Mediator;
using FoodDiary.Modules.Ai.Contracts.Commands.ProcessNextFoodRecognition;

namespace FoodDiary.JobManager.Services;

public sealed class FoodRecognitionWorker(
    IServiceScopeFactory scopes, ILogger<FoodRecognitionWorker> logger, JobManagerHealth health, TimeProvider clock) : BackgroundService {
    private static readonly TimeSpan MaintenanceInterval = TimeSpan.FromMinutes(1);

    protected override async Task ExecuteAsync(CancellationToken stoppingToken) {
        long? lastMaintenance = null;
        while (!stoppingToken.IsCancellationRequested) {
            try {
                using IServiceScope scope = scopes.CreateScope();
                long now = clock.GetTimestamp();
                bool maintain = lastMaintenance is null || clock.GetElapsedTime(lastMaintenance.Value, now) >= MaintenanceInterval;
                bool processed = await scope.ServiceProvider.GetRequiredService<ISender>()
                    .Send(new ProcessNextFoodRecognitionCommand(maintain), stoppingToken);
                if (maintain) {
                    lastMaintenance = now;
                }
                health.RecordPoll(JobManagerHealth.Recognition);
                if (processed) {
                    continue;
                }
            } catch (OperationCanceledException) when (stoppingToken.IsCancellationRequested) {
                break;
            } catch (Exception ex) {
                logger.LogError(ex, "Food recognition worker failed. Claimed tasks are not redispatched after an uncertain provider outcome.");
            }
            await Task.Delay(TimeSpan.FromSeconds(2), clock, stoppingToken);
        }
    }
}
