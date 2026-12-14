using FoodDiary.Modules.MealPlanning.Domain.ValueObjects;
using FoodDiary.Modules.MealPlanning.Application.ShoppingLists.Mappings;
using FoodDiary.Modules.MealPlanning.Application.Abstractions.ShoppingLists.Common;
using FoodDiary.Modules.MealPlanning.Application.ShoppingLists.Common;

using FoodDiary.Modules.MealPlanning.Application.ShoppingLists.Models;
using FoodDiary.Modules.MealPlanning.Domain.Entities.Shopping;
using FoodDiary.Results;

namespace FoodDiary.Modules.MealPlanning.Application.ShoppingLists.Services;

internal sealed class ShoppingListCreationService(IShoppingListWriteRepository shoppingListRepository)
    : IShoppingListCreationService {
    public async Task<Result<ShoppingListModel>> CreateAsync(
        ShoppingListCreationRequest request,
        CancellationToken cancellationToken) {
        if (request.Items.Count > ShoppingListInputLimits.ItemsMaxCount) {
            return Result.Failure<ShoppingListModel>(ShoppingListInputLimits.TooManyItems);
        }

        var shoppingList = ShoppingList.CreateForPlan(request.UserId, request.Name);
        foreach (ShoppingListCreationItem item in request.Items.OrderBy(static item => item.SortOrder)) {
            if (item.Amount is double amount && (!double.IsFinite(amount) || amount is <= 0 or > ShoppingQuantity.MaximumAmount)) {
                return Result.Failure<ShoppingListModel>(ShoppingListErrors.InvalidGeneratedQuantity);
            }

            ShoppingListItem shoppingListItem = shoppingList.AddItemWithQuantity(
                item.Name,
                item.ProductId,
                ShoppingQuantity.FromFields(item.Amount, item.Unit),
                item.Category,
                isChecked: false,
                item.SortOrder,
                note: item.Note);

            foreach (ShoppingListCreationSource source in item.Sources) {
                if (!double.IsFinite(source.Amount) || source.Amount <= 0) {
                    return Result.Failure<ShoppingListModel>(ShoppingListErrors.InvalidGeneratedQuantity);
                }

                shoppingListItem.AddMealPlanSourceWithQuantity(
                    source.MealPlanId,
                    source.MealPlanMealId,
                    source.RecipeId,
                    source.Label,
                    source.DayNumber,
                    source.MealType,
                    ShoppingSourceQuantity.FromFields(source.Amount, source.Unit));
            }
        }

        await shoppingListRepository.AddAsync(shoppingList, cancellationToken);
        return Result.Success(shoppingList.ToModel());
    }
}
