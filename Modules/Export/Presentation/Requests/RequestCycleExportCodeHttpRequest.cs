using System.ComponentModel.DataAnnotations;
using FoodDiary.Modules.Export.Application.Abstractions.Common;

namespace FoodDiary.Modules.Export.Presentation.Requests;

public sealed class RequestCycleExportCodeHttpRequest {
    public required DateTime DateFrom { get; init; }
    public required DateTime DateTo { get; init; }

    [Required, MaxLength(8), RegularExpression("^(email|telegram)$")]
    public required string Channel { get; init; }

    [Range(ExportInputLimits.MinimumTimeZoneOffsetMinutes, ExportInputLimits.MaximumTimeZoneOffsetMinutes)]
    public int? TimeZoneOffsetMinutes { get; init; }
}
