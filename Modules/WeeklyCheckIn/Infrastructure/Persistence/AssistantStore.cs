using FoodDiary.Modules.Users.Domain.Contracts.ValueObjects.Ids;
using FoodDiary.Modules.WeeklyCheckIn.Application.Abstractions;
using FoodDiary.Modules.WeeklyCheckIn.Domain.Entities;
using FoodDiary.Persistence.Abstractions;
using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.ChangeTracking;

namespace FoodDiary.Modules.WeeklyCheckIn.Infrastructure.Persistence;

internal sealed class AssistantStore(WeeklyCheckInDbContext context, IModuleTransactionCoordinator coordinator)
    : IAssistantStore, IAssistantReader {
    public Task<string?> ReadConsentAsync(UserId owner, CancellationToken cancellationToken) =>
        context.Database.SqlQuery<string>($"""
            SELECT jsonb_build_object(
                'Settings', "Content" -> 'Settings',
                'NoticeVersion', "Content" -> 'NoticeVersion',
                'AcceptedAtUtc', "Content" -> 'AcceptedAtUtc',
                'AiGrant', "Content" -> 'AiGrant',
                'HealthGrant', "Content" -> 'HealthGrant'
            )::text AS "Value"
            FROM "NutritionAssistantConversations" WHERE "UserId" = {owner.Value}
            """).SingleOrDefaultAsync(cancellationToken);

    public Task<AssistantReadRow?> ReadAsync(UserId owner, CancellationToken cancellationToken) =>
        context.Conversations.AsNoTracking().Where(row => row.UserId == owner)
            .Select(row => new AssistantReadRow(row.Revision, row.Content, row.Allowance))
            .SingleOrDefaultAsync(cancellationToken);

    public Task<T> ExecuteAsync<T>(Func<CancellationToken, Task<T>> operation, CancellationToken cancellationToken) =>
        coordinator.ExecuteAsync(async (transaction, token) => {
            await context.Database.UseTransactionAsync(transaction, token);
            // Dispatch and publication are independent transactions in one request scope.
            // Detach only previously committed assistant entities before rereading a changed owner.
            foreach (EntityEntry entry in context.ChangeTracker.Entries()
                .Where(item => item.State == EntityState.Unchanged && item.Entity is AssistantConversation or AssistantReceipt)
                .ToArray()) {
                entry.State = EntityState.Detached;
            }
            return await operation(token);
        }, cancellationToken);

    public Task<AssistantConversation?> LoadAsync(UserId owner, CancellationToken cancellationToken) =>
        context.Conversations.AsTracking().SingleOrDefaultAsync(row => row.UserId == owner, cancellationToken);

    public Task<AssistantReceipt?> FindAsync(UserId owner, Guid operationId, CancellationToken cancellationToken) =>
        context.AssistantReceipts.AsTracking().SingleOrDefaultAsync(row =>
            row.UserId == owner && row.OperationId == operationId, cancellationToken);

    public void Add(AssistantConversation conversation) => context.Conversations.Add(conversation);
    public void Add(AssistantReceipt receipt) => context.AssistantReceipts.Add(receipt);
}
