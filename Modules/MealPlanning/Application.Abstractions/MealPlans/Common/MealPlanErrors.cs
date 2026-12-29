using FoodDiary.Modules.MealPlanning.Domain.Entities.MealPlans;
using FoodDiary.Results;

namespace FoodDiary.Modules.MealPlanning.Application.Abstractions.MealPlans.Common;

public static class MealPlanErrors {
    public static Error InvalidScheduleRevision => new(
        "MealPlan.InvalidScheduleRevision",
        "Provide the original meal plan schedule revision.",
        Kind: ErrorKind.Validation);

    public static Error ScheduleConflict => new(
        "MealPlan.ScheduleConflict",
        "The active meal plan or its dates have changed. Reload the schedule before applying your changes.",
        Kind: ErrorKind.Conflict);

    public static Error InvalidStartDate => new(
        "MealPlan.InvalidStartDate",
        "Select a start date that allows the entire plan to fit in the calendar.",
        Kind: ErrorKind.Validation);

    public static Error InvalidPersonalPlan => new(
        "MealPlan.InvalidPersonalPlan",
        "Choose at least one recipe, a valid serving count and a different time slot for each meal.",
        Kind: ErrorKind.Validation);

    public static Error PersonalPlanChanged => new(
        "MealPlan.PersonalPlanChanged",
        "A recipe or the selected meals changed. Review the plan again before saving.",
        Kind: ErrorKind.Conflict);

    public static Error RecipeUnavailable => new(
        "MealPlan.RecipeUnavailable",
        "Select existing public recipes. Private or missing recipes cannot be used in catalog plans.",
        Kind: ErrorKind.Validation);

    public static Error TooManyIngredientUses => new(
        "MealPlan.TooManyIngredientUses",
        $"The published plan can use at most {MealPlanIngredientBudget.MaximumIngredientUses} ingredients, counting each repeated meal.",
        Kind: ErrorKind.Validation);

    public static Error HiddenRecipeReferences => new(
        "MealPlan.HiddenRecipeReferences",
        "The plan contains unavailable recipes. Restore access before replacing the plan.",
        Kind: ErrorKind.Conflict);

    public static Error RevisionConflict => new(
        "MealPlan.RevisionConflict",
        "The catalog plan has changed. Reload it before applying your changes.",
        Kind: ErrorKind.Conflict);

    public static Error NotFound(Guid id) => new(
        "MealPlan.NotFound",
        $"Meal plan with ID {id} was not found.",
        Kind: ErrorKind.NotFound);

    public static Error NotAccessible(Guid id) => new(
        "MealPlan.NotAccessible",
        $"Meal plan with ID {id} was not found or is not accessible.",
        Kind: ErrorKind.NotFound);

    public static Error InvalidId => new(
        "MealPlan.InvalidId",
        "Meal plan ID is required.",
        Kind: ErrorKind.Validation);

    public static Error NotCurated => new(
        "MealPlan.NotCurated",
        "Only curated meal plans can be adopted.",
        Kind: ErrorKind.Validation);
}
