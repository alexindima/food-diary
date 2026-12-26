using FluentValidation;
using FoodDiary.Modules.Notifications.Contracts.Commands.SendTestEmail;

namespace FoodDiary.Modules.Notifications.Application.Commands.SendTestEmail;

public sealed class SendTestEmailCommandValidator : AbstractValidator<SendTestEmailCommand> {
    public SendTestEmailCommandValidator() {
        RuleFor(x => x.UserId)
            .NotEmpty()
            .WithErrorCode("Authentication.InvalidToken")
            .WithMessage("Unable to identify user");
    }
}
