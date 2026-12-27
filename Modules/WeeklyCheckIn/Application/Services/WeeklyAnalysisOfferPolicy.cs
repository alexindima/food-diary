using FoodDiary.Modules.Users.Contracts.Common;
using FoodDiary.Modules.Users.Domain.Contracts.ValueObjects.Ids;

namespace FoodDiary.Modules.WeeklyCheckIn.Application.Services;

internal sealed class WeeklyAnalysisOfferPolicy(WeeklyAnalysisOptions options, TimeProvider clock) : IWeeklyAnalysisOfferPolicy {
    public bool NotificationsEnabled => options.NotificationEnabled;

    public bool IsAvailable(UserId owner) =>
        options.SchedulerEnabled && options.ProcessingEnabled && options.Includes(owner.Value, clock.GetUtcNow().UtcDateTime);
}
