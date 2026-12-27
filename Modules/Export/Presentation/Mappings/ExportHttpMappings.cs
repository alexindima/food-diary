using FoodDiary.Modules.Export.Application.Commands.ConfirmCycleExport;
using FoodDiary.Modules.Export.Application.Commands.RequestCycleExportCode;
using FoodDiary.Modules.Export.Application.Models;
using FoodDiary.Modules.Export.Presentation.Requests;
using FoodDiary.Modules.Export.Presentation.Responses;
using FoodDiary.Modules.Export.Application.Queries.ExportCycle;
using FoodDiary.Modules.Export.Application.Queries.ExportDiary;
using FoodDiary.Modules.Export.Application.Queries.ExportPersonalData;

namespace FoodDiary.Modules.Export.Presentation.Mappings;

public static class ExportHttpMappings {
    public static RequestCycleExportCodeCommand ToRequestCodeCommand(Guid userId, RequestCycleExportCodeHttpRequest request) =>
        new(userId, DateOnly.FromDateTime(request.DateFrom), DateOnly.FromDateTime(request.DateTo),
            request.TimeZoneOffsetMinutes, request.Channel);

    public static ConfirmCycleExportCommand ToConfirmCommand(Guid userId, Guid challengeId, SensitiveCycleExportHttpRequest request) =>
        new(userId, DateOnly.FromDateTime(request.DateFrom), DateOnly.FromDateTime(request.DateTo),
            request.TimeZoneOffsetMinutes, request.Channel ?? string.Empty, challengeId, request.ConfirmationCode ?? string.Empty);

    public static CycleExportCodeHttpResponse ToCodeResponse(CycleExportCodeModel code) =>
        new(code.ChallengeId, code.ExpiresInSeconds, code.ResendAfterSeconds);

    public static ExportPersonalDataQuery ToPersonalDataQuery(Guid userId) => new(userId);

    public static ExportDiaryQuery ToQuery(
        Guid userId,
        DateTime dateFrom,
        DateTime dateTo,
        string format,
        string? locale,
        int? timeZoneOffsetMinutes,
        string? reportOrigin,
        string? timeZoneId = null,
        bool dateToExclusive = false) =>
        new(userId, dateFrom, dateTo, ParseFormat(format), locale, timeZoneOffsetMinutes, reportOrigin, timeZoneId, dateToExclusive);

    public static ExportCycleQuery ToCycleQuery(
        Guid userId,
        DateTime dateFrom,
        DateTime dateTo,
        int? timeZoneOffsetMinutes) =>
        new(
            userId,
            DateOnly.FromDateTime(dateFrom),
            DateOnly.FromDateTime(dateTo),
            timeZoneOffsetMinutes);

    public static ExportCycleQuery ToSensitiveCycleQuery(
        Guid userId,
        DateTime dateFrom,
        DateTime dateTo,
        string currentPassword,
        int? timeZoneOffsetMinutes) =>
        new(
            userId,
            DateOnly.FromDateTime(dateFrom),
            DateOnly.FromDateTime(dateTo),
            timeZoneOffsetMinutes,
            CycleExportScope.Sensitive,
            currentPassword);

    private static ExportFormat ParseFormat(string format) =>
        string.Equals(format, "pdf", StringComparison.OrdinalIgnoreCase)
            ? ExportFormat.Pdf
            : ExportFormat.Csv;
}
