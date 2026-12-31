namespace FoodDiary.Modules.Dietologist.Presentation.Requests;

public sealed record CreateRecommendationHttpRequest(string Text, Guid? MealId = null);
