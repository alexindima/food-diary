namespace FoodDiary.Modules.MealPlanning.Application.Abstractions.MealPlans.Common;

public enum PersonalPlanDeleteResult {
    NotFound = 0,
    ScheduleConflict = 1,
    Deleted = 2,
}
