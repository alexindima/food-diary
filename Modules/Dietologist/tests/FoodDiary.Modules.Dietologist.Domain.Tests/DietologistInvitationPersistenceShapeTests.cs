using FoodDiary.Modules.Dietologist.Domain.Entities;
using FoodDiary.Modules.Dietologist.Domain.ValueObjects;
using FoodDiary.Modules.Users.Domain.Contracts.ValueObjects.Ids;
using FoodDiary.Modules.Dietologist.Domain.Enums;

namespace FoodDiary.Modules.Dietologist.Domain.Tests;

[ExcludeFromCodeCoverage]
public sealed class DietologistInvitationPersistenceShapeTests {
    [Fact]
    public void Create_StoresPendingInvitationWithOnlyTheRequestedPermissions() {
        var ownerId = UserId.New();
        DateTime expiresAt = new(2026, 6, 20, 12, 0, 0, DateTimeKind.Utc);

        var invitation = DietologistInvitation.Create(
            ownerId,
            dietologistEmail: " Dietologist@Example.com ",
            tokenHash: " token ",
            expiresAt,
            new DietologistPermissions(
                ShareMeals: true,
                ShareStatistics: false,
                ShareWeight: true,
                ShareWaist: false,
                ShareGoals: true,
                ShareHydration: false,
                ShareProfile: false,
                ShareFasting: true));

        Assert.Multiple(
            () => Assert.Equal(ownerId, invitation.ClientUserId),
            () => Assert.Equal("dietologist@example.com", invitation.DietologistEmail),
            () => Assert.Equal("token", invitation.TokenHash),
            () => Assert.Equal(expiresAt, invitation.ExpiresAtUtc),
            () => Assert.Equal(DietologistInvitationStatus.Pending, invitation.Status),
            () => Assert.Null(invitation.DietologistUserId),
            () => Assert.Null(invitation.AcceptedAtUtc),
            () => Assert.Null(invitation.RevokedAtUtc),
            () => Assert.True(invitation.ShareMeals),
            () => Assert.False(invitation.ShareStatistics),
            () => Assert.True(invitation.ShareWeight),
            () => Assert.False(invitation.ShareWaist),
            () => Assert.True(invitation.ShareGoals),
            () => Assert.False(invitation.ShareHydration),
            () => Assert.False(invitation.ShareProfile),
            () => Assert.True(invitation.ShareFasting));
    }
}
