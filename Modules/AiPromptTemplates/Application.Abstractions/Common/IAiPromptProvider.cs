namespace FoodDiary.Modules.AiPromptTemplates.Application.Abstractions.Common;

public interface IAiPromptProvider {
    Task<string> GetPromptAsync(string key, string? language, CancellationToken cancellationToken = default);
}
