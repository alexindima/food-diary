using FoodDiary.Application.Contracts.Common.Abstractions.Messaging;
using FoodDiary.Application.Contracts.Common.Abstractions.Results;
using FoodDiary.Application.Contracts.Common.Validation;
using FoodDiary.Modules.Meals.Application.Abstractions.Common;
using FoodDiary.Modules.Meals.Application.Common.Validation;
using FoodDiary.Modules.Meals.Application.Services;
using FoodDiary.Modules.Meals.Contracts.Common;
using FoodDiary.Modules.Meals.Domain.Contracts.Enums;
using FoodDiary.Modules.Meals.Domain.Contracts.ValueObjects.Ids;
using FoodDiary.Modules.Meals.Domain.Entities;
using FoodDiary.Modules.Meals.Service.Contracts.Models;
using FoodDiary.Modules.Users.Access.Contracts.Common;
using FoodDiary.Modules.Users.Contracts.Common;
using FoodDiary.Modules.Users.Contracts.Models;
using FoodDiary.Modules.Users.Domain.Contracts.ValueObjects.Ids;
using FoodDiary.Results;

namespace FoodDiary.Modules.Meals.Application.Commands.RepeatMealSelection;

public sealed class RepeatMealSelectionCommandHandler(
    IUserCalendarProfileReadService profiles,
    IMealDayRepeatStore store,
    IMealWriteRepository writes,
    IMealNutritionService nutrition,
    IMealDayUndoProtector undo,
    IMealAchievementEvaluationRequest achievements,
    TimeProvider clock) : ICommandHandler<RepeatMealSelectionCommand, Result<RepeatedMealDayModel>> {
    public async Task<Result<RepeatedMealDayModel>> Handle(RepeatMealSelectionCommand command, CancellationToken cancellationToken) {
        Result<UserCalendarProfileModel> profile = await CurrentUserAccessResolver.ResolveAsync(
            command.UserId, profiles.GetCalendarProfileAsync, user => user.Id, cancellationToken);
        if (profile.IsFailure) {
            return Result.Failure<RepeatedMealDayModel>(profile.Error);
        }
        const string invalidSelection = "Invalid meal, revision, type, selection or servings.";
        Result<MealId> sourceIdResult = RequiredIdParser.Parse(command.MealId, nameof(command), invalidSelection, static value => new MealId(value));
        if (sourceIdResult.IsFailure) {
            return RequiredIdParser.ToFailure<RepeatedMealDayModel, MealId>(sourceIdResult);
        }
        if (string.IsNullOrWhiteSpace(command.ExpectedRevision) || command.ExpectedRevision.Length > 128 ||
            !SharedEnumValueParser.TryParse(command.MealType, out MealType type) || !Enum.IsDefined(type) ||
            !type.ToString().Equals(command.MealType, StringComparison.OrdinalIgnoreCase) ||
            !TryGetAmounts(command, out Dictionary<Guid, double>? amounts)) {
            return Result.Failure<RepeatedMealDayModel>(Errors.Validation.Invalid(nameof(command), invalidSelection));
        }

        if (command.TargetDate.Kind != DateTimeKind.Utc ||
            !LocalCalendar.TryResolve(command.TimeZoneId, offsetMinutes: null, out TimeZoneInfo zone)) {
            return InvalidDate();
        }
        if (profile.Value.TimeZoneId is { } storedId && LocalCalendar.TryResolve(storedId, offsetMinutes: null, out TimeZoneInfo stored)) {
            if (command.TimeZoneId is not null && !string.Equals(stored.Id, zone.Id, StringComparison.Ordinal) && !stored.HasSameRules(zone)) {
                return Result.Failure<RepeatedMealDayModel>(MealErrors.Changed());
            }
            zone = stored;
        }
        DateOnly day = LocalCalendar.DateAt(command.TargetDate, zone);
        if (day == DateOnly.MinValue || day.DayNumber >= DateOnly.MaxValue.DayNumber - 1) {
            return InvalidDate();
        }
        DateTime start = LocalCalendar.StartOfDayUtc(day, zone);
        DateTime end = LocalCalendar.StartOfDayUtc(day.AddDays(1), zone);
        var owner = new UserId(profile.Value.Id);
        MealId sourceId = sourceIdResult.Value;
        IReadOnlyList<Meal>? locked = await store.LockForRepeatAsync(owner, [sourceId], start, end, cancellationToken);
        if (locked is null) {
            return Result.Failure<RepeatedMealDayModel>(Errors.Validation.Invalid(
                nameof(command.TargetDate), "Too many meals or items for this day."));
        }
        Meal? source = locked.SingleOrDefault(meal => meal.Id == sourceId && meal.UserId == owner);
        if (source is null) {
            return Result.Failure<RepeatedMealDayModel>(MealErrors.NotFound(sourceId.Value));
        }
        if (!string.Equals(command.ExpectedRevision, source.GetEditRevision(), StringComparison.Ordinal)) {
            return Result.Failure<RepeatedMealDayModel>(MealErrors.Changed());
        }

        // The original is a possible match only if it also belongs to the destination day.
        MealComposition[] existing = command.AllowDuplicate ? [] : [.. locked
            .Where(meal => meal.Date >= start && meal.Date < end && meal.UserId == owner)
            .Select(meal => new MealComposition(meal))];
        Result<Meal> copy = await MealRepeater.CreateAsync(
            source, command.TargetDate, type, command.Servings, nutrition, amounts, existing, cancellationToken);
        if (copy.IsFailure) {
            return Result.Failure<RepeatedMealDayModel>(copy.Error);
        }
        return await MealRepeater.StoreWithUndoAsync(owner, [copy.Value], writes, achievements, undo, clock, cancellationToken);
    }

    private static Result<RepeatedMealDayModel> InvalidDate() =>
        Result.Failure<RepeatedMealDayModel>(Errors.Validation.Invalid(
            nameof(RepeatMealSelectionCommand.TargetDate), "Specify a UTC instant and a valid calendar time zone."));

    private static bool TryGetAmounts(RepeatMealSelectionCommand command, out Dictionary<Guid, double>? amounts) {
        amounts = null;
        if (command.Items is null) {
            return MealRepeater.IsValidServings(command.Servings);
        }
        if (command.Servings != 1 || command.Items.Count is 0 or > PaginationPolicy.MaxCollectionSize) {
            return false;
        }
        amounts = [];
        foreach (RepeatMealSelectionItem item in command.Items) {
            if (item is null || item.Id == Guid.Empty || item.Amount is not (> 0 and <= 1_000_000) ||
                !amounts.TryAdd(item.Id, item.Amount)) {
                return false;
            }
        }
        return true;
    }
}
