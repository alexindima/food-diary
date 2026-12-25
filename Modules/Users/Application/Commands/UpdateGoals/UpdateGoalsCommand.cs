using FoodDiary.Application.Contracts.Common.Abstractions.Messaging;
using FoodDiary.Results;
using FoodDiary.Modules.Users.Contracts.Models;

namespace FoodDiary.Modules.Users.Application.Commands.UpdateGoals;

public record UpdateGoalsCommand(
    Guid? UserId,
    double? DailyCalorieTarget,
    double? ProteinTarget,
    double? FatTarget,
    double? CarbTarget,
    double? FiberTarget,
    double? WaterGoal,
    double? DesiredWeightKg,
    double? DesiredWaistCm,
    string ExpectedRevision,
    bool? CalorieCyclingEnabled = null,
    double? MondayCalories = null,
    double? TuesdayCalories = null,
    double? WednesdayCalories = null,
    double? ThursdayCalories = null,
    double? FridayCalories = null,
    double? SaturdayCalories = null,
    double? SundayCalories = null,
    bool DesiredWeightSpecified = false,
    bool DesiredWaistSpecified = false,
    bool? ScaleMacrosWithCalories = null
) : ICommand<Result<GoalsModel>>, IAtomicCommand, IUserRequest;
