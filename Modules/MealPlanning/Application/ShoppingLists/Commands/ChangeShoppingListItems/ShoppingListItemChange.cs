namespace FoodDiary.Modules.MealPlanning.Application.ShoppingLists.Commands.ChangeShoppingListItems;

public abstract record ShoppingListItemChange {
    private ShoppingListItemChange() {
    }

    public sealed record Append(IReadOnlyList<NewItem> Items) : ShoppingListItemChange;
    public sealed record SetChecked(Guid ItemId, bool IsChecked) : ShoppingListItemChange;
    public sealed record NewItem(string Name, string? AmountText);
}
