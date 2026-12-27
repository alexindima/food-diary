using FoodDiary.Application.Contracts.Common.Abstractions.Messaging;
using FoodDiary.Application.Contracts.Common.Abstractions.Results;
using FoodDiary.Modules.Admin.Application.Models;
using FoodDiary.Modules.Admin.Application.Services;
using FoodDiary.Modules.Users.Access.Contracts.Common.Validation;
using FoodDiary.Modules.Users.Domain.Contracts.ValueObjects.Ids;
using FoodDiary.Results;

namespace FoodDiary.Modules.Admin.Application.Queries.GetAdminDiaryFeedbackPreview;

public sealed class GetAdminDiaryFeedbackPreviewQueryHandler(AdminDiaryFeedbackDrafts drafts)
    : IQueryHandler<GetAdminDiaryFeedbackPreviewQuery, Result<AdminDiaryFeedbackPreview>> {
    public async Task<Result<AdminDiaryFeedbackPreview>> Handle(GetAdminDiaryFeedbackPreviewQuery request, CancellationToken cancellationToken) {
        Result<UserId> userId = UserIdParser.Parse(request.UserId, Errors.Validation.Invalid(nameof(request.UserId), "User id must not be empty."));
        if (userId.IsFailure) {
            return UserIdParser.ToFailure<AdminDiaryFeedbackPreview>(userId);
        }

        Result<AdminDiaryFeedbackDrafts.Draft> draft = await drafts.PrepareAsync(userId.Value, cancellationToken);
        return draft.IsFailure ? Result.Failure<AdminDiaryFeedbackPreview>(draft.Error) : Result.Success(draft.Value.Preview);
    }
}
