using FoodDiary.Domain.Primitives;
using FoodDiary.Modules.Products.Domain.Contracts.Enums;
using FoodDiary.Modules.Products.Domain.Contracts.ValueObjects;
using FoodDiary.Modules.Products.Domain.Contracts.ValueObjects.Ids;
using FoodDiary.Modules.Recipes.Application.Abstractions.Common;
using FoodDiary.Modules.Recipes.Application.Abstractions.Moderation;
using FoodDiary.Modules.Recipes.Application.Commands.UpdateRecipe;
using FoodDiary.Modules.Recipes.Application.Mappings;
using FoodDiary.Modules.Recipes.Application.Models;
using FoodDiary.Modules.Recipes.Application.Services;
using FoodDiary.Modules.Recipes.Contracts.Common;
using FoodDiary.Modules.Recipes.Contracts.Models;
using FoodDiary.Modules.Recipes.Domain.Contracts.ValueObjects;
using FoodDiary.Modules.Recipes.Domain.Entities;
using FoodDiary.Modules.Users.Domain.Contracts.ValueObjects.Ids;
using FoodDiary.Modules.Users.Domain.Entities;
using FoodDiary.Results;

namespace FoodDiary.Modules.Recipes.Application.Tests;

public partial class UpdateRecipeCommandHandlerTests {
    [Theory]
    [InlineData(false)]
    [InlineData(true)]
    public async Task HiddenOriginal_RejectsReplacementClearAndPublicationBeforeMutation(bool nested) {
        var author = User.Create("hidden@example.test", "hash");
        var recipe = Recipe.Create(author.Id, "Original", 2, visibility: Visibility.Private);
        RecipeStep step = recipe.AddStep(1, "Mix");
        RecipeIngredient hidden = AddPrivateReference(step, UserId.New(), nested);
        step.AddTextIngredient("Salt", "1 pinch");
        RecipeModel model = recipe.ToModel(0, isOwnedByCurrentUser: true);
        string limited = Assert.IsType<string>(model.Revision);
        Assert.EndsWith(".partial", limited, StringComparison.Ordinal);
        // The graph fixture keeps raw IDs. Mirror the SQL projection's redaction and authored text.
        RecipeOverviewReadItem row = TestRecipeOverview.From(recipe, author.Id);
        RecipeOverviewStepReadItem projectedStep = Assert.Single(row.Steps);
        RecipeOverviewReadItem redacted = row with {
            Language = model.Language,
            LanguageConfirmed = model.LanguageConfirmed,
            Steps = [projectedStep with {
                Ingredients = [
                    projectedStep.Ingredients[0] with {
                        ProductId = null, NestedRecipeId = null, ProductIsAccessible = nested, NestedRecipeIsAccessible = !nested,
                        PublicName = "Public label",
                    },
                    projectedStep.Ingredients[1] with { TextName = "Salt", AmountText = "1 pinch" },
                ],
            }],
        };
        Assert.Equal(limited, redacted.ToModel().Revision);
        IRecipeRepository repository = CreateRecipeRepository(recipe.Id, author.Id, recipe);
        IRecipePublicationQueue queue = Substitute.For<IRecipePublicationQueue>();
        queue.Enabled.Returns(returnThis: true);
        var cleanup = new RecordingImageAssetCleanupService();
        UpdateRecipeCommandHandler handler = UpdateRecipeHandler(repository, cleanup, CreateUserRepository(author),
            AllowImageAssetAccessService.Instance, new AllowAllProductLookupService(), new AllowAllRecipeLookupService(), queue);
        UpdateRecipeCommand replacement = UpdateCommand(author.Id.Value, recipe.Id.Value, recipe, visibility: nameof(Visibility.Private),
            steps: [CreateStep(1, "Replacement") with { Ingredients = [] }]);
        UpdateRecipeCommand scalar = replacement with {
            Name = null,
            Visibility = null,
            PrepTime = null,
            CookTime = null,
            Servings = null,
            Steps = null,
            CookedWeightGrams = 400,
        };
        var claim = new RecipePublicationClaim(Guid.NewGuid(), Guid.NewGuid());
        CancellationToken token = CancellationToken.None;
        foreach (UpdateRecipeCommand change in new[] {
            replacement,
            replacement with { Steps = [] },
            scalar with { ExpectedRevision = limited[..^".partial".Length] },
            scalar with { Visibility = nameof(Visibility.Public) },
            replacement with { Visibility = nameof(Visibility.Public), ApprovedPublication = claim },
        }) {
            Result<RecipeModel> blocked = await handler.Handle(change, token);
            ResultAssert.Failure(blocked);
            Assert.Equal(RecipeErrors.Changed().Code, blocked.Error.Code);
        }

        var proposal = Recipe.Create(author.Id, "Proposal", 2, importId: recipe.Id);
        proposal.AddStep(1, "No references");
        var state = new RecipePublicationState(claim.RevisionId, "Pending", Reason: null,
            RecipePublicationDraft.Capture(proposal).Serialize());
        queue.GetCurrentAsync(recipe.Id, token).Returns(state);
        Assert.Null(RecipePublicationDraft.WithPublication(model, state).Revision);
        Result<RecipeModel> forged = await handler.Handle(scalar with {
            ExpectedRevision = RecipePublicationDraft.EditRevision(limited, state)!,
        }, token);
        ResultAssert.Failure(forged);
        Assert.Multiple(
            () => Assert.Equal(RecipeErrors.Changed().Code, forged.Error.Code),
            () => Assert.Null(recipe.CookedWeightGrams),
            () => Assert.Empty(cleanup.RequestedAssetIds));
        await repository.DidNotReceive().UpdateAsync(Arg.Any<Recipe>(), token);
        await queue.DidNotReceive().StageAsync(recipe.Id, author.Id, Arg.Any<string>(), Arg.Any<RecipeModerationContent>(), token);
        await queue.DidNotReceive().CancelAsync(recipe.Id, token);
        await queue.DidNotReceive().CompleteAsync(recipe.Id, claim, token);

        queue.GetCurrentAsync(recipe.Id, token).Returns(Task.FromResult<RecipePublicationState?>(null));
        RecipeModel saved = ResultAssert.Success(await handler.Handle(scalar, token));
        Assert.Multiple(
            () => Assert.Equal(400, saved.CookedWeightGrams),
            () => Assert.Same(step, Assert.Single(recipe.Steps)),
            () => Assert.Contains(hidden, step.Ingredients),
            () => Assert.Equal(2, step.Ingredients.Count),
            () => Assert.True(saved.HasHiddenIngredients()));
    }

    [Theory]
    [InlineData(false)]
    [InlineData(true)]
    public async Task PrivateOwnedReferenceAndText_AllowFullReplacement(bool nested) {
        var author = User.Create("owner@example.test", "hash");
        var recipe = Recipe.Create(author.Id, "Original", 2, visibility: Visibility.Private);
        RecipeStep step = recipe.AddStep(1, "Mix");
        AddPrivateReference(step, author.Id, nested);
        step.AddTextIngredient("Salt", "1 pinch");
        RecipeModel model = recipe.ToModel(0, isOwnedByCurrentUser: true);
        Assert.False(model.HasHiddenIngredients());
        UpdateRecipeCommandHandler handler = UpdateRecipeHandler(CreateRecipeRepository(recipe.Id, author.Id, recipe),
            new NoopImageAssetCleanupService(), CreateUserRepository(author), AllowImageAssetAccessService.Instance,
            new AllowAllProductLookupService(), new AllowAllRecipeLookupService());
        UpdateRecipeCommand replacement = UpdateCommand(author.Id.Value, recipe.Id.Value, recipe, visibility: nameof(Visibility.Private),
            steps: [CreateStep(1, "Replacement") with { Ingredients = [] }]);

        RecipeModel saved = ResultAssert.Success(await handler.Handle(replacement, CancellationToken.None));
        Assert.Equal("Replacement", Assert.Single(saved.Steps).Instruction);
    }

    private static RecipeIngredient AddPrivateReference(RecipeStep step, UserId owner, bool nested) {
        if (nested) {
            var child = Recipe.Create(owner, "Sauce", 2, visibility: Visibility.Private);
            RecipeIngredient linked = step.AddNestedRecipeIngredient(child.Id, RecipeServingQuantity.FromServings(1));
            typeof(RecipeIngredient).GetProperty(nameof(RecipeIngredient.NestedRecipe))!.SetValue(linked, child);
            return linked;
        }
        var product = ProductId.New();
        RecipeIngredient ingredient = step.AddProductIngredient(product, ProductUnitQuantity.FromUnits(40));
        ingredient.SetProductSnapshot(new RecipeIngredientProductSnapshot(
            product, "Rice", MeasurementUnit.G, 100, 200, 4, 3, 40, 1, 0, Visibility.Private) { OwnerUserId = owner.Value });
        return ingredient;
    }
}
