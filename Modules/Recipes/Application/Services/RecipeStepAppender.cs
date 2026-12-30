using FoodDiary.Modules.Recipes.Domain.Contracts.ValueObjects;
using FoodDiary.Modules.Products.Domain.Contracts.ValueObjects;
using FoodDiary.Modules.Recipes.Domain.Contracts.ValueObjects.Ids;
using FoodDiary.Modules.Products.Domain.Contracts.ValueObjects.Ids;
using FoodDiary.Modules.Images.Contracts.ValueObjects.Ids;
using FoodDiary.Results;
using FoodDiary.Modules.Images.Service.Contracts.Common;
using FoodDiary.Modules.Recipes.Application.Common;
using FoodDiary.Modules.Images.Service.Contracts.Models;
using FoodDiary.Modules.Recipes.Domain.Entities;
using FoodDiary.Domain.Primitives;
using FoodDiary.Application.Contracts.Common.Abstractions.Results;
using FoodDiary.Modules.Users.Domain.Contracts.ValueObjects.Ids;

namespace FoodDiary.Modules.Recipes.Application.Services;

internal static class RecipeStepAppender {
    public static Task<Result> AddAsync(
        Recipe recipe,
        IReadOnlyList<RecipeStepInput> steps,
        UserId userId,
        IImageAssetAccessService imageAssetAccessService,
        CancellationToken cancellationToken) =>
        AppendAsync(recipe, steps, userId, imageAssetAccessService, clearExistingSteps: false, cancellationToken);

    public static Task<Result> ReplaceAsync(
        Recipe recipe,
        IReadOnlyList<RecipeStepInput> steps,
        UserId userId,
        IImageAssetAccessService imageAssetAccessService,
        CancellationToken cancellationToken) =>
        AppendAsync(recipe, steps, userId, imageAssetAccessService, clearExistingSteps: true, cancellationToken);

    private static async Task<Result> AppendAsync(
        Recipe recipe,
        IReadOnlyList<RecipeStepInput> steps,
        UserId userId,
        IImageAssetAccessService imageAssetAccessService,
        bool clearExistingSteps,
        CancellationToken cancellationToken) {
        if (clearExistingSteps) {
            recipe.ClearSteps();
        }

        var orderedSteps = steps
            .Select((step, index) => new { Step = step, Order = step.Order > 0 ? step.Order : index + 1 })
            .OrderBy(x => x.Order)
            .ToList();

        foreach (var entry in orderedSteps) {
            if (entry.Step.IsIngredientGroup()) {
                if (entry.Order != 1 || recipe.Visibility != Visibility.Private) {
                    return Result.Failure(Errors.Validation.Invalid("Steps", "An ingredient group must be first and private."));
                }

                Result groupResult = AddIngredients(recipe.AddIngredientGroup(), entry.Step.Ingredients);
                if (groupResult.IsFailure) {
                    return groupResult;
                }
                continue;
            }

            Result<ImageAssetId?> stepImageAssetIdResult = ImageAssetIdParser.ParseOptional(entry.Step.ImageAssetId, nameof(entry.Step.ImageAssetId));
            if (stepImageAssetIdResult.IsFailure) {
                return stepImageAssetIdResult;
            }

            Result<ImageAssetReadModel?> stepImageAssetResult = await imageAssetAccessService.ResolveOptionalAsync(
                stepImageAssetIdResult.Value,
                userId,
                cancellationToken);
            if (stepImageAssetResult.IsFailure) {
                return stepImageAssetResult;
            }

            RecipeStep step = recipe.AddStep(
                entry.Order,
                entry.Step.Description,
                entry.Step.Title,
                stepImageAssetResult.Value?.Url ?? entry.Step.ImageUrl,
                stepImageAssetIdResult.Value);

            Result<IReadOnlyList<RecipeImage>?> gallery = await RecipeImageAssetResolver.ResolveGalleryAsync(
                entry.Step.ImageAssetIds, userId, imageAssetAccessService, cancellationToken);
            if (gallery.IsFailure) {
                return Result.Failure(gallery.Error);
            }
            if (gallery.Value is { } images) {
                step.ReplaceImages(images);
            }

            Result ingredientsResult = AddIngredients(step, entry.Step.Ingredients);
            if (ingredientsResult.IsFailure) {
                return ingredientsResult;
            }
        }

        return Result.Success();
    }

    private static Result AddIngredients(RecipeStep step, IEnumerable<RecipeIngredientInput> ingredients) {
        foreach (RecipeIngredientInput ingredient in ingredients) {
            Result<ProductId?> productIdResult = RecipeOptionalEntityIdParser.Parse(
                ingredient.ProductId,
                nameof(ingredient.ProductId),
                "Product id",
                value => new ProductId(value));
            if (productIdResult.IsFailure) {
                return productIdResult;
            }

            Result<RecipeId?> nestedRecipeIdResult = RecipeOptionalEntityIdParser.Parse(
                ingredient.NestedRecipeId,
                nameof(ingredient.NestedRecipeId),
                "Nested recipe id",
                value => new RecipeId(value));
            if (nestedRecipeIdResult.IsFailure) {
                return nestedRecipeIdResult;
            }

            if (ingredient.TextName is not null) {
                step.AddTextIngredient(ingredient.TextName, ingredient.AmountText);
            } else if (productIdResult.Value.HasValue) {
                step.AddProductIngredient(productIdResult.Value.Value, ProductUnitQuantity.FromUnits(ingredient.Amount)).SetPublicDescription(ingredient.PublicName, ingredient.PublicUnit);
            } else if (nestedRecipeIdResult.Value.HasValue) {
                step.AddNestedRecipeIngredient(nestedRecipeIdResult.Value.Value, RecipeServingQuantity.FromServings(ingredient.Amount)).SetPublicDescription(ingredient.PublicName, ingredient.PublicUnit);
            }
        }

        return Result.Success();
    }
}
