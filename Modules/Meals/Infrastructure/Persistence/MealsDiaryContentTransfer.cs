using FoodDiary.Modules.Meals.Contracts.Common;
using FoodDiary.Persistence.Abstractions;
using FoodDiary.Modules.Users.Contracts.Common;
using FoodDiary.Modules.Users.Domain.Contracts.ValueObjects.Ids;
using Microsoft.EntityFrameworkCore;

namespace FoodDiary.Modules.Meals.Infrastructure.Persistence;

internal sealed class MealsDiaryContentTransfer(
    MealsDbContext context,
    IModuleTransactionCoordinator coordinator,
    IMealAchievementEvaluationRequest evaluations) : ITelegramDiaryContentTransfer {
    public int Order => 5;

    public async Task TransferAsync(UserId sourceId, UserId targetId, CancellationToken cancellationToken) {
        await context.Database.UseTransactionAsync(coordinator.CurrentTransaction, cancellationToken);
        int transferred = await context.Meals.Where(item => item.UserId == sourceId)
            .ExecuteUpdateAsync(setters => setters.SetProperty(item => item.UserId, targetId), cancellationToken);
        if (transferred > 0) {
            await evaluations.EnqueueAsync(targetId, cancellationToken);
        }
    }
}
