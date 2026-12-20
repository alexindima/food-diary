using FoodDiary.Infrastructure.Persistence;
using FoodDiary.Modules.Dietologist.Domain.Entities;
using FoodDiary.Modules.Dietologist.Domain.Enums;
using FoodDiary.Modules.Dietologist.Domain.ValueObjects;
using FoodDiary.Modules.Dietologist.Domain.ValueObjects.Ids;
using FoodDiary.Modules.Users.Domain.Entities;
using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Infrastructure;
using Microsoft.EntityFrameworkCore.Migrations;
using Npgsql;

namespace FoodDiary.Infrastructure.IntegrationTests.Integration;

public sealed partial class MigrationSafetyIntegrationTests {
    [RequiresDockerFact]
    public async Task RelationshipUpgrade_ClosesOrphansAndCompetingOffersAndEnforcesOneOpenRelationshipAsync() {
        const string previous = "20261212155900_GuardBlockingDiaryRecords";
        const string migration = "20261212160000_EnforceOpenDietologistRelationship";
        await using FoodDiaryDbContext context = await CreateBaselineDatabaseAsync();
        IMigrator migrator = context.GetService<IMigrator>();
        await migrator.MigrateAsync(previous);
        var specialist = User.Create("specialist@example.test", "hash");
        var active = User.Create("active@example.test", "hash");
        var orphan = User.Create("orphan@example.test", "hash");
        var missingDate = User.Create("date@example.test", "hash");
        var ambiguous = User.Create("ambiguous@example.test", "hash");
        var pending = User.Create("pending@example.test", "hash");
        DateTime expires = DateTime.UtcNow.AddDays(1);
        DietologistInvitation Offer(User owner, string email) =>
            DietologistInvitation.Create(owner.Id, email, "hash", expires, DietologistPermissions.AllEnabled);
        DietologistInvitation accepted = Offer(active, specialist.Email!);
        accepted.Accept(specialist.Id);
        DietologistInvitation stale = Offer(active, "stale@example.test");
        DietologistInvitation withoutId = Offer(orphan, specialist.Email!);
        DietologistInvitation withoutDate = Offer(missingDate, specialist.Email!);
        DietologistInvitation first = Offer(ambiguous, "one@example.test");
        DietologistInvitation second = Offer(ambiguous, "two@example.test");
        DietologistInvitation single = Offer(pending, specialist.Email!);
        await InitialBaselineUserFixture.InsertAccountsAsync(context, specialist, active, orphan, missingDate, ambiguous, pending);
        context.AddRange(accepted, stale, withoutId, withoutDate, first, second, single);
        await context.SaveChangesAsync();
        context.ChangeTracker.Clear();
        await context.DietologistInvitations.Where(i => i.Id == withoutId.Id)
            .ExecuteUpdateAsync(set => set.SetProperty(i => i.Status, DietologistInvitationStatus.Accepted)
                .SetProperty(i => i.AcceptedAtUtc, DateTime.UtcNow));
        await context.DietologistInvitations.Where(i => i.Id == withoutDate.Id)
            .ExecuteUpdateAsync(set => set.SetProperty(i => i.Status, DietologistInvitationStatus.Accepted)
                .SetProperty(i => i.DietologistUserId, specialist.Id));

        Dictionary<DietologistInvitationId, DietologistInvitation> before = await ReadInvitationsAsync(context);
        await migrator.MigrateAsync(migration);
        Dictionary<DietologistInvitationId, DietologistInvitation> after = await ReadInvitationsAsync(context);
        Assert.Equal(7, after.Count);
        AssertSameInvitationStatus(before[accepted.Id], after[accepted.Id]);
        AssertSameInvitationStatus(before[single.Id], after[single.Id]);
        foreach (DietologistInvitation invalid in new[] { stale, withoutId, withoutDate, first, second }) {
            Assert.Equal(DietologistInvitationStatus.Revoked, after[invalid.Id].Status);
            Assert.NotNull(after[invalid.Id].RevokedAtUtc);
        }

        PostgresException competing = await Assert.ThrowsAsync<PostgresException>(() =>
            context.DietologistInvitations.Where(i => i.Id == stale.Id)
                .ExecuteUpdateAsync(set => set.SetProperty(i => i.Status, DietologistInvitationStatus.Pending)));
        Assert.Equal("IX_DietologistInvitations_OneOpenPerClient", competing.ConstraintName);
        foreach (DietologistInvitation invalid in new[] { withoutId, withoutDate }) {
            PostgresException violation = await Assert.ThrowsAsync<PostgresException>(() =>
                context.DietologistInvitations.Where(i => i.Id == invalid.Id)
                    .ExecuteUpdateAsync(set => set.SetProperty(i => i.Status, DietologistInvitationStatus.Accepted)));
            Assert.Equal("CK_DietologistInvitations_AcceptedIdentity", violation.ConstraintName);
        }

        await migrator.MigrateAsync(previous);
        await migrator.MigrateAsync(migration);
        Dictionary<DietologistInvitationId, DietologistInvitation> reapplied = await ReadInvitationsAsync(context);
        foreach (DietologistInvitation invitation in after.Values) {
            AssertSameInvitationStatus(invitation, reapplied[invitation.Id]);
        }
    }
}
