using FoodDiary.Audit.Contracts.Audit.Common;
using FoodDiary.Modules.Dietologist.Application.Abstractions.Common;
using FoodDiary.Modules.Dietologist.Application.Abstractions.Models;
using FoodDiary.Modules.Dietologist.Application.AttentionSignals;
using FoodDiary.Modules.Dietologist.Application.AttentionSignals.Models;
using FoodDiary.Modules.Dietologist.Application.Models;
using FoodDiary.Modules.Dietologist.Application.Queries.GetClientProfile;
using FoodDiary.Modules.Dietologist.Application.Services;
using FoodDiary.Modules.Dietologist.Contracts.Models;
using FoodDiary.Modules.Dietologist.Domain.Enums;
using FoodDiary.Modules.Dietologist.Domain.ValueObjects.Ids;
using FoodDiary.Modules.Users.Access.Contracts.Common;
using FoodDiary.Modules.Users.Domain.Contracts.Enums;
using FoodDiary.Modules.Users.Domain.Contracts.ValueObjects.Ids;
using FoodDiary.Results;

namespace FoodDiary.Modules.Dietologist.Application.Tests;

[ExcludeFromCodeCoverage]
public sealed class DietologistClientListBoundaryTests {
    [Fact]
    public async Task ClientPage_MapsOnlyItsPreviewAndTestsDeadlinesAtASingleInstant() {
        var actor = UserId.New();
        var utc = new DateTime(2026, 12, 10, 12, 0, 0, DateTimeKind.Utc);
        TimeProvider clock = Substitute.For<TimeProvider>();
        clock.GetUtcNow().Returns(new DateTimeOffset(utc));
        IDietologistInvitationReadModelRepository repository = Substitute.For<IDietologistInvitationReadModelRepository>();
        var service = new DietologistInvitationReadService(repository, Substitute.For<ICurrentUserAccessService>(), clock);
        DietologistInvitationReadModel Preview(ClientTaskStatus status, DateTime dueAtUtc) {
            DietologistInvitationReadModel row = CreateInvitation(actor, shareProfile: false);
            return row with {
                PriorityTask = new ClientTaskReadModel(Guid.NewGuid(), actor.Value, row.ClientUserId, "Lunch", Details: null,
                    dueAtUtc, status, utc.AddDays(-2), StatusChangedAtUtc: null, CanChangeStatus: true),
                LatestReply = new RecommendationReadModel(Guid.NewGuid(), actor.Value, DietologistFirstName: null, DietologistLastName: null, "Question", IsRead: true,
                    utc.AddDays(-2), ReadAtUtc: null, CanComment: true, HasUnreadReplies: true,
                    LastClientReplyText: "Answer", LastClientReplyAtUtc: utc),
            };
        }
        repository.GetActiveByDietologistPageReadModelsAsync(actor, 1, 4, CancellationToken.None).Returns([
            Preview(ClientTaskStatus.Open, utc.AddSeconds(-1)),
            Preview(ClientTaskStatus.Open, utc),
            Preview(ClientTaskStatus.Completed, utc.AddSeconds(-1)),
            CreateInvitation(actor, shareProfile: false),
        ]);

        IReadOnlyList<ClientSummaryModel> clients = ResultAssert.Success(await service.GetMyClientsPageAsync(actor, 1, 4, CancellationToken.None));

        Assert.Collection(clients,
            row => {
                Assert.True(row.HasOverdueTasks);
                Assert.True(Assert.Single(row.TaskPreview).CanChangeStatus);
                Assert.True(row.LatestReply?.HasUnreadReplies);
                Assert.Equal("Answer", row.LatestReply?.LastClientReplyText);
                Assert.Null(row.FirstName);
            },
            row => Assert.False(row.HasOverdueTasks),
            row => {
                Assert.False(row.HasOverdueTasks);
                Assert.False(Assert.Single(row.TaskPreview).CanChangeStatus);
            },
            row => {
                Assert.Empty(row.TaskPreview);
                Assert.Null(row.LatestReply);
                Assert.False(row.HasOverdueTasks);
            });
        clock.Received(1).GetUtcNow();
    }

    [Theory]
    [InlineData(false, false)]
    [InlineData(false, true)]
    [InlineData(true, false)]
    [InlineData(true, true)]
    public async Task ClientLists_PropagateAccessFailuresBeforeReadingRelationships(bool paged, bool missingUser) {
        IDietologistInvitationReadModelRepository repository = Substitute.For<IDietologistInvitationReadModelRepository>();
        ICurrentUserAccessService access = Substitute.For<ICurrentUserAccessService>();
        var user = UserId.New();
        Error denied = missingUser ? new Error("Authentication.InvalidToken", "User is missing", ErrorKind.Unauthorized)
            : new Error("Users.Forbidden", "Not allowed", ErrorKind.Forbidden);
        using var cancellation = new CancellationTokenSource();
        UserId requested = missingUser ? UserId.Empty : user;
        access.EnsureCanAccessAsync(requested, cancellation.Token).Returns(denied);
        var service = new DietologistInvitationReadService(repository, access, TimeProvider.System);

        Result<IReadOnlyList<ClientSummaryModel>> result = paged
            ? await service.GetMyClientsPageAsync(requested, 2, 7, cancellation.Token)
            : await service.GetMyClientsAsync(requested, cancellation.Token);

        Error error = ResultAssert.Failure(result);
        Assert.Empty(repository.ReceivedCalls());
        Assert.Equal(denied, error);
        await access.Received(1).EnsureCanAccessAsync(requested, cancellation.Token);
    }

    [Theory]
    [InlineData(false, false)]
    [InlineData(false, true)]
    [InlineData(true, false)]
    [InlineData(true, true)]
    public async Task ClientLists_PreserveOrderAndMaskEveryPrivateProfileFieldUnlessShared(bool paged, bool empty) {
        IDietologistInvitationReadModelRepository repository = Substitute.For<IDietologistInvitationReadModelRepository>();
        ICurrentUserAccessService access = Substitute.For<ICurrentUserAccessService>();
        var user = UserId.New();
        using var cancellation = new CancellationTokenSource();
        DietologistInvitationReadModel[] rows = empty ? [] : [CreateInvitation(user, shareProfile: false), CreateInvitation(user, shareProfile: true)];
        repository.GetActiveByDietologistReadModelsAsync(user, cancellation.Token).Returns(rows);
        repository.GetActiveByDietologistPageReadModelsAsync(user, 2, 7, cancellation.Token).Returns(rows);
        var service = new DietologistInvitationReadService(repository, access, TimeProvider.System);

        IReadOnlyList<ClientSummaryModel> result = ResultAssert.Success(paged
            ? await service.GetMyClientsPageAsync(user, 2, 7, cancellation.Token)
            : await service.GetMyClientsAsync(user, cancellation.Token));

        Assert.Equal(rows.Select(row => row.ClientUserId), result.Select(row => row.UserId));
        if (!empty) {
            for (int index = 0; index < 2; index++) {
                bool shared = index == 1;
                ClientSummaryModel client = result[index];
                Assert.Multiple(
                    () => Assert.Equal("client@example.test", client.Email),
                    () => Assert.Equal(shared ? "Anna" : null, client.FirstName),
                    () => Assert.Equal(shared ? "Example" : null, client.LastName),
                    () => Assert.Equal(shared ? "https://example.test/profile.jpg" : null, client.ProfileImage),
                    () => Assert.Equal(shared ? new DateTime(1992, 2, 29, 0, 0, 0, DateTimeKind.Utc) : (DateTime?)null, client.BirthDate),
                    () => Assert.Equal(shared ? "F" : null, client.Gender),
                    () => Assert.Equal(shared ? 171.5 : (double?)null, client.HeightCm),
                    () => Assert.Equal(shared ? "High" : null, client.ActivityLevel),
                    () => Assert.Equal(new DietologistPermissionsModel(ShareMeals: true, ShareStatistics: false, ShareWeight: true,
                        ShareWaist: false, ShareGoals: true, ShareHydration: false, ShareProfile: shared, ShareFasting: true), client.Permissions),
                    () => Assert.Equal(new DateTime(2026, 10, 20, 12, 0, 0, DateTimeKind.Utc), client.AcceptedAtUtc));
            }
        }
        if (paged) { await repository.Received(1).GetActiveByDietologistPageReadModelsAsync(user, 2, 7, cancellation.Token); } else {
            await repository.Received(1).GetActiveByDietologistReadModelsAsync(user, cancellation.Token);
        }
        Assert.Single(repository.ReceivedCalls());
        await access.Received(1).EnsureCanAccessAsync(user, cancellation.Token);
    }

    [Theory]
    [InlineData(true)]
    [InlineData(false)]
    public async Task ClientProfile_UsesOnlyRequestedClientAndComputesTodayEvenWithPrivateProfile(bool shareProfile) {
        var user = UserId.New();
        DietologistInvitationReadModel row = CreateInvitation(user, shareProfile);
        var client = new UserId(row.ClientUserId);
        IDietologistInvitationReadModelRepository invitations = Substitute.For<IDietologistInvitationReadModelRepository>();
        using var cancellation = new CancellationTokenSource();
        invitations.GetActiveByClientAndDietologistReadModelAsync(client, user, cancellation.Token).Returns(row);
        invitations.GetActiveClientOverviewAsync(client, user, cancellation.Token)
            .Returns(new ClientOverviewReadModel(row.InvitationId, row.Permissions, "Asia/Tokyo", 8, 61));
        var utc = new DateTime(2026, 11, 10, 22, 0, 0, DateTimeKind.Utc);
        TimeProvider clock = Substitute.For<TimeProvider>();
        clock.GetUtcNow().Returns(new DateTimeOffset(utc));
        IAttentionSignalMetricsReadService metrics = Substitute.For<IAttentionSignalMetricsReadService>();
        metrics.GetAsync(Arg.Is<IReadOnlyCollection<AttentionSignalScope>>(ids => ids.Count == 1 && ids.Single().UserId == client),
            utc, 14, cancellation.Token).Returns([
            new AttentionSignalMetricsReadModel(client.Value, utc.AddDays(-5), [], []),
        ]);
        IAuditEntryReadService audits = Substitute.For<IAuditEntryReadService>();
        audits.GetLatestForTargetsAsync(user.Value, "AttentionSignal", Arg.Any<IReadOnlyList<string>>(), cancellation.Token)
            .Returns([]);
        var invitationId = new DietologistInvitationId(row.InvitationId);
        IClientTaskReadModelRepository tasks = Substitute.For<IClientTaskReadModelRepository>();
        IRecommendationReadModelRepository advice = Substitute.For<IRecommendationReadModelRepository>();
        var topicId = Guid.NewGuid();
        tasks.GetPreviewAsync(user, client, invitationId, 3, cancellation.Token).Returns([
            new ClientTaskReadModel(Guid.NewGuid(), user.Value, client.Value, "Review breakfast", Details: null, utc.AddDays(-1),
                ClientTaskStatus.Open, utc.AddDays(-2), StatusChangedAtUtc: null, topicId, CanChangeStatus: true),
            new ClientTaskReadModel(Guid.NewGuid(), user.Value, client.Value, "Done", Details: null, DueAtUtc: null,
                ClientTaskStatus.Completed, utc.AddDays(-2), utc, CanChangeStatus: true),
        ]);
        advice.GetLatestClientReplyAsync(user, client, invitationId, cancellation.Token)
            .Returns(new RecommendationReadModel(topicId, user.Value, DietologistFirstName: null, DietologistLastName: null,
                "Breakfast", IsRead: true, utc.AddDays(-2), ReadAtUtc: null,
                HasUnreadReplies: true, LastClientReplyText: "Please review", LastClientReplyAtUtc: utc));
        var handler = new GetClientProfileQueryHandler(invitations, Substitute.For<ICurrentUserAccessService>(),
            new AttentionSignalReader(metrics, audits), clock, tasks, advice, new CommentReadSnapshot());

        ClientProfileModel result = ResultAssert.Success(await handler.Handle(
            new GetClientProfileQuery(user.Value, client.Value), cancellation.Token));

        AttentionSignalModel signal = Assert.Single(result.Signals);
        Assert.Multiple(
            () => Assert.Equal(client.Value, signal.ClientUserId),
            () => Assert.Equal("DiaryInactivity", signal.Type),
            () => Assert.Equal(shareProfile ? "Anna Example" : row.ClientEmail, signal.ClientDisplayName),
            () => Assert.Equal(shareProfile ? "Anna" : null, result.Client.FirstName),
            () => Assert.Equal(shareProfile ? "Asia/Tokyo" : null, result.TimeZoneId),
            () => Assert.Equal(new DateOnly(2026, 11, 11), result.CalendarToday),
            () => Assert.Equal(8, result.OpenTaskCount),
            () => Assert.Equal(61, result.CompletedTaskCount));
        Assert.Equal(2, invitations.ReceivedCalls().Count());
        Assert.Single(metrics.ReceivedCalls());
        Assert.Collection(result.TaskPreview,
            open => {
                Assert.True(open.IsOverdue);
                Assert.True(open.CanChangeStatus);
                Assert.Equal(topicId, open.RecommendationId);
            },
            completed => Assert.False(completed.CanChangeStatus));
        Assert.Equal(topicId, result.LatestReply?.Id);
        Assert.Equal("Please review", result.LatestReply?.LastClientReplyText);
        Assert.True(result.LatestReply?.HasUnreadReplies);
    }

    [Theory]
    [InlineData("missing", "Dietologist.AccessDenied")]
    [InlineData("revoked", "Dietologist.AccessDenied")]
    [InlineData("reconnected", "Dietologist.AccessDenied")]
    [InlineData("permissions", "Dietologist.PermissionDenied")]
    public async Task ClientProfile_RejectsMissingOrChangedAccess(string change, string code) {
        var user = UserId.New();
        DietologistInvitationReadModel row = CreateInvitation(user, shareProfile: true);
        var client = new UserId(row.ClientUserId);
        IDietologistInvitationReadModelRepository invitations = Substitute.For<IDietologistInvitationReadModelRepository>();
        if (change is not "missing") {
            invitations.GetActiveByClientAndDietologistReadModelAsync(client, user, CancellationToken.None).Returns(row);
        }
        if (change is "reconnected" or "permissions") {
            invitations.GetActiveClientOverviewAsync(client, user, CancellationToken.None).Returns(new ClientOverviewReadModel(
                change is "reconnected" ? Guid.NewGuid() : row.InvitationId,
                change is "permissions" ? row.Permissions with { ShareProfile = false } : row.Permissions,
                "UTC", 0, 0));
        }
        IAttentionSignalMetricsReadService metrics = Substitute.For<IAttentionSignalMetricsReadService>();
        metrics.GetAsync(Arg.Any<IReadOnlyCollection<AttentionSignalScope>>(), Arg.Any<DateTime>(), Arg.Any<int>(), CancellationToken.None)
            .Returns([]);
        IClientTaskReadModelRepository tasks = Substitute.For<IClientTaskReadModelRepository>();
        IRecommendationReadModelRepository advice = Substitute.For<IRecommendationReadModelRepository>();
        var handler = new GetClientProfileQueryHandler(invitations, Substitute.For<ICurrentUserAccessService>(),
            new AttentionSignalReader(metrics, Substitute.For<IAuditEntryReadService>()), TimeProvider.System,
            tasks, advice, new CommentReadSnapshot());

        ResultAssert.Failure(await handler.Handle(new GetClientProfileQuery(user.Value, client.Value), CancellationToken.None), code);
        Assert.Empty(tasks.ReceivedCalls());
        Assert.Empty(advice.ReceivedCalls());
        if (change is "missing") {
            Assert.Empty(metrics.ReceivedCalls());
        } else {
            Assert.Single(metrics.ReceivedCalls());
        }
    }

    private static DietologistInvitationReadModel CreateInvitation(UserId dietologist, bool shareProfile) => new(
        Guid.NewGuid(), Guid.NewGuid(), dietologist.Value, "dietologist@example.test", "client@example.test", "Anna", "Example",
        "https://example.test/profile.jpg", new DateTime(1992, 2, 29, 0, 0, 0, DateTimeKind.Utc), "F", 171.5, ActivityLevel.High,
        "dietologist@example.test", "Doctor", "Example", DietologistInvitationStatus.Accepted,
        new DietologistPermissionsReadModel(ShareMeals: true, ShareStatistics: false, ShareWeight: true, ShareWaist: false,
            ShareGoals: true, ShareHydration: false, ShareProfile: shareProfile, ShareFasting: true),
        new DateTime(2026, 10, 19, 12, 0, 0, DateTimeKind.Utc), new DateTime(2026, 10, 26, 12, 0, 0, DateTimeKind.Utc),
        new DateTime(2026, 10, 20, 12, 0, 0, DateTimeKind.Utc));
}
