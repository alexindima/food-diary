using FoodDiary.Application.Contracts.Common.Abstractions.Persistence;
using FoodDiary.Audit.Contracts.Audit.Common;
using FoodDiary.Modules.Dashboard.Application.Queries.GetDietologistClientDashboard;
using FoodDiary.Modules.Dashboard.Contracts.Models;
using FoodDiary.Modules.Dashboard.Contracts.Queries.GetDietologistClientDashboard;
using FoodDiary.Modules.Dietologist.Application.Abstractions.Common;
using FoodDiary.Modules.Dietologist.Domain.Entities;
using FoodDiary.Modules.Dietologist.Domain.ValueObjects;
using FoodDiary.Modules.Users.Domain.Contracts.ValueObjects.Ids;
using FoodDiary.Results;

namespace FoodDiary.Modules.Dietologist.Application.Tests;

public partial class DietologistFeatureTests {
    [Theory]
    [InlineData(false)]
    [InlineData(true)]
    public async Task GetClientDashboard_WhenOriginalInvitationRevokedDuringRead_DeniesEvenAfterReconnection(bool reconnect) {
        var scenario = new DashboardAccessScenario();

        Result<DashboardSnapshotModel> result = await scenario.ReadAsync(() => {
            scenario.Invitation.Revoke();
            if (reconnect) {
                scenario.AddAcceptedInvitation();
            }
        });

        ResultAssert.Failure(result);
        Assert.Equal(DietologistErrors.AccessDenied, result.Error);
        scenario.AssertNoAudit();
    }

    [Theory]
    [InlineData(nameof(DietologistPermissions.ShareMeals))]
    [InlineData(nameof(DietologistPermissions.ShareStatistics))]
    [InlineData(nameof(DietologistPermissions.ShareWeight))]
    [InlineData(nameof(DietologistPermissions.ShareWaist))]
    [InlineData(nameof(DietologistPermissions.ShareHydration))]
    [InlineData(nameof(DietologistPermissions.ShareFasting))]
    [InlineData(nameof(DietologistPermissions.ShareGoals))]
    public async Task GetClientDashboard_WhenOnePermissionRemovedDuringRead_DeniesEntireSnapshot(string revoked) {
        var scenario = new DashboardAccessScenario();
        bool Retains(string permission) => !string.Equals(revoked, permission, StringComparison.Ordinal);
        var narrower = new DietologistPermissions(
            ShareMeals: Retains(nameof(DietologistPermissions.ShareMeals)),
            ShareStatistics: Retains(nameof(DietologistPermissions.ShareStatistics)),
            ShareWeight: Retains(nameof(DietologistPermissions.ShareWeight)),
            ShareWaist: Retains(nameof(DietologistPermissions.ShareWaist)),
            ShareGoals: Retains(nameof(DietologistPermissions.ShareGoals)),
            ShareHydration: Retains(nameof(DietologistPermissions.ShareHydration)),
            ShareFasting: Retains(nameof(DietologistPermissions.ShareFasting)));

        Result<DashboardSnapshotModel> result = await scenario.ReadAsync(() => scenario.Invitation.UpdatePermissions(narrower));

        ResultAssert.Failure(result);
        Assert.Equal(DietologistErrors.PermissionDenied, result.Error);
        scenario.AssertNoAudit();
    }

    [Fact]
    public async Task GetClientDashboard_WhenPermissionsExpandDuringRead_OnlyNextRequestIncludesNewFields() {
        var scenario = new DashboardAccessScenario();
        scenario.Invitation.UpdatePermissions(new DietologistPermissions(ShareWeight: false, ShareGoals: false));

        Result<DashboardSnapshotModel> before = await scenario.ReadAsync(() => scenario.Invitation.UpdatePermissions(AllDomainPermissions));
        Result<DashboardSnapshotModel> after = await scenario.ReadAsync();

        ResultAssert.Success(before);
        ResultAssert.Success(after);
        Assert.Multiple(
            () => Assert.Null(before.Value.Weight.Latest),
            () => Assert.Equal(0, before.Value.DailyGoal),
            () => Assert.NotNull(after.Value.Weight.Latest),
            () => Assert.Equal(2000, after.Value.DailyGoal),
            () => Assert.False(after.Value.CycleHidden),
            () => Assert.Equal(0, after.Value.CaloriesBurned));
    }

    [Fact]
    public async Task GetClientDashboard_WhenCanceledAfterRead_DoesNotAuditOrReturnSnapshot() {
        var scenario = new DashboardAccessScenario();
        using var cancellation = new CancellationTokenSource();

        await Assert.ThrowsAnyAsync<OperationCanceledException>(() => scenario.ReadAsync(cancellation.Cancel, cancellation.Token));

        scenario.AssertNoAudit();
    }

    [Fact]
    public async Task GetClientDashboard_WhenAuditWriterUnavailable_DoesNotSaveOrReturnSnapshot() {
        var scenario = new DashboardAccessScenario();
        scenario.Audit.AddAsync(Arg.Any<UserId>(), Arg.Any<Guid?>(), Arg.Any<string>(),
                Arg.Any<string>(), Arg.Any<string?>(), Arg.Any<string?>(), Arg.Any<CancellationToken>())
            .Returns(Task.FromException(new InvalidOperationException("audit writer unavailable")));

        await Assert.ThrowsAsync<InvalidOperationException>(() => scenario.ReadAsync());

        Assert.Empty(scenario.UnitOfWork.ReceivedCalls());
    }

    [ExcludeFromCodeCoverage]
    private sealed class DashboardAccessScenario {
        private readonly UserId _dietologistId = UserId.New();
        private readonly UserId _clientId = UserId.New();
        private readonly InMemoryInvitationRepository _invitations = new();
        private readonly InMemoryUserRepository _users = new();
        public DietologistInvitation Invitation { get; }
        public IAuditEntryWriter Audit { get; } = Substitute.For<IAuditEntryWriter>();
        public IUnitOfWork UnitOfWork { get; } = Substitute.For<IUnitOfWork>();

        public DashboardAccessScenario() {
            _users.Seed(CreateUser(_dietologistId, "diet@example.com"));
            Invitation = AddAcceptedInvitation();
        }

        public DietologistInvitation AddAcceptedInvitation() {
            DietologistInvitation invitation = CreateAcceptedInvitation(_clientId, _dietologistId);
            _invitations.Seed(invitation);
            return invitation;
        }

        public Task<Result<DashboardSnapshotModel>> ReadAsync(Action? onBuilt = null, CancellationToken cancellationToken = default) {
            DashboardSnapshotModel snapshot = CreateDashboardSnapshot() with { CycleHidden = true, CaloriesBurned = 120 };
            GetDietologistClientDashboardQueryHandler handler = CreateGetClientDashboardHandler(
                _invitations, new RecordingDashboardSnapshotBuilder(snapshot, onBuilt), _users, Audit, UnitOfWork);
            return handler.Handle(
                new GetDietologistClientDashboardQuery(_dietologistId.Value, _clientId.Value, snapshot.Date, DateTo: null, 1, 10, "en", 7),
                cancellationToken);
        }

        public void AssertNoAudit() {
            Assert.Empty(Audit.ReceivedCalls());
            Assert.Empty(UnitOfWork.ReceivedCalls());
        }
    }
}
