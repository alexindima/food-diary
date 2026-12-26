using FoodDiary.Modules.Recipes.Contracts.Common;
using FoodDiary.Domain.Primitives;
using FoodDiary.Infrastructure.Persistence;
using FoodDiary.Modules.MealPlanning.Application.Abstractions.MealPlans.Common;
using FoodDiary.Modules.MealPlanning.Application.Abstractions.ShoppingLists.Models;
using FoodDiary.Modules.MealPlanning.Application.MealPlans.Commands.GenerateShoppingList;
using FoodDiary.Modules.MealPlanning.Application.ShoppingLists.Commands.UpdateShoppingList;
using FoodDiary.Modules.MealPlanning.Application.ShoppingLists.Common;
using FoodDiary.Modules.MealPlanning.Application.ShoppingLists.Mappings;
using FoodDiary.Modules.MealPlanning.Application.ShoppingLists.Models;
using FoodDiary.Modules.MealPlanning.Domain.Entities.MealPlans;
using FoodDiary.Modules.MealPlanning.Domain.Entities.Shopping;
using FoodDiary.Modules.MealPlanning.Domain.Enums;
using FoodDiary.Modules.MealPlanning.Domain.ValueObjects.Ids;
using FoodDiary.Modules.MealPlanning.Infrastructure.Persistence.ShoppingLists;
using FoodDiary.Modules.Meals.Domain.Contracts.Enums;
using FoodDiary.Modules.Products.Contracts.Common;
using FoodDiary.Modules.Products.Domain.Contracts.Enums;
using FoodDiary.Modules.Products.Domain.Contracts.ValueObjects;
using FoodDiary.Modules.Products.Domain.Entities;
using FoodDiary.Modules.Recipes.Application.Abstractions.Common;
using FoodDiary.Modules.Recipes.Application.Commands.DuplicateRecipe;
using FoodDiary.Modules.Recipes.Application.Models;
using FoodDiary.Modules.Recipes.Domain.Contracts.ValueObjects.Ids;
using FoodDiary.Modules.Recipes.Domain.Entities;
using FoodDiary.Modules.Users.Domain.Entities;
using FoodDiary.ReadModel.Composition.MealPlanning;
using FoodDiary.Results;
using FoodDiary.Testing.Assertions;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;

namespace FoodDiary.Infrastructure.IntegrationTests.Integration;

public sealed partial class MealPlanRecipePrivacyIntegrationTests {
    [RequiresDockerFact]
    public async Task DuplicateRecipe_AfterCommit_ContainsPublishedTextAndOnlyReadableNutritionSources() {
        await using FoodDiaryDbContext context = await databaseFixture.CreateDbContextAsync();
        var owner = User.Create($"duplicate-owner-{Guid.NewGuid():N}@example.com", "hash");
        var viewer = User.Create($"duplicate-viewer-{Guid.NewGuid():N}@example.com", "hash");
        var grain = Product.Create(owner.Id, "Grain", MeasurementUnit.G, 100, 100, 200, 0, 0, 0, 0, 0);
        grain.ChangeVisibility(Visibility.Public);
        var hidden = Product.Create(owner.Id, "Hidden", MeasurementUnit.G, 100, 100, 150, 0, 0, 0, 0, 0);
        hidden.ChangeVisibility(Visibility.Private);
        var original = Recipe.Create(owner.Id, "Bowl", 1, visibility: Visibility.Public);
        RecipeStep step = original.AddStep(1, "Mix");
        step.AddProductIngredient(grain.Id, ProductUnitQuantity.FromUnits(100));
        step.AddProductIngredient(hidden.Id, ProductUnitQuantity.FromUnits(100)).SetPublicDescription("Sauce", "g");
        original.EnableAutoNutrition();
        original.ApplyComputedNutrition(350, 0, 0, 0, 0, 0);
        context.AddRange(owner, viewer, grain, hidden, original);
        await context.SaveChangesAsync();
        context.ChangeTracker.Clear();
        await using ServiceProvider provider = CreateProvider(context);
        var handler = new DuplicateRecipeCommandHandler(provider.GetRequiredService<IRecipeReadRepository>(),
            provider.GetRequiredService<IRecipeWriteRepository>(), provider.GetRequiredService<IRecipeNutritionWriter>(),
            new OwnedUserAccess(viewer.Id), provider.GetRequiredService<IRecipeMutationTransactionRunner>(),
            provider.GetRequiredService<IRecipeAchievementEvaluationRequest>());

        Result<RecipeModel> result = await handler.Handle(
            new DuplicateRecipeCommand(viewer.Id.Value, original.Id.Value), CancellationToken.None);

        ResultAssert.Success(result);
        await using FoodDiaryDbContext observer = databaseFixture.CreateDbContext(context.Database.GetConnectionString()!);
        Assert.Equal(viewer.Id, await observer.AchievementEvaluationOutbox.Select(message => message.UserId).SingleAsync());
        var copyId = new RecipeId(result.Value.Id);
        Recipe copy = await observer.Recipes.AsNoTracking().Include(recipe => recipe.Steps)
            .ThenInclude(item => item.Ingredients).SingleAsync(recipe => recipe.Id == copyId);
        RecipeStep copiedStep = Assert.Single(copy.Steps);
        Assert.Equal(2, copiedStep.Ingredients.Count);
        RecipeIngredient text = Assert.Single(copiedStep.Ingredients, item => string.Equals(item.TextName, "Sauce", StringComparison.Ordinal));
        Assert.Multiple(
            () => Assert.Null(text.ProductId),
            () => Assert.Null(text.NestedRecipeId),
            () => Assert.Equal("100 g", text.AmountText),
            () => Assert.Equal(200, copy.TotalCalories),
            () => Assert.Equal(1, copy.MissingIngredientCount));
        var reader = new MealPlanCompositionReader(observer);
        IReadOnlyDictionary<RecipeId, MealPlanRecipeSnapshot> snapshots = await reader.GetRecipeSnapshotsAsync(
            [original.Id, copyId], viewer.Id);
        MealPlanRecipeIngredientSnapshot published = Assert.Single(snapshots[original.Id].Ingredients, item => string.Equals(item.Name, "Sauce", StringComparison.Ordinal));
        MealPlanRecipeIngredientSnapshot copied = Assert.Single(snapshots[copyId].Ingredients, item => string.Equals(item.Name, "Sauce", StringComparison.Ordinal));
        Assert.Multiple(
            () => Assert.Null(published.ProductId),
            () => Assert.Equal("g", published.PublishedUnit),
            () => Assert.Null(copied.ProductId),
            () => Assert.True(copied.IsText),
            () => Assert.Equal("100 g", copied.AmountText));
    }

    [RequiresDockerFact]
    public async Task GeneratedShoppingList_AtCapacity_PersistedRowsPassFullUpdate() {
        await using FoodDiaryDbContext context = await databaseFixture.CreateDbContextAsync();
        var owner = User.Create($"shopping-capacity-{Guid.NewGuid():N}@example.com", "hash");
        var recipe = Recipe.Create(owner.Id, "Soup", 1, visibility: Visibility.Public);
        RecipeStep step = recipe.AddStep(1, "Mix");
        const int days = 20;
        for (int index = 0; index < ShoppingList.MaximumItemCount / days; index++) {
            step.AddTextIngredient(FormattableString.Invariant($"Ingredient {index}"), "to taste");
        }
        var plan = MealPlan.CreateForUser(owner.Id, "Weekly", description: null, DietType.Balanced, days, targetCaloriesPerDay: null);
        for (int day = 1; day <= days; day++) {
            plan.AddDay(day).AddMeal(MealType.Lunch, recipe.Id, 1);
        }
        context.AddRange(owner, recipe, plan);
        await context.SaveChangesAsync();
        context.ChangeTracker.Clear();
        await using ServiceProvider provider = CreateProvider(context);
        var access = new OwnedUserAccess(owner.Id);
        var generate = new GenerateShoppingListCommandHandler(provider.GetRequiredService<IMealPlanReadRepository>(),
            provider.GetRequiredService<IShoppingListCreationService>(), access,
            provider.GetRequiredService<IMealPlanCatalogTransactionRunner>());

        Result<ShoppingListModel> generated = await generate.Handle(
            new GenerateShoppingListCommand(owner.Id.Value, plan.Id.Value), CancellationToken.None);

        ResultAssert.Success(generated);
        await using FoodDiaryDbContext observer = databaseFixture.CreateDbContext(context.Database.GetConnectionString()!);
        var repository = new ShoppingListRepository(observer.ShoppingLists);
        var listId = new ShoppingListId(generated.Value.Id);
        ShoppingListReadModel? persisted = await repository.GetReadModelByIdAsync(listId, owner.Id);
        Assert.NotNull(persisted);
        ShoppingListModel list = persisted.ToModel();
        Assert.Equal(ShoppingList.MaximumItemCount, list.Items.Count);
        ShoppingListItemInput[] items = [.. list.Items.Select(item => new ShoppingListItemInput(
            item.Id, item.ProductId, item.Name, item.Amount, item.Unit, item.Category, item.Aisle, item.Note,
            item.IsChecked, item.CheckedOnUtc, item.SortOrder))];
        var command = new UpdateShoppingListCommand(owner.Id.Value, list.Id, list.Name, items, list.Revision);
        Assert.Empty((await new UpdateShoppingListCommandValidator().ValidateAsync(command, CancellationToken.None)).Errors);
        var update = new UpdateShoppingListCommandHandler(repository, Substitute.For<IProductShoppingReadService>(), access);
        Result<ShoppingListModel> updated = await update.Handle(command, CancellationToken.None);

        ResultAssert.Success(updated);
        await observer.SaveChangesAsync();
        ShoppingListReadModel? reloaded = await repository.GetReadModelByIdAsync(listId, owner.Id);
        Assert.NotNull(reloaded);
        Assert.Equal(list.Revision, updated.Value.Revision);
        Assert.Equal(list.Revision, reloaded.ToModel().Revision);
    }
}
