using FoodDiary.Modules.Dietologist.Domain.ValueObjects;
using FoodDiary.Modules.Dietologist.Domain.Entities;
using FoodDiary.Modules.Users.Domain.Entities;
using FoodDiary.Modules.Users.Domain.Contracts.ValueObjects.Ids;
using FoodDiary.Infrastructure.Persistence;
using Microsoft.EntityFrameworkCore;
using Npgsql;

namespace FoodDiary.Infrastructure.IntegrationTests.Integration;

[Collection(PostgresDatabaseCollection.Name)]
[ExcludeFromCodeCoverage]
public sealed class DietologistRelationshipLifecycleIntegrationTests(PostgresDatabaseFixture databaseFixture) {
    [RequiresDockerFact]
    public async Task UserDeletion_PreservesTaskRestrictionsInvitationSetNullAndRecommendationCascade() {
        await using FoodDiaryDbContext context = await databaseFixture.CreateDbContextAsync();
        string dietologistEmail = $"dietologist-lifecycle-{Guid.NewGuid():N}@example.com";
        var dietologist = User.Create(dietologistEmail, "hash");
        var client = User.Create($"client-lifecycle-{Guid.NewGuid():N}@example.com", "hash");
        var invitation = DietologistInvitation.Create(
            client.Id, dietologistEmail, "test-token-hash", DateTime.UtcNow.AddDays(1),
            DietologistPermissions.AllEnabled);
        invitation.Accept(dietologist.Id);
        var task = ClientTask.Create(dietologist.Id, client.Id, "Test task", details: null, dueAtUtc: null);
        var recommendation = Recommendation.Create(dietologist.Id, client.Id, "Test recommendation");
        var comment = RecommendationComment.Create(recommendation.Id, client.Id, "Persisted reply");
        context.Users.AddRange(dietologist, client);
        context.Set<DietologistInvitation>().Add(invitation);
        context.Set<Recommendation>().Add(recommendation);
        context.Set<RecommendationComment>().Add(comment);
        await context.SaveChangesAsync();
        context.ChangeTracker.Clear();
        RecommendationComment persistedComment = await context.Set<RecommendationComment>().AsNoTracking()
            .Include(item => item.Recommendation).SingleAsync(item => item.Id == comment.Id);
        Assert.Equal(recommendation.Id, persistedComment.RecommendationId);
        Assert.Equal(recommendation.Id, persistedComment.Recommendation.Id);
        Assert.Equal(client.Id, persistedComment.AuthorUserId);

        // A direct delete cannot leave an accepted invitation without a specialist.
        PostgresException invalid = await Assert.ThrowsAsync<PostgresException>(() =>
            context.Users.Where(user => user.Id == dietologist.Id).ExecuteDeleteAsync());
        Assert.Equal("CK_DietologistInvitations_AcceptedIdentity", invalid.ConstraintName);
        DietologistInvitation closing = await context.DietologistInvitations.SingleAsync(item => item.Id == invitation.Id);
        closing.Revoke();
        context.Set<ClientTask>().Add(task);
        await context.SaveChangesAsync();
        context.ChangeTracker.Clear();

        foreach (UserId userId in new[] { dietologist.Id, client.Id }) {
            PostgresException exception = await Assert.ThrowsAsync<PostgresException>(() =>
                context.Users.Where(user => user.Id == userId).ExecuteDeleteAsync());
            Assert.Equal(PostgresErrorCodes.ForeignKeyViolation, exception.SqlState);
            Assert.True(await context.Users.AnyAsync(user => user.Id == userId));
        }
        Assert.True(await context.Set<ClientTask>().AnyAsync(item => item.Id == task.Id));
        Assert.Equal(dietologist.Id, await context.Set<DietologistInvitation>()
            .Where(item => item.Id == invitation.Id).Select(item => item.DietologistUserId).SingleAsync());

        await context.Set<ClientTask>().Where(item => item.Id == task.Id).ExecuteDeleteAsync();
        await context.Users.Where(user => user.Id == dietologist.Id).ExecuteDeleteAsync();

        DietologistInvitation retainedInvitation = await context.Set<DietologistInvitation>()
            .AsNoTracking().SingleAsync(item => item.Id == invitation.Id);
        Assert.Null(retainedInvitation.DietologistUserId);
        Assert.Equal(client.Id, retainedInvitation.ClientUserId);
        Assert.False(await context.Set<Recommendation>().AnyAsync(item => item.Id == recommendation.Id));
        Assert.False(await context.Set<RecommendationComment>().AnyAsync(item => item.Id == comment.Id));

        await context.Users.Where(user => user.Id == client.Id).ExecuteDeleteAsync();
        Assert.False(await context.Set<DietologistInvitation>().AnyAsync(item => item.Id == invitation.Id));
    }
}
