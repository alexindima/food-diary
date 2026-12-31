using FoodDiary.Modules.Dietologist.Domain.Enums;
using FoodDiary.Modules.Dietologist.Domain.ValueObjects.Ids;
using FoodDiary.Modules.Dietologist.Application.Abstractions.Common;
using FoodDiary.Modules.Dietologist.Domain.Entities;
using Microsoft.EntityFrameworkCore;

namespace FoodDiary.Modules.Dietologist.Infrastructure.Persistence.Recommendations;

internal sealed class ClientTaskRepository(DbSet<ClientTask> records) : IClientTaskRepository {
    public async Task<ClientTask> AddAsync(ClientTask task, CancellationToken cancellationToken = default) {
        await records.AddAsync(task, cancellationToken);
        return task;
    }

    public Task<ClientTask?> GetByIdAsync(
        ClientTaskId id,
        bool asTracking = false,
        CancellationToken cancellationToken = default) {
        IQueryable<ClientTask> query = records;
        if (!asTracking) {
            query = query.AsNoTracking();
        }

        return query.SingleOrDefaultAsync(task => task.Id == id, cancellationToken);
    }

    public async Task<IReadOnlyList<ClientTask>> GetDueForReminderAsync(
        DateTime utcNow,
        DateTime dueBeforeUtc,
        int limit,
        CancellationToken cancellationToken = default) =>
        // Recheck both rows after waiting and keep the relationship stable through the notification
        // commit. A new invitation for the same pair must not revive the previous client's tasks.
        await records.FromSql($"""
            SELECT task.* FROM "ClientTasks" AS task
            JOIN "DietologistInvitations" AS invitation
              ON invitation."Id" = task."InvitationId"
             AND invitation."ClientUserId" = task."ClientUserId"
             AND invitation."DietologistUserId" = task."DietologistUserId"
             AND invitation."Status" = {nameof(DietologistInvitationStatus.Accepted)}
             AND invitation."AcceptedAtUtc" <= task."CreatedOnUtc"
            WHERE task."Status" = {nameof(ClientTaskStatus.Open)}
              AND task."DueAtUtc" >= {utcNow} AND task."DueAtUtc" <= {dueBeforeUtc}
              AND task."DueReminderSentAtUtc" IS NULL
            ORDER BY task."DueAtUtc", task."Id"
            LIMIT {limit}
            FOR UPDATE OF task FOR SHARE OF invitation
            """).ToListAsync(cancellationToken);
}
