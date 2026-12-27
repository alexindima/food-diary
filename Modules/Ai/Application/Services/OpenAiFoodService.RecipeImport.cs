using FoodDiary.Modules.Ai.Application.Abstractions.Common;
using FoodDiary.Modules.Ai.Application.Abstractions.RecipeImport;
using FoodDiary.Modules.Ai.Contracts.Models;
using FoodDiary.Modules.Users.Contracts.Models;
using FoodDiary.Modules.Users.Domain.Contracts.ValueObjects.Ids;
using FoodDiary.Results;

namespace FoodDiary.Modules.Ai.Application.Services;

public sealed partial class OpenAiFoodService {
    public async Task<Result<RecipeImportDraftModel>> ImportRecipeAsync(
        string? sourceUrl, string? text, UserId userId, string requestId, CancellationToken cancellationToken) {
        using CancellationTokenSource deadline = CreateOperationDeadline(cancellationToken);
        try {
            Result<UserAiProfileModel> context = await GetUserContextAsync(userId, deadline.Token);
            if (context.IsFailure) {
                return Result.Failure<RecipeImportDraftModel>(context.Error);
            }

            string? canonicalUrl = null;
            if (!string.IsNullOrWhiteSpace(sourceUrl)) {
                if (!RecipeSourceUrlPolicy.TryNormalizeForAttribution(sourceUrl, out Uri? uri)) {
                    return Result.Failure<RecipeImportDraftModel>(AiErrors.InvalidRecipeUrl());
                }
                canonicalUrl = uri.AbsoluteUri;
            }

            string sourceText = text?.Trim() ?? string.Empty;
            if (sourceText.Length == 0) {
                if (recipeSourceReader is null || string.IsNullOrWhiteSpace(sourceUrl)) {
                    return Result.Failure<RecipeImportDraftModel>(AiErrors.RecipeSourceUnavailable());
                }
                Result<RecipeSource> source = await recipeSourceReader.ReadAsync(sourceUrl, deadline.Token);
                if (source.IsFailure) {
                    return Result.Failure<RecipeImportDraftModel>(source.Error);
                }
                sourceText = source.Value.Text;
                canonicalUrl = source.Value.SourceUrl;
            }

            return await ParseRecipeSourceAsync(sourceText, canonicalUrl, userId, requestId, context.Value, deadline.Token);
        } catch (OperationCanceledException) when (!cancellationToken.IsCancellationRequested) {
            return Result.Failure<RecipeImportDraftModel>(AiErrors.OpenAiFailed("Recipe import deadline expired."));
        }
    }

    private async Task<Result<RecipeImportDraftModel>> ParseRecipeSourceAsync(
        string sourceText, string? canonicalUrl, UserId userId, string requestId, UserAiProfileModel context, CancellationToken cancellationToken) {
        const string operation = "recipe-import";
        using IDisposable metrics = ApplicationAiTelemetry.Begin(operation);
        Result<AiProviderTokenBudget> budget = await openAiFoodClient.GetRecipeImportTokenBudgetAsync(
            sourceText, context.Language, cancellationToken);
        if (budget.IsFailure) {
            return Result.Failure<RecipeImportDraftModel>(budget.Error);
        }
        Result reservation = await ReserveAsync(
            requestId, userId, operation, context, budget.Value, cancellationToken);
        if (reservation.IsFailure) {
            return Result.Failure<RecipeImportDraftModel>(reservation.Error);
        }
        Result<OpenAiFoodClientResponse<RecipeImportDraftModel>> response = await openAiFoodClient.ImportRecipeAsync(
            sourceText, context.Language, cancellationToken);
        Result<RecipeImportDraftModel> output = await ReconcileAsync(requestId, response, budget.Value);
        if (output.IsFailure) {
            return output;
        }
        if (output.Value.Ingredients.Count == 0) {
            return Result.Failure<RecipeImportDraftModel>(AiErrors.RecipeNotFound());
        }
        return Result.Success(output.Value with { SourceUrl = canonicalUrl });
    }
}
