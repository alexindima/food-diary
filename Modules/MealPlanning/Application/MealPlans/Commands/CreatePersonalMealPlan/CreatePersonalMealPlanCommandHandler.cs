using FoodDiary.Application.Contracts.Common.Abstractions.Messaging;
using FoodDiary.Modules.MealPlanning.Application.Abstractions.MealPlans.Common;
using FoodDiary.Modules.MealPlanning.Application.MealPlans.Mappings;
using FoodDiary.Modules.MealPlanning.Application.MealPlans.Models;
using FoodDiary.Modules.MealPlanning.Domain.Entities.MealPlans;
using FoodDiary.Modules.MealPlanning.Domain.Enums;
using FoodDiary.Modules.MealPlanning.Domain.ValueObjects;
using FoodDiary.Modules.Recipes.Domain.Contracts.ValueObjects.Ids;
using FoodDiary.Modules.Users.Access.Contracts.Common;
using FoodDiary.Results;

namespace FoodDiary.Modules.MealPlanning.Application.MealPlans.Commands.CreatePersonalMealPlan;

public sealed class CreatePersonalMealPlanCommandHandler(
    IMealPlanWriteRepository plans, IMealPlanCompositionReader composition, ICurrentUserAccessService access,
    IMealPlanCatalogTransactionRunner transactions)
    : ICommandHandler<CreatePersonalMealPlanCommand, Result<MealPlanModel>> {
    public Task<Result<MealPlanModel>> Handle(CreatePersonalMealPlanCommand command, CancellationToken cancellationToken) =>
        command.Operation is null
            ? transactions.ExecuteAsync(token => CreateAsync(command, token), cancellationToken)
            : CreateAsync(command, cancellationToken);

    private async Task<Result<MealPlanModel>> CreateAsync(CreatePersonalMealPlanCommand command, CancellationToken cancellationToken) {
        if (!CatalogMealPlanRevision.IsValid(command.ExpectedRevision)) {
            return Result.Failure<MealPlanModel>(MealPlanErrors.PersonalPlanChanged);
        }
        Result<PersonalPlanDraft> draft = await PersonalPlanDraft.BuildAsync(
            command.UserId, command.Name, command.Meals, command.Products, access, composition, cancellationToken);
        if (draft.IsFailure) { return Result.Failure<MealPlanModel>(draft.Error); }
        MealPlanModel model = draft.Value.Preview.Plan;
        if (!string.Equals(command.ExpectedRevision, model.Revision, StringComparison.Ordinal)) {
            return Result.Failure<MealPlanModel>(MealPlanErrors.PersonalPlanChanged);
        }
        var plan = MealPlan.CreateForUserWithDuration(draft.Value.Owner, model.Name, description: null, DietType.Balanced,
            PlanDurationDays.FromDays(model.DurationDays), targetCaloriesPerDay: null);
        foreach (MealPlanDayModel source in model.Days) {
            MealPlanDay day = plan.AddTypedDay(PlanDayNumber.FromIndex(source.DayNumber));
            foreach (MealPlanProductModel item in source.Products) {
                if (PersonalPlanDraft.ResolveMealType(item.MealType) is not { } productType) {
                    return Result.Failure<MealPlanModel>(MealPlanErrors.InvalidPersonalPlan);
                }
                MealPlanProductSnapshot product = draft.Value.Products[item.ProductId];
                day.AddProduct(productType, product.Id, item.Amount).SetProductSnapshot(product);
            }
            foreach (MealPlanMealModel meal in source.Meals) {
                if (PersonalPlanDraft.ResolveMealType(meal.MealType) is not { } type) {
                    return Result.Failure<MealPlanModel>(MealPlanErrors.InvalidPersonalPlan);
                }
                var recipeId = new RecipeId(meal.RecipeId);
                // The response exposes only meals with an accessible recipe snapshot.
                day.AddMealWithServings(type, recipeId, PlannedServings.FromCount(meal.Servings))
                    .SetRecipeSnapshot(draft.Value.Recipes[recipeId] with {
                        Ingredients = [],
                        IngredientStatus = RecipeIngredientStatus.SummaryOnly,
                    });
            }
        }
        await plans.AddAsync(plan, cancellationToken);
        return Result.Success(plan.ToModel());
    }
}
