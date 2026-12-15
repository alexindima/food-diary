using FluentValidation;
using FoodDiary.Modules.Notifications.Domain.ValueObjects;
using FoodDiary.Modules.Notifications.Application.Common;

namespace FoodDiary.Modules.Notifications.Application.Commands.UpsertWebPushSubscription;

public sealed class UpsertWebPushSubscriptionCommandValidator : AbstractValidator<UpsertWebPushSubscriptionCommand> {
    public UpsertWebPushSubscriptionCommandValidator() {
        RuleFor(command => command.UserId)
            .NotEmpty();

        RuleFor(command => command.Endpoint)
            .NotEmpty()
            .MaximumLength(2048)
            .Must(WebPushEndpointPolicy.IsAllowed)
            .WithMessage("Endpoint must be an absolute HTTPS web push URL.");

        RuleFor(command => command.P256Dh)
            .Must(WebPushSubscriptionKeys.IsValidPublicKey)
            .WithErrorCode("Validation.Invalid")
            .WithMessage("Invalid web push subscription public key.");

        RuleFor(command => command.Auth)
            .Must(WebPushSubscriptionKeys.IsValidAuth)
            .WithErrorCode("Validation.Invalid")
            .WithMessage("Invalid web push authentication value.");

        RuleFor(command => command.ExpirationTimeUtc)
            .Must(value => value is null || value.Value.Kind != DateTimeKind.Unspecified)
            .WithErrorCode("Validation.Invalid")
            .WithMessage("ExpirationTimeUtc timestamp kind must be specified.");

        RuleFor(command => command.Locale)
            .MaximumLength(16)
            .When(command => command.Locale is not null);

        RuleFor(command => command.UserAgent)
            .MaximumLength(512)
            .When(command => command.UserAgent is not null);
    }
}
