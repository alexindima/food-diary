using FluentValidation.Results;
using FoodDiary.Modules.MealPlanning.Domain.ValueObjects;
using FoodDiary.Application.Contracts.Common.Validation;
using FoodDiary.Modules.MealPlanning.Application.Common.Validation;
using FoodDiary.Application.Contracts.Common.Abstractions.Messaging;
using FoodDiary.Modules.MealPlanning.Application.Abstractions.MealPlans.Common;
using FoodDiary.Modules.MealPlanning.Application.Abstractions.ShoppingLists.Common;
using FoodDiary.Modules.MealPlanning.Application.MealPlans.Mappings;
using FoodDiary.Modules.MealPlanning.Application.MealPlans.Models;
using FoodDiary.Modules.MealPlanning.Application.ShoppingLists.Common;
using FoodDiary.Modules.MealPlanning.Domain.Entities.MealPlans;
using FoodDiary.Modules.MealPlanning.Domain.Enums;
using FoodDiary.Modules.MealPlanning.Domain.ValueObjects.Ids;
using FoodDiary.Modules.Meals.Domain.Contracts.Enums;
using FoodDiary.Modules.Recipes.Domain.Contracts.ValueObjects.Ids;
using FoodDiary.Results;

namespace FoodDiary.Modules.MealPlanning.Application.MealPlans.Commands.SaveCatalogMealPlan;

public sealed class SaveCatalogMealPlanCommandHandler(IMealPlanCatalogRepository catalog,
    IMealPlanWriteRepository repository, IMealPlanCatalogRecipeReader recipes,
    IMealPlanCompositionReader composition, IMealPlanCatalogTransactionRunner transactionRunner) : ICommandHandler<SaveCatalogMealPlanCommand, Result<MealPlanModel>> {
    public Task<Result<MealPlanModel>> Handle(SaveCatalogMealPlanCommand command, CancellationToken cancellationToken) =>
        command.Operation is null
            ? transactionRunner.ExecuteAsync(token => HandleCoreAsync(command, token), cancellationToken)
            : HandleCoreAsync(command, cancellationToken);

    private async Task<Result<MealPlanModel>> HandleCoreAsync(SaveCatalogMealPlanCommand command, CancellationToken cancellationToken) {
        ValidationResult validation = await new SaveCatalogMealPlanCommandValidator().ValidateAsync(command, cancellationToken);
        if (!validation.IsValid) {
            return Result.Failure<MealPlanModel>(new Error("MealPlan.InvalidCatalogPlan",
                string.Join(' ', validation.Errors.Select(error => error.ErrorMessage).Distinct(StringComparer.Ordinal)), Kind: ErrorKind.Validation));
        }

        var occurrences = command.Days.SelectMany(day => day.Meals)
            .GroupBy(meal => new RecipeId(meal.RecipeId)).ToDictionary(group => group.Key, group => group.ToArray());
        Guid[] recipeIds = [.. occurrences.Keys.Select(id => id.Value)];
        IReadOnlySet<Guid> publicIds = await recipes.GetPublicIdsAsync(recipeIds, cancellationToken);
        if (recipeIds.Any(id => !publicIds.Contains(id))) {
            return Result.Failure<MealPlanModel>(MealPlanErrors.RecipeUnavailable);
        }

        Guid planGuid = command.Id ?? Guid.Empty;
        MealPlanId planId = command.Id.HasValue
            ? RequiredIdParser.Parse(planGuid, nameof(command.Id), "Meal plan id is required.", value => new MealPlanId(value)).Value
            : MealPlanId.Empty;
        DietType dietType = SharedEnumValueParser.ParseRequired<DietType>(command.DietType, nameof(command.DietType), "Invalid diet type.").Value;
        MealPlan? plan = command.Id.HasValue
            ? await catalog.GetForUpdateAsync(planId, cancellationToken)
            : MealPlan.CreateCuratedWithDuration(command.Name, command.Description, dietType, PlanDurationDays.FromDays(command.DurationDays), command.TargetCaloriesPerDay);
        if (plan is null) { return Result.Failure<MealPlanModel>(MealPlanErrors.NotFound(command.Id!.Value)); }
        if (command.Id.HasValue) {
            // A legacy private reference is omitted from the editor. It is not an intentional deletion.
            Guid[] removed = [.. plan.Days.SelectMany(day => day.Meals).Select(meal => meal.RecipeId.Value).Except(publicIds)];
            if (removed.Length > 0 && (await recipes.GetPublicIdsAsync(removed, cancellationToken)).Count != removed.Length) {
                return Result.Failure<MealPlanModel>(MealPlanErrors.HiddenRecipeReferences);
            }
            if (!string.Equals(command.ExpectedRevision, CatalogMealPlanRevision.Compute(plan), StringComparison.Ordinal)) {
                return Result.Failure<MealPlanModel>(MealPlanErrors.RevisionConflict);
            }
        }

        IReadOnlyDictionary<RecipeId, MealPlanRecipeSnapshot> snapshots = command.IsPublished
            ? await composition.GetRecipeSnapshotsAsync(occurrences.Keys, viewerId: null, cancellationToken)
            : await composition.GetPublicRecipeSummariesAsync(occurrences.Keys, cancellationToken);
        if (command.IsPublished && ValidatePublication(occurrences, snapshots, cancellationToken) is { } error) {
            return Result.Failure<MealPlanModel>(error);
        }

        plan.UpdateCatalogWithDuration(command.Name, command.Description, dietType,
            PlanDurationDays.FromDays(command.DurationDays), command.TargetCaloriesPerDay, command.IsPublished);
        foreach (CatalogDayInput input in command.Days.OrderBy(day => day.DayNumber)) {
            MealPlanDay day = plan.AddTypedDay(PlanDayNumber.FromIndex(input.DayNumber));
            foreach (CatalogMealInput meal in input.Meals) {
                day.AddMealWithServings(SharedEnumValueParser.ParseRequired<MealType>(meal.MealType, nameof(meal.MealType), "Invalid meal type.").Value,
                    new RecipeId(meal.RecipeId), PlannedServings.FromCount(meal.Servings));
            }
        }

        if (!command.Id.HasValue) { await repository.AddAsync(plan, cancellationToken); }
        // The editor needs recipe names and nutrition, not a copy of every ingredient per meal.
        return Result.Success(plan.ToModel(snapshots) with { Revision = CatalogMealPlanRevision.Compute(plan) });
    }

    private static Error? ValidatePublication(IReadOnlyDictionary<RecipeId, CatalogMealInput[]> occurrences,
        IReadOnlyDictionary<RecipeId, MealPlanRecipeSnapshot> snapshots, CancellationToken cancellationToken) {
        var budget = new MealPlanIngredientBudget();
        var measuredItems = new Dictionary<ShoppingListIngredientKey, double>();
        int textItems = 0;
        foreach ((RecipeId id, CatalogMealInput[] meals) in occurrences) {
            cancellationToken.ThrowIfCancellationRequested();
            if (!snapshots.TryGetValue(id, out MealPlanRecipeSnapshot? recipe)) {
                return MealPlanErrors.RecipeUnavailable;
            }
            if (recipe.IngredientStatus != RecipeIngredientStatus.Complete) {
                return recipe.IngredientStatus == RecipeIngredientStatus.TooManyItems
                    ? ShoppingListInputLimits.TooManyItems
                    : ShoppingListInputLimits.RecipeGraphTooComplex;
            }
            if (!budget.TryReserve(recipe.Ingredients.Count, meals.Length)) {
                return MealPlanErrors.TooManyIngredientUses;
            }
            foreach (MealPlanRecipeIngredientSnapshot ingredient in recipe.Ingredients) {
                cancellationToken.ThrowIfCancellationRequested();
                if (ingredient.IsText) {
                    textItems += meals.Length;
                } else {
                    var key = ShoppingListIngredientKey.From(ingredient);
                    double total = measuredItems.GetValueOrDefault(key);
                    foreach (CatalogMealInput meal in meals) {
                        double amount = GeneratedShoppingQuantity.Scale(ingredient.Amount, meal.Servings, recipe.Servings);
                        if (!GeneratedShoppingQuantity.IsValidSource(amount)) {
                            return ShoppingListErrors.InvalidGeneratedQuantity;
                        }
                        total += amount;
                    }
                    if (ingredient.BaseUnit.HasValue && !GeneratedShoppingQuantity.IsValidItem(GeneratedShoppingQuantity.Round(total))) {
                        return ShoppingListErrors.InvalidGeneratedQuantity;
                    }
                    measuredItems[key] = total;
                }
                if (measuredItems.Count + textItems > ShoppingListInputLimits.ItemsMaxCount) {
                    return ShoppingListInputLimits.TooManyItems;
                }
            }
        }
        return null;
    }
}
