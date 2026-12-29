using System.ComponentModel.DataAnnotations;

namespace FoodDiary.Modules.MealPlanning.Presentation.ShoppingLists.Requests;

public sealed record AppendShoppingListItemsHttpRequest(
    [Required, StringLength(64, MinimumLength = 64)] string ExpectedRevision,
    [Required, MinLength(1)] IReadOnlyList<NewShoppingListItemHttpRequest> Items);
