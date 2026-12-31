using FoodDiary.Modules.Dietologist.Application.Abstractions.Models;
using FoodDiary.Modules.Dietologist.Domain.Entities;
using FoodDiary.Modules.Dietologist.Domain.Enums;
using FoodDiary.Modules.Dietologist.Domain.ValueObjects.Ids;
using FoodDiary.Modules.Users.Contracts.Common;
using FoodDiary.Modules.Users.Domain.Contracts.ValueObjects.Ids;
using Microsoft.EntityFrameworkCore;

namespace FoodDiary.ReadModel.Composition.Dietologist;

internal sealed partial class DietologistInvitationReadService {
    public async Task<IReadOnlyList<DietologistInvitationReadModel>> GetActiveByDietologistPageReadModelsAsync(
        UserId dietologistUserId,
        int page,
        int limit,
        CancellationToken cancellationToken = default) {
        IQueryable<DietologistInvitation> invitations = context.DietologistInvitations.AsNoTracking()
            .Where(EligibleDelegatedClient())
            .Where(i => i.DietologistUserId == dietologistUserId)
            .Where(i => context.Users.AsNoTracking().Any(actor =>
                actor.Id == i.DietologistUserId && actor.IsActive && actor.DeletedAt == null))
            .OrderByDescending(i => i.AcceptedAtUtc)
            .ThenBy(i => i.Id)
            .Skip((page - 1) * limit)
            .Take(limit);
        IQueryable<ClientTask> tasks = context.ClientTasks.AsNoTracking();
        IQueryable<RecommendationComment> comments = context.RecommendationComments.AsNoTracking();
        IQueryable<Recommendation> advice = context.Recommendations.AsNoTracking();

        // Resolve both preview identities against the original invitation in the same statement
        // as the page. The earliest open deadline also tells us if any task is overdue.
        var rows = from row in InvitationRows(invitations)
                   let taskId = tasks.Where(t => t.InvitationId == row.Id && t.ClientUserId == row.ClientId &&
                           t.DietologistUserId == dietologistUserId &&
                           (t.Status == ClientTaskStatus.Open || t.Status == ClientTaskStatus.Completed))
                       .OrderBy(t => t.Status != ClientTaskStatus.Open)
                       .ThenBy(t => t.Status == ClientTaskStatus.Open && t.DueAtUtc == null)
                       .ThenBy(t => t.Status == ClientTaskStatus.Open ? t.DueAtUtc : null)
                       .ThenByDescending(t => t.Status == ClientTaskStatus.Completed ? t.StatusChangedAtUtc : null)
                       .ThenByDescending(t => t.CreatedOnUtc).ThenByDescending(t => t.Id)
                       .Select(t => (ClientTaskId?)t.Id).FirstOrDefault()
                   // Only the last client comment of each thread can be unread.
                   let replyId = (from r in advice
                                  where r.InvitationId == row.Id && r.ClientUserId == row.ClientId &&
                                      r.DietologistUserId == dietologistUserId
                                  from reply in comments.Where(c => c.RecommendationId == r.Id && c.AuthorUserId == r.ClientUserId)
                                      .OrderByDescending(c => c.CreatedOnUtc).ThenByDescending(c => c.Id).Take(1)
                                  orderby reply.Id != r.LastReadClientReplyId descending, reply.CreatedOnUtc descending, reply.Id descending
                                  select (RecommendationCommentId?)reply.Id).FirstOrDefault()
                   join t in tasks on taskId equals t.Id into selectedTasks
                   from task in selectedTasks.DefaultIfEmpty()
                   join c in comments on replyId equals c.Id into selectedReplies
                   from reply in selectedReplies.DefaultIfEmpty()
                   join r in advice on reply.RecommendationId equals r.Id into selectedThreads
                   from thread in selectedThreads.DefaultIfEmpty()
                   let lastId = comments.Where(c => c.RecommendationId == thread.Id)
                       .OrderByDescending(c => c.CreatedOnUtc).ThenByDescending(c => c.Id)
                       .Select(c => (RecommendationCommentId?)c.Id).FirstOrDefault()
                   join c in comments on lastId equals c.Id into latestComments
                   from last in latestComments.DefaultIfEmpty()
                   orderby row.AcceptedAtUtc descending, row.Id
                   select new {
                       row.Model,
                       Task = task == null ? null : new ClientTaskReadModel(
                           task.Id.Value, task.DietologistUserId.Value, task.ClientUserId.Value, task.Title, task.Details,
                           task.DueAtUtc, task.Status, task.CreatedOnUtc, task.StatusChangedAtUtc,
                           task.RecommendationId.HasValue ? task.RecommendationId!.Value.Value : null,
                           CanChangeStatus: true, DietologistFirstName: null, DietologistLastName: null,
                           task.MealType.HasValue ? task.MealType!.Value.ToString() : null,
                           task.RequiresPhoto, task.MealDate, LinkedMealId: null, row.ShareMeals, LinkedMealDate: null,
                           task.DueAtUtc.HasValue ? UserCalendar.DateAt(task.DueAtUtc!.Value, row.TimeZoneId) : null,
                           UserCalendar.DateAt(task.CreatedOnUtc, row.TimeZoneId),
                           task.StatusChangedAtUtc.HasValue ? UserCalendar.DateAt(task.StatusChangedAtUtc!.Value, row.TimeZoneId) : null),
                       Reply = thread == null ? null : new RecommendationReadModel(
                           thread.Id.Value, thread.DietologistUserId.Value, DietologistFirstName: null, DietologistLastName: null,
                           thread.Text, thread.IsRead, thread.CreatedOnUtc, thread.ReadAtUtc, CanComment: true,
                           reply.Id != thread.LastReadClientReplyId,
                           comments.Count(c => c.RecommendationId == thread.Id),
                           last.Text, last.CreatedOnUtc, last.AuthorUserId.Value, last.Id.Value, reply.Text, reply.CreatedOnUtc,
                           LinkedMealId: null, LinkedMealDate: null),
                   };
        var result = await rows.ToListAsync(cancellationToken);
        return result.ConvertAll(row => row.Model with { PriorityTask = row.Task, LatestReply = row.Reply });
    }
}
