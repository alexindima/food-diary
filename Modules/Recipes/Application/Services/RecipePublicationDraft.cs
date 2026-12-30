using System.Text.Json;
using System.Collections.ObjectModel;
using FoodDiary.Domain.Primitives;
using FoodDiary.Modules.Recipes.Application.Abstractions.Moderation;
using FoodDiary.Modules.Recipes.Application.Commands.UpdateRecipe;
using FoodDiary.Modules.Recipes.Application.Common;
using FoodDiary.Modules.Recipes.Application.Mappings;
using FoodDiary.Modules.Recipes.Application.Models;
using FoodDiary.Modules.Recipes.Domain.Contracts.Enums;
using FoodDiary.Modules.Recipes.Domain.Contracts.ValueObjects.Ids;
using FoodDiary.Modules.Recipes.Domain.Entities;
using FoodDiary.Modules.Users.Domain.Contracts.ValueObjects.Ids;

namespace FoodDiary.Modules.Recipes.Application.Services;

internal sealed record RecipePublicationDraft(UpdateRecipeCommand Change, RecipeModel Preview) {
    public static RecipePublicationDraft Capture(Recipe recipe, IReadOnlyList<RecipeStepInput>? checkedSteps = null) {
        // A pending edit has no EF-loaded ingredient snapshots. Preserve the values the author
        // submitted against the catalog, even when the request's step order differs from storage.
        var inputs = checkedSteps?.Select((step, index) => (Order: step.Order > 0 ? step.Order : index + 1, Step: step))
            .ToDictionary(pair => pair.Order, pair => pair.Step);
        var change = new UpdateRecipeCommand(
            recipe.UserId.Value,
            recipe.Id.Value,
            recipe.Name,
            recipe.Description,
            ClearDescription: recipe.Description is null,
            Comment: null,
            ClearComment: false,
            recipe.Category.ToCode(),
            ClearCategory: false,
            recipe.ImageUrl,
            ClearImageUrl: recipe.ImageUrl is null,
            recipe.ImageAssetId?.Value,
            ClearImageAssetId: recipe.ImageAssetId is null,
            recipe.PrepTime,
            recipe.CookTime,
            recipe.Servings,
            nameof(Visibility.Public),
            recipe.IsNutritionAutoCalculated,
            recipe.ManualCalories,
            recipe.ManualProteins,
            recipe.ManualFats,
            recipe.ManualCarbs,
            recipe.ManualFiber,
            recipe.ManualAlcohol,
            recipe.Steps.OrderBy(step => step.StepNumber).Select(step => ToStepInput(step, inputs?[step.StepNumber], recipe.UserId)).ToArray()) {
            CookedWeightGrams = recipe.CookedWeightGrams,
            ClearCookedWeightGrams = recipe.CookedWeightGrams is null,
            ClearPrepTime = recipe.PrepTime is null,
            ClearCookTime = recipe.CookTime is null,
            Language = recipe.Language,
            LanguageConfirmed = recipe.LanguageConfirmed,
            ImageAssetIds = AssetIds(recipe.Images),
        };
        RecipeModel preview = recipe.ToModel(usageCount: 0, isOwnedByCurrentUser: true) with { Comment = null };
        return new RecipePublicationDraft(change, WithIngredientIds(preview, change.Steps!));
    }

    public static RecipePublicationDraft? Read(string? json) =>
        json is null ? null : JsonSerializer.Deserialize<RecipePublicationDraft>(json);

    public string Serialize() => JsonSerializer.Serialize(this);

    // The owner saw Preview. Reconstruct a complete private write from the same proposal before
    // validating its references. A personal comment always comes from the owner's live record.
    public UpdateRecipeCommand ApplyPrivatePatch(UpdateRecipeCommand patch) {
        bool retainCover = patch.ImageAssetIds is null && patch.ImageAssetId is null &&
            patch.ImageUrl is null && !patch.ClearImageAssetId && !patch.ClearImageUrl;
        return patch with {
            Name = patch.Name ?? Change.Name,
            Description = patch.ClearDescription ? null : patch.Description ?? Change.Description,
            ClearDescription = patch.ClearDescription || (patch.Description is null && Change.ClearDescription),
            Category = patch.ClearCategory ? null : patch.Category ?? Change.Category,
            PrepTime = patch.ClearPrepTime ? null : patch.PrepTime ?? Change.PrepTime,
            ClearPrepTime = patch.ClearPrepTime || (patch.PrepTime is null && Change.ClearPrepTime),
            CookTime = patch.ClearCookTime ? null : patch.CookTime ?? Change.CookTime,
            ClearCookTime = patch.ClearCookTime || (patch.CookTime is null && Change.ClearCookTime),
            Servings = patch.Servings ?? Change.Servings,
            CookedWeightGrams = patch.ClearCookedWeightGrams ? null : patch.CookedWeightGrams ?? Change.CookedWeightGrams,
            ClearCookedWeightGrams = patch.ClearCookedWeightGrams || (patch.CookedWeightGrams is null && Change.ClearCookedWeightGrams),
            Language = patch.Language ?? Change.Language,
            LanguageConfirmed = patch.LanguageConfirmed ?? (patch.Language is null ||
                string.Equals(patch.Language, Change.Language, StringComparison.Ordinal) ? Change.LanguageConfirmed : false),
            ImageUrl = retainCover ? Change.ImageUrl : patch.ImageUrl,
            ClearImageUrl = retainCover ? Change.ClearImageUrl : patch.ClearImageUrl,
            ImageAssetId = retainCover ? Change.ImageAssetId : patch.ImageAssetId,
            ClearImageAssetId = retainCover ? Change.ClearImageAssetId : patch.ClearImageAssetId,
            ImageAssetIds = patch.ImageAssetIds ?? Change.ImageAssetIds ?? [],
            Steps = patch.Steps ?? Change.Steps,
        };
    }

    public static async Task<RecipeModel> StageNewAsync(
        Recipe recipe,
        IRecipePublicationQueue? queue,
        CancellationToken cancellationToken) {
        if (queue?.Enabled != true || recipe.Visibility != Visibility.Public) {
            return recipe.ToModel(usageCount: 0, isOwnedByCurrentUser: true);
        }

        RecipePublicationDraft draft = Capture(recipe);
        recipe.ChangeVisibility(Visibility.Private);
        RecipePublicationState state = await queue.StageAsync(
            recipe.Id, recipe.UserId, draft.Serialize(), BuildContent(recipe), cancellationToken);
        return WithPublication(recipe.ToModel(usageCount: 0, isOwnedByCurrentUser: true), state, draft.Preview);
    }

    public bool HasSamePublicContent(RecipePublicationDraft other) =>
        HasSamePublicContent(other.Change);

    public bool HasSamePublicContent(UpdateRecipeCommand other) =>
        string.Equals(JsonSerializer.Serialize(Change), JsonSerializer.Serialize(other), StringComparison.Ordinal);

    public static Recipe ForEdit(Recipe current, RecipePublicationDraft? existing) {
        RecipeModel model = existing?.Preview ?? current.ToModel(usageCount: 0, isOwnedByCurrentUser: true);
        var recipe = Recipe.Create(
            current.UserId,
            model.Name,
            model.Servings,
            model.Description,
            current.Comment,
            model.Category,
            model.ImageUrl,
            model.ImageAssetId is { } assetId ? new(assetId) : null,
            model.PrepTime,
            model.CookTime,
            current.Visibility,
            model.Language,
            current.Id,
            model.CookedWeightGrams);
        recipe.SetLanguageConfirmation(model.LanguageConfirmed);
        if (model.Images.Count > 0) {
            recipe.ReplaceImages(model.Images.Select((image, index) =>
                new RecipeImage(new(image.ImageAssetId), image.ImageUrl, index)).ToArray());
            recipe.UpdateMedia(imageUrl: model.ImageUrl, clearImageUrl: model.ImageUrl is null,
                imageAssetId: model.ImageAssetId is { } coverId ? new(coverId) : null, clearImageAssetId: model.ImageAssetId is null);
        }
        return recipe;
    }

    // Previously a list without the draft and the full editor shared a token. Invalidate both legacy forms.
    public static string? EditRevision(string? revision, RecipePublicationState? state) =>
        state is null || revision is null ? revision : $"{revision}.draft.{state.RevisionId:N}";

    public static RecipeModel WithPublication(RecipeModel current, RecipePublicationState? state) =>
        WithPublication(current, state, Read(state?.ChangeJson)?.Preview);

    public static async Task<RecipeModel> WithOwnerPreviewAsync(
        RecipeModel current,
        RecipePublicationState? state,
        UserId owner,
        RecipePublicationPreviewReader? reader,
        CancellationToken cancellationToken) {
        if (!current.IsOwnedByCurrentUser || state is null) {
            return current;
        }
        RecipePublicationDraft? draft = Read(state.ChangeJson);
        if (draft is null || draft.Change.UserId != owner.Value || draft.Change.RecipeId != current.Id || draft.Preview.Id != current.Id) {
            return WithPublication(current, state, preview: null);
        }
        ArgumentNullException.ThrowIfNull(reader);
        RecipeModel preview = await reader.ReadAsync(draft.Preview, owner, cancellationToken);
        return WithPublication(current, state, preview);
    }

    internal static RecipeModel WithPublication(RecipeModel current, RecipePublicationState? state, RecipeModel? preview) {
        if (state is null || !current.IsOwnedByCurrentUser) {
            return current;
        }

        RecipeModel presentation = preview ?? current;
        return presentation with {
            Visibility = current.Visibility,
            Comment = current.Comment,
            CreatedAt = current.CreatedAt,
            UsageCount = current.UsageCount,
            IsFavorite = current.IsFavorite,
            FavoriteRecipeId = current.FavoriteRecipeId,
            // Any edit to a proposal reconstructs its steps, even if the client sent only a scalar.
            Revision = preview is null || current.HasHiddenIngredients() || preview.HasHiddenIngredients()
                ? null : EditRevision(current.Revision, state),
            PublicationRevisionId = state.RevisionId,
            PublicationStatus = state.Status,
            PublicationReason = state.Reason,
        };
    }

    public static async Task<IReadOnlyDictionary<RecipeId, RecipePublicationState>> GetOwnedStatesAsync(
        IEnumerable<RecipeModel> models,
        IRecipePublicationQueue? queue,
        CancellationToken cancellationToken) {
        RecipeId[] ids = [.. models.Where(model => model.IsOwnedByCurrentUser).Select(model => new RecipeId(model.Id)).Distinct()];
        return queue is null || ids.Length == 0
            ? ReadOnlyDictionary<RecipeId, RecipePublicationState>.Empty
            : await queue.GetCurrentAsync(ids, cancellationToken);
    }

    public static RecipeModel WithPublication(RecipeModel model, IReadOnlyDictionary<RecipeId, RecipePublicationState> states) =>
        WithPublication(model, states.GetValueOrDefault(new RecipeId(model.Id)), preview: null);

    public static RecipeModerationContent BuildContent(Recipe recipe) {
        var text = new List<string> { recipe.Name };
        AddText(text, recipe.Description);

        var images = new List<RecipeModerationImage>();
        AddPhotos(images, "recipe", recipe.ImageAssetId?.Value, recipe.ImageUrl, recipe.Images);
        foreach (RecipeStep step in recipe.Steps.OrderBy(step => step.StepNumber)) {
            AddText(text, step.Title);
            AddText(text, step.Instruction);
            foreach (RecipeIngredient ingredient in step.Ingredients) {
                AddText(text, ingredient.TextName);
                AddText(text, ingredient.AmountText);
                AddText(text, ingredient.PublicName);
                AddText(text, ingredient.PublicUnit);
            }
            AddPhotos(images, FormattableString.Invariant($"step/{step.StepNumber}"), step.ImageAssetId?.Value, step.ImageUrl, step.Images);
        }

        return new RecipeModerationContent(string.Join('\n', text), images, recipe.UserId.Value);
    }

    private static RecipeStepInput ToStepInput(RecipeStep step, RecipeStepInput? input, UserId ownerId) =>
        new(step.StepNumber, step.Instruction, step.Title, step.ImageUrl, step.ImageAssetId?.Value,
            step.Ingredients.Select((ingredient, index) =>
                new RecipeIngredientInput(ingredient.ProductId?.Value, ingredient.NestedRecipeId?.Value, ingredient.Amount) {
                    ExpectedRecipeRevision = input?.Ingredients[index].ExpectedRecipeRevision ?? ingredient.NestedRecipe?.GetServingRevision(ownerId),
                    ExpectedProductRevision = input?.Ingredients[index].ExpectedProductRevision ?? ingredient.ProductSnapshot?.MeasurementRevision ?? 0,
                    ExpectedProductUnit = input?.Ingredients[index].ExpectedProductUnit ?? ingredient.ProductSnapshot?.BaseUnit.ToString(),
                    PublicName = ingredient.PublicName,
                    PublicUnit = ingredient.PublicUnit,
                    TextName = ingredient.TextName,
                    AmountText = ingredient.AmountText,
                }).ToArray()) { ImageAssetIds = AssetIds(step.Images) };

    private static Guid[]? AssetIds(IReadOnlyCollection<RecipeImage> images) =>
        images.Count == 0 ? null : [.. images.OrderBy(image => image.Position).Select(image => image.ImageAssetId.Value)];

    private static RecipeModel WithIngredientIds(RecipeModel model, IReadOnlyList<RecipeStepInput> steps) =>
        model with {
            Steps = model.Steps.Select((step, stepIndex) => step with {
                Ingredients = step.Ingredients.Select((ingredient, ingredientIndex) => {
                    RecipeIngredientInput input = steps[stepIndex].Ingredients[ingredientIndex];
                    return ingredient with {
                        ProductId = input.ProductId,
                        ProductMeasurementRevision = input.ProductId is null ? null : input.ExpectedProductRevision,
                        ProductBaseUnit = input.ExpectedProductUnit,
                        NestedRecipeId = input.NestedRecipeId,
                        NestedRecipeRevision = input.ExpectedRecipeRevision,
                    };
                }).ToArray(),
            }).ToArray(),
        };

    private static void AddText(List<string> text, string? value) {
        if (!string.IsNullOrWhiteSpace(value)) {
            text.Add(value);
        }
    }

    private static void AddPhotos(
        List<RecipeModerationImage> result,
        string field,
        Guid? assetId,
        string? url,
        IReadOnlyCollection<RecipeImage> gallery) {
        if ((assetId.HasValue || !string.IsNullOrWhiteSpace(url)) && !gallery.Any(image =>
            image.ImageAssetId.Value == assetId || string.Equals(image.ImageUrl, url, StringComparison.Ordinal))) {
            result.Add(new RecipeModerationImage($"{field}/cover", assetId, url ?? string.Empty));
        }
        result.AddRange(gallery.OrderBy(image => image.Position).Select(image =>
            new RecipeModerationImage(FormattableString.Invariant($"{field}/photo/{image.Position + 1}"), image.ImageAssetId.Value, image.ImageUrl)));
    }
}
