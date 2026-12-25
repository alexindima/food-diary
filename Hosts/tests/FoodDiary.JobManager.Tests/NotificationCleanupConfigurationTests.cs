using FoodDiary.JobManager.Services;
using FoodDiary.Modules.Notifications.Contracts.Common;
using Microsoft.Extensions.Configuration;

namespace FoodDiary.JobManager.Tests;

[ExcludeFromCodeCoverage]
public sealed class NotificationCleanupConfigurationTests {
    [Fact]
    public void ShippedCleanupPolicy_UsesExactStoredNotificationTypes() {
        IConfigurationRoot config = new ConfigurationBuilder()
            .SetBasePath(AppContext.BaseDirectory)
            .AddJsonFile("appsettings.json")
            .Build();
        NotificationCleanupOptions? options = config.GetSection(NotificationCleanupOptions.SectionName).Get<NotificationCleanupOptions>();
        Assert.NotNull(options);
        Assert.True(NotificationCleanupOptions.HasValidConfiguration(options));
        Assert.Equal(
            [
                NotificationTypes.TestNotification, NotificationTypes.FastingCompleted, NotificationTypes.EatingWindowStarted, NotificationTypes.FastingWindowStarted,
                NotificationTypes.Hydration, NotificationTypes.MealReminder, NotificationTypes.WeightReminder,
                NotificationTypes.GoalReached, NotificationTypes.WeeklyCheckIn,
            ],
            options.TransientTypes, StringComparer.Ordinal);
    }
}
