using FoodDiary.Modules.Dietologist.Domain.ValueObjects;
using FoodDiary.Modules.Dietologist.Application.Common;
using FoodDiary.Modules.Dietologist.Application.Abstractions.Common;
using FoodDiary.Modules.Dietologist.Application.Models;
using FoodDiary.Modules.Dietologist.Domain.Entities;
using FoodDiary.Modules.Users.Domain.Contracts.ValueObjects.Ids;
using FoodDiary.Results;

namespace FoodDiary.Modules.Dietologist.Application.Tests;

[ExcludeFromCodeCoverage]
public class DietologistAccessPolicyTests {
    [Fact]
    public async Task EnsureCanAccessClientAsync_WithNoActiveInvitation_ReturnsFailure() {
        IDietologistInvitationRepository repo = CreateInvitationRepository(invitation: null);

        Result<DietologistPermissionsModel> result = await DietologistAccessPolicy.EnsureCanAccessClientAsync(
            repo, UserId.New(), UserId.New(), CancellationToken.None);

        ResultAssert.Failure(result);
        Assert.Equal("Dietologist.AccessDenied", result.Error.Code);
    }

    [Fact]
    public async Task EnsureCanAccessClientAsync_WithActiveInvitation_ReturnsPermissions() {
        var clientId = UserId.New();
        var dietologistId = UserId.New();
        var invitation = DietologistInvitation.Create(
            clientId, "diet@example.com", "hash", DateTime.UtcNow.AddDays(7),
            new DietologistPermissions(ShareMeals: true, ShareStatistics: false,
                ShareWeight: true, ShareWaist: false, ShareGoals: true, ShareHydration: false));
        invitation.Accept(dietologistId);

        IDietologistInvitationRepository repo = CreateInvitationRepository(invitation);

        Result<DietologistPermissionsModel> result = await DietologistAccessPolicy.EnsureCanAccessClientAsync(
            repo, dietologistId, clientId, CancellationToken.None);

        ResultAssert.Success(result);
        Assert.True(result.Value.ShareMeals);
        Assert.False(result.Value.ShareStatistics);
        Assert.True(result.Value.ShareWeight);
        Assert.False(result.Value.ShareWaist);
        Assert.True(result.Value.ShareProfile);
        Assert.True(result.Value.ShareFasting);
    }

    private static readonly DietologistPermissionsModel AllPermissions = new(
        ShareMeals: true, ShareStatistics: true, ShareWeight: true, ShareWaist: true,
        ShareGoals: true, ShareHydration: true, ShareProfile: true, ShareFasting: true);

    private static readonly Dictionary<string, DietologistPermissionsModel> PermissionsByDeniedCategory = new(StringComparer.Ordinal) {
        ["Meals"] = AllPermissions with { ShareMeals = false },
        ["Statistics"] = AllPermissions with { ShareStatistics = false },
        ["WeightKg"] = AllPermissions with { ShareWeight = false },
        ["WaistCm"] = AllPermissions with { ShareWaist = false },
        ["Goals"] = AllPermissions with { ShareGoals = false },
        ["Hydration"] = AllPermissions with { ShareHydration = false },
        ["Profile"] = AllPermissions with { ShareProfile = false },
        ["Fasting"] = AllPermissions with { ShareFasting = false },
    };

    public static TheoryData<string> PermissionCategories => [with(PermissionsByDeniedCategory.Keys)];

    [Fact]
    public void EnsurePermission_WhenPermissionGranted_ReturnsNull() {
        Assert.All(PermissionsByDeniedCategory.Keys, category =>
            Assert.Null(DietologistAccessPolicy.EnsurePermission(AllPermissions, category)));
    }

    [Theory]
    [MemberData(nameof(PermissionCategories))]
    public void EnsurePermission_WhenOnePermissionIsDisabled_DeniesOnlyThatCategory(string deniedCategory) {
        DietologistPermissionsModel permissions = PermissionsByDeniedCategory[deniedCategory];

        Error? error = DietologistAccessPolicy.EnsurePermission(permissions, deniedCategory);

        Assert.Equal("Dietologist.PermissionDenied", error?.Code);
        Assert.All(
            PermissionsByDeniedCategory.Keys.Where(category => !string.Equals(category, deniedCategory, StringComparison.Ordinal)),
            category => Assert.Null(DietologistAccessPolicy.EnsurePermission(permissions, category)));
    }

    [Fact]
    public void EnsurePermission_WithUnknownCategory_ReturnsError() {
        var none = new DietologistPermissionsModel(
            ShareMeals: false, ShareStatistics: false, ShareWeight: false, ShareWaist: false,
            ShareGoals: false, ShareHydration: false, ShareProfile: false, ShareFasting: false);

        Assert.Equal("Dietologist.PermissionDenied", DietologistAccessPolicy.EnsurePermission(none, "Unknown")?.Code);
        Assert.Equal("Dietologist.PermissionDenied", DietologistAccessPolicy.EnsurePermission(AllPermissions, "Unknown")?.Code);
    }

    [Fact]
    public void HasAnyDashboardPermission_ReflectsDashboardVisibleCategories() {
        var none = new DietologistPermissionsModel(
            ShareMeals: false,
            ShareStatistics: false,
            ShareWeight: false,
            ShareWaist: false,
            ShareGoals: true,
            ShareHydration: false,
            ShareProfile: true,
            ShareFasting: false);
        DietologistPermissionsModel meals = none with { ShareMeals = true };
        DietologistPermissionsModel fasting = none with { ShareFasting = true };

        Assert.Multiple(
            () => Assert.False(DietologistAccessPolicy.HasAnyDashboardPermission(none)),
            () => Assert.True(DietologistAccessPolicy.HasAnyDashboardPermission(meals)),
            () => Assert.True(DietologistAccessPolicy.HasAnyDashboardPermission(fasting)));
    }

    private static IDietologistInvitationRepository CreateInvitationRepository(DietologistInvitation? invitation) {
        IDietologistInvitationRepository repository = Substitute.For<IDietologistInvitationRepository>();
        ((IDietologistInvitationReadRepository)repository)
            .GetActiveByClientAndDietologistAsync(Arg.Any<UserId>(), Arg.Any<UserId>(), Arg.Any<CancellationToken>())
            .Returns(Task.FromResult(invitation));
        return repository;
    }
}
