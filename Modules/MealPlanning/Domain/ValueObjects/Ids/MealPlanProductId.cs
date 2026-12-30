using FoodDiary.Domain.Primitives;

namespace FoodDiary.Modules.MealPlanning.Domain.ValueObjects.Ids;

public readonly record struct MealPlanProductId(Guid Value) : IEntityId<Guid> {
    public static MealPlanProductId New() => new(Guid.NewGuid());
    public static MealPlanProductId Empty => new(Guid.Empty);

    public static implicit operator Guid(MealPlanProductId id) => id.Value;
    public static explicit operator MealPlanProductId(Guid value) => new(value);

    public override string ToString() => Value.ToString();
}
