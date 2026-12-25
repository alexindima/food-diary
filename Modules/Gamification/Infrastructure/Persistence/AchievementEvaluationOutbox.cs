using System.Data.Common;
using FoodDiary.Modules.Meals.Contracts.Common;
using FoodDiary.Modules.Recipes.Contracts.Common;
using FoodDiary.Modules.Users.Contracts.Common;
using FoodDiary.Modules.Gamification.Contracts.Achievements.Common;
using FoodDiary.Modules.Users.Domain.Contracts.ValueObjects.Ids;
using Microsoft.EntityFrameworkCore;

namespace FoodDiary.Modules.Gamification.Infrastructure.Persistence;

internal sealed class AchievementEvaluationOutbox(
    DbContext context, DbSet<AchievementEvaluationOutboxMessage> messages,
    TimeProvider timeProvider, Func<DbTransaction?>? currentTransaction = null) :
    IAchievementEvaluationOutbox, IMealAchievementEvaluationRequest, IRecipeAchievementEvaluationRequest, IUserCalendarAchievementEvaluationRequest {
    public async Task EnqueueAsync(UserId userId, CancellationToken cancellationToken = default) {
        DateTime requestedOnUtc = timeProvider.GetUtcNow().UtcDateTime;
        if (!context.Database.IsRelational()) {
            AchievementEvaluationOutboxMessage? existing = await messages
                .SingleOrDefaultAsync(message => message.UserId == userId, cancellationToken);
            if (existing is null) {
                await messages
                    .AddAsync(AchievementEvaluationOutboxMessage.Create(userId, requestedOnUtc), cancellationToken);
            } else {
                existing.RequestEvaluation(requestedOnUtc);
            }

            return;
        }

        await SynchronizeTransactionAsync(cancellationToken);
        var message = AchievementEvaluationOutboxMessage.Create(userId, requestedOnUtc);
        await context.Database.ExecuteSqlAsync(
            $"""
            INSERT INTO "AchievementEvaluationOutbox"
                ("Id", "UserId", "CreatedOnUtc", "NextAttemptOnUtc", "AttemptCount", "Revision")
            VALUES
                ({message.Id}, {userId.Value}, {requestedOnUtc}, {requestedOnUtc}, 0, 1)
            ON CONFLICT ("UserId") DO UPDATE
            SET "Revision" = "AchievementEvaluationOutbox"."Revision" + 1,
                "CreatedOnUtc" = {requestedOnUtc},
                "NextAttemptOnUtc" = {requestedOnUtc},
                "AttemptCount" = 0,
                "ProcessedOnUtc" = NULL,
                "DeadLetteredOnUtc" = NULL,
                "LastError" = NULL
            """,
            cancellationToken);
    }
    private async Task SynchronizeTransactionAsync(CancellationToken cancellationToken) {
        if (currentTransaction is not null && context.Database.IsRelational()) {
            await context.Database.UseTransactionAsync(currentTransaction(), cancellationToken);
        }
    }
}
