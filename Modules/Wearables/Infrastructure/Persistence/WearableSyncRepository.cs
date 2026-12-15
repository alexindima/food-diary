using FoodDiary.Modules.Wearables.Application.Abstractions.Common;
using FoodDiary.Modules.Wearables.Application.Abstractions.Models;
using FoodDiary.Modules.Wearables.Domain.Entities;
using FoodDiary.Modules.Wearables.Domain.Enums;
using FoodDiary.Modules.Users.Domain.Contracts.ValueObjects.Ids;
using Microsoft.EntityFrameworkCore;

namespace FoodDiary.Modules.Wearables.Infrastructure.Persistence;

internal sealed class WearableSyncRepository(
    DbSet<WearableSyncEntry> records,
    IQueryable<WearableConnection> connections) : IWearableSyncRepository {
    // Use the same source for updates and both summary paths. Prior connections remain in the user's archive.
    private IQueryable<WearableSyncEntry> CurrentEntries => records.Where(entry => connections.Any(connection =>
        connection.UserId == entry.UserId && connection.Provider == entry.Provider &&
        connection.SourceRevision == entry.SourceRevision));

    public async Task<WearableSyncEntry?> GetAsync(
        UserId userId, WearableProvider provider, WearableDataType dataType,
        DateTime date, CancellationToken cancellationToken = default) {
        return await CurrentEntries
            .FirstOrDefaultAsync(e =>
                e.UserId == userId && e.Provider == provider &&
                e.DataType == dataType && e.Date == date.Date,
                cancellationToken);
    }

    public async Task<IReadOnlyList<WearableSyncEntry>> GetDailySummaryAsync(
        UserId userId, DateTime date, CancellationToken cancellationToken = default) {
        return await CurrentEntries
            .AsNoTracking()
            .Where(e => e.UserId == userId && e.Date == date.Date)
            .ToListAsync(cancellationToken);
    }

    public async Task<IReadOnlyList<WearableSyncEntryReadModel>> GetDailySummaryReadModelsAsync(
        UserId userId,
        DateTime date,
        CancellationToken cancellationToken = default) {
        return await CurrentEntries
            .AsNoTracking()
            .Where(e => e.UserId == userId && e.Date == date.Date)
            .Select(e => new WearableSyncEntryReadModel(e.DataType, e.Value))
            .ToListAsync(cancellationToken);
    }

    public async Task<WearableSyncEntry> AddAsync(
        WearableSyncEntry entry, CancellationToken cancellationToken = default) {
        await records.AddAsync(entry, cancellationToken);
        return entry;
    }

    public async Task UpdateAsync(
        WearableSyncEntry entry, CancellationToken cancellationToken = default) {
        records.Update(entry);
        await Task.CompletedTask;
    }
}
