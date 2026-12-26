using FoodDiary.Modules.Products.Domain.Contracts.Enums;
using FoodDiary.Modules.Products.Domain.Contracts.ValueObjects.Ids;

namespace FoodDiary.Modules.Products.Contracts.Models;

public record ProductMeasurementSnapshot(ProductId Id, MeasurementUnit BaseUnit, int MeasurementRevision) {
    // A missing revision can match only the original basis of a never-edited product.
    public bool MatchesMeasurement(int expectedRevision, string? expectedUnit) =>
        expectedRevision == MeasurementRevision &&
        (expectedUnit is null || string.Equals(expectedUnit, BaseUnit.ToString(), StringComparison.OrdinalIgnoreCase));
}
