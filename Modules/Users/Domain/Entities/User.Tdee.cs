using FoodDiary.Domain.Primitives;
using ActivityLevelCode = FoodDiary.Modules.Users.Domain.Contracts.Enums.ActivityLevel;
using FoodDiary.Modules.Users.Domain.ValueObjects;

namespace FoodDiary.Modules.Users.Domain.Entities;

public sealed partial class User {
    private const double KcalPerKgBodyWeight = 7700.0;

    /// <summary>
    /// Calculates Basal Metabolic Rate using the Mifflin-St Jeor equation.
    /// Returns null if required profile data (weight, height, birth date, gender) is missing.
    /// </summary>
    public double? CalculateBmr() => CalculateBmrFromProfile(BmrCalculationInput.FromStoredProfile(WeightKg, HeightCm, BirthDate, Gender));

    public static double? CalculateBmr(double? weightKg, double? heightCm, DateTime? birthDate, string? gender) {
        return CalculateBmrFromProfile(BmrCalculationInput.FromStoredProfile(weightKg, heightCm, birthDate, gender));
    }

    public static double? CalculateBmrFromProfile(BmrCalculationInput input) {
        ArgumentNullException.ThrowIfNull(input);
        double? weightKg = input.WeightKg;
        double? heightCm = input.HeightCm;
        ProfileBirthDate? birthDate = input.BirthDate;
        string? gender = input.Gender;
        if (weightKg is null || heightCm is null || birthDate is null || gender is null) {
            return null;
        }

        int age = CalculateAge(birthDate, DomainTime.UtcNow);
        if (age <= 0) {
            return null;
        }

        // Mifflin-St Jeor: 10 * weight(kg) + 6.25 * height(cm) - 5 * age + offset
        double bmr = (10.0 * weightKg.Value) + (6.25 * heightCm.Value) - (5.0 * age);

        bmr += gender.ToUpperInvariant() switch {
            "M" => 5.0,
            _ => -161.0,
        };

        return bmr > 0 && double.IsFinite(bmr)
            ? Math.Round(bmr, 0, MidpointRounding.ToEven)
            : null;
    }

    /// <summary>
    /// Estimates TDEE by multiplying BMR by the activity level multiplier.
    /// Returns null if BMR or the chosen activity level is missing.
    /// </summary>
    public double? CalculateEstimatedTdee() => CalculateEstimatedTdee(CalculateBmr(), ActivityLevel);

    public static double? CalculateEstimatedTdee(double? bmr, ActivityLevelCode? activityLevel) {
        if (bmr is null || activityLevel is null) {
            return null;
        }

        double multiplier = GetActivityMultiplier(activityLevel.Value);
        double estimatedTdee = bmr.Value * multiplier;
        return double.IsFinite(estimatedTdee)
            ? Math.Round(estimatedTdee, 0, MidpointRounding.ToEven)
            : null;
    }

    internal static double GetActivityMultiplier(ActivityLevelCode level) {
        return level switch {
            ActivityLevelCode.Minimal => 1.2,
            ActivityLevelCode.Light => 1.375,
            ActivityLevelCode.Moderate => 1.55,
            ActivityLevelCode.High => 1.725,
            ActivityLevelCode.Extreme => 1.9,
            _ => throw new ArgumentOutOfRangeException(nameof(level), "Activity level must be one of the supported values."),
        };
    }

    private static int CalculateAge(ProfileBirthDate profileBirthDate, DateTime now) {
        DateOnly birthDate = profileBirthDate.CalendarDay;
        int age = now.Year - birthDate.Year;
        if (DateOnly.FromDateTime(now) < birthDate.AddYears(age)) {
            age--;
        }

        return age;
    }
}
