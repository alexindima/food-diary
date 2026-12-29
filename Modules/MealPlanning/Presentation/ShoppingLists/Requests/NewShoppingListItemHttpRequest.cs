using System.ComponentModel.DataAnnotations;

namespace FoodDiary.Modules.MealPlanning.Presentation.ShoppingLists.Requests;

public sealed record NewShoppingListItemHttpRequest([Required, MaxLength(256)] string Name, [MaxLength(512)] string? AmountText);
