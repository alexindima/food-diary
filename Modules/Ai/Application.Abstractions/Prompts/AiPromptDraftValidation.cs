using FoodDiary.Modules.AiPromptTemplates.Contracts.Prompts;
using FoodDiary.Modules.Ai.Contracts.Models;

namespace FoodDiary.Modules.Ai.Application.Abstractions.Prompts;

public static class AiPromptDraftValidation {
    public static bool IsValid(AiPromptDraft draft, bool requireImage) =>
        AiPromptCatalog.Locales.Contains(draft.Locale, StringComparer.Ordinal) && AiPromptCatalog.IsValid(draft.Key, draft.PromptText)
        && (draft.Key is not AiPromptCatalog.WeeklyAnalysis || !requireImage)
        && draft.Text?.Length is not > 2048
        && (!string.Equals(draft.Key, "text-parse", StringComparison.Ordinal) || !string.IsNullOrWhiteSpace(draft.Text))
        && (draft.Key is not ("vision" or "product-label") || !requireImage || (draft.ImageAssetId is { } id && id != Guid.Empty))
        && (!string.Equals(draft.Key, "nutrition", StringComparison.Ordinal) || (draft.Items is { Count: > 0 and <= 50 }
            && draft.Items.All(item => item is not null && !string.IsNullOrWhiteSpace(item.NameEn)
                && item.NameEn.Length <= 256 && !string.IsNullOrWhiteSpace(item.Unit)
                && item.Unit.Length <= 32 && item.Amount > 0 && item.Confidence >= 0)));
}
