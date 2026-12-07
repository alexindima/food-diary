using FoodDiary.Application.Contracts.Common.Abstractions.Messaging;
using FoodDiary.Application.Contracts.Common.Abstractions.Persistence;
using FoodDiary.Application.Contracts.Common.Abstractions.Results;
using FoodDiary.Audit.Contracts.Common.Abstractions.Audit;
using FoodDiary.Email.Contracts.Email.Common;
using FoodDiary.Modules.Admin.Application.Abstractions.Common;
using FoodDiary.Modules.Admin.Application.Services;
using FoodDiary.Modules.Users.Contracts.Common.Validation;
using FoodDiary.Modules.Users.Domain.Contracts.ValueObjects.Ids;
using FoodDiary.Results;

namespace FoodDiary.Modules.Admin.Application.Commands.QueueAdminDiaryFeedback;

public sealed class QueueAdminDiaryFeedbackCommandHandler(
    AdminDiaryFeedbackDrafts drafts, IDiaryFeedbackReceipts receipts, IEmailOutbox outbox,
    IAuditLogger audit, IPostCommitActionQueue postCommitActions, TimeProvider clock)
    : ICommandHandler<QueueAdminDiaryFeedbackCommand, Result> {
    public async Task<Result> Handle(QueueAdminDiaryFeedbackCommand request, CancellationToken cancellationToken) {
        Result<UserId> user = UserIdParser.Parse(request.UserId, Errors.Validation.Invalid(nameof(request.UserId), "User id must not be empty."));
        Result<UserId> actor = UserIdParser.Parse(request.ActorUserId, Errors.Validation.Invalid(nameof(request.ActorUserId), "Actor id must not be empty."));
        if (user.IsFailure || actor.IsFailure) {
            return Result.Failure(user.IsFailure ? user.Error : actor.Error);
        }

        Result<AdminDiaryFeedbackDrafts.Draft> draft = await drafts.PrepareAsync(user.Value, cancellationToken);
        if (draft.IsFailure) {
            return Result.Failure(draft.Error);
        }
        if (string.Equals(draft.Value.Preview.Status, AdminDiaryFeedbackDrafts.Queued, StringComparison.Ordinal)) {
            return Result.Success();
        }
        if (draft.Value.Message is not { } message ||
            !string.Equals(draft.Value.Preview.ConfirmationToken, request.ConfirmationToken, StringComparison.Ordinal)) {
            return Result.Failure(new Error("DiaryFeedback.PreviewChanged", "Review the current email before confirming.", ErrorKind.Conflict));
        }
        if (!await receipts.TryRecordAsync(user.Value, clock.GetUtcNow().UtcDateTime, cancellationToken)) {
            return Result.Success();
        }

        await outbox.EnqueueAsync(message, cancellationToken);
        const string action = "admin.user.diary_feedback.queue";
        postCommitActions.Enqueue(action, token => {
            token.ThrowIfCancellationRequested();
            audit.Log(action, actor.Value, "User", user.Value.Value.ToString("D"), $"language={draft.Value.Preview.Language}");
            return Task.CompletedTask;
        });
        return Result.Success();
    }
}
