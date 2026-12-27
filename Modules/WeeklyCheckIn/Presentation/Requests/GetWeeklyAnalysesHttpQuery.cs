using System.ComponentModel.DataAnnotations;

namespace FoodDiary.Modules.WeeklyCheckIn.Presentation.Requests;

public sealed record GetWeeklyAnalysesHttpQuery([Required] DateOnly WeekStart, DateOnly? Before = null);
