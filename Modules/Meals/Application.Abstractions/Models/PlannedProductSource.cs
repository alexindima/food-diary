using FoodDiary.Modules.Meals.Domain.Contracts.Enums;
using FoodDiary.Modules.Products.Domain.Contracts.ValueObjects.Ids;

namespace FoodDiary.Modules.Meals.Application.Abstractions.Models;

public sealed record PlannedProductSource(ProductId ProductId, MealType MealType, bool AlreadyLogged);
