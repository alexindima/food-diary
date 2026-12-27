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
        Recommendation recommendation = await repository.AddAsync(Recommendation.Create(dietologistUserId, clientUserId, "More protein"));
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
