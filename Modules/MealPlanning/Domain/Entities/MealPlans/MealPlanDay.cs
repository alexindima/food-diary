using FoodDiary.Modules.MealPlanning.Domain.ValueObjects;
using FoodDiary.Modules.Products.Domain.Contracts.ValueObjects.Ids;
using FoodDiary.Modules.Recipes.Domain.Contracts.ValueObjects.Ids;
using FoodDiary.Modules.Meals.Domain.Contracts.Enums;
using FoodDiary.Modules.MealPlanning.Domain.ValueObjects.Ids;
using FoodDiary.Domain.Primitives;

namespace FoodDiary.Modules.MealPlanning.Domain.Entities.MealPlans;

public sealed class MealPlanDay : Entity<MealPlanDayId> {
    private const int MaxDayNumber = 31;

    public MealPlanId MealPlanId { get; private set; }
    public MealPlan MealPlan { get; } = null!;
    public int DayNumber { get; private set; }

    private readonly List<MealPlanMeal> _meals = [];
    public IReadOnlyCollection<MealPlanMeal> Meals => _meals.AsReadOnly();
    private readonly List<MealPlanProduct> _products = [];
    public IReadOnlyCollection<MealPlanProduct> Products => _products.AsReadOnly();

    private MealPlanDay() {
    }

    internal static MealPlanDay Create(MealPlanId planId, int dayNumber) {
        if (planId == MealPlanId.Empty) {
            throw new ArgumentException("Meal plan id is required.", nameof(planId));
        }

        if (dayNumber is <= 0 or > MaxDayNumber) {
            throw new ArgumentOutOfRangeException(nameof(dayNumber), $"Day number must be between 1 and {MaxDayNumber}.");
        }

        var day = new MealPlanDay {
            Id = MealPlanDayId.New(),
            MealPlanId = planId,
            DayNumber = dayNumber,
        };
        day.SetCreated();
        return day;
    }

    public MealPlanProduct AddProduct(MealType mealType, ProductId productId, double amount) {
        var product = MealPlanProduct.Create(Id, mealType, productId, amount);
        _products.Add(product);
        SetModified();
        return product;
    }

    public MealPlanMeal AddMealWithServings(MealType mealType, RecipeId recipeId, PlannedServings servings) {
        ArgumentNullException.ThrowIfNull(servings);
        return AddMeal(mealType, recipeId, servings.Value);
    }

    public MealPlanMeal AddMeal(MealType mealType, RecipeId recipeId, int servings = 1) =>
        AddMeal(mealType, recipeId, servings, markModified: true);

    internal MealPlanMeal AddMealOnCreation(MealType mealType, RecipeId recipeId, int servings) =>
        AddMeal(mealType, recipeId, servings, markModified: false);

    internal void AssignRecipe(MealType type, MealPlanRecipeSnapshot recipe, PlannedServings servings) {
        MealPlanMeal? previous = _meals.SingleOrDefault(meal => meal.MealType == type);
        if (previous?.RecipeId == recipe.Id) {
            previous.ChangeServings(servings);
            previous.SetRecipeSnapshot(recipe);
            SetModified();
            return;
        }

        // A different recipe needs its own identity. Past diary entries keep their original source.
        if (previous is not null) {
            _meals.Remove(previous);
        }
        AddMealWithServings(type, recipe.Id, servings).SetRecipeSnapshot(recipe);
    }

    private MealPlanMeal AddMeal(MealType mealType, RecipeId recipeId, int servings, bool markModified) {
        var meal = MealPlanMeal.Create(Id, mealType, recipeId, servings);
        _meals.Add(meal);
        if (markModified) {
            SetModified();
        }

        return meal;
    }
}
