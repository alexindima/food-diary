using System.Text.Json.Serialization;

namespace FoodDiary.Modules.Meals.Presentation.Requests;

public sealed record CreatePlannedProductHttpRequest(
    Guid PlanProductId, Guid ProductId, [property: JsonRequired] DateOnly Date, double Amount,
    string ExpectedUnit, [property: JsonRequired] int ExpectedMeasurementRevision);
