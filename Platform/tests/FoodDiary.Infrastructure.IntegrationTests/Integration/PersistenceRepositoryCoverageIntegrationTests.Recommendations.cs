using FoodDiary.Infrastructure.Persistence;
using FoodDiary.Modules.Dietologist.Application.Abstractions.Models;
using FoodDiary.Modules.Dietologist.Domain.Entities;
using FoodDiary.Modules.Dietologist.Domain.ValueObjects;
using FoodDiary.Modules.Dietologist.Domain.ValueObjects.Ids;
using FoodDiary.Modules.Meals.Domain.Entities;
using FoodDiary.Modules.Users.Domain.Contracts.ValueObjects.Ids;
using FoodDiary.ReadModel.Composition.Dietologist;
using Microsoft.EntityFrameworkCore;

namespace FoodDiary.Infrastructure.IntegrationTests.Integration;

public sealed partial class PersistenceRepositoryCoverageIntegrationTests {
    [RequiresDockerFact]
    public async Task Recommendations_DietologistSeesClientRepliesByActivityAndAcknowledgesOnlyTheVisibleThreadAsync() {
        await using FoodDiaryDbContext context = await databaseFixture.CreateDbContextAsync();
        (UserId provider, UserId client) = await AddCollaborationUsersAsync(context);
        var invitation = DietologistInvitation.Create(client, "provider@example.com", "replies",
            DateTime.UtcNow.AddDays(1), DietologistPermissions.AllEnabled);
        invitation.Accept(provider);
        var first = Recommendation.Create(provider, client, "First", invitation.Id);
        var second = Recommendation.Create(provider, client, "Second", invitation.Id);
        var question = RecommendationComment.Create(first.Id, client, "Client question");
        var answer = RecommendationComment.Create(first.Id, provider, "Provider answer");
        context.AddRange(invitation, first, second, question, answer);
        DateTime start = DateTime.UtcNow.AddDays(-1).Date;
        context.Entry(first).Property(r => r.CreatedOnUtc).CurrentValue = start;
        context.Entry(second).Property(r => r.CreatedOnUtc).CurrentValue = start.AddHours(1);
        context.Entry(question).Property(c => c.CreatedOnUtc).CurrentValue = start.AddHours(2);
        context.Entry(answer).Property(c => c.CreatedOnUtc).CurrentValue = start.AddHours(3);
        await context.SaveChangesAsync();

        var reader = new RecommendationReadService(context);
        var comments = new RecommendationCommentReadService(context);
        async Task<RecommendationReadModel> ReadFirstAsync() =>
            Assert.Single(await reader.GetByDietologistAndClientReadModelsAsync(provider, client, limit: 1));

        RecommendationReadModel head = await ReadFirstAsync();
        Assert.Multiple(
            () => Assert.Equal(first.Id.Value, head.RecommendationId),
            () => Assert.Equal(answer.Text, head.LastCommentText),
            () => Assert.Equal(question.Text, head.LastClientReplyText),
            () => Assert.Equal(start.AddHours(2), head.LastClientReplyAtUtc),
            () => Assert.True(head.HasUnreadReplies));
        RecommendationReadModel other = Assert.Single(await reader.GetByDietologistAndClientReadModelsAsync(
            provider, client, limit: 1, recommendationId: second.Id));
        Assert.Equal(second.Id.Value, other.RecommendationId);
        Assert.False(other.HasUnreadReplies);
        Assert.Null(other.LastClientReplyText);

        RecommendationCommentId? visible = await comments.GetVisibleReplyAsync(first.Id, client, answer.Id, CancellationToken.None);
        Assert.NotNull(visible);
        Assert.Equal(question.Id, visible.Value);
        first.MarkClientReplyAsRead(visible.Value);
        await context.SaveChangesAsync();
        Assert.False((await ReadFirstAsync()).HasUnreadReplies);
        RecommendationReadModel own = Assert.Single(await reader.GetByClientReadModelsAsync(client, recommendationId: first.Id));
        Assert.True(own.HasUnreadReplies);
        Assert.False(own.IsRead);

        var later = RecommendationComment.Create(first.Id, client, "New question");
        context.Add(later);
        await context.SaveChangesAsync();
        Assert.Null(await comments.GetVisibleReplyAsync(first.Id, client, answer.Id, CancellationToken.None));
        RecommendationReadModel next = await ReadFirstAsync();
        Assert.True(next.HasUnreadReplies);
        Assert.Equal(later.Text, next.LastClientReplyText);
    }

    [RequiresDockerFact]
    public async Task Recommendations_MealLinkFollowsTheClientCalendarAndRespectsOwnershipRevocationAndDeletionAsync() {
        await using FoodDiaryDbContext context = await databaseFixture.CreateDbContextAsync();
        (UserId provider, UserId client) = await AddCollaborationUsersAsync(context);
        (await context.Users.SingleAsync(u => u.Id == client)).SetTimeZone("Europe/Moscow");
        var invitation = DietologistInvitation.Create(client, "provider@example.com", "linked",
            DateTime.UtcNow.AddDays(1), DietologistPermissions.AllEnabled);
        invitation.Accept(provider);
        var date = new DateTime(2026, 7, 25, 12, 0, 0, DateTimeKind.Utc);
        var meal = Meal.Create(client, date);
        var advice = Recommendation.Create(provider, client, "Lunch", invitation.Id, meal.Id);
        context.AddRange(invitation, meal, advice);
        await context.SaveChangesAsync();
        var reader = new RecommendationReadService(context);
        async Task<RecommendationReadModel> ReadAsync() =>
            Assert.Single(await reader.GetByDietologistAndClientReadModelsAsync(provider, client, recommendationId: advice.Id));

        var day = DateOnly.FromDateTime(date);
        Assert.Null(await reader.GetMealDateAsync(provider, meal.Id.Value, CancellationToken.None));
        Assert.Equal(day, await reader.GetMealDateAsync(client, meal.Id.Value, CancellationToken.None));
        Assert.Equal(day, (await ReadAsync()).LinkedMealDate);
        meal.UpdateDate(date.AddHours(10));
        await context.SaveChangesAsync();
        RecommendationReadModel moved = await ReadAsync();
        Assert.Equal(meal.Id.Value, moved.LinkedMealId);
        Assert.Equal(day.AddDays(1), moved.LinkedMealDate);

        invitation.UpdatePermissions(new DietologistPermissions(ShareMeals: false));
        await context.SaveChangesAsync();
        RecommendationReadModel hidden = await ReadAsync();
        Assert.Null(hidden.LinkedMealId);
        Assert.Null(hidden.LinkedMealDate);
        Assert.Equal(meal.Id.Value, Assert.Single(await reader.GetByClientReadModelsAsync(client)).LinkedMealId);

        invitation.UpdatePermissions(DietologistPermissions.AllEnabled);
        await context.SaveChangesAsync();
        await context.Meals.Where(m => m.Id == meal.Id).ExecuteDeleteAsync();
        RecommendationReadModel deleted = await ReadAsync();
        Assert.Null(deleted.LinkedMealId);
        Assert.Null(deleted.LinkedMealDate);
        Assert.Null((await context.Recommendations.AsNoTracking().SingleAsync(r => r.Id == advice.Id)).LinkedMealId);
        invitation.Revoke();
        await context.SaveChangesAsync();
        Assert.Empty(await reader.GetByDietologistAndClientReadModelsAsync(provider, client, recommendationId: advice.Id));
    }
}
