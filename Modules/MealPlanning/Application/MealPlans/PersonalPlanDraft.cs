using System.Security.Cryptography;
using System.Text.Json;
using FoodDiary.Application.Contracts.Common.Abstractions.Persistence;
using FoodDiary.Modules.MealPlanning.Application.Abstractions.MealPlans.Common;
using FoodDiary.Modules.MealPlanning.Application.Abstractions.MealPlans.Models;
using FoodDiary.Modules.MealPlanning.Application.MealPlans.Mappings;
using FoodDiary.Modules.MealPlanning.Application.MealPlans.Models;
using FoodDiary.Modules.MealPlanning.Application.ShoppingLists.Common;
using FoodDiary.Modules.MealPlanning.Domain.Entities.MealPlans;
using FoodDiary.Modules.MealPlanning.Domain.Enums;
using FoodDiary.Modules.Meals.Domain.Contracts.Enums;
using FoodDiary.Modules.Recipes.Domain.Contracts.ValueObjects.Ids;
using FoodDiary.Modules.Users.Access.Contracts.Common;
using FoodDiary.Modules.Users.Domain.Contracts.ValueObjects.Ids;
using FoodDiary.Results;

namespace FoodDiary.Modules.MealPlanning.Application.MealPlans;

internal sealed record PersonalPlanDraft(
    UserId Owner, PersonalPlanPreviewModel Preview, IReadOnlyDictionary<RecipeId, MealPlanRecipeSnapshot> Recipes) {
    private const int Days = 7;
    public static ReadSnapshotBudget SnapshotBudget { get; } =
        new(TimeSpan.FromSeconds(15), MaximumQueries: 3 + (2 * MealPlanIngredientGraph.MaximumLevels));

    public static MealType? ResolveMealType(string? value) => value switch {
        "Breakfast" => MealType.Breakfast,
        "Lunch" => MealType.Lunch,
        "Dinner" => MealType.Dinner,
        "Snack" => MealType.Snack,
        _ => null,
    };

    public static bool IsValid(string? name, IReadOnlyList<PersonalPlanMealInput>? meals) =>
        !string.IsNullOrWhiteSpace(name) && name.Length <= 256 && meals is { Count: > 0 and <= 28 } &&
        meals.All(meal => meal is { Day: >= 1 and <= Days, Servings: >= 1 and <= 100 } &&
            ResolveMealType(meal.MealType).HasValue && meal.RecipeId != Guid.Empty) &&
        meals.Select(meal => (meal.Day, meal.MealType)).Distinct().Count() == meals.Count;

    // Both callers own a bounded snapshot or a serializable transaction over all reads.
    public static async Task<Result<PersonalPlanDraft>> BuildAsync(
        Guid? userId, string name, IReadOnlyList<PersonalPlanMealInput> meals,
        ICurrentUserAccessService access, IMealPlanCompositionReader composition, CancellationToken cancellationToken) {
        if (!IsValid(name, meals)) {
            return Result.Failure<PersonalPlanDraft>(MealPlanErrors.InvalidPersonalPlan);
        }
        Result<UserId> owner = await CurrentUserAccessResolver.ResolveAsync(userId, access, cancellationToken);
        if (owner.IsFailure) { return CurrentUserAccessResolver.ToFailure<PersonalPlanDraft>(owner); }

        RecipeId[] requested = [.. meals.Select(meal => new RecipeId(meal.RecipeId)).Distinct()];
        IReadOnlyDictionary<RecipeId, MealPlanRecipeSnapshot> available =
            await composition.GetRecipeSnapshotsAsync(requested, owner.Value, cancellationToken);
        // Use the same visible serving basis as the saved plan and the recipe picker.
        IReadOnlyDictionary<RecipeId, MealPlanRecipeSnapshot> summaries =
            await composition.GetVisibleRecipeSummariesAsync(requested, owner.Value, cancellationToken);
        var recipes = new Dictionary<RecipeId, MealPlanRecipeSnapshot>();
        foreach (RecipeId id in requested) {
            if (!available.TryGetValue(id, out MealPlanRecipeSnapshot? snapshot) ||
                !summaries.TryGetValue(id, out MealPlanRecipeSnapshot? summary) || summary.ServingRevision is null ||
                ShoppingListIngredientAggregation.ForReview(snapshot) is not { } visible) {
                return Result.Failure<PersonalPlanDraft>(MealPlanErrors.PersonalPlanChanged);
            }
            recipes.Add(id, visible with {
                TotalCalories = summary.TotalCalories,
                TotalProteins = summary.TotalProteins,
                TotalFats = summary.TotalFats,
                TotalCarbs = summary.TotalCarbs,
                ImageUrl = summary.ImageUrl,
                ServingRevision = summary.ServingRevision,
            });
        }
        var ingredients = new ShoppingListIngredientAggregation();
        var days = new List<MealPlanDayReadModel>(Days);
        for (int number = 1; number <= Days; number++) {
            var slots = new List<MealPlanMealReadModel>();
            foreach (PersonalPlanMealInput input in meals.Where(item => item.Day == number)) {
                MealPlanRecipeSnapshot recipe = recipes[new RecipeId(input.RecipeId)];
                if (ingredients.Add(recipe, input.Servings, cancellationToken) is { } error) {
                    return Result.Failure<PersonalPlanDraft>(error);
                }
                slots.Add(new MealPlanMealReadModel(Guid.NewGuid(), input.MealType, input.RecipeId, recipe.Name,
                    input.Servings, recipe.Servings, recipe.TotalCalories, recipe.TotalProteins, recipe.TotalFats, recipe.TotalCarbs) {
                    RecipeServingRevision = recipe.ServingRevision,
                    RecipeImageUrl = recipe.ImageUrl,
                });
            }
            days.Add(new MealPlanDayReadModel(Guid.NewGuid(), number, slots));
        }
        var plan = new MealPlanReadModel(Guid.NewGuid(), owner.Value.Value, name.Trim(), Description: null,
            nameof(DietType.Balanced), Days, TargetCaloriesPerDay: null, IsCurated: false, days);

        // Include the full visible composition, even if a substitution does not change the calories.
        // Generated aggregate and day IDs must not invalidate a preview on the next request.
        byte[] state = JsonSerializer.SerializeToUtf8Bytes(new {
            version = 2,
            owner = owner.Value.Value,
            plan.Name,
            meals,
            recipes = requested.Select(id => recipes[id]),
        });
        MealPlanModel model = plan.ToModel() with { Revision = Convert.ToHexStringLower(SHA256.HashData(state)) };
        return Result.Success(new PersonalPlanDraft(owner.Value, new PersonalPlanPreviewModel(model, ingredients.ToItems()), recipes));
    }
}
