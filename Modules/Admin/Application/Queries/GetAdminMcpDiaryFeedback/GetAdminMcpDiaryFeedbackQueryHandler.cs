using FoodDiary.Application.Contracts.Common.Abstractions.Results;
using FoodDiary.Mediator;
using FoodDiary.Modules.Admin.Application.Abstractions.Common;
using FoodDiary.Modules.Admin.Application.Abstractions.Models;
using FoodDiary.Modules.Admin.Application.Services;
using FoodDiary.Modules.Admin.Contracts.Errors;
using FoodDiary.Modules.Admin.Contracts.Models;
using FoodDiary.Modules.Admin.Contracts.Queries.GetAdminMcpDiaryFeedback;
using FoodDiary.Modules.Admin.Contracts.Queries.LookupAdminMcpUser;
using FoodDiary.Modules.Users.Contracts.Common;
using FoodDiary.Modules.Users.Domain.Contracts.ValueObjects;
using FoodDiary.Modules.Users.Domain.Contracts.ValueObjects.Ids;
using FoodDiary.Results;

namespace FoodDiary.Modules.Admin.Application.Queries.GetAdminMcpDiaryFeedback;

public sealed class GetAdminMcpDiaryFeedbackQueryHandler(
    ISender sender, IAdminUserDiaryActivityReader diary, IAdminUserPremiumAccessReader premiumAccess,
    IDiaryFeedbackReceipts receipts, TimeProvider clock)
    : IRequestHandler<GetAdminMcpDiaryFeedbackQuery, Result<IReadOnlyList<AdminMcpDiaryFeedbackModel>>> {
    public async Task<Result<IReadOnlyList<AdminMcpDiaryFeedbackModel>>> Handle(
        GetAdminMcpDiaryFeedbackQuery request, CancellationToken cancellationToken) {
        if (request.ActorUserId == Guid.Empty) {
            return Result.Failure<IReadOnlyList<AdminMcpDiaryFeedbackModel>>(AdminMcpOperationErrors.InvalidActor);
        }
        if (request.Limit is < 1 or > 10) {
            return Result.Failure<IReadOnlyList<AdminMcpDiaryFeedbackModel>>(Errors.Validation.Invalid("limit", "Use a limit from 1 through 10."));
        }

        DateTime nowUtc = clock.GetUtcNow().UtcDateTime;
        if (request.Email is not null) {
            return await FindAccountAsync(request, nowUtc, cancellationToken);
        }

        IReadOnlyList<UserId> activeDiaryIds = await AdminDiaryFeedbackCandidateCriteria.GetActivityQualifiedIdsAsync(diary, nowUtc, cancellationToken);
        if (activeDiaryIds.Count == 0) {
            return Result.Success<IReadOnlyList<AdminMcpDiaryFeedbackModel>>([]);
        }
        IReadOnlyList<UserId> trialIds = await premiumAccess.GetExpiredTrialWithoutSubscriptionIdsAsync(nowUtc, activeDiaryIds, cancellationToken);
        if (trialIds.Count == 0) {
            return Result.Success<IReadOnlyList<AdminMcpDiaryFeedbackModel>>([]);
        }
        IReadOnlyList<UserId> requested = await receipts.GetRequestedUserIdsAsync(trialIds, cancellationToken);
        UserId[] unrequested = [.. trialIds.Except(requested)];
        IReadOnlyList<AdminDiaryFeedbackAccount> candidates = unrequested.Length == 0
            ? []
            : await diary.GetContactableFeedbackAccountsAsync(unrequested, request.Limit, cancellationToken);
        return Result.Success<IReadOnlyList<AdminMcpDiaryFeedbackModel>>(
            [.. candidates.Select(account => ToModel(account, alreadyRequested: false, expiredTrialWithoutSubscription: true))]);
    }

    private async Task<Result<IReadOnlyList<AdminMcpDiaryFeedbackModel>>> FindAccountAsync(
        GetAdminMcpDiaryFeedbackQuery request, DateTime nowUtc, CancellationToken cancellationToken) {
        Result<AdminMcpUserModel> lookup = await sender.Send(new LookupAdminMcpUserQuery(request.ActorUserId, request.Email!), cancellationToken);
        if (lookup.IsFailure) {
            return Result.Failure<IReadOnlyList<AdminMcpDiaryFeedbackModel>>(lookup.Error);
        }
        var userId = new UserId(lookup.Value.UserId);
        AdminDiaryFeedbackAccount? account = await diary.GetFeedbackAccountAsync(userId, cancellationToken);
        if (account is null) {
            return Result.Failure<IReadOnlyList<AdminMcpDiaryFeedbackModel>>(UserErrors.NotFound());
        }

        bool expiredTrialWithoutSubscription = account.TrialEndsAtUtc <= nowUtc &&
            (await premiumAccess.GetExpiredTrialWithoutSubscriptionIdsAsync(nowUtc, [userId], cancellationToken)).Count == 1;
        bool alreadyRequested = await receipts.ContainsAsync(userId, cancellationToken);
        return Result.Success<IReadOnlyList<AdminMcpDiaryFeedbackModel>>([ToModel(account, alreadyRequested, expiredTrialWithoutSubscription)]);
    }

    private static AdminMcpDiaryFeedbackModel ToModel(AdminDiaryFeedbackAccount account, bool alreadyRequested, bool expiredTrialWithoutSubscription) =>
        new(account.UserId.Value, account.Email, LanguageCode.FromPreferred(account.Language).Value, account.IsContactable,
            alreadyRequested, expiredTrialWithoutSubscription, account.TrialEndsAtUtc, account.LastActiveAtUtc,
            account.DiaryActivity.MealCount, account.DiaryActivity.ActiveDayCount, account.DiaryActivity.LastMealAddedAtUtc);
}
