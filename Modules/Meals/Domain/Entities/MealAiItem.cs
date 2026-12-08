using FoodDiary.Modules.Meals.Domain.ValueObjects;
using FoodDiary.Modules.Meals.Domain.Contracts.ValueObjects.Ids;
using FoodDiary.Modules.Meals.Domain.Contracts.Enums;
using FoodDiary.Domain.Primitives;
using System.Diagnostics.CodeAnalysis;

namespace FoodDiary.Modules.Meals.Domain.Entities;

public sealed class MealAiItem : Entity<MealAiItemId> {
    public MealAiSessionId MealAiSessionId { get; private set; }
    public string NameEn { get; private set; } = string.Empty;
    public string? NameLocal { get; private set; }
    public double Amount { get; private set; }
    public string Unit { get; private set; } = string.Empty;
    public double Calories { get; private set; }
    public double Proteins { get; private set; }
    public double Fats { get; private set; }
    public double Carbs { get; private set; }
    public double Fiber { get; private set; }
    public double Alcohol { get; private set; }
    public double Confidence { get; private set; }
    public MealAiItemResolution Resolution { get; private set; }

    public MealAiSession Session { get; } = null!;

    [ExcludeFromCodeCoverage]
    private MealAiItem() { }

    internal static MealAiItem Create(
        string nameEn,
        string? nameLocal,
        double amount,
        string unit,
        double calories,
        double proteins,
        double fats,
        double carbs,
        double fiber,
        double alcohol) {
        var state = MealAiItemState.Create(
            nameEn,
            nameLocal,
            amount,
            unit,
            calories,
            proteins,
            fats,
            carbs,
            fiber,
            alcohol);

        return CreateFromState(state);
    }

    internal static MealAiItem CreateFromState(MealAiItemState state) {
        var item = new MealAiItem {
            Id = MealAiItemId.New(),
            NameEn = state.NameEn,
            NameLocal = state.NameLocal,
            Amount = state.Amount,
            Unit = state.Unit,
            Calories = state.Calories,
            Proteins = state.Proteins,
            Fats = state.Fats,
            Carbs = state.Carbs,
            Fiber = state.Fiber,
            Alcohol = state.Alcohol,
            Confidence = state.Confidence,
            Resolution = state.Resolution,
        };
        item.SetCreated();
        return item;
    }

    public bool TryScalePortion(double amount) {
        double ratio = amount / Amount;
        if (!MealAiItemData.TryCreate(NameEn, NameLocal, amount, Unit, Calories * ratio, Proteins * ratio,
                Fats * ratio, Carbs * ratio, Fiber * ratio, Alcohol * ratio, Confidence, Resolution, out MealAiItemData? data, out _)) {
            return false;
        }

        Amount = data!.Amount;
        Calories = data.Calories;
        Proteins = data.Proteins;
        Fats = data.Fats;
        Carbs = data.Carbs;
        Fiber = data.Fiber;
        Alcohol = data.Alcohol;
        SetModified();
        return true;
    }

    internal void AttachToSession(MealAiSessionId sessionId) {
        if (sessionId == MealAiSessionId.Empty) {
            throw new ArgumentException("SessionId is required.", nameof(sessionId));
        }

        if (MealAiSessionId == sessionId) {
            return;
        }

        MealAiSessionId = sessionId;
    }
}
