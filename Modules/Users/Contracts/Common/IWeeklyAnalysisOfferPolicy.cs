using FoodDiary.Modules.Users.Domain.Contracts.ValueObjects.Ids;

namespace FoodDiary.Modules.Users.Contracts.Common;

// Availability of the invitation only. Reservation still checks coverage and all consents.
public interface IWeeklyAnalysisOfferPolicy {
    bool IsAvailable(UserId owner);
    bool NotificationsEnabled { get; }
}
