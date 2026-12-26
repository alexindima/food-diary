using FoodDiary.Modules.Products.Domain.Contracts.Enums;
using FoodDiary.Modules.Products.Domain.Contracts.ValueObjects.Ids;

namespace FoodDiary.Modules.Products.Contracts.Models;

public sealed record ProductNutritionSnapshot(
    ProductId Id,
    string Name,
    string? ImageUrl,
    MeasurementUnit BaseUnit,
    double BaseAmount,
    double CaloriesPerBase,
    double ProteinsPerBase,
    double FatsPerBase,
    double CarbsPerBase,
    double FiberPerBase,
    double AlcoholPerBase,
    ProductNutrient UnknownNutrients,
    int MeasurementRevision) : ProductMeasurementSnapshot(Id, BaseUnit, MeasurementRevision);
