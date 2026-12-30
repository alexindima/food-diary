using FoodDiary.Domain.Primitives;
using FoodDiary.Modules.MealPlanning.Domain.ValueObjects.Ids;
using FoodDiary.Modules.Meals.Domain.Contracts.Enums;
using FoodDiary.Modules.Products.Domain.Contracts.ValueObjects.Ids;

namespace FoodDiary.Modules.MealPlanning.Domain.Entities.MealPlans;

public sealed class MealPlanProduct : Entity<MealPlanProductId> {
    public const double MaximumAmount = 100_000;
    public MealPlanDayId MealPlanDayId { get; private set; }
    public MealPlanDay Day { get; } = null!;
    public MealType MealType { get; private set; }
    public ProductId ProductId { get; private set; }
    public double Amount { get; private set; }
    public MealPlanProductSnapshot? ProductSnapshot { get; private set; }

    private MealPlanProduct() {
    }

    public void SetProductSnapshot(MealPlanProductSnapshot? snapshot) {
        if (snapshot is not null && snapshot.Id != ProductId) {
            throw new ArgumentException("Product snapshot must match the planned product.", nameof(snapshot));
        }
        ProductSnapshot = snapshot;
    }

    internal static MealPlanProduct Create(MealPlanDayId dayId, MealType mealType, ProductId productId, double amount) {
        if (dayId == MealPlanDayId.Empty) {
            throw new ArgumentException("Meal plan day id is required.", nameof(dayId));
        }
        if (productId == ProductId.Empty) {
            throw new ArgumentException("Product id is required.", nameof(productId));
        }
        DomainGuard.Defined(mealType, nameof(mealType));
        if (!double.IsFinite(amount) || amount is <= 0 or > MaximumAmount) {
            throw new ArgumentOutOfRangeException(nameof(amount), "Invalid planned product amount.");
        }

        var product = new MealPlanProduct {
            Id = MealPlanProductId.New(),
            MealPlanDayId = dayId,
            MealType = mealType,
            ProductId = productId,
            Amount = amount,
        };
        product.SetCreated();
        return product;
    }
}
