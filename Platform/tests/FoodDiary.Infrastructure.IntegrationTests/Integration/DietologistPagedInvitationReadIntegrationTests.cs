using System.Data.Common;
using FoodDiary.Modules.Users.Domain.Contracts.ValueObjects.Ids;
using FoodDiary.Infrastructure.Persistence;
using FoodDiary.Domain.Primitives;
using FoodDiary.Modules.Dietologist.Application.Abstractions.Models;
using FoodDiary.Modules.Dietologist.Domain.Entities;
using FoodDiary.Modules.Dietologist.Domain.Enums;
using FoodDiary.Modules.Dietologist.Domain.ValueObjects;
using FoodDiary.Modules.Dietologist.Domain.ValueObjects.Ids;
using FoodDiary.Modules.Users.Domain.Entities;
using FoodDiary.Modules.Users.Domain.Contracts.Enums;
using FoodDiary.Modules.Users.Domain.Contracts.Privacy;
using FoodDiary.ReadModel.Composition.Dietologist;
using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Diagnostics;

namespace FoodDiary.Infrastructure.IntegrationTests.Integration;

[Collection(PostgresDatabaseCollection.Name)]
[ExcludeFromCodeCoverage]
public sealed class DietologistPagedInvitationReadIntegrationTests(PostgresDatabaseFixture databaseFixture) {
    [RequiresDockerFact]
    public async Task ClientPage_PicksPendingWorkWithinTheAcceptedInvitationInOneStatement() {
        DateTime now = new(2026, 12, 9, 21, 0, 0, DateTimeKind.Utc);
        using IDisposable time = DomainTime.Override(new FixedTimeProvider(now));
        await using FoodDiaryDbContext writer = await databaseFixture.CreateDbContextAsync();
        var coach = User.Create("roster-coach@example.test", "hash");
        var client = User.Create("roster-client@example.test", "hash");
        var other = User.Create("roster-other@example.test", "hash");
        client.SetTimeZone("Asia/Tokyo");
        client.RecordPrivacyConsent(PrivacyConsentPurpose.HealthTracking, granted: true, PrivacyNoticeVersions.Current, now);
        other.RecordPrivacyConsent(PrivacyConsentPurpose.HealthTracking, granted: true, PrivacyNoticeVersions.Current, now);
        DietologistInvitation Invite(User user) {
            var invite = DietologistInvitation.Create(user.Id, coach.Email!, "hash", now.AddDays(1),
                new DietologistPermissions(ShareMeals: false, ShareProfile: false));
            invite.Accept(coach.Id);
            return invite;
        }
        DietologistInvitation previous = Invite(client);
        previous.Revoke();
        DietologistInvitation active = Invite(client);
        DietologistInvitation another = Invite(other);
        var overdue = ClientTask.Create(coach.Id, client.Id, "First", details: null, now.AddDays(-1), active.Id);
        var cancelled = ClientTask.Create(coach.Id, client.Id, "Cancelled", details: null, now.AddDays(-4), active.Id);
        cancelled.Cancel();
        var done = ClientTask.Create(coach.Id, other.Id, "Completed", details: null, now.AddDays(-3), another.Id);
        done.Complete();
        var unread = Recommendation.Create(coach.Id, client.Id, "First", active.Id);
        var reply = RecommendationComment.Create(unread.Id, client.Id, "Please review");
        var read = Recommendation.Create(coach.Id, client.Id, "Second", active.Id);
        var former = Recommendation.Create(coach.Id, client.Id, "Before renewal", previous.Id);
        writer.AddRange(coach, client, other, previous, active, another, overdue, cancelled, done, unread, reply, read, former,
            ClientTask.Create(coach.Id, client.Id, "Old", details: null, now.AddDays(-5), previous.Id),
            ClientTask.Create(coach.Id, client.Id, "No deadline", details: null, dueAtUtc: null, active.Id),
            ClientTask.Create(coach.Id, client.Id, "Later", details: null, now.AddDays(1), active.Id));
        using (DomainTime.Override(new FixedTimeProvider(now.AddHours(1)))) {
            var newer = RecommendationComment.Create(read.Id, client.Id, "Already read");
            read.MarkClientReplyAsRead(newer.Id);
            writer.AddRange(newer, RecommendationComment.Create(former.Id, client.Id, "Private"),
                RecommendationComment.Create(unread.Id, coach.Id, "Coach reply"));
        }
        await writer.SaveChangesAsync();

        var capture = new DashboardFieldCountInterceptor();
        await using var reader = new FoodDiaryDbContext(new DbContextOptionsBuilder<FoodDiaryDbContext>()
            .UseNpgsql(writer.Database.GetConnectionString()).AddInterceptors(capture).Options);
        var repository = new DietologistInvitationReadService(reader);
        IReadOnlyList<DietologistInvitationReadModel> page = await repository.GetActiveByDietologistPageReadModelsAsync(coach.Id, 1, 10);
        Assert.Single(capture.FieldCounts);
        Assert.Equal(2, page.Count);
        DietologistInvitationReadModel row = Assert.Single(page, i => i.InvitationId == active.Id.Value);
        Assert.Equal(overdue.Id.Value, row.PriorityTask?.Id);
        Assert.Equal(new DateOnly(2026, 12, 9), row.PriorityTask?.DueDate);
        Assert.False(row.PriorityTask?.CanViewMeals);
        Assert.True(row.LatestReply?.HasUnreadReplies);
        Assert.Equal("Please review", row.LatestReply?.LastClientReplyText);
        Assert.Equal("Coach reply", row.LatestReply?.LastCommentText);
        Assert.Equal(2, row.LatestReply?.CommentCount);
        DietologistInvitationReadModel second = Assert.Single(page, i => i.InvitationId == another.Id.Value);
        Assert.Equal(done.Id.Value, second.PriorityTask?.Id);
        Assert.Null(second.LatestReply);

        unread.MarkClientReplyAsRead(reply.Id);
        await writer.SaveChangesAsync();
        IReadOnlyList<DietologistInvitationReadModel> refreshed = await repository.GetActiveByDietologistPageReadModelsAsync(coach.Id, 1, 10);
        RecommendationReadModel? latest = Assert.Single(refreshed, i => i.InvitationId == active.Id.Value).LatestReply;
        Assert.False(latest?.HasUnreadReplies);
        Assert.Equal("Already read", latest?.LastClientReplyText);
        client.RecordPrivacyConsent(PrivacyConsentPurpose.HealthTracking, granted: false, PrivacyNoticeVersions.Current, now.AddDays(1));
        await writer.SaveChangesAsync();
        DietologistInvitationReadModel remaining = Assert.Single(await repository.GetActiveByDietologistPageReadModelsAsync(coach.Id, 1, 10));
        Assert.Equal(other.Id.Value, remaining.ClientUserId);
        Assert.Empty(reader.ChangeTracker.Entries());
    }

    [RequiresDockerFact]
    public async Task DashboardInvitation_ReadsOnlyCurrentAccessAndSeesRevocationFromAnotherContext() {
        await using FoodDiaryDbContext writer = await databaseFixture.CreateDbContextAsync();
        var coach = User.Create("dashboard-coach@example.test", "hash");
        var client = User.Create("dashboard-client@example.test", "hash");
        client.RecordPrivacyConsent(PrivacyConsentPurpose.HealthTracking, granted: true, PrivacyNoticeVersions.Current, DateTime.UtcNow);
        var invitation = DietologistInvitation.Create(client.Id, coach.Email!, "dashboard-hash", DateTime.UtcNow.AddDays(7),
            new DietologistPermissions(ShareMeals: false, ShareWaist: false, ShareFasting: false));
        invitation.Accept(coach.Id);
        writer.AddRange(coach, client, invitation);
        await writer.SaveChangesAsync();

        var capture = new DashboardFieldCountInterceptor();
        await using var reader = new FoodDiaryDbContext(new DbContextOptionsBuilder<FoodDiaryDbContext>()
            .UseNpgsql(writer.Database.GetConnectionString()).AddInterceptors(capture).Options);
        var repository = new DietologistInvitationReadService(reader);
        var expected = new DietologistDashboardInvitationReadModel(
            invitation.Id.Value, ShareMeals: false, ShareStatistics: true, ShareWeight: true, ShareWaist: false,
            ShareGoals: true, ShareHydration: true, ShareFasting: false);

        Assert.Equal(expected, await repository.GetActiveDashboardInvitationAsync(client.Id, coach.Id));
        Assert.Equal(8, Assert.Single(capture.FieldCounts));
        Assert.Null(await repository.GetActiveDashboardInvitationAsync(client.Id, client.Id));

        invitation.UpdatePermissions(invitation.GetPermissions() with { ShareWeight = false });
        await writer.SaveChangesAsync();
        Assert.Equal(expected with { ShareWeight = false }, await repository.GetActiveDashboardInvitationAsync(client.Id, coach.Id));

        client.RecordPrivacyConsent(PrivacyConsentPurpose.HealthTracking, granted: false, PrivacyNoticeVersions.Current, DateTime.UtcNow);
        await writer.SaveChangesAsync();
        Assert.Null(await repository.GetActiveDashboardInvitationAsync(client.Id, coach.Id));

        client.RecordPrivacyConsent(PrivacyConsentPurpose.HealthTracking, granted: true, PrivacyNoticeVersions.Current, DateTime.UtcNow);
        coach.Deactivate();
        await writer.SaveChangesAsync();
        Assert.Null(await repository.GetActiveDashboardInvitationAsync(client.Id, coach.Id));
        Assert.Empty(reader.ChangeTracker.Entries());
    }

    [RequiresDockerFact]
    public async Task ClientOverview_CountsAllPagesForTheCurrentInvitationAndRechecksConsentAsync() {
        await using FoodDiaryDbContext writer = await databaseFixture.CreateDbContextAsync();
        var coach = User.Create("overview-coach@example.test", "hash");
        var client = User.Create("overview-client@example.test", "hash");
        client.RecordPrivacyConsent(PrivacyConsentPurpose.HealthTracking, granted: true, PrivacyNoticeVersions.Current, DateTime.UtcNow);
        client.SetTimeZone("Asia/Tokyo");
        DateTime expiry = DateTime.UtcNow.AddDays(7);
        var previous = DietologistInvitation.Create(client.Id, coach.Email!, "previous", expiry, DietologistPermissions.AllEnabled);
        previous.Accept(coach.Id);
        var former = ClientTask.Create(coach.Id, client.Id, "Earlier", details: null, dueAtUtc: null, invitationId: previous.Id);
        previous.Revoke();
        var active = DietologistInvitation.Create(client.Id, coach.Email!, "current", expiry, new DietologistPermissions(ShareProfile: false));
        active.Accept(coach.Id);
        var cancelled = ClientTask.Create(coach.Id, client.Id, "Cancelled", details: null, dueAtUtc: null, invitationId: active.Id);
        cancelled.Cancel();
        writer.AddRange(coach, client, previous, active, former, cancelled);
        const int completed = 53;
        for (int index = 0; index <= completed; index++) {
            var task = ClientTask.Create(coach.Id, client.Id, "Check-in", details: null, dueAtUtc: null, invitationId: active.Id);
            if (index < completed) {
                task.Complete();
            }
            writer.Add(task);
        }
        await writer.SaveChangesAsync();

        var capture = new DashboardFieldCountInterceptor();
        await using var reader = new FoodDiaryDbContext(new DbContextOptionsBuilder<FoodDiaryDbContext>()
            .UseNpgsql(writer.Database.GetConnectionString()).AddInterceptors(capture).Options);
        var repository = new DietologistInvitationReadService(reader);
        ClientOverviewReadModel? overview = await repository.GetActiveClientOverviewAsync(client.Id, coach.Id, CancellationToken.None);
        Assert.NotNull(overview);
        Assert.Single(capture.FieldCounts);
        Assert.Multiple(
            () => Assert.Equal(active.Id.Value, overview.InvitationId),
            () => Assert.False(overview.Permissions.ShareProfile),
            () => Assert.Equal("Asia/Tokyo", overview.TimeZoneId),
            () => Assert.Equal(1, overview.OpenTaskCount),
            () => Assert.Equal(completed, overview.CompletedTaskCount));
        Assert.Null(await repository.GetActiveClientOverviewAsync(client.Id, client.Id, CancellationToken.None));
        client.RecordPrivacyConsent(PrivacyConsentPurpose.HealthTracking, granted: false, PrivacyNoticeVersions.Current, DateTime.UtcNow);
        await writer.SaveChangesAsync();
        Assert.Null(await repository.GetActiveClientOverviewAsync(client.Id, coach.Id, CancellationToken.None));
        Assert.Empty(reader.ChangeTracker.Entries());
    }

    [RequiresDockerFact]
    public async Task BulkPermissions_OneNarrowReadExcludesRevokedConsentAndUnrelatedClientsAsync() {
        await using FoodDiaryDbContext writer = await databaseFixture.CreateDbContextAsync();
        var coach = User.Create("bulk-coach@example.test", "hash");
        var other = User.Create("bulk-other@example.test", "hash");
        writer.AddRange(coach, other);
        User[] clients = [.. Enumerable.Range(0, 101).Select(index =>
            User.Create(FormattableString.Invariant($"bulk-{index}@example.test"), "hash"))];
        foreach (User client in clients) {
            client.RecordPrivacyConsent(PrivacyConsentPurpose.HealthTracking, granted: true, PrivacyNoticeVersions.Current, DateTime.UtcNow);
            var invitation = DietologistInvitation.Create(client.Id, coach.Email!, "fixture", DateTime.UtcNow.AddDays(7),
                new DietologistPermissions(ShareMeals: false, ShareFasting: false));
            invitation.Accept(client == clients[0] ? other.Id : coach.Id);
            writer.AddRange(client, invitation);
        }
        clients[1].RecordPrivacyConsent(PrivacyConsentPurpose.HealthTracking, granted: false, PrivacyNoticeVersions.Current, DateTime.UtcNow);
        await writer.SaveChangesAsync();

        var capture = new DashboardFieldCountInterceptor();
        await using var reader = new FoodDiaryDbContext(new DbContextOptionsBuilder<FoodDiaryDbContext>()
            .UseNpgsql(writer.Database.GetConnectionString()).AddInterceptors(capture).Options);
        var repository = new DietologistInvitationReadService(reader);
        IReadOnlyDictionary<UserId, RecommendationRecipientReadModel> permissions = await repository.GetActiveRecipientsAsync(
            coach.Id, [.. clients.Take(100).Select(client => client.Id)], CancellationToken.None);

        Assert.Equal(10, Assert.Single(capture.FieldCounts));
        Assert.Equal(98, permissions.Count);
        Assert.False(permissions.ContainsKey(clients[0].Id));
        Assert.False(permissions.ContainsKey(clients[1].Id));
        Assert.False(permissions.ContainsKey(clients[^1].Id));
        Assert.False(permissions[clients[2].Id].Permissions.ShareMeals);
        Assert.True(permissions[clients[2].Id].Permissions.ShareWeight);
        Assert.Empty(reader.ChangeTracker.Entries());
    }

    [RequiresDockerFact]
    public async Task ActivePages_FilterTheOwnerAndStatusAndOrderByAcceptanceThenIdentityWithoutTracking() {
        await using FoodDiaryDbContext context = await databaseFixture.CreateDbContextAsync();
        var acceptedAt = new DateTime(2026, 10, 20, 12, 0, 0, DateTimeKind.Utc);
        using IDisposable creationTime = DomainTime.Override(new FixedTimeProvider(acceptedAt.AddDays(-2)));
        var coach = User.Create("paged-coach@example.test", "hash");
        var otherCoach = User.Create("other-coach@example.test", "hash");
        User[] clients = [.. Enumerable.Range(0, 6).Select(index => User.Create(FormattableString.Invariant($"paged-client-{index}@example.test"), "hash"))];
        foreach (User client in clients) {
            client.RecordPrivacyConsent(PrivacyConsentPurpose.HealthTracking, granted: true, PrivacyNoticeVersions.Current, acceptedAt.AddDays(-1));
        }
        context.Users.AddRange([coach, otherCoach, .. clients]);
        DietologistInvitation[] invitations = [.. clients.Select(client => DietologistInvitation.Create(client.Id, coach.Email!, "fixture-hash",
            acceptedAt.AddDays(7), new DietologistPermissions(ShareMeals: false, ShareWeight: false)))];
        for (int index = 0; index < invitations.Length; index++) {
            DietologistInvitation invitation = invitations[index];
            if (index != 3) {
                using IDisposable acceptanceTime = DomainTime.Override(new FixedTimeProvider(index == 0 ? acceptedAt.AddDays(-1) : acceptedAt));
                invitation.Accept(index == 4 ? otherCoach.Id : coach.Id);
            }
            if (index == 5) {
                using IDisposable revocationTime = DomainTime.Override(new FixedTimeProvider(acceptedAt.AddHours(1)));
                invitation.Revoke();
            }
            context.DietologistInvitations.Add(invitation);
        }
        await context.SaveChangesAsync();
        context.ChangeTracker.Clear();
        var repository = new DietologistInvitationReadService(context);
        using var cancellation = new CancellationTokenSource();
        Guid[] newest = [.. invitations.Skip(1).Take(2).Select(invitation => invitation.Id.Value).Order()];

        IReadOnlyList<DietologistInvitationReadModel> first = await repository.GetActiveByDietologistPageReadModelsAsync(coach.Id, 1, 2, cancellation.Token);
        DietologistInvitationReadModel second = Assert.Single(await repository.GetActiveByDietologistPageReadModelsAsync(coach.Id, 2, 2, cancellation.Token));

        Assert.Equal(newest, first.Select(invitation => invitation.InvitationId));
        Assert.Equal(invitations[0].Id.Value, second.InvitationId);
        Assert.Equal(acceptedAt.AddDays(-1), second.AcceptedAtUtc);
        foreach (DietologistInvitationReadModel item in first) {
            User client = Assert.Single(clients, candidate => candidate.Id.Value == item.ClientUserId);
            Assert.Multiple(
                () => Assert.Equal(coach.Id.Value, item.DietologistUserId),
                () => Assert.Equal(coach.Email, item.DietologistUserEmail),
                () => Assert.Equal(client.Email, item.ClientEmail),
                () => Assert.Equal(DietologistInvitationStatus.Accepted, item.Status),
                () => Assert.Equal(acceptedAt, item.AcceptedAtUtc),
                () => Assert.False(item.Permissions.ShareMeals),
                () => Assert.False(item.Permissions.ShareWeight),
                () => Assert.True(item.Permissions.ShareStatistics));
        }
        Assert.Empty(await repository.GetActiveByDietologistPageReadModelsAsync(coach.Id, 3, 2, cancellation.Token));
        Assert.Empty(context.ChangeTracker.Entries());
        await cancellation.CancelAsync();
        await Assert.ThrowsAnyAsync<OperationCanceledException>(() => repository.GetActiveByDietologistPageReadModelsAsync(coach.Id, 1, 2, cancellation.Token));
    }

    [RequiresDockerFact]
    public async Task CommentParticipants_ReturnOnlyTheRequestedRecommendationAndHonorCancellationWithoutTracking() {
        await using FoodDiaryDbContext context = await databaseFixture.CreateDbContextAsync();
        var coach = User.Create("participants-coach@example.test", "hash");
        var client = User.Create("participants-client@example.test", "hash");
        var recommendation = Recommendation.Create(coach.Id, client.Id, "Fixture recommendation");
        context.AddRange(coach, client, recommendation);
        await context.SaveChangesAsync();
        context.ChangeTracker.Clear();
        var repository = new RecommendationCommentReadService(context);
        using var cancellation = new CancellationTokenSource();

        RecommendationParticipantsReadModel? participants = await repository.GetParticipantsAsync(recommendation.Id, cancellation.Token);

        Assert.Equal(new RecommendationParticipantsReadModel(client.Id, coach.Id), participants);
        Assert.Null(await repository.GetParticipantsAsync(RecommendationId.New(), cancellation.Token));
        Assert.Empty(context.ChangeTracker.Entries());
        await cancellation.CancelAsync();
        await Assert.ThrowsAnyAsync<OperationCanceledException>(() => repository.GetParticipantsAsync(recommendation.Id, cancellation.Token));
    }

    [ExcludeFromCodeCoverage]
    private sealed class DashboardFieldCountInterceptor : DbCommandInterceptor {
        public List<int> FieldCounts { get; } = [];

        public override ValueTask<DbDataReader> ReaderExecutedAsync(
            DbCommand command, CommandExecutedEventData eventData, DbDataReader result,
            CancellationToken cancellationToken = default) {
            FieldCounts.Add(result.FieldCount);
            return ValueTask.FromResult(result);
        }
    }

    [ExcludeFromCodeCoverage]
    private sealed class FixedTimeProvider(DateTime utcNow) : TimeProvider {
        public override DateTimeOffset GetUtcNow() => new(utcNow);
    }
}
