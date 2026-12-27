using FluentValidation.Results;
using FoodDiary.Modules.MealPlanning.Domain.ValueObjects;
using FoodDiary.Application.Contracts.Common.Validation;
using FoodDiary.Modules.MealPlanning.Application.Common.Validation;
using FoodDiary.Application.Contracts.Common.Abstractions.Messaging;
using FoodDiary.Modules.MealPlanning.Application.Abstractions.MealPlans.Common;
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

        Guid[] recipeIds = [.. command.Days.SelectMany(day => day.Meals).Select(meal => meal.RecipeId).Distinct()];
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

        RecipeId[] requested = [.. recipeIds.Select(id => new RecipeId(id))];
        IReadOnlyDictionary<RecipeId, MealPlanRecipeSnapshot> snapshots = command.IsPublished
            ? await composition.GetRecipeSnapshotsAsync(requested, viewerId: null, cancellationToken)
            : await composition.GetPublicRecipeSummariesAsync(requested, cancellationToken);
        if (command.IsPublished && ValidatePublication(command.Days, snapshots, cancellationToken) is { } error) {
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

    private static Error? ValidatePublication(IReadOnlyList<CatalogDayInput> days,
        IReadOnlyDictionary<RecipeId, MealPlanRecipeSnapshot> snapshots, CancellationToken cancellationToken) {
        var ingredients = new ShoppingListIngredientAggregation();
        foreach (CatalogDayInput day in days.OrderBy(day => day.DayNumber)) {
            foreach (CatalogMealInput meal in day.Meals) {
                if (!snapshots.TryGetValue(new RecipeId(meal.RecipeId), out MealPlanRecipeSnapshot? recipe)) {
                    return MealPlanErrors.RecipeUnavailable;
                }
                if (ingredients.Add(recipe, meal.Servings, cancellationToken) is { } error) {
                    return error;
                }
            }
        }
        return null;
    }
}
