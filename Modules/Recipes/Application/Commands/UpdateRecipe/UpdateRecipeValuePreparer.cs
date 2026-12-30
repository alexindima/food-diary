using FoodDiary.Modules.Users.Access.Contracts.Common.Validation;
using FoodDiary.Modules.Recipes.Domain.Contracts.ValueObjects.Ids;
using FoodDiary.Domain.Primitives;
using FoodDiary.Application.Contracts.Common.Validation;
using FoodDiary.Application.Contracts.Common.Abstractions.Results;
using FoodDiary.Results;
using FoodDiary.Modules.Images.Service.Contracts.Common;
using FoodDiary.Modules.Products.Contracts.Common;
using FoodDiary.Modules.Recipes.Application.Abstractions.Common;
using FoodDiary.Modules.Recipes.Contracts.Common;
using FoodDiary.Modules.Users.Access.Contracts.Common;
using FoodDiary.Modules.Recipes.Application.Abstractions.Moderation;
using FoodDiary.Modules.Recipes.Application.Common;
using FoodDiary.Modules.Recipes.Application.Mappings;
using FoodDiary.Modules.Recipes.Application.Models;
using FoodDiary.Modules.Recipes.Application.Services;
using FoodDiary.Modules.Recipes.Domain.Entities;
using FoodDiary.Modules.Users.Domain.Contracts.ValueObjects.Ids;

namespace FoodDiary.Modules.Recipes.Application.Commands.UpdateRecipe;

internal static class UpdateRecipeValuePreparer {
    public static async Task<Result<UpdateRecipeValues>> PrepareAsync(
        UpdateRecipeCommand command,
        IRecipeReadRepository recipeRepository,
        ICurrentUserAccessService currentUserAccessService,
        IImageAssetAccessService imageAssetAccessService,
        IProductMeasurementReadService productLookupService,
        IRecipeLookupService recipeLookupService,
        IRecipePublicationQueue? publicationQueue,
        CancellationToken cancellationToken) {
        Result<RecipeId> recipeIdResult = ParseRecipeId(command);
        if (recipeIdResult.IsFailure) {
            return RecipeRequiredIdParser.ToFailure<UpdateRecipeValues, RecipeId>(recipeIdResult);
        }

        Result<UserId> userIdResult = await CurrentUserAccessResolver.ResolveAsync(
            command.UserId,
            currentUserAccessService,
            cancellationToken);
        if (userIdResult.IsFailure) {
            return UserIdParser.ToFailure<UpdateRecipeValues>(userIdResult);
        }

        UserId userId = userIdResult.Value;
        RecipeId recipeId = recipeIdResult.Value;
        Recipe? recipe = await recipeRepository.GetByIdForUpdateAsync(
            recipeId, userId, includePublic: false, includeSteps: true, cancellationToken: cancellationToken);
        if (recipe is null) {
            return Result.Failure<UpdateRecipeValues>(RecipeErrors.NotAccessible(command.RecipeId));
        }

        int usageCount = await recipeRepository.GetUsageCountAsync(recipeId, userId, includePublic: false, cancellationToken);
        if (usageCount > 0 && command.ApprovedPublication is null && !RecipeWeightPatch.Matches(command, recipe)) {
            return Result.Failure<UpdateRecipeValues>(
                Errors.Validation.Invalid("RecipeId", "Recipe is already used and cannot be modified"));
        }

        Result<Visibility?> visibilityResult = ParseVisibility(command);
        if (visibilityResult.IsFailure) {
            return Result.Failure<UpdateRecipeValues>(visibilityResult.Error);
        }

        RecipePublicationState? current = command.ApprovedPublication is null && publicationQueue is not null
            ? await publicationQueue.GetCurrentAsync(recipeId, cancellationToken) : null;
        if (usageCount > 0 && current is not null) {
            // A partial edit would also resubmit the existing proposal, including unrelated changes.
            return Result.Failure<UpdateRecipeValues>(RecipeErrors.Changed());
        }
        RecipeModel original = recipe.ToModel(usageCount, isOwnedByCurrentUser: true);
        // Check the locked, fully loaded original. A caller can omit hidden rows in a replacement,
        // and moderation can reconstruct all steps even from a request that omitted the collection.
        if (original.HasHiddenIngredients() &&
            (command.Steps is not null || command.ApprovedPublication is not null || current is not null ||
             visibilityResult.Value == Visibility.Public ||
             (recipe.Visibility == Visibility.Public && visibilityResult.Value != Visibility.Private && publicationQueue?.Enabled == true))) {
            return Result.Failure<UpdateRecipeValues>(RecipeErrors.Changed());
        }
        RecipePublicationDraft? draft = null;
        bool restoreGallery = false;
        if (command.ApprovedPublication is null) {
            string? revision = RecipePublicationDraft.EditRevision(original.Revision, current);
            if (revision is null || !string.Equals(command.ExpectedRevision, revision, StringComparison.Ordinal)) {
                return Result.Failure<UpdateRecipeValues>(RecipeErrors.Changed());
            }
            draft = RecipePublicationDraft.Read(current?.ChangeJson);
            if (current is not null && (draft is null || draft.Change.UserId != userId.Value ||
                draft.Change.RecipeId != recipeId.Value || draft.Preview.Id != recipeId.Value ||
                !await RecipeIngredientAccessService.CanReadOriginalAsync(
                    draft.Change.Steps ?? [], userId, productLookupService, recipeLookupService, cancellationToken))) {
                return Result.Failure<UpdateRecipeValues>(RecipeErrors.Changed());
            }
            if (visibilityResult.Value == Visibility.Private && draft is not null) {
                restoreGallery = command.ImageAssetIds is null;
                command = draft.ApplyPrivatePatch(command);
            }
        }

        if (visibilityResult.Value != Visibility.Private &&
            (visibilityResult.Value == Visibility.Public || recipe.Visibility == Visibility.Public || current is not null)) {
            IReadOnlyList<RecipeStepInput>? steps = command.Steps ?? draft?.Change.Steps;
            if (steps?.Any(step => step.IsIngredientGroup()) ?? recipe.Steps.Any(step => step.Instruction.Length == 0)) {
                return Result.Failure<UpdateRecipeValues>(
                    Errors.Validation.Invalid("Steps", "A public recipe requires cooking instructions."));
            }
        }

        Result ingredientAccessResult = await RecipeIngredientAccessService.EnsureIngredientsAccessibleAsync(
            command.Steps ?? [],
            recipeId,
            userId,
            productLookupService,
            recipeLookupService,
            cancellationToken);
        if (ingredientAccessResult.IsFailure) {
            return Result.Failure<UpdateRecipeValues>(ingredientAccessResult.Error);
        }

        IImageAssetAccessService images = await RecipeImageAssetResolver.PrepareAsync(
            imageAssetAccessService, userId, command.ImageAssetId, command.ImageAssetIds, command.Steps, cancellationToken);
        Result<ImageAssetResolution> imageAssetResult = await ImageAssetResolver.ResolveOptionalAsync(
            command.ImageAssetId,
            nameof(command.ImageAssetId),
            userId,
            images,
            cancellationToken);
        if (imageAssetResult.IsFailure) {
            return Result.Failure<UpdateRecipeValues>(imageAssetResult.Error);
        }

        return Result.Success(new UpdateRecipeValues(
            userId,
            recipeId,
            recipe,
            visibilityResult.Value,
            images,
            imageAssetResult.Value.ImageAssetId,
            imageAssetResult.Value.ImageAsset,
            command,
            current,
            restoreGallery,
            usageCount));
    }

    private static Result<RecipeId> ParseRecipeId(UpdateRecipeCommand command) =>
        RecipeRequiredIdParser.Parse(
            command.RecipeId,
            nameof(command.RecipeId),
            "Recipe id must not be empty.",
            value => new RecipeId(value));

    private static Result<Visibility?> ParseVisibility(UpdateRecipeCommand command) {
        if (string.IsNullOrWhiteSpace(command.Visibility)) {
            return Result.Success<Visibility?>(value: null);
        }

        return SharedEnumValueParser.ParseOptional<Visibility>(
            command.Visibility,
            nameof(command.Visibility),
            "Unknown visibility value.");
    }
}
