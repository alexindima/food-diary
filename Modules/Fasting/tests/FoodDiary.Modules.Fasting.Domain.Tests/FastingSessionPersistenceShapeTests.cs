using FoodDiary.Modules.Fasting.Domain.Entities.Tracking.Fasting;
using FoodDiary.Modules.Fasting.Domain.Enums;
using FoodDiary.Modules.Users.Domain.Contracts.ValueObjects.Ids;

namespace FoodDiary.Modules.Fasting.Domain.Tests;

[ExcludeFromCodeCoverage]
public sealed class FastingSessionPersistenceShapeTests {
    [Fact]
    public void Create_StartsAnActiveSessionWithTheOriginalDurationAndNoExtensions() {
        var ownerId = UserId.New();
        DateTime startedAt = new(2026, 5, 1, 8, 0, 0, DateTimeKind.Utc);

        var session = FastingSession.Create(ownerId, FastingProtocol.Fast16Eat8, plannedDurationHours: 16, startedAtUtc: startedAt);

        Assert.Multiple(
            () => Assert.Equal(ownerId, session.UserId),
            () => Assert.Equal(FastingProtocol.Fast16Eat8, session.Protocol),
            () => Assert.Equal(startedAt, session.StartedAtUtc),
            () => Assert.Equal(16, session.InitialPlannedDurationHours),
            () => Assert.Equal(0, session.AddedDurationHours),
            () => Assert.Equal(16, session.PlannedDurationHours),
            () => Assert.Equal(FastingSessionStatus.Active, session.Status),
            () => Assert.False(session.IsCompleted),
            () => Assert.False(session.IsSuccessfulCompletion),
            () => Assert.Null(session.EndedAtUtc),
            () => Assert.Null(session.Notes));
    }
}
