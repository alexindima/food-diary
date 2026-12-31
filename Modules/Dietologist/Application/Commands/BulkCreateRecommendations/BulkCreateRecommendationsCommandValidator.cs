using FluentValidation;

namespace FoodDiary.Modules.Dietologist.Application.Commands.BulkCreateRecommendations;

public sealed class BulkCreateRecommendationsCommandValidator : AbstractValidator<BulkCreateRecommendationsCommand> {
    private const int MaxRecipients = 100;

    public BulkCreateRecommendationsCommandValidator() {
        RuleFor(command => command.ClientUserIds)
            .Cascade(CascadeMode.Stop)
            .NotEmpty()
            .Must(ids => ids.Count <= MaxRecipients)
            .Must(ids => ids.All(id => id != Guid.Empty))
            .Must(ids => ids.Distinct().Count() == ids.Count);
        RuleFor(command => command.ExpectedInvitationIds)
            .Must((command, ids) => ids is null ||
                (ids.Count <= MaxRecipients && ids.Count == command.ClientUserIds?.Count &&
                    !ids.Contains(Guid.Empty) && ids.Distinct().Count() == ids.Count));
        RuleFor(command => command.Text).NotEmpty().MaximumLength(2000);
        RuleFor(command => command.IdempotencyKey).NotEmpty().MaximumLength(100);
    }
}
