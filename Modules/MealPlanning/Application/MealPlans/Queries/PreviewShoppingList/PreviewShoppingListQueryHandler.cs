using FoodDiary.Application.Contracts.Common.Abstractions.Messaging;
using FoodDiary.Application.Contracts.Common.Abstractions.Persistence;
using FoodDiary.Modules.MealPlanning.Application.Abstractions.MealPlans.Common;
using FoodDiary.Modules.MealPlanning.Application.Abstractions.MealPlans.Models;
using FoodDiary.Modules.MealPlanning.Application.Common.Validation;
using FoodDiary.Modules.MealPlanning.Application.MealPlans.Models;
using FoodDiary.Modules.MealPlanning.Application.ShoppingLists.Common;
using FoodDiary.Modules.MealPlanning.Domain.ValueObjects.Ids;
using FoodDiary.Modules.Users.Access.Contracts.Common;
using FoodDiary.Modules.Users.Domain.Contracts.ValueObjects.Ids;
using FoodDiary.Results;

namespace FoodDiary.Modules.MealPlanning.Application.MealPlans.Queries.PreviewShoppingList;

public sealed class PreviewShoppingListQueryHandler(
    IMealPlanCompositionReader reader,
    ICurrentUserAccessService access,
    IReadSnapshotExecutor snapshots)
    : IQueryHandler<PreviewShoppingListQuery, Result<IReadOnlyList<PlannedIngredientModel>>> {
    // Plan, recipe servings, product references and visible products precede the bounded graph traversal.
    private static readonly ReadSnapshotBudget Budget = new(
        TimeSpan.FromSeconds(15), MaximumQueries: 4 + ShoppingListIngredientAggregation.MaximumGraphQueries);

    public async Task<Result<IReadOnlyList<PlannedIngredientModel>>> Handle(PreviewShoppingListQuery query, CancellationToken cancellationToken) {
        Result<UserId> owner = await CurrentUserAccessResolver.ResolveAsync(query.UserId, access, cancellationToken);
        if (owner.IsFailure) {
            return CurrentUserAccessResolver.ToFailure<IReadOnlyList<PlannedIngredientModel>>(owner);
        }
        Result<MealPlanId> planId = RequiredIdParser.ParseMealPlanId(query.PlanId);
        if (planId.IsFailure) {
            return RequiredIdParser.ToFailure<IReadOnlyList<PlannedIngredientModel>, MealPlanId>(planId);
        }

        return await snapshots.ExecuteAsync(Budget,
            token => ReadAsync(planId.Value, owner.Value, query.FromDay, query.DayCount, token), cancellationToken);
    }

    private async Task<Result<IReadOnlyList<PlannedIngredientModel>>> ReadAsync(
        MealPlanId planId, UserId owner, int? fromDay, int? dayCount, CancellationToken cancellationToken) {
        MealPlanReadModel? plan = await reader.GetReadModelByIdAsync(planId, owner, cancellationToken);
        if (plan is null || (!plan.IsCurated && plan.UserId != owner.Value)) {
            return Result.Failure<IReadOnlyList<PlannedIngredientModel>>(MealPlanErrors.NotFound(planId.Value));
        }
        if (!ShoppingPlanRange.TryCreate(fromDay, dayCount, plan.DurationDays, out ShoppingPlanRange range)) {
            return Result.Failure<IReadOnlyList<PlannedIngredientModel>>(ShoppingPlanRange.InvalidRange);
        }

        MealPlanDayReadModel[] days = [.. plan.Days.Where(day => range.Contains(day.DayNumber)).OrderBy(day => day.DayNumber)];
        if (days.Any(day => day.HasUnavailableMeals)) {
            return Result.Failure<IReadOnlyList<PlannedIngredientModel>>(MealPlanErrors.RecipeUnavailable);
        }
        MealPlanMealReadModel[] meals = [.. days.SelectMany(day => day.Meals.OrderBy(meal => meal.Id))];
        var ingredients = new ShoppingListIngredientAggregation();
        if (await ingredients.AddPreviewAsync(meals, reader, owner, cancellationToken) is { } error) {
            return Result.Failure<IReadOnlyList<PlannedIngredientModel>>(error);
        }
        foreach (MealPlanProductReadModel product in days.SelectMany(day => day.Products.OrderBy(item => item.Id))) {
            if (ingredients.AddProduct(product.Product, product.Amount, cancellationToken) is { } productError) {
                return Result.Failure<IReadOnlyList<PlannedIngredientModel>>(productError);
            }
        }
        IReadOnlyList<ShoppingListCreationItem> items = ingredients.ToItems();
        if (items.Count == 0) {
            return Result.Failure<IReadOnlyList<PlannedIngredientModel>>(ShoppingPlanRange.Empty);
        }
        return Result.Success<IReadOnlyList<PlannedIngredientModel>>([.. items
            .Select(item => new PlannedIngredientModel(item.Name, item.Amount, item.Unit?.ToString(), item.Note))]);
    }
}
