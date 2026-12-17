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
        // Wait for any in-flight status change. Under READ COMMITTED PostgreSQL rechecks the
        // predicate after waiting and holds selected rows through the notification/mark commit.
        await records.FromSql($"""
            SELECT * FROM "ClientTasks"
            WHERE "Status" = {nameof(ClientTaskStatus.Open)}
              AND "DueAtUtc" >= {utcNow} AND "DueAtUtc" <= {dueBeforeUtc}
              AND "DueReminderSentAtUtc" IS NULL
            ORDER BY "DueAtUtc", "Id"
            LIMIT {limit}
            FOR UPDATE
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
