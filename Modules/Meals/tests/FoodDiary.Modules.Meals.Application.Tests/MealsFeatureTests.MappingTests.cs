using FoodDiary.Modules.Meals.Application.Mappings;
using FoodDiary.Modules.Meals.Domain.Contracts.Enums;
using FoodDiary.Modules.Meals.Contracts.Models;

using FoodDiary.Modules.Meals.Service.Contracts.Models;

namespace FoodDiary.Modules.Meals.Application.Tests;

public partial class MealsFeatureTests {

    [Fact]
    public void MealMappings_ToModel_MapsReadModelAndFavoriteState() {
        var mealId = Guid.NewGuid();
        var favoriteMealId = Guid.NewGuid();
        var meal = new MealProjectionReadModel(
            mealId,
            new DateTime(2026, 3, 26, 12, 0, 0, DateTimeKind.Utc),
            MealType.Lunch,
            "Read model meal",
            ImageUrl: null,
            ImageAssetId: null,
            TotalCalories: 500,
            TotalProteins: 30,
            TotalFats: 20,
            TotalCarbs: 45,
            TotalFiber: 8,
            TotalAlcohol: 0,
            IsNutritionAutoCalculated: true,
            ManualCalories: null,
            ManualProteins: null,
            ManualFats: null,
            ManualCarbs: null,
            ManualFiber: null,
            ManualAlcohol: null,
            PreMealSatietyLevel: 4,
            PostMealSatietyLevel: 7,
            Items: [],
            AiSessions: []);

        MealModel model = meal.ToModel(isFavorite: true, favoriteMealId: favoriteMealId);

        Assert.Multiple(
            () => Assert.Equal(mealId, model.Id),
            () => Assert.Equal("Read model meal", model.Comment),
            () => Assert.True(model.IsFavorite),
            () => Assert.Equal(favoriteMealId, model.FavoriteMealId),
            () => Assert.Equal(500, model.TotalCalories),
            () => Assert.Empty(model.Items),
            () => Assert.Empty(model.AiSessions));
    }

    [Fact]
    public void MealMappings_ToModel_UsesPartialManualNutritionOnlyForManualMeals() {
        MealProjectionReadModel meal = CreateReadModelWithAiItem(Guid.NewGuid(), Guid.NewGuid(), Guid.NewGuid()) with {
            IsNutritionAutoCalculated = false,
            TotalCalories = 600,
            TotalProteins = 35,
            TotalFats = 25,
            TotalCarbs = 55,
            TotalFiber = 10,
            TotalAlcohol = 0,
            ManualCalories = 200,
            ManualProteins = null,
            ManualFats = null,
            ManualCarbs = null,
            ManualFiber = null,
            ManualAlcohol = null,
            Comment = "Private",
            Revision = "owner-only",
        };

        MealModel manual = meal.ToModel(isOwnedByCurrentUser: false);
        MealModel automatic = (meal with { IsNutritionAutoCalculated = true }).ToModel();

        Assert.Multiple(
            () => Assert.Equal(78, manual.QualityScore),
            () => Assert.Equal("green", manual.QualityGrade),
            () => Assert.Null(manual.Comment),
            () => Assert.Null(manual.Revision),
            () => Assert.Equal(38, automatic.QualityScore),
            () => Assert.Equal("yellow", automatic.QualityGrade),
            () => Assert.Equal("Private", automatic.Comment),
            () => Assert.Equal("owner-only", automatic.Revision));
    }

    [Fact]
    public void MealMappings_ToModel_MapsReadModelAiSessionsAndItems() {
        var mealId = Guid.NewGuid();
        var sessionId = Guid.NewGuid();
        var aiItemId = Guid.NewGuid();
        MealProjectionReadModel meal = CreateReadModelWithAiItem(mealId, sessionId, aiItemId);

        MealModel model = meal.ToModel();

        MealAiSessionModel session = Assert.Single(model.AiSessions);
        MealAiItemModel item = Assert.Single(session.Items);
        Assert.Equal(sessionId, session.Id);
        Assert.Equal("Text", session.Source);
        Assert.Equal("Completed", session.Status);
        Assert.Equal("recognized", session.Notes);
        Assert.Equal(aiItemId, item.Id);
        Assert.Equal("Soup", item.NameEn);
        Assert.Equal("Soup local", item.NameLocal);
        Assert.Equal(0.91, item.Confidence);
        Assert.Equal("Candidate", item.Resolution);
    }

    [Fact]
    public void MealMappings_ToModel_ReadsRecognizedPortionsByCaloriesRatherThanId() {
        MealProjectionReadModel meal = CreateReadModelWithAiItem(Guid.NewGuid(), Guid.NewGuid(), Guid.Empty);
        MealAiSessionProjectionReadModel session = Assert.Single(meal.AiSessions);
        MealAiItemProjectionReadModel source = Assert.Single(session.Items);
        MealAiItemProjectionReadModel tea = source with { NameEn = "Tea", Amount = 250, Unit = "ml", Calories = 1 };
        MealAiItemProjectionReadModel toast = source with { Id = Guid.NewGuid(), NameEn = "Toast", Amount = 45, Calories = 120 };
        MealAiItemProjectionReadModel salmon = source with { Id = Guid.NewGuid(), NameEn = "Salmon", Amount = 60, Calories = 120 };
        meal = meal with { AiSessions = [session with { Items = [tea, toast, salmon] }] };

        MealAiSessionModel mapped = Assert.Single(meal.ToModel().AiSessions);

        Assert.Equal(new[] { (salmon.NameEn, 60d, 120d), (toast.NameEn, 45d, 120d), (tea.NameEn, 250d, 1d) },
            mapped.Items.Select(item => (item.NameEn, item.Amount, item.Calories)));
    }

}
