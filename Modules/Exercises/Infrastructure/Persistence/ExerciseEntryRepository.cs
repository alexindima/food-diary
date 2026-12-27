using FoodDiary.Modules.Exercises.Domain.ValueObjects.Ids;
using FoodDiary.Modules.Exercises.Domain.Entities.Tracking;
using FoodDiary.Modules.Exercises.Application.Abstractions.Common;
using FoodDiary.Modules.Exercises.Application.Abstractions.Models;
using FoodDiary.Modules.Users.Domain.Contracts.ValueObjects.Ids;
using Microsoft.EntityFrameworkCore;

namespace FoodDiary.Modules.Exercises.Infrastructure.Persistence;

internal sealed class ExerciseEntryRepository(DbSet<ExerciseEntry> entries) : IExerciseEntryRepository {
    public Task<ExerciseEntry> AddAsync(ExerciseEntry entry, CancellationToken cancellationToken = default) {
        entries.Add(entry);
        return Task.FromResult(entry);
    }

    public Task UpdateAsync(ExerciseEntry entry, CancellationToken cancellationToken = default) => Task.CompletedTask;

    public Task DeleteAsync(ExerciseEntry entry, CancellationToken cancellationToken = default) {
        entries.Remove(entry);
        return Task.CompletedTask;
    }

    public async Task<ExerciseEntry?> GetByIdAsync(
        ExerciseEntryId id,
        UserId userId,
        bool asTracking = false,
        CancellationToken cancellationToken = default) {
        IQueryable<ExerciseEntry> query = asTracking
            ? entries.AsTracking()
            : entries.AsNoTracking();

        return await query.FirstOrDefaultAsync(
            e => e.Id == id && e.UserId == userId, cancellationToken);
    }

    public async Task<IReadOnlyList<ExerciseEntry>> GetByDateRangeAsync(
        UserId userId,
        DateTime dateFrom,
        DateTime dateTo,
        CancellationToken cancellationToken = default) {
        return await entries
            .AsNoTracking()
            .Where(e => e.UserId == userId && e.Date >= dateFrom.Date && e.Date <= dateTo.Date)
            .OrderByDescending(e => e.Date)
            .ThenByDescending(e => e.CreatedOnUtc)
            .ToListAsync(cancellationToken);
    }

    public async Task<IReadOnlyList<ExerciseEntryReadModel>> GetByDateRangeReadModelsAsync(
        UserId userId,
        DateTime dateFrom,
        DateTime dateTo,
        CancellationToken cancellationToken = default) {
        return await entries
            .AsNoTracking()
            .Where(e => e.UserId == userId && e.Date >= dateFrom.Date && e.Date <= dateTo.Date)
            .OrderByDescending(e => e.Date)
            .ThenByDescending(e => e.CreatedOnUtc)
            .Select(e => new ExerciseEntryReadModel(
                e.Id.Value,
                e.Date,
                e.ExerciseType.ToString(),
                e.Name,
                e.DurationMinutes,
                e.CaloriesBurned,
                e.Notes))
            .ToListAsync(cancellationToken);
    }

    public async Task<(double Day, double Period)> GetCalorieTotalsAsync(
        UserId userId,
        DateTime dateFrom,
        DateTime dateTo,
        CancellationToken cancellationToken = default) {
        DateTime start = dateFrom.Date;
        DateTime end = dateTo.Date;
        var totals = await entries
            .AsNoTracking()
            .Where(entry => entry.UserId == userId && entry.Date >= start && entry.Date <= end)
            .GroupBy(_ => 1)
            .Select(group => new {
                Day = group.Sum(entry => entry.Date == end ? entry.CaloriesBurned : 0d),
                Period = group.Sum(entry => entry.CaloriesBurned),
            })
            .SingleOrDefaultAsync(cancellationToken);
        return (totals?.Day ?? 0d, totals?.Period ?? 0d);
    }

    public async Task<double> GetTotalCaloriesBurnedAsync(
        UserId userId,
        DateTime date,
        CancellationToken cancellationToken = default) {
        return await entries
            .AsNoTracking()
            .Where(e => e.UserId == userId && e.Date == date.Date)
            .SumAsync(e => e.CaloriesBurned, cancellationToken);
    }
}
