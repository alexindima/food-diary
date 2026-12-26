using FoodDiary.Modules.Products.Domain.Contracts.Enums;
using FoodDiary.Modules.Products.Domain.Contracts.ValueObjects.Ids;

namespace FoodDiary.Modules.Products.Contracts.Models;

public sealed record ProductShoppingSnapshot(ProductId Id, string Name, MeasurementUnit BaseUnit, string? Category);
