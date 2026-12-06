using System.ComponentModel.DataAnnotations;
using FoodDiary.Presentation.Api.Policies;

namespace FoodDiary.Modules.Admin.Presentation.Requests;

public sealed record GetAdminContentReportsHttpQuery(
    [MaxLength(PresentationQueryLimits.MaximumFilterLength)]
    [AllowedQueryValues(
        PresentationQueryValues.Pending,
        PresentationQueryValues.Reviewed,
        PresentationQueryValues.Dismissed)] string? Status = null,
    [OpenApiNumericRange(PresentationQueryLimits.MinimumPage, PresentationQueryLimits.MaximumPage)] int Page = 1,
    [OpenApiNumericRange(PresentationQueryLimits.MinimumPageSize, PresentationQueryLimits.MaximumPageSize)] int Limit = 20, DateTime? FromUtc = null, DateTime? ToUtc = null,
    [MaxLength(PresentationQueryLimits.MaximumFilterLength)] string? TargetType = null, Guid? ReporterId = null, Guid? TargetId = null,
    [MaxLength(PresentationQueryLimits.MaximumFilterLength)] string? Sort = null);
