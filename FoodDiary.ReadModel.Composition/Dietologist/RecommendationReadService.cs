using FoodDiary.Infrastructure.Persistence;
using FoodDiary.Modules.Dietologist.Application.Abstractions.Common;
using FoodDiary.Modules.Dietologist.Application.Abstractions.Models;
using FoodDiary.Modules.Dietologist.Domain.Entities;
using FoodDiary.Modules.Dietologist.Domain.ValueObjects.Ids;
using FoodDiary.Modules.Meals.Domain.Contracts.ValueObjects.Ids;
using FoodDiary.Modules.Users.Contracts.Common;
using FoodDiary.Modules.Users.Domain.Contracts.ValueObjects.Ids;
using Microsoft.EntityFrameworkCore;

namespace FoodDiary.ReadModel.Composition.Dietologist;

internal sealed class RecommendationReadService(ICompositionReadContext context) : IRecommendationReadModelRepository {
    public async Task<RecommendationReadModel?> GetLatestClientReplyAsync(
        UserId dietologistUserId, UserId clientUserId, DietologistInvitationId invitationId,
        CancellationToken cancellationToken) {
        IReadOnlyList<RecommendationReadModel> threads = await ReadAsync(clientUserId, dietologistUserId,
            limit: 1, page: 1, recommendationId: null, archived: false, unreadOnly: false, cancellationToken, invitationId);
        return threads.SingleOrDefault();
    }

    public Task<IReadOnlyList<RecommendationReadModel>> GetByClientReadModelsAsync(
        UserId clientUserId, int limit = 50, int page = 1, RecommendationId? recommendationId = null,
        bool? archived = null, bool unreadOnly = false, CancellationToken cancellationToken = default) =>
        ReadAsync(clientUserId, dietologistId: null, limit, page, recommendationId, archived, unreadOnly, cancellationToken);

    public Task<IReadOnlyList<RecommendationReadModel>> GetByDietologistAndClientReadModelsAsync(
        UserId dietologistUserId, UserId clientUserId, int limit = 50, int page = 1,
        RecommendationId? recommendationId = null, CancellationToken cancellationToken = default) =>
        ReadAsync(clientUserId, dietologistUserId, limit, page, recommendationId, archived: false, unreadOnly: false, cancellationToken);

    public async Task<DateOnly?> GetMealDateAsync(UserId clientId, Guid mealId, CancellationToken cancellationToken) {
        var id = new MealId(mealId);
        var entry = await (from meal in context.Meals.AsNoTracking()
                           join client in context.Users.AsNoTracking() on meal.UserId equals client.Id
                           where meal.UserId == clientId && meal.Id == id
                           select new { meal.Date, client.Preferences.TimeZoneId })
            .SingleOrDefaultAsync(cancellationToken);
        return entry is null ? null : UserCalendar.DateAt(entry.Date, entry.TimeZoneId);
    }

    private async Task<IReadOnlyList<RecommendationReadModel>> ReadAsync(
        UserId clientId, UserId? dietologistId, int limit, int page, RecommendationId? recommendationId,
        bool? archived, bool unreadOnly, CancellationToken cancellationToken, DietologistInvitationId? previewFor = null) {
        IQueryable<Recommendation> recommendations = context.Recommendations.AsNoTracking().Where(r => r.ClientUserId == clientId);
        if (dietologistId is { } author) {
            recommendations = recommendations.Where(r => r.DietologistUserId == author);
        }
        if (recommendationId is { } id) {
            recommendations = recommendations.Where(r => r.Id == id);
        }

        if (previewFor is { } invitationId) {
            // Rank the latest client reply per thread, not the most recent activity by either participant.
            recommendations = (from advice in recommendations
                               where advice.InvitationId == invitationId
                               from reply in context.RecommendationComments.AsNoTracking()
                                   .Where(c => c.RecommendationId == advice.Id && c.AuthorUserId == clientId)
                                   .OrderByDescending(c => c.CreatedOnUtc).ThenByDescending(c => c.Id)
                                   .Take(1)
                               orderby reply.Id != advice.LastReadClientReplyId descending,
                                   reply.CreatedOnUtc descending, reply.Id descending
                               select advice).AsNoTracking().Take(1);
        }

        IQueryable<DietologistInvitation> eligible = context.DietologistInvitations.AsNoTracking()
            .Where(DietologistInvitationReadService.EligibleDelegatedClient(context));
        var rows = from r in recommendations
                   join user in context.Users.AsNoTracking() on r.DietologistUserId equals user.Id
                   join active in eligible on r.InvitationId equals active.Id into matches
                   from invitation in matches.DefaultIfEmpty()
                   select new {
                       Advice = r,
                       user.FirstName,
                       user.LastName,
                       ShareMeals = invitation != null && invitation.ShareMeals,
                       Current = user.IsActive && user.DeletedAt == null && invitation != null &&
                           invitation.ClientUserId == r.ClientUserId && invitation.DietologistUserId == r.DietologistUserId,
                   };
        if (archived is { } history) {
            rows = rows.Where(row => row.Current != history);
        }

        // Both participants see the most recently active conversations first, across all pages.
        IQueryable<RecommendationComment> comments = context.RecommendationComments.AsNoTracking();
        bool clientView = dietologistId is null;
        var conversations = from row in rows
                            let unreadProviderReply = comments
                                .Where(c => c.RecommendationId == row.Advice.Id && c.AuthorUserId == row.Advice.DietologistUserId)
                                .OrderByDescending(c => c.CreatedOnUtc).ThenByDescending(c => c.Id)
                                .Take(1).Any(c => c.Id != row.Advice.LastReadReplyId)
                            select new {
                                row.Advice,
                                row.FirstName,
                                row.LastName,
                                row.Current,
                                row.ShareMeals,
                                HasUnreadReplies = clientView && unreadProviderReply,
                                ActivityUtc = comments.Where(c => c.RecommendationId == row.Advice.Id)
                                    .OrderByDescending(c => c.CreatedOnUtc)
                                    .Select(c => (DateTime?)c.CreatedOnUtc).FirstOrDefault() ?? row.Advice.CreatedOnUtc,
                            };
        if (unreadOnly) {
            conversations = conversations.Where(row => !row.Advice.IsRead || row.HasUnreadReplies);
        }
        var summaries = conversations.OrderByDescending(row => row.ActivityUtc)
            .ThenByDescending(row => row.Advice.Id)
            .Skip((page - 1) * limit)
            .Take(limit);

        // Resolve the current diary day in the same statement as ownership and sharing permission.
        var meals = from meal in context.Meals.AsNoTracking()
                    join client in context.Users.AsNoTracking() on meal.UserId equals client.Id
                    where meal.UserId == clientId
                    select new { meal.Id, meal.Date, client.Preferences.TimeZoneId };

        // Join on the selected identities to avoid ranking every comment in the database.
        var items = from row in summaries
                    let lastId = comments.Where(c => c.RecommendationId == row.Advice.Id)
                        .OrderByDescending(c => c.CreatedOnUtc).ThenByDescending(c => c.Id)
                        .Select(c => (RecommendationCommentId?)c.Id).FirstOrDefault()
                    let clientReplyId = comments.Where(c => !clientView && c.RecommendationId == row.Advice.Id && c.AuthorUserId == clientId)
                        .OrderByDescending(c => c.CreatedOnUtc).ThenByDescending(c => c.Id)
                        .Select(c => (RecommendationCommentId?)c.Id).FirstOrDefault()
                    join comment in comments on lastId equals comment.Id into matches
                    from latest in matches.DefaultIfEmpty()
                    join reply in comments on clientReplyId equals reply.Id into replies
                    from lastClient in replies.DefaultIfEmpty()
                    join entry in meals on row.Advice.LinkedMealId equals entry.Id into entries
                    from linked in entries.DefaultIfEmpty()
                    orderby row.ActivityUtc descending, row.Advice.Id descending
                    select new {
                        row.Advice.Id,
                        row.Advice.DietologistUserId,
                        row.FirstName,
                        row.LastName,
                        row.Advice.Text,
                        row.Advice.IsRead,
                        row.Advice.CreatedOnUtc,
                        row.Advice.ReadAtUtc,
                        row.Current,
                        HasUnreadReplies = clientView
                            ? row.HasUnreadReplies
                            : lastClient != null && lastClient.Id != row.Advice.LastReadClientReplyId,
                        ClientReplyText = lastClient == null ? null : lastClient.Text,
                        ClientReplyDate = lastClient == null ? null : (DateTime?)lastClient.CreatedOnUtc,
                        MealId = clientView || row.ShareMeals ? (MealId?)linked.Id : null,
                        MealUtc = clientView || row.ShareMeals ? (DateTime?)linked.Date : null,
                        linked.TimeZoneId,
                        Count = comments.Count(c => c.RecommendationId == row.Advice.Id),
                        LastId = latest == null ? null : (RecommendationCommentId?)latest.Id,
                        LastText = latest == null ? null : latest.Text,
                        LastDate = latest == null ? null : (DateTime?)latest.CreatedOnUtc,
                        LastAuthor = latest == null ? null : (UserId?)latest.AuthorUserId,
                    };

        var results = await items.ToListAsync(cancellationToken);
        return results.ConvertAll(r => new RecommendationReadModel(
            r.Id.Value, r.DietologistUserId.Value, r.FirstName, r.LastName,
            r.Text, r.IsRead, r.CreatedOnUtc, r.ReadAtUtc, r.Current,
            r.HasUnreadReplies,
            r.Count, r.LastText, r.LastDate, r.LastAuthor?.Value, r.LastId?.Value,
            r.ClientReplyText, r.ClientReplyDate, r.MealId?.Value,
            r.MealUtc.HasValue ? UserCalendar.DateAt(r.MealUtc.Value, r.TimeZoneId) : null));
    }
}
