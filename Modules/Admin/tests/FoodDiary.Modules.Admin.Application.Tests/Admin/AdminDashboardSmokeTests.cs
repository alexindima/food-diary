using FoodDiary.Modules.Admin.Application.Common;
using FoodDiary.Modules.Admin.Application.Queries.RunAdminDashboardSmoke;
using FoodDiary.Modules.Admin.Contracts.Models;
using FoodDiary.Modules.Admin.Contracts.Queries.RunAdminDashboardSmoke;
using FoodDiary.Modules.Users.Contracts.Common;
using FoodDiary.Modules.Users.Contracts.Models;
using FoodDiary.Modules.Users.Domain.Contracts.Enums;
using FoodDiary.Modules.Users.Domain.Contracts.ValueObjects.Ids;
using FoodDiary.Results;

namespace FoodDiary.Modules.Admin.Application.Tests.Admin;

[ExcludeFromCodeCoverage]
public sealed class AdminDashboardSmokeTests {
    private readonly IUserSessionPrincipalReader _principals = Substitute.For<IUserSessionPrincipalReader>();

    [Fact]
    public async Task Disabled_DoesNotReadUsers() {
        var handler = new RunAdminDashboardSmokeQueryHandler(_principals, TimeProvider.System);

        AdminDashboardSmokeResult result = await handler.Handle(new RunAdminDashboardSmokeQuery(), CancellationToken.None);

        Assert.False(result.Enabled);
        Assert.False(result.Ready);
        Assert.Empty(_principals.ReceivedCalls());
    }

    [Theory]
    [InlineData(RoleNames.Admin, false, false)]
    [InlineData(RoleNames.Owner, false, false)]
    [InlineData(RoleNames.Support, false, false)]
    [InlineData(RoleNames.Premium, true, false)]
    [InlineData(RoleNames.Premium, false, true)]
    public async Task ConfiguredAccountRequiresAnOrdinaryEligiblePrincipal(string role, bool mustChangePassword, bool mayRun) {
        IAdminDashboardSmokeProbe probe = Substitute.For<IAdminDashboardSmokeProbe>();
        var userId = new UserId(Guid.NewGuid());
        probe.UserId.Returns(userId.Value);
        using var cancellation = new CancellationTokenSource();
        _principals.GetCurrentAsync(userId, Arg.Any<DateTime>(), cancellation.Token)
            .Returns(Result.Success(new UserSessionPrincipalModel(userId, "smoke@example.test", [role], AccessTokenCapUtc: null,
                SecurityVersion: 0, MustChangePassword: mustChangePassword)));
        var done = new AdminDashboardSmokeStep(AdminDashboardSmokeOutcome.Succeeded);
        probe.RunAsync(cancellation.Token).Returns(new AdminDashboardSmokeResult(Enabled: true, done, done, done));
        var handler = new RunAdminDashboardSmokeQueryHandler(_principals, TimeProvider.System, probe);

        AdminDashboardSmokeResult result = await handler.Handle(new RunAdminDashboardSmokeQuery(), cancellation.Token);

        if (mayRun) {
            Assert.True(result.Ready);
            await probe.Received(1).RunAsync(cancellation.Token);
        } else {
            Assert.Equal(AdminDashboardSmokeOutcome.AccountRejected, result.Login.Outcome);
            await probe.DidNotReceive().RunAsync(Arg.Any<CancellationToken>());
        }
    }
}
