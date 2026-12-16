using FluentValidation;
using FoodDiary.Modules.Statistics.Application.Common;
using FoodDiary.Application.Contracts.Common.Validation;

namespace FoodDiary.Modules.Statistics.Application.Queries.GetStatisticsSummary;

public sealed class GetStatisticsSummaryQueryValidator : AbstractValidator<GetStatisticsSummaryQuery> {
    public GetStatisticsSummaryQueryValidator() {
        RuleFor(x => x.UserId)
            .Cascade(CascadeMode.Stop)
            .NotNull()
            .WithErrorCode("Authentication.InvalidToken")
            .WithMessage("Unable to identify user")
            .Must(userId => userId is not null && userId.Value != Guid.Empty)
            .WithErrorCode("Authentication.InvalidToken")
            .WithMessage("Unable to identify user");

        RuleFor(x => x.DateFrom)
            .LessThanOrEqualTo(x => x.DateTo)
            .WithErrorCode("Validation.Invalid")
            .WithMessage("DateFrom must be earlier than or equal to DateTo.");

        RuleFor(x => x.DateTo)
            .Must((query, dateTo) => StatisticsCalendarRangePolicy.IsPeriodWithinLimit(query.DateFrom, dateTo, query.TimeZoneId))
            .When(x => x.DateFrom <= x.DateTo && StatisticsCalendarRangePolicy.IsTimeZoneValid(x.TimeZoneId))
            .WithErrorCode("Validation.Invalid")
            .WithMessage($"The period must not exceed {TemporalRangePolicy.MaxPeriodDays} days.");

        RuleFor(x => x.BodyDateFrom)
            .Must((query, _) => StatisticsBodyPeriod.TryResolve(query.BodyDateFrom, query.BodyDateTo,
                query.DateFrom, query.DateTo, query.TimeZoneId) is not null)
            .When(query => query.DateFrom <= query.DateTo && StatisticsCalendarRangePolicy.IsTimeZoneValid(query.TimeZoneId))
            .WithErrorCode("Validation.Invalid")
            .WithMessage("Provide both body dates in ascending order within the allowed period.");

        RuleFor(x => x.QuantizationDays)
            .InclusiveBetween(1, TemporalRangePolicy.MaxQuantizationDays);

        RuleFor(x => x.TimeZoneId)
            .Must(StatisticsCalendarRangePolicy.IsTimeZoneValid)
            .WithErrorCode("Validation.Invalid")
            .WithMessage("Provide a valid calendar time zone.");
    }
}
