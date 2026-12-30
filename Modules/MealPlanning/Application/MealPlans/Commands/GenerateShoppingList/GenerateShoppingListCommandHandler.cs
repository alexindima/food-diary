using FoodDiary.Modules.MealPlanning.Domain.ValueObjects.Ids;
using FoodDiary.Modules.MealPlanning.Domain.ValueObjects;
using FoodDiary.Application.Contracts.Common.Abstractions.Messaging;
using FoodDiary.Results;
using FoodDiary.Modules.MealPlanning.Application.Common.Validation;
using FoodDiary.Modules.MealPlanning.Application.Abstractions.MealPlans.Common;
using FoodDiary.Modules.Users.Access.Contracts.Common;
using FoodDiary.Modules.MealPlanning.Application.ShoppingLists.Common;
using FoodDiary.Modules.MealPlanning.Application.MealPlans.Models;
using FoodDiary.Modules.MealPlanning.Application.ShoppingLists.Models;
using FoodDiary.Modules.MealPlanning.Domain.Entities.MealPlans;
using FoodDiary.Modules.Users.Domain.Contracts.ValueObjects.Ids;

namespace FoodDiary.Modules.MealPlanning.Application.MealPlans.Commands.GenerateShoppingList;

public sealed class GenerateShoppingListCommandHandler(
    IMealPlanReadRepository mealPlanRepository,
    IShoppingListCreationService shoppingListCreationService,
    ICurrentUserAccessService currentUserAccessService,
    IMealPlanCatalogTransactionRunner transactionRunner)
    : ICommandHandler<GenerateShoppingListCommand, Result<ShoppingListModel>> {
    public Task<Result<ShoppingListModel>> Handle(GenerateShoppingListCommand command, CancellationToken cancellationToken) =>
        command.Operation is null
            ? transactionRunner.ExecuteAsync(token => HandleCoreAsync(command, token), cancellationToken)
            : HandleCoreAsync(command, cancellationToken);

    private async Task<Result<ShoppingListModel>> HandleCoreAsync(GenerateShoppingListCommand command, CancellationToken cancellationToken) {
        Result<UserId> userIdResult = await CurrentUserAccessResolver.ResolveAsync(
            command.UserId,
            currentUserAccessService,
            cancellationToken);
        if (userIdResult.IsFailure) {
            return CurrentUserAccessResolver.ToFailure<ShoppingListModel>(userIdResult);
        }

        Result<MealPlanId> planIdResult = RequiredIdParser.Parse(
            command.PlanId,
            nameof(command.PlanId),
            "Meal plan id must not be empty.",
            value => new MealPlanId(value));
        if (planIdResult.IsFailure) {
            return RequiredIdParser.ToFailure<ShoppingListModel, MealPlanId>(planIdResult);
        }

        MealPlanId planId = planIdResult.Value;
        if (!ShoppingPlanRange.TryCreate(command.FromDay, command.DayCount, PlanDurationDays.MaximumDays, out ShoppingPlanRange requested)) {
            return Result.Failure<ShoppingListModel>(ShoppingPlanRange.InvalidRange);
        }
        MealPlan? plan = command.FromDay.HasValue
            ? await mealPlanRepository.GetShoppingDaysAsync(
                planId, userIdResult.Value, requested.Start, requested.End, cancellationToken)
            : await mealPlanRepository.GetAccessibleByIdAsync(
                planId, userIdResult.Value, includeDays: true, cancellationToken);
        if (plan is null) {
            return Result.Failure<ShoppingListModel>(MealPlanErrors.NotFound(command.PlanId));
        }

        if (!ShoppingPlanRange.TryCreate(command.FromDay, command.DayCount, plan.DurationDays, out ShoppingPlanRange range)) {
            return Result.Failure<ShoppingListModel>(ShoppingPlanRange.InvalidRange);
        }

        var ingredients = new ShoppingListIngredientAggregation();
        foreach (MealPlanDay day in plan.Days.Where(day => range.Contains(day.DayNumber)).OrderBy(day => day.DayNumber)) {
            foreach (MealPlanMeal meal in day.Meals.OrderBy(meal => meal.Id.Value)) {
                cancellationToken.ThrowIfCancellationRequested();
                if (meal.RecipeSnapshot is not { } recipe) {
                    return Result.Failure<ShoppingListModel>(MealPlanErrors.RecipeUnavailable);
                }
                if (ingredients.Add(recipe, meal.Servings, cancellationToken, (day, meal)) is { } error) {
                    return Result.Failure<ShoppingListModel>(error);
                }
            }
        }

        foreach (MealPlanDay day in plan.Days.Where(day => range.Contains(day.DayNumber)).OrderBy(day => day.DayNumber)) {
            foreach (MealPlanProduct item in day.Products.OrderBy(item => item.Id.Value)) {
                if (item.ProductSnapshot is not { } product) {
                    return Result.Failure<ShoppingListModel>(MealPlanErrors.RecipeUnavailable);
                }
                if (ingredients.AddProduct(product, item.Amount, cancellationToken) is { } error) {
                    return Result.Failure<ShoppingListModel>(error);
                }
            }
        }
        IReadOnlyList<ShoppingListCreationItem> items = ingredients.ToItems();
        if (items.Count == 0) {
            return Result.Failure<ShoppingListModel>(ShoppingPlanRange.Empty);
        }

        return await shoppingListCreationService.CreateAsync(
            new ShoppingListCreationRequest(userIdResult.Value, plan.Name, items),
            cancellationToken);
    }
}
