using FoodDiary.Modules.WeeklyCheckIn.Application.Commands.ChangeAssistantSettings;
using FoodDiary.Modules.WeeklyCheckIn.Application.Commands.ManageAssistant;
using FoodDiary.Modules.WeeklyCheckIn.Application.Commands.SendAssistantMessage;
using FoodDiary.Modules.WeeklyCheckIn.Application.Models.Assistant;
using FoodDiary.Modules.WeeklyCheckIn.Application.Queries.GetAssistant;
using FoodDiary.Modules.WeeklyCheckIn.Application.Queries.GetAssistantAvailability;
using FoodDiary.Modules.WeeklyCheckIn.Application.Services.Assistant;
using FoodDiary.Modules.WeeklyCheckIn.Presentation.Requests;
using FoodDiary.Modules.WeeklyCheckIn.Presentation.Responses;

namespace FoodDiary.Modules.WeeklyCheckIn.Presentation.Mappings;

public static class AssistantHttpMappings {
    internal const string FeatureKey = AssistantFeature.Key;

    public static GetAssistantAvailabilityQuery ToAvailabilityQuery(Guid owner) => new(owner);
    public static GetAssistantQuery ToAssistantQuery(Guid owner) => new(owner);
    public static ChangeAssistantSettingsCommand ToCommand(this AssistantSettingsHttpRequest request, Guid owner) =>
        new(owner, new AssistantSettings(request.Revision, request.Accepted, request.DiaryDays, request.IncludeGoals,
            request.MemoryEnabled, request.InitiativeMode, request.Language), request.NoticeVersion);

    public static ManageAssistantCommand ToCommand(this ManageAssistantHttpRequest request, Guid owner) =>
        new(owner, request.Revision, request.Kind, request.Id, request.Text);

    public static SendAssistantMessageCommand ToCommand(this AssistantMessageHttpRequest request, Guid owner) =>
        new(owner, request.OperationId, request.Revision, request.Text, request.OnceDiaryDays, request.ReportId);

    public static AssistantAvailabilityHttpResponse ToHttpResponse(this AssistantAvailability state) =>
        new(state.Enabled, state.ConsentAccepted);

    public static AssistantStateHttpResponse ToHttpResponse(this AssistantState state) =>
        new(state.Enabled, state.CanChat, state.Revision, new AssistantSettingsHttpRequest(state.Revision,
            state.Settings.Accepted, state.Settings.DiaryDays, state.Settings.IncludeGoals, state.Settings.MemoryEnabled,
            state.Settings.InitiativeMode, state.Settings.Language), state.Remaining, state.DailyRemaining, state.ResetsAtUtc,
            [.. state.Messages.Select(Message)], [.. state.Memories.Select(m => new AssistantMemoryHttpResponse(m.Id, m.Text))],
            state.Experiment is { } e ? new AssistantExperimentHttpResponse(e.Text, e.DueDate, e.Feedback) : null,
            state.Initiative, state.DiaryEnabled, state.MemoryEnabled, state.InitiativesEnabled, state.ActionsEnabled);

    private static AssistantMessageHttpResponse Message(AssistantMessage message) =>
        new(message.Id, message.Role, message.Text, message.CreatedAtUtc, message.DiaryDays, message.SuggestedMemory,
            message.SuggestedExperiment, message.Action is { } action
                ? new AssistantActionHttpResponse(action.Kind, action.Title, action.Description, action.Servings,
                    [.. action.Ingredients.Select(item => new AssistantIngredientHttpResponse(item.Name, item.Amount))],
                    action.Steps, [.. action.Meals.Select(meal =>
                        new AssistantPlanMealHttpResponse(meal.Day, meal.MealType, meal.Title, meal.Servings))])
                : null, message.SuggestedReply);
}
