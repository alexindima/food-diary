using System.Data;
using FoodDiary.Modules.Recipes.Domain.Contracts.ValueObjects;
using FoodDiary.Modules.Products.Domain.Contracts.ValueObjects;
using FoodDiary.Modules.Favorites.Application.Abstractions.FavoriteRecipes.Models;
using FoodDiary.Modules.Recipes.Infrastructure.Persistence.Recipes;
using FoodDiary.Modules.Recipes.Domain.Contracts.ValueObjects.Ids;
using FoodDiary.Modules.Products.Domain.Contracts.Enums;
using FoodDiary.Persistence.Runtime.Persistence.Shared;
using Microsoft.EntityFrameworkCore.Storage;
using FoodDiary.ReadModel.Composition.Favorites;
using FoodDiary.Domain.Primitives;
using FoodDiary.Modules.Favorites.Domain.Entities.FavoriteRecipes;
using FoodDiary.Modules.Products.Domain.Entities;
using FoodDiary.Modules.Meals.Domain.Entities;
using FoodDiary.Modules.Recipes.Domain.Entities;
using FoodDiary.Modules.Users.Domain.Entities;
using FoodDiary.Modules.Users.Domain.Contracts.ValueObjects.Ids;
using FoodDiary.Modules.Recipes.Contracts.Models;
using FoodDiary.Application.Contracts.Common.Abstractions.Persistence;
using FoodDiary.Infrastructure.Persistence;
using FoodDiary.Modules.Favorites.Infrastructure.Persistence.FavoriteRecipes;
using FoodDiary.ReadModel.Composition.Recipes;
using FoodDiary.Modules.Products.Infrastructure.Persistence.Products;
using FoodDiary.Results;
using System.Diagnostics;
using System.Globalization;
using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Diagnostics;

namespace FoodDiary.Infrastructure.IntegrationTests.Integration;

[Collection(PostgresDatabaseCollection.Name)]
[ExcludeFromCodeCoverage]
public sealed class RecipeRepositoryIntegrationTests(PostgresDatabaseFixture databaseFixture) {
    private const int PerformanceSeedCount = 1500;
    private static readonly TimeSpan FirstPageLatencyBudget = TimeSpan.FromMilliseconds(250);

    [RequiresDockerFact]
    public async Task PublicOverview_ProjectsOnlyAuthorFirstNameAndAllowsMissingName() {
        await using FoodDiaryDbContext context = await databaseFixture.CreateDbContextAsync();
        var author = User.Create($"recipe-author-{Guid.NewGuid():N}@example.com", "hash");
        author.UpdatePersonalInfo(firstName: "Dima", lastName: "Private surname");
        var unnamed = User.Create($"unnamed-{Guid.NewGuid():N}@example.com", "hash");
        var recipe = Recipe.Create(author.Id, "Public recipe", 1, visibility: Visibility.Public);
        var other = Recipe.Create(unnamed.Id, "Unnamed recipe", 1, visibility: Visibility.Public);
        context.Users.AddRange(author, unnamed);
        context.Recipes.AddRange(recipe, other);
        await context.SaveChangesAsync();

        RecipeOverviewReadService service = new(context);
        IReadOnlyDictionary<RecipeId, RecipeOverviewReadItem> result = await service.GetByIdsWithUsageAsync([recipe.Id, other.Id], UserId.Empty);

        Assert.Equal("Dima", result[recipe.Id].AuthorName);
        Assert.Null(result[other.Id].AuthorName);
    }

    [RequiresDockerFact]
    public async Task OverviewSorting_OrdersBeforePagingAndPlacesUnknownTimesLast() {
        await using FoodDiaryDbContext context = await databaseFixture.CreateDbContextAsync();
        var user = User.Create($"recipe-sorting-{Guid.NewGuid():N}@example.com", "hash");
        string prefix = Guid.NewGuid().ToString();
        Recipe[] recipes = [
            Recipe.Create(user.Id, prefix + " Bravo", 1, prepTime: 10, cookTime: 20),
            Recipe.Create(user.Id, prefix + " alpha", 1, cookTime: 5),
            Recipe.Create(user.Id, prefix + " Charlie", 1),
        ];
        context.Users.Add(user);
        context.Recipes.AddRange(recipes);
        await context.SaveChangesAsync();
        DateTime created = new(2025, 1, 1, 0, 0, 0, DateTimeKind.Utc);
        for (int index = 0; index < recipes.Length; index++) {
            RecipeId id = recipes[index].Id;
            DateTime timestamp = created.AddDays(index);
            await context.Recipes.Where(recipe => recipe.Id == id)
                .ExecuteUpdateAsync(setters => setters.SetProperty(recipe => recipe.CreatedOnUtc, timestamp));
        }

        RecipeOverviewReadService service = new(context);
        (string Sort, int[] Order)[] cases = [
            ("oldest", [0, 1, 2]), ("newest", [2, 1, 0]),
            ("fastest", [1, 0, 2]), ("slowest", [0, 1, 2]),
            ("name", [1, 0, 2]), ("name_desc", [2, 0, 1]),
        ];
        foreach ((string sort, int[] order) in cases) {
            for (int page = 1; page <= recipes.Length; page++) {
                (IReadOnlyList<RecipeOverviewReadItem> items, int total) = await service.GetPagedAsync(
                    user.Id, includePublic: false, page, limit: 1,
                    filters: new RecipeQueryFilters(Search: prefix, SortBy: sort));
                Assert.Equal(recipes.Length, total);
                Assert.Equal(recipes[order[page - 1]].Name, Assert.Single(items).Name);
            }
        }
    }

    [RequiresDockerFact]
    public async Task PublicLanguageFilter_AppliesBeforeCountingAndPaging() {
        await using FoodDiaryDbContext context = await databaseFixture.CreateDbContextAsync();
        var user = User.Create($"language-filter-{Guid.NewGuid():N}@example.com", "hash");
        string prefix = Guid.NewGuid().ToString();
        context.Users.Add(user);
        context.Recipes.AddRange(
            Recipe.Create(user.Id, prefix + " A", 1, visibility: Visibility.Public, language: "ru"),
            Recipe.Create(user.Id, prefix + " B", 1, visibility: Visibility.Public, language: "ru"),
            Recipe.Create(user.Id, prefix + " C", 1, visibility: Visibility.Public, language: "en"),
            Recipe.Create(user.Id, prefix + " D", 1, visibility: Visibility.Private, language: "ru"));
        await context.SaveChangesAsync();
        RecipeOverviewReadService service = new(context);
        (IReadOnlyList<RecipeOverviewReadItem> items, int total) = await service.GetPagedAsync(
            UserId.Empty, includePublic: true, page: 2, limit: 1,
            filters: new RecipeQueryFilters(Search: prefix, SortBy: "name", Language: "ru"));
        Assert.Equal(2, total);
        RecipeOverviewReadItem item = Assert.Single(items);
        Assert.Equal(prefix + " B", item.Name);
        Assert.Equal("ru", item.Language);
    }

    [RequiresDockerFact]
    public async Task MealRecipeSnapshot_SurvivesRecipeNutritionChangeWithoutInverseNavigations() {
        await using FoodDiaryDbContext context = await databaseFixture.CreateDbContextAsync();
        var user = User.Create($"recipe-snapshot-{Guid.NewGuid():N}@example.com", "hash");
        var recipe = Recipe.Create(user.Id, "Original recipe", servings: 4);
        recipe.SetManualNutrition(400, 20, 10, 60, 8, 0);
        var meal = Meal.Create(user.Id, DateTime.UtcNow);
        MealItem item = meal.AddRecipe(recipe.Id, RecipeServingQuantity.FromServings(2));
        item.ApplyRecipeSnapshot(recipe.Name, recipe.ImageUrl, recipe.Servings, recipe.TotalCalories, recipe.TotalProteins, recipe.TotalFats, recipe.TotalCarbs, recipe.TotalFiber, recipe.TotalAlcohol);
        context.Users.Add(user);
        context.Recipes.Add(recipe);
        context.Meals.Add(meal);
        await context.SaveChangesAsync();
        context.ChangeTracker.Clear();

        Recipe storedRecipe = await context.Recipes.SingleAsync(value => value.Id == recipe.Id);
        storedRecipe.SetManualNutrition(800, 40, 20, 120, 16, 0);
        await context.SaveChangesAsync();
        context.ChangeTracker.Clear();

        Meal storedMeal = await context.Meals.Include(value => value.Items)
            .SingleAsync(value => value.Id == meal.Id);
        MealItem snapshot = Assert.Single(storedMeal.Items);
        Assert.Multiple(
            () => Assert.Equal(recipe.Id, snapshot.RecipeId),
            () => Assert.Equal("Original recipe", snapshot.SnapshotName),
            () => Assert.Equal(100, snapshot.SnapshotCaloriesPerBase),
            () => Assert.Equal(2, snapshot.Amount));
        Assert.Equal(800, (await context.Recipes.SingleAsync(value => value.Id == recipe.Id)).TotalCalories);
    }

    [RequiresDockerFact]
    public async Task GetPagedAsync_WithNestedRecipeIngredient_UsesOwnerNutritionPolicyAsync() {
        await using FoodDiaryDbContext context = await databaseFixture.CreateDbContextAsync();
        var user = User.Create($"nested-overview-{Guid.NewGuid():N}@example.com", "hash");
        var nested = Recipe.Create(user.Id, "Sauce", servings: 4);
        nested.SetManualNutrition(320, 12, 20, 24, 6, 2);
        var parent = Recipe.Create(user.Id, "Parent recipe", servings: 1);
        parent.AddStep(1, "Mix nested recipe").AddNestedRecipeIngredient(nested.Id, RecipeServingQuantity.FromServings(2));
        context.Users.Add(user);
        context.Recipes.AddRange(nested, parent);
        await context.SaveChangesAsync();
        var readService = new RecipeOverviewReadService(context);

        (IReadOnlyList<RecipeOverviewReadItem> items, _) = await readService.GetPagedAsync(
            user.Id, includePublic: false, page: 1, limit: 10, filters: new RecipeQueryFilters("Parent recipe"));
        RecipeOverviewReadItem item = Assert.Single(items);
        Assert.Multiple(
            () => Assert.Equal(160d, item.TotalCalories),
            () => Assert.Equal(6d, item.TotalProteins),
            () => Assert.Equal(10d, item.TotalFats),
            () => Assert.Equal(12d, item.TotalCarbs),
            () => Assert.Equal(3d, item.TotalFiber),
            () => Assert.Equal(1d, item.TotalAlcohol));
    }
    [RequiresDockerFact]
    public async Task GetPagedAsync_EscapesLikePatternAndReturnsExactRecipeMatch() {
        await using FoodDiaryDbContext context = await databaseFixture.CreateDbContextAsync();
        var user = User.Create($"recipes-{Guid.NewGuid():N}@example.com", "hash");
        context.Users.Add(user);
        await context.SaveChangesAsync();

        UserId userId = user.Id;
        var matchingRecipe = Recipe.Create(
            userId,
            "100% Soup",
            servings: 2,
            description: "Creamy special");
        var otherRecipe = Recipe.Create(
            userId,
            "1000 Soup",
            servings: 2,
            description: "Creamy regular");
        context.Recipes.AddRange(matchingRecipe, otherRecipe);
        await context.SaveChangesAsync();

        var readService = new RecipeOverviewReadService(context);

        (IReadOnlyList<RecipeOverviewReadItem>? items, int totalItems) = await readService.GetPagedAsync(
            userId,
            includePublic: false,
            page: 0,
            limit: 0,
            filters: new RecipeQueryFilters("100% Soup"));

        RecipeOverviewReadItem item = Assert.Single(items);
        Assert.Equal(1, totalItems);
        Assert.Equal(matchingRecipe.Id, item.Id);
    }

    [RequiresDockerFact]
    public async Task GetPagedAsync_AppliesStructuredFilters() {
        await using FoodDiaryDbContext context = await databaseFixture.CreateDbContextAsync();
        var user = User.Create($"recipes-filters-{Guid.NewGuid():N}@example.com", "hash");
        context.Users.Add(user);
        await context.SaveChangesAsync();

        (Recipe quickSaladWithImage, Recipe longSaladNoImage, Recipe quickSoupNoImage) =
            await SeedRecipeFiltersAsync(context, user.Id);
        var readService = new RecipeOverviewReadService(context);

        IReadOnlyList<RecipeId> saladIds = await GetRecipeIdsAsync(readService, user.Id, new RecipeQueryFilters(
            Search: null,
            Category: "salads"));
        IReadOnlyList<RecipeId> quickIds = await GetRecipeIdsAsync(readService, user.Id, new RecipeQueryFilters(
            Search: null,
            MaxTotalTime: 25));
        IReadOnlyList<RecipeId> mediumCalorieIds = await GetRecipeIdsAsync(readService, user.Id, new RecipeQueryFilters(
            Search: null,
            CaloriesFrom: 200,
            CaloriesTo: 300));
        IReadOnlyList<RecipeId> withImageIds = await GetRecipeIdsAsync(readService, user.Id, new RecipeQueryFilters(
            Search: null,
            HasImage: true));
        IReadOnlyList<RecipeId> withoutImageIds = await GetRecipeIdsAsync(readService, user.Id, new RecipeQueryFilters(
            Search: null,
            HasImage: false));

        AssertIds([quickSaladWithImage.Id, longSaladNoImage.Id], saladIds);
        AssertIds([quickSaladWithImage.Id, quickSoupNoImage.Id], quickIds);
        Assert.Equal([quickSoupNoImage.Id], mediumCalorieIds);
        Assert.Equal([quickSaladWithImage.Id], withImageIds);
        AssertIds([longSaladNoImage.Id, quickSoupNoImage.Id], withoutImageIds);
    }

    [RequiresDockerFact]
    public async Task GetByIdsWithUsageAsync_ForAnotherUsersPublicRecipe_RedactsPrivateDependenciesWithoutChangingTotals() {
        await using FoodDiaryDbContext context = await databaseFixture.CreateDbContextAsync();
        var owner = User.Create($"recipe-private-owner-{Guid.NewGuid():N}@example.com", "hash");
        var reader = User.Create($"recipe-private-reader-{Guid.NewGuid():N}@example.com", "hash");
        var product = Product.Create(
            owner.Id,
            "Private ingredient",
            MeasurementUnit.G,
            baseAmount: 100,
            defaultPortionAmount: 100,
            caloriesPerBase: 200,
            proteinsPerBase: 10,
            fatsPerBase: 5,
            carbsPerBase: 30,
            fiberPerBase: 2,
            alcoholPerBase: 0,
            visibility: Visibility.Private);
        var nested = Recipe.Create(owner.Id, "Private sauce", servings: 2, visibility: Visibility.Private);
        nested.ApplyComputedNutrition(300, 12, 8, 40, 4, 0);
        var outer = Recipe.Create(owner.Id, "Public meal", servings: 2, visibility: Visibility.Public);
        RecipeStep step = outer.AddStep(1, "Combine");
        step.AddProductIngredient(product.Id, ProductUnitQuantity.FromUnits(100)).SetPublicDescription("Published ingredient", "G");
        step.AddNestedRecipeIngredient(nested.Id, RecipeServingQuantity.FromServings(1));
        outer.ApplyComputedNutrition(350, 16, 9, 50, 4, 0);
        context.AddRange(owner, reader, product, nested, outer);
        await context.SaveChangesAsync();
        var readService = new RecipeOverviewReadService(context);

        IReadOnlyDictionary<RecipeId, RecipeOverviewReadItem> result = await readService.GetByIdsWithUsageAsync(
            [outer.Id],
            reader.Id,
            includePublic: true);

        RecipeOverviewReadItem item = Assert.Single(result).Value;
        Assert.Equal(350, item.TotalCalories);
        Assert.Equal("Published ingredient", item.Steps.Single().Ingredients[0].PublicName);
        Assert.Equal("G", item.Steps.Single().Ingredients[0].PublicUnit);
        Assert.Null(item.Steps.Single().Ingredients[1].PublicName);
        RecipeOverviewIngredientReadItem[] ingredients = [.. item.Steps.Single().Ingredients];
        Assert.All(ingredients, ingredient => {
            Assert.Null(ingredient.ProductId);
            Assert.Null(ingredient.ProductName);
            Assert.Null(ingredient.NestedRecipeId);
            Assert.Null(ingredient.NestedRecipeName);
        });
    }

    [RequiresDockerFact]
    public async Task ProductAndRecipeMutationRunners_AllowIndependentTransactionsToOverlap() {
        string connectionString = await databaseFixture.CreateIsolatedDatabaseAsync();
        DbContextOptions<FoodDiaryDbContext> options = new DbContextOptionsBuilder<FoodDiaryDbContext>()
            .UseNpgsql(connectionString)
            .Options;
        await using var firstContext = new FoodDiaryDbContext(options);
        await using var secondContext = new FoodDiaryDbContext(options);
        await firstContext.Database.MigrateAsync();
        IUnitOfWork recipeWork = Substitute.For<IUnitOfWork>();
        var recipeRunner = new EfRecipeMutationTransactionRunner(new EfModuleTransactionCoordinator(firstContext, recipeWork), recipeWork);
        IUnitOfWork productWork = Substitute.For<IUnitOfWork>();
        var productRunner = new EfProductMutationTransactionRunner(new EfModuleTransactionCoordinator(secondContext, productWork), productWork);
        var firstEntered = new TaskCompletionSource(TaskCreationOptions.RunContinuationsAsynchronously);
        var releaseFirst = new TaskCompletionSource(TaskCreationOptions.RunContinuationsAsynchronously);
        var secondEntered = new TaskCompletionSource(TaskCreationOptions.RunContinuationsAsynchronously);

        Task<Result> first = recipeRunner.ExecuteAsync(async _ => {
            Assert.Equal(IsolationLevel.Serializable, firstContext.Database.CurrentTransaction!.GetDbTransaction().IsolationLevel);
            firstEntered.SetResult();
            await releaseFirst.Task;
            return Result.Success();
        });
        await firstEntered.Task;
        Task<Result> second = productRunner.ExecuteAsync(_ => {
            Assert.Equal(IsolationLevel.Serializable, secondContext.Database.CurrentTransaction!.GetDbTransaction().IsolationLevel);
            secondEntered.SetResult();
            return Task.FromResult(Result.Success());
        });

        try {
            await secondEntered.Task.WaitAsync(TimeSpan.FromSeconds(10));
            Assert.False(first.IsCompleted);
        } finally {
            releaseFirst.TrySetResult();
        }
        await Task.WhenAll(first, second);
        Assert.True(secondEntered.Task.IsCompletedSuccessfully);
    }

    [RequiresDockerPerformanceFact]
    public async Task GetPagedAsync_FirstOwnedPage_StaysWithinLatencyBudget() {
        await using FoodDiaryDbContext context = await databaseFixture.CreateDbContextAsync();
        var user = User.Create($"recipes-perf-{Guid.NewGuid():N}@example.com", "hash");
        context.Users.Add(user);
        await context.SaveChangesAsync();

        Recipe[] recipes = [.. Enumerable.Range(0, PerformanceSeedCount)
            .Select(index => Recipe.Create(
                user.Id,
                string.Create(CultureInfo.InvariantCulture, $"Perf Recipe {index:D4}"),
                servings: 2,
                description: string.Create(CultureInfo.InvariantCulture, $"Description {index:D4}")))];

        context.Recipes.AddRange(recipes);
        await context.SaveChangesAsync();

        var readService = new RecipeOverviewReadService(context);

        _ = await readService.GetPagedAsync(
            user.Id,
            includePublic: false,
            page: 1,
            limit: 25,
            filters: new RecipeQueryFilters(Search: null));

        var stopwatch = Stopwatch.StartNew();
        (IReadOnlyList<RecipeOverviewReadItem>? items, int totalItems) = await readService.GetPagedAsync(
            user.Id,
            includePublic: false,
            page: 1,
            limit: 25,
            filters: new RecipeQueryFilters(Search: null));
        stopwatch.Stop();

        Assert.Equal(PerformanceSeedCount, totalItems);
        Assert.Equal(25, items.Count);
        Assert.True(
            stopwatch.Elapsed <= FirstPageLatencyBudget,
            string.Create(CultureInfo.InvariantCulture, $"Expected RecipeOverviewReadService.GetPagedAsync first page to stay within {FirstPageLatencyBudget.TotalMilliseconds} ms on seeded PostgreSQL data, but observed {stopwatch.Elapsed.TotalMilliseconds:F1} ms."));
    }

    [RequiresDockerFact]
    public async Task FavoriteRecipeRepository_WithRecipeStepsAndIngredients_DoesNotUseSingleQueryMultipleCollectionInclude() {
        string connectionString = await databaseFixture.CreateIsolatedDatabaseAsync();
        DbContextOptions<FoodDiaryDbContext> options = new DbContextOptionsBuilder<FoodDiaryDbContext>()
            .UseNpgsql(connectionString)
            .ConfigureWarnings(warnings => warnings.Throw(RelationalEventId.MultipleCollectionIncludeWarning))
            .Options;

        await using var context = new FoodDiaryDbContext(options);
        await context.Database.MigrateAsync();

        var user = User.Create($"favorite-recipes-{Guid.NewGuid():N}@example.com", "hash");
        var product = Product.Create(
            user.Id,
            "Rice",
            MeasurementUnit.G,
            baseAmount: 100,
            defaultPortionAmount: 100,
            caloriesPerBase: 130,
            proteinsPerBase: 2.7,
            fatsPerBase: 0.3,
            carbsPerBase: 28,
            fiberPerBase: 0.4,
            alcoholPerBase: 0);
        var recipe = Recipe.Create(user.Id, "Rice bowl", servings: 2);
        recipe.AddStep(1, "Cook rice").AddProductIngredient(product.Id, ProductUnitQuantity.FromUnits(100));
        context.Users.Add(user);
        context.Products.Add(product);
        context.Recipes.Add(recipe);
        await context.SaveChangesAsync();

        var repository = new FavoriteRecipeRepository(context.FavoriteRecipes, new FavoriteRecipeQuery(context));
        FavoriteRecipe favorite = await repository.AddAsync(FavoriteRecipe.Create(user.Id, recipe.Id, "Dinner"));
        await context.SaveChangesAsync();

        FavoriteRecipe? byId = await repository.GetByIdAsync(favorite.Id, user.Id);
        IReadOnlyList<FavoriteRecipe> all = await repository.GetAllAsync(user.Id);

        Assert.NotNull(byId);
        Assert.Equal(favorite.Id, Assert.Single(all).Id);
    }

    [RequiresDockerFact]
    public async Task FavoriteRecipeServing_UsesTheCurrentDetailRevisionAndPreservesUnknownNutrients() {
        await using FoodDiaryDbContext context = await databaseFixture.CreateDbContextAsync();
        var owner = User.Create($"portion-{Guid.NewGuid():N}@example.com", "hash");
        var author = User.Create($"author-{Guid.NewGuid():N}@example.com", "hash");
        var recipe = Recipe.Create(author.Id, "Public soup", 2, visibility: Visibility.Public);
        recipe.SetCookedWeight(420);
        var privateProduct = Product.Create(author.Id, "Private ingredient", MeasurementUnit.G,
            100, 100, 130, 2, 1, 29, 0, 0, visibility: Visibility.Private, unknownNutrients: ProductNutrient.Fiber);
        recipe.AddStep(1, "Cook").AddProductIngredient(privateProduct.Id, ProductUnitQuantity.FromUnits(200));
        context.Users.AddRange(owner, author);
        context.Products.Add(privateProduct);
        context.Recipes.Add(recipe);
        var favorite = FavoriteRecipe.Create(owner.Id, recipe.Id);
        context.FavoriteRecipes.AddRange(favorite, FavoriteRecipe.Create(author.Id, recipe.Id));
        await context.SaveChangesAsync();
        var details = new RecipeOverviewReadService(context);
        RecipeOverviewReadItem item = (await details.GetByIdsWithUsageAsync([recipe.Id], owner.Id, includePublic: true))[recipe.Id];
        favorite.UpdatePreferredServings(RecipeServingQuantity.FromServings(1.25), item.ServingRevision);
        await context.SaveChangesAsync();
        var query = new FavoriteRecipeQuery(context);
        FavoriteRecipeReadModel saved = Assert.Single((await query.GetPageReadModelsAsync(owner.Id, 1, 10, search: null)).Items);
        Assert.Equal(item.ServingRevision, saved.ServingRevision);
        Assert.Equal(1.25, saved.PreferredServings);
        Assert.Equal(420, saved.CookedWeightGrams);
        Assert.Equal(260, saved.TotalCalories);
        Assert.Equal(4, saved.TotalProteins);
        Assert.Equal("fiberPerBase", Assert.Single(saved.UnknownNutrients));
        Assert.Empty(saved.IngredientNames);
        Assert.Equal(favorite.Id.Value, Assert.Single(await query.GetLinksAsync(owner.Id, [recipe.Id])).Id);

        recipe.SetCookedWeight(500);
        await context.SaveChangesAsync();
        context.ChangeTracker.Clear();
        FavoriteRecipeReadModel changed = Assert.Single((await query.GetPageReadModelsAsync(owner.Id, 1, 10, search: null)).Items);
        Assert.Null(changed.PreferredServings);
        Assert.NotEqual(saved.ServingRevision, changed.ServingRevision, StringComparer.Ordinal);
        Assert.Empty(context.ChangeTracker.Entries());
    }

    [RequiresDockerFact]
    public async Task FavoriteRecipePage_PreservesVisibilitySearchPagingAndStepImages() {
        await using FoodDiaryDbContext context = await databaseFixture.CreateDbContextAsync();
        var owner = User.Create($"favorite-page-{Guid.NewGuid():N}@example.com", "hash");
        var other = User.Create($"favorite-other-{Guid.NewGuid():N}@example.com", "hash");
        var product = Product.Create(owner.Id, "Rice_100%", MeasurementUnit.G, 100, 100, 130, 2.7, 0.3, 28, 0.4, 0);
        var first = Recipe.Create(owner.Id, "First bowl", 2);
        first.SetManualNutrition(500, 20, 10, 30, 7.5, 0);
        first.AddStep(2, "Serve", imageUrl: "https://example.com/second.jpg");
        first.AddStep(1, "Cook", imageUrl: "https://example.com/first.jpg").AddProductIngredient(product.Id, ProductUnitQuantity.FromUnits(100));
        var second = Recipe.Create(other.Id, "Public bowl", 1, visibility: Visibility.Public);
        var hidden = Recipe.Create(other.Id, "Private bowl", 1, visibility: Visibility.Private);
        var privateProduct = Product.Create(other.Id, "Hidden ingredient", MeasurementUnit.G, 100, 100, 100, 1, 1, 1, 1, 0, visibility: Visibility.Private);
        second.AddStep(1, "Mix").AddProductIngredient(privateProduct.Id, ProductUnitQuantity.FromUnits(100));
        context.Products.Add(privateProduct);
        context.Users.AddRange(owner, other);
        context.Products.Add(product);
        context.Recipes.AddRange(first, second, hidden);
        context.FavoriteRecipes.AddRange(FavoriteRecipe.Create(owner.Id, first.Id, "Dinner"),
            FavoriteRecipe.Create(owner.Id, second.Id), FavoriteRecipe.Create(owner.Id, hidden.Id), FavoriteRecipe.Create(other.Id, first.Id));
        await context.SaveChangesAsync();
        context.ChangeTracker.Clear();
        var query = new FavoriteRecipeQuery(context);
        Assert.Empty(await query.GetByRecipeIdsReadModelsAsync(owner.Id, []));
        (IReadOnlyList<FavoriteRecipeReadModel> pageOne, int total) = await query.GetPageReadModelsAsync(owner.Id, 1, 1, search: null);
        (IReadOnlyList<FavoriteRecipeReadModel> pageTwo, _) = await query.GetPageReadModelsAsync(owner.Id, 2, 1, search: null);
        Assert.Equal(2, total);
        Assert.NotEqual(Assert.Single(pageOne).Id, Assert.Single(pageTwo).Id);
        (IReadOnlyList<FavoriteRecipeReadModel> matched, int matchedTotal) = await query.GetPageReadModelsAsync(owner.Id, 1, 10, " rice_100% ");
        FavoriteRecipeReadModel match = Assert.Single(matched);
        Assert.Equal(1, matchedTotal);
        Assert.Equal(first.Id.Value, match.RecipeId);
        Assert.Equal("https://example.com/first.jpg", match.ImageUrl);
        Assert.Equal(7.5, match.TotalFiber);
        Assert.Equal(new[] { "Rice_100%" }, match.IngredientNames);
        (IReadOnlyList<FavoriteRecipeReadModel> empty, _) = await query.GetPageReadModelsAsync(owner.Id, 1, 10, "missing%");
        Assert.Empty(empty);
        (IReadOnlyList<FavoriteRecipeReadModel> preview, int countOnly) = await query.GetPageReadModelsAsync(owner.Id, 1, 0, search: null);
        Assert.Empty(preview);
        Assert.Equal(2, countOnly);
        IReadOnlyList<FavoriteRecipeReadModel> selected = await query.GetByRecipeIdsReadModelsAsync(owner.Id, [first.Id, hidden.Id]);
        Assert.Equal(first.Id.Value, Assert.Single(selected).RecipeId);
        (IReadOnlyList<FavoriteRecipeReadModel> hiddenIngredient, _) = await query.GetPageReadModelsAsync(owner.Id, 1, 10, "Hidden ingredient");
        Assert.Empty(hiddenIngredient);
        IReadOnlyList<FavoriteRecipeReadModel> publicRecipe = await query.GetByRecipeIdsReadModelsAsync(owner.Id, [second.Id]);
        Assert.Empty(Assert.Single(publicRecipe).IngredientNames);
        Assert.Empty(context.ChangeTracker.Entries());
    }

    private static async Task<IReadOnlyList<RecipeId>> GetRecipeIdsAsync(
        RecipeOverviewReadService readService,
        UserId userId,
        RecipeQueryFilters filters) {
        (IReadOnlyList<RecipeOverviewReadItem> items, int _) = await readService.GetPagedAsync(
            userId,
            includePublic: false,
            page: 1,
            limit: 50,
            filters: filters).ConfigureAwait(false);

        return [.. items.Select(item => item.Id)];
    }

    private static async Task<(Recipe QuickSaladWithImage, Recipe LongSaladNoImage, Recipe QuickSoupNoImage)> SeedRecipeFiltersAsync(
        FoodDiaryDbContext context,
        UserId userId) {
        var quickSaladWithImage = Recipe.Create(
            userId,
            "Quick salad",
            servings: 2,
            category: "salads",
            imageUrl: "https://cdn.example.com/salad.webp",
            prepTime: 10,
            cookTime: 0);
        quickSaladWithImage.ApplyComputedNutrition(180, 6, 9, 20, 6, 0);

        var longSaladNoImage = Recipe.Create(userId, "Roasted salad", servings: 2, category: "salads", prepTime: 20, cookTime: 45);
        longSaladNoImage.ApplyComputedNutrition(520, 18, 31, 42, 8, 0);

        var quickSoupNoImage = Recipe.Create(userId, "Tomato soup", servings: 4, category: "soups", prepTime: 5, cookTime: 20);
        quickSoupNoImage.ApplyComputedNutrition(240, 7, 6, 40, 7, 0);

        context.Recipes.AddRange(quickSaladWithImage, longSaladNoImage, quickSoupNoImage);
        await context.SaveChangesAsync().ConfigureAwait(false);
        return (quickSaladWithImage, longSaladNoImage, quickSoupNoImage);
    }

    private static void AssertIds(IReadOnlyCollection<RecipeId> expected, IReadOnlyCollection<RecipeId> actual) =>
        Assert.Equal(
            [.. expected.Select(id => id.Value).Order()],
            [.. actual.Select(id => id.Value).Order()]);

}
