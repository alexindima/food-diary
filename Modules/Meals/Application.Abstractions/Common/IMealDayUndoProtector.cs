using FoodDiary.Modules.Users.Domain.Contracts.ValueObjects.Ids;

namespace FoodDiary.Modules.Meals.Application.Abstractions.Common;

public interface IMealDayUndoProtector {
    string Protect(UserId owner, MealDayUndoReceipt receipt);
    MealDayUndoReceipt? Unprotect(UserId owner, string token);
}
