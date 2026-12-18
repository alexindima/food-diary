using FoodDiary.Modules.Dietologist.Domain.Enums;
using FoodDiary.Modules.Dietologist.Domain.ValueObjects.Ids;
using FoodDiary.Modules.Dietologist.Application.Abstractions.Common;
using FoodDiary.Modules.Dietologist.Application.Abstractions.Models;
using FoodDiary.Modules.Dietologist.Domain.Entities;
using FoodDiary.Modules.Users.Domain.Contracts.ValueObjects.Ids;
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

    public async Task<IReadOnlyList<ClientTaskReadModel>> GetByClientAsync(
        UserId clientUserId,
        int page,
        int limit,
        CancellationToken cancellationToken = default) =>
        await Project(records.Where(task => task.ClientUserId == clientUserId))
            .Skip((page - 1) * limit)
            .Take(limit)
            .ToListAsync(cancellationToken);

    public async Task<IReadOnlyList<ClientTaskReadModel>> GetByDietologistAndClientAsync(
        UserId dietologistUserId,
        UserId clientUserId,
        int page,
        int limit,
        CancellationToken cancellationToken = default) =>
        await Project(records.Where(task =>
                task.DietologistUserId == dietologistUserId &&
                task.ClientUserId == clientUserId))
            .Skip((page - 1) * limit)
            .Take(limit)
            .ToListAsync(cancellationToken);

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

    private static IQueryable<ClientTaskReadModel> Project(IQueryable<ClientTask> query) =>
        query
            .AsNoTracking()
            .OrderByDescending(task => task.CreatedOnUtc)
            .ThenByDescending(task => task.Id)
            .Select(task => new ClientTaskReadModel(
                task.Id.Value,
                task.DietologistUserId.Value,
                task.ClientUserId.Value,
                task.Title,
                task.Details,
                task.DueAtUtc,
                task.Status,
                task.CreatedOnUtc,
                task.StatusChangedAtUtc));
}
