using FoodDiary.Results;

namespace FoodDiary.Modules.WeeklyCheckIn.Application.Services.Assistant;

internal static class AssistantErrors {
    public static readonly Error Invalid = new("Assistant.Invalid", "Check the assistant request.", ErrorKind.Validation);
    public static readonly Error Denied = new("Assistant.Access", "Assistant access or consent is missing.", ErrorKind.Forbidden);
    public static readonly Error Conflict = new("Assistant.Changed", "Refresh the conversation before continuing.", ErrorKind.Conflict);
    public static readonly Error Limited = new("Assistant.Limit", "The reply allowance is exhausted.", ErrorKind.RateLimited);
    public static readonly Error ContextLimit = new("Assistant.ContextLimit", "Select fewer diary days or shorten the question.", ErrorKind.Validation);
    public static readonly Error Failed = new("Assistant.Unavailable", "An answer could not be prepared.", ErrorKind.ExternalFailure);
}
