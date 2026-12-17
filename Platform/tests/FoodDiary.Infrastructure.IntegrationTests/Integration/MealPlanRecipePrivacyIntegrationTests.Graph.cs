using System.Data.Common;
using System.Globalization;
using FoodDiary.Domain.Primitives;
using FoodDiary.Infrastructure.Persistence;
using FoodDiary.Modules.MealPlanning.Application.Abstractions.MealPlans.Common;
using FoodDiary.Modules.MealPlanning.Application.MealPlans.Commands.GenerateShoppingList;
using FoodDiary.Modules.MealPlanning.Application.ShoppingLists.Common;
using FoodDiary.Modules.MealPlanning.Application.ShoppingLists.Models;
using FoodDiary.Modules.MealPlanning.Domain.Entities.MealPlans;
using FoodDiary.Modules.MealPlanning.Domain.Enums;
using FoodDiary.Modules.Meals.Domain.Contracts.Enums;
using FoodDiary.Modules.Products.Domain.Contracts.Enums;
using FoodDiary.Modules.Products.Domain.Contracts.ValueObjects;
using FoodDiary.Modules.Products.Domain.Entities;
using FoodDiary.Modules.Recipes.Domain.Contracts.ValueObjects;
using FoodDiary.Modules.Recipes.Domain.Contracts.ValueObjects.Ids;
using FoodDiary.Modules.Recipes.Domain.Entities;
using FoodDiary.Modules.Users.Domain.Entities;
using FoodDiary.ReadModel.Composition.MealPlanning;
using FoodDiary.Results;
using FoodDiary.Testing.Assertions;
using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Diagnostics;
using Microsoft.Extensions.DependencyInjection;

namespace FoodDiary.Infrastructure.IntegrationTests.Integration;

public sealed partial class MealPlanRecipePrivacyIntegrationTests {
    [RequiresDockerTheory]
    [InlineData(3, false)]
    [InlineData(14, false)]
    [InlineData(14, true)]
    public async Task SharedRecipes_BatchEachLevelAndBoundExpansionBeforeGeneratingAList(int depth, bool literal) {
        await using FoodDiaryDbContext seed = await databaseFixture.CreateDbContextAsync();
        var owner = User.Create($"nested-{Guid.NewGuid():N}@example.com", "hash");
        var product = Product.Create(owner.Id, "Oats", MeasurementUnit.G, 100, 100, 120, 3, 1, 20, 2, 0);
        var root = Recipe.Create(owner.Id, "Root", 4);
        var plan = MealPlan.CreateForUser(owner.Id, "Breakfast", description: null, DietType.Balanced, 1, targetCaloriesPerDay: null);
        MealPlanMeal meal = plan.AddDay(1).AddMeal(MealType.Breakfast, root.Id, 1);
        seed.AddRange(owner, product, root, plan);
        Recipe[] parents = [root];
        for (int level = 1; level <= depth; level++) {
            string number = level.ToString(CultureInfo.InvariantCulture);
            Recipe[] children = [Recipe.Create(owner.Id, "Left " + number, 1), Recipe.Create(owner.Id, "Right " + number, 1)];
            seed.Recipes.AddRange(children);
            foreach (Recipe parent in parents) {
                RecipeStep step = parent.AddStep(1, "Combine");
                foreach (Recipe child in children) {
                    step.AddNestedRecipeIngredient(child.Id, RecipeServingQuantity.FromServings(1));
                }
            }
            parents = children;
        }
        foreach (Recipe leaf in parents) {
            RecipeStep step = leaf.AddStep(1, "Mix");
            step.AddProductIngredient(product.Id, ProductUnitQuantity.FromUnits(2));
            if (literal) {
                step.AddTextIngredient("Salt", "to taste");
            }
        }
        await seed.SaveChangesAsync();
        var counter = new RecipeReadCounter();
        await using var context = new FoodDiaryDbContext(new DbContextOptionsBuilder<FoodDiaryDbContext>()
            .UseNpgsql(seed.Database.GetConnectionString()).AddInterceptors(counter).Options);
        var reader = new MealPlanCompositionReader(context);
        MealPlanRecipeSnapshot snapshot = (await reader.GetRecipeSnapshotsAsync([root.Id], owner.Id))[root.Id];
        Assert.Equal(2 * (depth + 1), counter.Queries);
        Assert.Empty(context.ChangeTracker.Entries());

        Result<ShoppingListModel> result = await GenerateFromGraphAsync(context, owner, plan);
        if (literal) {
            ResultAssert.Failure(result);
            Assert.Equal(RecipeIngredientStatus.TooManyItems, snapshot.IngredientStatus);
            Assert.Empty(snapshot.Ingredients);
            Assert.Equal("Validation.Invalid", result.Error.Code);
            Assert.False(await seed.ShoppingLists.AnyAsync());
            return;
        }

        ShoppingListItemModel item = Assert.Single(ResultAssert.Success(result).Items);
        double expected = Math.Pow(2, depth) * 2;
        Assert.Multiple(
            () => Assert.Equal(RecipeIngredientStatus.Complete, snapshot.IngredientStatus),
            () => Assert.Equal(2, snapshot.Ingredients.Count),
            () => Assert.Equal(expected, snapshot.Ingredients.Sum(ingredient => ingredient.Amount)),
            () => Assert.Equal(expected / root.Servings, item.Amount),
            () => Assert.Equal(2, item.Sources.Count),
            () => Assert.Equal(item.Amount, item.Sources.Sum(source => source.Amount)));
        Assert.All(item.Sources, source => Assert.Multiple(
            () => Assert.Equal(root.Id.Value, source.RecipeId),
            () => Assert.Equal(meal.Id.Value, source.MealPlanMealId)));
    }

    [RequiresDockerFact]
    public async Task SharedRecipeAtDifferentDepths_SumsServingFactorsAndRepeatsOnlyLiteralNotes() {
        await using FoodDiaryDbContext context = await databaseFixture.CreateDbContextAsync();
        var author = User.Create($"nested-author-{Guid.NewGuid():N}@example.com", "hash");
        var viewer = User.Create($"nested-viewer-{Guid.NewGuid():N}@example.com", "hash");
        var product = Product.Create(author.Id, "Oats", MeasurementUnit.G, 100, 100, 120, 3, 1, 20, 2, 0);
        product.ChangeVisibility(Visibility.Public);
        var hidden = Recipe.Create(author.Id, "Secret", 1, visibility: Visibility.Private);
        hidden.AddStep(1, "Private step").AddTextIngredient("Private ingredient");
        var leaf = Recipe.Create(author.Id, "Shared", 4, visibility: Visibility.Public);
        RecipeStep step = leaf.AddStep(1, "Mix");
        step.AddProductIngredient(product.Id, ProductUnitQuantity.FromUnits(80));
        step.AddTextIngredient("Salt", "to taste");
        step.AddNestedRecipeIngredient(hidden.Id, RecipeServingQuantity.FromServings(6)).SetPublicDescription("Sauce", "g");
        var middle = Recipe.Create(author.Id, "Middle", 2, visibility: Visibility.Public);
        middle.AddStep(1, "Add").AddNestedRecipeIngredient(leaf.Id, RecipeServingQuantity.FromServings(2));
        var root = Recipe.Create(author.Id, "Root", 4, visibility: Visibility.Public);
        RecipeStep top = root.AddStep(1, "Combine");
        top.AddNestedRecipeIngredient(leaf.Id, RecipeServingQuantity.FromServings(1));
        top.AddNestedRecipeIngredient(middle.Id, RecipeServingQuantity.FromServings(3));
        var plan = MealPlan.CreateForUser(viewer.Id, "Lunch", description: null, DietType.Balanced, 1, targetCaloriesPerDay: null);
        plan.AddDay(1).AddMeal(MealType.Lunch, root.Id, 2);
        context.AddRange(author, viewer, product, hidden, leaf, middle, root, plan);
        await context.SaveChangesAsync();
        context.ChangeTracker.Clear();

        var reader = new MealPlanCompositionReader(context);
        IReadOnlyDictionary<RecipeId, MealPlanRecipeSnapshot> snapshots =
            await reader.GetRecipeSnapshotsAsync([root.Id, middle.Id, hidden.Id], viewer.Id);
        Assert.DoesNotContain(hidden.Id, snapshots.Keys);
        Assert.Equal(4, snapshots[root.Id].Ingredients.Count);
        Assert.Equal(40, Assert.Single(snapshots[middle.Id].Ingredients, item => item.ProductId == product.Id).Amount);
        ShoppingListModel list = ResultAssert.Success(await GenerateFromGraphAsync(context, viewer, plan));
        // (1/4 + 3/2 * 2/4) * 2/4 = 1/2 of the shared recipe.
        ShoppingListItemModel oats = Assert.Single(list.Items, item => item.ProductId == product.Id.Value);
        ShoppingListItemModel sauce = Assert.Single(list.Items, item => string.Equals(item.Name, "Sauce", StringComparison.Ordinal));
        Assert.Multiple(
            () => Assert.Equal(4, list.Items.Count),
            () => Assert.Equal(40, oats.Amount),
            () => Assert.Null(sauce.ProductId),
            () => Assert.Equal(3, sauce.Amount),
            () => Assert.Equal(nameof(MeasurementUnit.G), sauce.Unit),
            () => Assert.Equal(2, list.Items.Count(item => item is { Name: "Salt", Note: "to taste", Amount: null })));
    }

    [RequiresDockerTheory]
    [InlineData(true, false)]
    [InlineData(false, false)]
    [InlineData(false, true)]
    public async Task CyclicOrOverdeepRecipes_FailWithoutSavingAPartialList(bool cycle, bool shortcut) {
        await using FoodDiaryDbContext context = await databaseFixture.CreateDbContextAsync();
        var owner = User.Create($"recipe-depth-{Guid.NewGuid():N}@example.com", "hash");
        var root = Recipe.Create(owner.Id, "Root", 1);
        root.AddStep(1, "Mix").AddTextIngredient("First");
        var plan = MealPlan.CreateForUser(owner.Id, "Lunch", description: null, DietType.Balanced, 1, targetCaloriesPerDay: null);
        plan.AddDay(1).AddMeal(MealType.Lunch, root.Id, 1);
        context.AddRange(owner, root, plan);
        Recipe parent = root;
        for (int level = 1; level <= (cycle ? 1 : 32); level++) {
            var child = Recipe.Create(owner.Id, "Child " + level.ToString(CultureInfo.InvariantCulture), 1);
            context.Add(child);
            if (shortcut && level == 16) {
                // The breadth-first loader reaches every node in fewer than 32 levels.
                // The longer path through the shared subtree still contains 33 nodes.
                root.AddStep(3, "Shortcut").AddNestedRecipeIngredient(child.Id, RecipeServingQuantity.FromServings(1));
            }
            parent.AddStep(2, "Add").AddNestedRecipeIngredient(child.Id, RecipeServingQuantity.FromServings(1));
            parent = child;
        }
        if (cycle) {
            parent.AddStep(1, "Cycle").AddNestedRecipeIngredient(root.Id, RecipeServingQuantity.FromServings(1));
        }
        await context.SaveChangesAsync();
        context.ChangeTracker.Clear();
        await using FoodDiaryDbContext observer = databaseFixture.CreateDbContext(context.Database.GetConnectionString()!);
        Result<ShoppingListModel> result = await GenerateFromGraphAsync(context, owner, plan);
        ResultAssert.Failure(result);
        Assert.Equal("Validation.Invalid", result.Error.Code);
        Assert.False(await observer.ShoppingLists.AnyAsync());
    }

    private static async Task<Result<ShoppingListModel>> GenerateFromGraphAsync(FoodDiaryDbContext context, User viewer, MealPlan plan) {
        await using ServiceProvider provider = CreateProvider(context);
        var handler = new GenerateShoppingListCommandHandler(provider.GetRequiredService<IMealPlanReadRepository>(),
            provider.GetRequiredService<IShoppingListCreationService>(), new OwnedUserAccess(viewer.Id),
            provider.GetRequiredService<IMealPlanCatalogTransactionRunner>());
        return await handler.Handle(new GenerateShoppingListCommand(viewer.Id.Value, plan.Id.Value), CancellationToken.None);
    }

    [ExcludeFromCodeCoverage]
    private sealed class RecipeReadCounter : DbCommandInterceptor {
        public int Queries { get; private set; }

        public override ValueTask<InterceptionResult<DbDataReader>> ReaderExecutingAsync(
            DbCommand command, CommandEventData eventData, InterceptionResult<DbDataReader> result,
            CancellationToken cancellationToken = default) {
            if (command.CommandText.Contains("FROM \"Recipes\"", StringComparison.Ordinal)) {
                Queries++;
            }
            return ValueTask.FromResult(result);
        }
    }
}
