using FoodDiary.Application.Contracts.Common.Abstractions.Results;
using FoodDiary.Mediator;
using FoodDiary.Modules.Admin.Application.Abstractions.Common;
using FoodDiary.Modules.Admin.Application.Abstractions.Models;
using FoodDiary.Modules.Admin.Application.Services;
using FoodDiary.Modules.Admin.Contracts.Errors;
using FoodDiary.Modules.Admin.Contracts.Models;
using FoodDiary.Modules.Admin.Contracts.Queries.GetAdminMcpDiaryFeedback;
using FoodDiary.Modules.Users.Contracts.Common;
using FoodDiary.Modules.Users.Domain.Contracts.ValueObjects;
using FoodDiary.Results;

namespace FoodDiary.Modules.Admin.Application.Queries.GetAdminMcpDiaryFeedback;

public sealed class GetAdminMcpDiaryFeedbackQueryHandler(
    IAdminUserDiaryActivityReader diary, TimeProvider clock)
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
            if (string.IsNullOrWhiteSpace(request.Email)) {
                return Result.Failure<IReadOnlyList<AdminMcpDiaryFeedbackModel>>(
                    Errors.Validation.Invalid("email", "A complete email address is required."));
            }
            AdminDiaryFeedbackAccount? account = await diary.FindFeedbackAccountAsync(request.Email, nowUtc, cancellationToken);
            return account is null
                ? Result.Failure<IReadOnlyList<AdminMcpDiaryFeedbackModel>>(UserErrors.NotFound())
                : Result.Success<IReadOnlyList<AdminMcpDiaryFeedbackModel>>([ToModel(account)]);
        }

        IReadOnlyList<AdminDiaryFeedbackAccount> candidates = await diary.GetFeedbackCandidatesAsync(
            AdminDiaryFeedbackCandidateCriteria.At(nowUtc), request.Limit, cancellationToken);
        return Result.Success<IReadOnlyList<AdminMcpDiaryFeedbackModel>>([.. candidates.Select(ToModel)]);
    }

    private static AdminMcpDiaryFeedbackModel ToModel(AdminDiaryFeedbackAccount account) =>
        new(account.UserId.Value, account.Email, LanguageCode.FromPreferred(account.Language).Value, account.IsContactable,
            account.AlreadyRequested, account.ExpiredTrialWithoutSubscription, account.TrialEndsAtUtc, account.LastActiveAtUtc,
            account.DiaryActivity.MealCount, account.DiaryActivity.ActiveDayCount, account.DiaryActivity.LastMealAddedAtUtc);
}
