using FoodDiary.Modules.Users.Domain.Contracts.ValueObjects;
using FoodDiary.Modules.Recipes.Application.Mappings;
using FoodDiary.Modules.RecentItems.Application.Queries.ReadRecentRecipes;
using FoodDiary.Modules.Recipes.Domain.Contracts.ValueObjects.Ids;
using FoodDiary.Modules.Products.Domain.Contracts.ValueObjects.Ids;
using FoodDiary.Modules.Products.Domain.Contracts.Enums;
using FoodDiary.Authentication.Contracts.Authentication.Common;
using FoodDiary.Modules.Images.Contracts.ValueObjects.Ids;
using FoodDiary.Testing;
using FoodDiary.Modules.Favorites.Application.FavoriteRecipes.Queries.ReadFavoriteRecipeOverview;
using FoodDiary.Modules.Favorites.Application.FavoriteRecipes.Queries.ReadRecipeFavoriteStatus;
using FoodDiary.Modules.Favorites.Domain.Contracts.ValueObjects.Ids;
using FoodDiary.Modules.Images.Service.Contracts.Models;
using FoodDiary.Domain.Primitives;
using FoodDiary.Modules.Products.Contracts.Models;
using FoodDiary.Results;
using FoodDiary.Modules.Favorites.Application.Abstractions.FavoriteRecipes.Common;
using FoodDiary.Modules.Favorites.Application.Abstractions.FavoriteRecipes.Models;
using FoodDiary.Modules.Images.Service.Contracts.Common;
using FoodDiary.Modules.Products.Contracts.Common;
using FoodDiary.Modules.Recipes.Contracts.Models;
using FoodDiary.Modules.Users.Access.Contracts.Common;
using FoodDiary.Modules.Users.Contracts.Common;
using FoodDiary.Modules.Recipes.Application.Commands.CreateRecipe;
using FoodDiary.Modules.Recipes.Application.Commands.DeleteRecipe;
using FoodDiary.Modules.Recipes.Application.Commands.DuplicateRecipe;
using FoodDiary.Modules.Recipes.Application.Commands.UpdateRecipe;
using FoodDiary.Modules.Recipes.Application.Common;
using FoodDiary.Modules.Recipes.Application.Queries.GetRecentRecipes;
using FoodDiary.Modules.Recipes.Application.Queries.GetRecipesOverview;

using FoodDiary.Modules.Recipes.Application.Abstractions.Common;
using FoodDiary.Modules.Recipes.Contracts.Common;
using FoodDiary.Modules.RecentItems.Application.Abstractions.Common;
using FoodDiary.Modules.RecentItems.Contracts.Common;
using FoodDiary.Modules.Recipes.Application.Services;
using FoodDiary.Modules.Favorites.Domain.Entities.FavoriteRecipes;
using FoodDiary.Modules.Recipes.Domain.Entities;
using FoodDiary.Modules.Users.Domain.Entities;
using FoodDiary.Modules.Users.Domain.Contracts.ValueObjects.Ids;
using FoodDiary.Modules.Recipes.Application.Models;

namespace FoodDiary.Modules.Recipes.Application.Tests.CentralRelocated;

[ExcludeFromCodeCoverage]
public partial class RecipesFeatureTests {
    private static CreateRecipeCommandHandler CreateRecipeHandler(
        IRecipeRepository repository,
        ICurrentUserAccessService currentUserAccessService,
        IImageAssetAccessService imageAssetAccessService,
        IProductMeasurementReadService productLookupService,
        IRecipeLookupService recipeLookupService,
        IUserLanguageReadService? languageReadService = null) =>
        new(
            repository,
            repository,
            currentUserAccessService,
            imageAssetAccessService,
            productLookupService,
            recipeLookupService,
            new ImmediateRecipeMutationTransactionRunner(), languageReadService ?? CreateLanguageReadService(currentUserAccessService),
            Substitute.For<IRecipeAchievementEvaluationRequest>());

    private static IUserLanguageReadService CreateLanguageReadService(ICurrentUserAccessService access) {
        IUserLanguageReadService service = Substitute.For<IUserLanguageReadService>();
        string? language = (access as StubUserRepository)?.Language;
        service.GetPreferredLanguageAsync(Arg.Any<UserId>(), Arg.Any<CancellationToken>())
            .Returns(Result.Success(LanguageCode.FromPreferred(language)));
        return service;
    }
    private static DeleteRecipeCommandHandler DeleteRecipeHandler(
        IRecipeRepository repository,
        IImageAssetCleanupService imageAssetCleanupService,
        ICurrentUserAccessService? currentUserAccessService = null) =>
        new(
            repository,
            repository,
            imageAssetCleanupService,
            currentUserAccessService ?? new StubUserRepository(User.Create("recipe-deleter@example.com", "hash")),
            new ImmediateRecipeMutationTransactionRunner());

    private static DuplicateRecipeCommandHandler DuplicateRecipeHandler(
        IRecipeRepository repository,
        ICurrentUserAccessService? currentUserAccessService = null,
        IRecipeAchievementEvaluationRequest? evaluations = null) =>
        new(
            repository,
            repository,
            repository,
            currentUserAccessService ?? new StubUserRepository(User.Create("recipe-duplicator@example.com", "hash")),
            new ImmediateRecipeMutationTransactionRunner(),
            evaluations ?? Substitute.For<IRecipeAchievementEvaluationRequest>());

    private static UpdateRecipeCommandHandler UpdateRecipeHandler(
        IRecipeRepository repository,
        IImageAssetCleanupService imageAssetCleanupService,
        ICurrentUserAccessService currentUserAccessService,
        IImageAssetAccessService imageAssetAccessService,
        IProductMeasurementReadService productLookupService,
        IRecipeLookupService recipeLookupService) =>
        new(
            repository,
            repository,
            repository,
            imageAssetCleanupService,
            currentUserAccessService,
            imageAssetAccessService,
            productLookupService,
            recipeLookupService,
            new ImmediateRecipeMutationTransactionRunner());

    [ExcludeFromCodeCoverage]
    private sealed class ImmediateRecipeMutationTransactionRunner : IRecipeMutationTransactionRunner {
        public Task FlushImageReferencesAsync(CancellationToken cancellationToken) => Task.CompletedTask;

        public Task<T> ExecuteAsync<T>(
            Func<CancellationToken, Task<T>> operation,
            CancellationToken cancellationToken = default) =>
            operation(cancellationToken);
    }

    private static GetRecipesOverviewQueryHandler CreateRecipesOverviewHandler(
        IRecipeOverviewReadService overviewReadService,
        StubRecentItemRepository recentRepository,
        StubFavoriteRecipeRepository favoriteRepository,
        ICurrentUserAccessService currentUserAccessService) =>
        new(
            overviewReadService,
            new RecentRecipeLoader(RequestTestSender.Create(new ReadRecentRecipesQueryHandler(recentRepository))),
            RequestTestSender.Create(new ReadFavoriteRecipeOverviewQueryHandler(favoriteRepository), new ReadRecipeFavoriteStatusQueryHandler(favoriteRepository)),
            currentUserAccessService,
            new TestReadSnapshot());

    private static GetRecentRecipesQueryHandler CreateRecentRecipesHandler(
        StubRecentItemRepository recentRepository,
        IRecipeOverviewReadService overviewReadService) =>
        new(new RecentRecipeLoader(RequestTestSender.Create(new ReadRecentRecipesQueryHandler(recentRepository))), overviewReadService,
            Substitute.For<ICurrentUserAccessService>(), new TestReadSnapshot());

    private static CreateRecipeCommand CreateRecipeCommand(
        Guid? userId,
        string visibility = "Private",
        Guid? imageAssetId = null,
        bool calculateNutritionAutomatically = true,
        double? manualCalories = null,
        double? manualProteins = null,
        double? manualFats = null,
        double? manualCarbs = null,
        double? manualFiber = null,
        double? manualAlcohol = null,
        IReadOnlyList<RecipeStepInput>? steps = null) {
        return new CreateRecipeCommand(
            userId,
            Name: "Soup",
            Description: null,
            Comment: null,
            Category: null,
            ImageUrl: null,
            ImageAssetId: imageAssetId,
            PrepTime: 10,
            CookTime: 20,
            Servings: 2,
            Visibility: visibility,
            CalculateNutritionAutomatically: calculateNutritionAutomatically,
            ManualCalories: manualCalories,
            ManualProteins: manualProteins,
            ManualFats: manualFats,
            ManualCarbs: manualCarbs,
            ManualFiber: manualFiber,
            ManualAlcohol: manualAlcohol,
            Steps: steps ?? []);
    }

    private static RecipeStepInput CreateRecipeCreateStep(int order, string description) {
        return new RecipeStepInput(
            Order: order,
            Description: description,
            Title: null,
            ImageUrl: null,
            ImageAssetId: null,
            Ingredients: [new RecipeIngredientInput(ProductId: Guid.NewGuid(), NestedRecipeId: null, Amount: 100)]);
    }

    private static RecipeStepInput CreateRecipeStepWithProduct(int order, string description, Guid productId) {
        return new RecipeStepInput(
            Order: order,
            Description: description,
            Title: null,
            ImageUrl: null,
            ImageAssetId: null,
            Ingredients: [new RecipeIngredientInput(ProductId: productId, NestedRecipeId: null, Amount: 100)]);
    }

    [ExcludeFromCodeCoverage]
    private sealed class FailingNonNullImageAssetAccessService(Error error) : IImageAssetAccessService {
        public Task<Result<ImageAssetReadModel?>> ResolveOptionalAsync(
            ImageAssetId? assetId,
            UserId userId,
            CancellationToken cancellationToken = default) =>
            Task.FromResult(
                assetId.HasValue
                    ? Result.Failure<ImageAssetReadModel?>(error)
                    : Result.Success<ImageAssetReadModel?>(value: null));
    }

    [ExcludeFromCodeCoverage]
    private sealed class SingleRecipeRepository(Recipe recipe, int usageCount = 0) : IRecipeRepository {
        public bool DeleteCalled { get; private set; }
        public Recipe? LastAddedRecipe { get; private set; }

        public Task<Recipe> AddAsync(Recipe recipe, CancellationToken cancellationToken = default) {
            LastAddedRecipe = recipe;
            return Task.FromResult(recipe);
        }

        public Task<Recipe?> GetByIdAsync(
            RecipeId id,
            UserId userId,
            bool includePublic = true,
            bool includeSteps = false,
            bool asTracking = false,
            CancellationToken cancellationToken = default) =>
            Task.FromResult(FindById(id, userId, includePublic));

        private Recipe? FindById(RecipeId id, UserId userId, bool includePublic) {
            if (LastAddedRecipe is not null && LastAddedRecipe.Id == id && LastAddedRecipe.UserId == userId) {
                return LastAddedRecipe;
            }

            return id == recipe.Id && (userId == recipe.UserId || (includePublic && recipe.Visibility == Visibility.Public))
                ? recipe
                : null;
        }

        public Task<IReadOnlyDictionary<RecipeId, Recipe>> GetByIdsAsync(
            IEnumerable<RecipeId> ids,
            UserId userId,
            bool includePublic = true,
            CancellationToken cancellationToken = default) => throw new NotSupportedException();

        public Task<int> GetUsageCountAsync(
            RecipeId id,
            UserId userId,
            bool includePublic = true,
            CancellationToken cancellationToken = default) =>
            Task.FromResult(usageCount);

        public Task UpdateAsync(Recipe recipe, CancellationToken cancellationToken = default) => Task.CompletedTask;

        public Task DeleteAsync(Recipe recipe, CancellationToken cancellationToken = default) {
            DeleteCalled = true;
            return Task.CompletedTask;
        }

        public Task UpdateNutritionAsync(Recipe recipe, CancellationToken cancellationToken = default) =>
            throw new NotSupportedException();

    }

    [ExcludeFromCodeCoverage]
    private sealed class SingleRecipeRepositoryForCreate : IRecipeRepository {
        public Recipe? LastAddedRecipe { get; private set; }

        public Task<Recipe> AddAsync(Recipe recipe, CancellationToken cancellationToken = default) {
            LastAddedRecipe = recipe;
            return Task.FromResult(recipe);
        }

        public Task<Recipe?> GetByIdAsync(
            RecipeId id,
            UserId userId,
            bool includePublic = true,
            bool includeSteps = false,
            bool asTracking = false,
            CancellationToken cancellationToken = default) =>
            Task.FromResult<Recipe?>(LastAddedRecipe is not null && LastAddedRecipe.Id == id ? LastAddedRecipe : null);

        public Task<IReadOnlyDictionary<RecipeId, Recipe>> GetByIdsAsync(
            IEnumerable<RecipeId> ids,
            UserId userId,
            bool includePublic = true,
            CancellationToken cancellationToken = default) => throw new NotSupportedException();

        public Task<int> GetUsageCountAsync(
            RecipeId id,
            UserId userId,
            bool includePublic = true,
            CancellationToken cancellationToken = default) =>
            Task.FromResult(0);

        public Task UpdateAsync(Recipe recipe, CancellationToken cancellationToken = default) => throw new NotSupportedException();

        public Task DeleteAsync(Recipe recipe, CancellationToken cancellationToken = default) => throw new NotSupportedException();

        public Task UpdateNutritionAsync(Recipe recipe, CancellationToken cancellationToken = default) => Task.CompletedTask;

    }

    [ExcludeFromCodeCoverage]
    private sealed class OverviewRecipeReadService(
        IReadOnlyList<(Recipe Recipe, int UsageCount)>? pagedItems = null,
        IReadOnlyDictionary<RecipeId, (Recipe Recipe, int UsageCount)>? recipesByIdWithUsage = null) : IRecipeOverviewReadService {

        private readonly IReadOnlyList<(Recipe Recipe, int UsageCount)> _pagedItems = pagedItems ?? [];
        private readonly IReadOnlyDictionary<RecipeId, (Recipe Recipe, int UsageCount)> _recipesByIdWithUsage = recipesByIdWithUsage ?? new Dictionary<RecipeId, (Recipe Recipe, int UsageCount)>();

        public Task<int> CountOwnedAsync(UserId userId, CancellationToken cancellationToken = default) =>
            Task.FromResult(_pagedItems.Count(item => item.Recipe.UserId == userId));

        public Task<(IReadOnlyList<RecipeOverviewReadItem> Items, int TotalItems)> GetPagedAsync(
            UserId userId,
            bool includePublic,
            int page,
            int limit,
            RecipeQueryFilters filters,
            CancellationToken cancellationToken = default) {
            if (filters.RecentIds is not { } ids) {
                return Task.FromResult(((IReadOnlyList<RecipeOverviewReadItem>)[.. _pagedItems.Select(item => ToReadItem(item.Recipe, item.UsageCount, userId))], _pagedItems.Count));
            }
            IEnumerable<(Recipe Recipe, int UsageCount)> candidates = ids.Where(_recipesByIdWithUsage.ContainsKey).Select(id => _recipesByIdWithUsage[id]);
            RecipeOverviewReadItem[] items = [.. candidates.Select(item => ToReadItem(item.Recipe, item.UsageCount, userId))
                .Where(item => item.UserId == userId || (includePublic && item.Visibility == Visibility.Public))
                .Where(item => filters.HasImage is null || filters.HasImage == (item.ImageUrl != null || item.ImageAssetId != null))
                .Where(item => filters.MaxTotalTime is null || ((item.PrepTime.HasValue || item.CookTime.HasValue) &&
                    (long)(item.PrepTime ?? 0) + (item.CookTime ?? 0) <= filters.MaxTotalTime))];
            IReadOnlyList<RecipeOverviewReadItem> rows = [.. items.Skip((page - 1) * limit).Take(limit)];
            return Task.FromResult((rows, items.Length));
        }

        public Task<IReadOnlyDictionary<RecipeId, RecipeOverviewReadItem>> GetByIdsWithUsageAsync(
            IEnumerable<RecipeId> ids,
            UserId userId,
            bool includePublic = true,
            CancellationToken cancellationToken = default) {
            var idSet = ids.ToHashSet();
            var filtered = _recipesByIdWithUsage
                .Where(pair => idSet.Contains(pair.Key))
                .ToDictionary(pair => pair.Key, pair => ToReadItem(pair.Value.Recipe, pair.Value.UsageCount, userId));
            return Task.FromResult<IReadOnlyDictionary<RecipeId, RecipeOverviewReadItem>>(filtered);
        }

        public Task<(IReadOnlyList<RecipeOverviewReadItem> Items, int TotalItems)> GetExplorePagedAsync(
            UserId currentUserId,
            int page,
            int limit,
            string? search,
            string? category,
            int? maxPrepTime,
            string sortBy,
            CancellationToken cancellationToken = default) =>
            Task.FromResult(((IReadOnlyList<RecipeOverviewReadItem>)[.. _pagedItems.Select(item => ToReadItem(item.Recipe, item.UsageCount, currentUserId))], _pagedItems.Count));

        private static RecipeOverviewReadItem ToReadItem(Recipe recipe, int usageCount, UserId userId) {
            RecipeModel model = recipe.ToModel(usageCount, recipe.UserId == userId);
            return new RecipeOverviewReadItem(
                recipe.Id,
                recipe.UserId,
                model.Name,
                model.Description,
                model.Comment,
                model.Category,
                model.ImageUrl,
                recipe.ImageAssetId,
                model.PrepTime,
                model.CookTime,
                model.Servings,
                model.TotalCalories,
                model.TotalProteins,
                model.TotalFats,
                model.TotalCarbs,
                model.TotalFiber,
                model.TotalAlcohol,
                model.IsNutritionAutoCalculated,
                model.ManualCalories,
                model.ManualProteins,
                model.ManualFats,
                model.ManualCarbs,
                model.ManualFiber,
                model.ManualAlcohol,
                recipe.Visibility,
                model.UsageCount,
                model.CreatedAt,
                model.IsOwnedByCurrentUser,
                model.QualityScore,
                model.QualityGrade,
                [.. model.Steps.Select(ToReadStep)]);
        }

        private static RecipeOverviewStepReadItem ToReadStep(RecipeStepModel step) =>
            new(
                step.Id,
                step.StepNumber,
                step.Title,
                step.Instruction,
                step.ImageUrl,
                step.ImageAssetId,
                [.. step.Ingredients.Select(ToReadIngredient)]);

        private static RecipeOverviewIngredientReadItem ToReadIngredient(RecipeIngredientModel ingredient) =>
            new(
                ingredient.Id,
                ingredient.Amount,
                ingredient.ProductId,
                ingredient.ProductName,
                ingredient.ProductBaseUnit,
                ingredient.ProductBaseAmount,
                ingredient.ProductCaloriesPerBase,
                ingredient.ProductProteinsPerBase,
                ingredient.ProductFatsPerBase,
                ingredient.ProductCarbsPerBase,
                ingredient.ProductFiberPerBase,
                ingredient.ProductAlcoholPerBase,
                ingredient.NestedRecipeId,
                ingredient.NestedRecipeName,
                ingredient.NestedRecipeServings,
                ingredient.NestedRecipeTotalCalories,
                ingredient.NestedRecipeTotalProteins,
                ingredient.NestedRecipeTotalFats,
                ingredient.NestedRecipeTotalCarbs,
                ingredient.NestedRecipeTotalFiber,
                ingredient.NestedRecipeTotalAlcohol);
    }

    [ExcludeFromCodeCoverage]
    private sealed class OverviewRecipeRepository(
        IReadOnlyList<(Recipe Recipe, int UsageCount)>? pagedItems = null,
        IReadOnlyDictionary<RecipeId, (Recipe Recipe, int UsageCount)>? recipesByIdWithUsage = null) : IRecipeRepository {
        private readonly IReadOnlyList<(Recipe Recipe, int UsageCount)> _pagedItems = pagedItems ?? [];
        private readonly IReadOnlyDictionary<RecipeId, (Recipe Recipe, int UsageCount)> _recipesByIdWithUsage = recipesByIdWithUsage ?? new Dictionary<RecipeId, (Recipe Recipe, int UsageCount)>();

        public Task<Recipe> AddAsync(Recipe recipe, CancellationToken cancellationToken = default) => throw new NotSupportedException();

        public Task<Recipe?> GetByIdAsync(
            RecipeId id,
            UserId userId,
            bool includePublic = true,
            bool includeSteps = false,
            bool asTracking = false,
            CancellationToken cancellationToken = default) =>
            Task.FromResult<Recipe?>(_pagedItems.Select(x => x.Recipe).FirstOrDefault(x => x.Id == id && x.UserId == userId));

        public Task<IReadOnlyDictionary<RecipeId, Recipe>> GetByIdsAsync(
            IEnumerable<RecipeId> ids,
            UserId userId,
            bool includePublic = true,
            CancellationToken cancellationToken = default) =>
            Task.FromResult<IReadOnlyDictionary<RecipeId, Recipe>>(new Dictionary<RecipeId, Recipe>());

        public Task<int> GetUsageCountAsync(
            RecipeId id,
            UserId userId,
            bool includePublic = true,
            CancellationToken cancellationToken = default) =>
            Task.FromResult(_pagedItems.FirstOrDefault(item => item.Recipe.Id == id).UsageCount);

        public Task UpdateAsync(Recipe recipe, CancellationToken cancellationToken = default) => throw new NotSupportedException();
        public Task DeleteAsync(Recipe recipe, CancellationToken cancellationToken = default) => throw new NotSupportedException();
        public Task UpdateNutritionAsync(Recipe recipe, CancellationToken cancellationToken = default) => Task.CompletedTask;

    }

    [ExcludeFromCodeCoverage]
    private sealed class StubRecentItemRepository(IReadOnlyList<RecentRecipeUsage> recentRecipes) : IRecentItemRepository {
        public int GetRecentRecipesCallCount { get; private set; }

        public Task RegisterUsageAsync(
            UserId userId,
            IReadOnlyCollection<ProductId> productIds,
            IReadOnlyCollection<RecipeId> recipeIds,
            CancellationToken cancellationToken = default) => throw new NotSupportedException();

        public Task<IReadOnlyList<RecentProductUsage>> GetRecentProductsAsync(
            UserId userId,
            int limit,
            CancellationToken cancellationToken = default) => throw new NotSupportedException();

        public Task<IReadOnlyList<RecentRecipeUsage>> GetRecentRecipesAsync(
            UserId userId,
            int limit,
            CancellationToken cancellationToken = default) {
            GetRecentRecipesCallCount++;
            return Task.FromResult<IReadOnlyList<RecentRecipeUsage>>(recentRecipes.Take(limit).ToList());
        }
    }

    [ExcludeFromCodeCoverage]
    private sealed class StubFavoriteRecipeRepository(IReadOnlyList<FavoriteRecipe> favorites, Recipe? source = null) : IFavoriteRecipeRepository, IFavoriteRecipeQuery {
        public Task<IReadOnlyList<FavoriteRecipeLinkReadModel>> GetLinksAsync(UserId userId, IReadOnlyCollection<RecipeId> recipeIds, CancellationToken cancellationToken = default) =>
            Task.FromResult<IReadOnlyList<FavoriteRecipeLinkReadModel>>([.. favorites.Where(item => item.UserId == userId && recipeIds.Contains(item.RecipeId))
                .Select(item => new FavoriteRecipeLinkReadModel(item.Id.Value, item.RecipeId.Value, item.PreferredServings, item.PreferredServingRevision))]);

        public Task<FavoriteRecipe> AddAsync(FavoriteRecipe favorite, CancellationToken cancellationToken = default) => throw new NotSupportedException();
        public Task DeleteAsync(FavoriteRecipe favorite, CancellationToken cancellationToken = default) => throw new NotSupportedException();
        public Task<FavoriteRecipe?> GetByIdAsync(FavoriteRecipeId id, UserId userId, bool asTracking = false, CancellationToken cancellationToken = default) => throw new NotSupportedException();
        public Task<FavoriteRecipe?> GetByRecipeIdAsync(RecipeId recipeId, UserId userId, CancellationToken cancellationToken = default) => throw new NotSupportedException();
        public Task<bool> ExistsByRecipeIdAsync(RecipeId recipeId, UserId userId, CancellationToken cancellationToken = default) => throw new NotSupportedException();
        public Task<IReadOnlyDictionary<RecipeId, FavoriteRecipe>> GetByRecipeIdsAsync(UserId userId, IReadOnlyCollection<RecipeId> recipeIds, CancellationToken cancellationToken = default) =>
            Task.FromResult<IReadOnlyDictionary<RecipeId, FavoriteRecipe>>(favorites.Where(f => recipeIds.Contains(f.RecipeId)).ToDictionary(f => f.RecipeId));
        public Task<IReadOnlyList<FavoriteRecipe>> GetAllAsync(UserId userId, CancellationToken cancellationToken = default) =>
            Task.FromResult(favorites);
        public Task<IReadOnlyList<FavoriteRecipeReadModel>> GetAllReadModelsAsync(UserId userId, CancellationToken cancellationToken = default) =>
            Task.FromResult<IReadOnlyList<FavoriteRecipeReadModel>>([.. favorites.Select(ToReadModel)]);

        public Task<(IReadOnlyList<FavoriteRecipeReadModel> Items, int Total)> GetPageReadModelsAsync(UserId userId, int page, int limit, string? search, CancellationToken cancellationToken = default) =>
            Task.FromResult<(IReadOnlyList<FavoriteRecipeReadModel>, int)>((favorites.Skip((page - 1) * limit).Take(limit).Select(ToReadModel).ToArray(), favorites.Count));
        public Task<IReadOnlyList<FavoriteRecipeReadModel>> GetByRecipeIdsReadModelsAsync(UserId userId, IReadOnlyCollection<RecipeId> recipeIds, CancellationToken cancellationToken = default) =>
            Task.FromResult<IReadOnlyList<FavoriteRecipeReadModel>>(favorites.Where(item => recipeIds.Contains(item.RecipeId)).Select(ToReadModel).ToArray());
        public Task<IReadOnlyList<FavoriteRecipeId>> GetAccessibleIdsAsync(UserId userId, FavoriteRecipeId? favoriteId = null, IReadOnlyCollection<RecipeId>? sourceIds = null, CancellationToken cancellationToken = default) => throw new NotSupportedException();

        private FavoriteRecipeReadModel ToReadModel(FavoriteRecipe favorite) =>
            new(
                favorite.Id.Value,
                favorite.RecipeId.Value,
                favorite.Name,
                favorite.CreatedAtUtc,
                source!.Name,
                source!.ImageUrl,
                source!.TotalCalories ?? source!.ManualCalories,
                source!.Servings,
                source!.PrepTime,
                source!.CookTime,
                source!.Steps.Sum(step => step.Ingredients.Count));
    }

    [ExcludeFromCodeCoverage]
    private sealed class RecordingCleanupService(string? errorCode = null) : IImageAssetCleanupService {
        public List<ImageAssetId> RequestedAssetIds { get; } = [];

        public Task<DeleteImageAssetResult> DeleteIfUnusedAsync(ImageAssetId assetId, CancellationToken cancellationToken = default) {
            RequestedAssetIds.Add(assetId);
            return Task.FromResult(errorCode is null
                ? DeleteImageAssetResult.Success
                : new DeleteImageAssetResult.Refused(errorCode));
        }

    }

    [ExcludeFromCodeCoverage]
    private sealed class AllowAllProductLookupService : IProductMeasurementReadService {
        public Task<IReadOnlyDictionary<ProductId, ProductMeasurementSnapshot>> GetAccessibleByIdsAsync(
            IEnumerable<ProductId> ids,
            UserId userId,
            CancellationToken cancellationToken = default) =>
            Task.FromResult<IReadOnlyDictionary<ProductId, ProductMeasurementSnapshot>>(
                ids.Distinct().ToDictionary(id => id, id => new ProductMeasurementSnapshot(id, MeasurementUnit.G, 0)));
    }

    [ExcludeFromCodeCoverage]
    private sealed class EmptyProductLookupService : IProductMeasurementReadService {
        public Task<IReadOnlyDictionary<ProductId, ProductMeasurementSnapshot>> GetAccessibleByIdsAsync(
            IEnumerable<ProductId> ids,
            UserId userId,
            CancellationToken cancellationToken = default) =>
            Task.FromResult<IReadOnlyDictionary<ProductId, ProductMeasurementSnapshot>>(new Dictionary<ProductId, ProductMeasurementSnapshot>());
    }

    [ExcludeFromCodeCoverage]
    private sealed class AllowAllRecipeLookupService : IRecipeLookupService {
        public Task<IReadOnlyDictionary<RecipeId, RecipeOverviewReadItem>> GetAccessibleByIdsAsync(
            IEnumerable<RecipeId> ids,
            UserId userId,
            CancellationToken cancellationToken = default) =>
            Task.FromResult<IReadOnlyDictionary<RecipeId, RecipeOverviewReadItem>>(
                ids.Distinct().ToDictionary(id => id, id => TestRecipeOverview.From(CreateNestedRecipe(userId, id), userId)));
    }

    [ExcludeFromCodeCoverage]
    private sealed class EmptyRecipeLookupService : IRecipeLookupService {
        public Task<IReadOnlyDictionary<RecipeId, RecipeOverviewReadItem>> GetAccessibleByIdsAsync(
            IEnumerable<RecipeId> ids,
            UserId userId,
            CancellationToken cancellationToken = default) =>
            Task.FromResult<IReadOnlyDictionary<RecipeId, RecipeOverviewReadItem>>(new Dictionary<RecipeId, RecipeOverviewReadItem>());
    }

    private static Recipe CreateNestedRecipe(UserId userId, RecipeId recipeId) {
        var recipe = Recipe.Create(userId, "Nested", servings: 1);
        typeof(Recipe)
            .GetProperty(nameof(Recipe.Id))!
            .SetValue(recipe, recipeId);
        return recipe;
    }

    [ExcludeFromCodeCoverage]
    private sealed class RecordingRecipeNutritionRepository : IRecipeRepository {
        public int UpdateNutritionCallCount { get; private set; }

        public Task<Recipe> AddAsync(Recipe recipe, CancellationToken cancellationToken = default) =>
            throw new NotSupportedException();

        public Task<Recipe?> GetByIdAsync(
            RecipeId id,
            UserId userId,
            bool includePublic = true,
            bool includeSteps = false,
            bool asTracking = false,
            CancellationToken cancellationToken = default) =>
            throw new NotSupportedException();

        public Task<IReadOnlyDictionary<RecipeId, Recipe>> GetByIdsAsync(
            IEnumerable<RecipeId> ids,
            UserId userId,
            bool includePublic = true,
            CancellationToken cancellationToken = default) =>
            throw new NotSupportedException();

        public Task<int> GetUsageCountAsync(
            RecipeId id,
            UserId userId,
            bool includePublic = true,
            CancellationToken cancellationToken = default) =>
            throw new NotSupportedException();

        public Task UpdateAsync(Recipe recipe, CancellationToken cancellationToken = default) =>
            throw new NotSupportedException();

        public Task DeleteAsync(Recipe recipe, CancellationToken cancellationToken = default) =>
            throw new NotSupportedException();

        public Task UpdateNutritionAsync(Recipe recipe, CancellationToken cancellationToken = default) {
            UpdateNutritionCallCount++;
            return Task.CompletedTask;
        }

    }

    [ExcludeFromCodeCoverage]
    private sealed class StubUserRepository(User user) : ICurrentUserAccessService {
        public string? Language => user.Language;
        public Task<Error?> EnsureCanAccessAsync(UserId userId, CancellationToken cancellationToken = default) {
            Error? error = user switch {
                { DeletedAt: not null } => UserAuthenticationErrors.AccountDeleted,
                { IsActive: false } => AuthenticationErrors.InvalidToken,
                _ => null,
            };
            return Task.FromResult(error);
        }
    }

}
