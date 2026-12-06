using FoodDiary.Modules.Admin.Application.Abstractions.Models;
using FoodDiary.Modules.Admin.Application.Models;

namespace FoodDiary.Modules.Admin.Application.Tests.Admin;

[ExcludeFromCodeCoverage]
public sealed class AdminUserPremiumAccessTests {
    private static readonly DateTime Now = new(2026, 12, 6, 12, 0, 0, DateTimeKind.Utc);
    private static readonly AdminUserPremiumAccessReadModel Empty = new(
        TrialStartedAtUtc: null, TrialEndsAtUtc: null, ManualGrantEndsAtUtc: null, RoleEndsAtUtc: null,
        SubscriptionPeriodEndsAtUtc: null, SubscriptionProvider: null, SubscriptionStatus: null, SubscriptionManagesRole: false);

    [Fact]
    public void SubscriptionAndManualGrantPreserveExpiredTrialHistory() {
        AdminUserPremiumAccessReadModel data = Empty with {
            TrialStartedAtUtc = Now.AddDays(-7),
            TrialEndsAtUtc = Now,
            ManualGrantEndsAtUtc = Now.AddDays(8),
            SubscriptionPeriodEndsAtUtc = Now.AddDays(20),
            SubscriptionProvider = "paddle",
            SubscriptionStatus = "active",
            SubscriptionManagesRole = true,
        };

        var access = AdminUserPremiumAccessModel.Evaluate(data, canAccess: true, hasAssignedRole: true, Now);

        Assert.Multiple(
            () => Assert.True(access.HasSubscriptionAccess),
            () => Assert.True(access.HasManualAccess),
            () => Assert.False(access.HasRoleAccess),
            () => Assert.False(access.HasTrialAccess),
            () => Assert.True(access.HasTrialEnded),
            () => Assert.Equal(data.TrialStartedAtUtc, access.TrialStartedAtUtc),
            () => Assert.Equal(data.TrialEndsAtUtc, access.TrialEndsAtUtc));
    }

    [Fact]
    public void DirectPremiumRoleCanGrantAccessWithoutAnEndDate() {
        var access = AdminUserPremiumAccessModel.Evaluate(Empty, canAccess: true, hasAssignedRole: true, Now);

        Assert.Multiple(
            () => Assert.True(access.HasRoleAccess),
            () => Assert.Null(access.RoleEndsAtUtc),
            () => Assert.False(access.HasSubscriptionAccess));
    }

    [Fact]
    public void InactiveAccountRetainsTrialDatesWithoutGrantingAccess() {
        AdminUserPremiumAccessReadModel data = Empty with {
            TrialStartedAtUtc = Now,
            TrialEndsAtUtc = Now.AddDays(7),
            ManualGrantEndsAtUtc = Now.AddDays(10),
        };

        var access = AdminUserPremiumAccessModel.Evaluate(data, canAccess: false, hasAssignedRole: true, Now);

        Assert.Multiple(
            () => Assert.False(access.HasRoleAccess),
            () => Assert.False(access.HasManualAccess),
            () => Assert.False(access.HasTrialAccess),
            () => Assert.False(access.HasTrialEnded),
            () => Assert.Equal(data.TrialEndsAtUtc, access.TrialEndsAtUtc));
    }
}
