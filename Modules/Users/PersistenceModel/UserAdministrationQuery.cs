using System.Linq.Expressions;
using FoodDiary.Modules.Users.Contracts.Common;
using FoodDiary.Modules.Users.Contracts.Models;
using FoodDiary.Modules.Users.Domain.Contracts.Enums;
using FoodDiary.Modules.Users.Domain.Contracts.ValueObjects.Ids;
using FoodDiary.Modules.Users.Domain.Entities;
using Microsoft.EntityFrameworkCore;

namespace FoodDiary.Modules.Users.PersistenceModel;

public static class UserAdministrationQuery {
    private const string LikeEscapeCharacter = "\\";

    public static IQueryable<User> FilterAccounts(
        IQueryable<User> users, string? search, UserAccountStatusFilter status, UserAdministrationFilter filter) {
        IQueryable<User> filteredQuery = users.Where(user => user.Id != SystemContentOwner.Id);
        if (filter.IncludedUserIds is { } includedUserIds) {
            filteredQuery = filteredQuery.Where(user => includedUserIds.Contains(user.Id));
        }
        if (filter.RegisteredFrom is { } registeredFrom) {
            var start = registeredFrom.ToDateTime(TimeOnly.MinValue, DateTimeKind.Utc);
            filteredQuery = filteredQuery.Where(user => user.CreatedOnUtc >= start);
        }
        if (filter.RegisteredTo is { } registeredTo) {
            var end = registeredTo.ToDateTime(TimeOnly.MaxValue, DateTimeKind.Utc);
            filteredQuery = filteredQuery.Where(user => user.CreatedOnUtc <= end);
        }
        if (filter.LastLoginFrom is { } loginFrom) {
            var start = loginFrom.ToDateTime(TimeOnly.MinValue, DateTimeKind.Utc);
            filteredQuery = filteredQuery.Where(user => user.LastLoginAtUtc >= start);
        }
        if (filter.LastLoginTo is { } loginTo) {
            var end = loginTo.ToDateTime(TimeOnly.MaxValue, DateTimeKind.Utc);
            filteredQuery = filteredQuery.Where(user => user.LastLoginAtUtc <= end);
        }
        if (filter.LastActiveFrom is { } activeFrom) {
            var start = activeFrom.ToDateTime(TimeOnly.MinValue, DateTimeKind.Utc);
            filteredQuery = filteredQuery.Where(user => user.Activity != null && user.Activity.LastActiveAtUtc >= start);
        }
        if (filter.LastActiveTo is { } activeTo) {
            var end = activeTo.ToDateTime(TimeOnly.MaxValue, DateTimeKind.Utc);
            filteredQuery = filteredQuery.Where(user => user.Activity != null && user.Activity.LastActiveAtUtc <= end);
        }
        if (filter.EmailConfirmed is { } confirmed) {
            filteredQuery = filteredQuery.Where(user => user.IsEmailConfirmed == confirmed);
        }
        if (!string.IsNullOrWhiteSpace(filter.Role)) {
            string role = filter.Role.Trim();
            filteredQuery = filteredQuery.Where(user => user.UserRoles.Any(membership => membership.Role.Name == role));
        }

        filteredQuery = status switch {
            UserAccountStatusFilter.Active => filteredQuery.Where(u => u.IsActive && u.DeletedAt == null),
            UserAccountStatusFilter.Inactive => filteredQuery.Where(u => !u.IsActive && u.DeletedAt == null),
            UserAccountStatusFilter.Deleted => filteredQuery.Where(u => u.DeletedAt != null),
            _ => filteredQuery,
        };

        if (!string.IsNullOrWhiteSpace(search)) {
            string term = $"%{EscapeLikePattern(search.Trim())}%";
            filteredQuery = filteredQuery.Where(u =>
                (u.Email != null && EF.Functions.ILike(u.Email, term, LikeEscapeCharacter)) ||
                EF.Functions.ILike(u.FirstName ?? string.Empty, term, LikeEscapeCharacter) ||
                EF.Functions.ILike(u.LastName ?? string.Empty, term, LikeEscapeCharacter));
        }
        return filteredQuery;
    }

    public static IOrderedQueryable<User> OrderAccounts(IQueryable<User> query, UserAdministrationSort sort) => sort switch {
        UserAdministrationSort.RegisteredAscending => query.OrderBy(user => user.CreatedOnUtc),
        UserAdministrationSort.EmailAscending => query.OrderBy(user => user.Email == null).ThenBy(user => user.Email),
        UserAdministrationSort.EmailDescending => query.OrderBy(user => user.Email == null).ThenByDescending(user => user.Email),
        UserAdministrationSort.LastLoginAscending => query.OrderBy(user => user.LastLoginAtUtc == null).ThenBy(user => user.LastLoginAtUtc),
        UserAdministrationSort.LastLoginDescending => query.OrderBy(user => user.LastLoginAtUtc == null).ThenByDescending(user => user.LastLoginAtUtc),
        UserAdministrationSort.LastActiveAscending => query.OrderBy(user => user.Activity == null).ThenBy(user => user.Activity!.LastActiveAtUtc),
        UserAdministrationSort.LastActiveDescending => query.OrderBy(user => user.Activity == null).ThenByDescending(user => user.Activity!.LastActiveAtUtc),
        _ => query.OrderByDescending(user => user.CreatedOnUtc),
    };

    private static string EscapeLikePattern(string value) {
        return value
            .Replace("\\", @"\\", StringComparison.Ordinal)
            .Replace("%", "\\%", StringComparison.Ordinal)
            .Replace("_", "\\_", StringComparison.Ordinal);
    }

    // Format the mapped scalar only after materialization. Its database conversion is not a CLR enum cast.
    private static string? FormatActivityLevel(ActivityLevel? level) => level?.ToString();

    public static Expression<Func<User, UserAdminReadModel>> Projection { get; } = user =>
        new UserAdminReadModel(
            user.Id.Value,
            user.Email,
            user.HasPassword,
            user.FirstName,
            user.LastName,
            user.NutritionProfile.BirthDate,
            user.NutritionProfile.Gender,
            user.NutritionProfile.WeightKg,
            user.NutritionProfile.DesiredWeightKg,
            user.NutritionProfile.DesiredWaistCm,
            user.NutritionProfile.HeightCm,
            FormatActivityLevel(user.NutritionProfile.ActivityLevel),
            user.NutritionProfile.DailyCalorieTarget,
            user.NutritionProfile.ProteinTarget,
            user.NutritionProfile.FatTarget,
            user.NutritionProfile.CarbTarget,
            user.NutritionProfile.FiberTarget,
            user.NutritionProfile.StepGoal,
            user.NutritionProfile.WaterGoal,
            user.NutritionProfile.HydrationGoal,
            user.NutritionProfile.CalorieCyclingEnabled,
            user.NutritionProfile.MondayCalories,
            user.NutritionProfile.TuesdayCalories,
            user.NutritionProfile.WednesdayCalories,
            user.NutritionProfile.ThursdayCalories,
            user.NutritionProfile.FridayCalories,
            user.NutritionProfile.SaturdayCalories,
            user.NutritionProfile.SundayCalories,
            user.ProfileImage,
            user.ProfileImageAssetId.HasValue ? user.ProfileImageAssetId.Value.Value : null,
            user.Preferences.DashboardLayoutJson,
            user.Preferences.Language,
            user.Preferences.Theme,
            user.Preferences.UiStyle,
            user.Preferences.PushNotificationsEnabled,
            user.Preferences.FastingPushNotificationsEnabled,
            user.Preferences.SocialPushNotificationsEnabled,
            user.Preferences.FastingCheckInReminderHours,
            user.Preferences.FastingCheckInFollowUpReminderHours,
            user.TelegramUserId,
            user.IsActive,
            user.IsEmailConfirmed,
            user.CreatedOnUtc,
            user.DeletedAt,
            user.LastLoginAtUtc,
            user.UserRoles.Select(membership => membership.Role.Name).Where(name => !string.IsNullOrWhiteSpace(name)).Distinct().ToArray(),
            user.AiInputTokenLimit,
            user.AiOutputTokenLimit,
            user.AiConsentAcceptedAt,
            user.MustChangePassword,
            user.Activity == null ? null : user.Activity.LastActiveAtUtc);
}
