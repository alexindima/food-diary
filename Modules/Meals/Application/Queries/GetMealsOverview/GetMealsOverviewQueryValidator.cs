using FoodDiary.Application.Contracts.Common.Validation;
using FluentValidation;

namespace FoodDiary.Modules.Meals.Application.Queries.GetMealsOverview;

public sealed class GetMealsOverviewQueryValidator : AbstractValidator<GetMealsOverviewQuery> {
    internal const int StripLength = 7;

    public GetMealsOverviewQueryValidator() {
        RuleFor(x => x.Search).MaximumLength(128);
        RuleFor(x => x.DiaryDate).Must(date => CanResolveRange(date, 1)).WithMessage("Invalid diary date.");
        RuleFor(x => x.StripStart).Must(date => CanResolveRange(date, StripLength)).WithMessage("Invalid start of calendar week.");
        RuleFor(x => x.TimeZoneId)
            .Must((query, value) => LocalCalendar.TryResolve(query.TimeZoneId, query.TimeZoneOffsetMinutes, out _))
            .WithMessage("Invalid time zone.");
        RuleFor(x => x.UserId)
            .Cascade(CascadeMode.Stop)
            .NotNull()
            .WithErrorCode("Authentication.InvalidToken")
            .WithMessage("Unable to identify user")
            .Must(id => id is not null && id.Value != Guid.Empty)
            .WithErrorCode("Authentication.InvalidToken")
            .WithMessage("Unable to identify user");
    }

    // Reserve space for the exclusive end and for UTC conversion in either direction.
    internal static bool CanResolveRange(DateOnly? date, int days) =>
        date is null || (date.Value > DateOnly.MinValue && date.Value.DayNumber <= DateOnly.MaxValue.DayNumber - days);
}
