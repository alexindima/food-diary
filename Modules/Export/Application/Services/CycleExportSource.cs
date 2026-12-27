using FoodDiary.Application.Contracts.Common.Abstractions.Results;
using FoodDiary.Mediator;
using FoodDiary.Modules.Cycles.Contracts.Common;
using FoodDiary.Modules.Cycles.Contracts.Models;
using FoodDiary.Modules.Cycles.Contracts.Queries.GetCurrentCycle;
using FoodDiary.Modules.Export.Application.Abstractions.Common;
using FoodDiary.Modules.Export.Application.Models;
using FoodDiary.Modules.Export.Application.Queries.ExportCycle;
using FoodDiary.Modules.Users.Access.Contracts.Common;
using FoodDiary.Modules.Users.Domain.Contracts.ValueObjects.Ids;
using FoodDiary.Results;

namespace FoodDiary.Modules.Export.Application.Services;

internal sealed record CycleExportSource(UserId Owner, CycleModel Cycle, CycleExportPeriod Period) {
    internal static async Task<Result<CycleExportSource>> LoadAsync(
        ISender sender, ICurrentUserAccessService access, Guid? userId,
        DateOnly dateFrom, DateOnly dateTo, int? timeZoneOffsetMinutes, CancellationToken cancellationToken) {
        Result<UserId> owner = await CurrentUserAccessResolver.ResolveAsync(userId, access, cancellationToken);
        if (owner.IsFailure) {
            return CurrentUserAccessResolver.ToFailure<CycleExportSource>(owner);
        }

        if (dateFrom > dateTo || dateFrom == default) {
            return Result.Failure<CycleExportSource>(
                Errors.Validation.Invalid("DateFrom", "DateFrom must be set and less than or equal to DateTo."));
        }
        if (dateTo.DayNumber - dateFrom.DayNumber > CycleExportPeriod.MaxRangeDays) {
            return Result.Failure<CycleExportSource>(
                Errors.Validation.Invalid("DateTo", "Export range must not exceed one year."));
        }
        if (timeZoneOffsetMinutes is < ExportInputLimits.MinimumTimeZoneOffsetMinutes or > ExportInputLimits.MaximumTimeZoneOffsetMinutes) {
            return Result.Failure<CycleExportSource>(
                Errors.Validation.Invalid("TimeZoneOffsetMinutes", "Invalid time zone offset."));
        }

        Result<CycleModel?> cycle = await sender.Send(new GetCurrentCycleQuery(owner.Value.Value), cancellationToken);
        if (cycle.IsFailure) {
            return Result.Failure<CycleExportSource>(cycle.Error);
        }
        if (cycle.Value is not { } profile || profile.UserId != owner.Value.Value) {
            return Result.Failure<CycleExportSource>(CycleErrors.NotFound(Guid.Empty));
        }

        return Result.Success(new CycleExportSource(owner.Value, profile, CycleExportPeriod.FromDates(dateFrom, dateTo)));
    }

    internal FileExportResult Generate(CycleExportScope scope) {
        string suffix = scope == CycleExportScope.Sensitive ? "-sensitive" : string.Empty;
        return new FileExportResult(
            CycleCsvGenerator.Generate(Cycle, Period.From, Period.To, scope),
            "text/csv",
            FormattableString.Invariant($"cycle-tracking-{Period.From:yyyy-MM-dd}-to-{Period.To:yyyy-MM-dd}{suffix}.csv"));
    }
}
