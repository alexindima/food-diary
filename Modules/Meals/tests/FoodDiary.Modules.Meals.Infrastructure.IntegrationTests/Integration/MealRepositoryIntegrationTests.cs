using FoodDiary.Domain.Primitives;
using FoodDiary.Modules.Images.Domain.Entities.Assets;
using FoodDiary.Modules.Recipes.Domain.Entities;
using System.Globalization;
using FoodDiary.Modules.Recipes.Domain.Contracts.ValueObjects;
using FoodDiary.Modules.Products.Domain.Contracts.ValueObjects;
using FoodDiary.Modules.Products.Domain.Contracts.Enums;
using FoodDiary.Infrastructure.IntegrationTests.Integration;
using FoodDiary.Modules.Meals.Infrastructure.Persistence.Meals;
using FoodDiary.Modules.Meals.Application.Abstractions.Models;
using FoodDiary.Modules.Meals.Domain.ValueObjects;
using FoodDiary.Modules.Meals.Domain.Contracts.ValueObjects.Ids;
using FoodDiary.Modules.Meals.Domain.Contracts.Enums;
using FoodDiary.ReadModel.Composition.Meals;
using FoodDiary.Modules.Products.Infrastructure.Persistence.Products;
using FoodDiary.Modules.Meals.Contracts.Models;
using FoodDiary.Modules.Meals.Domain.Entities;
using FoodDiary.Modules.Products.Domain.Entities;
using FoodDiary.Modules.Users.Domain.Entities;
using FoodDiary.Modules.Users.Domain.Contracts.ValueObjects.Ids;
using FoodDiary.Modules.Meals.Contracts.Common;
using FoodDiary.Infrastructure.Persistence;
using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Metadata;

namespace FoodDiary.Modules.Meals.Infrastructure.IntegrationTests.Integration;

[Collection(PostgresDatabaseCollection.Name)]
[ExcludeFromCodeCoverage]
public sealed class MealRepositoryIntegrationTests(PostgresDatabaseFixture databaseFixture) {
    [RequiresDockerFact]
    public async Task LegacyManualReferences_DoNotExposeForeignPrivateMetadataThroughEitherReader() {
        await using FoodDiaryDbContext context = await databaseFixture.CreateDbContextAsync();
        var owner = User.Create($"legacy-owner-{Guid.NewGuid():N}@example.com", "hash");
        var attacker = User.Create($"legacy-attacker-{Guid.NewGuid():N}@example.com", "hash");
        var product = Product.Create(owner.Id, "Private product", MeasurementUnit.G, 100, 100, 120, 3, 1, 20, 2, 0);
        product.ChangeVisibility(Visibility.Private);
        var recipe = Recipe.Create(owner.Id, "Private recipe", 2);
        recipe.ChangeVisibility(Visibility.Private);
        recipe.SetManualNutrition(600, 20, 30, 50, 5, 0);
        var meal = Meal.Create(attacker.Id, DateTime.UtcNow);
        meal.AddProduct(product.Id, ProductUnitQuantity.FromUnits(100));
        meal.AddRecipe(recipe.Id, RecipeServingQuantity.FromServings(1));
        context.AddRange(owner, attacker, product, recipe, meal);
        await context.SaveChangesAsync();
        context.ChangeTracker.Clear();
        var repository = new MealRepository(context.Meals, new ProductSnapshotReadService(context.Products), new MealSourceSnapshotQuery(context));
        MealProjectionReadModel projection = (await repository.GetByIdMealProjectionAsync(meal.Id, attacker.Id))!;
        Assert.All(projection.Items, item => {
            Assert.Null(item.ProductName);
            Assert.Null(item.ProductCaloriesPerBase);
            Assert.Null(item.RecipeName);
            Assert.Null(item.RecipeTotalCalories);
        });
        MealDiaryPage? diary = await repository.GetDiaryPageAsync(attacker.Id, 1, 1,
            new MealQueryFilters(DateFrom: null, DateTo: null), search: null, TimeZoneInfo.Utc, CancellationToken.None);
        Assert.All(Assert.Single(Assert.IsType<MealDiaryPage>(diary).Items).Items, item => {
            Assert.Null(item.RecipeName);
            Assert.Null(item.RecipeTotalGrams);
            Assert.Null(item.RecipeTotalCalories);
        });
        var display = new MealItemDisplayReadService(context);
        IReadOnlyList<MealItemDisplayReadModel> displayed = await display.GetByMealIdsAsync(attacker.Id, [meal.Id]);
        Assert.All(displayed, item => {
            Assert.Null(item.ProductName);
            Assert.Null(item.ProductCaloriesPerBase);
            Assert.Null(item.RecipeName);
        });
    }

    [RequiresDockerFact]
    public async Task Projection_LoadsAiImageAndLegacyRecipeWithoutTrackingForeignEntities() {
        await using FoodDiaryDbContext context = await databaseFixture.CreateDbContextAsync();
        var user = User.Create($"projection-{Guid.NewGuid():N}@example.com", "hash");
        var image = ImageAsset.Create(user.Id, "images/meal.jpg", "https://cdn.example.com/meal.jpg");
        var recipe = Recipe.Create(user.Id, "Legacy recipe", 2, cookedWeightGrams: 800);
        recipe.SetManualNutrition(600, 20, 30, 50, fiber: null, alcohol: null);
        var meal = Meal.Create(user.Id, DateTime.UtcNow);
        meal.AddRecipe(recipe.Id, RecipeServingQuantity.FromServings(1));
        meal.AddAiSession(image.Id, AiRecognitionSource.Photo, DateTime.UtcNow, notes: null,
            [MealAiItemData.Create("Apple", nameLocal: null, 100, "g", 52, 0.3, 0.2, 14, 2.4, 0)]);
        context.AddRange(user, image, recipe, meal);
        await context.SaveChangesAsync();
        context.ChangeTracker.Clear();

        MealProjectionReadModel? result = await new MealRepository(context.Meals, new ProductSnapshotReadService(context.Products), new MealSourceSnapshotQuery(context)).GetByIdMealProjectionAsync(meal.Id, user.Id);

        Assert.NotNull(result);
        MealItemProjectionReadModel item = Assert.Single(result.Items);
        Assert.Multiple(
            () => Assert.Equal("Legacy recipe", item.RecipeName),
            () => Assert.Null(item.RecipeTotalGrams),
            () => Assert.Equal(2, item.RecipeServings),
            () => Assert.Equal(600, item.RecipeTotalCalories),
            () => Assert.Null(item.RecipeTotalFiber));
        Assert.Equal(image.Url, Assert.Single(result.AiSessions).ImageUrl);
        Assert.Empty(context.ChangeTracker.Entries());
    }
    [RequiresDockerFact]
    public async Task Diary_LegacyRecipeMatchesItsRecordedServingWithoutChangingEditorOrDifferentYields() {
        await using FoodDiaryDbContext context = await databaseFixture.CreateDbContextAsync();
        var user = User.Create($"diary-serving-{Guid.NewGuid():N}@example.com", "hash");
        var recipe = Recipe.Create(user.Id, "Soup", 3, cookedWeightGrams: 600);
        recipe.SetManualNutrition(360, 12, 12, 51, fiber: null, alcohol: 0);
        var instant = new DateTime(2026, 5, 1, 12, 0, 0, DateTimeKind.Utc);
        var legacy = Meal.Create(user.Id, instant, MealType.Lunch);
        legacy.AddRecipe(recipe.Id, RecipeServingQuantity.FromServings(0.5));
        var copy = Meal.Create(user.Id, instant.AddDays(1), MealType.Lunch);
        copy.AddRecipe(recipe.Id, RecipeServingQuantity.FromServings(0.5))
            .ApplyRecipeSnapshot("Soup", imageUrl: null, 3, 360, 12, 12, 51, totalFiber: null, 0, totalGrams: 600);
        var other = Meal.Create(user.Id, instant.AddDays(2), MealType.Lunch);
        other.AddRecipe(recipe.Id, RecipeServingQuantity.FromServings(0.5))
            .ApplyRecipeSnapshot("Soup", imageUrl: null, 3, 360, 12, 12, 51, totalFiber: null, 0, totalGrams: 900);
        context.AddRange(user, recipe, legacy, copy, other);
        await context.SaveChangesAsync();
        context.ChangeTracker.Clear();

        var repository = new MealRepository(context.Meals, new ProductSnapshotReadService(context.Products), new MealSourceSnapshotQuery(context));
        MealDiaryPage diary = Assert.IsType<MealDiaryPage>(await repository.GetDiaryPageAsync(user.Id, 1, 3,
            new MealQueryFilters(DateFrom: null, DateTo: null), search: null, TimeZoneInfo.Utc, CancellationToken.None));
        MealProjectionReadModel original = diary.Items.Single(m => m.Id == legacy.Id.Value);
        MealItemProjectionReadModel item = Assert.Single(original.Items);
        MealItemProjectionReadModel recorded = Assert.Single(diary.Items.Single(m => m.Id == copy.Id.Value).Items);
        Assert.Equal(1, item.RecipeServings);
        Assert.Equal(0.5, item.Amount);
        Assert.Equal(200, item.RecipeTotalGrams);
        Assert.Equal(120, item.RecipeTotalCalories);
        Assert.Equal(ProductNutrient.Fiber, item.UnknownNutrients);
        Assert.Equal(Serving(recorded), Serving(item));
        Assert.Equal(300, Assert.Single(diary.Items.Single(m => m.Id == other.Id.Value).Items).RecipeTotalGrams);

        MealProjectionReadModel editor = Assert.IsType<MealProjectionReadModel>(await repository.GetByIdMealProjectionAsync(legacy.Id, user.Id));
        Assert.Equal(editor.Revision, original.Revision);
        MealItemProjectionReadModel detail = Assert.Single(editor.Items);
        Assert.Equal(3, detail.RecipeServings);
        Assert.Equal(360, detail.RecipeTotalCalories);
        Assert.Null(detail.RecipeTotalGrams);
        Assert.Empty(context.ChangeTracker.Entries());

        static object Serving(MealItemProjectionReadModel row) => new {
            row.RecipeId,
            row.RecipeServings,
            row.RecipeTotalGrams,
            row.UnknownNutrients,
            row.RecipeTotalCalories,
            row.RecipeTotalProteins,
            row.RecipeTotalFats,
            row.RecipeTotalCarbs,
            row.RecipeTotalFiber,
            row.RecipeTotalAlcohol,
        };
    }

    [RequiresDockerFact]
    public async Task Projection_PreservesRecipeSnapshotOverCurrentSourceNutrition() {
        await using FoodDiaryDbContext context = await databaseFixture.CreateDbContextAsync();
        var user = User.Create($"snapshot-{Guid.NewGuid():N}@example.com", "hash");
        var recipe = Recipe.Create(user.Id, "Current recipe", 4, cookedWeightGrams: 1600);
        recipe.SetManualNutrition(1000, 40, 20, 160, 5, 0);
        var meal = Meal.Create(user.Id, DateTime.UtcNow);
        meal.AddRecipe(recipe.Id, RecipeServingQuantity.FromServings(0.75))
            .ApplyRecipeSnapshot("Saved recipe", imageUrl: null, 2, 600, 20, 30, 50, 0, 0, totalGrams: 501.5);
        context.AddRange(user, recipe, meal);
        await context.SaveChangesAsync();
        context.ChangeTracker.Clear();

        var repository = new MealRepository(context.Meals, new ProductSnapshotReadService(context.Products), new MealSourceSnapshotQuery(context));
        MealProjectionReadModel? result = await repository.GetByIdMealProjectionAsync(meal.Id, user.Id);

        Assert.NotNull(result);
        MealItemProjectionReadModel item = Assert.Single(result.Items);
        Assert.Multiple(
            () => Assert.Equal("Saved recipe", item.RecipeName),
            () => Assert.Equal(0.75, item.Amount),
            () => Assert.Equal(250.75, item.RecipeTotalGrams),
            () => Assert.Equal(1, item.RecipeServings),
            () => Assert.Equal(300, item.RecipeTotalCalories),
            () => Assert.Equal(10, item.RecipeTotalProteins));
        var display = new MealItemDisplayReadService(context);
        MealItemDisplayReadModel displayed = Assert.Single(await display.GetByMealIdsAsync(user.Id, [meal.Id]));
        Assert.Equal(250.75, displayed.RecipeTotalGrams);
        Assert.Empty(context.ChangeTracker.Entries());
    }

    [RequiresDockerFact]
    public async Task MealUser_ScalarForeignKey_RetainsSoftDeletedMealsAndCascadesOnPurge() {
        await using FoodDiaryDbContext context = await databaseFixture.CreateDbContextAsync();
        var user = User.Create($"meal-owner-{Guid.NewGuid():N}@example.com", "hash");
        var otherUser = User.Create($"meal-survivor-{Guid.NewGuid():N}@example.com", "hash");
        var product = Product.Create(otherUser.Id, "Shared apple", MeasurementUnit.G, 100, 100,
            52, 0.3, 0.2, 14, 2.4, 0);
        var meal = Meal.Create(user.Id, DateTime.UtcNow);
        MealItem item = meal.AddProduct(product.Id, ProductUnitQuantity.FromUnits(100));
        MealAiSession session = meal.AddAiSession(imageAssetId: null, AiRecognitionSource.Text, DateTime.UtcNow,
            notes: null, [MealAiItemData.Create("Apple", nameLocal: null, 100, "g", 52, 0.3, 0.2, 14, 2.4, 0)]);
        MealAiItem aiItem = Assert.Single(session.Items);
        var otherMeal = Meal.Create(otherUser.Id, DateTime.UtcNow);
        context.Users.AddRange(user, otherUser);
        context.Products.Add(product);
        context.Meals.AddRange(meal, otherMeal);
        await context.SaveChangesAsync();
        context.ChangeTracker.Clear();

        Meal loaded = await context.Meals
            .AsSplitQuery()
            .Include(entry => entry.Items)
            .Include(entry => entry.AiSessions).ThenInclude(value => value.Items)
            .SingleAsync(entry => entry.Id == meal.Id);
        Assert.Same(loaded, Assert.Single(loaded.Items).Meal);
        MealAiSession loadedSession = Assert.Single(loaded.AiSessions);
        Assert.Same(loaded, loadedSession.Meal);
        Assert.Same(loadedSession, Assert.Single(loadedSession.Items).Session);
        IForeignKey relationship = context.Model.FindEntityType(typeof(Meal))!.GetForeignKeys().Single(key => key.PrincipalEntityType.ClrType == typeof(User));
        Assert.Multiple(
            () => Assert.Equal(user.Id, loaded.UserId),
            () => Assert.Null(relationship.PrincipalToDependent),
            () => Assert.Null(relationship.DependentToPrincipal),
            () => Assert.True(relationship.IsRequired),
            () => Assert.Equal(DeleteBehavior.Cascade, relationship.DeleteBehavior),
            () => Assert.Equal("FK_Meals_Users_UserId", relationship.GetConstraintName()),
            () => Assert.Null(context.Model.FindEntityType(typeof(User))!.FindNavigation("Meals")));

        User loadedUser = await context.Users.SingleAsync(entry => entry.Id == loaded.UserId);
        loadedUser.MarkDeleted(DateTime.UtcNow);
        await context.SaveChangesAsync();
        Assert.True(await context.Meals.AnyAsync(entry => entry.Id == meal.Id));
        loadedUser.Restore();
        await context.SaveChangesAsync();
        Assert.True(await context.Meals.AnyAsync(entry => entry.Id == meal.Id));

        context.ChangeTracker.Clear();
        Assert.Equal(1, await context.Users.Where(entry => entry.Id == user.Id).ExecuteDeleteAsync());
        Assert.False(await context.Meals.AnyAsync(entry => entry.Id == meal.Id));
        Assert.False(await context.Set<MealItem>().AnyAsync(entry => entry.Id == item.Id));
        Assert.False(await context.Set<MealAiSession>().AnyAsync(entry => entry.Id == session.Id));
        Assert.False(await context.Set<MealAiItem>().AnyAsync(entry => entry.Id == aiItem.Id));
        Assert.True(await context.Meals.AnyAsync(entry => entry.Id == otherMeal.Id));
        Assert.True(await context.Products.AnyAsync(entry => entry.Id == product.Id));
    }

    [RequiresDockerFact]
    public async Task GetByIdMealProjectionAsync_WithSnapshot_PreservesNutritionAndProductType() {
        await using FoodDiaryDbContext context = await databaseFixture.CreateDbContextAsync();
        var user = User.Create($"snapshot-type-{Guid.NewGuid():N}@example.com", "hash");
        var product = Product.Create(user.Id, "Apple", MeasurementUnit.G, 100, 100,
            52, 0.3, 0.2, 14, 2.4, 0, productType: ProductType.Fruit);
        var meal = Meal.Create(user.Id, DateTime.UtcNow);
        MealItem item = meal.AddProduct(product.Id, ProductUnitQuantity.FromUnits(125.5));
        item.ApplyProductSnapshot("Original apple", imageUrl: null, MeasurementUnit.G, 100,
            40, 0.2, 0.1, 10, 2, 0);
        context.Users.Add(user);
        context.Products.Add(product);
        await context.SaveChangesAsync();

        var repository = new MealRepository(context.Meals, new ProductSnapshotReadService(context.Products), new MealSourceSnapshotQuery(context));
        await repository.AddAsync(meal);
        MealProjectionReadModel staged = await repository.ProjectStagedAsync(meal, CancellationToken.None);
        Assert.False(await context.Meals.AnyAsync(row => row.Id == meal.Id));
        await context.SaveChangesAsync();
        MealProjectionReadModel? projection = await repository.GetByIdMealProjectionAsync(meal.Id, user.Id);

        Assert.NotNull(projection);
        MealItemProjectionReadModel projected = Assert.Single(projection.Items);
        Assert.Equal(projected, Assert.Single(staged.Items));
        Assert.Equal(125.5, projected.Amount);
        Assert.Equal(ProductType.Fruit, projected.ProductType);
        Assert.Equal(40, projected.ProductCaloriesPerBase);
    }

    [RequiresDockerFact]
    public async Task GetPagedAsync_AppliesDateFilterAndKeepsPagingMetadata() {
        await using FoodDiaryDbContext context = await databaseFixture.CreateDbContextAsync();
        var user = User.Create($"meals-{Guid.NewGuid():N}@example.com", "hash");
        context.Users.Add(user);
        await context.SaveChangesAsync();

        var olderMeal = Meal.Create(
            user.Id,
            new DateTime(2026, 3, 10, 0, 0, 0, DateTimeKind.Utc));
        var newerMeal = Meal.Create(
            user.Id,
            new DateTime(2026, 3, 20, 0, 0, 0, DateTimeKind.Utc));
        var filteredOutMeal = Meal.Create(
            user.Id,
            new DateTime(2026, 2, 28, 0, 0, 0, DateTimeKind.Utc));

        context.Meals.AddRange(olderMeal, newerMeal, filteredOutMeal);
        await context.SaveChangesAsync();

        var repository = new MealRepository(context.Meals, new ProductSnapshotReadService(context.Products), new MealSourceSnapshotQuery(context));

        (IReadOnlyList<Meal>? items, int totalItems) = await repository.GetPagedAsync(
            user.Id,
            page: 1,
            limit: 1,
            filters: new MealQueryFilters(
                new DateTime(2026, 3, 1, 0, 0, 0, DateTimeKind.Utc),
                new DateTime(2026, 3, 31, 0, 0, 0, DateTimeKind.Utc)));

        Meal item = Assert.Single(items);
        Assert.Equal(2, totalItems);
        Assert.Equal(newerMeal.Id, item.Id);

        (IReadOnlyList<MealProjectionReadModel> readModels, int readModelTotalItems) = await repository.GetPagedMealProjectionsAsync(
            user.Id,
            page: 1,
            limit: 1,
            filters: new MealQueryFilters(
                new DateTime(2026, 3, 1, 0, 0, 0, DateTimeKind.Utc),
                new DateTime(2026, 3, 31, 0, 0, 0, DateTimeKind.Utc)));
        MealProjectionReadModel readModel = Assert.Single(readModels);
        Assert.Equal(2, readModelTotalItems);
        Assert.Equal(newerMeal.Id.Value, readModel.Id);

        MealProjectionReadModel? byIdReadModel = await repository.GetByIdMealProjectionAsync(newerMeal.Id, user.Id);
        Assert.NotNull(byIdReadModel);
        Assert.Equal(newerMeal.Id.Value, byIdReadModel.Id);
    }

    [RequiresDockerFact]
    public async Task GetPagedAsync_IncludesMealsThroughoutDateToDay() {
        await using FoodDiaryDbContext context = await databaseFixture.CreateDbContextAsync();
        var user = User.Create($"meals-time-{Guid.NewGuid():N}@example.com", "hash");
        context.Users.Add(user);
        await context.SaveChangesAsync();

        var morningMeal = Meal.Create(
            user.Id,
            new DateTime(2026, 5, 2, 8, 15, 0, DateTimeKind.Utc));
        var eveningMeal = Meal.Create(
            user.Id,
            new DateTime(2026, 5, 2, 21, 30, 0, DateTimeKind.Utc));
        var nextDayMeal = Meal.Create(
            user.Id,
            new DateTime(2026, 5, 3, 0, 0, 0, DateTimeKind.Utc));

        context.Meals.AddRange(morningMeal, eveningMeal, nextDayMeal);
        await context.SaveChangesAsync();

        var repository = new MealRepository(context.Meals, new ProductSnapshotReadService(context.Products), new MealSourceSnapshotQuery(context));

        (IReadOnlyList<Meal>? items, int totalItems) = await repository.GetPagedAsync(
            user.Id,
            page: 1,
            limit: 10,
            filters: new MealQueryFilters(
                new DateTime(2026, 5, 2, 0, 0, 0, DateTimeKind.Utc),
                new DateTime(2026, 5, 2, 0, 0, 0, DateTimeKind.Utc)));

        Assert.Equal(2, totalItems);
        Assert.Collection(
            items,
            item => Assert.Equal(eveningMeal.Id, item.Id),
            item => Assert.Equal(morningMeal.Id, item.Id));
    }

    [RequiresDockerFact]
    public async Task GetPagedAsync_UsesExactUtcInstantsForLocalDayBoundaries() {
        await using FoodDiaryDbContext context = await databaseFixture.CreateDbContextAsync();
        var user = User.Create($"meals-local-day-{Guid.NewGuid():N}@example.com", "hash");
        context.Users.Add(user);
        await context.SaveChangesAsync();

        var previousLocalDayMeal = Meal.Create(
            user.Id,
            new DateTime(2026, 5, 4, 18, 48, 0, DateTimeKind.Utc));
        var firstLocalDayMeal = Meal.Create(
            user.Id,
            new DateTime(2026, 5, 4, 20, 30, 0, DateTimeKind.Utc));
        var lastLocalDayMeal = Meal.Create(
            user.Id,
            new DateTime(2026, 5, 5, 19, 30, 0, DateTimeKind.Utc));
        var nextLocalDayMeal = Meal.Create(
            user.Id,
            new DateTime(2026, 5, 5, 20, 0, 0, DateTimeKind.Utc));

        context.Meals.AddRange(previousLocalDayMeal, firstLocalDayMeal, lastLocalDayMeal, nextLocalDayMeal);
        await context.SaveChangesAsync();

        var repository = new MealRepository(context.Meals, new ProductSnapshotReadService(context.Products), new MealSourceSnapshotQuery(context));

        (IReadOnlyList<Meal>? items, int totalItems) = await repository.GetPagedAsync(
            user.Id,
            page: 1,
            limit: 10,
            filters: new MealQueryFilters(
                new DateTime(2026, 5, 4, 20, 0, 0, DateTimeKind.Utc),
                new DateTime(2026, 5, 5, 19, 59, 59, 999, DateTimeKind.Utc)));

        Assert.Equal(2, totalItems);
        Assert.Collection(
            items,
            item => Assert.Equal(lastLocalDayMeal.Id, item.Id),
            item => Assert.Equal(firstLocalDayMeal.Id, item.Id));
    }

    [RequiresDockerFact]
    public async Task GetPagedAsync_AppliesStructuredFilters() {
        await using FoodDiaryDbContext context = await databaseFixture.CreateDbContextAsync();
        var user = User.Create($"meals-filters-{Guid.NewGuid():N}@example.com", "hash");
        context.Users.Add(user);
        await context.SaveChangesAsync();

        (Meal breakfastWithImage, Meal lunchWithAi, Meal dinnerNoImage) =
            await SeedMealFiltersAsync(context, user.Id);
        var repository = new MealRepository(context.Meals, new ProductSnapshotReadService(context.Products), new MealSourceSnapshotQuery(context));

        IReadOnlyList<MealId> mealTypeIds = await GetMealIdsAsync(repository, user.Id, new MealQueryFilters(
            DateFrom: null,
            DateTo: null,
            MealTypes: [MealType.Breakfast, MealType.Lunch]));
        IReadOnlyList<MealId> calorieIds = await GetMealIdsAsync(repository, user.Id, new MealQueryFilters(
            DateFrom: null,
            DateTo: null,
            CaloriesFrom: 600,
            CaloriesTo: 700));
        IReadOnlyList<MealId> withImageIds = await GetMealIdsAsync(repository, user.Id, new MealQueryFilters(
            DateFrom: null,
            DateTo: null,
            HasImage: true));
        IReadOnlyList<MealId> withoutImageIds = await GetMealIdsAsync(repository, user.Id, new MealQueryFilters(
            DateFrom: null,
            DateTo: null,
            HasImage: false));
        IReadOnlyList<MealId> withAiIds = await GetMealIdsAsync(repository, user.Id, new MealQueryFilters(
            DateFrom: null,
            DateTo: null,
            HasAiSession: true));
        IReadOnlyList<MealId> withoutAiIds = await GetMealIdsAsync(repository, user.Id, new MealQueryFilters(
            DateFrom: null,
            DateTo: null,
            HasAiSession: false));

        AssertIds([breakfastWithImage.Id, lunchWithAi.Id], mealTypeIds);
        Assert.Equal([lunchWithAi.Id], calorieIds);
        Assert.Equal([breakfastWithImage.Id], withImageIds);
        AssertIds([lunchWithAi.Id, dinnerNoImage.Id], withoutImageIds);
        Assert.Equal([lunchWithAi.Id], withAiIds);
        AssertIds([breakfastWithImage.Id, dinnerNoImage.Id], withoutAiIds);
    }

    [RequiresDockerFact]
    public async Task GetPagedAsync_OtherIncludesUntypedMealsOnlyWhenSelected() {
        await using FoodDiaryDbContext context = await databaseFixture.CreateDbContextAsync();
        var user = User.Create($"meal-types-{Guid.NewGuid():N}@example.com", "hash");
        var date = new DateTime(2026, 6, 1, 8, 0, 0, DateTimeKind.Utc);
        var untyped = Meal.Create(user.Id, date);
        var other = Meal.Create(user.Id, date.AddHours(1), MealType.Other);
        var lunch = Meal.Create(user.Id, date.AddHours(4), MealType.Lunch);
        context.AddRange(user, untyped, other, lunch);
        await context.SaveChangesAsync();
        context.ChangeTracker.Clear();

        var repository = new MealRepository(context.Meals, new ProductSnapshotReadService(context.Products), new MealSourceSnapshotQuery(context));
        var filters = new MealQueryFilters(DateFrom: null, DateTo: null, MealTypes: [MealType.Other]);
        AssertIds([untyped.Id, other.Id], await GetMealIdsAsync(repository, user.Id, filters));
        AssertIds([lunch.Id], await GetMealIdsAsync(repository, user.Id, filters with { MealTypes = [MealType.Lunch] }));
        AssertIds([untyped.Id, other.Id, lunch.Id], await GetMealIdsAsync(repository, user.Id, filters with { MealTypes = [MealType.Other, MealType.Lunch] }));
    }

    [RequiresDockerFact]
    public async Task DiaryCalorieBounds_KeepActualZeroAndManualValuesButExcludeUnknownCalories() {
        await using FoodDiaryDbContext context = await databaseFixture.CreateDbContextAsync();
        var user = User.Create($"meal-calories-{Guid.NewGuid():N}@example.com", "hash");
        var recipe = Recipe.Create(user.Id, "Saved recipe", 1);
        var date = new DateTime(2026, 6, 1, 8, 0, 0, DateTimeKind.Utc);
        Meal WithRecipe(int day, double? calories) {
            var meal = Meal.Create(user.Id, date.AddDays(day));
            meal.AddRecipe(recipe.Id, RecipeServingQuantity.FromServings(1))
                .ApplyRecipeSnapshot("Saved recipe", imageUrl: null, 1, calories, 0, 0, 0, totalFiber: null, totalAlcohol: 0);
            return meal;
        }

        Meal unknown = WithRecipe(0, calories: null);
        Meal zero = WithRecipe(1, 0);
        Meal manual = WithRecipe(2, calories: null);
        manual.ApplyNutrition(CreateManualNutrition(150));
        Meal manualZero = WithRecipe(2, calories: null);
        manualZero.ApplyNutrition(CreateManualNutrition(0));
        Meal partial = WithRecipe(3, calories: null);
        partial.AddRecipe(recipe.Id, RecipeServingQuantity.FromServings(1))
            .ApplyRecipeSnapshot("Known portion", imageUrl: null, 1, 200, 0, 0, 0, 0, 0);
        partial.ApplyNutrition(new MealNutritionUpdate(200, 0, 0, 0, 0, 0, IsAutoCalculated: true));
        context.AddRange(user, recipe, unknown, zero, manual, manualZero, partial);
        await context.SaveChangesAsync();
        context.ChangeTracker.Clear();

        var repository = new MealRepository(context.Meals, new ProductSnapshotReadService(context.Products), new MealSourceSnapshotQuery(context));
        var filters = new MealQueryFilters(DateFrom: null, DateTo: null);
        AssertIds([unknown.Id, zero.Id, manual.Id, manualZero.Id, partial.Id], await GetMealIdsAsync(repository, user.Id, filters));
        AssertIds([zero.Id, manualZero.Id], await GetMealIdsAsync(repository, user.Id, filters with { CaloriesTo = 0 }));
        AssertIds([zero.Id, manual.Id, manualZero.Id, partial.Id], await GetMealIdsAsync(repository, user.Id, filters with { CaloriesFrom = 0 }));
        AssertIds([manual.Id], await GetMealIdsAsync(repository, user.Id, filters with { CaloriesFrom = 150, CaloriesTo = 150 }));

        MealDiaryPage? page = await repository.GetDiaryPageAsync(user.Id, 1, 10, filters with { CaloriesTo = 150 },
            search: null, TimeZoneInfo.Utc, CancellationToken.None);
        Assert.NotNull(page);
        Assert.Equal(2, page.TotalItems);
        Assert.Equal(new[] { manual.Id.Value, manualZero.Id.Value, zero.Id.Value }.Order(), page.Items.Select(meal => meal.Id).Order());
    }

    [RequiresDockerFact]
    public async Task GetDistinctMealDatesAsync_ReturnsDistinctDaysForTimedMeals() {
        await using FoodDiaryDbContext context = await databaseFixture.CreateDbContextAsync();
        var user = User.Create($"meals-dates-{Guid.NewGuid():N}@example.com", "hash");
        context.Users.Add(user);
        await context.SaveChangesAsync();

        context.Meals.AddRange(
            Meal.Create(user.Id, new DateTime(2026, 5, 2, 8, 15, 0, DateTimeKind.Utc)),
            Meal.Create(user.Id, new DateTime(2026, 5, 2, 21, 30, 0, DateTimeKind.Utc)),
            Meal.Create(user.Id, new DateTime(2026, 5, 1, 12, 0, 0, DateTimeKind.Utc)));
        await context.SaveChangesAsync();

        var repository = new MealRepository(context.Meals, new ProductSnapshotReadService(context.Products), new MealSourceSnapshotQuery(context));

        IReadOnlyList<DateTime> dates = await repository.GetDistinctMealDatesAsync(
            user.Id,
            new DateTime(2026, 5, 1, 0, 0, 0, DateTimeKind.Utc),
            new DateTime(2026, 5, 2, 0, 0, 0, DateTimeKind.Utc));

        Assert.Collection(
            dates,
            date => Assert.Equal(new DateTime(2026, 5, 2, 0, 0, 0, DateTimeKind.Utc), date),
            date => Assert.Equal(new DateTime(2026, 5, 1, 0, 0, 0, DateTimeKind.Utc), date));
    }

    [RequiresDockerTheory]
    [InlineData("Asia/Tbilisi", "2026-10-10T19:23:00Z", "2026-10-10T20:17:00Z")]
    [InlineData("Asia/Kathmandu", "2026-10-10T18:00:00Z", "2026-10-10T18:30:00Z")]
    [InlineData("America/Los_Angeles", "2026-10-10T06:50:00Z", "2026-10-10T07:10:00Z")]
    public async Task GetDistinctMealDatesAsync_GroupsLocalDaysAndKeepsUserScope(string zoneId, string firstText, string secondText) {
        await using FoodDiaryDbContext context = await databaseFixture.CreateDbContextAsync();
        var user = User.Create($"local-dates-{Guid.NewGuid():N}@example.test", "hash");
        var other = User.Create($"other-dates-{Guid.NewGuid():N}@example.test", "hash");
        context.Users.AddRange(user, other);
        var first = DateTime.Parse(firstText, CultureInfo.InvariantCulture, DateTimeStyles.AdjustToUniversal | DateTimeStyles.AssumeUniversal);
        var second = DateTime.Parse(secondText, CultureInfo.InvariantCulture, DateTimeStyles.AdjustToUniversal | DateTimeStyles.AssumeUniversal);
        context.Meals.AddRange(Meal.Create(user.Id, first), Meal.Create(user.Id, second), Meal.Create(other.Id, second.AddDays(1)));
        await context.SaveChangesAsync();
        var repository = new MealRepository(context.Meals, new ProductSnapshotReadService(context.Products), new MealSourceSnapshotQuery(context));
        var zone = TimeZoneInfo.FindSystemTimeZoneById(zoneId);
        IReadOnlyList<DateTime> dates = await repository.GetDistinctMealDatesAsync(user.Id, first.AddDays(-1), second.AddDays(1), timeZone: zone);
        Assert.Equal(2, dates.Count);
        Assert.Equal(1, (dates[0] - dates[1]).Days);
        Assert.Single(await repository.GetDistinctMealDatesAsync(user.Id, first, first, timeZone: zone));
        Assert.Single(await repository.GetDistinctMealDatesAsync(user.Id, first, second));
    }

    [RequiresDockerFact]
    public async Task GetWithItemsAndProductsAsync_FindsMealsByDayWhenDateHasTime() {
        await using FoodDiaryDbContext context = await databaseFixture.CreateDbContextAsync();
        var user = User.Create($"meals-products-{Guid.NewGuid():N}@example.com", "hash");
        context.Users.Add(user);
        await context.SaveChangesAsync();

        var meal = Meal.Create(
            user.Id,
            new DateTime(2026, 5, 2, 13, 45, 0, DateTimeKind.Utc));
        var otherDayMeal = Meal.Create(
            user.Id,
            new DateTime(2026, 5, 3, 0, 0, 0, DateTimeKind.Utc));

        context.Meals.AddRange(meal, otherDayMeal);
        await context.SaveChangesAsync();

        var repository = new MealRepository(context.Meals, new ProductSnapshotReadService(context.Products), new MealSourceSnapshotQuery(context));

        IReadOnlyList<Meal> meals = await repository.GetWithItemsAndProductsAsync(
            user.Id,
            new DateTime(2026, 5, 2, 0, 0, 0, DateTimeKind.Utc));

        Meal actualMeal = Assert.Single(meals);
        Assert.Equal(meal.Id, actualMeal.Id);
    }

    [RequiresDockerFact]
    public async Task GetByPeriodAsync_IncludesAiSessionItemsForExport() {
        await using FoodDiaryDbContext context = await databaseFixture.CreateDbContextAsync();
        var user = User.Create($"meals-ai-export-{Guid.NewGuid():N}@example.com", "hash");
        context.Users.Add(user);
        await context.SaveChangesAsync();

        var meal = Meal.Create(
            user.Id,
            new DateTime(2026, 5, 4, 13, 45, 0, DateTimeKind.Utc));
        meal.AddAiSession(
            imageAssetId: null,
            AiRecognitionSource.Text,
            new DateTime(2026, 5, 4, 13, 46, 0, DateTimeKind.Utc),
            notes: null,
            [
                MealAiItemData.Create("Rice", "Ð Ð¸Ñ", 445, "g", 905, 58, 45, 66, 4, 0),
            ]);

        context.Meals.Add(meal);
        await context.SaveChangesAsync();

        var repository = new MealRepository(context.Meals, new ProductSnapshotReadService(context.Products), new MealSourceSnapshotQuery(context));

        IReadOnlyList<Meal> meals = await repository.GetByPeriodAsync(
            user.Id,
            new DateTime(2026, 5, 4, 0, 0, 0, DateTimeKind.Utc),
            new DateTime(2026, 5, 4, 23, 59, 59, DateTimeKind.Utc));

        Meal actualMeal = Assert.Single(meals);
        MealAiSession session = Assert.Single(actualMeal.AiSessions);
        MealAiItem item = Assert.Single(session.Items);
        Assert.Equal("Rice", item.NameEn);
    }

    private static MealNutritionUpdate CreateManualNutrition(double calories) =>
        new(
            TotalCalories: calories,
            TotalProteins: 1,
            TotalFats: 1,
            TotalCarbs: 1,
            TotalFiber: 0,
            TotalAlcohol: 0,
            IsAutoCalculated: false,
            ManualCalories: calories,
            ManualProteins: 1,
            ManualFats: 1,
            ManualCarbs: 1,
            ManualFiber: 0,
            ManualAlcohol: 0);

    private static async Task<IReadOnlyList<MealId>> GetMealIdsAsync(
        MealRepository repository,
        UserId userId,
        MealQueryFilters filters) {
        (IReadOnlyList<Meal> items, int _) = await repository.GetPagedAsync(
            userId,
            page: 1,
            limit: 50,
            filters: filters).ConfigureAwait(false);

        return [.. items.Select(item => item.Id)];
    }

    private static async Task<(Meal BreakfastWithImage, Meal LunchWithAi, Meal DinnerNoImage)> SeedMealFiltersAsync(
        FoodDiaryDbContext context,
        UserId userId) {
        var breakfastWithImage = Meal.Create(
            userId,
            new DateTime(2026, 6, 1, 8, 0, 0, DateTimeKind.Utc),
            MealType.Breakfast,
            imageUrl: "https://cdn.example.com/breakfast.webp");
        breakfastWithImage.ApplyNutrition(CreateManualNutrition(calories: 350));

        var lunchWithAi = Meal.Create(userId, new DateTime(2026, 6, 1, 13, 0, 0, DateTimeKind.Utc), MealType.Lunch);
        lunchWithAi.ApplyNutrition(CreateManualNutrition(calories: 650));
        lunchWithAi.AddAiSession(imageAssetId: null, AiRecognitionSource.Text, new DateTime(2026, 6, 1, 13, 5, 0, DateTimeKind.Utc), notes: null, items: []);

        var dinnerNoImage = Meal.Create(userId, new DateTime(2026, 6, 1, 19, 0, 0, DateTimeKind.Utc), MealType.Dinner);
        dinnerNoImage.ApplyNutrition(CreateManualNutrition(calories: 820));

        context.Meals.AddRange(breakfastWithImage, lunchWithAi, dinnerNoImage);
        await context.SaveChangesAsync().ConfigureAwait(false);
        return (breakfastWithImage, lunchWithAi, dinnerNoImage);
    }

    private static void AssertIds(IReadOnlyCollection<MealId> expected, IReadOnlyCollection<MealId> actual) =>
        Assert.Equal(
            [.. expected.Select(id => id.Value).Order()],
            [.. actual.Select(id => id.Value).Order()]);
}
