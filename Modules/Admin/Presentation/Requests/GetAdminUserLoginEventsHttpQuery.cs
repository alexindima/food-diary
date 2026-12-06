using System.ComponentModel.DataAnnotations;
using FoodDiary.Presentation.Api.Policies;

namespace FoodDiary.Modules.Admin.Presentation.Requests;

public sealed record GetAdminUserLoginEventsHttpQuery(
    [OpenApiNumericRange(PresentationQueryLimits.MinimumPage, PresentationQueryLimits.MaximumPage)] int Page = 1,
    [OpenApiNumericRange(PresentationQueryLimits.MinimumPageSize, PresentationQueryLimits.MaximumPageSize)] int Limit = 20,
    Guid? UserId = null,
    [MaxLength(PresentationQueryLimits.MaximumSearchLength)] string? Search = null,
    DateTimeOffset? FromUtc = null,
    DateTimeOffset? ToUtc = null,
    [MaxLength(100)] string? Provider = null,
    [MaxLength(100)] string? Device = null,
    [MaxLength(PresentationQueryLimits.MaximumFilterLength)]
    [AllowedQueryValues(
        GetAdminUserLoginEventsHttpQuery.LoggedInAscending, GetAdminUserLoginEventsHttpQuery.LoggedInDescending,
        GetAdminUserLoginEventsHttpQuery.EmailAscending, GetAdminUserLoginEventsHttpQuery.EmailDescending,
        GetAdminUserLoginEventsHttpQuery.ProviderAscending, GetAdminUserLoginEventsHttpQuery.ProviderDescending,
        GetAdminUserLoginEventsHttpQuery.DeviceAscending, GetAdminUserLoginEventsHttpQuery.DeviceDescending)] string? Sort = null) {
    internal const string LoggedInAscending = "logged-in-asc";
    internal const string LoggedInDescending = "logged-in-desc";
    internal const string EmailAscending = "email-asc";
    internal const string EmailDescending = "email-desc";
    internal const string ProviderAscending = "provider-asc";
    internal const string ProviderDescending = "provider-desc";
    internal const string DeviceAscending = "device-asc";
    internal const string DeviceDescending = "device-desc";
}
