using FoodDiary.Modules.AiPromptTemplates.PersistenceModel;
using FoodDiary.Modules.EmailTemplates.PersistenceModel;
using FoodDiary.Modules.Favorites.PersistenceModel;
using FoodDiary.Modules.FeatureRollouts.PersistenceModel;
using FoodDiary.Modules.MealPlanning.PersistenceModel;
using FoodDiary.Modules.Users.PersistenceModel;
using FoodDiary.Modules.Wearables.PersistenceModel;
using FoodDiary.Modules.Recipes.PersistenceModel;
using FoodDiary.Modules.RecipeCommunity.PersistenceModel;
using FoodDiary.Modules.RecentItems.PersistenceModel;
using FoodDiary.Modules.Products.PersistenceModel;
using FoodDiary.Modules.Meals.PersistenceModel;
using FoodDiary.Modules.Images.PersistenceModel;
using FoodDiary.Modules.Gamification.PersistenceModel;
using FoodDiary.Modules.Exercises.PersistenceModel;
using FoodDiary.Modules.Dietologist.PersistenceModel;
using FoodDiary.Modules.Identity.PersistenceModel;
using FoodDiary.Modules.Cycles.PersistenceModel;
using FoodDiary.Modules.ContentReports.PersistenceModel;
using FoodDiary.Modules.Billing.PersistenceModel;
using FoodDiary.Modules.Fasting.PersistenceModel;
using FoodDiary.Modules.Lessons.PersistenceModel;
using FoodDiary.Modules.Notifications.PersistenceModel;
using FoodDiary.Modules.BodyMetrics.PersistenceModel;
using FoodDiary.Modules.Ai.PersistenceModel;
using FoodDiary.Modules.Admin.PersistenceModel;
using FoodDiary.Modules.Hydration.PersistenceModel;
using FoodDiary.Modules.WeeklyGoals.PersistenceModel;

namespace FoodDiary.ArchitectureTests;

[ExcludeFromCodeCoverage]
public sealed class ScalarPersistenceBoundaryTests {
    [Theory]
    [InlineData(typeof(RecipesPersistenceModelRegistration), "Recipes")]
    [InlineData(typeof(MealsPersistenceModelRegistration), "Meals")]
    [InlineData(typeof(ProductsPersistenceModelRegistration), "Products")]
    [InlineData(typeof(EmailTemplatesPersistenceModelRegistration), "EmailTemplates")]
    [InlineData(typeof(FavoritesPersistenceModelRegistration), "Favorites")]
    [InlineData(typeof(FeatureRolloutsPersistenceModelRegistration), "FeatureRollouts")]
    [InlineData(typeof(MealPlanningPersistenceModelRegistration), "MealPlanning")]
    [InlineData(typeof(UsersPersistenceModelRegistration), "Users")]
    [InlineData(typeof(DietologistPersistenceModelRegistration), "Dietologist")]
    [InlineData(typeof(RecipeCommunityPersistenceModelRegistration), "RecipeCommunity")]
    [InlineData(typeof(AdminPersistenceModelRegistration), "Admin")]
    [InlineData(typeof(IdentityPersistenceModelRegistration), "Identity")]
    [InlineData(typeof(FastingPersistenceModelRegistration), "Fasting")]
    [InlineData(typeof(BillingPersistenceModelRegistration), "Billing")]
    [InlineData(typeof(ContentReportsPersistenceModelRegistration), "ContentReports")]
    [InlineData(typeof(LessonsPersistenceModelRegistration), "Lessons")]
    [InlineData(typeof(GamificationPersistenceModelRegistration), "Gamification")]
    [InlineData(typeof(NotificationsPersistenceModelRegistration), "Notifications")]
    [InlineData(typeof(AiPersistenceModelRegistration), "Ai")]
    [InlineData(typeof(AiPromptTemplatesPersistenceModelRegistration), "AiPromptTemplates")]
    [InlineData(typeof(ImagesPersistenceModelBuilderExtensions), "Images")]
    [InlineData(typeof(CyclesPersistenceModelRegistration), "Cycles")]
    [InlineData(typeof(BodyMetricsPersistenceModelRegistration), "BodyMetrics")]
    [InlineData(typeof(WearablesPersistenceModelRegistration), "Wearables")]
    [InlineData(typeof(HydrationPersistenceModelRegistration), "Hydration")]
    [InlineData(typeof(RecentItemsPersistenceModelRegistration), "RecentItems")]
    [InlineData(typeof(ExercisesPersistenceModelRegistration), "Exercises")]
    [InlineData(typeof(WeeklyGoalsPersistenceModelRegistration), "WeeklyGoals")]
    public void PersistenceModel_DoesNotReferenceForeignDomainAssemblies(Type registration, string owner) {
        Assert.DoesNotContain(registration.Assembly.GetReferencedAssemblies(), reference =>
            reference.Name!.StartsWith("FoodDiary.Modules.", StringComparison.Ordinal)
            && reference.Name.EndsWith(".Domain", StringComparison.Ordinal)
            && !string.Equals(reference.Name, $"FoodDiary.Modules.{owner}.Domain", StringComparison.Ordinal));
    }
}
