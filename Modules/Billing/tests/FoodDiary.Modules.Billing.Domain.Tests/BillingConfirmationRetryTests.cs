using FoodDiary.Modules.Billing.Domain.Entities;

namespace FoodDiary.Modules.Billing.Domain.Tests;

[ExcludeFromCodeCoverage]
public sealed class BillingConfirmationRetryTests {
    private static readonly DateTime Now = new(2026, 11, 8, 12, 0, 0, DateTimeKind.Utc);

    [Fact]
    public void ConfirmationRetry_LeavesOneFreeMinuteAndStopsAfterTenAttempts() {
        int[] delays = [2, 4, 8, 16, 32, 60, 60, 60, 60];
        for (int completed = 0; completed < delays.Length; completed++) {
            Assert.Equal(Now.AddMinutes(delays[completed]), BillingCancellation.NextConfirmationAttempt(Now, completed));
        }
        Assert.Null(BillingCancellation.NextConfirmationAttempt(Now, completedAttempts: 9));
        Assert.Null(BillingCancellation.NextConfirmationAttempt(Now, int.MaxValue));
    }

    [Fact]
    public void ConfirmationRetry_RejectsInvalidAttemptCountAndUnspecifiedClock() {
        Assert.Throws<ArgumentOutOfRangeException>(() => BillingCancellation.NextConfirmationAttempt(Now, completedAttempts: -1));
        Assert.Throws<ArgumentException>(() =>
            BillingCancellation.NextConfirmationAttempt(DateTime.SpecifyKind(Now, DateTimeKind.Unspecified), completedAttempts: 0));
    }
}
