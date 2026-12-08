using FluentValidation;
using FoodDiary.Modules.Export.Application.Abstractions.Common;

namespace FoodDiary.Modules.Export.Application.Queries.ExportDiary;

public sealed class ExportDiaryQueryValidator : AbstractValidator<ExportDiaryQuery> {
    public ExportDiaryQueryValidator() {
        RuleFor(x => x.UserId)
            .NotNull()
            .WithErrorCode("Validation.Required")
            .WithMessage("User ID is required.");

        RuleFor(x => x.DateFrom)
            .LessThanOrEqualTo(x => x.DateTo)
            .WithErrorCode("Validation.Invalid")
            .WithMessage("DateFrom must be less than or equal to DateTo.");

        RuleFor(x => x)
            .Must(x => (x.DateTo - x.DateFrom).TotalDays <= DiaryExportPeriod.MaxRangeDays)
            .WithErrorCode("Validation.Invalid")
            .WithMessage("Export range must not exceed one year.")
            .When(x => x.TimeZoneId is null);

        RuleFor(x => x.DateFrom)
            .Must((query, ignoredDateFrom) => ExportDiaryDateRangePolicy.TryResolve(
                query.DateFrom,
                query.DateTo,
                query.TimeZoneId is null ? query.TimeZoneOffsetMinutes : 0,
                out _,
                out _,
                out _))
            .WithErrorCode("Validation.Invalid")
            .WithMessage("Export dates cannot be represented with the requested time-zone offset.");

        RuleFor(x => x.Locale)
            .MaximumLength(ExportInputLimits.MaximumLocaleLength);
        RuleFor(x => x.ReportOrigin)
            .MaximumLength(ExportInputLimits.MaximumReportOriginLength);
        RuleFor(x => x.TimeZoneOffsetMinutes)
            .InclusiveBetween(
                ExportInputLimits.MinimumTimeZoneOffsetMinutes,
                ExportInputLimits.MaximumTimeZoneOffsetMinutes)
            .When(x => x.TimeZoneOffsetMinutes.HasValue);
    }
}
