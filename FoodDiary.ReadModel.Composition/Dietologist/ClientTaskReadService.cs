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

    private async Task<IReadOnlyList<ClientTaskReadModel>> ReadAsync(
        UserId clientId, UserId? dietologistId, int page, int limit, ClientTaskFilter? filter, CancellationToken cancellationToken) {
        IQueryable<ClientTask> tasks = context.ClientTasks.AsNoTracking().Where(task => task.ClientUserId == clientId);
        if (filter?.TaskId is { } taskId) {
            var id = new ClientTaskId(taskId);
            tasks = tasks.Where(task => task.Id == id);
        }
        if (filter?.RecommendationId is { } recommendationId) {
            var id = new RecommendationId(recommendationId);
            tasks = tasks.Where(task => task.RecommendationId == id);
        }
        if (filter?.FromUtc is { } start) {
            tasks = tasks.Where(task => task.DueAtUtc >= start);
        }
        if (filter?.ToUtc is { } end) {
            tasks = tasks.Where(task => task.DueAtUtc < end);
        }
        if (filter?.UndatedOnly is true) {
            tasks = tasks.Where(task => task.DueAtUtc == null);
        }
        if (filter?.DiaryDate is { } date) {
            tasks = tasks.Where(task => task.MealDate == date && task.MealType != null);
        }

        // A meal can move after completion. Resolve its current day without moving the assigned day.
        var mealDates = from meal in context.Meals.AsNoTracking()
                        join client in context.Users.AsNoTracking() on meal.UserId equals client.Id
                        where meal.UserId == clientId
                        select new { meal.Id, meal.Date, client.Preferences.TimeZoneId };

        // A new invitation for the same pair never restores access to the previous relationship.
        var rows = from task in tasks
                   join active in context.DietologistInvitations.AsNoTracking().Where(i => i.Status == DietologistInvitationStatus.Accepted)
                       on task.InvitationId equals active.Id into matches
                   from invitation in matches.DefaultIfEmpty()
                   join user in context.Users.AsNoTracking() on task.DietologistUserId equals user.Id into authors
                   from author in authors.DefaultIfEmpty()
                   join meal in mealDates on task.LinkedMealId equals meal.Id into linkedMeals
                   from linkedMeal in linkedMeals.DefaultIfEmpty()
                   select new {
                       Task = task,
                       Current = invitation != null && invitation.ClientUserId == task.ClientUserId &&
                           invitation.DietologistUserId == task.DietologistUserId,
                       ShareMeals = invitation != null && invitation.ShareMeals,
                       LinkedMealUtc = (DateTime?)linkedMeal.Date,
                       linkedMeal.TimeZoneId,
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
                .ThenByDescending(row => row.Task.CreatedOnUtc).ThenByDescending(row => row.Task.Id)
            : rows.OrderByDescending(row => row.Task.CreatedOnUtc).ThenByDescending(row => row.Task.Id);
        return await ordered.Skip((page - 1) * limit).Take(limit)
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
                    ? UserCalendar.DateAt(row.LinkedMealUtc.Value, row.TimeZoneId) : null))
            .ToListAsync(cancellationToken);
    }
}
