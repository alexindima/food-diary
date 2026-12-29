using FoodDiary.Modules.MealPlanning.Domain.ValueObjects;
using FoodDiary.Modules.MealPlanning.Domain.ValueObjects.Ids;
using FoodDiary.Modules.MealPlanning.Domain.Enums;
using FoodDiary.Modules.Meals.Domain.Contracts.Enums;
using FoodDiary.Modules.Recipes.Domain.Contracts.ValueObjects.Ids;
using System.Globalization;
using FoodDiary.Domain.Primitives;
using UserIdType = FoodDiary.Modules.Users.Domain.Contracts.ValueObjects.Ids.UserId;

namespace FoodDiary.Modules.MealPlanning.Domain.Entities.MealPlans;

public sealed class MealPlan : AggregateRoot<MealPlanId> {
    private const int NameMaxLength = 256;
    private const int DescriptionMaxLength = 2048;
    private const int MaxDurationDays = 31;

    public string Name { get; private set; } = string.Empty;
    public string? Description { get; private set; }
    public DietType DietType { get; private set; }
    public int DurationDays { get; private set; }
    public double? TargetCaloriesPerDay { get; private set; }
    public bool IsCurated { get; private set; }
    public UserIdType? UserId { get; private set; }
    // Historical provenance. A saved copy remains usable after its catalog entry is retired.
    public MealPlanId? SourcePlanId { get; private set; }
    public DateOnly? StartDate { get; private set; }

    private readonly List<MealPlanDay> _days = [];
    public IReadOnlyCollection<MealPlanDay> Days => _days.AsReadOnly();

    private MealPlan() {
    }

    public static MealPlan CreateCuratedWithDuration(string name, string? description, DietType dietType,
        PlanDurationDays duration, double? targetCaloriesPerDay) {
        ArgumentNullException.ThrowIfNull(duration);
        return CreateCurated(name, description, dietType, duration.Value, targetCaloriesPerDay);
    }

    public static MealPlan CreateForUserWithDuration(UserIdType userId, string name, string? description,
        DietType dietType, PlanDurationDays duration, double? targetCaloriesPerDay) {
        ArgumentNullException.ThrowIfNull(duration);
        return CreateForUser(userId, name, description, dietType, duration.Value, targetCaloriesPerDay);
    }

    public MealPlanDay AddTypedDay(PlanDayNumber day) {
        ArgumentNullException.ThrowIfNull(day);
        return AddDay(day.Value);
    }

    public void UpdateCatalogWithDuration(string name, string? description, DietType dietType,
        PlanDurationDays duration, double? targetCaloriesPerDay, bool isPublished) {
        ArgumentNullException.ThrowIfNull(duration);
        UpdateCatalogDetails(name, description, dietType, duration.Value, targetCaloriesPerDay, isPublished);
    }

    public static MealPlan CreateCurated(
        string name,
        string? description,
        DietType dietType,
        int durationDays,
        double? targetCaloriesPerDay) {
        DomainGuard.Defined(dietType, nameof(dietType));
        var plan = new MealPlan {
            Id = MealPlanId.New(),
            Name = NormalizeName(name),
            Description = NormalizeDescription(description),
            DietType = dietType,
            DurationDays = NormalizeDuration(durationDays),
            TargetCaloriesPerDay = DomainGuard.PositiveFinite(targetCaloriesPerDay, nameof(targetCaloriesPerDay)),
            IsCurated = true,
            UserId = null,
        };
        plan.SetCreated();
        return plan;
    }

    public static MealPlan CreateForUser(
        UserIdType userId,
        string name,
        string? description,
        DietType dietType,
        int durationDays,
        double? targetCaloriesPerDay) {
        if (userId == UserIdType.Empty) {
            throw new ArgumentException("UserId is required.", nameof(userId));
        }

        DomainGuard.Defined(dietType, nameof(dietType));

        var plan = new MealPlan {
            Id = MealPlanId.New(),
            Name = NormalizeName(name),
            Description = NormalizeDescription(description),
            DietType = dietType,
            DurationDays = NormalizeDuration(durationDays),
            TargetCaloriesPerDay = DomainGuard.PositiveFinite(targetCaloriesPerDay, nameof(targetCaloriesPerDay)),
            IsCurated = false,
            UserId = userId,
        };
        plan.SetCreated();
        return plan;
    }

    public MealPlanDay AddDay(int dayNumber) => AddDay(dayNumber, markModified: true);

    public bool CanAssignRecipe(PlanDayNumber number, MealType type, bool replace) {
        ArgumentNullException.ThrowIfNull(number);
        if (UserId is null || number.Value > DurationDays || !Enum.IsDefined(type)) {
            return false;
        }
        MealPlanDay? day = _days.Find(day => day.DayNumber == number.Value);
        int matches = day?.Meals.Count(meal => meal.MealType == type) ?? 0;
        // A catalog copy can contain several meals of one type. Never guess which one to remove.
        return matches == (replace ? 1 : 0);
    }

    public void AssignRecipe(PlanDayNumber number, MealType type, MealPlanRecipeSnapshot recipe,
        PlannedServings servings, bool replace) {
        ArgumentNullException.ThrowIfNull(recipe);
        ArgumentNullException.ThrowIfNull(servings);
        if (recipe.Id == RecipeId.Empty || !CanAssignRecipe(number, type, replace)) {
            throw new InvalidOperationException("The selected meal does not match the personal plan.");
        }
        MealPlanDay day = _days.Find(day => day.DayNumber == number.Value) ?? AddTypedDay(number);
        day.AssignRecipe(type, recipe, servings);
        // Include the parent row's concurrency token when only children change.
        SetModified();
    }

    public bool CanStartOn(DateOnly date) =>
        UserId is not null && date > DateOnly.MinValue && date.DayNumber <= DateOnly.MaxValue.DayNumber - DurationDays + 1;

    public void Start(DateOnly date) {
        if (!CanStartOn(date)) {
            throw new ArgumentOutOfRangeException(nameof(date), "A personal plan must fit in the calendar.");
        }
        if (StartDate != date) {
            StartDate = date;
            SetModified();
        }
    }

    public void Finish() {
        if (StartDate.HasValue) {
            StartDate = null;
            SetModified();
        }
    }

    // Catalog templates retain null ownership when hidden. Adopted plans always have an owner.
    public void UpdateCatalogDetails(string name, string? description, DietType dietType,
        int durationDays, double? targetCaloriesPerDay, bool isPublished) {
        if (UserId is not null) {
            throw new InvalidOperationException("User-owned plans cannot be edited as catalog templates.");
        }

        string normalizedName = NormalizeName(name);
        string? normalizedDescription = NormalizeDescription(description);
        int normalizedDuration = NormalizeDuration(durationDays);
        DomainGuard.Defined(dietType, nameof(dietType));
        double? calories = DomainGuard.PositiveFinite(targetCaloriesPerDay, nameof(targetCaloriesPerDay));
        Name = normalizedName;
        Description = normalizedDescription;
        DietType = dietType;
        DurationDays = normalizedDuration;
        TargetCaloriesPerDay = calories;
        IsCurated = isPublished;
        _days.Clear();
        SetModified();
    }

    private MealPlanDay AddDay(int dayNumber, bool markModified) {
        if (dayNumber <= 0 || dayNumber > DurationDays) {
            throw new ArgumentOutOfRangeException(
                nameof(dayNumber),
                string.Create(CultureInfo.InvariantCulture, $"Day number must be between 1 and the plan duration ({DurationDays})."));
        }

        if (_days.Exists(d => d.DayNumber == dayNumber)) {
            throw new InvalidOperationException(string.Create(CultureInfo.InvariantCulture, $"Day {dayNumber} already exists in this plan."));
        }

        var day = MealPlanDay.Create(Id, dayNumber);
        _days.Add(day);
        if (markModified) {
            SetModified();
        }

        return day;
    }

    public MealPlan Adopt(UserIdType userId) {
        if (userId == UserIdType.Empty) {
            throw new ArgumentException("UserId is required.", nameof(userId));
        }

        var adopted = new MealPlan {
            Id = MealPlanId.New(),
            SourcePlanId = Id,
            Name = Name,
            Description = Description,
            DietType = DietType,
            DurationDays = DurationDays,
            TargetCaloriesPerDay = TargetCaloriesPerDay,
            IsCurated = false,
            UserId = userId,
        };
        adopted.SetCreated();

        foreach (MealPlanDay sourceDay in _days.OrderBy(d => d.DayNumber)) {
            MealPlanDay newDay = adopted.AddDay(sourceDay.DayNumber, markModified: false);
            foreach (MealPlanMeal sourceMeal in sourceDay.Meals) {
                // A legacy catalog entry may reference a recipe hidden from this viewer.
                if (sourceMeal.RecipeSnapshot is { } recipe) {
                    newDay.AddMealOnCreation(sourceMeal.MealType, recipe.Id, sourceMeal.Servings)
                        .SetRecipeSnapshot(recipe);
                }
            }
        }

        return adopted;
    }

    private static string NormalizeName(string value) {
        if (string.IsNullOrWhiteSpace(value)) {
            throw new ArgumentException("Name is required.", nameof(value));
        }

        string normalized = value.Trim();
        return normalized.Length > NameMaxLength
            ? throw new ArgumentOutOfRangeException(nameof(value), $"Name must be at most {NameMaxLength} characters.")
            : normalized;
    }

    private static string? NormalizeDescription(string? value) {
        if (string.IsNullOrWhiteSpace(value)) {
            return null;
        }

        string normalized = value.Trim();
        return normalized.Length > DescriptionMaxLength
            ? throw new ArgumentOutOfRangeException(nameof(value), $"Description must be at most {DescriptionMaxLength} characters.")
            : normalized;
    }

    private static int NormalizeDuration(int value) {
        return value is <= 0 or > MaxDurationDays
            ? throw new ArgumentOutOfRangeException(nameof(value), $"Duration must be between 1 and {MaxDurationDays} days.")
            : value;
    }
}
