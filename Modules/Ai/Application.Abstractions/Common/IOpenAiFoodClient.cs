using FoodDiary.Modules.Ai.Application.Abstractions.RecipeImport;
using FoodDiary.Modules.Ai.Contracts.Models;
using FoodDiary.Results;

namespace FoodDiary.Modules.Ai.Application.Abstractions.Common;

public interface IOpenAiFoodClient {
    Task<Result<OpenAiFoodClientResponse<string>>> TranscribeRecipeAudioAsync(
        RecipeAudio audio, CancellationToken cancellationToken);

    Task<Result<AiProviderTokenBudget>> GetRecipeImportTokenBudgetAsync(
        string text, string? userLanguage, CancellationToken cancellationToken);

    Task<Result<OpenAiFoodClientResponse<RecipeImportDraftModel>>> ImportRecipeAsync(
        string text, string? userLanguage, CancellationToken cancellationToken);

    Task<Result<AiProviderTokenBudget>> GetAnalyzeFoodImageTokenBudgetAsync(
        string imageUrl,
        string? userLanguage,
        string? description,
        string promptTemplate,
        CancellationToken cancellationToken, ProductImageAnalysis? product = null);

    Task<Result<OpenAiFoodClientResponse<FoodVisionModel>>> AnalyzeFoodImageAsync(
        string imageUrl,
        string? userLanguage,
        string? description,
        string promptTemplate,
        CancellationToken cancellationToken, ProductImageAnalysis? product = null);

    Task<Result<AiProviderTokenBudget>> GetParseFoodTextTokenBudgetAsync(
        string text,
        string? userLanguage,
        string promptTemplate,
        CancellationToken cancellationToken);

    Task<Result<OpenAiFoodClientResponse<FoodVisionModel>>> ParseFoodTextAsync(
        string text,
        string? userLanguage,
        string promptTemplate,
        CancellationToken cancellationToken);

    Task<Result<AiProviderTokenBudget>> GetCalculateNutritionTokenBudgetAsync(
        IReadOnlyList<FoodVisionItemModel> items,
        string promptTemplate,
        CancellationToken cancellationToken);

    Task<Result<OpenAiFoodClientResponse<FoodNutritionModel>>> CalculateNutritionAsync(
        IReadOnlyList<FoodVisionItemModel> items,
        string promptTemplate,
        CancellationToken cancellationToken);
}
