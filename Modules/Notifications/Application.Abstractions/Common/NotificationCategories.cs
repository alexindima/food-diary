using System.Collections.Frozen;
using FoodDiary.Modules.Notifications.Contracts.Common;

namespace FoodDiary.Modules.Notifications.Application.Abstractions.Common;

public static class NotificationCategories {
    public const string Other = "other";

    private static readonly FrozenDictionary<string, string[]> Groups = new Dictionary<string, string[]>(StringComparer.Ordinal) {
        ["dietitian"] = [
            NotificationTypes.NewRecommendation, NotificationTypes.NewRecommendationComment,
            NotificationTypes.NewRecommendationCommentForDietologist, NotificationTypes.NewClientTask,
            NotificationTypes.ClientTaskChangedForDietologist, NotificationTypes.ClientTaskCancelled,
            NotificationTypes.ClientTaskDueSoon, NotificationTypes.DietologistInvitationReceived,
            NotificationTypes.DietologistInvitationAccepted, NotificationTypes.DietologistInvitationDeclined,
        ],
        ["weekly"] = [NotificationTypes.WeeklyCheckIn, NotificationTypes.WeeklyNutritionAnalysisReady, NotificationTypes.WeeklyGoalReminder],
        ["recipes"] = [NotificationTypes.NewComment],
        ["diary"] = [
            NotificationTypes.FastingCompleted, NotificationTypes.EatingWindowStarted, NotificationTypes.FastingWindowStarted,
            NotificationTypes.FastingCheckInReminder, NotificationTypes.MealReminder, NotificationTypes.WeightReminder,
            NotificationTypes.Hydration, NotificationTypes.GoalReached, NotificationTypes.MealPlan,
        ],
    }.ToFrozenDictionary(StringComparer.Ordinal);

    private static readonly FrozenDictionary<string, string> ByType = Groups
        .SelectMany(group => group.Value.Select(type => new KeyValuePair<string, string>(type, group.Key)))
        .ToFrozenDictionary(StringComparer.Ordinal);

    public static bool IsValid(string? category) => category is null or Other || Groups.ContainsKey(category);

    public static string Resolve(string type) => ByType.GetValueOrDefault(type, Other);

    // Unknown and legacy types deliberately share the fallback bucket. It uses the complement of known types.
    public static string[] Types(string category) => category is Other ? [.. ByType.Keys] : [.. Groups[category]];

    public static IEnumerable<string> All => Groups.Keys.Append(Other);
}
