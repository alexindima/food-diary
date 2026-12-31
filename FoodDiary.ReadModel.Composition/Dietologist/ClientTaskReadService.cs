using FoodDiary.Application.Contracts.Common.Validation;
using FoodDiary.Infrastructure.Persistence;
using FoodDiary.Modules.Dietologist.Application.Abstractions.Common;
using FoodDiary.Modules.Dietologist.Application.Abstractions.Models;
using FoodDiary.Modules.Dietologist.Domain.Entities;
using FoodDiary.Modules.Dietologist.Domain.Enums;
using FoodDiary.Modules.Dietologist.Domain.ValueObjects.Ids;
using FoodDiary.Modules.Meals.Domain.Contracts.ValueObjects.Ids;
using FoodDiary.Modules.Users.Contracts.Common;
using FoodDiary.Modules.Users.Domain.Contracts.ValueObjects.Ids;
using Microsoft.EntityFrameworkCore;

namespace FoodDiary.ReadModel.Composition.Dietologist;

internal sealed class ClientTaskReadService(ICompositionReadContext context) : IClientTaskReadModelRepository, IClientTaskMealReader {
    public Task<IReadOnlyList<ClientTaskReadModel>> GetPreviewAsync(
        UserId dietologistUserId, UserId clientUserId, DietologistInvitationId invitationId,
        int limit, CancellationToken cancellationToken) =>
        ReadAsync(clientUserId, dietologistUserId, page: 1, limit, filter: null, cancellationToken, invitationId);

    public Task<ClientTaskMealReadModel?> FindAsync(UserId clientId, Guid mealId, CancellationToken cancellationToken) {
        var id = new MealId(mealId);
        return context.Meals.AsNoTracking()
            .Where(meal => meal.Id == id && meal.UserId == clientId)
            .Select(meal => new ClientTaskMealReadModel(
                meal.Date,
                meal.MealType.HasValue ? meal.MealType.Value.ToString() : null,
                meal.ImageAssetId != null || !string.IsNullOrWhiteSpace(meal.ImageUrl)))
            .SingleOrDefaultAsync(cancellationToken);
    }

    public Task<IReadOnlyList<ClientTaskReadModel>> GetByClientAsync(
        UserId clientUserId, int page, int limit, CancellationToken cancellationToken = default) =>
        GetByClientAsync(clientUserId, page, limit, filter: null, cancellationToken);

    public Task<IReadOnlyList<ClientTaskReadModel>> GetByClientAsync(
        UserId clientUserId, int page, int limit, ClientTaskFilter? filter, CancellationToken cancellationToken) =>
        ReadAsync(clientUserId, dietologistId: null, page, limit, filter, cancellationToken);

    public Task<IReadOnlyList<ClientTaskReadModel>> GetByDietologistAndClientAsync(
        UserId dietologistUserId, UserId clientUserId, int page, int limit, CancellationToken cancellationToken = default) =>
        ReadAsync(clientUserId, dietologistUserId, page, limit, filter: null, cancellationToken);

    public Task<IReadOnlyList<ClientTaskReadModel>> GetForRecommendationAsync(
        UserId dietologistUserId, UserId clientUserId, Guid recommendationId, int page, int limit, CancellationToken cancellationToken) =>
        ReadAsync(clientUserId, dietologistUserId, page, limit, new ClientTaskFilter(RecommendationId: recommendationId), cancellationToken);

    private async Task<IReadOnlyList<ClientTaskReadModel>> ReadAsync(
        UserId clientId, UserId? dietologistId, int page, int limit, ClientTaskFilter? filter,
        CancellationToken cancellationToken, DietologistInvitationId? previewFor = null) {
        IQueryable<ClientTask> tasks = context.ClientTasks.AsNoTracking().Where(task => task.ClientUserId == clientId);
        if (filter?.TaskId is { } taskId) {
            var id = new ClientTaskId(taskId);
            tasks = tasks.Where(task => task.Id == id);
        }
        if (filter?.RecommendationId is { } recommendationId) {
            var id = new RecommendationId(recommendationId);
            tasks = tasks.Where(task => task.RecommendationId == id);
        }
        if (filter is { FromUtc: not null } or { ToUtc: not null }) {
            string? zoneId = await context.Users.AsNoTracking().Where(user => user.Id == clientId)
                .Select(user => user.Preferences.TimeZoneId).SingleOrDefaultAsync(cancellationToken);
            TimeZoneInfo zone = UserCalendar.ResolveTimeZone(zoneId);
            // The meal stays on its assigned diary day even when its original deadline now
            // falls in another week. Keep exact deadline semantics for intraday filters.
            if (filter.FromUtc is { } start) {
                tasks = CalendarBoundary(start, zone) is { } first
                    ? tasks.Where(task => task.MealDate.HasValue ? task.MealDate >= first : task.DueAtUtc >= start)
                    : tasks.Where(task => task.DueAtUtc >= start);
            }
            if (filter.ToUtc is { } end) {
                tasks = CalendarBoundary(end, zone) is { } afterLast
                    ? tasks.Where(task => task.MealDate.HasValue ? task.MealDate < afterLast : task.DueAtUtc < end)
                    : tasks.Where(task => task.DueAtUtc < end);
            }
        }
        if (filter?.UndatedOnly is true) {
            tasks = tasks.Where(task => task.DueAtUtc == null);
        }
        if (filter?.DiaryDate is { } date) {
            tasks = tasks.Where(task => task.MealDate == date && task.MealType != null);
        }

        // A meal can move after completion. Resolve its current day without moving the assigned day.
        var mealDates = from meal in context.Meals.AsNoTracking()
                        where meal.UserId == clientId
                        select new { meal.Id, meal.Date };

        // A new invitation for the same pair never restores access to the previous relationship.
        var rows = from task in tasks
                   join active in context.DietologistInvitations.AsNoTracking().Where(i => i.Status == DietologistInvitationStatus.Accepted)
                       on task.InvitationId equals active.Id into matches
                   from invitation in matches.DefaultIfEmpty()
                   join user in context.Users.AsNoTracking() on task.DietologistUserId equals user.Id into authors
                   from author in authors.DefaultIfEmpty()
                   join client in context.Users.AsNoTracking() on task.ClientUserId equals client.Id
                   join meal in mealDates on task.LinkedMealId equals meal.Id into linkedMeals
                   from linkedMeal in linkedMeals.DefaultIfEmpty()
                   select new {
                       Task = task,
                       Current = invitation != null && invitation.ClientUserId == task.ClientUserId &&
                           invitation.DietologistUserId == task.DietologistUserId,
                       ShareMeals = invitation != null && invitation.ShareMeals,
                       LinkedMealUtc = (DateTime?)linkedMeal.Date,
                       client.Preferences.TimeZoneId,
                       FirstName = author == null ? null : author.FirstName,
                       LastName = author == null ? null : author.LastName,
                   };
        if (dietologistId is { } authorId) {
            rows = rows.Where(row => row.Current && row.Task.DietologistUserId == authorId);
        }
        if (filter?.DiaryDate is not null) {
            rows = rows.Where(row => row.Current && row.Task.Status != ClientTaskStatus.Cancelled);
        }
        if (filter?.Archived is { } archived) {
            rows = archived
                ? rows.Where(row => !row.Current || row.Task.Status == ClientTaskStatus.Cancelled)
                : rows.Where(row => row.Current && row.Task.Status != ClientTaskStatus.Cancelled);
        }

        var ordered = filter?.OpenOnly is true
            ? rows.Where(row => row.Current && row.Task.Status == ClientTaskStatus.Open)
                .OrderBy(row => row.Task.DueAtUtc == null).ThenBy(row => row.Task.DueAtUtc)
                .ThenByDescending(row => row.Task.CreatedOnUtc)
            : rows.OrderByDescending(row => row.Task.CreatedOnUtc);
        if (previewFor is { } invitationId) {
            // Earliest open deadlines first (including overdue), then the latest completions.
            ordered = rows.Where(row => row.Task.InvitationId == invitationId &&
                    (row.Task.Status == ClientTaskStatus.Open || row.Task.Status == ClientTaskStatus.Completed))
                .OrderBy(row => row.Task.Status != ClientTaskStatus.Open)
                .ThenBy(row => row.Task.Status == ClientTaskStatus.Open && row.Task.DueAtUtc == null)
                .ThenBy(row => row.Task.Status == ClientTaskStatus.Open ? row.Task.DueAtUtc : null)
                .ThenByDescending(row => row.Task.Status == ClientTaskStatus.Completed ? row.Task.StatusChangedAtUtc : null)
                .ThenByDescending(row => row.Task.CreatedOnUtc);
        }
        return await ordered.ThenByDescending(row => row.Task.Id).Skip((page - 1) * limit).Take(limit)
            .Select(row => new ClientTaskReadModel(
                row.Task.Id.Value, row.Task.DietologistUserId.Value, row.Task.ClientUserId.Value,
                row.Task.Title, row.Task.Details, row.Task.DueAtUtc, row.Task.Status, row.Task.CreatedOnUtc,
                row.Task.StatusChangedAtUtc,
                row.Task.RecommendationId.HasValue ? row.Task.RecommendationId.Value.Value : null,
                row.Current && row.Task.Status != ClientTaskStatus.Cancelled,
                row.FirstName, row.LastName,
                row.Task.MealType.HasValue ? row.Task.MealType.Value.ToString() : null,
                row.Task.RequiresPhoto,
                row.Task.MealDate,
                row.Task.LinkedMealId.HasValue && row.LinkedMealUtc.HasValue && (dietologistId == null || row.ShareMeals)
                    ? row.Task.LinkedMealId.Value.Value : null,
                row.Current && row.ShareMeals,
                row.LinkedMealUtc.HasValue && (dietologistId == null || row.ShareMeals)
                    ? UserCalendar.DateAt(row.LinkedMealUtc.Value, row.TimeZoneId) : null,
                row.Task.DueAtUtc.HasValue ? UserCalendar.DateAt(row.Task.DueAtUtc.Value, row.TimeZoneId) : null,
                UserCalendar.DateAt(row.Task.CreatedOnUtc, row.TimeZoneId),
                row.Task.StatusChangedAtUtc.HasValue ? UserCalendar.DateAt(row.Task.StatusChangedAtUtc.Value, row.TimeZoneId) : null))
            .ToListAsync(cancellationToken);
    }

    private static DateOnly? CalendarBoundary(DateTime utc, TimeZoneInfo zone) {
        DateOnly day = LocalCalendar.DateAt(utc, zone);
        // The first instant of a day need not be 00:00 when the offset changes at midnight.
        return utc == DateTime.MinValue || LocalCalendar.DateAt(utc.AddTicks(-1), zone) != day ? day : null;
    }
}
