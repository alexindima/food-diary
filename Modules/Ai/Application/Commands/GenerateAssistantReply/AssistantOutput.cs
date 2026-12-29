using System.Text.Json;
using System.Text.Json.Serialization;
using System.Text.RegularExpressions;
using FoodDiary.Modules.Ai.Contracts.Assistant;
using Format = FoodDiary.Modules.Ai.Application.Abstractions.Prompts.AssistantReplyFormat;

namespace FoodDiary.Modules.Ai.Application.Commands.GenerateAssistantReply;

internal static partial class AssistantOutput {
    private static readonly JsonSerializerOptions Options = new() {
        PropertyNamingPolicy = JsonNamingPolicy.CamelCase,
        AllowDuplicateProperties = false,
        RespectNullableAnnotations = true,
        RespectRequiredConstructorParameters = true,
        UnmappedMemberHandling = JsonUnmappedMemberHandling.Disallow,
        MaxDepth = 8,
    };

    // The provider cannot supply cost, failure, prompt version, database IDs or committed side effects.
    private sealed record Wire(bool AskExperience, string Text, string? FollowUp, bool OffTopic, string? SuggestedMemory,
        string? SuggestedExperiment, AssistantAction? Action, JsonElement SuggestedReply = default);

    public static AssistantReply Parse(string? json, string language) {
        if (string.IsNullOrWhiteSpace(json) || json.Length > 16_384) {
            return new AssistantReply("invalid_response");
        }
        try {
            Wire? result = JsonSerializer.Deserialize<Wire>(json, Options);
            if (result is null || !AssistantSafety.Safe(result.Text, Format.MaxText) || result.Text.Any(char.IsDigit) ||
                !Suggestion(result.SuggestedMemory, Format.MaxMemory) || !Suggestion(result.SuggestedExperiment, Format.MaxExperiment) ||
                (result.Action is { } action && !Valid(action))) {
                return new AssistantReply("invalid_response");
            }
            if (result.OffTopic) {
                return new AssistantReply(Failure: null, language is "ru"
                    ? "Я могу помочь с питанием, рецептами и работой с Food Diary."
                    : "I can help with nutrition, recipes and using Food Diary.", OffTopic: true);
            }
            // One visible reply, one history item and one allowance charge. Never auto-send the question.
            string text = result.Text.Trim();
            if (result.AskExperience && (result.FollowUp is null || text.Contains('?', StringComparison.Ordinal))) {
                return new AssistantReply("invalid_response");
            }
            if (result.FollowUp is { } followUp) {
                string question = followUp.Trim();
                if (!AssistantSafety.Safe(followUp, Format.MaxFollowUp) || followUp.Any(char.IsDigit) ||
                    question.Length < 2 || question[^1] != '?' || question.AsSpan(0, question.Length - 1).ContainsAny('?', '\n', '\r') ||
                    text.Length + 2 + question.Length > Format.MaxText) {
                    return new AssistantReply("invalid_response");
                }
                if (!text.Contains('?', StringComparison.Ordinal)) {
                    text += "\n\n" + question;
                }
            }
            string? hint = ComposerHint(result.SuggestedReply, result.AskExperience, text);
            // A clarification never offers to save a premature idea, even if the provider filled in a draft.
            return result.AskExperience
                ? new AssistantReply(Failure: null, text, SuggestedReply: hint)
                : new AssistantReply(Failure: null, text, result.SuggestedMemory, result.SuggestedExperiment, result.Action, SuggestedReply: hint);
        } catch (JsonException) {
            return new AssistantReply("invalid_response");
        }
    }

    private static bool Suggestion(string? value, int max) => value is null ||
        (AssistantSafety.Safe(value, max) && AssistantSafety.Check(value) is null && !value.Any(char.IsDigit));

    // A malformed optional placeholder should never cost the user an otherwise valid answer.
    private static string? ComposerHint(JsonElement field, bool askExperience, string text) {
        if (field.ValueKind != JsonValueKind.String) {
            return null;
        }
        string? value;
        try {
            value = field.GetString();
        } catch (InvalidOperationException) {
            return null; // Invalid Unicode in the optional field.
        }
        if (value is null || !Suggestion(value, Format.MaxSuggestedReply)) {
            return null;
        }
        string hint = value.Trim(' ');
        if (text.Contains(hint, StringComparison.OrdinalIgnoreCase)) {
            return null;
        }
        return (askExperience ? NeutralStarter() : NextQuestion()).IsMatch(hint) ? hint : null;
    }

    // Only unfinished, open-ended stems can speak for the user at the experience step.
    [GeneratedRegex(@"\A(?:(?:После(?: [\p{L}-]+){1,4} |Обычно )?(?:я(?: заметила?,? что)?|мне|у меня)|(?:After(?: [\p{L}-]+){1,4} |Usually )?I(?: noticed| felt)?)(?:…|\.{3})\z",
        RegexOptions.IgnoreCase | RegexOptions.CultureInvariant | RegexOptions.NonBacktracking, 200)]
    private static partial Regex NeutralStarter();

    [GeneratedRegex(@"\A\p{L}[\p{L}\p{M} '’«»,–—-]+\?\z", RegexOptions.CultureInvariant | RegexOptions.NonBacktracking, 200)]
    private static partial Regex NextQuestion();

    private static bool Valid(AssistantAction action) {
        if (!AssistantSafety.Safe(action.Title, Format.MaxTitle) || !AssistantSafety.Safe(action.Description, Format.MaxDetail) ||
            action.Servings is < 1 or > Format.MaxServings || action.Ingredients.Count > Format.MaxIngredients ||
            action.Meals.Count > Format.MaxMeals || action.Steps.Count > Format.MaxSteps ||
            action.Ingredients.Any(i => i is null || !AssistantSafety.Safe(i.Name, Format.MaxTitle) ||
                !AssistantSafety.Safe(i.Amount, Format.MaxAmount)) || action.Steps.Any(s => !AssistantSafety.Safe(s, Format.MaxDetail))) {
            return false;
        }
        return action.Kind switch {
            "plan" => action.Ingredients.Count == 0 && action.Steps.Count == 0 && ValidPlan(action.Meals),
            "recipe" => action.Meals.Count == 0 && action.Ingredients.Count > 0 && action.Steps.Count > 0,
            "shopping" or "meal" => action.Meals.Count == 0 && action.Ingredients.Count > 0 && action.Steps.Count == 0,
            _ => false,
        };
    }

    private static bool ValidPlan(IReadOnlyList<AssistantPlanMeal> meals) =>
        meals.Count > 0 && meals.All(m => m is {
            Day: >= 1 and <= 7, Servings: >= 1 and <= Format.MaxServings,
            MealType: "Breakfast" or "Lunch" or "Dinner" or "Snack",
        } && AssistantSafety.Safe(m.Title, Format.MaxTitle)) &&
        meals.DistinctBy(m => (m.Day, m.MealType)).Count() == meals.Count;
}
