using FoodDiary.Modules.Users.Domain.Entities;
using FoodDiary.Modules.Users.Domain.Contracts.ValueObjects.Ids;
using FoodDiary.Modules.Users.Domain.ValueObjects.Ids;

namespace FoodDiary.Modules.Users.Domain.Tests;

[ExcludeFromCodeCoverage]
public sealed class UserRolePersistenceShapeTests {
    [Fact]
    public void PersistenceConstructor_LeavesMembershipUnassignedUntilMaterialized() {
        UserRole membership = Assert.IsType<UserRole>(Activator.CreateInstance(typeof(UserRole), nonPublic: true));

        Assert.Multiple(
            () => Assert.Equal(UserId.Empty, membership.UserId),
            () => Assert.Equal(RoleId.Empty, membership.RoleId),
            () => Assert.Null(membership.User),
            () => Assert.Null(membership.Role));
    }
}
