using FluentValidation;

namespace FoodDiary.Modules.Admin.Application.Commands.SendAdminMailReply;

public sealed class SendAdminMailReplyCommandValidator : AbstractValidator<SendAdminMailReplyCommand> {
    public SendAdminMailReplyCommandValidator() {
        RuleFor(static command => command.Id).NotEmpty();
        RuleFor(static command => command.SubmissionId).NotEmpty();
        RuleFor(static command => command.TextBody).NotEmpty().MaximumLength(SendAdminMailReplyCommand.MaximumBodyLength);
    }
}
