using System.Globalization;
using FoodDiary.Modules.Recipes.Domain.Contracts.ValueObjects;
using FoodDiary.Modules.Products.Domain.Contracts.ValueObjects;
using FoodDiary.Modules.Recipes.Domain.Contracts.Enums;
using FoodDiary.Modules.Users.Access.Contracts.Common.Validation;
using FoodDiary.Modules.Recipes.Domain.Contracts.ValueObjects.Ids;
using FoodDiary.Application.Contracts.Common.Abstractions.Messaging;
using FoodDiary.Results;
using FoodDiary.Modules.Recipes.Application.Abstractions.Common;
using FoodDiary.Modules.Recipes.Application.Abstractions.Moderation;
using FoodDiary.Modules.Recipes.Contracts.Common;
using FoodDiary.Modules.Users.Access.Contracts.Common;
using FoodDiary.Modules.Recipes.Application.Common;

using FoodDiary.Modules.Recipes.Application.Models;
using FoodDiary.Modules.Recipes.Application.Services;
using FoodDiary.Modules.Recipes.Domain.Entities;
using FoodDiary.Modules.Users.Domain.Contracts.ValueObjects.Ids;

namespace FoodDiary.Modules.Recipes.Application.Commands.DuplicateRecipe;

public sealed class DuplicateRecipeCommandHandler(
    IRecipeReadRepository recipeReadRepository,
    IRecipeWriteRepository recipeWriteRepository,
    IRecipeNutritionWriter recipeNutritionWriter,
    ICurrentUserAccessService currentUserAccessService,
    IRecipeMutationTransactionRunner transactionRunner,
    IRecipeAchievementEvaluationRequest evaluations,
    IRecipePublicationQueue? publicationQueue = null)
    : ICommandHandler<DuplicateRecipeCommand, Result<RecipeModel>> {
    public Task<Result<RecipeModel>> Handle(DuplicateRecipeCommand command, CancellationToken cancellationToken) =>
        command.Operation is null
            ? transactionRunner.ExecuteAsync(token => HandleCoreAsync(command, token), cancellationToken)
            : HandleCoreAsync(command, cancellationToken);

    private async Task<Result<RecipeModel>> HandleCoreAsync(DuplicateRecipeCommand command, CancellationToken cancellationToken) {
        Result<RecipeId> recipeIdResult = RecipeRequiredIdParser.Parse(
            command.RecipeId,
            nameof(command.RecipeId),
            "Recipe id must not be empty.",
            value => new RecipeId(value));
        if (recipeIdResult.IsFailure) {
            return RecipeRequiredIdParser.ToFailure<RecipeModel, RecipeId>(recipeIdResult);
        }

        Result<UserId> userIdResult = await CurrentUserAccessResolver.ResolveAsync(
            command.UserId,
            currentUserAccessService,
            cancellationToken);
        if (userIdResult.IsFailure) {
            return UserIdParser.ToFailure<RecipeModel>(userIdResult);
        }

        UserId userId = userIdResult.Value;
        RecipeId recipeId = recipeIdResult.Value;

        Recipe? original = await recipeReadRepository.GetByIdAsync(
            recipeId,
            userId,
            includePublic: true,
            includeSteps: true,
            cancellationToken: cancellationToken);

        if (original is null) {
            return Result.Failure<RecipeModel>(RecipeErrors.NotAccessible(command.RecipeId));
        }

        Recipe duplicate = CreateDuplicate(userId, original);
        await recipeWriteRepository.AddAsync(duplicate, cancellationToken);
        await RecipeNutritionUpdater.EnsureNutritionAsync(duplicate, recipeNutritionWriter, cancellationToken);

        RecipeModel model = await RecipePublicationDraft.StageNewAsync(duplicate, publicationQueue, cancellationToken);
        await evaluations.EnqueueAsync(duplicate.UserId, cancellationToken);
        return Result.Success(model);
    }

    private static Recipe CreateDuplicate(UserId userId, Recipe original) {
        bool isOwnerDuplicate = original.UserId == userId;
        var duplicate = Recipe.Create(
            userId,
            original.Name,
            original.Servings,
            original.Description,
            isOwnerDuplicate ? original.Comment : null,
            original.Category.ToCode(),
            isOwnerDuplicate || original.ImageAssetId is null ? original.ImageUrl : null,
            imageAssetId: isOwnerDuplicate ? original.ImageAssetId : null,
            original.PrepTime,
            original.CookTime,
            original.Visibility, original.Language);

        if (isOwnerDuplicate && original.Images.Count > 0) {
            duplicate.ReplaceImages(original.Images.OrderBy(image => image.Position).ToList());
        }
        duplicate.SetLanguageConfirmation(original.LanguageConfirmed);
        AddStepsFromOriginal(duplicate, original, isOwnerDuplicate);
        if (!isOwnerDuplicate) {
            RecipeImageReferences.ClearDetachedUrls(duplicate, RecipeImageReferences.CollectManagedUrls(original));
        }
        ApplyNutritionSettings(duplicate, original);
        return duplicate;
    }

    private static void ApplyNutritionSettings(Recipe duplicate, Recipe original) {
        if (original.IsNutritionAutoCalculated) {
            duplicate.EnableAutoNutrition();
            duplicate.SetMissingIngredientCount(original.MissingIngredientCount, original.UnknownNutrients);
            duplicate.ApplyComputedNutrition(
                original.TotalCalories,
                original.TotalProteins,
                original.TotalFats,
                original.TotalCarbs,
                original.TotalFiber,
                original.TotalAlcohol);
            return;
        }

        duplicate.SetManualNutrition(
            original.ManualCalories ?? original.TotalCalories,
            original.ManualProteins ?? original.TotalProteins,
            original.ManualFats ?? original.TotalFats,
            original.ManualCarbs ?? original.TotalCarbs,
            original.ManualFiber ?? original.TotalFiber,
            original.ManualAlcohol ?? original.TotalAlcohol);
    }

    private static void AddStepsFromOriginal(Recipe target, Recipe source, bool preserveManagedAssets) {
        var orderedSteps = source.Steps
            .OrderBy(step => step.StepNumber)
            .ToList();

        foreach (RecipeStep step in orderedSteps) {
            RecipeStep newStep = target.AddStep(
                step.StepNumber,
                step.Instruction,
                step.Title,
                preserveManagedAssets || step.ImageAssetId is null ? step.ImageUrl : null,
                preserveManagedAssets ? step.ImageAssetId : null);

            if (preserveManagedAssets && step.Images.Count > 0) {
                newStep.ReplaceImages(step.Images.OrderBy(image => image.Position).ToList());
            }

            foreach (RecipeIngredient ingredient in step.Ingredients.OrderBy(item => item.Position)) {
                CopyIngredient(ingredient, newStep, target.UserId, source.UserId == target.UserId);
            }
        }
    }

    private static void CopyIngredient(RecipeIngredient ingredient, RecipeStep step, UserId viewer, bool sameOwner) {
        RecipeIngredient copy;
        if (ingredient.TextName is not null) {
            copy = step.AddTextIngredient(ingredient.TextName, ingredient.AmountText);
        } else if (ingredient.ProductId is { } productId &&
            (ingredient.ProductSnapshot is { } product ? RecipeIngredientAccess.CanRead(product, viewer) : sameOwner)) {
            copy = step.AddProductIngredient(productId, ProductUnitQuantity.FromUnits(ingredient.Amount));
        } else if (ingredient.NestedRecipeId is { } recipeId &&
            (ingredient.NestedRecipe is { } nested ? RecipeIngredientAccess.CanRead(nested, viewer) : sameOwner)) {
            copy = step.AddNestedRecipeIngredient(recipeId, RecipeServingQuantity.FromServings(ingredient.Amount));
        } else if (ingredient.PublicName is { } name) {
            // Published text is safe to copy. A text ingredient makes the automatic totals explicitly partial.
            copy = step.AddTextIngredient(name, FormatPublishedAmount(ingredient));
        } else {
            return;
        }
        copy.SetPublicDescription(ingredient.PublicName, ingredient.PublicUnit);
    }

    private static string FormatPublishedAmount(RecipeIngredient ingredient) {
        string amount = ingredient.Amount.ToString(CultureInfo.InvariantCulture);
        if (ingredient.PublicUnit is not { } unit) {
            return amount;
        }

        string text = $"{amount} {unit}";
        if (text.Length <= RecipeIngredient.AmountTextMaxLength) {
            return text;
        }

        // A valid public unit can fill the whole amount field. Retain the original on the ingredient.
        int length = amount.Length;
        while (length < RecipeIngredient.AmountTextMaxLength - 1) {
            int next = length + StringInfo.GetNextTextElementLength(text.AsSpan(length));
            if (next >= RecipeIngredient.AmountTextMaxLength) {
                break;
            }
            length = next;
        }
        return text[..length] + "…";
    }
}
