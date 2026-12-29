using System.Security.Cryptography;
using System.Text;
using FoodDiary.Mediator;
using FoodDiary.Modules.Ai.Application.Abstractions.Common;
using FoodDiary.Modules.Ai.Application.Abstractions.Prompts;
using FoodDiary.Modules.Ai.Contracts.WeeklyAnalysis;
using FoodDiary.Modules.AiPromptTemplates.Contracts.Models;
using FoodDiary.Modules.AiPromptTemplates.Contracts.Prompts;
using FoodDiary.Modules.AiPromptTemplates.Contracts.Queries.GetAiPromptRevisions;
using FoodDiary.Modules.AiPromptTemplates.Contracts.Queries.ResolveAiPrompt;

namespace FoodDiary.Modules.Ai.Application.Services.WeeklyAnalysis;

public sealed class WeeklyPromptResolver(ISender sender, IWeeklyAnalysisClient client) {
    public async Task<WeeklyReportVersion> CurrentAsync(CancellationToken cancellationToken) =>
        Version(await ActiveAsync(cancellationToken));

    internal async Task<string?> ResolveAsync(WeeklyReportVersion pinned, CancellationToken token) {
        if (!string.Equals(pinned.Model, client.WeeklyModel, StringComparison.Ordinal) ||
            pinned.Schema is not (WeeklyReportFormat.Version or WeeklyReportVersion.PreviousSchema)) {
            return null;
        }
        if (pinned.Schema is WeeklyReportFormat.Version && Version(AiPromptCatalog.WeeklyPrompt) == pinned) {
            return AiPromptCatalog.WeeklyPrompt;
        }
        if (pinned.Schema is WeeklyReportVersion.PreviousSchema) {
            if (Version(AiPromptCatalog.PatternWeeklyPrompt, pinned.Schema) == pinned) {
                return AiPromptCatalog.PatternWeeklyPrompt;
            }
            if (Version(AiPromptCatalog.PreviousWeeklyPrompt, pinned.Schema) == pinned) {
                return AiPromptCatalog.PreviousWeeklyPrompt;
            }
        }
        string active = await ActiveAsync(token);
        if (Version(active, pinned.Schema) == pinned) {
            return active;
        }

        IReadOnlyList<AiPromptRevisionReadModel> history = await sender.Send(
            new GetAiPromptRevisionsQuery(AiPromptCatalog.WeeklyAnalysis, "en"), token);
        return history.FirstOrDefault(r => r.IsActive && Version(r.PromptText, pinned.Schema) == pinned)?.PromptText;
    }

    private Task<string> ActiveAsync(CancellationToken token) =>
        sender.Send(new ResolveAiPromptQuery(AiPromptCatalog.WeeklyAnalysis, "en"), token);

    private WeeklyReportVersion Version(string prompt, string schema = WeeklyReportFormat.Version) =>
        new(Convert.ToHexStringLower(SHA256.HashData(Encoding.UTF8.GetBytes(prompt.ReplaceLineEndings("\n")))),
            schema, client.WeeklyModel);
}
