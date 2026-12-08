namespace FoodDiary.Modules.Products.Domain.Contracts.Enums;

[Flags]
public enum ProductNutrient {
    None = 0,
    Calories = 1 << 0,
    Proteins = 1 << 1,
    Fats = 1 << 2,
    Carbs = 1 << 3,
    Fiber = 1 << 4,
    Alcohol = 1 << 5,
}
