using FoodDiary.Domain.Primitives;
using FoodDiary.Modules.Recipes.Application.Abstractions.Common;
using FoodDiary.Modules.Recipes.Application.Abstractions.Moderation;
using FoodDiary.Modules.Recipes.Application.Commands.UpdateRecipe;
using FoodDiary.Modules.Recipes.Application.Mappings;
using FoodDiary.Modules.Recipes.Application.Models;
using FoodDiary.Modules.Recipes.Application.Services;
using FoodDiary.Modules.Recipes.Domain.Entities;
using FoodDiary.Modules.Users.Domain.Entities;
using FoodDiary.Results;

namespace FoodDiary.Modules.Recipes.Application.Tests;

public partial class UpdateRecipeCommandHandlerTests {
    [Theory]
    [InlineData(true)]
    [InlineData(false)]
    public async Task UsedRecipe_WeightPatchPreservesCompositionNutritionAndRequiresLatestRevisionAsync(bool auto) {
        var owner = User.Create("portion@example.test", "hash");
        var recipe = Recipe.Create(owner.Id, "Soup", 4, comment: "Keep", visibility: Visibility.Private);
        RecipeStep step = recipe.AddStep(1, "Boil");
        step.AddTextIngredient("Water", "1 cup");
        if (auto) {
            recipe.ApplyComputedNutrition(500, 10, 20, 70, 5, 0);
        } else {
            recipe.SetManualNutrition(500, 10, 20, 70, 5, 0);
        }
        IRecipeRepository repository = UsedRecipeRepository(recipe);
        UpdateRecipeCommandHandler handler = WeightHandler(owner, repository);
        UpdateRecipeCommand patch = WeightPatch(recipe);
        string? servingRevision = recipe.ToModel(2, isOwnedByCurrentUser: true).ServingRevision;

        RecipeModel saved = ResultAssert.Success(await handler.Handle(patch, CancellationToken.None));
        Assert.Multiple(
            () => Assert.Equal(740, saved.CookedWeightGrams),
            () => Assert.Equal(4, saved.Servings),
            () => Assert.Equal(2, saved.UsageCount),
            () => Assert.Equal("Keep", saved.Comment),
            () => Assert.Same(step, Assert.Single(recipe.Steps)),
            () => Assert.Equal(auto, recipe.IsNutritionAutoCalculated),
            () => Assert.Equal(500, recipe.TotalCalories),
            () => Assert.Equal(10, recipe.TotalProteins),
            () => Assert.Equal(20, recipe.TotalFats),
            () => Assert.Equal(70, recipe.TotalCarbs),
            () => Assert.Equal(5, recipe.TotalFiber),
            () => Assert.Equal(0, recipe.TotalAlcohol),
            () => Assert.NotEqual(servingRevision, saved.ServingRevision, StringComparer.Ordinal),
            () => Assert.NotEqual(patch.ExpectedRevision, saved.Revision, StringComparer.Ordinal));

        ResultAssert.Failure(await handler.Handle(patch with { CookedWeightGrams = 900 }, CancellationToken.None));
        Assert.Equal(740, recipe.CookedWeightGrams);
        await repository.Received(1).UpdateAsync(recipe, CancellationToken.None);
        await repository.DidNotReceive().UpdateNutritionAsync(recipe, CancellationToken.None);
    }

    [Fact]
    public async Task UsedRecipe_WeightPatchDoesNotPermitOtherEditsOrClearsAsync() {
        var owner = User.Create("protected@example.test", "hash");
        var recipe = Recipe.Create(owner.Id, "Soup", 4, visibility: Visibility.Private, cookedWeightGrams: 600);
        recipe.AddStep(1, "Boil");
        recipe.SetManualNutrition(500, 10, 20, 70, 5, 0);
        IRecipeRepository repository = UsedRecipeRepository(recipe);
        UpdateRecipeCommandHandler handler = WeightHandler(owner, repository);
        UpdateRecipeCommand patch = WeightPatch(recipe);
        UpdateRecipeCommand[] invalid = [
            patch with { ExpectedRevision = string.Empty },
            patch with { Name = "Other" },
            patch with { Servings = 2 },
            patch with { ManualCalories = 550 },
            patch with { CalculateNutritionAutomatically = true },
            patch with { ClearPrepTime = true },
            patch with { ClearComment = true },
            patch with { Visibility = "Public" },
            patch with { ImageAssetIds = [] },
            patch with { Steps = [] },
            patch with { CookedWeightGrams = null, ClearCookedWeightGrams = true },
            patch with { CookedWeightGrams = 0 },
        ];
        foreach (UpdateRecipeCommand command in invalid) {
            ResultAssert.Failure(await handler.Handle(command, CancellationToken.None));
        }
        Assert.Equal(patch.ExpectedRevision, recipe.GetEditRevision());
        await repository.DidNotReceive().UpdateAsync(recipe, CancellationToken.None);
    }

    [Theory]
    [InlineData(false)]
    [InlineData(true)]
    public async Task UsedPublicRecipe_WeightRequiresModerationAndUnchangedLiveCompositionAsync(bool changed) {
        var owner = User.Create("publish-weight@example.test", "hash");
        var recipe = Recipe.Create(owner.Id, "Soup", 4, visibility: Visibility.Public);
        RecipeStep step = recipe.AddStep(1, "Boil");
        step.AddTextIngredient("Water", "1 cup");
        recipe.SetManualNutrition(500, 10, 20, 70, 5, 0);
        IRecipeRepository repository = UsedRecipeRepository(recipe);
        IRecipePublicationQueue queue = Substitute.For<IRecipePublicationQueue>();
        queue.Enabled.Returns(returnThis: true);
        var claim = new RecipePublicationClaim(Guid.NewGuid(), Guid.NewGuid());
        string? submitted = null;
        queue.StageAsync(recipe.Id, owner.Id, Arg.Any<string>(), Arg.Any<RecipeModerationContent>(), CancellationToken.None)
            .Returns(call => {
                submitted = call.Arg<string>();
                return new RecipePublicationState(claim.RevisionId, "Pending", Reason: null, submitted);
            });
        queue.CanApplyAsync(recipe.Id, claim, CancellationToken.None).Returns(returnThis: true);
        queue.CompleteAsync(recipe.Id, claim, CancellationToken.None).Returns(returnThis: true);
        UpdateRecipeCommandHandler handler = WeightHandler(owner, repository, queue);
        UpdateRecipeCommand patch = WeightPatch(recipe);

        RecipeModel preview = ResultAssert.Success(await handler.Handle(patch, CancellationToken.None));
        Assert.NotNull(submitted);
        Assert.Equal(2, preview.UsageCount);
        Assert.Equal(740, preview.CookedWeightGrams);
        Assert.Null(recipe.CookedWeightGrams);
        queue.GetCurrentAsync(recipe.Id, CancellationToken.None)
            .Returns(new RecipePublicationState(claim.RevisionId, "Pending", Reason: null, submitted));
        ResultAssert.Failure(await handler.Handle(patch with {
            ExpectedRevision = preview.Revision!,
            CookedWeightGrams = 800,
        }, CancellationToken.None));
        await queue.Received(1).StageAsync(recipe.Id, owner.Id, Arg.Any<string>(), Arg.Any<RecipeModerationContent>(), CancellationToken.None);

        if (changed) {
            recipe.AddStep(2, "Cool");
        }
        var applier = new RecipePublicationApplier(handler);
        Result result = await applier.ApplyAsync(recipe.Id, owner.Id, claim, submitted, CancellationToken.None);
        if (changed) {
            ResultAssert.Failure(result);
            Assert.Null(recipe.CookedWeightGrams);
            Assert.Equal(2, recipe.Steps.Count);
            await queue.DidNotReceive().CompleteAsync(recipe.Id, claim, CancellationToken.None);
        } else {
            ResultAssert.Success(result);
            Assert.Equal(740, recipe.CookedWeightGrams);
            Assert.Equal(500, recipe.TotalCalories);
            Assert.Same(step, Assert.Single(recipe.Steps));
            await queue.Received(1).CompleteAsync(recipe.Id, claim, CancellationToken.None);
        }
    }

    private static UpdateRecipeCommand WeightPatch(Recipe recipe) =>
        UpdateCommand(recipe.UserId.Value, recipe.Id.Value, recipe, visibility: null,
            calculateNutritionAutomatically: recipe.IsNutritionAutoCalculated,
            manualCalories: recipe.ManualCalories, manualProteins: recipe.ManualProteins,
            manualFats: recipe.ManualFats, manualCarbs: recipe.ManualCarbs,
            manualFiber: recipe.ManualFiber, manualAlcohol: recipe.ManualAlcohol) with {
            Name = null,
            PrepTime = null,
            CookTime = null,
            Servings = null,
            Steps = null,
            CookedWeightGrams = 740,
        };

    private static IRecipeRepository UsedRecipeRepository(Recipe recipe) {
        IRecipeRepository repository = CreateRecipeRepository(recipe.Id, recipe.UserId, recipe);
        repository.GetUsageCountAsync(recipe.Id, recipe.UserId, includePublic: false, CancellationToken.None).Returns(2);
        return repository;
    }

    private static UpdateRecipeCommandHandler WeightHandler(
        User owner, IRecipeRepository repository, IRecipePublicationQueue? queue = null) =>
        UpdateRecipeHandler(repository, new RecordingImageAssetCleanupService(), CreateUserRepository(owner),
            AllowImageAssetAccessService.Instance, new AllowAllProductLookupService(), new AllowAllRecipeLookupService(), queue);
}
