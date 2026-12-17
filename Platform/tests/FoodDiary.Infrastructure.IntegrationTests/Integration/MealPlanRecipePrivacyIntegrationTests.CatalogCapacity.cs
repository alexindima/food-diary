using System.Globalization;
using FoodDiary.Domain.Primitives;
using FoodDiary.Infrastructure.Persistence;
using FoodDiary.Modules.MealPlanning.Application.Abstractions.MealPlans.Common;
using FoodDiary.Modules.MealPlanning.Application.MealPlans.Commands.SaveCatalogMealPlan;
using FoodDiary.Modules.MealPlanning.Application.MealPlans.Models;
using FoodDiary.Modules.MealPlanning.Domain.Entities.MealPlans;
using FoodDiary.Modules.MealPlanning.Domain.Enums;
using FoodDiary.Modules.Products.Domain.Contracts.Enums;
using FoodDiary.Modules.Products.Domain.Contracts.ValueObjects;
using FoodDiary.Modules.Products.Domain.Entities;
using FoodDiary.Modules.Recipes.Domain.Entities;
using FoodDiary.Modules.Users.Domain.Entities;
using FoodDiary.Testing.Assertions;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;

namespace FoodDiary.Infrastructure.IntegrationTests.Integration;

public sealed partial class MealPlanRecipePrivacyIntegrationTests {
    [RequiresDockerFact]
    public async Task DraftRecipeSummaries_OnlyLoadPublicHeadersInOneRead() {
        await using FoodDiaryDbContext seed = await databaseFixture.CreateDbContextAsync();
        var owner = User.Create("catalog-draft@example.test", "hash");
        var recipe = Recipe.Create(owner.Id, "Soup", 2, visibility: Visibility.Public);
        recipe.AddStep(1, "Mix").AddTextIngredient("Salt", "to taste");
        recipe.SetManualNutrition(100, 5, 4, 11, 0, 0);
        var hidden = Recipe.Create(owner.Id, "Hidden", 1, visibility: Visibility.Private);
        seed.AddRange(owner, recipe, hidden);
        await seed.SaveChangesAsync();

        var reads = new RecipeReadCounter();
        await using var context = new FoodDiaryDbContext(new DbContextOptionsBuilder<FoodDiaryDbContext>()
            .UseNpgsql(seed.Database.GetConnectionString()).AddInterceptors(reads).Options);
        await using ServiceProvider provider = CreateProvider(context);
        IMealPlanCompositionReader reader = provider.GetRequiredService<IMealPlanCompositionReader>();

        MealPlanRecipeSnapshot summary = Assert.Single(await reader.GetPublicRecipeSummariesAsync([recipe.Id, hidden.Id])).Value;

        Assert.Equal(recipe.Id, summary.Id);
        Assert.Equal("Soup", summary.Name);
        Assert.Equal(2, summary.Servings);
        Assert.Equal(100, summary.TotalCalories);
        Assert.Equal(RecipeIngredientStatus.SummaryOnly, summary.IngredientStatus);
        Assert.Empty(summary.Ingredients);
        Assert.Empty(context.ChangeTracker.Entries());
        Assert.Equal(1, reads.Queries);
    }

    [RequiresDockerFact]
    public async Task RepeatedMeals_KeepTheLastPublishableRevisionAndRecheckTheRecipeWhenGenerating() {
        await using FoodDiaryDbContext seed = await databaseFixture.CreateDbContextAsync();
        var owner = User.Create("catalog-capacity@example.test", "hash");
        var recipe = Recipe.Create(owner.Id, "Soup", 1, visibility: Visibility.Public);
        seed.AddRange(owner, recipe);
        void AddIngredients(int stepNumber, int count) {
            RecipeStep step = recipe.AddStep(stepNumber, "Mix");
            for (int index = 0; index < count; index++) {
                string name = string.Create(CultureInfo.InvariantCulture, $"Ingredient {stepNumber}/{index}");
                var product = Product.Create(owner.Id, name, MeasurementUnit.G, 100, 100, 120, 3, 1, 20, 2, 0);
                product.ChangeVisibility(Visibility.Public);
                seed.Products.Add(product);
                step.AddProductIngredient(product.Id, ProductUnitQuantity.FromUnits(1));
            }
        }
        for (int step = 1; step <= 11; step++) {
            AddIngredients(step, 10);
        }
        await seed.SaveChangesAsync();
        string connection = seed.Database.GetConnectionString()!;
        await using FoodDiaryDbContext writer = databaseFixture.CreateDbContext(connection);
        await using ServiceProvider provider = CreateProvider(writer);
        var handler = new SaveCatalogMealPlanCommandHandler(provider.GetRequiredService<IMealPlanCatalogRepository>(),
            provider.GetRequiredService<IMealPlanWriteRepository>(), provider.GetRequiredService<IMealPlanCatalogRecipeReader>(),
            provider.GetRequiredService<IMealPlanCompositionReader>(), provider.GetRequiredService<IMealPlanCatalogTransactionRunner>());

        var meal = new CatalogMealInput("Lunch", recipe.Id.Value, 1);
        CatalogDayInput[] Days(int repeats) =>
            [.. Enumerable.Range(1, 31).Select(day => new CatalogDayInput(day, [.. Enumerable.Repeat(meal, repeats)]))];
        var create = new SaveCatalogMealPlanCommand(Id: null, "Original", Description: null, "Balanced", 31, TargetCaloriesPerDay: null,
            IsPublished: true, Days(19));
        // 589 uses of 110 ingredients fit. 620 uses require 68,200 copies even though the shopping list has only 110 items.
        MealPlanModel saved = ResultAssert.Success(await handler.Handle(create, CancellationToken.None));
        Assert.True(saved.IsCurated);
        Assert.Equal(589, saved.Days.Sum(day => day.Meals.Count));
        SaveCatalogMealPlanCommand edit = create with { Id = saved.Id, ExpectedRevision = saved.Revision, Name = "Too large", Days = Days(20) };
        ResultAssert.Failure(await handler.Handle(edit, CancellationToken.None), "MealPlan.TooManyIngredientUses");

        MealPlan persisted = await seed.MealPlans.AsNoTracking().Include(plan => plan.Days).ThenInclude(day => day.Meals).SingleAsync();
        Assert.Equal(saved.Revision, CatalogMealPlanRevision.Compute(persisted));
        Assert.Equal("Original", persisted.Name);

        // The editor's validation cannot protect against a later change to the source recipe.
        AddIngredients(12, 2);
        await seed.SaveChangesAsync();
        await using FoodDiaryDbContext reader = databaseFixture.CreateDbContext(connection);
        ResultAssert.Failure(await GenerateFromGraphAsync(reader, owner, persisted), "Validation.Invalid");
        Assert.False(await seed.ShoppingLists.AnyAsync());
    }
}
