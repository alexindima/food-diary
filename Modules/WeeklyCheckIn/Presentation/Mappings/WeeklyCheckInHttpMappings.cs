using FoodDiary.Modules.WeeklyCheckIn.Application.Models;
using FoodDiary.Modules.WeeklyCheckIn.Application.Queries.GetWeeklyCheckIn;
using FoodDiary.Modules.WeeklyCheckIn.Presentation.Responses;
using FoodDiary.Modules.WeeklyCheckIn.Presentation.Requests;

namespace FoodDiary.Modules.WeeklyCheckIn.Presentation.Mappings;

public static class WeeklyCheckInHttpMappings {
    extension(GetWeeklyCheckInHttpQuery query) {
        public GetWeeklyCheckInQuery ToQuery(Guid userId) => new(userId, query.WeekStart, query.TimeZoneId);
    }

    extension(WeeklyCheckInModel model) {
        public WeeklyCheckInHttpResponse ToHttpResponse() =>
                new(
                    model.ThisWeek.ToHttpResponse(),
                    model.LastWeek.ToHttpResponse(),
                    model.Trends.ToHttpResponse(),
                    model.Suggestions);
    }

    extension(WeekSummaryModel model) {
        private WeekSummaryHttpResponse ToHttpResponse() =>
                new(
                    model.TotalCalories,
                    model.AvgDailyCalories,
                    model.AvgProteins,
                    model.AvgFats,
                    model.AvgCarbs,
                    model.MealsLogged,
                    model.DaysLogged,
                    model.WeightStart,
                    model.WeightEnd,
                    model.WaistStart,
                    model.WaistEnd,
                    model.TotalHydrationMl,
                    model.AvgDailyHydrationMl) {
                    AvgLoggedCalories = model.AvgLoggedCalories,
                    AvgLoggedProteins = model.AvgLoggedProteins,
                    AvgLoggedFats = model.AvgLoggedFats,
                    AvgLoggedCarbs = model.AvgLoggedCarbs,
                    AvgLoggedHydrationMl = model.AvgLoggedHydrationMl,
                    HydrationDaysLogged = model.HydrationDaysLogged,
                    Days = [.. model.Days.Select(static day => new WeekDayHttpResponse(
                        day.Date, day.MealCount, day.Calories, day.BreakfastCalories,
                        day.LunchCalories, day.DinnerCalories, day.SnackCalories, day.OtherCalories))],
                };
    }

    extension(WeekTrendModel model) {
        private WeekTrendHttpResponse ToHttpResponse() =>
                new(
                    model.CalorieChange,
                    model.ProteinChange,
                    model.FatChange,
                    model.CarbChange,
                    model.WeightChange,
                    model.WaistChange,
                    model.HydrationChange,
                    model.MealsLoggedChange);
    }
}
