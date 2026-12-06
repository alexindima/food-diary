using FoodDiary.Modules.Admin.Application.Models;
using FoodDiary.Modules.Admin.Application.Abstractions.Models;
using FoodDiary.Application.Contracts.Common.Models;
using FoodDiary.Modules.Admin.Presentation.Responses;
using FoodDiary.Presentation.Api.Responses;

namespace FoodDiary.Modules.Admin.Presentation.Mappings;

public static class AdminHttpResponseMappings {
    extension(AdminDailyAdviceModel model) {
        public AdminDailyAdviceHttpResponse ToDailyAdviceHttpResponse() =>
            new(model.Id, model.Locale, model.Value, model.Tag, model.Weight);
    }

    extension(AdminDailyAdvicesImportModel model) {
        public AdminDailyAdvicesImportHttpResponse ToDailyAdvicesImportHttpResponse() =>
            new(model.ImportedCount, model.SkippedCount);
    }

    extension(AdminAuditEntryModel model) {
        public AdminAuditEntryHttpResponse ToHttpResponse() =>
                new(
                    model.Id,
                    model.ActorUserId,
                    model.SubjectClientUserId,
                    model.Action,
                    model.TargetType,
                    model.TargetId,
                    model.Metadata,
                    model.CreatedAtUtc);
    }

    extension(AdminUserCreationModel model) {
        public AdminUserCreationHttpResponse ToHttpResponse() =>
                new(model.User.ToHttpResponse(), model.TemporaryPassword, model.CredentialsEmailQueued);
    }

    extension(AdminUserModel model) {
        public AdminUserHttpResponse ToHttpResponse() {
            return new AdminUserHttpResponse(
                model.Id,
                model.Email,
                model.HasPassword,
                model.Username,
                model.FirstName,
                model.LastName,
                model.BirthDate,
                model.Gender,
                model.WeightKg,
                model.DesiredWeightKg,
                model.DesiredWaistCm,
                model.HeightCm,
                model.ActivityLevel,
                model.DailyCalorieTarget,
                model.ProteinTarget,
                model.FatTarget,
                model.CarbTarget,
                model.FiberTarget,
                model.StepGoal,
                model.WaterGoal,
                model.HydrationGoal,
                model.CalorieCyclingEnabled,
                model.MondayCalories,
                model.TuesdayCalories,
                model.WednesdayCalories,
                model.ThursdayCalories,
                model.FridayCalories,
                model.SaturdayCalories,
                model.SundayCalories,
                model.ProfileImage,
                model.ProfileImageAssetId,
                model.DashboardLayoutJson,
                model.Language,
                model.Theme,
                model.UiStyle,
                model.PushNotificationsEnabled,
                model.FastingPushNotificationsEnabled,
                model.SocialPushNotificationsEnabled,
                model.FastingCheckInReminderHours,
                model.FastingCheckInFollowUpReminderHours,
                model.TelegramUserId,
                model.IsActive,
                model.IsEmailConfirmed,
                model.CreatedOnUtc,
                model.DeletedAt,
                model.LastLoginAtUtc,
                model.Roles,
                model.AiInputTokenLimit,
                model.AiOutputTokenLimit,
                model.AiConsentAcceptedAt,
                model.MustChangePassword,
                model.LastActiveAtUtc
            ) {
                LatestWeightKg = model.LatestWeightKg,
                LatestWeightDate = model.LatestWeightDate,
                DiaryActivity = model.DiaryActivity is { } activity
                    ? new AdminUserDiaryActivityHttpResponse(activity.MealCount, activity.ActiveDayCount, activity.LastMealAddedAtUtc)
                    : null,
                PremiumAccess = model.PremiumAccess is { } premium
                    ? new AdminUserPremiumAccessHttpResponse(premium.HasSubscriptionAccess, premium.SubscriptionPeriodEndsAtUtc,
                        premium.HasRoleAccess, premium.RoleEndsAtUtc, premium.HasManualAccess, premium.ManualGrantEndsAtUtc,
                        premium.HasTrialAccess, premium.HasTrialEnded, premium.TrialStartedAtUtc, premium.TrialEndsAtUtc)
                    : null,
            };
        }
    }

    extension(AdminImpersonationStartModel model) {
        public AdminImpersonationStartHttpResponse ToHttpResponse() {
            return new AdminImpersonationStartHttpResponse(
                model.Code,
                model.TargetUserId,
                model.TargetEmail,
                model.ActorUserId,
                model.Reason);
        }
    }

    extension(AdminImpersonationSessionReadModel model) {
        public AdminImpersonationSessionHttpResponse ToHttpResponse() {
            return new AdminImpersonationSessionHttpResponse(
                model.Id,
                model.ActorUserId,
                model.ActorEmail,
                model.TargetUserId,
                model.TargetEmail,
                model.Reason,
                model.ActorIpAddress,
                model.ActorUserAgent,
                model.StartedAtUtc);
        }
    }

    extension(AdminUserLoginEventModel model) {
        public AdminUserLoginEventHttpResponse ToHttpResponse() {
            return new AdminUserLoginEventHttpResponse(
                model.Id,
                model.UserId,
                model.UserEmail,
                model.AuthProvider,
                model.MaskedIpAddress,
                model.UserAgent,
                model.BrowserName,
                model.BrowserVersion,
                model.OperatingSystem,
                model.DeviceType,
                model.LoggedInAtUtc);
        }
    }

    extension(AdminUserLoginDeviceSummaryModel model) {
        public AdminUserLoginDeviceSummaryHttpResponse ToHttpResponse() {
            return new AdminUserLoginDeviceSummaryHttpResponse(
                model.Key,
                model.Count,
                model.LastSeenAtUtc);
        }
    }

    extension(AdminUserRoleAuditEventReadModel model) {
        public AdminUserRoleAuditEventHttpResponse ToHttpResponse() {
            return new AdminUserRoleAuditEventHttpResponse(
                model.Id,
                model.UserId,
                model.RoleName,
                model.Action,
                model.ActorUserId,
                model.ActorEmail,
                model.Source,
                model.OccurredAtUtc);
        }
    }

    extension(AdminDashboardSummaryModel model) {
        public AdminDashboardSummaryHttpResponse ToHttpResponse() {
            return new AdminDashboardSummaryHttpResponse(
                model.TotalUsers,
                model.ActiveUsers,
                model.PremiumUsers,
                model.DeletedUsers,
                model.PendingReportsCount,
                model.RecentUsers.ToHttpResponseList(ToHttpResponse)
            );
        }
    }

    extension(PagedResponse<AdminUserModel> response) {
        public PagedHttpResponse<AdminUserHttpResponse> ToHttpResponse() {
            return response.ToPagedHttpResponse(ToHttpResponse);
        }
    }

    extension(PagedResponse<AdminImpersonationSessionReadModel> response) {
        public PagedHttpResponse<AdminImpersonationSessionHttpResponse> ToImpersonationSessionsHttpResponse(
        ) {
            return response.ToPagedHttpResponse(ToHttpResponse);
        }
    }

    extension(PagedResponse<AdminUserLoginEventModel> response) {
        public PagedHttpResponse<AdminUserLoginEventHttpResponse> ToLoginEventsHttpResponse(
        ) {
            return response.ToPagedHttpResponse(ToHttpResponse);
        }
    }
}
