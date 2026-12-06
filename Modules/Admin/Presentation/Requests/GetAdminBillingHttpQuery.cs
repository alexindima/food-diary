using System.ComponentModel.DataAnnotations;
using FoodDiary.Presentation.Api.Policies;

namespace FoodDiary.Modules.Admin.Presentation.Requests;

public sealed record GetAdminBillingHttpQuery(
    [OpenApiNumericRange(PresentationQueryLimits.MinimumPage, PresentationQueryLimits.MaximumPage)] int Page = 1,
    [OpenApiNumericRange(PresentationQueryLimits.MinimumPageSize, PresentationQueryLimits.MaximumPageSize)] int Limit = 20,
    [MaxLength(PresentationQueryLimits.MaximumFilterLength)] string? Provider = null,
    [MaxLength(PresentationQueryLimits.MaximumFilterLength)] string? Status = null,
    [MaxLength(PresentationQueryLimits.MaximumFilterLength)] string? Kind = null,
    [MaxLength(PresentationQueryLimits.MaximumSearchLength)] string? Search = null,
    DateTime? FromUtc = null,
    DateTime? ToUtc = null,
    [MaxLength(PresentationQueryLimits.MaximumFilterLength)] string? Sort = null);
