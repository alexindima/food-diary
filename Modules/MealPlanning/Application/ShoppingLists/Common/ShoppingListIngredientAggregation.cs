using System.Globalization;
using FoodDiary.Modules.MealPlanning.Application.Abstractions.MealPlans.Common;
using FoodDiary.Modules.MealPlanning.Application.Abstractions.MealPlans.Models;
using FoodDiary.Modules.Recipes.Domain.Contracts.ValueObjects.Ids;
using FoodDiary.Modules.Users.Domain.Contracts.ValueObjects.Ids;
using FoodDiary.Modules.MealPlanning.Application.Abstractions.ShoppingLists.Common;
using FoodDiary.Modules.MealPlanning.Domain.Entities.MealPlans;
using FoodDiary.Modules.MealPlanning.Domain.Enums;
using FoodDiary.Results;

namespace FoodDiary.Modules.MealPlanning.Application.ShoppingLists.Common;

internal sealed class ShoppingListIngredientAggregation {
    internal const int MaximumGraphQueries = 2 * MealPlanIngredientGraph.MaximumLevels;

    private readonly MealPlanIngredientBudget _budget = new();
    private readonly Dictionary<ShoppingListIngredientKey, Item> _measured = [];
    private readonly List<Item> _items = [];

    public async Task<Error?> AddPreviewAsync(IReadOnlyList<MealPlanDayReadModel> days,
        IMealPlanCompositionReader reader, UserId owner, CancellationToken cancellationToken) {
        MealPlanMealReadModel[] meals = [.. days.SelectMany(day => day.Meals.OrderBy(meal => meal.Id))];
        RecipeId[] ids = [.. meals.Select(meal => new RecipeId(meal.RecipeId)).Distinct()];
        IReadOnlyDictionary<RecipeId, MealPlanRecipeSnapshot> recipes =
            await reader.GetRecipeSnapshotsAsync(ids, owner, cancellationToken);
        foreach (MealPlanMealReadModel meal in meals) {
            if (!meal.RecipeAccessible || !recipes.TryGetValue(new RecipeId(meal.RecipeId), out MealPlanRecipeSnapshot? recipe)) {
                return MealPlanErrors.RecipeUnavailable;
            }
            if (Add(recipe, meal.Servings, cancellationToken) is { } error) {
                return error;
            }
        }
        // Match generation order so a product shared with a recipe keeps the same name and position.
        foreach (MealPlanProductReadModel product in days.SelectMany(day => day.Products.OrderBy(item => item.Id))) {
            if (AddProduct(product.Product, product.Amount, cancellationToken) is { } error) {
                return error;
            }
        }
        return null;
    }

    // Preview revisions compare the complete visible composition, independent of database row order.
    public static MealPlanRecipeSnapshot? ForReview(MealPlanRecipeSnapshot recipe) {
        if (recipe.IngredientStatus != RecipeIngredientStatus.Complete || recipe.HasHiddenIngredients) {
            return null;
        }
        return recipe with {
            Ingredients = [.. recipe.Ingredients
                .OrderBy(item => item.ProductId?.Value)
                .ThenBy(item => item.Name, StringComparer.Ordinal)
                .ThenBy(item => item.Amount)
                .ThenBy(item => item.BaseUnit)
                .ThenBy(item => item.Category, StringComparer.Ordinal)
                .ThenBy(item => item.PublishedUnit, StringComparer.Ordinal)
                .ThenBy(item => item.IsText)
                .ThenBy(item => item.AmountText, StringComparer.Ordinal)],
        };
    }

    // Publication uses the same quantities and limits, without allocating a source for every serving.
    public Error? Add(MealPlanRecipeSnapshot recipe, int servings, CancellationToken cancellationToken,
        (MealPlanDay Day, MealPlanMeal Meal)? source = null) {
        cancellationToken.ThrowIfCancellationRequested();
        if (recipe.IngredientStatus != RecipeIngredientStatus.Complete) {
            return recipe.IngredientStatus == RecipeIngredientStatus.TooManyItems
                ? ShoppingListInputLimits.TooManyItems
                : ShoppingListInputLimits.RecipeGraphTooComplex;
        }
        if (!_budget.TryReserve(recipe.Ingredients.Count)) {
            return MealPlanErrors.TooManyIngredientUses;
        }

        foreach (MealPlanRecipeIngredientSnapshot ingredient in recipe.Ingredients) {
            cancellationToken.ThrowIfCancellationRequested();
            if (ingredient.IsText) {
                // Literal notes occur once per use and have no numerical basis for scaling.
                if (_items.Count >= ShoppingListInputLimits.ItemsMaxCount) {
                    return ShoppingListInputLimits.TooManyItems;
                }
                _items.Add(new Item(ingredient));
                continue;
            }

            double amount = GeneratedShoppingQuantity.Scale(ingredient.Amount, servings, recipe.Servings);
            if (AddMeasured(ingredient, amount, out Item item) is { } error) {
                return error;
            }
            if (source is { } origin) {
                item.Sources.Add(new ShoppingListCreationSource(
                    origin.Day.MealPlanId, origin.Meal.Id, recipe.Id, recipe.Name, origin.Day.DayNumber, origin.Meal.MealType.ToString(),
                    GeneratedShoppingQuantity.Round(amount), ingredient.BaseUnit));
            }
        }
        return null;
    }

    public Error? AddProduct(MealPlanProductSnapshot product, double amount, CancellationToken cancellationToken) {
        cancellationToken.ThrowIfCancellationRequested();
        if (!_budget.TryReserve(1)) {
            return MealPlanErrors.TooManyIngredientUses;
        }
        var ingredient = new MealPlanRecipeIngredientSnapshot(product.Id, amount, product.Name, product.Unit, product.Category);
        return AddMeasured(ingredient, amount, out _);
    }

    private Error? AddMeasured(MealPlanRecipeIngredientSnapshot ingredient, double amount, out Item item) {
        item = null!;
        if (!GeneratedShoppingQuantity.IsValidSource(amount)) {
            return ShoppingListErrors.InvalidGeneratedQuantity;
        }
        var key = ShoppingListIngredientKey.From(ingredient);
        if (!_measured.TryGetValue(key, out item!)) {
            if (_items.Count >= ShoppingListInputLimits.ItemsMaxCount) {
                return ShoppingListInputLimits.TooManyItems;
            }
            item = new Item(ingredient);
            _measured.Add(key, item);
            _items.Add(item);
        }
        item.Total += amount;
        if (!double.IsFinite(item.Total) ||
            (ingredient.BaseUnit.HasValue && !GeneratedShoppingQuantity.IsValidItem(GeneratedShoppingQuantity.Round(item.Total)))) {
            return ShoppingListErrors.InvalidGeneratedQuantity;
        }
        return null;
    }

    public IReadOnlyList<ShoppingListCreationItem> ToItems() =>
        [.. _items.Select(static (item, index) => item.ToCreationItem(index))];

    private sealed class Item(MealPlanRecipeIngredientSnapshot ingredient) {
        public double Total { get; set; }
        public List<ShoppingListCreationSource> Sources { get; } = [];

        public ShoppingListCreationItem ToCreationItem(int sortOrder) {
            if (ingredient.IsText) {
                return new ShoppingListCreationItem(ProductId: null, ingredient.Name, Amount: null, Unit: null, Category: null, sortOrder, [], ingredient.AmountText);
            }

            double rounded = GeneratedShoppingQuantity.Round(Total);
            string? note = ingredient.BaseUnit.HasValue || string.IsNullOrWhiteSpace(ingredient.PublishedUnit)
                ? null
                : string.Create(CultureInfo.InvariantCulture, $"{rounded} {ingredient.PublishedUnit}");
            return new ShoppingListCreationItem(ingredient.ProductId, ingredient.Name, ingredient.BaseUnit.HasValue ? rounded : null,
                ingredient.BaseUnit, ingredient.Category, sortOrder, Sources, note);
        }
    }
}
