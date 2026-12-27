using System.Text.Json.Serialization;

namespace FoodDiary.Modules.MealPlanning.Presentation.ShoppingLists.Requests;

public sealed record CreateShoppingListHttpRequest(
    string Name,
    IReadOnlyList<ShoppingListItemHttpRequest>? Items = null,
    // Keep the serialized request used for idempotency unchanged for ordinary creates.
    [property: JsonIgnore(Condition = JsonIgnoreCondition.WhenWritingDefault)]
    bool AllowUnlinkedProducts = false);
