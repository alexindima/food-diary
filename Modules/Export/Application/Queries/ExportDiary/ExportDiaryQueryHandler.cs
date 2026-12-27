using FoodDiary.Mediator;
using FoodDiary.Modules.Meals.Contracts.Queries.ReadMealsForExport;
using FoodDiary.Modules.Meals.Contracts.Models;
using FoodDiary.Application.Contracts.Common.Abstractions.Results;
using FoodDiary.Application.Contracts.Common.Validation;
using System.Globalization;
using FoodDiary.Application.Contracts.Common.Abstractions.Messaging;
using FoodDiary.Results;
using FoodDiary.Modules.Export.Application.Abstractions.Common;
using FoodDiary.Modules.Export.Application.Abstractions.Models;
using FoodDiary.Modules.Export.Application.Models;
using FoodDiary.Modules.Export.Application.Services;
using FoodDiary.Modules.Users.Access.Contracts.Common;
using FoodDiary.Modules.Users.Domain.Contracts.ValueObjects.Ids;

namespace FoodDiary.Modules.Export.Application.Queries.ExportDiary;

public sealed class ExportDiaryQueryHandler(
    ISender mealExportReadService,
    ICurrentUserAccessService currentUserAccessService,
    IDiaryPdfGenerator pdfGenerator)
    : IQueryHandler<ExportDiaryQuery, Result<FileExportResult>> {
    internal const int MaxCsvMealCount = 10_000;
    internal const int MaxPdfMealCount = 2_000;

    public async Task<Result<FileExportResult>> Handle(
        ExportDiaryQuery query,
        CancellationToken cancellationToken) {
        Result<UserId> userIdResult = await CurrentUserAccessResolver.ResolveAsync(
            query.UserId,
            currentUserAccessService,
            cancellationToken);
        if (userIdResult.IsFailure) {
            return CurrentUserAccessResolver.ToFailure<FileExportResult>(userIdResult);
        }

        UserId userId = userIdResult.Value;
        if (!LocalCalendar.TryResolve(query.TimeZoneId, offsetMinutes: null, out TimeZoneInfo resolvedZone)) {
            return Result.Failure<FileExportResult>(
                Errors.Validation.Invalid(nameof(query.TimeZoneId), "Provide a valid calendar time zone."));
        }

        TimeZoneInfo? timeZone = query.TimeZoneId is null ? null : resolvedZone;
        if (!ExportDiaryDateRangePolicy.TryResolve(
                query.DateFrom,
                query.DateTo,
                timeZone is null ? query.TimeZoneOffsetMinutes : 0,
                out DateTime normalizedFrom,
                out DateTime normalizedTo,
                out TimeSpan displayOffset)) {
            return Result.Failure<FileExportResult>(
                Errors.Validation.Invalid(nameof(query.DateFrom), "Export dates cannot be represented with the requested time-zone offset."));
        }

        if (query.DateToExclusive && normalizedFrom >= normalizedTo) {
            return Result.Failure<FileExportResult>(
                Errors.Validation.Invalid(nameof(query.DateFrom), "DateFrom must be less than the exclusive DateTo."));
        }
        if (normalizedFrom > normalizedTo) {
            return Result.Failure<FileExportResult>(
                Errors.Validation.Invalid(nameof(query.DateFrom), "DateFrom must be less than or equal to DateTo."));
        }

        DiaryExportPeriod period;
        try {
            period = DiaryExportPeriod.FromResolvedRange(
                normalizedFrom, normalizedTo, DiaryDisplayOffset.FromResolvedValue(displayOffset), timeZone, query.DateToExclusive);
        } catch (ArgumentException) {
            return Result.Failure<FileExportResult>(
                Errors.Validation.Invalid(nameof(query.DateTo), "Export range must not exceed one year."));
        }

        int mealLimit = query.Format == ExportFormat.Pdf ? MaxPdfMealCount : MaxCsvMealCount;
        ExportDiaryMealsReadModel diary = await GetMealsAsync(
            userId,
            period,
            mealLimit,
            cancellationToken);
        if (diary.HasMore) {
            string mealLimitText = mealLimit.ToString(CultureInfo.InvariantCulture);
            return Result.Failure<FileExportResult>(
                Errors.Validation.Invalid(nameof(query.DateTo), $"Export contains more than {mealLimitText} meals. Choose a shorter date range."));
        }

        string fromStr = period.GetDate(period.From).ToString("yyyy-MM-dd", CultureInfo.InvariantCulture);
        string toStr = period.GetDate(period.LastIncludedUtc).ToString("yyyy-MM-dd", CultureInfo.InvariantCulture);

        return query.Format switch {
            ExportFormat.Pdf => Result.Success(new FileExportResult(
                await pdfGenerator.GenerateAsync(
                    diary.Meals,
                    period.From,
                    period.LastIncludedUtc,
                    query.Locale,
                    query.TimeZoneOffsetMinutes,
                    NormalizeReportOrigin(query.ReportOrigin),
                    cancellationToken,
                    timeZone),
                "application/pdf",
                $"food-diary-{fromStr}-to-{toStr}.pdf")),
            _ => Result.Success(new FileExportResult(
                DiaryCsvGenerator.Generate(diary.Meals, period.DisplayOffset.Value, timeZone),
                "text/csv",
                $"food-diary-{fromStr}-to-{toStr}.csv")),
        };
    }

    private static string? NormalizeReportOrigin(string? reportOrigin) {
        if (string.IsNullOrWhiteSpace(reportOrigin)) {
            return null;
        }

        return Uri.TryCreate(reportOrigin.Trim(), UriKind.Absolute, out Uri? uri)
               && uri.Scheme is "http" or "https"
               && !string.IsNullOrWhiteSpace(uri.Host)
            ? uri.GetLeftPart(UriPartial.Authority)
            : null;
    }

    private async Task<ExportDiaryMealsReadModel> GetMealsAsync(
        UserId userId,
        DiaryExportPeriod period,
        int limit,
        CancellationToken cancellationToken) {
        ArgumentOutOfRangeException.ThrowIfNegativeOrZero(limit);
        IReadOnlyList<MealProjectionReadModel> meals = await mealExportReadService.Send(new ReadMealsForExportQuery(
            userId,
            period.From,
            period.To,
            checked(limit + 1),
            period.DateToExclusive),
            cancellationToken);

        List<MealProjectionReadModel> matchingMeals = [.. meals.Where(meal => period.Contains(meal.Date))];

        return new ExportDiaryMealsReadModel(
            [.. matchingMeals.Take(limit)],
            matchingMeals.Count > limit);
    }
}
