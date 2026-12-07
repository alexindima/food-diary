using System.ComponentModel.DataAnnotations;
using FoodDiary.Presentation.Api.Policies;

namespace FoodDiary.Modules.Admin.Presentation.Requests;

public sealed record GetAdminUsersHttpQuery(
    [OpenApiNumericRange(PresentationQueryLimits.MinimumPage, PresentationQueryLimits.MaximumPage)] int Page = 1,
    [OpenApiNumericRange(PresentationQueryLimits.MinimumPageSize, PresentationQueryLimits.MaximumPageSize)] int Limit = 20,
    [MaxLength(PresentationQueryLimits.MaximumSearchLength)] string? Search = null,
    [MaxLength(PresentationQueryLimits.MaximumFilterLength)]
    [AllowedQueryValues(
        PresentationQueryValues.All,
        PresentationQueryValues.Active,
        PresentationQueryValues.Inactive,
        PresentationQueryValues.Deleted)] string? Status = null,
    bool IncludeDeleted = false,
    DateOnly? From = null,
    DateOnly? To = null,
    [MaxLength(PresentationQueryLimits.MaximumFilterLength)] string? Role = null,
    bool? EmailConfirmed = null,
    DateOnly? LastLoginFrom = null,
    DateOnly? LastLoginTo = null,
    DateOnly? LastActiveFrom = null,
    DateOnly? LastActiveTo = null,
    bool FeedbackCandidatesOnly = false,
    [MaxLength(PresentationQueryLimits.MaximumFilterLength)]
    [AllowedQueryValues(
        GetAdminUsersHttpQuery.EmailAscending, GetAdminUsersHttpQuery.EmailDescending,
        GetAdminUsersHttpQuery.RegisteredAscending, GetAdminUsersHttpQuery.RegisteredDescending,
        GetAdminUsersHttpQuery.LastLoginAscending, GetAdminUsersHttpQuery.LastLoginDescending,
        GetAdminUsersHttpQuery.LastActiveAscending, GetAdminUsersHttpQuery.LastActiveDescending)]
    string? Sort = null,
    bool ExpiredTrialWithoutSubscriptionOnly = false) {
    internal const string EmailAscending = "email-asc";
    internal const string EmailDescending = "email-desc";
    internal const string RegisteredAscending = "registered-asc";
    internal const string RegisteredDescending = "registered-desc";
    internal const string LastLoginAscending = "last-login-asc";
    internal const string LastLoginDescending = "last-login-desc";
    internal const string LastActiveAscending = "last-active-asc";
    internal const string LastActiveDescending = "last-active-desc";
}
