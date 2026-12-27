namespace FoodDiary.Modules.Notifications.Contracts.Common;

public static class NotificationTypes {
    public const string TestNotification = "TestNotification";
    public const string NewRecommendation = "NewRecommendation";
    public const string NewRecommendationComment = "NewRecommendationComment";
    public const string NewRecommendationCommentForDietologist = "NewRecommendationCommentForDietologist";
    public const string NewClientTask = "NewClientTask";
    public const string ClientTaskChangedForDietologist = "ClientTaskChangedForDietologist";
    public const string ClientTaskCancelled = "ClientTaskCancelled";
    public const string ClientTaskDueSoon = "ClientTaskDueSoon";
    public const string PasswordSetupSuggested = "PasswordSetupSuggested";
    public const string DietologistInvitationReceived = "DietologistInvitationReceived";
    public const string DietologistInvitationAccepted = "DietologistInvitationAccepted";
    public const string DietologistInvitationDeclined = "DietologistInvitationDeclined";
    public const string NewComment = "NewComment";
    public const string FastingCompleted = "FastingCompleted";
    public const string EatingWindowStarted = "EatingWindowStarted";
    public const string FastingWindowStarted = "FastingWindowStarted";
    public const string FastingCheckInReminder = "FastingCheckInReminder";
    public const string WeeklyNutritionAnalysisReady = "WeeklyNutritionAnalysisReady";
    public const string WeeklyCheckIn = "WeeklyCheckIn";
    public const string WeeklyGoalReminder = "WeeklyGoalReminder";
    public const string MealReminder = "MealReminder";
    public const string WeightReminder = "WeightReminder";
    public const string Hydration = "Hydration";
    public const string GoalReached = "GoalReached";
    public const string Lesson = "Lesson";
    public const string MealPlan = "MealPlan";
    public const string Achievement = "Achievement";

    public static bool IsTestType(string? type) => type is
        TestNotification or FastingCompleted or FastingCheckInReminder or EatingWindowStarted or FastingWindowStarted;

    public static string NormalizeTestType(string? type) {
        string candidate = type?.Trim() ?? string.Empty;
        return IsTestType(candidate) ? candidate : TestNotification;
    }

    public static bool IsKnown(string? type) => type is
        TestNotification or NewRecommendation or NewRecommendationComment or NewRecommendationCommentForDietologist or
        NewClientTask or ClientTaskChangedForDietologist or ClientTaskCancelled or ClientTaskDueSoon or
        PasswordSetupSuggested or DietologistInvitationReceived or DietologistInvitationAccepted or
        DietologistInvitationDeclined or NewComment or FastingCompleted or EatingWindowStarted or
        FastingWindowStarted or FastingCheckInReminder or WeeklyCheckIn or WeeklyNutritionAnalysisReady or WeeklyGoalReminder or
        MealReminder or WeightReminder or Hydration or GoalReached or Lesson or MealPlan or Achievement;
}
