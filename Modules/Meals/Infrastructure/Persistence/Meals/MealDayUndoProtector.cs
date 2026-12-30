using System.Security.Cryptography;
using System.Text.Json;
using FoodDiary.Modules.Meals.Application.Abstractions.Common;
using FoodDiary.Modules.Users.Domain.Contracts.ValueObjects.Ids;
using Microsoft.AspNetCore.DataProtection;

namespace FoodDiary.Modules.Meals.Infrastructure.Persistence.Meals;

internal sealed class MealDayUndoProtector(IDataProtectionProvider protection) : IMealDayUndoProtector {
    public string Protect(UserId owner, MealDayUndoReceipt receipt) =>
        ForOwner(owner).Protect(JsonSerializer.Serialize(receipt));

    public MealDayUndoReceipt? Unprotect(UserId owner, string token) {
        try {
            return JsonSerializer.Deserialize<MealDayUndoReceipt>(ForOwner(owner).Unprotect(token));
        } catch (Exception error) when (error is CryptographicException or JsonException or FormatException) {
            return null;
        }
    }

    private IDataProtector ForOwner(UserId owner) =>
        protection.CreateProtector("FoodDiary.Meals.RepeatDay.Undo.v1", owner.Value.ToString("N"));
}
