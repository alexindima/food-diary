using System.Security.Cryptography;
using System.Text.Json;

namespace FoodDiary.Modules.Meals.Domain.Entities;

public static class MealEditRevision {
    // Hash only the owned graph. Enrichment, favorites and source catalog changes are independent.
    public static string GetEditRevision(this Meal meal) {
        var state = new {
            meal.Id.Value,
            DateMicroseconds = meal.Date.Ticks / TimeSpan.TicksPerMicrosecond,
            meal.MealType,
            meal.Comment,
            meal.ImageUrl,
            Image = meal.ImageAssetId?.Value,
            meal.PreMealSatietyLevel,
            meal.PostMealSatietyLevel,
            meal.IsNutritionAutoCalculated,
            meal.ManualCalories,
            meal.ManualProteins,
            meal.ManualFats,
            meal.ManualCarbs,
            meal.ManualFiber,
            meal.ManualAlcohol,
            Items = meal.Items.OrderBy(item => item.Id.Value).Select(item => new {
                item.Id.Value,
                Product = item.ProductId?.Value,
                Recipe = item.RecipeId?.Value,
                Source = item.SourceAiItemId?.Value,
                item.Origin,
                item.Amount,
            }),
            Sessions = meal.AiSessions.OrderBy(session => session.Id.Value).Select(session => new {
                session.Id.Value,
                Image = session.ImageAssetId?.Value,
                session.Source,
                session.Status,
                Time = session.RecognizedAtUtc.Ticks / TimeSpan.TicksPerMicrosecond,
                session.Notes,
                Items = session.Items.OrderBy(item => item.Id.Value).Select(item => new {
                    item.Id.Value,
                    item.NameEn,
                    item.NameLocal,
                    item.Amount,
                    item.Unit,
                    item.Calories,
                    item.Proteins,
                    item.Fats,
                    item.Carbs,
                    item.Fiber,
                    item.Alcohol,
                    item.Confidence,
                    item.Resolution,
                }),
            }),
        };
        return Convert.ToHexStringLower(SHA256.HashData(JsonSerializer.SerializeToUtf8Bytes(state)));
    }
}
