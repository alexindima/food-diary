using FoodDiary.Infrastructure.Persistence;
using FoodDiary.Modules.Dietologist.Application.Abstractions.Common;
using FoodDiary.Modules.Dietologist.Application.Abstractions.Models;
using FoodDiary.Modules.Dietologist.Domain.Entities;
using FoodDiary.Modules.Dietologist.Domain.Enums;
using FoodDiary.Modules.Dietologist.Domain.ValueObjects.Ids;
using FoodDiary.Modules.Users.Domain.Contracts.ValueObjects.Ids;
using Microsoft.EntityFrameworkCore;

namespace FoodDiary.ReadModel.Composition.Dietologist;

internal sealed class ClientTaskReadService(ICompositionReadContext context) : IClientTaskReadModelRepository {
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

        // A new invitation for the same pair never restores access to the previous relationship.
        var rows = from task in tasks
                   join active in context.DietologistInvitations.Where(i => i.Status == DietologistInvitationStatus.Accepted)
                       on task.InvitationId equals active.Id into matches
                   from invitation in matches.DefaultIfEmpty()
                   join user in context.Users on task.DietologistUserId equals user.Id into authors
                   from author in authors.DefaultIfEmpty()
                   select new {
                       Task = task,
                       Current = invitation != null && invitation.ClientUserId == task.ClientUserId &&
                           invitation.DietologistUserId == task.DietologistUserId,
                       FirstName = author == null ? null : author.FirstName,
                       LastName = author == null ? null : author.LastName,
                   };
        if (dietologistId is { } authorId) {
            rows = rows.Where(row => row.Current && row.Task.DietologistUserId == authorId);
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
                row.FirstName, row.LastName))
            .ToListAsync(cancellationToken);
    }
}
