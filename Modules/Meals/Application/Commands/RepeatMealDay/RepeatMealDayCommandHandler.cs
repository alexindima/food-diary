using FoodDiary.Application.Contracts.Common.Abstractions.Messaging;
using FoodDiary.Application.Contracts.Common.Abstractions.Results;
using FoodDiary.Application.Contracts.Common.Validation;
using FoodDiary.Modules.Meals.Application.Abstractions.Common;
using FoodDiary.Modules.Meals.Application.Services;
using FoodDiary.Modules.Meals.Contracts.Common;
using FoodDiary.Modules.Meals.Domain.Contracts.ValueObjects.Ids;
using FoodDiary.Modules.Meals.Domain.Entities;
using FoodDiary.Modules.Meals.Service.Contracts.Models;
using FoodDiary.Modules.Users.Access.Contracts.Common;
using FoodDiary.Modules.Users.Contracts.Common;
using FoodDiary.Modules.Users.Contracts.Models;
using FoodDiary.Modules.Users.Domain.Contracts.ValueObjects.Ids;
using FoodDiary.Results;

namespace FoodDiary.Modules.Meals.Application.Commands.RepeatMealDay;

public sealed class RepeatMealDayCommandHandler(
    IUserCalendarProfileReadService profiles,
    IMealDayRepeatStore store,
    IMealWriteRepository writes,
    IMealNutritionService nutrition,
    IMealDayUndoProtector undo,
    IMealAchievementEvaluationRequest achievements,
    TimeProvider clock) : ICommandHandler<RepeatMealDayCommand, Result<RepeatedMealDayModel>> {
    public async Task<Result<RepeatedMealDayModel>> Handle(RepeatMealDayCommand command, CancellationToken cancellationToken) {
        Result<UserCalendarProfileModel> profile = await CurrentUserAccessResolver.ResolveAsync(
            command.UserId, profiles.GetCalendarProfileAsync, user => user.Id, cancellationToken);
        if (profile.IsFailure) {
            return Result.Failure<RepeatedMealDayModel>(profile.Error);
        }

        if (!ValidSelection(command) || string.IsNullOrWhiteSpace(command.TimeZoneId) ||
            !LocalCalendar.TryResolve(command.TimeZoneId, offsetMinutes: null, out TimeZoneInfo zone)) {
            return Result.Failure<RepeatedMealDayModel>(Errors.Validation.Invalid(
                nameof(command.Items), "Invalid day, time zone, selection, revisions or servings."));
        }

        // Older profiles may have no usable IANA zone. In that case honor the valid
        // client fallback used for the preview. Accept equivalent IANA aliases.
        if (!string.IsNullOrWhiteSpace(profile.Value.TimeZoneId) &&
            LocalCalendar.TryResolve(profile.Value.TimeZoneId, offsetMinutes: null, out TimeZoneInfo stored) &&
            !string.Equals(stored.Id, zone.Id, StringComparison.Ordinal) && !stored.HasSameRules(zone)) {
            return Result.Failure<RepeatedMealDayModel>(MealErrors.Changed());
        }

        var owner = new UserId(profile.Value.Id);
        IReadOnlyList<Meal>? locked = await store.LockForRepeatAsync(owner,
            [.. command.Items.Select(item => new MealId(item.MealId))],
            LocalCalendar.StartOfDayUtc(command.TargetDate, zone),
            LocalCalendar.StartOfDayUtc(command.TargetDate.AddDays(1), zone), cancellationToken);
        if (locked is null) {
            return Result.Failure<RepeatedMealDayModel>(Errors.Validation.Invalid(
                nameof(command.Items), "Too many meals or items for this day."));
        }

        var meals = locked.ToDictionary(meal => meal.Id.Value);
        if (meals.Count != command.Items.Count + command.TargetMeals.Count ||
            !command.Items.All(item => Matches(item.MealId, item.ExpectedRevision, command.SourceDate)) ||
            !command.TargetMeals.All(item => Matches(item.MealId, item.ExpectedRevision, command.TargetDate))) {
            return Result.Failure<RepeatedMealDayModel>(MealErrors.Changed());
        }

        MealComposition[] existing = [.. command.TargetMeals.Select(item => new MealComposition(meals[item.MealId]))];
        List<Meal> copies = [];
        foreach (RepeatMealDayItem item in command.Items) {
            Meal source = meals[item.MealId];
            DateTime local = TimeZoneInfo.ConvertTimeFromUtc(source.Date, zone);
            var destination = command.TargetDate.ToDateTime(TimeOnly.FromDateTime(local));
            if (zone.IsInvalidTime(destination)) {
                return Result.Failure<RepeatedMealDayModel>(Errors.Validation.Invalid(
                    nameof(command.TargetDate), "Meal time does not exist on this date."));
            }

            // Prefer the first occurrence of an ambiguous local time, as on the diary calendar.
            TimeSpan offset = zone.IsAmbiguousTime(destination)
                ? zone.GetAmbiguousTimeOffsets(destination).Max()
                : zone.GetUtcOffset(destination);
            var targetUtc = new DateTime(destination.Ticks - offset.Ticks, DateTimeKind.Utc);
            Result<Meal> copy = await MealRepeater.CreateAsync(
                source, targetUtc, source.MealType, item.Servings, nutrition, cancellationToken);
            if (copy.IsFailure) {
                return Result.Failure<RepeatedMealDayModel>(copy.Error);
            }
            // A target recorded before recipe snapshots has no serving revision either.
            if (!item.AllowDuplicate && existing.Length > 0 &&
                (existing.Any(new MealComposition(copy.Value).Matches) ||
                    (source.Items.Any(i => i.IsRecipe && !i.HasNutritionSnapshot) &&
                     existing.Any(new MealComposition(source, item.Servings).Matches)))) {
                return Result.Failure<RepeatedMealDayModel>(MealErrors.Changed());
            }
            copies.Add(copy.Value);
        }

        foreach (Meal meal in copies) {
            await writes.AddAsync(meal, cancellationToken);
        }
        await achievements.EnqueueAsync(owner, cancellationToken);
        DateTime expires = clock.GetUtcNow().UtcDateTime.AddSeconds(30);
        var receipt = new MealDayUndoReceipt(expires,
            [.. copies.Select(meal => new MealDayUndoEntry(meal.Id, meal.GetEditRevision()))]);
        return Result.Success(new RepeatedMealDayModel(undo.Protect(owner, receipt), expires, copies.Count));

        bool Matches(Guid id, string revision, DateOnly date) =>
            meals.TryGetValue(id, out Meal? meal) && meal.UserId == owner &&
            LocalCalendar.DateAt(meal.Date, zone) == date &&
            string.Equals(revision, meal.GetEditRevision(), StringComparison.Ordinal);
    }

    private static bool ValidSelection(RepeatMealDayCommand command) {
        if (command.SourceDate == command.TargetDate || command.SourceDate == DateOnly.MinValue || command.SourceDate == DateOnly.MaxValue ||
            command.TargetDate == DateOnly.MinValue || command.TargetDate.DayNumber >= DateOnly.MaxValue.DayNumber - 1 ||
            command.Items is not { Count: > 0 and <= 50 } ||
            command.TargetMeals is not { Count: <= PaginationPolicy.MaxCollectionSize }) {
            return false;
        }
        HashSet<Guid> seen = [];
        return command.Items.All(item => item is not null && MealRepeater.IsValidServings(item.Servings) &&
                Valid(item.MealId, item.ExpectedRevision)) &&
            command.TargetMeals.All(item => item is not null && Valid(item.MealId, item.ExpectedRevision));

        bool Valid(Guid id, string revision) => id != Guid.Empty && seen.Add(id) &&
            !string.IsNullOrWhiteSpace(revision) && revision.Length <= 128;
    }
}
