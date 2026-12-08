using FoodDiary.Modules.Admin.Application.Queries.GetAdminAiUsageSummary;
using FoodDiary.Modules.Admin.Application.Queries.GetAdminBillingPayments;
using FoodDiary.Modules.Admin.Application.Queries.GetAdminBillingCancellations;
using FoodDiary.Modules.Admin.Application.Queries.GetAdminBillingRevenueSummary;
using FoodDiary.Modules.Admin.Application.Queries.GetAdminBillingSubscriptions;
using FoodDiary.Modules.Admin.Application.Queries.GetAdminBillingWebhookEvents;
using FoodDiary.Modules.Admin.Application.Queries.GetAdminContentReports;
using FoodDiary.Modules.Admin.Application.Queries.GetAdminDashboardSummary;
using FoodDiary.Modules.Admin.Application.Queries.GetAdminAiPrompts;
using FoodDiary.Modules.Admin.Application.Queries.GetAdminEmailTemplates;
using FoodDiary.Modules.Admin.Application.Queries.GetAdminLessons;
using FoodDiary.Modules.Admin.Application.Queries.GetAdminDailyAdvices;
using FoodDiary.Modules.Admin.Application.Queries.GetAdminMailInboxMessageDetails;
using FoodDiary.Modules.Admin.Application.Queries.GetAdminMailInboxMessagePage;
using FoodDiary.Modules.Admin.Application.Queries.GetAdminMailInboxMessages;
using FoodDiary.Modules.Admin.Application.Queries.GetAdminMailInboxUnreadSummary;
using FoodDiary.Modules.Admin.Application.Queries.GetAdminUser;
using FoodDiary.Modules.Admin.Application.Queries.GetAdminUserRoleAudit;
using FoodDiary.Modules.Admin.Application.Queries.GetAdminUserLoginEvents;
using FoodDiary.Modules.Identity.Contracts.Authentication.Models;
using FoodDiary.Modules.Admin.Application.Queries.GetAdminUserLoginSummary;
using FoodDiary.Modules.Admin.Application.Queries.GetAdminUsers;
using FoodDiary.Modules.Users.Contracts.Common;
using FoodDiary.Modules.Fasting.Contracts.Telemetry.Queries.GetFastingTelemetrySummary;
using FoodDiary.Modules.Marketing.Contracts.Queries.GetMarketingAttributionSummary;
using FoodDiary.Modules.Admin.Presentation.Requests;
using FoodDiary.Presentation.Api.Requests;

namespace FoodDiary.Modules.Admin.Presentation.Mappings;

public static class AdminHttpQueryMappings {
    extension(GetAdminMailInboxUnreadSummaryHttpQuery query) {
        public GetAdminMailInboxUnreadSummaryQuery ToQuery() => new(query.Mailboxes ?? [], query.ExcludeRecipients ?? []);
    }

    extension(GetAdminMailInboxMessagePageHttpQuery query) {
        public GetAdminMailInboxMessagePageQuery ToQuery() {
            return new GetAdminMailInboxMessagePageQuery(query.Page, query.Limit, query.Recipient, query.Category, query.Unread, query.FromUtc, query.ToUtc, query.Search, query.FromAddress, query.Id, query.ExcludeRecipients, query.Sort);
        }
    }

    extension(GetAdminBillingHttpQuery query) {
        public GetAdminBillingCancellationsQuery ToCancellationsQuery() =>
            new(query.Page, query.Limit, query.Provider, query.Status, query.Search, query.FromUtc, query.ToUtc, query.Sort);

        public GetAdminBillingRevenueSummaryQuery ToRevenueSummaryQuery() =>
                new(query.FromUtc, query.ToUtc);

        public GetAdminBillingSubscriptionsQuery ToSubscriptionsQuery() {
            return new GetAdminBillingSubscriptionsQuery(
                query.Page,
                query.Limit,
                query.Provider,
                query.Status,
                query.Search,
                query.FromUtc,
                query.ToUtc,
                query.Sort);
        }

        public GetAdminBillingPaymentsQuery ToPaymentsQuery() {
            return new GetAdminBillingPaymentsQuery(
                query.Page,
                query.Limit,
                query.Provider,
                query.Status,
                query.Kind,
                query.Search,
                query.FromUtc,
                query.ToUtc,
                query.Sort);
        }

        public GetAdminBillingWebhookEventsQuery ToWebhookEventsQuery() {
            return new GetAdminBillingWebhookEventsQuery(
                query.Page,
                query.Limit,
                query.Provider,
                query.Status,
                query.Search,
                query.FromUtc,
                query.ToUtc,
                query.Sort);
        }
    }

    public static GetAdminEmailTemplatesQuery ToEmailTemplatesQuery(this OffsetPaginationHttpQuery query) => new(query.Page, query.Limit);
    public static GetAdminAiPromptsQuery ToAiPromptsQuery(this OffsetPaginationHttpQuery query) => new(query.Page, query.Limit);
    public static GetAdminLessonsQuery ToLessonsQuery(this OffsetPaginationHttpQuery query) => new(query.Page, query.Limit);
    public static GetAdminDailyAdvicesQuery ToDailyAdvicesQuery(this OffsetPaginationHttpQuery query) => new(query.Page, query.Limit);

    extension(GetAdminUsersHttpQuery query) {
        public GetAdminUsersQuery ToQuery() {
            UserAdministrationFilter? filter = query.From.HasValue || query.To.HasValue || query.Role is not null ||
                query.EmailConfirmed.HasValue || query.LastLoginFrom.HasValue || query.LastLoginTo.HasValue ||
                query.LastActiveFrom.HasValue || query.LastActiveTo.HasValue || query.Sort is not null
                ? new UserAdministrationFilter(
                    query.From, query.To, query.Role, query.EmailConfirmed, query.LastLoginFrom, query.LastLoginTo,
                    query.LastActiveFrom, query.LastActiveTo, Sort: ResolveUserSort(query.Sort))
                : null;
            return new GetAdminUsersQuery(query.Page, query.Limit, query.Search, ResolveUserStatus(query), filter, query.FeedbackCandidatesOnly,
                query.ExpiredTrialWithoutSubscriptionOnly);
        }
    }

    extension(Guid id) {
        public GetAdminUserQuery ToAdminUserQuery() {
            return new GetAdminUserQuery(id);
        }

        public GetAdminMailInboxMessageDetailsQuery ToMailInboxMessageDetailsQuery() {
            return new GetAdminMailInboxMessageDetailsQuery(id);
        }
    }

    extension(GetAdminUserRoleAuditHttpQuery query) {
        public GetAdminUserRoleAuditQuery ToRoleAuditQuery(Guid userId) {
            return new GetAdminUserRoleAuditQuery(userId, query.Limit);
        }
    }

    private static UserAccountStatusFilter ResolveUserStatus(GetAdminUsersHttpQuery query) {
        if (Enum.TryParse(query.Status, ignoreCase: true, out UserAccountStatusFilter status)) {
            return status;
        }

        return query.IncludeDeleted ? UserAccountStatusFilter.All : UserAccountStatusFilter.Active;
    }

    private static UserAdministrationSort ResolveUserSort(string? sort) => sort?.ToLowerInvariant() switch {
        GetAdminUsersHttpQuery.RegisteredAscending => UserAdministrationSort.RegisteredAscending,
        GetAdminUsersHttpQuery.EmailAscending => UserAdministrationSort.EmailAscending,
        GetAdminUsersHttpQuery.EmailDescending => UserAdministrationSort.EmailDescending,
        GetAdminUsersHttpQuery.LastLoginAscending => UserAdministrationSort.LastLoginAscending,
        GetAdminUsersHttpQuery.LastLoginDescending => UserAdministrationSort.LastLoginDescending,
        GetAdminUsersHttpQuery.LastActiveAscending => UserAdministrationSort.LastActiveAscending,
        GetAdminUsersHttpQuery.LastActiveDescending => UserAdministrationSort.LastActiveDescending,
        _ => UserAdministrationSort.RegisteredDescending,
    };

    extension(GetAdminUserLoginEventsHttpQuery query) {
        public GetAdminUserLoginEventsQuery ToQuery() {
            return new GetAdminUserLoginEventsQuery(
                query.Page, query.Limit, query.UserId, query.Search, query.FromUtc, query.ToUtc, query.Provider, query.Device, ResolveLoginEventSort(query.Sort));
        }
    }

    private static UserLoginEventSort ResolveLoginEventSort(string? sort) => sort?.ToLowerInvariant() switch {
        GetAdminUserLoginEventsHttpQuery.LoggedInAscending => UserLoginEventSort.LoggedInAscending,
        GetAdminUserLoginEventsHttpQuery.EmailAscending => UserLoginEventSort.EmailAscending,
        GetAdminUserLoginEventsHttpQuery.EmailDescending => UserLoginEventSort.EmailDescending,
        GetAdminUserLoginEventsHttpQuery.ProviderAscending => UserLoginEventSort.ProviderAscending,
        GetAdminUserLoginEventsHttpQuery.ProviderDescending => UserLoginEventSort.ProviderDescending,
        GetAdminUserLoginEventsHttpQuery.DeviceAscending => UserLoginEventSort.DeviceAscending,
        GetAdminUserLoginEventsHttpQuery.DeviceDescending => UserLoginEventSort.DeviceDescending,
        _ => UserLoginEventSort.LoggedInDescending,
    };

    extension(GetAdminUserLoginSummaryHttpQuery query) {
        public GetAdminUserLoginSummaryQuery ToQuery() {
            return new GetAdminUserLoginSummaryQuery(query.FromUtc, query.ToUtc);
        }
    }

    extension(GetAdminDashboardHttpQuery query) {
        public GetAdminDashboardSummaryQuery ToQuery() {
            return new GetAdminDashboardSummaryQuery(Math.Clamp(query.Recent, 1, 20));
        }
    }

    extension(GetAdminAiUsageSummaryHttpQuery query) {
        public GetAdminAiUsageSummaryQuery ToQuery() {
            return new GetAdminAiUsageSummaryQuery(query.From, query.To, query.UserId);
        }
    }

    extension(GetAdminContentReportsHttpQuery query) {
        public GetAdminContentReportsQuery ToQuery() {
            return new GetAdminContentReportsQuery(query.Status, query.Page, query.Limit, query.FromUtc, query.ToUtc, query.TargetType, query.ReporterId, query.TargetId, query.Sort);
        }
    }

    extension(GetAdminMailInboxMessagesHttpQuery query) {
        public GetAdminMailInboxMessagesQuery ToQuery() {
            return new GetAdminMailInboxMessagesQuery(query.Limit, query.Recipient, query.Category, query.Unread);
        }
    }

    extension(GetFastingTelemetrySummaryHttpQuery query) {
        public GetFastingTelemetrySummaryQuery ToQuery() {
            return new GetFastingTelemetrySummaryQuery(query.Hours);
        }
    }

    extension(GetMarketingAttributionSummaryHttpQuery query) {
        public GetMarketingAttributionSummaryQuery ToQuery() {
            return new GetMarketingAttributionSummaryQuery(query.Hours);
        }
    }
}
