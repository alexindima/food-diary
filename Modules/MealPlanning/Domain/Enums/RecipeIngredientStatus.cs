namespace FoodDiary.Modules.MealPlanning.Domain.Enums;

public enum RecipeIngredientStatus {
    Complete = 0,
    TooManyItems = 1,
    GraphLimitExceeded = 2,
    SummaryOnly = 3,
}
