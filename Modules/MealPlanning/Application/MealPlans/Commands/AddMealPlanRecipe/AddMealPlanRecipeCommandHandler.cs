using FoodDiary.Application.Contracts.Common.Abstractions.Messaging;
using FoodDiary.Modules.MealPlanning.Application.Abstractions.MealPlans.Common;
using FoodDiary.Modules.MealPlanning.Application.Common.Validation;
using FoodDiary.Modules.MealPlanning.Application.MealPlans.Mappings;
using FoodDiary.Modules.MealPlanning.Application.MealPlans.Models;
using FoodDiary.Modules.MealPlanning.Application.ShoppingLists.Common;
using FoodDiary.Modules.MealPlanning.Domain.Entities.MealPlans;
using FoodDiary.Modules.MealPlanning.Domain.ValueObjects;
using FoodDiary.Modules.MealPlanning.Domain.ValueObjects.Ids;
using FoodDiary.Modules.Meals.Domain.Contracts.Enums;
using FoodDiary.Modules.Recipes.Domain.Contracts.ValueObjects.Ids;
using FoodDiary.Modules.Users.Access.Contracts.Common;
using FoodDiary.Modules.Users.Domain.Contracts.ValueObjects.Ids;
using FoodDiary.Results;

namespace FoodDiary.Modules.MealPlanning.Application.MealPlans.Commands.AddMealPlanRecipe;

public sealed class AddMealPlanRecipeCommandHandler(
    IMealPlanWriteRepository plans, IMealPlanCompositionReader composition, ICurrentUserAccessService access)
    : ICommandHandler<AddMealPlanRecipeCommand, Result<MealPlanModel>> {
    public async Task<Result<MealPlanModel>> Handle(AddMealPlanRecipeCommand command, CancellationToken cancellationToken) {
        cancellationToken.ThrowIfCancellationRequested();
        Result<UserId> owner = await CurrentUserAccessResolver.ResolveAsync(command.UserId, access, cancellationToken);
        if (owner.IsFailure) { return CurrentUserAccessResolver.ToFailure<MealPlanModel>(owner); }
        Result<MealPlanId> planId = RequiredIdParser.ParseMealPlanId(command.PlanId);
        if (planId.IsFailure) { return Result.Failure<MealPlanModel>(planId.Error); }
        Result<RecipeId> recipeId = RequiredIdParser.Parse(command.RecipeId, nameof(command.RecipeId),
            "Recipe ID is required.", static value => new RecipeId(value));
        if (recipeId.IsFailure) { return Result.Failure<MealPlanModel>(recipeId.Error); }
        if (PersonalPlanDraft.ResolveMealType(command.MealType) is not { } type ||
            !AddMealPlanRecipeCommandValidator.ValidDays(command.Days)) {
            return Result.Failure<MealPlanModel>(MealPlanErrors.InvalidPersonalPlan);
        }
        if (!CatalogMealPlanRevision.IsValid(command.ExpectedRevision) ||
            !CatalogMealPlanRevision.IsValid(command.ExpectedRecipeRevision)) {
            return Result.Failure<MealPlanModel>(MealPlanErrors.PersonalPlanChanged);
        }

        MealPlan? plan = await plans.GetPersonalAsync(planId.Value, owner.Value,
            bySource: false, includeDays: true, cancellationToken);
        if (plan is not { IsCurated: false } || plan.UserId != owner.Value) {
            return Result.Failure<MealPlanModel>(MealPlanErrors.NotFound(command.PlanId));
        }
        MealPlanModel original = plan.ToModel().WithPersonalRevision(owner.Value.Value);
        if (!string.Equals(command.ExpectedRevision, original.Revision, StringComparison.Ordinal)) {
            return Result.Failure<MealPlanModel>(MealPlanErrors.PersonalPlanChanged);
        }
        if (command.Days.Any(day => day.Day > plan.DurationDays)) {
            return Result.Failure<MealPlanModel>(MealPlanErrors.InvalidPersonalPlan);
        }
        if (command.Days.Any(day => !plan.CanAssignRecipe(PlanDayNumber.FromIndex(day.Day), type, day.Replace))) {
            return Result.Failure<MealPlanModel>(MealPlanErrors.PersonalPlanChanged);
        }

        IReadOnlyDictionary<RecipeId, MealPlanRecipeSnapshot> summaries =
            await composition.GetVisibleRecipeSummariesAsync([recipeId.Value], owner.Value, cancellationToken);
        if (!summaries.TryGetValue(recipeId.Value, out MealPlanRecipeSnapshot? recipe) ||
            !string.Equals(recipe.ServingRevision, command.ExpectedRecipeRevision, StringComparison.Ordinal)) {
            return Result.Failure<MealPlanModel>(MealPlanErrors.PersonalPlanChanged);
        }
        if (await ValidateCompositionAsync(plan, type, recipeId.Value, command.Days, owner.Value, cancellationToken) is { } error) {
            return Result.Failure<MealPlanModel>(error);
        }

        cancellationToken.ThrowIfCancellationRequested();
        foreach (MealPlanRecipeDayInput day in command.Days) {
            plan.AssignRecipe(PlanDayNumber.FromIndex(day.Day), type, recipe, PlannedServings.FromCount(day.Servings), day.Replace);
        }
        return Result.Success(plan.ToModel().WithPersonalRevision(owner.Value.Value));
    }

    // Apply the same work and quantity limits as personal-plan creation to the resulting meals.
    // No shopping list is written, and a late failure cannot leave a partially edited aggregate.
    private async Task<Error?> ValidateCompositionAsync(MealPlan plan, MealType type, RecipeId recipeId,
        IReadOnlyList<MealPlanRecipeDayInput> days, UserId owner, CancellationToken cancellationToken) {
        HashSet<int> selected = [.. days.Select(day => day.Day)];
        (RecipeId RecipeId, int Servings)[] proposed = [
            .. plan.Days.SelectMany(day => day.Meals
                .Where(meal => meal.MealType != type || !selected.Contains(day.DayNumber))
                .Select(meal => (meal.RecipeId, meal.Servings))),
            .. days.Select(day => (recipeId, day.Servings)),
        ];
        RecipeId[] ids = [.. proposed.Select(meal => meal.RecipeId).Distinct()];
        IReadOnlyDictionary<RecipeId, MealPlanRecipeSnapshot> recipes =
            await composition.GetRecipeSnapshotsAsync(ids, owner, cancellationToken);
        var ingredients = new ShoppingListIngredientAggregation();
        foreach ((RecipeId id, int servings) in proposed) {
            if (!recipes.TryGetValue(id, out MealPlanRecipeSnapshot? recipe) || (id == recipeId && recipe.HasHiddenIngredients)) {
                return MealPlanErrors.PersonalPlanChanged;
            }
            if (ingredients.Add(recipe, servings, cancellationToken) is { } error) {
                return error;
            }
        }
        foreach (MealPlanProduct item in plan.Days.SelectMany(day => day.Products)) {
            if (item.ProductSnapshot is not { } product) {
                return MealPlanErrors.PersonalPlanChanged;
            }
            if (ingredients.AddProduct(product, item.Amount, cancellationToken) is { } error) {
                return error;
            }
        }
        return null;
    }
}
