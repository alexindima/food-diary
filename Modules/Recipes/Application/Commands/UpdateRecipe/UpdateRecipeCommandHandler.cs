using FoodDiary.Modules.Images.Contracts.ValueObjects.Ids;
using FoodDiary.Domain.Primitives;
using FoodDiary.Application.Contracts.Common.Abstractions.Results;
using FoodDiary.Modules.Recipes.Application.Common;
using FoodDiary.Modules.Recipes.Application.Mappings;
using FoodDiary.Application.Contracts.Common.Abstractions.Messaging;
using FoodDiary.Results;
using FoodDiary.Modules.Images.Service.Contracts.Common;
using FoodDiary.Modules.Products.Contracts.Common;
using FoodDiary.Modules.Recipes.Application.Abstractions.Common;
using FoodDiary.Modules.Recipes.Application.Abstractions.Moderation;
using FoodDiary.Modules.Recipes.Contracts.Common;
using FoodDiary.Modules.Users.Access.Contracts.Common;

using FoodDiary.Modules.Recipes.Application.Models;
using FoodDiary.Modules.Recipes.Application.Services;
using FoodDiary.Modules.Recipes.Domain.Entities;
using FoodDiary.Modules.Recipes.Domain.ValueObjects;
using FoodDiary.Modules.Users.Domain.Contracts.ValueObjects.Ids;

namespace FoodDiary.Modules.Recipes.Application.Commands.UpdateRecipe;

public sealed class UpdateRecipeCommandHandler(
    IRecipeReadRepository recipeReadRepository,
    IRecipeWriteRepository recipeWriteRepository,
    IRecipeNutritionWriter recipeNutritionWriter,
    IImageAssetCleanupService imageAssetCleanupService,
    ICurrentUserAccessService currentUserAccessService,
    IImageAssetAccessService imageAssetAccessService,
    IProductMeasurementReadService productLookupService,
    IRecipeLookupService recipeLookupService,
    IRecipeMutationTransactionRunner transactionRunner,
    IRecipePublicationQueue? publicationQueue = null,
    RecipePublicationPreviewReader? previewReader = null)
    : ICommandHandler<UpdateRecipeCommand, Result<RecipeModel>> {
    public Task<Result<RecipeModel>> Handle(UpdateRecipeCommand command, CancellationToken cancellationToken) =>
        transactionRunner.ExecuteAsync(
            token => HandleCoreAsync(command, token),
            cancellationToken);

    private async Task<Result<RecipeModel>> HandleCoreAsync(UpdateRecipeCommand command, CancellationToken cancellationToken) {
        Result<UpdateRecipeValues> valuesResult = await UpdateRecipeValuePreparer.PrepareAsync(
            command,
            recipeReadRepository,
            currentUserAccessService,
            imageAssetAccessService,
            productLookupService,
            recipeLookupService,
            publicationQueue,
            cancellationToken);
        if (valuesResult.IsFailure) {
            return Result.Failure<RecipeModel>(valuesResult.Error);
        }

        UpdateRecipeValues values = valuesResult.Value;
        command = values.Command;
        RecipePublicationState? current = values.CurrentPublication;
        if (command.ApprovedPublication is { } claim) {
            if (publicationQueue is null || !await publicationQueue.CanApplyAsync(values.RecipeId, claim, cancellationToken)) {
                return PublicationClaimExpired();
            }
            var original = RecipePublicationDraft.Capture(values.Recipe);
            bool weightOnly = RecipeWeightPatch.MatchesProposal(values.Recipe, original, command);
            if (weightOnly || original.HasSamePublicContent(command)) {
                if (weightOnly) {
                    values.Recipe.SetCookedWeight(command.CookedWeightGrams);
                }
                values.Recipe.ChangeVisibility(Visibility.Public);
                await recipeWriteRepository.UpdateAsync(values.Recipe, cancellationToken);
                if (!await publicationQueue.CompleteAsync(values.RecipeId, claim, cancellationToken)) {
                    return PublicationClaimExpired();
                }
                return Result.Success(values.Recipe.ToModel(values.UsageCount, isOwnedByCurrentUser: true));
            }
            if (values.UsageCount > 0) {
                return Result.Failure<RecipeModel>(
                    Errors.Validation.Invalid("RecipeId", "Recipe is already used and cannot be modified"));
            }
        }

        Result<IReadOnlyList<RecipeImage>?> gallery = await RecipeImageAssetResolver.ResolveGalleryAsync(command.ImageAssetIds, values.UserId, values.Images, cancellationToken);
        if (gallery.IsFailure) { return Result.Failure<RecipeModel>(gallery.Error); }

        if (command.ApprovedPublication is null && publicationQueue is not null &&
            values.Visibility != Visibility.Private && (publicationQueue.Enabled || current is not null) &&
            (values.Visibility == Visibility.Public || values.Recipe.Visibility == Visibility.Public || current is not null)) {
            return await StagePublicationAsync(command, values, gallery.Value, current, publicationQueue, cancellationToken);
        }

        if (current is null && RecipeWeightPatch.Matches(command, values.Recipe)) {
            // Serving counts, ingredients, media and stored nutrition must remain exactly as read.
            values.Recipe.SetCookedWeight(command.CookedWeightGrams);
            await recipeWriteRepository.UpdateAsync(values.Recipe, cancellationToken);
            return Result.Success(values.Recipe.ToModel(values.UsageCount, isOwnedByCurrentUser: true));
        }

        HashSet<ImageAssetId> detached = RecipeImageReferences.Collect(values.Recipe);
        Result applied = await ApplyChangesAsync(values.Recipe, command, values, gallery.Value, cancellationToken);
        if (applied.IsFailure) {
            return Result.Failure<RecipeModel>(applied.Error);
        }

        Result<Recipe> updatedResult = await SaveAndReloadAsync(values.Recipe, values.UserId, cancellationToken);
        if (updatedResult.IsFailure) {
            return Result.Failure<RecipeModel>(updatedResult.Error);
        }

        if (values.Visibility == Visibility.Private && publicationQueue is not null &&
            (publicationQueue.Enabled || current is not null)) {
            await publicationQueue.CancelAsync(values.RecipeId, cancellationToken);
        }

        Recipe updated = updatedResult.Value;
        if (command.ApprovedPublication is { } approvedClaim &&
            !await publicationQueue!.CompleteAsync(values.RecipeId, approvedClaim, cancellationToken)) {
            return PublicationClaimExpired();
        }
        detached.ExceptWith(RecipeImageReferences.Collect(updated));
        if (detached.Count > 0) {
            await transactionRunner.FlushImageReferencesAsync(cancellationToken);
            await imageAssetCleanupService.DeleteUnusedAsync(detached, cancellationToken);
        }
        return Result.Success(updated.ToModel(usageCount: 0, isOwnedByCurrentUser: true));
    }

    private async Task<Result<RecipeModel>> StagePublicationAsync(
        UpdateRecipeCommand command,
        UpdateRecipeValues values,
        IReadOnlyList<RecipeImage>? gallery,
        RecipePublicationState? current,
        IRecipePublicationQueue queue,
        CancellationToken cancellationToken) {
        var existing = RecipePublicationDraft.Read(current?.ChangeJson);
        Recipe proposed = RecipePublicationDraft.ForEdit(values.Recipe, existing);
        if (command.Steps is null) {
            // A proposed recipe starts as a fresh aggregate. Keep the exact draft the author saw.
            IReadOnlyList<RecipeStepInput> retained = (existing ?? RecipePublicationDraft.Capture(values.Recipe)).Change.Steps ?? [];
            // A partial patch did not supply steps for the request's normal access and revision checks.
            Result access = await RecipeIngredientAccessService.EnsureIngredientsAccessibleAsync(
                retained, values.RecipeId, values.UserId, productLookupService, recipeLookupService, cancellationToken);
            if (access.IsFailure) {
                return Result.Failure<RecipeModel>(access.Error);
            }
            command = command with { Steps = retained };
            IImageAssetAccessService retainedImages = await RecipeImageAssetResolver.PrepareAsync(
                imageAssetAccessService, values.UserId, cover: null, gallery: null, retained, cancellationToken);
            values = values with { Command = command, Images = retainedImages };
        }
        Result applied = await ApplyChangesAsync(proposed, command, values with { Visibility = Visibility.Public }, gallery, cancellationToken);
        if (applied.IsFailure) {
            return Result.Failure<RecipeModel>(applied.Error);
        }

        Recipe recipe = values.Recipe;
        var draft = RecipePublicationDraft.Capture(proposed, values.Steps);
        RecipePublicationDraft original = existing ?? RecipePublicationDraft.Capture(recipe);
        if (values.UsageCount > 0 && !RecipeWeightPatch.MatchesProposal(recipe, original, draft.Change)) {
            return Result.Failure<RecipeModel>(RecipeErrors.Changed());
        }
        bool unchanged = (existing is not null || recipe.Visibility == Visibility.Public) &&
            draft.HasSamePublicContent(original);

        string? previousComment = recipe.Comment;
        recipe.UpdateIdentityChanges(new RecipeIdentityChanges(
            Name: null,
            Description: FieldChanges.Unchanged<string>(),
            Comment: FieldChanges.FromOptionalText(command.Comment, command.ClearComment),
            Category: FieldChanges.Unchanged<string>()));
        if (!string.Equals(recipe.Comment, previousComment, StringComparison.Ordinal)) {
            await recipeWriteRepository.UpdateAsync(recipe, cancellationToken);
        }

        RecipePublicationState? state = current;
        if (!unchanged) {
            RecipeModerationContent content = RecipePublicationDraft.BuildContent(proposed);
            IReadOnlySet<Guid> retained = await RecipePublicationPhotos.GetRetainedAssetsAsync(
                recipe, existing, content, queue, cancellationToken);
            Result photos = await RecipePublicationPhotos.EnsurePrivateUploadsAsync(
                content, recipe.UserId, imageAssetAccessService, retained, cancellationToken);
            if (photos.IsFailure) {
                return Result.Failure<RecipeModel>(photos.Error);
            }

            string changeJson = draft.Serialize();
            state = await queue.StageAsync(recipe.Id, recipe.UserId, changeJson, content, cancellationToken);
            state = state with { ChangeJson = changeJson };
        }
        return Result.Success(await RecipePublicationDraft.WithOwnerPreviewAsync(
            recipe.ToModel(values.UsageCount, isOwnedByCurrentUser: true), state, values.UserId, previewReader, cancellationToken));
    }

    private static async Task<Result> ApplyChangesAsync(
        Recipe recipe,
        UpdateRecipeCommand command,
        UpdateRecipeValues values,
        IReadOnlyList<RecipeImage>? gallery,
        CancellationToken cancellationToken) {
        HashSet<string> managedUrls = RecipeImageReferences.CollectManagedUrls(values.Recipe);
        bool applyingCheckedSnapshot = command.ApprovedPublication is not null || values.RestoreGallery;
        if (applyingCheckedSnapshot && (gallery is not null || recipe.Images.Count > 0)) {
            recipe.ReplaceImages(gallery ?? []);
        }
        RecipeUpdateApplier.Apply(recipe, command, values);
        if (!applyingCheckedSnapshot && gallery is not null) {
            recipe.ReplaceImages(gallery);
        }

        // An ingredient-only composition must stay private until it has been replaced with instructions.
        if (values.Visibility == Visibility.Private) {
            recipe.ChangeVisibility(Visibility.Private);
        }
        Result stepsResult = command.Steps is null
            ? Result.Success()
            : await RecipeStepAppender.ReplaceAsync(
                recipe, values.Steps, values.UserId, values.Images, cancellationToken);
        if (stepsResult.IsFailure) {
            return stepsResult;
        }
        if (values.Visibility == Visibility.Public) {
            recipe.ChangeVisibility(Visibility.Public);
        }
        RecipeImageReferences.ClearDetachedUrls(recipe, managedUrls);
        return RecipeNutritionApplier.ApplyAfterStepReplacement(recipe, command.CalculateNutritionAutomatically, command.ManualCalories,
            command.ManualProteins, command.ManualFats, command.ManualCarbs, command.ManualFiber, command.ManualAlcohol);
    }

    private static Result<RecipeModel> PublicationClaimExpired() =>
        Result.Failure<RecipeModel>(RecipeErrors.InvalidData("This recipe publication is no longer current."));

    private async Task<Result<Recipe>> SaveAndReloadAsync(
        Recipe recipe,
        UserId userId,
        CancellationToken cancellationToken) {
        await recipeWriteRepository.UpdateAsync(recipe, cancellationToken);

        Recipe? updated = await recipeReadRepository.GetByIdAsync(
            recipe.Id,
            userId,
            includePublic: false,
            includeSteps: true,
            asTracking: true,
            cancellationToken: cancellationToken);

        if (updated is null) {
            return Result.Failure<Recipe>(RecipeErrors.InvalidData("Failed to load updated recipe."));
        }

        await RecipeNutritionUpdater.EnsureNutritionAsync(updated, recipeNutritionWriter, cancellationToken);
        return Result.Success(updated);
    }

}
