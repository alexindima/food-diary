using FoodDiary.Infrastructure.Persistence;
using FoodDiary.Modules.Dietologist.Application.Abstractions.Models;
using FoodDiary.Modules.Dietologist.Domain.Entities;
using FoodDiary.Modules.Dietologist.Domain.Enums;
using FoodDiary.Modules.Dietologist.Domain.ValueObjects;
using FoodDiary.Modules.Dietologist.Infrastructure.Persistence;
using FoodDiary.Modules.Dietologist.Infrastructure.Persistence.Recommendations;
using FoodDiary.Modules.Users.Domain.Contracts.Enums;
using FoodDiary.Modules.Users.Domain.Contracts.Privacy;
using FoodDiary.Modules.Users.Domain.Contracts.ValueObjects.Ids;
using FoodDiary.Modules.Users.Domain.Entities;
using FoodDiary.ReadModel.Composition.Dietologist;
using Microsoft.EntityFrameworkCore;

namespace FoodDiary.Infrastructure.IntegrationTests.Integration;

public sealed partial class PersistenceRepositoryCoverageIntegrationTests {
    [RequiresDockerFact]
    public async Task Recommendations_MarkingAsReadUpdatesClientCountsAndPreservesBothReaders() {
        await using FoodDiaryDbContext context = await databaseFixture.CreateDbContextAsync();
        (UserId dietologistUserId, UserId clientUserId) = await AddCollaborationUsersAsync(context);

        var repository = new RecommendationRepository(context.Recommendations);
        var readModels = new RecommendationReadService(context);
        var invitation = DietologistInvitation.Create(clientUserId, "dietologist@example.com", "token_hash",
            DateTime.UtcNow.AddDays(7), DietologistPermissions.AllEnabled);
        invitation.Accept(dietologistUserId);
        context.DietologistInvitations.Add(invitation);
        Recommendation recommendation = await repository.AddAsync(Recommendation.Create(dietologistUserId, clientUserId, "More protein", invitation.Id));
        await context.SaveChangesAsync();
        Recommendation? tracked = await repository.GetByIdAsync(recommendation.Id, asTracking: true);
        Assert.NotNull(tracked);
        tracked.MarkAsRead();
        await repository.UpdateAsync(tracked);
        await context.SaveChangesAsync();

        Assert.NotNull(await repository.GetByIdAsync(recommendation.Id));
        Assert.Single(await readModels.GetByClientReadModelsAsync(clientUserId, limit: 5));
        Assert.Single(await repository.GetByClientAsync(clientUserId, limit: 5));
        Assert.Single(await readModels.GetByDietologistAndClientReadModelsAsync(dietologistUserId, clientUserId, limit: 5));
        Assert.Single(await repository.GetByDietologistAndClientAsync(dietologistUserId, clientUserId, limit: 5));
        Assert.Equal(0, await repository.GetUnreadCountAsync(clientUserId));
    }

    [RequiresDockerFact]
    public async Task Recommendations_FilterUnreadAndOrderByActivityBeforePaging_StaleReadKeepsNewReplyUnread() {
        await using FoodDiaryDbContext context = await databaseFixture.CreateDbContextAsync();
        (UserId provider, UserId client) = await AddCollaborationUsersAsync(context);
        var invitation = DietologistInvitation.Create(client, "provider@example.com", "activity",
            DateTime.UtcNow.AddDays(7), DietologistPermissions.AllEnabled);
        invitation.Accept(provider);
        context.Add(invitation);

        DateTime start = DateTime.UtcNow.AddDays(-2);
        var first = Recommendation.Create(provider, client, "Initial advice", invitation.Id);
        var visible = RecommendationComment.Create(first.Id, provider, "First answer");
        first.MarkAsRead(visible.Id);
        context.AddRange(first, visible);
        context.Entry(first).Property(x => x.CreatedOnUtc).CurrentValue = start;
        context.Entry(visible).Property(x => x.CreatedOnUtc).CurrentValue = start.AddMinutes(1);
        for (int i = 1; i <= 12; i++) {
            var read = Recommendation.Create(provider, client, FormattableString.Invariant($"Read {i}"), invitation.Id);
            read.MarkAsRead();
            context.Add(read);
            context.Entry(read).Property(x => x.CreatedOnUtc).CurrentValue = start.AddHours(i);
        }
        context.Add(Recommendation.Create(provider, client, "Archived"));
        await context.SaveChangesAsync();
        var reader = new RecommendationReadService(context);
        var comments = new RecommendationCommentReadService(context);
        Assert.Empty(await reader.GetByClientReadModelsAsync(client, archived: false, unreadOnly: true));
        Assert.Equal(first.Id.Value, Assert.Single(await reader.GetByClientReadModelsAsync(client, limit: 12, page: 2, archived: false)).RecommendationId);

        var reply = RecommendationComment.Create(first.Id, provider, "New answer");
        context.Add(reply);
        await context.SaveChangesAsync();
        Assert.Null(await comments.GetVisibleReplyAsync(first.Id, provider, visible.Id, CancellationToken.None));
        RecommendationReadModel head = Assert.Single(await reader.GetByClientReadModelsAsync(client, limit: 1, archived: false));
        Assert.Equal(first.Id.Value, head.RecommendationId);
        Assert.Equal(reply.Id.Value, head.LastCommentId);
        Assert.True(head.HasUnreadReplies);

        // A later conversation without provider replies must not hide the unread thread on the next page.
        var other = Recommendation.Create(provider, client, "Read recently", invitation.Id);
        other.MarkAsRead();
        context.Add(other);
        context.Entry(other).Property(x => x.CreatedOnUtc).CurrentValue = reply.CreatedOnUtc.AddMinutes(1);
        await context.SaveChangesAsync();
        Assert.Equal(other.Id.Value, Assert.Single(await reader.GetByClientReadModelsAsync(client, limit: 1, archived: false)).RecommendationId);
        Assert.Equal(first.Id.Value, Assert.Single(await reader.GetByClientReadModelsAsync(client, limit: 1, archived: false, unreadOnly: true)).RecommendationId);
        first.MarkAsRead(await comments.GetVisibleReplyAsync(first.Id, provider, reply.Id, CancellationToken.None));
        await context.SaveChangesAsync();
        Assert.Empty(await reader.GetByClientReadModelsAsync(client, archived: false, unreadOnly: true));
        Assert.Single(await reader.GetByClientReadModelsAsync(client, archived: true, unreadOnly: true));
    }

    [RequiresDockerFact]
    public async Task Recommendations_KeepClientHistoryAndUnreadProviderRepliesWithoutReopeningAnOldRelationship() {
        await using FoodDiaryDbContext context = await databaseFixture.CreateDbContextAsync();
        (UserId provider, UserId client) = await AddCollaborationUsersAsync(context);
        var invitation = DietologistInvitation.Create(client, "provider@example.com", "first",
            DateTime.UtcNow.AddDays(7), DietologistPermissions.AllEnabled);
        invitation.Accept(provider);
        var advice = Recommendation.Create(provider, client, "Advice", invitation.Id);
        var legacy = Recommendation.Create(provider, client, "Earlier advice");
        var question = RecommendationComment.Create(advice.Id, client, "Question");
        var reply = RecommendationComment.Create(advice.Id, provider, "Answer");
        var followUp = RecommendationComment.Create(advice.Id, client, "Another question");
        context.AddRange(invitation, advice, legacy, question, reply, followUp);
        DateTime initial = DateTime.UtcNow.AddMinutes(-5);
        context.Entry(question).Property(c => c.CreatedOnUtc).CurrentValue = initial;
        context.Entry(reply).Property(c => c.CreatedOnUtc).CurrentValue = initial.AddMinutes(1);
        context.Entry(followUp).Property(c => c.CreatedOnUtc).CurrentValue = initial.AddMinutes(2);
        await context.SaveChangesAsync();
        var summaries = new RecommendationReadService(context);
        var comments = new RecommendationCommentReadService(context);
        RecommendationReadModel active = Assert.Single(await summaries.GetByClientReadModelsAsync(client, archived: false));
        Assert.True(active.CanComment);
        Assert.True(active.HasUnreadReplies);
        Assert.Equal(3, active.CommentCount);
        Assert.Equal(followUp.Id.Value, active.LastCommentId);
        Assert.Equal(followUp.Text, active.LastCommentText);
        Assert.Equal(legacy.Id.Value, Assert.Single(await summaries.GetByClientReadModelsAsync(client, archived: true)).RecommendationId);
        Assert.Empty(await summaries.GetByClientReadModelsAsync(provider, recommendationId: advice.Id));

        (IReadOnlyList<RecommendationCommentReadModel> newest, int total) =
            await comments.GetPageByRecommendationAsync(advice.Id, page: 1, limit: 2, newestFirst: true);
        Assert.Equal(3, total);
        Assert.Equal([followUp.Id.Value, reply.Id.Value], newest.Select(c => c.Id));
        (IReadOnlyList<RecommendationCommentReadModel> older, _) =
            await comments.GetPageByRecommendationAsync(advice.Id, page: 2, limit: 2, newestFirst: true);
        Assert.Equal(question.Id.Value, Assert.Single(older).Id);
        Assert.Null(await comments.GetVisibleReplyAsync(advice.Id, provider, reply.Id, CancellationToken.None));
        advice.MarkAsRead(await comments.GetVisibleReplyAsync(advice.Id, provider, followUp.Id, CancellationToken.None));
        await context.SaveChangesAsync();
        Assert.False(Assert.Single(await summaries.GetByClientReadModelsAsync(client, recommendationId: advice.Id)).HasUnreadReplies);

        var newReply = RecommendationComment.Create(advice.Id, provider, "New answer");
        context.Add(newReply);
        invitation.Revoke();
        await context.SaveChangesAsync();
        var newInvitation = DietologistInvitation.Create(client, "provider@example.com", "replacement",
            DateTime.UtcNow.AddDays(7), DietologistPermissions.AllEnabled);
        newInvitation.Accept(provider);
        context.Add(newInvitation);
        await context.SaveChangesAsync();

        Assert.Null(await comments.GetVisibleReplyAsync(advice.Id, provider, followUp.Id, CancellationToken.None));
        Assert.Empty(await summaries.GetByDietologistAndClientReadModelsAsync(provider, client));
        Assert.Empty(await summaries.GetByClientReadModelsAsync(client, archived: false));
        RecommendationReadModel history = Assert.Single(await summaries.GetByClientReadModelsAsync(client, recommendationId: advice.Id, archived: true));
        Assert.False(history.CanComment);
        Assert.True(history.HasUnreadReplies);
        Assert.Equal(newReply.Id.Value, history.LastCommentId);
        Assert.Equal(4, history.CommentCount);
    }

    [RequiresDockerFact]
    public async Task DietologistInvitations_PersistDetachedChangesAndKeepPendingClientsSeparate() {
        await using FoodDiaryDbContext context = await databaseFixture.CreateDbContextAsync();
        (UserId dietologistUserId, UserId clientUserId) = await AddCollaborationUsersAsync(context);

        DbContextOptionsBuilder<DietologistDbContext> options = new DbContextOptionsBuilder<DietologistDbContext>().UseNpgsql(context.Database.GetDbConnection());
        await using var owned = new DietologistDbContext(options.Options);
        var repository = new DietologistInvitationRepository(owned);
        var readModels = new DietologistInvitationReadService(context);
        var invitation = DietologistInvitation.Create(
            clientUserId,
            "dietologist@example.com",
            "token_hash",
            DateTime.UtcNow.AddDays(7),
            DietologistPermissions.AllEnabled);
        invitation.Accept(dietologistUserId);
        await repository.AddAsync(invitation);
        await owned.SaveChangesAsync();

        context.ChangeTracker.Clear();
        DietologistInvitation? detached = await repository.GetByIdAsync(invitation.Id);
        Assert.NotNull(detached);
        detached.UpdatePermissions(new DietologistPermissions(ShareMeals: false));
        await repository.UpdateAsync(detached);
        await owned.SaveChangesAsync();

        var missingInvitation = DietologistInvitation.Create(
            clientUserId,
            "missing-dietologist@example.com",
            "missing_token_hash",
            DateTime.UtcNow.AddDays(7),
            DietologistPermissions.AllEnabled);
        await Assert.ThrowsAsync<DbUpdateConcurrencyException>(
            () => repository.UpdateAsync(missingInvitation));

        owned.ChangeTracker.Clear();
        DietologistInvitation? saved = await repository.GetByIdAsync(invitation.Id, asTracking: true);
        Assert.NotNull(saved);
        Assert.False(saved.ShareMeals);
        Assert.Equal(dietologistUserId, saved.DietologistUserId);
        Assert.NotNull(await repository.GetActiveByClientAsync(clientUserId, asTracking: true));
        Assert.NotNull(await readModels.GetActiveByClientAndDietologistReadModelAsync(clientUserId, dietologistUserId));
        Assert.NotNull(await repository.GetActiveByClientAndDietologistAsync(clientUserId, dietologistUserId));
        Assert.True(await repository.HasActiveRelationshipAsync(clientUserId, dietologistUserId));
        Assert.Single(await readModels.GetActiveByDietologistReadModelsAsync(dietologistUserId));
        Assert.Single(await repository.GetActiveByDietologistAsync(dietologistUserId));
        Assert.NotNull(await repository.GetByClientAndStatusAsync(clientUserId, DietologistInvitationStatus.Accepted));

        var pendingClient = User.Create($"pending-client-{Guid.NewGuid():N}@example.com", "hash");
        context.Users.Add(pendingClient);
        await context.SaveChangesAsync();
        await repository.AddAsync(DietologistInvitation.Create(
            pendingClient.Id,
            "pending-dietologist@example.com",
            "pending_token_hash",
            DateTime.UtcNow.AddDays(7),
            DietologistPermissions.AllEnabled));
        await owned.SaveChangesAsync();

        DietologistInvitationReadModel? pendingReadModel = await readModels.GetByClientAndStatusReadModelAsync(
            pendingClient.Id,
            DietologistInvitationStatus.Pending);
        Assert.NotNull(pendingReadModel);
        Assert.Null(pendingReadModel.DietologistUserId);
    }

    private static async Task<(UserId DietologistId, UserId ClientId)> AddCollaborationUsersAsync(FoodDiaryDbContext context) {
        var client = User.Create($"client-{Guid.NewGuid():N}@example.com", "hash");
        var dietologist = User.Create($"dietologist-{Guid.NewGuid():N}@example.com", "hash");
        client.RecordPrivacyConsent(PrivacyConsentPurpose.HealthTracking, granted: true, PrivacyNoticeVersions.Current, DateTime.UtcNow);
        context.Users.AddRange(client, dietologist);
        await context.SaveChangesAsync();
        return (dietologist.Id, client.Id);
    }
}
