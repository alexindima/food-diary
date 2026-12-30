using FoodDiary.Domain.Primitives;
using FoodDiary.Modules.Products.Contracts.Common;
using FoodDiary.Modules.Products.Contracts.Models;
using FoodDiary.Modules.Products.Domain.Contracts.ValueObjects.Ids;
using FoodDiary.Modules.Recipes.Application.Abstractions.Common;
using FoodDiary.Modules.Recipes.Application.Abstractions.Moderation;
using FoodDiary.Modules.Recipes.Application.Commands.UpdateRecipe;
using FoodDiary.Modules.Recipes.Application.Common;
using FoodDiary.Modules.Recipes.Application.Mappings;
using FoodDiary.Modules.Recipes.Application.Models;
using FoodDiary.Modules.Recipes.Domain.Contracts.ValueObjects.Ids;
using FoodDiary.Modules.Recipes.Application.Services;
using FoodDiary.Modules.Recipes.Domain.Entities;
using FoodDiary.Modules.Users.Domain.Entities;
using FoodDiary.Results;

namespace FoodDiary.Modules.Recipes.Application.Tests;

public partial class UpdateRecipeCommandHandlerTests {
    [Theory]
    [InlineData(null, false, 500d)]
    [InlineData(350d, false, 350d)]
    [InlineData(null, true, null)]
    public async Task EditPendingPublication_UsesDraftStepsAndUpdatesCookedWeight(double? grams, bool clear, double? expected) {
        var author = User.Create("draft-weight@example.test", "hash");
        var recipe = Recipe.Create(author.Id, "Original", 2, visibility: Visibility.Private, cookedWeightGrams: 400);
        recipe.AddIngredientGroup().AddTextIngredient("Rice", "1 cup");
        var draft = Recipe.Create(author.Id, "Draft", 2, importId: recipe.Id, cookedWeightGrams: 500);
        draft.AddStep(1, "Boil").AddTextIngredient("Rice", "1 cup");
        var state = new RecipePublicationState(Guid.NewGuid(), "Pending", Reason: null, RecipePublicationDraft.Capture(draft).Serialize());
        IRecipePublicationQueue queue = Substitute.For<IRecipePublicationQueue>();
        queue.GetCurrentAsync(recipe.Id, CancellationToken.None).Returns(state);
        queue.StageAsync(recipe.Id, author.Id, Arg.Any<string>(), Arg.Any<RecipeModerationContent>(), CancellationToken.None)
            .Returns(call => new RecipePublicationState(Guid.NewGuid(), "Pending", Reason: null, call.Arg<string>()));
        UpdateRecipeCommandHandler handler = UpdateRecipeHandler(CreateRecipeRepository(recipe.Id, author.Id, recipe),
            new NoopImageAssetCleanupService(), CreateUserRepository(author), AllowImageAssetAccessService.Instance,
            new AllowAllProductLookupService(), new AllowAllRecipeLookupService(), queue);
        UpdateRecipeCommand patch = UpdateCommand(author.Id.Value, recipe.Id.Value, recipe) with {
            ExpectedRevision = RecipePublicationDraft.WithPublication(recipe.ToModel(0, isOwnedByCurrentUser: true), state).Revision!,
            Steps = null,
            CookedWeightGrams = grams,
            ClearCookedWeightGrams = clear,
        };

        RecipeModel preview = ResultAssert.Success(await handler.Handle(patch, CancellationToken.None));
        RecipeStepModel step = Assert.Single(preview.Steps);
        Assert.Multiple(
            () => Assert.Equal("Boil", step.Instruction),
            () => Assert.Equal(expected, preview.CookedWeightGrams),
            () => Assert.Equal(400, recipe.CookedWeightGrams),
            () => Assert.Equal(Visibility.Private, recipe.Visibility));
    }

    [Fact]
    public async Task PrivatePatch_ExplicitReplacementsTakePrecedenceOverDraftDefaults() {
        var author = User.Create("withdraw-draft@example.test", "hash");
        var recipe = Recipe.Create(author.Id, "Public", 1, description: "Published description",
            prepTime: 3, visibility: Visibility.Public);
        recipe.AddStep(1, "Published step");
        var draft = Recipe.Create(author.Id, "Draft", 3, description: "Draft description",
            prepTime: 5, language: "ru", importId: recipe.Id);
        draft.SetLanguageConfirmation(confirmed: true);
        draft.AddStep(1, "Draft step");
        var state = new RecipePublicationState(Guid.NewGuid(), "Pending", Reason: null, RecipePublicationDraft.Capture(draft).Serialize());
        IRecipePublicationQueue queue = Substitute.For<IRecipePublicationQueue>();
        queue.GetCurrentAsync(recipe.Id, CancellationToken.None).Returns(state);
        UpdateRecipeCommandHandler handler = UpdateRecipeHandler(CreateRecipeRepository(recipe.Id, author.Id, recipe),
            new NoopImageAssetCleanupService(), CreateUserRepository(author), AllowImageAssetAccessService.Instance,
            new AllowAllProductLookupService(), new AllowAllRecipeLookupService(), queue);
        UpdateRecipeCommand patch = UpdateCommand(author.Id.Value, recipe.Id.Value, recipe, visibility: nameof(Visibility.Private),
            steps: [CreateStep(1, "Replacement") with { Ingredients = [] }]) with {
            ExpectedRevision = RecipePublicationDraft.WithPublication(recipe.ToModel(0, isOwnedByCurrentUser: true), state).Revision!,
            Name = null,
            ClearDescription = true,
            PrepTime = null,
            ClearPrepTime = true,
            Servings = 4,
            Language = "en",
        };

        RecipeModel saved = ResultAssert.Success(await handler.Handle(patch, CancellationToken.None));

        Assert.Equal("Draft", saved.Name);
        Assert.Null(saved.Description);
        Assert.Null(saved.PrepTime);
        Assert.Equal(4, saved.Servings);
        Assert.Equal("Replacement", Assert.Single(saved.Steps).Instruction);
        Assert.Equal("en", saved.Language);
        Assert.False(saved.LanguageConfirmed);
        await queue.Received(1).CancelAsync(recipe.Id, CancellationToken.None);
    }

    [Theory]
    [InlineData(false, false)]
    [InlineData(false, true)]
    [InlineData(true, false)]
    [InlineData(true, true)]
    public async Task StagedEdit_RetainsCheckedMeasurementUntilApprovalOrPrivateSave(bool savePrivately, bool productChanged) {
        var author = User.Create("draft-owner@example.test", "hash");
        var recipe = Recipe.Create(author.Id, "Original", 1, visibility: Visibility.Public);
        recipe.AddStep(1, "Original instructions");
        IRecipeRepository repository = CreateRecipeRepository(recipe.Id, author.Id, recipe);
        IRecipePublicationQueue queue = Substitute.For<IRecipePublicationQueue>();
        queue.Enabled.Returns(returnThis: true);
        CancellationToken token = CancellationToken.None;
        RecipePublicationState? pending = null;
        queue.StageAsync(recipe.Id, author.Id, Arg.Any<string>(), Arg.Any<RecipeModerationContent>(), token)
            .Returns(call => pending = new RecipePublicationState(Guid.NewGuid(), "Pending", Reason: null, call.Arg<string>()));
        queue.GetCurrentAsync(recipe.Id, token).Returns(_ => Task.FromResult(pending));
        var product = ProductId.New();
        var nested = RecipeId.New();
        string nestedRevision = CreateRecipe(author.Id, nested).GetServingRevision();
        IReadOnlyDictionary<ProductId, ProductMeasurementSnapshot> seed = await new AllowAllProductLookupService()
            .GetAccessibleByIdsAsync([product], author.Id, token);
        var products = new Dictionary<ProductId, ProductMeasurementSnapshot> {
            [product] = seed[product] with { MeasurementRevision = 1 },
        };
        IProductMeasurementReadService lookup = Substitute.For<IProductMeasurementReadService>();
        lookup.GetAccessibleByIdsAsync(Arg.Any<IEnumerable<ProductId>>(), author.Id, token)
            .Returns(Task.FromResult<IReadOnlyDictionary<ProductId, ProductMeasurementSnapshot>>(products));
        UpdateRecipeCommandHandler handler = UpdateRecipeHandler(repository, new NoopImageAssetCleanupService(),
            CreateUserRepository(author), AllowImageAssetAccessService.Instance, lookup, new AllowAllRecipeLookupService(), queue);
        UpdateRecipeCommand change = UpdateCommand(author.Id.Value, recipe.Id.Value, recipe, steps: [
            new RecipeStepInput(2, "Season", Title: null, ImageUrl: null, ImageAssetId: null, Ingredients: [
                new RecipeIngredientInput(ProductId: null, NestedRecipeId: nested.Value, Amount: 1) { ExpectedRecipeRevision = nestedRevision },
            ]),
            new RecipeStepInput(1, "Cook", Title: null, ImageUrl: null, ImageAssetId: null, Ingredients: [
                new RecipeIngredientInput(product.Value, NestedRecipeId: null, Amount: 100) { ExpectedProductRevision = 1, ExpectedProductUnit = "G" },
            ]),
        ]);

        RecipeModel preview = ResultAssert.Success(await handler.Handle(change, token));
        Assert.NotNull(pending);
        RecipeIngredientModel ingredient = Assert.Single(preview.Steps[0].Ingredients);
        Assert.Equal(nestedRevision, Assert.Single(preview.Steps[1].Ingredients).NestedRecipeRevision);
        Assert.Equal(1, ingredient.ProductMeasurementRevision);
        Assert.Equal("G", ingredient.ProductBaseUnit);
        if (productChanged) {
            products[product] = products[product] with { MeasurementRevision = 2 };
        }

        Result result;
        if (savePrivately) {
            result = await handler.Handle(change with {
                Visibility = nameof(Visibility.Private),
                ExpectedRevision = preview.Revision!,
                Name = null,
                Steps = null,
            }, token);
            await queue.Received(productChanged ? 0 : 1).CancelAsync(recipe.Id, token);
        } else {
            var claim = new RecipePublicationClaim(pending.RevisionId, Guid.NewGuid());
            queue.CanApplyAsync(recipe.Id, claim, token).Returns(returnThis: true);
            queue.CompleteAsync(recipe.Id, claim, token).Returns(returnThis: true);
            result = await new RecipePublicationApplier(handler).ApplyAsync(recipe.Id, author.Id, claim, pending.ChangeJson!, token);
            await queue.Received(productChanged ? 0 : 1).CompleteAsync(recipe.Id, claim, token);
        }

        if (productChanged) {
            ResultAssert.Failure(result);
            Assert.Equal("Product.MeasurementConflict", result.Error.Code);
            Assert.Equal("Original", recipe.Name);
            Assert.Equal("Original instructions", Assert.Single(recipe.Steps).Instruction);
            Assert.Equal(Visibility.Public, recipe.Visibility);
            await repository.DidNotReceive().UpdateAsync(Arg.Any<Recipe>(), Arg.Any<CancellationToken>());
        } else {
            ResultAssert.Success(result);
            Assert.Equal(change.Name, recipe.Name);
            Assert.Equal(product, Assert.Single(recipe.Steps.First().Ingredients).ProductId);
            Assert.Equal(savePrivately ? Visibility.Private : Visibility.Public, recipe.Visibility);
        }
    }
}
