using FoodDiary.Application.Contracts.Common.Models;
using FoodDiary.Modules.Admin.Application.Abstractions.Models;
using FoodDiary.Application.Contracts.Common.Validation;
using FoodDiary.Modules.Billing.Domain.Contracts;

namespace FoodDiary.Modules.Admin.Application.Services;

internal static class AdminBillingQueryFilters {
    public static AdminBillingListFilter Create(
        int page,
        int limit,
        string? provider,
        string? status,
        string? kind,
        string? search,
        DateTime? fromUtc,
        DateTime? toUtc,
        string? sort = null) =>
        new(
            PaginationPolicy.NormalizePage(page),
            PaginationPolicy.NormalizePageSizeOrDefault(limit),
            NormalizeProvider(provider),
            NormalizeInvariant(status),
            NormalizeInvariant(kind),
            Normalize(search),
            NormalizeUtc(fromUtc),
            NormalizeUtc(toUtc),
            NormalizeInvariant(sort));

    private static string? NormalizeProvider(string? value) {
        string? provider = Normalize(value);
        if (provider is null) {
            return null;
        }

        if (string.Equals(provider, BillingProviderNames.Paddle, StringComparison.OrdinalIgnoreCase)) {
            return BillingProviderNames.Paddle;
        }

        if (string.Equals(provider, BillingProviderNames.YooKassa, StringComparison.OrdinalIgnoreCase)) {
            return BillingProviderNames.YooKassa;
        }

        if (string.Equals(provider, BillingProviderNames.Stripe, StringComparison.OrdinalIgnoreCase)) {
            return BillingProviderNames.Stripe;
        }

        return provider;
    }

    private static string? NormalizeInvariant(string? value) =>
        Normalize(value)?.ToLowerInvariant();

    private static string? Normalize(string? value) =>
        string.IsNullOrWhiteSpace(value) ? null : value.Trim();

    private static DateTime? NormalizeUtc(DateTime? value) =>
        value?.Kind == DateTimeKind.Unspecified ? DateTime.SpecifyKind(value.Value, DateTimeKind.Utc) : value?.ToUniversalTime();

    public static PagedResponse<T> ToPagedResponse<T>(IReadOnlyList<T> items, int page, int limit, int totalItems) {
        int totalPages = (int)Math.Ceiling(totalItems / (double)limit);
        return new PagedResponse<T>(items, page, limit, totalPages, totalItems);
    }
}
