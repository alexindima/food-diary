using FoodDiary.Domain.Primitives;
using FoodDiary.Modules.Images.Contracts.ValueObjects.Ids;
using FoodDiary.Modules.Products.Contracts.Common;
using FoodDiary.Modules.Products.Contracts.Models;
using FoodDiary.Modules.Products.Domain.Contracts.Enums;
using FoodDiary.Modules.Products.Domain.Contracts.ValueObjects.Ids;
using FoodDiary.Modules.Recipes.Application.Abstractions.Common;
using FoodDiary.Modules.Recipes.Application.Abstractions.Moderation;
using FoodDiary.Modules.Recipes.Application.Commands.UpdateRecipe;
using FoodDiary.Modules.Recipes.Application.Common;
using FoodDiary.Modules.Recipes.Application.Mappings;
using FoodDiary.Modules.Recipes.Application.Models;
using FoodDiary.Modules.Recipes.Application.Queries.GetRecipeById;
using FoodDiary.Modules.Recipes.Contracts.Common;
using FoodDiary.Modules.Recipes.Contracts.Models;
using FoodDiary.Modules.Recipes.Domain.Contracts.ValueObjects.Ids;
using FoodDiary.Modules.Recipes.Application.Services;
using FoodDiary.Modules.Recipes.Domain.Entities;
using FoodDiary.Modules.Users.Domain.Entities;
using FoodDiary.Results;

namespace FoodDiary.Modules.Recipes.Application.Tests;

public partial class UpdateRecipeCommandHandlerTests {
    [Fact]
    public async Task PublishedWeightPatch_KeepsBothGalleriesStepsAndManualNutrition() {
        var author = User.Create("weight-patch@example.test", "hash");
        var recipe = Recipe.Create(author.Id, "Porridge", 4, visibility: Visibility.Public);
        var cover = ImageAssetId.New();
        var extra = ImageAssetId.New();
        var photo = ImageAssetId.New();
        recipe.ReplaceImages([new(cover, "https://test/cover", 0), new(extra, "https://test/extra", 1)]);
        RecipeStep step = recipe.AddStep(1, "Boil slowly");
        step.ReplaceImages([new(photo, "https://test/boil", 0)]);
        step.AddTextIngredient("Milk", "1 cup");
        recipe.SetManualNutrition(500, 10, 20, 70, 5, 0);
        var cleanup = new RecordingImageAssetCleanupService();
        IRecipePublicationQueue queue = Substitute.For<IRecipePublicationQueue>();
        queue.Enabled.Returns(returnThis: true);
        string? changeJson = null;
        queue.StageAsync(recipe.Id, author.Id, Arg.Any<string>(), Arg.Any<RecipeModerationContent>(), CancellationToken.None)
            .Returns(call => {
                changeJson = call.Arg<string>();
                return new RecipePublicationState(Guid.NewGuid(), "Pending", Reason: null, changeJson);
            });
        UpdateRecipeCommandHandler handler = UpdateRecipeHandler(CreateRecipeRepository(recipe.Id, author.Id, recipe),
            cleanup, CreateUserRepository(author), AllowImageAssetAccessService.Instance, new AllowAllProductLookupService(),
            new AllowAllRecipeLookupService(), queue);
        UpdateRecipeCommand patch = UpdateCommand(author.Id.Value, recipe.Id.Value, recipe, visibility: null,
            calculateNutritionAutomatically: false, manualCalories: 500, manualProteins: 10, manualFats: 20,
            manualCarbs: 70, manualFiber: 5, manualAlcohol: 0) with {
            Name = null,
            PrepTime = null,
            CookTime = null,
            Servings = null,
            Steps = null,
            CookedWeightGrams = 740,
        };

        RecipeModel preview = ResultAssert.Success(await handler.Handle(patch, CancellationToken.None));
        RecipeStepModel retained = Assert.Single(preview.Steps);
        RecipeIngredientModel ingredient = Assert.Single(retained.Ingredients);
        RecipeImageModel retainedPhoto = Assert.Single(retained.Images);
        UpdateRecipeCommand staged = RecipePublicationDraft.Read(changeJson)!.Change;
        RecipeStepInput stagedStep = Assert.Single(staged.Steps!);
        Assert.Multiple(
            () => Assert.Equal("Pending", preview.PublicationStatus),
            () => Assert.Equal(740, preview.CookedWeightGrams),
            () => Assert.Equal(4, preview.Servings),
            () => Assert.Equal("Boil slowly", retained.Instruction),
            () => Assert.Equal("Milk", ingredient.TextName),
            () => Assert.Equal("1 cup", ingredient.AmountText),
            () => Assert.Equal(cover.Value, preview.ImageAssetId),
            () => Assert.Equal(new[] { cover.Value, extra.Value }, preview.Images.Select(image => image.ImageAssetId)),
            () => Assert.Equal(photo.Value, retainedPhoto.ImageAssetId),
            () => Assert.False(preview.IsNutritionAutoCalculated),
            () => Assert.Equal(500, preview.TotalCalories),
            () => Assert.Equal(10, preview.TotalProteins),
            () => Assert.Equal(20, preview.TotalFats),
            () => Assert.Equal(70, preview.TotalCarbs),
            () => Assert.Equal(5, preview.TotalFiber),
            () => Assert.Equal(0, preview.TotalAlcohol),
            () => Assert.Equal(new[] { cover.Value, extra.Value }, staged.ImageAssetIds),
            () => Assert.Equal(new[] { photo.Value }, stagedStep.ImageAssetIds),
            () => Assert.Equal(740, staged.CookedWeightGrams),
            () => Assert.Null(recipe.CookedWeightGrams),
            () => Assert.Empty(cleanup.RequestedAssetIds));
    }

    [Theory]
    [InlineData(false)]
    [InlineData(true)]
    public async Task OwnerPreview_LoadsOnlyAccessibleMatchingIngredientsOnSubmitAndReopen(bool manual) {
        var author = User.Create("preview@example.test", "hash");
        var published = Recipe.Create(author.Id, "Published", 2, visibility: Visibility.Public);
        published.AddStep(1, "Published step");
        var product = ProductId.New();
        var source = new ProductNutritionSnapshot(product, "Oats", ImageUrl: null, MeasurementUnit.G, 100,
            300, 12, 6, 52, 8, 0, ProductNutrient.Alcohol, MeasurementRevision: 1);
        var sauce = Recipe.Create(author.Id, "Sauce", 2);
        sauce.SetManualNutrition(100, 4, 2, 17, 2, 0);
        var products = new Dictionary<ProductId, ProductNutritionSnapshot> { [product] = source };
        RecipeOverviewReadItem sauceOverview = TestRecipeOverview.From(sauce, author.Id);
        var nested = new Dictionary<RecipeId, RecipeNutritionSnapshot> {
            [sauce.Id] = new RecipeNutritionSnapshot(sauce.Id, sauce.Name, ImageUrl: null, sauce.Servings, 100, 4, 2, 17, 2, 0,
                ProductNutrient.None, sauceOverview.ServingRevision),
        };
        CancellationToken token = CancellationToken.None;
        IProductMeasurementReadService measurements = Substitute.For<IProductMeasurementReadService>();
        measurements.GetAccessibleByIdsAsync(Arg.Any<IEnumerable<ProductId>>(), author.Id, token)
            .Returns(Task.FromResult<IReadOnlyDictionary<ProductId, ProductMeasurementSnapshot>>(
                new Dictionary<ProductId, ProductMeasurementSnapshot> { [product] = source }));
        IProductNutritionReadService nutrition = Substitute.For<IProductNutritionReadService>();
        nutrition.GetAccessibleByIdsAsync(Arg.Is<IEnumerable<ProductId>>(ids => ids.Single() == product), author.Id, token)
            .Returns(Task.FromResult<IReadOnlyDictionary<ProductId, ProductNutritionSnapshot>>(products));
        IRecipeLookupService recipes = Substitute.For<IRecipeLookupService>();
        recipes.GetAccessibleByIdsAsync(Arg.Any<IEnumerable<RecipeId>>(), author.Id, token)
            .Returns(Task.FromResult<IReadOnlyDictionary<RecipeId, RecipeOverviewReadItem>>(
                new Dictionary<RecipeId, RecipeOverviewReadItem> { [sauce.Id] = sauceOverview }));
        IRecipeNutritionReadService servings = Substitute.For<IRecipeNutritionReadService>();
        servings.GetAccessibleByIdsAsync(Arg.Any<IEnumerable<RecipeId>>(), author.Id, token)
            .Returns(Task.FromResult<IReadOnlyDictionary<RecipeId, RecipeNutritionSnapshot>>(nested));
        var reader = new RecipePublicationPreviewReader(nutrition, servings);
        IRecipePublicationQueue queue = Substitute.For<IRecipePublicationQueue>();
        queue.Enabled.Returns(returnThis: true);
        RecipePublicationState? state = null;
        queue.StageAsync(published.Id, author.Id, Arg.Any<string>(), Arg.Any<RecipeModerationContent>(), token)
            .Returns(call => state = new RecipePublicationState(Guid.NewGuid(), "Pending", Reason: null, call.Arg<string>()));
        queue.GetCurrentAsync(published.Id, token).Returns(_ => Task.FromResult(state));
        UpdateRecipeCommandHandler edit = UpdateRecipeHandler(CreateRecipeRepository(published.Id, author.Id, published),
            new NoopImageAssetCleanupService(), CreateUserRepository(author), AllowImageAssetAccessService.Instance,
            measurements, recipes, queue, reader);
        var oats = new RecipeIngredientInput(product.Value, NestedRecipeId: null, Amount: 25) {
            ExpectedProductRevision = 1,
            ExpectedProductUnit = "G",
        };
        UpdateRecipeCommand change = UpdateCommand(author.Id.Value, published.Id.Value, published,
            calculateNutritionAutomatically: !manual, manualCalories: manual ? 500 : null,
            manualProteins: manual ? 10 : null, manualFats: manual ? 20 : null, manualCarbs: manual ? 70 : null,
            manualFiber: manual ? 5 : null, manualAlcohol: manual ? 0 : null, steps: [
                new RecipeStepInput(2, "Mix", Title: null, ImageUrl: null, ImageAssetId: null, [oats, TestRecipeOverview.Ingredient(sauce)]),
                new RecipeStepInput(1, "Cook", Title: null, ImageUrl: null, ImageAssetId: null, [oats]),
            ]);
        RecipeModel submitted = ResultAssert.Success(await edit.Handle(change, token));
        Assert.NotNull(state);
        IRecipeOverviewReadService overview = Substitute.For<IRecipeOverviewReadService>();
        overview.GetByIdsWithUsageAsync(Arg.Any<IEnumerable<RecipeId>>(), author.Id, includePublic: false, token)
            .Returns(Task.FromResult<IReadOnlyDictionary<RecipeId, RecipeOverviewReadItem>>(
                new Dictionary<RecipeId, RecipeOverviewReadItem> { [published.Id] = TestRecipeOverview.From(published, author.Id) }));
        var read = new GetRecipeByIdQueryHandler(overview, CreateUserRepository(author), new TestReadSnapshot(), queue, reader);
        var query = new GetRecipeByIdQuery(author.Id.Value, published.Id.Value, IncludePublic: false);
        RecipeModel reopened = ResultAssert.Success(await read.Handle(query, token));
        RecipeModel active = ResultAssert.Success(await read.Handle(query with { IncludeDraft = false }, token));
        Assert.Multiple(
            () => Assert.Equal("Published step", Assert.Single(active.Steps).Instruction),
            () => Assert.Equal(published.GetServingRevision(author.Id), active.ServingRevision),
            () => Assert.NotEqual(reopened.ServingRevision, active.ServingRevision, StringComparer.Ordinal),
            () => Assert.Equal(state.RevisionId, active.PublicationRevisionId),
            () => Assert.Null(active.Revision));
        foreach (RecipeModel model in new[] { submitted, reopened }) {
            RecipeIngredientModel ingredient = Assert.Single(model.Steps[0].Ingredients);
            string unknown = Assert.Single(ingredient.UnknownNutrients!);
            RecipeIngredientModel nestedItem = model.Steps[1].Ingredients[1];
            Assert.Multiple(
                () => Assert.Equal("Oats", ingredient.ProductName),
                () => Assert.Equal(100, ingredient.ProductBaseAmount),
                () => Assert.Equal(300, ingredient.ProductCaloriesPerBase),
                () => Assert.Equal(12, ingredient.ProductProteinsPerBase),
                () => Assert.Equal(1, ingredient.ProductMeasurementRevision),
                () => Assert.Equal("alcoholPerBase", unknown),
                () => Assert.Equal("Sauce", nestedItem.NestedRecipeName),
                () => Assert.Equal(2, nestedItem.NestedRecipeServings),
                () => Assert.Equal(100, nestedItem.NestedRecipeTotalCalories),
                () => Assert.Equal(nested[sauce.Id].ServingRevision, nestedItem.NestedRecipeRevision),
                () => Assert.Equal(manual ? 500 : 200, model.TotalCalories),
                () => Assert.Equal(manual ? 10 : 8, model.TotalProteins),
                () => Assert.Equal(submitted.Revision, model.Revision));
        }
        await nutrition.Received(2).GetAccessibleByIdsAsync(Arg.Any<IEnumerable<ProductId>>(), author.Id, token);
        await servings.Received(2).GetAccessibleByIdsAsync(Arg.Any<IEnumerable<RecipeId>>(), author.Id, token);
        Assert.Equal("Published step", Assert.Single(published.Steps).Instruction);

        // A changed measurement or a new serving must not silently rebase the editor's quantities.
        products[product] = source with { MeasurementRevision = 2, Name = "New oats" };
        nested[sauce.Id] = nested[sauce.Id] with { Servings = 3, Name = "Different sauce", ServingRevision = "new" };
        RecipeModel stale = ResultAssert.Success(await read.Handle(query, token));
        Assert.Multiple(
            () => Assert.Null(stale.Steps[0].Ingredients[0].ProductName),
            () => Assert.Null(stale.Steps[0].Ingredients[0].ProductCaloriesPerBase),
            () => Assert.Equal(1, stale.Steps[0].Ingredients[0].ProductMeasurementRevision),
            () => Assert.Null(stale.Steps[1].Ingredients[1].NestedRecipeName),
            () => Assert.Equal(submitted.Steps[1].Ingredients[1].NestedRecipeRevision, stale.Steps[1].Ingredients[1].NestedRecipeRevision),
            () => Assert.Equal(manual ? 500d : (double?)null, stale.TotalCalories),
            () => Assert.Equal(submitted.Revision, stale.Revision));

        // Also redact old, fully populated previews after a reference becomes private.
        products.Clear();
        nested.Clear();
        RecipePublicationDraft stored = RecipePublicationDraft.Read(state.ChangeJson)!;
        state = state with { ChangeJson = (stored with { Preview = submitted }).Serialize() };
        RecipeModel inaccessible = ResultAssert.Success(await read.Handle(query, token));
        Assert.Multiple(
            () => Assert.Null(inaccessible.Revision),
            () => Assert.Null(inaccessible.Steps[0].Ingredients[0].ProductId),
            () => Assert.Null(inaccessible.Steps[0].Ingredients[0].ProductMeasurementRevision),
            () => Assert.Null(inaccessible.Steps[0].Ingredients[0].ProductBaseUnit),
            () => Assert.Null(inaccessible.Steps[0].Ingredients[0].ProductName),
            () => Assert.Null(inaccessible.Steps[1].Ingredients[1].NestedRecipeId),
            () => Assert.Null(inaccessible.Steps[1].Ingredients[1].NestedRecipeRevision),
            () => Assert.Null(inaccessible.Steps[1].Ingredients[1].NestedRecipeName),
            () => Assert.Null(inaccessible.Steps[1].Ingredients[1].NestedRecipeTotalCalories),
            () => Assert.Equal(manual ? 500d : (double?)null, inaccessible.TotalCalories));

        // The revoked reference exists only in the proposal. A previously issued token cannot
        // be used to remove it by replacing all steps or promoting the proposal to private.
        if (manual) {
            measurements.GetAccessibleByIdsAsync(Arg.Any<IEnumerable<ProductId>>(), author.Id, token)
                .Returns(Task.FromResult<IReadOnlyDictionary<ProductId, ProductMeasurementSnapshot>>(
                    new Dictionary<ProductId, ProductMeasurementSnapshot>()));
        } else {
            recipes.GetAccessibleByIdsAsync(Arg.Any<IEnumerable<RecipeId>>(), author.Id, token)
                .Returns(Task.FromResult<IReadOnlyDictionary<RecipeId, RecipeOverviewReadItem>>(
                    new Dictionary<RecipeId, RecipeOverviewReadItem>()));
        }
        UpdateRecipeCommand replacement = change with {
            ExpectedRevision = submitted.Revision!,
            Steps = [CreateStep(1, "No references") with { Ingredients = [] }],
        };
        foreach (UpdateRecipeCommand patch in new[] { replacement, replacement with { Visibility = nameof(Visibility.Private) } }) {
            Result<RecipeModel> blocked = await edit.Handle(patch, token);
            ResultAssert.Failure(blocked);
            Assert.Equal(RecipeErrors.Changed().Code, blocked.Error.Code);
        }
        await queue.Received(1).StageAsync(published.Id, author.Id, Arg.Any<string>(), Arg.Any<RecipeModerationContent>(), token);
        await queue.DidNotReceive().CancelAsync(published.Id, token);
    }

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
        IProductNutritionReadService nutrition = Substitute.For<IProductNutritionReadService>();
        nutrition.GetAccessibleByIdsAsync(Arg.Any<IEnumerable<ProductId>>(), author.Id, token)
            .Returns(Task.FromResult<IReadOnlyDictionary<ProductId, ProductNutritionSnapshot>>(
                new Dictionary<ProductId, ProductNutritionSnapshot> {
                    [product] = new ProductNutritionSnapshot(product, "Rice", ImageUrl: null, MeasurementUnit.G, 100,
                        150, 5, 1, 32, 2, 0, ProductNutrient.None, MeasurementRevision: 1),
                }));
        IRecipeNutritionReadService servings = Substitute.For<IRecipeNutritionReadService>();
        servings.GetAccessibleByIdsAsync(Arg.Any<IEnumerable<RecipeId>>(), author.Id, token)
            .Returns(Task.FromResult<IReadOnlyDictionary<RecipeId, RecipeNutritionSnapshot>>(
                new Dictionary<RecipeId, RecipeNutritionSnapshot> {
                    [nested] = new RecipeNutritionSnapshot(nested, "Sauce", ImageUrl: null, 1, 0, 0, 0, 0, 0, 0,
                        ProductNutrient.None, nestedRevision),
                }));
        UpdateRecipeCommandHandler handler = UpdateRecipeHandler(repository, new NoopImageAssetCleanupService(),
            CreateUserRepository(author), AllowImageAssetAccessService.Instance, lookup, new AllowAllRecipeLookupService(), queue,
            new RecipePublicationPreviewReader(nutrition, servings));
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
            Result<RecipeModel> partial = await handler.Handle(change with {
                ExpectedRevision = preview.Revision!,
                Steps = null,
                CookedWeightGrams = 300,
            }, token);
            ResultAssert.Failure(partial);
            Assert.Equal("Product.MeasurementConflict", partial.Error.Code);
            await queue.Received(1).StageAsync(recipe.Id, author.Id, Arg.Any<string>(), Arg.Any<RecipeModerationContent>(), token);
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
